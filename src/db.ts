import type { ValtheraClass } from "@wxn0brp/db-core/db/valthera";
import { VQuery } from "@wxn0brp/db-core/types/query";
import { getOpKind, isKnownOp } from "@wxn0brp/db-core/utils/opKind";
import {
	deserializeRegex,
	restoreUndefined,
} from "@wxn0brp/db-server-utils/query";
import { Codes, Response } from "@wxn0brp/db-server-utils/wire";
import { Router } from "@wxn0brp/falcon-frame";
import { isAbsolute, resolve, sep } from "path";
import { gitDir } from "./vars";

export interface Query {
	type: string;
	query: VQuery;
	undefinedPaths?: string[][];
}

const dbRoot = resolve(gitDir);

function isPathSafe(collection: string) {
	if (typeof collection !== "string" || !collection) return false;
	if (collection.includes("\0") || collection.includes("\\")) return false;
	if (isAbsolute(collection)) return false;
	const segments = collection.split("/");
	if (segments.some(segment => !segment || segment.startsWith(".")))
		return false;
	const resolved = resolve(dbRoot, collection);
	if (resolved === dbRoot) return false;
	return resolved.startsWith(dbRoot + sep);
}

export function createDbRouter(db: ValtheraClass) {
	const router = new Router();

	async function dbLogic(serverQuery: Query): Promise<Response> {
		const { type, query, undefinedPaths } = serverQuery;
		const res = new Response();

		if (!type) return res.e(Codes.TYPE_REQ);

		try {
			if (!isKnownOp(type)) return res.e(Codes.INVALID_TYPE);

			if (!db[type] || typeof db[type] !== "function")
				return res.e(Codes.INVALID_TYPE);

			if (type === "getCollections") {
				console.log("[OP] getCollections");
				const collections = await db.getCollections();
				return res.r(collections);
			}

			if (type === "capabilities") {
				const caps = await db.capabilities();
				return res.r(caps);
			}

			if (!query) return res.e(Codes.QUERY_REQ);
			if (typeof query !== "object") return res.e(Codes.QUERY_REQ_OBJ);
			if (!query.collection) return res.e(Codes.COLLECTION_REQ);

			if (!isPathSafe(query.collection)) return res.e(Codes.INVALID_COLLECTION);

			const parsedQuery = query.search
				? {
						...query,
						search: deserializeRegex(query.search),
					}
				: query;
			if (undefinedPaths?.length) restoreUndefined(parsedQuery, undefinedPaths);

			console.log(`[OP] ${type} ${query.collection}`);

			if (getOpKind(type) === "collection") {
				const result = await db[type](parsedQuery.collection);
				return res.r(result);
			}

			if (getOpKind(type) === "index") {
				const result = await db.execute(type as any, parsedQuery);
				return res.r(result);
			}

			const result = await db[type](parsedQuery);
			return res.r(result);
		} catch (err: any) {
			console.error(`[DB] ${type} failed: ${err.message}`);
			return res.error(err);
		}
	}

	router.post("/:type", async (req, res) => {
		const result = await dbLogic({
			type: req.params.type,
			query: req.body.query,
			undefinedPaths: req.body.undefinedPaths,
		});
		result.ff(res);
	});

	router.post("/:db/:type", async (req, res) => {
		const collection = req.query?.c || "";
		const result = await dbLogic({
			type: req.params.type,
			query: {
				collection,
				...req.body.query,
			},
			undefinedPaths: req.body.undefinedPaths,
		});
		result.ff(res);
	});

	return {
		router,
		rootHandler: async (req: any, res: any) => {
			const result = await dbLogic({
				type: req.body.op,
				query: req.body.query,
				undefinedPaths: req.body.undefinedPaths,
			});
			result.ff(res);
		},
	};
}
