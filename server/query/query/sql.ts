import { isKnownOp } from "@wxn0brp/db-core/utils/opKind";
import { ValtheraQuery } from "@wxn0brp/db-string-query/types";
import { RouteHandler } from "@wxn0brp/falcon-frame";
import { runtime_dir } from "../../init/vars";
import { isPathSafe } from "../../utils/path";
import logger from "../../utils/logger";
import { checkPermission } from "../../utils/perm";
import { runRelationQuery } from "../relation";
import { getAccessCfg, getDb, getParserOpts, ValtheraParsers } from "./utils";

function formatSqlResult(type: string, result: any) {
	if (type === "find" || type === "findOne" || type === "relation-find") {
		const data = Array.isArray(result)
			? result
			: [
					result,
				];
		const keys = Object.keys(Object.assign({}, ...data));
		return {
			err: false,
			result: {
				columns: keys,
				rows: data.map(d => keys.map(k => d[k] || null)),
			},
		};
	}

	return {
		err: false,
		result: {
			columns: [
				"affected_rows",
			],
			rows: [
				[
					1,
				],
			],
		},
	};
}

export const sqlProxy: RouteHandler = async (req, res) => {
	if (!req.body.query)
		return res.status(400).json({
			err: true,
			msg: "query is required",
		});

	if (!req.body.db)
		return res.status(400).json({
			err: true,
			msg: "db is required",
		});

	const parser = ValtheraParsers.sql;
	const accessCfg = getAccessCfg(req.body, req.body.db);
	const opts = getParserOpts(req.body, req.body.db, accessCfg);

	let query: ValtheraQuery;
	try {
		query = parser.parse(req.body.query, opts);
	} catch (err) {
		return res.status(400).json({
			err: true,
			msg: err.message || "Invalid query",
		});
	}
	if (!query)
		return res.status(400).json({
			err: true,
			msg: "Invalid query",
		});

	try {
		const type = query.method;

		if (type === "relation-find") {
			const result = await runRelationQuery(
				req.user._id,
				accessCfg,
				query.relation,
				res,
			);
			if (result === false) return;
			return formatSqlResult(type, result);
		}

		if (!isKnownOp(type))
			return res.status(400).json({
				err: true,
				msg: "Invalid query",
			});

		if (!(await checkPermission(req.user._id, type, req.body.db))) {
			return res.status(403).json({
				err: true,
				msg: "access denied",
			});
		}

		const dbData = getDb(req.body.db);
		if (!dbData) {
			return res.status(400).json({
				err: true,
				msg: "Invalid data center.",
			});
		}

		const { db, dir } = dbData;

		if (!query.query || typeof query.query !== "object") {
			return res.status(400).json({
				err: true,
				msg: "args is required",
			});
		}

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

		return formatSqlResult(type, result);
	} catch (err) {
		logger.error(err);
		return res.status(500).json({
			err: true,
			msg: err.message,
		});
	}
};
