import { isKnownOp } from "@wxn0brp/db-core/utils/opKind";
import { ValtheraQuery } from "@wxn0brp/db-string-query/types";
import { Router } from "@wxn0brp/falcon-frame";
import { runtime_dir } from "../../init/vars";
import { isPathSafe } from "../../utils/path";
import logger from "../../utils/logger";
import { checkPermission } from "../../utils/perm";
import { runRelationQuery } from "../relation";
import { sqlProxy } from "./sql";
import { getAccessCfg, getDb, getParser, getParserOpts } from "./utils";
const router = new Router();

router.post("/sql-proxy", sqlProxy);

router.post("/:parserType", async (req, res) => {
	const dbName = req.body.db;
	const q = req.body.q;
	const parserType = req.params.parserType;

	if (!dbName || !q)
		return res.status(400).json({
			err: true,
			msg: "db and q are required",
		});

	const parser = getParser(parserType);

	if (!parser)
		return res.status(400).json({
			err: true,
			msg: "Invalid parser type.",
		});

	const dbGet = getDb(dbName);
	if (!dbGet)
		return res.status(400).json({
			err: true,
			msg: "Invalid data center.",
		});

	const { db, dir } = dbGet;
	const accessCfg = getAccessCfg(req.body, dbName);
	const parserOpts = getParserOpts(req.body, dbName, accessCfg);

	try {
		let query: ValtheraQuery;
		try {
			query = parser.parse(q, parserOpts);
		} catch (err) {
			return res.status(400).json({
				err: true,
				msg: err.message || "Invalid query.",
			});
		}
		if (!query) {
			return res.status(400).json({
				err: true,
				msg: "Invalid query.",
			});
		}

		const type = query.method;

		if (type === "relation-find") {
			const result = await runRelationQuery(
				req.user._id,
				accessCfg,
				query.relation,
				res,
			);
			if (result === false) return;
			return res.json({
				err: false,
				result,
			});
		}

		if (!isKnownOp(type))
			return res.status(400).json({
				err: true,
				msg: "invalid type",
			});

		if (!db[type] || typeof db[type] !== "function")
			return res.status(400).json({
				err: true,
				msg: "invalid type",
			});

		if (!(await checkPermission(req.user._id, type, dbName)))
			return res.status(403).json({
				err: true,
				msg: "access denied",
			});

		if (type === "getCollections") {
			const collections = await db.getCollections();
			return res.json({
				err: false,
				result: collections,
			});
		}

		if (!query.query || typeof query.query !== "object")
			return res.status(400).json({
				err: true,
				msg: "args is required",
			});

		const collection = query.query.collection;

		if (!collection)
			return res.status(400).json({
				err: true,
				msg: "collection is required",
			});

		if (!isPathSafe(runtime_dir, dir, collection))
			return res.status(400).json({
				err: true,
				msg: "invalid collection",
			});

		const result = await db[type](query.query);
		return res.json({
			err: false,
			result,
		});
	} catch (err) {
		logger.error(err);
		res.status(500).json({
			err: true,
			msg: err.message,
		});
	}
});

export default router;
