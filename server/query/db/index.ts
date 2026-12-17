import { getQuery } from "@wxn0brp/db-server-utils/query";
import { RouteHandler, Router } from "@wxn0brp/falcon-frame";
import { dbLogic } from "./logic";

const router = new Router();

router.post("/:type", async (req, res) => {
	const result = await dbLogic({
		type: req.params.type,
		dbName: req.body.db,
		userId: req.user._id,
		query: getQuery(req),
		undefinedPaths: req.body.undefinedPaths,
	});

	result.ff(res);
});

router.post("/:db/:type", async (req, res) => {
	const collection = req.query?.c || "";

	const result = await dbLogic({
		type: req.params.type,
		dbName: req.params.db,
		userId: req.user._id,
		query: {
			collection,
			...getQuery(req),
		},
		undefinedPaths: req.body.undefinedPaths,
	});

	result.ff(res);
});

export const rootRouter: RouteHandler = async (req, res) => {
	const result = await dbLogic({
		type: req.body.op,
		dbName: req.body.db,
		userId: req.user._id,
		query: getQuery(req),
		undefinedPaths: req.body.undefinedPaths,
	});

	result.ff(res);
};

export default router;
