# @wxn0brp/db-spec-log

An append-only log storage adapter for ValtheraDB. Data is stored in binary segments (`seg-000000.log`), one directory per collection.
This is a specialized adapter.

> **Note:** A document is a log entry `{ _id: string, l: string }`. Other fields are discarded.

## Installation

```bash
bun add @wxn0brp/db-spec-log @wxn0brp/db-core
```

## Usage

```ts
import { createLogValthera } from "@wxn0brp/db-spec-log";

const db = createLogValthera<"events">("./data");

await db.events.add({ _id: "evt-1", l: "user signed in" });

const events = await db.events.find({ l: "user signed in" });

await db.events.updateOne({ _id: "evt-1" }, { l: "user signed out" });
await db.events.remove({ _id: "evt-1" });

await db.close();
```

Updates and removes append a tombstone; existing records are never rewritten. Reads replay all segments, so this fits small and medium append-heavy logs.

## License

MIT
