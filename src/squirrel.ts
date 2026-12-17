import { ValtheraRemote } from "@wxn0brp/db-client";
import {
	resolveRequestToken,
	toWolfToken,
} from "@wxn0brp/db-server-utils/auth";
import type { ValtheraCompatible } from "@wxn0brp/db-core/types/valthera";
import { Router } from "@wxn0brp/falcon-frame";
import { logger } from "./logger";
import { rebalance, RebalanceOptions } from "./migration";
import { registerAdmin } from "./router/admin";
import { registerGetData, welcomeBack } from "./router/getData";
import { registerLogs } from "./router/logs";
import { registerDbOp } from "./router/op";
import { TopologyManager } from "./topology";
import { AuthConfig, SquirrelConfig } from "./types";
import { DEFAULTS } from "./vars";

export type SquirrelClientProvider = (
	host: string,
	authConfig: AuthConfig,
) => ValtheraCompatible;

export class Squirrel {
	topology = new TopologyManager(this);
	_ready = false;
	clients = new Map<string, ValtheraCompatible>();

	constructor(
		public app: Router,
		public authConfig: AuthConfig,
		public config: SquirrelConfig,
		public clientProvider: SquirrelClientProvider = (host, authConfig) =>
			new ValtheraRemote({
				...authConfig,
				auth: authConfig.auth ? toWolfToken(authConfig.auth) : authConfig.auth,
				url: host,
			}),
	) {
		this.setupRoutes();
	}

	getClient(host: string) {
		if (!this.clients.has(host)) {
			const client = this.clientProvider(host, this.authConfig);
			this.clients.set(
				host,
				new Proxy(client, {
					get: (target, prop, receiver) => {
						const value = Reflect.get(target, prop, receiver);
						if (typeof value !== "function") return value;
						return async (...args: any[]) => {
							const result = await value.apply(target, args);
							if (this.topology.health.isDown(host))
								this.topology.health.invalidate(host);
							return result;
						};
					},
				}),
			);
		}
		return this.clients.get(host);
	}

	async init(seeds: string[]) {
		logger.info(
			"SYSTEM",
			"[V-SQR-09-02] Initializing Squirrel with seeds:",
			seeds.length,
		);
		await this.topology.init(seeds);
		logger.info(
			"SYSTEM",
			"[V-SQR-09-03] Squirrel initialized, servers:",
			this.topology.servers.size,
			"epochs:",
			this.topology.epochs.length,
		);

		if (this.config.replicationEnabled) {
			logger.info(
				"SYSTEM",
				"[V-SQR-09-04] Replication enabled. Factor:",
				this.config.replicationFactor,
			);
		}

		this._ready = true;

		if (this.config.autoSyncOnStartup) {
			await this.syncUpServers();
		}

		if (
			this.config.migrationEnabled &&
			(this.config.migrationMode ?? DEFAULTS.migrationMode) === "on-startup"
		) {
			logger.info("MIGRATION", "[V-SQR-18-03] Startup rebalance");
			await this.rebalance().catch(err => logger.error("MIGRATION", err));
		}
	}

	rebalance(options?: RebalanceOptions) {
		return rebalance(this, options);
	}

	async syncUpServers() {
		logger.info("SYNC", "[V-SQR-09-10] Starting auto-sync for up servers");
		for (const [serverId, server] of this.topology.servers) {
			const isUp = await this.topology.isServerUp(server.host);
			if (isUp) {
				logger.debug("SYNC", "[V-SQR-09-11] Server is up, syncing:", serverId);
				const result = await welcomeBack(this, serverId);
				if (result.err) {
					logger.warn(
						"SYNC",
						"[V-SQR-09-12] Sync failed for server:",
						serverId,
						result.msg,
					);
				} else {
					logger.debug(
						"SYNC",
						"[V-SQR-09-13] Sync completed for server:",
						serverId,
					);
				}
			} else {
				logger.debug(
					"SYNC",
					"[V-SQR-09-14] Server is down, skipping:",
					serverId,
				);
			}
		}
		logger.info("SYNC", "[V-SQR-09-15] Auto-sync completed");
	}

	setupRoutes() {
		const expectedAuth = this.authConfig.auth?.startsWith("_wolf_")
			? this.authConfig.auth.slice("_wolf_".length)
			: this.authConfig.auth;

		this.app.use((req, res, next) => {
			if (!this._ready)
				return res.status(503).json({
					err: true,
					msg: "Squirrel not ready",
				});
			next();
		});

		registerGetData(this);
		registerLogs(this);
		registerAdmin(this);

		this.app.use((req, res, next) => {
			const { db } = req.body;

			if (!db)
				return res.status(400).json({
					err: true,
					msg: "Missing db",
				});

			const authToken = resolveRequestToken(req)?.token;

			if (!authToken)
				return res.status(401).json({
					err: true,
					msg: "Missing auth",
				});

			if (db !== this.authConfig.name)
				return res.status(400).json({
					err: true,
					msg: "Unauthorized",
				});

			if (authToken !== expectedAuth)
				return res.status(401).json({
					err: true,
					msg: "Unauthorized",
				});

			next();
		});

		registerDbOp(this);
		logger.info("SYSTEM", "[V-SQR-09-01] Routes registered");
	}
}
