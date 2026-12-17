export interface ServerInfo {
	id: string;
	host: string;
	redirectHost?: string;
	zone?: string;
}

export interface Epoch {
	start: number;
	serverIds: string[];
	vnodes?: number;
}

export interface SquirrelConfigDbEntry {
	_id: "server" | "epoch";
	v: string;
}

export interface AuthConfig {
	name: string;
	auth: string;
}

export interface SquirrelConfig {
	allowFullScan: boolean;
	allowCatchupServer: boolean;
	replicationEnabled: boolean;
	replicationFactor: number;
	autoSyncOnStartup: boolean;
	healthTtl?: number;
	healthFailureThreshold?: number;
	healthOpenMs?: number;
	healthMaxOpenMs?: number;
	scanConcurrency?: number;
	readQuorum?: number | "majority";
	writeQuorum?: number | "majority";
	quorumMode?: "best-effort" | "soft" | "strict";
	readFallback?: boolean;
	readRepair?: boolean;
	readRepairRate?: number;
	catchupTtl?: number;
	vNodes?: number;
	clientRetries?: number;
	clientRetryBaseDelay?: number;
	clientRetryMaxDelay?: number;
	clientTimeout?: number;
	forwardMode?: boolean;
	forwardTimeout?: number;
	migrationEnabled?: boolean;
	migrationMode?: MigrationMode;
	migrationDeleteSource?: boolean;
	migrationRouteToLatestEpoch?: boolean;
	migrationCollections?: string[];
}

export type MigrationMode = "manual" | "on-epoch-change" | "on-startup";

export interface ServerEpochInfo {
	server: ServerInfo;
	epoch: Epoch;
	idx: number;
}

export interface CatchupEntry {
	to: string;
	v: any;
	time: number;
	op: string;
	opId?: string;
	expiresAt?: number;
}
