import type { AdapterCapabilities } from "@wxn0brp/db-core/types/adapter";
import { VQuery } from "@wxn0brp/db-core/types/query";
import { getOpKind, isKnownOp } from "@wxn0brp/db-core/utils/opKind";
import {
	deserializeRegex,
	restoreUndefined,
} from "@wxn0brp/db-server-utils/query";
import { Codes, Response } from "@wxn0brp/db-server-utils/wire";
import { dataCenter } from "../../init/initDataBases";
import { runtime_dir } from "../../init/vars";
import { isPathSafe } from "../../utils/path";
import logger from "../../utils/logger";
import { checkAnyAccess, checkPermission } from "../../utils/perm";
import { beginTx, commitTx, getSession, rollbackTx, touch } from "./tx";

export interface Query {
	type: string;
	// db: ValtheraCompatible;
	dbName: string;
	// dbDir: string;
	userId: string;
	query: VQuery;
	undefinedPaths?: string[][];
}

const txControl = new Set([
	"beginTransaction",
	"commitTransaction",
	"rollbackTransaction",
]);

const SERVER_CAPABILITIES: AdapterCapabilities = {
	transactions: true,
	indexes: false,
	persistent: true,
};

function intersectCapabilities(caps: AdapterCapabilities) {
	return {
		transactions: caps.transactions && SERVER_CAPABILITIES.transactions,
		indexes: caps.indexes && SERVER_CAPABILITIES.indexes,
		persistent: caps.persistent && SERVER_CAPABILITIES.persistent,
	};
}

export async function dbLogic(serverQuery: Query): Promise<Response> {
	const { type, dbName, userId, query, undefinedPaths } = serverQuery;
	const res = new Response();

	const dbObj = dataCenter[dbName];
	if (!dbObj) return res.e(Codes.INVALID_DB);
	if (!type) return res.e(Codes.TYPE_REQ);

	const { db, dir: dbDir } = dbObj;

	if (txControl.has(type)) {
		try {
			if (!(await checkAnyAccess(userId, dbName)))
				return res.e(Codes.ACCESS_DENIED, 403);

			if (type === "beginTransaction") {
				const collections = (query as any)?.collections;
				if (!Array.isArray(collections) || !collections.length)
					return res.e(Codes.COLLECTIONS_REQ);

				for (const collection of collections) {
					if (
						typeof collection !== "string" ||
						!collection ||
						!isPathSafe(runtime_dir, dbDir, collection)
					)
						return res.e(Codes.INVALID_COLLECTION);
				}

				const id = await beginTx(db, dbName, userId, collections);
				return res.r({
					id,
				});
			}

			const id = query?.transaction?.id;
			if (!id) return res.e(Codes.TRANSACTION_REQ);

			if (type === "commitTransaction") {
				await commitTx(id, userId, dbName);
				return res.r(true);
			}

			await rollbackTx(id, userId, dbName);
			return res.r(true);
		} catch (err) {
			logger.error(err);
			return res.error(err);
		}
	}

	try {
		if (!isKnownOp(type)) return res.e(Codes.INVALID_TYPE);
		if (!db[type] || typeof db[type] !== "function")
			return res.e(Codes.INVALID_TYPE);

		if (!(await checkPermission(userId, type, dbName)))
			return res.e(Codes.ACCESS_DENIED, 403);

		if (type === "getCollections") {
			const collections = await db.getCollections();
			return res.r(collections);
		}

		if (type === "capabilities") {
			const caps = await db.capabilities();
			return res.r(intersectCapabilities(caps));
		}

		if (!query) return res.e(Codes.QUERY_REQ);
		if (typeof query !== "object") return res.e(Codes.QUERY_REQ_OBJ);
		if (!query.collection) return res.e(Codes.COLLECTION_REQ);

		const parsedVQuery = (
			query.search
				? {
						...query,
						search: deserializeRegex(query.search),
					}
				: query
		) as VQuery;
		if (undefinedPaths?.length) restoreUndefined(parsedVQuery, undefinedPaths);

		if (!isPathSafe(runtime_dir, dbDir, query.collection))
			return res.e(Codes.INVALID_COLLECTION);

		const txId = parsedVQuery?.transaction?.id;
		if (txId) {
			const session = getSession(txId);
			if (!session) return res.e(Codes.INVALID_TRANSACTION);
			if (session.userId !== userId || session.dbName !== dbName)
				return res.e(Codes.ACCESS_DENIED, 403);
			if (!session.collections.has(parsedVQuery.collection))
				return res.e(Codes.COLLECTION_NOT_IN_TRANSACTION);

			touch(session);

			if (getOpKind(type) === "collection")
				return res.r(
					await db.execute(
						type as any,
						parsedVQuery.collection,
						session.handle,
					),
				);

			return res.r(await db.execute(type as any, parsedVQuery, session.handle));
		}

		if (getOpKind(type) === "collection")
			return res.r(await db[type](parsedVQuery.collection));

		if (getOpKind(type) === "index")
			return res.r(await db.execute(type as any, parsedVQuery));

		return res.r(await db[type](parsedVQuery));
	} catch (err) {
		logger.error(err);
		return res.error(err);
	}
}
