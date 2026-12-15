import { Data } from "@wxn0brp/db-core/types/data";
import { VQueryT } from "@wxn0brp/db-core/types/query";
import { logger } from "../logger";
import { metrics } from "../metrics";
import {
	attachQuorum,
	evaluateQuorum,
	readQuorumStatus,
	withQuorum,
} from "../quorum";
import { withRetry } from "../retry";
import { fullScanReq } from "../router/fullScan";
import { Squirrel } from "../squirrel";
import { mapWithConcurrency } from "../utils";
import { DEFAULTS, squirrelTimeKey } from "../vars";
import { getReplicaServers } from "./utils";

interface ProvenanceRow {
	serverId: string;
	host: string;
	row: Data;
}

export async function replicationFind(
	squirrel: Squirrel,
	id: string,
	data: VQueryT.Find,
): Promise<Data[]> {
	logger.debug("REPLICATION", "[V-SQR-10-01] replicationFind, id:", id);
	const results = await findGetData(squirrel, data, id);

	if (!results.length) return withQuorum([], readQuorumStatus(results)) as any;

	const output: Data[] = [];

	const withId = results.filter(d => d.row._id != null);
	const withoutId = results.filter(d => d.row._id == null);
	logger.debug(
		"REPLICATION",
		"[V-SQR-10-02] withId:",
		withId.length,
		"withoutId:",
		withoutId.length,
	);

	const grouped = new Map<string, ProvenanceRow[]>();
	for (const entry of withId) {
		const key = entry.row._id;
		if (!grouped.has(key)) grouped.set(key, []);
		grouped.get(key).push(entry);
	}
	logger.debug(
		"REPLICATION",
		"[V-SQR-10-03] grouped into",
		grouped.size,
		"groups",
	);

	for (const entries of grouped.values()) {
		const best = pickBest(entries);
		await repairStale(squirrel, data.collection, best, entries);

		const row = {
			...best.row,
		};
		delete row[squirrelTimeKey];
		output.push(row);
	}

	for (const entry of withoutId) {
		const row = {
			...entry.row,
		};
		delete row[squirrelTimeKey];
		output.push(row);
	}

	return withQuorum(output, readQuorumStatus(results)) as any;
}

export async function replicationFindOne(
	squirrel: Squirrel,
	id: string,
	query: VQueryT.FindOne,
): Promise<Data | null> {
	logger.debug("REPLICATION", "[V-SQR-11-01] replicationFindOne, id:", id);
	const data = await findGetData(
		squirrel,
		{
			...query,
			dbFindOpts: {
				limit: 1,
			},
		} as any,
		id,
	);

	if (!data.length) return withQuorum(null, readQuorumStatus(data)) as any;

	const best = pickBest(data);
	await repairStale(squirrel, query.collection, best, data);

	const row = {
		...best.row,
	};
	delete row[squirrelTimeKey];
	return withQuorum(row, readQuorumStatus(data)) as any;
}

function pickBest(entries: ProvenanceRow[]) {
	const withTime = entries.filter(entry => squirrelTimeKey in entry.row);
	if (!withTime.length) return entries[0];
	return withTime.reduce((best, candidate) => {
		const bestTime = best.row[squirrelTimeKey] || 0;
		const candidateTime = candidate.row[squirrelTimeKey] || 0;
		return candidateTime > bestTime ? candidate : best;
	});
}

async function repairStale(
	squirrel: Squirrel,
	collection: string,
	best: ProvenanceRow,
	entries: ProvenanceRow[],
) {
	if (!(squirrel.config.readRepair ?? DEFAULTS.readRepair)) return;
	const rate = squirrel.config.readRepairRate ?? DEFAULTS.readRepairRate;
	if (rate < 1 && Math.random() >= rate) return;

	const winnerTime = best.row[squirrelTimeKey] || 0;
	const stale = entries.filter(
		entry =>
			entry.serverId !== best.serverId &&
			(entry.row[squirrelTimeKey] || 0) < winnerTime,
	);
	if (!stale.length) return;

	const data = {
		...best.row,
	};
	await mapWithConcurrency(
		stale,
		squirrel.config.scanConcurrency ?? DEFAULTS.scanConcurrency,
		async entry => {
			try {
				await withRetry(
					"add",
					() =>
						squirrel.getClient(entry.host).add({
							collection,
							data,
							id_gen: false,
						}),
					{
						retries: 0,
						timeoutMs: squirrel.config.clientTimeout ?? DEFAULTS.clientTimeout,
					},
				);
				metrics.inc("squirrel_read_repair_total", {
					server: entry.serverId,
				});
			} catch (error) {
				logger.warn(
					"REPLICATION",
					"[V-SQR-10-10] Read repair failed on",
					entry.serverId,
					":",
					(error as any)?.message ?? error,
				);
			}
		},
	);
}

async function findGetData(
	squirrel: Squirrel,
	query: VQueryT.Find,
	id: string,
): Promise<ProvenanceRow[]> {
	logger.debug("REPLICATION", "[V-SQR-12-01] findGetData, id:", id);

	if (!id) {
		logger.debug("REPLICATION", "[V-SQR-12-05] no id, using fullScanReq");
		const data: Data[] = (await fullScanReq(squirrel, query, "find")).flat();
		logger.debug(
			"REPLICATION",
			"[V-SQR-12-06] fullScan returned",
			data.length,
			"results",
		);
		return data.map(row => ({
			serverId: "",
			host: "",
			row,
		}));
	}

	const replicas = getReplicaServers(squirrel, id);
	logger.debug("REPLICATION", "[V-SQR-12-02] replicas count:", replicas.length);
	if (!replicas.length) return [];

	const configuredQuorum = squirrel.config.readQuorum;
	let succeeded = 0;
	const responses: ProvenanceRow[] = [];

	for (const server of replicas) {
		try {
			const res: Data[] = await withRetry(
				"find",
				() => squirrel.getClient(server.host).find(query),
				{
					timeoutMs: squirrel.config.clientTimeout ?? DEFAULTS.clientTimeout,
				},
			);
			succeeded++;
			if (res.length) {
				responses.push(
					...res.map(row => ({
						serverId: server.id,
						host: server.host,
						row,
					})),
				);
			}
		} catch (e) {
			logger.error(
				"REPLICATION",
				"[V-SQR-12-03] error querying",
				server.host,
				":",
				e.message,
			);
		}
	}

	logger.debug(
		"REPLICATION",
		"[V-SQR-12-04] total responses:",
		responses.length,
	);

	const status = evaluateQuorum(
		squirrel,
		configuredQuorum,
		DEFAULTS.readQuorum,
		replicas.length,
		succeeded,
		"[V-SQR-12-07] Read",
	);
	if (status)
		metrics.inc("squirrel_quorum_degraded_total", {
			kind: "read",
			mode: status.mode,
		});

	return attachQuorum(responses, status);
}
