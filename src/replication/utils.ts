import type { Data } from "@wxn0brp/db-core/types/data";
import { logger } from "../logger";
import { Squirrel } from "../squirrel";
import { ServerInfo } from "../types";

export function dedupeById(rows: Data[]): Data[] {
	const seen = new Set<string>();
	const output: Data[] = [];
	for (const row of rows) {
		if (row && typeof row === "object" && row._id != null) {
			const key = String(row._id);
			if (seen.has(key)) continue;
			seen.add(key);
		}
		output.push(row);
	}
	return output;
}

export function getReplicaServers(squirrel: Squirrel, id: string) {
	const target = squirrel.topology.getServerForId(id);
	if (!target) return [];

	const { epoch, idx } = target;
	const serversIds = selectServers(
		epoch.serverIds,
		idx,
		squirrel.config.replicationFactor,
		squirrel.topology.servers,
	);
	return serversIds
		.map(id => squirrel.topology.servers.get(id))
		.filter(Boolean);
}

export function selectServers(
	servers: string[],
	idx: number,
	required: number,
	serverMap?: Map<string, ServerInfo>,
): string[] {
	logger.debug(
		"REPLICATION",
		"[V-SQR-14-01] selectServers, total servers:",
		servers.length,
		"idx:",
		idx,
		"required:",
		required,
	);
	const n = servers.length;
	if (n === 0 || required <= 0) {
		logger.warn(
			"REPLICATION",
			"[V-SQR-14-02] no servers or required <=0, returning empty",
		);
		return [];
	}

	const candidates = Array.from(
		{
			length: n,
		},
		(_, offset) => servers[(idx + offset) % n],
	);
	const wanted = Math.min(required, n);
	const result: string[] = [];
	const usedZones = new Set<string>();

	for (const id of candidates) {
		if (result.length >= wanted) break;
		const zone = serverMap?.get(id)?.zone;
		if (zone && usedZones.has(zone)) continue;
		result.push(id);
		if (zone) usedZones.add(zone);
	}

	for (const id of candidates) {
		if (result.length >= wanted) break;
		if (result.includes(id)) continue;
		result.push(id);
	}

	logger.debug(
		"REPLICATION",
		"[V-SQR-14-03] selected",
		result.length,
		"servers",
	);
	return result;
}
