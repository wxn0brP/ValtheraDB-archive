import { RouteHandler } from "@wxn0brp/falcon-frame";
import { logger } from "../logger";
import { metrics } from "../metrics";
import { fullScanReq } from "./fullScan";
import { Squirrel } from "../squirrel";
import { COLLECTIONS } from "../vars";

export function registerAdmin(squirrel: Squirrel) {
	const token = process.env.SQUIRREL_ADMIN_AUTH || process.env.LOG_AUTH;

	if (!token) {
		logger.warn(
			"ADMIN",
			"SQUIRREL_ADMIN_AUTH not set, admin endpoints disabled",
		);
		return;
	}

	const authMiddleware: RouteHandler = (req, res, next) => {
		const request = req as any;
		const supplied =
			request.body?.auth || req.headers.authorization?.replace("Bearer ", "");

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

	squirrel.app.get("/squirrel/health", authMiddleware, async () => {
		const servers = await Promise.all(
			[
				...squirrel.topology.servers.values(),
			].map(async server => ({
				id: server.id,
				host: server.host,
				up: await squirrel.topology.isServerUp(server.host),
			})),
		);
		return {
			err: false,
			ready: squirrel._ready,
			servers,
			health: squirrel.topology.health.snapshot(),
		};
	});

	squirrel.app.get("/squirrel/topology", authMiddleware, async () => {
		return {
			err: false,
			servers: [
				...squirrel.topology.servers.values(),
			],
			epochs: squirrel.topology.epochs,
		};
	});

	squirrel.app.get("/squirrel/epochs", authMiddleware, async () => ({
		err: false,
		epochs: squirrel.topology.epochs,
	}));

	squirrel.app.post("/squirrel/epochs", authMiddleware, async () => {
		await squirrel.topology.initNewEpoch();
		return {
			err: false,
			epochs: squirrel.topology.epochs,
		};
	});

	squirrel.app.post(
		"/squirrel/rebalance",
		authMiddleware,
		async (req: any, res: any) => {
			if (!squirrel.config.migrationEnabled)
				return res.status(400).json({
					err: true,
					msg: "Migration is disabled",
				});

			const body = req.body ?? {};
			const result = await squirrel.rebalance({
				dryRun: body.dryRun === true,
				deleteSource: body.deleteSource !== false,
				collections: Array.isArray(body.collections)
					? body.collections
					: undefined,
			});
			return {
				err: false,
				...result,
			};
		},
	);

	squirrel.app.get("/squirrel/catchup", authMiddleware, async (req: any) => {
		const to = req.query?.to;
		const rows: any[] = await fullScanReq(
			squirrel,
			{
				collection: COLLECTIONS.SQUIRREL_CATCHUP,
				search: to
					? {
							to,
						}
					: {},
			},
			"find",
		);
		return {
			err: false,
			count: rows.length,
			entries: rows,
		};
	});

	squirrel.app.get("/squirrel/metrics", authMiddleware, async (req, res) => {
		for (const [id, server] of squirrel.topology.servers) {
			metrics.set(
				"squirrel_server_up",
				{
					server: id,
				},
				(await squirrel.topology.isServerUp(server.host)) ? 1 : 0,
			);
		}
		res.ct("text/plain").send(metrics.render());
	});
}
