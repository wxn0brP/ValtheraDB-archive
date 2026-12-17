import type { Data } from "@wxn0brp/db-core/types/data";
import { logger } from "./logger";
import { selectServers } from "./replication/utils";
import { fullScanCollectionOp } from "./router/fullScan";
import type { Squirrel } from "./squirrel";
import { COLLECTIONS, DEFAULTS, squirrelTimeKey } from "./vars";

export interface RebalanceOptions {
	dryRun?: boolean;
	deleteSource?: boolean;
	collections?: string[];
}

export interface RebalanceResult {
	scanned: number;
	moved: number;
	copied: number;
	removed: number;
	skipped: number;
	errors: string[];
}

function isInternal(collection: string) {
	return (
		collection === COLLECTIONS.SQUIRREL ||
		collection.startsWith("__squirrel")
	);
}

function newer(a: Data, b: Data) {
	const time = (doc: Data) => {
		const value = doc?.[squirrelTimeKey];
		if (typeof value === "number") return value;
		if (value && typeof value === "object" && "time" in value)
			return Number((value as any).time) || 0;
		return 0;
	};
	return time(b) > time(a) ? b : a;
}

function clientFor(squirrel: Squirrel, id: string) {
	const server = squirrel.topology.servers.get(id);
	return server ? squirrel.getClient(server.host) : null;
}

async function liveServerIds(squirrel: Squirrel) {
	const ids: string[] = [];
	for (const [id, server] of squirrel.topology.servers)
		if (await squirrel.topology.isServerUp(server.host)) ids.push(id);
	return ids.sort((a, b) => a.localeCompare(b));
}

/**
 * Move documents to the servers that own them in the newest epoch.
 * Disabled by default; callers opt in through config or the admin endpoint.
 */
export async function rebalance(
	squirrel: Squirrel,
	options: RebalanceOptions = {},
): Promise<RebalanceResult> {
	const result: RebalanceResult = {
		scanned: 0,
		moved: 0,
		copied: 0,
		removed: 0,
		skipped: 0,
		errors: [],
	};
	const epoch = squirrel.topology.epochs.at(-1);
	if (!epoch) {
		result.errors.push("No epoch available");
		return result;
	}

	const live = await liveServerIds(squirrel);
	if (live.length === 0) {
		result.errors.push("No live servers available");
		return result;
	}
	const liveSet = new Set(live);

	const configured = options.collections ?? squirrel.config.migrationCollections;
	let collections: string[];
	if (configured?.length) collections = configured.filter(c => !isInternal(c));
	else
		collections = ((await fullScanCollectionOp(
			squirrel,
			{},
			"getCollections",
		)) as string[]).filter(c => typeof c === "string" && !isInternal(c));

	const dryRun = options.dryRun ?? false;
	const deleteSource =
		options.deleteSource ??
		squirrel.config.migrationDeleteSource ??
		DEFAULTS.migrationDeleteSource;

	logger.info(
		"MIGRATION",
		"[V-SQR-18-01] Rebalance start:",
		collections.length,
		"collections, dryRun:",
		dryRun,
	);

	for (const collection of collections) {
		const locations = new Map<string, Set<string>>();
		const documents = new Map<string, Data>();

		for (const id of live) {
			const client = clientFor(squirrel, id);
			if (!client) continue;
			let rows: Data[];
			try {
				rows = await client.find({ collection, search: {} });
			} catch (err: any) {
				result.errors.push(`${id}/${collection}: ${err?.message ?? err}`);
				continue;
			}
			for (const row of rows) {
				if (!row || row._id == null) continue;
				const key = String(row._id);
				if (!locations.has(key)) locations.set(key, new Set());
				locations.get(key).add(id);
				const current = documents.get(key);
				documents.set(key, current ? newer(current, row) : row);
			}
		}

		for (const [key, places] of locations) {
			result.scanned++;
			const owner = squirrel.topology.ownerInEpoch(key, epoch);
			const idx = squirrel.topology.indexOfInEpoch(key, epoch);
			if (!owner || idx < 0 || !liveSet.has(owner)) {
				result.skipped++;
				continue;
			}

			const desired = squirrel.config.replicationEnabled
				? selectServers(
						epoch.serverIds,
						idx,
						squirrel.config.replicationFactor ?? 3,
						squirrel.topology.servers,
					)
				: [owner];
			const desiredSet = new Set(desired.filter(id => liveSet.has(id)));
			const document = documents.get(key);
			if (!document) {
				result.skipped++;
				continue;
			}
			if (!places.has(owner)) result.moved++;

			for (const target of desiredSet) {
				if (places.has(target)) continue;
				const source = live.find(id => places.has(id));
				if (!source) {
					result.skipped++;
					continue;
				}
				if (!dryRun) {
					try {
						await clientFor(squirrel, target).add({
							collection,
							data: document,
							id_gen: false,
						});
					} catch (err: any) {
						result.errors.push(
							`${source}->${target}/${key}: ${err?.message ?? err}`,
						);
						continue;
					}
				}
				result.copied++;
			}

			if (!deleteSource) continue;
			for (const place of places) {
				if (desiredSet.has(place)) continue;
				if (!dryRun) {
					try {
						await clientFor(squirrel, place).removeOne({
							collection,
							search: { _id: key },
						});
					} catch (err: any) {
						result.errors.push(
							`remove ${place}/${key}: ${err?.message ?? err}`,
						);
						continue;
					}
				}
				result.removed++;
			}
		}
	}

	if (result.errors.length > 50)
		result.errors = [
			...result.errors.slice(0, 50),
			`... and ${result.errors.length - 50} more`,
		];

	logger.info(
		"MIGRATION",
		"[V-SQR-18-02] Rebalance done:",
		result.scanned,
		"scanned,",
		result.moved,
		"moved",
	);
	return result;
}
