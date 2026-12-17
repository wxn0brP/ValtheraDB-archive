# Squirrel

ValtheraDB-Squirrel is an AP routing layer over low unreliable storage nodes, with no consistency or durability guarantees.

## How it works

### Routing

Fully compatible with the ValtheraDB server API. Squirrel sits between the client and storage nodes, resolving the target server for each request and responding with a `307` redirect to the correct node.

```
client -> Squirrel (hash _id -> server) -> 307 redirect -> ValtheraDB node
```

### Epochs

Timestamped snapshots of the cluster's server list. Documents are routed based on which epoch was active when their `_id` was generated. New epochs are created on first start or when the server list changes.

### AP over CA

When the primary server is down, writes are queued on a catchup node in `__squirrel_catchup` with the operation type and timestamp. The original server retrieves and replays them via `POST /squirrel/welcome-back`, which replays each operation using the stored `op` type, then cleans up the catchup entries.

### Full Scan

When no `_id` is present and `SQUIRREL_ALLOW_FULL_SCAN=true`, Squirrel broadcasts the operation to all servers. `count` returns the sum of the counts reported by every reachable server.

### Bulk Add

`bulkAdd` is routed per entry: each document is written to the server (or replica set) owning its `_id`, queueing catchup writes for down replicas. Entries without an `_id` (only with `id_gen: false`) are broadcast to all servers. The response contains every written document.

### Consistent Hashing

New epochs use a virtual-node hash ring instead of modulo hashing, so adding or removing a server moves only the keys that map to the changed part of the ring. The virtual node count is stored with the epoch, and epochs written by older versions keep using modulo hashing. This changes routing only. Data is never migrated between epochs.

### Health and Circuit Breaker

Server availability is cached for `SQUIRREL_HEALTH_TTL` milliseconds. After `SQUIRREL_HEALTH_FAILURE_THRESHOLD` failed checks a server is marked down for `SQUIRREL_HEALTH_OPEN_MS`, doubling on each further failure up to `SQUIRREL_HEALTH_MAX_OPEN_MS`. A successful catchup replay resets the state immediately. Any successful client call to a previously marked down server also resets it, so a recovered node returns to rotation without waiting for the backoff. Only reachable servers enter a new epoch.

### Quorum and Read Repair

With replication enabled, `SQUIRREL_READ_QUORUM` and `SQUIRREL_WRITE_QUORUM` set the minimum number of replicas that must answer a read or accept a write. Both accept a number or `majority`. They are optional: when unset, Squirrel keeps its original best-effort behavior. `find` and `findOne` write the winning version back to replicas that returned an older `_squirrel` timestamp. Set `SQUIRREL_READ_REPAIR=false` to disable it, or use `SQUIRREL_READ_REPAIR_RATE` to sample it.

`SQUIRREL_QUORUM_MODE` decides what happens when the configured quorum is not reached. `best-effort` ignores the target and returns whatever is available. `soft`, the default, still returns the result but adds `degraded: true` and a `quorum` block with `required`, `actual` and `mode` to the response, and increments `squirrel_quorum_degraded_total`. `strict` throws a quorum error instead. Different applications can pick the strategy that fits them.

### Catchup Replay

Every queued operation gets an `opId`. Replayed ids are recorded in `__squirrel_catchup_done`, so a replay interrupted by a restart cannot apply the same operation twice. Entries older than `SQUIRREL_CATCHUP_TTL` are dropped. Concurrent `welcome-back` calls for the same server share a single replay. Adjacent `add` entries are replayed with `bulkAdd`.

Reads are no longer rejected when the primary is down and `SQUIRREL_READ_FALLBACK` is enabled, which is the default. `find` and `findOne` are broadcast to the remaining servers and duplicate `_id` values are resolved by the newest `_squirrel` timestamp. Collection reads use the same fan-out as full scan. Set `SQUIRREL_READ_FALLBACK=false` to keep the old error response.

### Forward Mode

With `SQUIRREL_FORWARD_MODE=true`, Squirrel calls the target node itself instead of returning a `307`. This is useful for clients that do not preserve the method and body on redirect. `SQUIRREL_FORWARD_TIMEOUT` bounds the call.

### Admin Endpoints

Set `SQUIRREL_ADMIN_AUTH` (or reuse `LOG_AUTH`) to enable:

| Endpoint | Description |
|----------|-------------|
| `GET /squirrel/health` | Readiness, per-server availability, circuit state |
| `GET /squirrel/topology` | Known servers and epochs |
| `GET /squirrel/epochs` | List epochs |
| `POST /squirrel/epochs` | Create a new epoch from the current server list |
| `GET /squirrel/catchup?to=<id>` | Inspect queued operations |
| `GET /squirrel/metrics` | Prometheus text metrics |

### Collection Operations

Collection operations (`getCollections`, `capabilities`, `ensureCollection`, `removeCollection`, `issetCollection`) are special cases that operate on collections rather than documents. They never have an `_id` and always require full scan.

| Operation | Behavior |
|-----------|----------|
| `getCollections` | Aggregates collection names from all servers, returns deduplicated list |
| `capabilities` | Intersects adapter capabilities of all reachable servers |
| `ensureCollection` | Creates the collection on all servers |
| `removeCollection` | Removes the collection from all servers |
| `issetCollection` | Returns `true` if the collection exists on any server |

### Migration and rebalance

Data is not migrated between epochs by default. Set `SQUIRREL_MIGRATION_ENABLED=true` to opt in. Rebalance resolves every document with the newest epoch, copies it to the owning server (or to the whole replica set when replication is enabled) and removes it from servers that no longer own it. Internal `__squirrel*` collections are never migrated.

Normally `getServerForId()` picks the epoch from the timestamp embedded in `_id`, so an old document keeps its old routing forever. With migration enabled this would send reads to the old node after the document was moved. `SQUIRREL_MIGRATION_ROUTE_LATEST=true` (the default when migration is on) makes routing use the newest epoch for every id instead, which keeps it consistent with the migrated placement. Set it to `false` only if you keep the old copies by setting `SQUIRREL_MIGRATION_DELETE_SOURCE=false`.

`SQUIRREL_MIGRATION_MODE` controls when it runs: `manual` only on request, `on-epoch-change` after a new epoch is created, `on-startup` after initial sync. With `SQUIRREL_MIGRATION_DELETE_SOURCE=false` the old copies are kept, which makes the operation additive and lets you verify the result before cleaning up.

Manual runs use the admin endpoint:

```
POST /squirrel/rebalance
```

The body may contain `dryRun`, `deleteSource` and `collections`. The response reports `scanned`, `moved`, `copied`, `removed`, `skipped` and `errors`. A dry run returns the same plan without writing anything.

## Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SQUIRREL_DB` | Yes | - | Database name |
| `SQUIRREL_AUTH` | Yes | - | Auth token |
| `SQUIRREL_SEEDS` / `SQUIRREL_SEED_<N>` | Yes | - | Space-separated seed URLs. Add `?zone=<name>` to spread replicas across zones |
| `SQUIRREL_ALLOW_FULL_SCAN` | No | `false` | Query without `_id`, broadcast to all servers |
| `SQUIRREL_ALLOW_CATCHUP_SERVER` | No | `false` | Queue writes on catchup when primary is down |
| `SQUIRREL_REPLICATION_ENABLED` | No | `false` | Read from and write to all replicas of an `_id` |
| `SQUIRREL_REPLICATION_FACTOR` | No | `3` | Number of replicas per document |
| `SQUIRREL_AUTO_SYNC_ON_STARTUP` | No | `true` | Replay catchup entries for up servers at startup |
| `SQUIRREL_HEALTH_TTL` | No | `2000` | Cached availability lifetime in milliseconds |
| `SQUIRREL_HEALTH_FAILURE_THRESHOLD` | No | `3` | Failed checks before opening the circuit |
| `SQUIRREL_HEALTH_OPEN_MS` | No | `30000` | Initial circuit open duration |
| `SQUIRREL_HEALTH_MAX_OPEN_MS` | No | `300000` | Maximum circuit open duration |
| `SQUIRREL_SCAN_CONCURRENCY` | No | `8` | Parallel requests per full scan |
| `SQUIRREL_READ_QUORUM` | No | - | Minimum successful replica reads, number or `majority` |
| `SQUIRREL_WRITE_QUORUM` | No | - | Minimum successful replica writes, number or `majority` |
| `SQUIRREL_QUORUM_MODE` | No | `soft` | `best-effort`, `soft` (degraded flag) or `strict` (error) |
| `SQUIRREL_READ_FALLBACK` | No | `true` | Serve reads from remaining servers when the primary is down |
| `SQUIRREL_READ_REPAIR` | No | follows replication | Write the winning version back to stale replicas |
| `SQUIRREL_READ_REPAIR_RATE` | No | `1` | Fraction of reads that trigger repair |
| `SQUIRREL_CATCHUP_TTL` | No | `86400000` | Drop queued operations older than this, in milliseconds |
| `SQUIRREL_VNODES` | No | `128` | Virtual nodes per server in new epochs |
| `SQUIRREL_CLIENT_RETRIES` | No | `0` for writes, `2` for reads | Retries for backend calls |
| `SQUIRREL_CLIENT_TIMEOUT` | No | `5000` | Backend call timeout in milliseconds |
| `SQUIRREL_FORWARD_MODE` | No | `false` | Proxy to the target node instead of returning `307` |
| `SQUIRREL_FORWARD_TIMEOUT` | No | `5000` | Forwarded call timeout in milliseconds |
| `SQUIRREL_ADMIN_AUTH` | No | `LOG_AUTH` | Admin token for admin and metrics endpoints |
| `SQUIRREL_MIGRATION_ENABLED` | No | `false` | Enable document migration between epochs |
| `SQUIRREL_MIGRATION_MODE` | No | `manual` | `manual`, `on-epoch-change` or `on-startup` |
| `SQUIRREL_MIGRATION_DELETE_SOURCE` | No | `true` | Remove documents from servers that no longer own them |
| `SQUIRREL_MIGRATION_ROUTE_LATEST` | No | `true` | With migration on, resolve every id against the newest epoch |
| `SQUIRREL_MIGRATION_COLLECTIONS` | No | all except `__squirrel*` | Comma-separated collection whitelist |
| `LOG_LEVEL` | No | `info` | Base log level (`debug`, `info`, `warn`, `error`) |
| `LOG_LEVEL_FILE` | No | `LOG_LEVEL` | File log level |
| `LOG_FILE` | No | - | Log file path (disabled if not set) |
| `LOG_TIMESTAMP` | No | `true` | Add ISO timestamp to log lines |
| `LOG_AUTH` | No | - | Admin token for log endpoints (endpoints disabled if not set) |

## Usage

1. `cp .env.example .env`

2. Edit .env, or manage it in the browser configurator:
    ```bash
    bun run env
    ```
    Open `http://127.0.0.1:14416`.

3. With Node
    ```bash
    npm install
    npm run build
    npm start
    ```

3. With Bun
    ```bash
    bun install
    bun run src/index.ts
    ```

## License

MIT
