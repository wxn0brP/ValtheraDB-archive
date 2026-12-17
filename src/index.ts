import FalconFrame from "@wxn0brp/falcon-frame";
import { logger } from "./logger";
import { Squirrel } from "./squirrel";
import { collectSeeds } from "./utils";

const num = (name: string) => {
	const value = process.env[name];
	if (!value) return undefined;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : undefined;
};

const quorum = (name: string) => {
	const value = process.env[name];
	if (!value) return undefined;
	if (value === "majority") return "majority" as const;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : undefined;
};

const quorumMode = process.env.SQUIRREL_QUORUM_MODE;
const validQuorumModes = [
	"best-effort",
	"soft",
	"strict",
];
const parsedQuorumMode =
	quorumMode && validQuorumModes.includes(quorumMode)
		? (quorumMode as "best-effort" | "soft" | "strict")
		: undefined;
if (quorumMode && !parsedQuorumMode)
	logger.warn("SYSTEM", "Invalid SQUIRREL_QUORUM_MODE:", quorumMode);

const migrationMode = process.env.SQUIRREL_MIGRATION_MODE;
const validMigrationModes = ["manual", "on-epoch-change", "on-startup"];
const parsedMigrationMode =
	migrationMode && validMigrationModes.includes(migrationMode)
		? (migrationMode as "manual" | "on-epoch-change" | "on-startup")
		: undefined;
if (migrationMode && !parsedMigrationMode)
	logger.warn("SYSTEM", "Invalid SQUIRREL_MIGRATION_MODE:", migrationMode);

const app = new FalconFrame();
app.setOrigin("*");
app.l(14415);

const squirrel = new Squirrel(
	app,
	{
		name: process.env.SQUIRREL_DB,
		auth: process.env.SQUIRREL_AUTH,
	},
	{
		allowFullScan: process.env.SQUIRREL_ALLOW_FULL_SCAN === "true",
		allowCatchupServer: process.env.SQUIRREL_ALLOW_CATCHUP_SERVER === "true",
		replicationEnabled: process.env.SQUIRREL_REPLICATION_ENABLED === "true",
		replicationFactor: +process.env.SQUIRREL_REPLICATION_FACTOR || 3,
		autoSyncOnStartup: process.env.SQUIRREL_AUTO_SYNC_ON_STARTUP !== "false",
		healthTtl: num("SQUIRREL_HEALTH_TTL"),
		healthFailureThreshold: num("SQUIRREL_HEALTH_FAILURE_THRESHOLD"),
		healthOpenMs: num("SQUIRREL_HEALTH_OPEN_MS"),
		healthMaxOpenMs: num("SQUIRREL_HEALTH_MAX_OPEN_MS"),
		scanConcurrency: num("SQUIRREL_SCAN_CONCURRENCY"),
		readQuorum: quorum("SQUIRREL_READ_QUORUM"),
		writeQuorum: quorum("SQUIRREL_WRITE_QUORUM"),
		quorumMode: parsedQuorumMode,
		readFallback: process.env.SQUIRREL_READ_FALLBACK !== "false",
		readRepair:
			process.env.SQUIRREL_READ_REPAIR === "true" ||
			(process.env.SQUIRREL_READ_REPAIR !== "false" &&
				process.env.SQUIRREL_REPLICATION_ENABLED === "true"),
		readRepairRate: num("SQUIRREL_READ_REPAIR_RATE"),
		catchupTtl: num("SQUIRREL_CATCHUP_TTL"),
		vNodes: num("SQUIRREL_VNODES"),
		clientRetries: num("SQUIRREL_CLIENT_RETRIES"),
		clientRetryBaseDelay: num("SQUIRREL_CLIENT_RETRY_BASE_DELAY"),
		clientRetryMaxDelay: num("SQUIRREL_CLIENT_RETRY_MAX_DELAY"),
		clientTimeout: num("SQUIRREL_CLIENT_TIMEOUT"),
		forwardMode: process.env.SQUIRREL_FORWARD_MODE === "true",
		forwardTimeout: num("SQUIRREL_FORWARD_TIMEOUT"),
		migrationEnabled: process.env.SQUIRREL_MIGRATION_ENABLED === "true",
		migrationMode: parsedMigrationMode,
		migrationDeleteSource:
			process.env.SQUIRREL_MIGRATION_DELETE_SOURCE !== "false",
		migrationRouteToLatestEpoch:
			process.env.SQUIRREL_MIGRATION_ROUTE_LATEST !== "false",
		migrationCollections: process.env.SQUIRREL_MIGRATION_COLLECTIONS
			? process.env.SQUIRREL_MIGRATION_COLLECTIONS.split(",")
					.map(item => item.trim())
					.filter(Boolean)
			: undefined,
	},
);

squirrel.init(collectSeeds());
