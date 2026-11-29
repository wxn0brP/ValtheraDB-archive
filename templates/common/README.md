# ___package___

___description___

## Installation

```bash
bun add ___package___
```

## Usage

```typescript
import { ___factory___ } from "___package___";
import { ValtheraClass } from "@wxn0brp/db-core";

const adapter = ___factory___();
const db = new ValtheraClass({ adapter });
```

## Development

```bash
bun install
bun run build
valthera-e2e
```

See the [adapter guide](https://github.com/wxn0brP/ValtheraDB/blob/master/valthera/docs/dev/adapter.md) for the contract details.

## License

MIT
