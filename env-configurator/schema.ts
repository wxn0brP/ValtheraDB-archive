export type FieldType =
	| "text"
	| "secret"
	| "number"
	| "bool"
	| "select"
	| "quorum";

export interface SelectOption {
	value: string;
	label: string;
}

export interface EnvField {
	key: string;
	type: FieldType;
	description: string;
	required?: boolean;
	default?: string;
	placeholder?: string;
	min?: number;
	max?: number;
	step?: number;
	integer?: boolean;
	options?: SelectOption[];
}

export interface EnvSection {
	id: string;
	title: string;
	kind?: "seeds" | "extras";
	description?: string;
	fields?: EnvField[];
}

const logLevelOptions: SelectOption[] = [
	{
		value: "debug",
		label: "debug",
	},
	{
		value: "info",
		label: "info",
	},
	{
		value: "warn",
		label: "warn",
	},
	{
		value: "error",
		label: "error",
	},
];

export const ENV_SECTIONS: EnvSection[] = [
	{
		id: "required",
		title: "Required",
		fields: [
			{
				key: "SQUIRREL_DB",
				type: "text",
				description: "Database name",
				required: true,
				placeholder: "db",
			},
			{
				key: "SQUIRREL_AUTH",
				type: "secret",
				description: "Auth token clients send with requests",
				required: true,
			},
		],
	},
	{
		id: "seeds",
		title: "Seed servers",
		kind: "seeds",
		description:
			"Space-separated seed URLs, for example http://server1@localhost:18881. Append ?zone=<name> to prefer replicas in different zones. Optional password in the URL is a percent-encoded redirect URL. At least one seed is required.",
	},
	{
		id: "optional",
		title: "Optional behavior",
		fields: [
			{
				key: "SQUIRREL_ALLOW_FULL_SCAN",
				type: "bool",
				description: "Query without _id and broadcast to all servers",
				default: "false",
			},
			{
				key: "SQUIRREL_ALLOW_CATCHUP_SERVER",
				type: "bool",
				description: "Queue writes on a backup server when the primary is down",
				default: "false",
			},
			{
				key: "SQUIRREL_AUTO_SYNC_ON_STARTUP",
				type: "bool",
				description: "Auto-sync catchup entries to up servers on startup",
				default: "true",
			},
		],
	},
	{
		id: "replication",
		title: "Replication",
		fields: [
			{
				key: "SQUIRREL_REPLICATION_ENABLED",
				type: "bool",
				description: "Replicate writes to multiple nodes",
				default: "false",
			},
			{
				key: "SQUIRREL_REPLICATION_FACTOR",
				type: "number",
				description: "Number of nodes to replicate data to",
				default: "3",
				min: 1,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_READ_QUORUM",
				type: "quorum",
				description: "Minimum successful replica reads, a number or majority",
				placeholder: "unset",
			},
			{
				key: "SQUIRREL_WRITE_QUORUM",
				type: "quorum",
				description: "Minimum successful replica writes, a number or majority",
				placeholder: "unset",
			},
			{
				key: "SQUIRREL_QUORUM_MODE",
				type: "select",
				description: "What happens when the quorum is not reached",
				default: "soft",
				options: [
					{
						value: "best-effort",
						label: "best-effort (ignore quorum)",
					},
					{
						value: "soft",
						label: "soft (return degraded flag)",
					},
					{
						value: "strict",
						label: "strict (return error)",
					},
				],
			},
			{
				key: "SQUIRREL_READ_FALLBACK",
				type: "bool",
				description:
					"Serve reads from remaining servers when the primary is down",
				default: "true",
			},
			{
				key: "SQUIRREL_READ_REPAIR",
				type: "select",
				description: "Write the winning version back to stale replicas",
				default: "",
				options: [
					{
						value: "",
						label: "Default (follows replication)",
					},
					{
						value: "true",
						label: "true",
					},
					{
						value: "false",
						label: "false",
					},
				],
			},
			{
				key: "SQUIRREL_READ_REPAIR_RATE",
				type: "number",
				description: "Fraction of reads that trigger repair",
				default: "1",
				min: 0,
				max: 1,
				step: 0.01,
			},
		],
	},
	{
		id: "routing",
		title: "Routing and health",
		fields: [
			{
				key: "SQUIRREL_VNODES",
				type: "number",
				description: "Virtual nodes per server in new epochs",
				default: "128",
				min: 1,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_HEALTH_TTL",
				type: "number",
				description: "Cached availability lifetime in milliseconds",
				default: "2000",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_HEALTH_FAILURE_THRESHOLD",
				type: "number",
				description: "Failed checks before opening the circuit",
				default: "3",
				min: 1,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_HEALTH_OPEN_MS",
				type: "number",
				description: "Initial circuit open duration in milliseconds",
				default: "30000",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_HEALTH_MAX_OPEN_MS",
				type: "number",
				description:
					"Maximum circuit open duration in milliseconds after backoff",
				default: "300000",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_SCAN_CONCURRENCY",
				type: "number",
				description: "Parallel requests per full scan",
				default: "8",
				min: 1,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_CATCHUP_TTL",
				type: "number",
				description: "Drop queued catchup operations older than this in ms",
				default: "86400000",
				min: 0,
				step: 1,
				integer: true,
			},
		],
	},
	{
		id: "migration",
		title: "Migration and rebalance",
		description:
			"Opt-in document movement between epochs. With migration enabled, every id is routed against the newest epoch so reads follow the migrated data.",
		fields: [
			{
				key: "SQUIRREL_MIGRATION_ENABLED",
				type: "bool",
				description: "Enable document migration between epochs",
				default: "false",
			},
			{
				key: "SQUIRREL_MIGRATION_MODE",
				type: "select",
				description: "When a rebalance is triggered",
				default: "manual",
				options: [
					{
						value: "manual",
						label: "manual (admin endpoint only)",
					},
					{
						value: "on-epoch-change",
						label: "on-epoch-change",
					},
					{
						value: "on-startup",
						label: "on-startup",
					},
				],
			},
			{
				key: "SQUIRREL_MIGRATION_ROUTE_LATEST",
				type: "bool",
				description:
					"Route every id against the newest epoch while migration is on",
				default: "true",
			},
			{
				key: "SQUIRREL_MIGRATION_DELETE_SOURCE",
				type: "bool",
				description:
					"Remove documents from servers that no longer own them",
				default: "true",
			},
			{
				key: "SQUIRREL_MIGRATION_COLLECTIONS",
				type: "text",
				description:
					"Comma-separated collection whitelist; empty means all except __squirrel*",
				placeholder: "users,orders",
			},
		],
	},
	{
		id: "client",
		title: "Client and forwarding",
		fields: [
			{
				key: "SQUIRREL_CLIENT_RETRIES",
				type: "number",
				description: "Retries for backend calls",
				placeholder: "0 for writes, 2 for reads",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_CLIENT_RETRY_BASE_DELAY",
				type: "number",
				description: "Base delay between backend retries in milliseconds",
				default: "50",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_CLIENT_RETRY_MAX_DELAY",
				type: "number",
				description: "Maximum delay between backend retries in milliseconds",
				default: "1000",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_CLIENT_TIMEOUT",
				type: "number",
				description: "Backend call timeout in milliseconds",
				default: "5000",
				min: 0,
				step: 1,
				integer: true,
			},
			{
				key: "SQUIRREL_FORWARD_MODE",
				type: "bool",
				description: "Proxy to the target node instead of returning 307",
				default: "false",
			},
			{
				key: "SQUIRREL_FORWARD_TIMEOUT",
				type: "number",
				description: "Forwarded call timeout in milliseconds",
				default: "5000",
				min: 0,
				step: 1,
				integer: true,
			},
		],
	},
	{
		id: "admin",
		title: "Admin",
		fields: [
			{
				key: "SQUIRREL_ADMIN_AUTH",
				type: "secret",
				description:
					"Admin token for /squirrel endpoints; falls back to LOG_AUTH when empty",
				placeholder: "uses LOG_AUTH when empty",
			},
		],
	},
	{
		id: "logging",
		title: "Logging",
		fields: [
			{
				key: "LOG_LEVEL",
				type: "select",
				description: "Base log level",
				default: "info",
				options: logLevelOptions,
			},
			{
				key: "LOG_FILE",
				type: "text",
				description: "Log file path; file logging is disabled when empty",
				placeholder: "./logs/squirrel.log",
			},
			{
				key: "LOG_LEVEL_FILE",
				type: "select",
				description: "Log level for the log file",
				default: "info",
				options: [
					{
						value: "",
						label: "Default (info)",
					},
					...logLevelOptions,
				],
			},
			{
				key: "LOG_TIMESTAMP",
				type: "bool",
				description: "Add an ISO timestamp to log lines",
				default: "true",
			},
			{
				key: "LOG_AUTH",
				type: "secret",
				description:
					"Admin token for log endpoints; endpoints are disabled when empty",
				placeholder: "disabled when empty",
			},
		],
	},
	{
		id: "extras",
		title: "Custom variables",
		kind: "extras",
		description:
			"Keys outside the Squirrel schema are preserved here and written back unchanged.",
	},
];

export const ALL_FIELDS: EnvField[] = ENV_SECTIONS.flatMap(
	section => section.fields ?? [],
);

export const FIELD_BY_KEY = new Map(ALL_FIELDS.map(field => [field.key, field]));

export const SEED_KEY_PATTERN = /^SQUIRREL_SEED(S|_[A-Za-z0-9_]+)$/;

export const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
