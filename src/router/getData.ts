import { resolveRequestToken } from "@wxn0brp/db-server-utils/auth";
import { RouteHandler } from "@wxn0brp/falcon-frame";
import { logger } from "../logger";
import { metrics } from "../metrics";
import { Squirrel } from "../squirrel";
import { CatchupEntry } from "../types";
import { COLLECTIONS, DEFAULTS } from "../vars";
import { fullScanReq } from "./fullScan";

const _inflight = new WeakMap<Squirrel, Map<string, Promise<any>>>();

function inflightMap(squirrel: Squirrel) {
	let map = _inflight.get(squirrel);
	if (!map) {
		map = new Map();
		_inflight.set(squirrel, map);
	}
	return map;
}

export function registerGetData(squirrel: Squirrel) {
	const configuredToken =
		process.env.SQUIRREL_ADMIN_AUTH || process.env.LOG_AUTH;
	const token = configuredToken?.startsWith("_wolf_")
		? configuredToken.slice("_wolf_".length)
		: configuredToken;

	if (!token)
		logger.warn(
			"SYNC",
			"[V-SQR-16-01] SQUIRREL_ADMIN_AUTH not set, welcome-back endpoint disabled",
		);

	const authMiddleware: RouteHandler = (req, res, next) => {
		if (!token)
			return res.status(401).json({
				err: true,
				msg: "Unauthorized",
			});

		const supplied = resolveRequestToken(req)?.token;

		if (!supplied)
			return res.status(401).json({
				err: true,
				msg: "Missing auth",
			});

		if (supplied !== token)
			return res.status(401).json({
				err: true,
				msg: "Unauthorized",
			});

		next();
	};

	squirrel.app.post("/squirrel/welcome-back", authMiddleware, (req, res) => {
		if (squirrel.config.allowCatchupServer === false)
			return res.status(400).json({
				err: true,
				msg: "Catchup server is disabled",
			});
		return welcomeBack(squirrel, req.body._id);
	});
}

export function welcomeBack(squirrel: Squirrel, _id: string) {
	if (!_id)
		return Promise.resolve({
			err: true,
			msg: "Missing id",
		});

	const map = inflightMap(squirrel);
	const pending = map.get(_id);
	if (pending) {
		logger.debug("SYNC", "[V-SQR-16-06] Replay already in flight:", _id);
		return pending;
	}

	const task = _welcomeBack(squirrel, _id).finally(() => map.delete(_id));
	map.set(_id, task);
	return task;
}

async function _welcomeBack(squirrel: Squirrel, _id: string) {
	logger.debug("SYNC", "[V-SQR-16-07] Welcome-back request for server:", _id);

	const host = squirrel.topology.servers.get(_id)?.host;
	if (!host)
		return {
			err: true,
			msg: "Server not found",
		};

	const isUp = await squirrel.topology.isServerUp(host);
	if (!isUp) {
		logger.warn("SYNC", "[V-SQR-16-08] Server down, skipping:", _id);
		return {
			err: true,
			msg: "Server down",
		};
	}

	const doneRows = await safeFind(
		squirrel,
		COLLECTIONS.SQUIRREL_CATCHUP_DONE,
		{},
	);
	const allEntries: CatchupEntry[] = await fullScanReq(
		squirrel,
		{
			collection: COLLECTIONS.SQUIRREL_CATCHUP,
			search: {
				to: _id,
			},
		},
		"find",
	);

	const now = Date.now();
	const ttl = squirrel.config.catchupTtl ?? DEFAULTS.catchupTtl;
	const expired = allEntries.filter(d => d.expiresAt && d.expiresAt < now);
	const entries = allEntries
		.filter(d => !d.expiresAt || d.expiresAt >= now)
		.sort((a, b) => a.time - b.time);

	const doneIds = new Set<string>(
		doneRows.filter(d => d && d._id).map(d => d._id),
	);
	const markerId = (entry: CatchupEntry) =>
		entry.opId ?? `${_id}:${entry.op}:${entry.time}`;

	if (expired.length) await removeCatchupEntries(squirrel, expired, _id);
	await cleanupDoneMarkers(squirrel, doneRows, now - ttl);

	const caller = squirrel.getClient(host) as any;
	const replayed: CatchupEntry[] = [];
	const marked: any[] = [];

	const markDone = async (entry: CatchupEntry) => {
		const id = markerId(entry);
		if (doneIds.has(id)) return;
		await caller.add({
			collection: COLLECTIONS.SQUIRREL_CATCHUP_DONE,
			data: {
				_id: id,
				time: now,
			},
			id_gen: false,
		});
		doneIds.add(id);
		marked.push({
			_id: id,
			time: now,
		});
	};

	let i = 0;
	while (i < entries.length) {
		const entry = entries[i];

		if (doneIds.has(markerId(entry))) {
			i++;
			continue;
		}

		try {
			if (entry.op === "add") {
				const collection = entry.v?.collection;
				const run = [
					entry,
				];
				i++;

				while (
					i < entries.length &&
					entries[i].op === "add" &&
					entries[i].v?.collection === collection &&
					!doneIds.has(markerId(entries[i]))
				) {
					run.push(entries[i]);
					i++;
				}

				if (run.length === 1) await caller.add(entry.v);
				else
					await caller.bulkAdd({
						collection,
						datas: run.map(item => item.v.data),
						id_gen: false,
					});

				for (const item of run) {
					replayed.push(item);
					await markDone(item);
					metrics.inc("squirrel_catchup_replayed_total", {
						to: _id,
						op: "add",
					});
				}
				continue;
			}

			await caller[entry.op](entry.v);
			replayed.push(entry);
			await markDone(entry);
			metrics.inc("squirrel_catchup_replayed_total", {
				to: _id,
				op: entry.op,
			});
			i++;
		} catch (error) {
			await removeCatchupEntries(squirrel, replayed, _id);
			await removeDoneMarkers(squirrel, marked);
			return {
				err: true,
				msg: (error as any)?.message ?? String(error),
			};
		}
	}

	await removeCatchupEntries(squirrel, entries, _id);
	squirrel.topology.health?.invalidate(host);

	return {
		err: false,
	};
}

async function safeFind(squirrel: Squirrel, collection: string, search: any) {
	try {
		const rows = await fullScanReq(
			squirrel,
			{
				collection,
				search,
			},
			"find",
		);
		return Array.isArray(rows) ? rows : [];
	} catch (error) {
		logger.warn(
			"SYNC",
			"[V-SQR-16-09] Failed to fetch",
			collection,
			":",
			(error as any)?.message ?? error,
		);
		return [];
	}
}

async function removeCatchupEntries(
	squirrel: Squirrel,
	data: CatchupEntry[],
	to: string,
) {
	const withId = data.filter(d => "_id" in d);
	if (!withId.length) return;

	for (const d of withId) {
		await fullScanReq(
			squirrel,
			{
				collection: COLLECTIONS.SQUIRREL_CATCHUP,
				search: {
					_id: (d as any)._id,
					to,
				},
			},
			"remove",
		);
	}
}

async function removeDoneMarkers(squirrel: Squirrel, markers: any[]) {
	for (const marker of markers) {
		if (!marker._id) continue;
		await fullScanReq(
			squirrel,
			{
				collection: COLLECTIONS.SQUIRREL_CATCHUP_DONE,
				search: {
					_id: marker._id,
				},
			},
			"remove",
		);
	}
}

async function cleanupDoneMarkers(
	squirrel: Squirrel,
	markers: any[],
	cutoff: number,
) {
	const stale = markers.filter(d => d && d._id && (d.time ?? 0) < cutoff);
	await removeDoneMarkers(squirrel, stale);
}
