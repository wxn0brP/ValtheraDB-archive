import type { VQuery } from "@wxn0brp/db-core/types/query";
import { logger } from "../logger";
import { metrics } from "../metrics";
import { Squirrel } from "../squirrel";
import { mapWithConcurrency } from "../utils";
import { DEFAULTS } from "../vars";

function sortedServers(squirrel: Squirrel) {
	const servers = [
		...squirrel.topology.servers.entries(),
	];
	return servers.sort((a, b) => a[0].localeCompare(b[0]));
}

function concurrency(squirrel: Squirrel) {
	return squirrel.config.scanConcurrency ?? DEFAULTS.scanConcurrency;
}

export async function fullScanReq(
	squirrel: Squirrel,
	data: VQuery,
	op: string,
) {
	const servers = sortedServers(squirrel);
	const findResult: any[] = [];

	const results = await mapWithConcurrency(
		servers,
		concurrency(squirrel),
		async ([serverId, server]) => {
			const isUp = await squirrel.topology.isServerUp(server.host);
			if (!isUp) {
				logger.warn(
					"FULLSCAN",
					"[V-SQR-07-01] Server down, skipping:",
					serverId,
				);
				return null;
			}

			const client = squirrel.getClient(server.host);
			logger.debug(
				"FULLSCAN",
				"[V-SQR-07-02] Querying server:",
				serverId,
				"op:",
				op,
			);

			const result = await (client as any)[op](data);
			metrics.inc("squirrel_fullscan_total", {
				op,
				server: serverId,
			});
			return result;
		},
	);

	if (op.includes("One")) {
		const found = results.find(result => !!result);
		if (found) findResult.push(found);
	} else {
		for (const result of results) {
			if (result == null) continue;
			if (Array.isArray(result)) findResult.push(...result);
			else findResult.push(result);
		}
	}

	logger.debug(
		"FULLSCAN",
		"[V-SQR-07-05] Full scan completed, total results:",
		findResult.length,
	);

	if (op === "count") return findResult.reduce((a, b) => a + b, 0);

	return op === "find" ? findResult : (findResult[0] ?? null);
}

export async function fullScanCollectionOp(
	squirrel: Squirrel,
	data: VQuery,
	op: string,
) {
	const servers = sortedServers(squirrel);
	const { collection } = data;

	logger.debug(
		"FULLSCAN",
		"[V-SQR-07-06] Full scan collection op:",
		op,
		"collection:",
		collection,
	);

	const results = await mapWithConcurrency(
		servers,
		concurrency(squirrel),
		async ([serverId, server]) => {
			const isUp = await squirrel.topology.isServerUp(server.host);
			if (!isUp) {
				logger.warn(
					"FULLSCAN",
					"[V-SQR-07-07] Server down, skipping:",
					serverId,
				);
				return null;
			}
			const client = squirrel.getClient(server.host);
			return {
				serverId,
				client,
			};
		},
	);

	const live = results.filter(Boolean);

	switch (op) {
		case "getCollections": {
			const allCollections = new Set<string>();
			await mapWithConcurrency(
				live,
				concurrency(squirrel),
				async ({ client }) => {
					const collections = await client.getCollections();
					for (const c of collections) allCollections.add(c);
				},
			);
			return [
				...allCollections,
			];
		}

		case "ensureCollection": {
			await mapWithConcurrency(
				live,
				concurrency(squirrel),
				async ({ client }) => {
					await client.ensureCollection(collection);
				},
			);
			return true;
		}

		case "removeCollection": {
			await mapWithConcurrency(
				live,
				concurrency(squirrel),
				async ({ client }) => {
					await client.removeCollection(collection);
				},
			);
			return true;
		}

		case "issetCollection": {
			const exists = await Promise.all(
				live.map(({ client }) => client.issetCollection(collection)),
			);
			return exists.some(Boolean);
		}

		case "capabilities": {
			const caps = await Promise.all(
				live.map(({ client }) => client.capabilities()),
			);
			const valid = caps.filter(Boolean);
			if (!valid.length)
				return {
					transactions: false,
					indexes: false,
					persistent: false,
				};
			return valid.reduce(
				(result, cap) => ({
					transactions: result.transactions && cap.transactions,
					indexes: result.indexes && cap.indexes,
					persistent: result.persistent && cap.persistent,
				}),
				{
					transactions: true,
					indexes: true,
					persistent: true,
				},
			);
		}

		default:
			logger.error("FULLSCAN", "[V-SQR-07-11] Unknown collection op:", op);
			return null;
	}
}
