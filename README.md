# @wxn0brp/create-db-adapter

Scaffold generator for [ValtheraDB](https://github.com/wxn0brP/ValtheraDB) storage and specialized adapters.

It produces a ready-to-build package that follows the ecosystem conventions: the `db-storage-<name>` / `db-spec-<name>` naming, the `0.CA.B` version scheme, the `tsc && tsc-alias` build, the rusalka deploy workflow and the `valthera-e2e` compliance suite.

## Usage

```bash
bun create @wxn0brp/db-adapter
```

or run it directly:

```bash
bunx @wxn0brp/create-db-adapter -v a -n csv
```

Interactively (no flags) it opens a small TUI: pick the variant with the arrow keys, fill in the name and target directory, and toggle the extras with space. Pass both `--variant` and `--name` to skip the wizard entirely; other flags pre-fill the wizard and skip their own question.

## Variants

| Variant | Base | You implement |
| ------- | ---- | ------------- |
| `a` | `CustomAdapterBase` + `CustomFileCpu` | `read`/`write` and collection management |
| `b` | `AdapterBase` + custom `FileCpu` | the `FileCpu` interface |
| `c` | `AdapterBase` (full) | every CRUD method, query translation |
| `d` | `AdapterBase` (partial) | only the operations your data model supports |

Variants `a`, `b` and `c` produce a CRUD package (`db-storage-*`, keyword `vdb-adapter`). Variant `d` produces a specialized package (`db-spec-*`, keyword `vdb-spec`) with a pre-filled `valthera-e2e/config.json` skip list to trim.

See the [adapter guide](https://github.com/wxn0brP/ValtheraDB/blob/master/valthera/docs/dev/adapter.md) for the contract details.

## Options

```
-v, --variant <a|b|c|d>   Adapter variant
-n, --name <name>         Adapter name, e.g. postgres
-d, --dir <path>          Target directory (default: ./db-storage-<name>)
-s, --scope <@scope>      npm scope (default: lowercase NIT_USER)
    --author <author>     Package author (default: NIT_USER or OS username)
    --core <range>        Core version range (default: detected or ^0.13.0)
    --no-github           Skip the GitHub Actions workflow
    --no-e2e              Skip the valthera-e2e suite
    --no-install          Skip bun install after generating
-f, --force               Allow writing into a non-empty directory
    --dry-run             Print the file plan without writing
    --json                Machine-readable output (no wizard, no install)
-h, --help                Show this help
```

The author and npm scope use the same resolution as `nitl` from the dotfiles: `NIT_USER` when set, otherwise the OS username. The scope is the lowercase username, and the repository and homepage are derived from the author. Passing `--scope` or `--author` still overrides them.

## Generated layout

```
package.json  tsconfig.json  biome.json  suglite.json5  .gitignore
README.md  LICENSE  rusalka/build.ts  .github/workflows/build.yml
src/version.ts  src/index.ts  src/...
valthera-e2e/index.ts  valthera-e2e/tsconfig.json  valthera-e2e/config.json
```

Every `src/index.ts` exports a `create<Name>Adapter` factory plus a `DYNAMIC` map (`{ def: create<Name>Adapter }`) so the package works with `@wxn0brp/db-resolver` (`VDB()`). Add extra keys to `DYNAMIC` only for explicit variants.

## Templates

The generated content lives as real files under `templates/`, not as strings in `src`. The generator walks and copies them, replacing `___token___` placeholders (`___pascal___`, `___package___`, `___version___`, `___keyword___`, ...). The delimiter is a valid TypeScript identifier so the templates parse cleanly in an editor or compiler.

- `templates/common/` is copied first, `templates/<variant>/` second; a file in the variant directory overrides the same path in `common/` (used by variant `d` to ship a pre-filled `valthera-e2e/config.json`).
- A trailing `.tmpl` in a template path is stripped on output. It is used for files that tooling would otherwise treat specially, such as `biome.json` and `tsconfig.json`.
- `--no-github` excludes the `.github/` prefix, `--no-e2e` excludes `valthera-e2e/`.

To change what gets generated, edit the template file. To change variant facts (kind, keyword, prompt text), edit `src/variants.ts`.

## Programmatic API

```typescript
import { buildPlan, writePlan, resolveOptions } from "@wxn0brp/create-db-adapter";
```

`buildPlan` returns an in-memory `{ path, content }[]` without touching the filesystem, which makes it easy to inspect or test.

## License

MIT
