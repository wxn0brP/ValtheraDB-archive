export const squirrelTimeKey = "_squirrel";

export const COLLECTIONS = {
	SQUIRREL: "__squirrel",
	SQUIRREL_CATCHUP: "__squirrel_catchup",
	SQUIRREL_CATCHUP_DONE: "__squirrel_catchup_done",
};

export const NO_QUERY_OPS = new Set([
	"getCollections",
	"capabilities",
]);

export const TIMEOUTS = {
	SERVER_CHECK: 1500,
	CLIENT: 5000,
};

export const HTTP_STATUS = {
	MULTI_STATUS: 207,
	TEMPORARY_REDIRECT: 307,
};

export const DEFAULTS = {
	healthTtl: 2000,
	healthFailureThreshold: 3,
	healthOpenMs: 30_000,
	healthMaxOpenMs: 300_000,
	scanConcurrency: 8,
	readQuorum: 1,
	writeQuorum: 1,
	quorumMode: "soft",
	readRepair: true,
	readRepairRate: 1,
	catchupTtl: 86_400_000,
	vNodes: 128,
	clientRetries: 2,
	clientRetryBaseDelay: 50,
	clientRetryMaxDelay: 1000,
	clientTimeout: 5000,
	forwardTimeout: 5000,
	migrationEnabled: false,
	migrationMode: "manual" as const,
	migrationDeleteSource: true,
	migrationRouteToLatestEpoch: true,
};
