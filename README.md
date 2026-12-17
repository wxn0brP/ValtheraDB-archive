# @wxn0brp/db-server-utils

Small helpers shared by ValtheraDB servers built on [ValtheraDB](https://github.com/wxn0brP/ValtheraDB) and [FalconFrame](https://github.com/wxn0brP/FalconFrame).

## Usage

Every helper is exported from the package root, or from its own submodule (`auth`, `query`, `wire`).

### Auth

```typescript
import { resolveRequestToken, toWolfToken } from "@wxn0brp/db-server-utils";

const resolved = resolveRequestToken(req);
// { token: "secret", wolf: true } or null

if (!resolved) return res.status(401).json({ err: true, msg: "access denied" });

const stored = toWolfToken(process.env.WOLF_TOKEN!);
```

`resolveRequestToken` reads `body.auth` first, then the `authorization` header (with an optional `Bearer ` prefix and `_wolf_` marker). The marker is stripped from the returned token; `toWolfToken` adds it back for comparison.

### Query

```typescript
import {
	deserializeRegex,
	findUndefinedPaths,
	getQuery,
	restoreUndefined,
	serializeRegex,
} from "@wxn0brp/db-server-utils";

const query = getQuery(req); // body.query, body.params[0], body.params or {}
const wireQuery = serializeRegex(query); // RegExp -> { source, flags }
const liveQuery = deserializeRegex(wireQuery); // back to RegExp

const undefinedPaths = findUndefinedPaths(query); // e.g. [["updater", "name"]]
restoreUndefined(liveQuery, undefinedPaths); // re-apply `undefined` after JSON transport
```

Regex conversion walks `$regex` fields, including those nested in `$and`, `$or` and `$not`. `restoreUndefined` validates every path and rejects prototype-polluting keys.

### Wire

```typescript
import { Codes, Response, errorWire } from "@wxn0brp/db-server-utils";

return new Response()
	.e(Codes.QUERY_REQ, 400)
	.ff(res);

return new Response()
	.r({ _id: "1", name: "Ada" })
	.ff(res);

return new Response().error(err).ff(res); // copies ValtheraDB code, suggestion and context

catch (err) {
	return res.json(errorWire(err));
}
```

`Response.e` sets an error message and status, `Response.r` sets a result, and `Response.error` maps a thrown value, preserving ValtheraDB error metadata when present. `ff` writes the final JSON to a FalconFrame response. `Codes` holds the common validation messages used by the server endpoints.

## License

MIT
