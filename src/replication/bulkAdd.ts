import { genId } from "@wxn0brp/db-core";
import { QueryValidationError } from "@wxn0brp/db-core/errors";
import type { Data } from "@wxn0brp/db-core/types/data";
import type { VQueryT } from "@wxn0brp/db-core/types/query";
import { logger } from "../logger";
import { metrics } from "../metrics";
import { attachQuorum, evaluateQuorum, QuorumStatus } from "../quorum";
import { withRetry } from "../retry";
import { useCatchupServerLogic } from "../router/catchup";
import { Squirrel } from "../squirrel";
import { Epoch, ServerInfo } from "../types";
import { DEFAULTS, squirrelTimeKey } from "../vars";
import { getReplicaServers } from "./utils";

export async function bulkAddOp(
	squirrel: Squirrel,
	query: VQueryT.BulkAdd,
): Promise<Data[]> {
	if (!Array.isArray(query?.datas))
		throw new QueryValidationError("bulkAdd requires a datas array", {
			collection: query?.collection,
		});

	const { collection, datas } = query;
	if (!datas.length) return [];

	const replicationEnabled = squirrel.config.replicationEnabled;
	const epoch = squirrel.topology.getEpoch(Date.now());

	const results: Data[] = [];
	let quorumStatus: QuorumStatus | null = null;

	for (const raw of datas) {
		const item = raw as Data;
		if (!item._id && query.id_gen !== false) item._id = genId();

		const stored = replicationEnabled
			? {
					...item,
					[squirrelTimeKey]: Date.now(),
				}
			: item;

		const targets = resolveTargets(squirrel, item._id);
		if (!targets.length) {
			logger.warn(
				"BULKADD",
				"[V-SQR-18-01] No target server for item in",
				collection,
				item._id,
			);
			continue;
		}

		const written = await writeItem(
			squirrel,
			collection,
			stored,
			targets,
			epoch,
		);

		const status = evaluateQuorum(
			squirrel,
			squirrel.config.writeQuorum,
			DEFAULTS.writeQuorum,
			targets.length,
			written,
			"[V-SQR-18-04] Write",
		);
		if (status) {
			quorumStatus ??= status;
			logger.warn(
				"BULKADD",
				"[V-SQR-18-04] Write quorum not met for",
				item._id,
				":",
				written,
			);
			metrics.inc("squirrel_quorum_degraded_total", {
				kind: "write",
				mode: status.mode,
			});
		}

		if (!written) continue;

		if (replicationEnabled) delete (stored as any)[squirrelTimeKey];
		results.push(stored);
	}

	return attachQuorum(results, quorumStatus);
}

function resolveTargets(squirrel: Squirrel, id?: string): ServerInfo[] {
	if (id) {
		if (squirrel.config.replicationEnabled)
			return getReplicaServers(squirrel, id);
		const target = squirrel.topology.getServerForId(id);
		return target
			? [
					target.server,
				]
			: [];
	}
	return [
		...squirrel.topology.servers.values(),
	];
}

async function writeItem(
	squirrel: Squirrel,
	collection: string,
	item: Data,
	targets: ServerInfo[],
	epoch: Epoch,
) {
	let written = 0;

	for (const server of targets) {
		try {
			await withRetry(
				"add",
				() =>
					squirrel.getClient(server.host).add({
						collection,
						data: item,
						id_gen: false,
					}),
				{
					retries: squirrel.config.clientRetries ?? 0,
					timeoutMs: squirrel.config.clientTimeout ?? DEFAULTS.clientTimeout,
				},
			);
			written++;
			metrics.inc("squirrel_replication_write_total", {
				op: "add",
				server: server.id,
				result: "ok",
			});
		} catch (e) {
			logger.error(
				"BULKADD",
				"[V-SQR-18-02] Failed to write to",
				server.id,
				":",
				(e as any)?.message ?? e,
			);
			metrics.inc("squirrel_replication_write_total", {
				op: "add",
				server: server.id,
				result: "error",
			});
			if (!squirrel.config.allowCatchupServer || !epoch) continue;

			const result = await useCatchupServerLogic(
				squirrel,
				{
					collection,
					data: item,
					id_gen: false,
				},
				"add",
				server.id,
				epoch,
			);
			if (!("err" in result)) written++;
			else
				logger.warn(
					"BULKADD",
					"[V-SQR-18-03] Catchup failed for",
					server.id,
					":",
					result.msg,
				);
		}
	}

	return written;
}
