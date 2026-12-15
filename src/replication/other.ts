import { genId } from "@wxn0brp/db-core";
import { Data } from "@wxn0brp/db-core/types/data";
import { VQuery } from "@wxn0brp/db-core/types/query";
import { logger } from "../logger";
import { metrics } from "../metrics";
import { attachQuorum, evaluateQuorum } from "../quorum";
import { withRetry } from "../retry";
import { useCatchupServerLogic } from "../router/catchup";
import { Squirrel } from "../squirrel";
import { ServerInfo } from "../types";
import { mapWithConcurrency } from "../utils";
import { DEFAULTS, squirrelTimeKey } from "../vars";
import { dedupeById, getReplicaServers } from "./utils";

const RETRYABLE_OPS = new Set([
	"add",
	"update",
	"replace",
	"upsert",
	"remove",
	"find",
	"findOne",
	"count",
	"isset",
]);

export async function replicationOther(
	squirrel: Squirrel,
	op: string,
	id: string,
	data: VQuery<Data>,
): Promise<any> {
	logger.debug(
		"REPLICATION",
		"[V-SQR-13-01] replicationOther, op:",
		op,
		"id:",
		id,
	);

	let servers: ServerInfo[] = [];
	if (id) {
		servers = getReplicaServers(squirrel, id);
		logger.debug(
			"REPLICATION",
			"[V-SQR-13-02] replicas count:",
			servers.length,
		);
		if (!servers.length) return [];
	} else {
		servers = [
			...squirrel.topology.servers.values(),
		];
		logger.debug("REPLICATION", "[V-SQR-13-03] total servers:", servers.length);
	}

	if (!servers.length) return [];

	if (data.updater) data.updater[squirrelTimeKey] = Date.now();
	if (data.data) data.data[squirrelTimeKey] = Date.now();
	logger.debug(
		"REPLICATION",
		"[V-SQR-13-04] added",
		squirrelTimeKey,
		"to data/updater",
	);

	if (data.data && !data.data._id) {
		const id = genId();
		logger.warn(
			"REPLICATION",
			"[V-SQR-13-05] no _id in data, generating one:",
			id,
		);
		data.data._id = id;
	}

	if (data.add_arg && data.updater && data.search) {
		if (!data.add_arg._id && !data.search._id && !data.updater._id) {
			const id = genId();
			logger.warn(
				"REPLICATION",
				"[V-SQR-13-06] no _id in add_arg/search/updater, generating one:",
				id,
			);
			data.add_arg._id = id;
		}
	}

	const shouldRetry = RETRYABLE_OPS.has(op) ? undefined : () => false;
	const responses: Data[] = [];
	const missing: ServerInfo[] = [];

	await mapWithConcurrency(
		servers,
		squirrel.config.scanConcurrency ?? DEFAULTS.scanConcurrency,
		async server => {
			try {
				logger.debug(
					"REPLICATION",
					"[V-SQR-13-10] calling",
					op,
					"on",
					server.host,
				);
				const res = await withRetry(
					op,
					() => (squirrel.getClient(server.host) as any)[op](data),
					{
						retries: squirrel.config.clientRetries ?? 0,
						shouldRetry,
						timeoutMs: squirrel.config.clientTimeout ?? DEFAULTS.clientTimeout,
					},
				);
				responses.push(res);
				metrics.inc("squirrel_replication_write_total", {
					op,
					server: server.id,
					result: "ok",
				});
			} catch (e) {
				logger.error(
					"REPLICATION",
					"[V-SQR-13-11] error querying",
					server.host,
					":",
					e.message,
				);
				metrics.inc("squirrel_replication_write_total", {
					op,
					server: server.id,
					result: "error",
				});
				missing.push(server);
			}
		},
	);

	const configuredQuorum = squirrel.config.writeQuorum;
	if (missing.length) {
		const epoch = squirrel.topology.getEpoch(Date.now());
		for (const miss of missing) {
			const result = await useCatchupServerLogic(
				squirrel,
				data,
				op,
				miss.id,
				epoch,
			);
			if ("err" in result)
				logger.warn(
					"REPLICATION",
					"[V-SQR-13-15] catchup failed for",
					miss.id,
					":",
					result.msg,
				);
		}
	}

	const status = evaluateQuorum(
		squirrel,
		configuredQuorum,
		DEFAULTS.writeQuorum,
		servers.length,
		servers.length - missing.length,
		"[V-SQR-13-17] Write",
	);
	if (status)
		metrics.inc("squirrel_quorum_degraded_total", {
			kind: "write",
			mode: status.mode,
		});

	const flat = responses.flat();
	if (!flat.length)
		return attachQuorum(op.includes("One") ? undefined : [], status);

	if (op.includes("One") || op === "add") {
		if (flat[0] && typeof flat[0] === "object") delete flat[0][squirrelTimeKey];
		return attachQuorum(flat[0], status);
	}

	return attachQuorum(
		dedupeById(flat).map(d => {
			if (d && typeof d === "object") delete d[squirrelTimeKey];
			return d;
		}),
		status,
	);
}
