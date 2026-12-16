# ValtheraDB Query Processor

`@wxn0brp/db-string-query` parses SQL-like strings into ValtheraDB commands. It
covers a practical subset of SQL, not full SQL.

## Installation

```bash
npm install @wxn0brp/db-string-query
```

`@wxn0brp/db-core` is an optional peer dependency that provides the query types.

## Usage

```typescript
import { ValtheraDbParsers } from "@wxn0brp/db-string-query";

const sqlParser = new ValtheraDbParsers.sql();

const parsedQuery = sqlParser.parse("SELECT * FROM users WHERE id = 1");
// {
//   method: 'find',
//   query: { collection: 'users', search: { id: 1 }, findOpts: {}, dbFindOpts: {} }
// }
```

`parse(query, opts?)` returns `{ method, query, relation? }`. `method` names the
ValtheraDB method and `query` is its argument, for example
`db.find(parsedQuery.query)`.

`parseAll(query, opts?)` returns an array of results for semicolon-separated
statements. `parse` rejects multiple statements and points to `parseAll`.
Line (`--`) and block (`/* ... */`) comments are stripped before parsing, as are
leading and repeated trailing semicolons.

## Commands

| SQL command                  | ValtheraDB method                    |
| ---------------------------- | ------------------------------------ |
| `SELECT`                     | `find` (`count` for `COUNT(*)`)      |
| `SELECT ... JOIN`            | `relation-find`                      |
| `INSERT`                     | `add` / `bulkAdd`                    |
| `INSERT ... SET`             | `add`                                |
| `INSERT ... ON DUPLICATE KEY` | `updateOneOrAdd` / `toggleOne`      |
| `INSERT ... ON CONFLICT DO UPDATE` | `updateOneOrAdd`               |
| `UPDATE`                     | `update`                             |
| `DELETE`                     | `remove`                             |
| `GET COLLECTIONS`            | `getCollections`                     |
| `CREATE TABLE`               | `ensureCollection`                   |
| `DROP TABLE`                 | `removeCollection`                   |
| `EXISTS TABLE`               | `issetCollection`                    |
| `CREATE INDEX`               | `createIndex`                        |
| `DROP INDEX`                 | `removeIndex`                        |

`TABLE` and `COLLECTION` are synonyms, as are `IF NOT EXISTS` and `IF EXISTS`.
Trailing semicolons are stripped.

## SELECT

```sql
SELECT name, email FROM users WHERE active = 1 ORDER BY name DESC LIMIT 10 OFFSET 20
```

-   Projection: `*`, a column list, `DISTINCT field`, or `* EXCLUDE a, b`.
-   WHERE: `=`, `<`, `>`, `<=`, `>=`, `!=`/`<>`, `IN`/`NOT IN`/`ANY`/`NOT ANY`
    (`NOT ANY` maps to `$nin`), `ALL`/`NOT ALL` (`$arrIncAll`), `IS [NOT] NULL`,
    `IS [NOT] TYPE string|number|boolean|...`, `EXISTS`/`NOT EXISTS`, `SIZE n`,
    `LIKE`/`ILIKE` (with `%` and `_`), `BETWEEN`, plus `AND`, `OR`, unary `NOT`
    and parentheses.
-   `ORDER BY field [ASC|DESC]` (comma-separated fields are supported), or
    `ORDER BY random()`, `GROUP BY field[, ...]`, `LIMIT n`, `LIMIT offset, n`,
    `OFFSET n`, `REVERSE`.
-   Aggregates `MIN`, `MAX`, `AVG`, `SUM`, `COUNT` with an optional `AS alias`.
    Without one the parser derives the alias (`min_age`, `sum_price`, ...).
-   `COUNT(*)` must be used alone and maps to the `count` method.

String literals accept SQL's doubled quotes (`'O''Brien'`), and booleans use
`TRUE`/`FALSE`. `LIKE 'Jo%'` and `LIKE '%hn'` map to the cheaper core
`$startsWith`/`$endsWith` operators; patterns with wildcards on both sides stay
`$regex`.

Projection goes to `query.findOpts`; sorting, paging, grouping and aggregates go
to `query.dbFindOpts`.

### JOIN

When `opts.defaultDbKey` is set, a `JOIN ... ON` query resolves to
`relation-find`, with `[path, search, relations, findOpts, dbFindOpts]` in
`relation`. Without `defaultDbKey` the JOIN is ignored and a plain `find` is
returned. `INNER`, `LEFT`, `RIGHT`, `FULL` and `CROSS` (optionally with `OUTER`)
are accepted as synonyms; aliases use `AS` or a bare name, and paths resolve to
the real table name. An `ON` clause may contain several equalities joined by
`AND`; the first one that identifies the primary/foreign key is used.

```typescript
sqlParser.parse(
	"SELECT posts.*, users.name FROM posts JOIN users ON posts.userId = users.id WHERE posts.id = 1",
	{ defaultDbKey: "db" },
);
```

`tableDbMap` points joined tables at different databases:

```typescript
sqlParser.parse(query, {
	defaultDbKey: "defaultDb",
	tableDbMap: { comments: "blogDb" },
});
```

## INSERT, UPDATE, DELETE

```sql
INSERT INTO users (name, email) VALUES ('John', 'john@example.com')
INSERT INTO users (name, age) VALUES ('A', 1), ('B', 2)   -- bulkAdd
UPDATE users SET name = 'John' WHERE id = 1
DELETE FROM users WHERE id = 1
```

Multiple rows map to `bulkAdd`. `ON DUPLICATE KEY UPDATE ...` and PostgreSQL's
`ON CONFLICT (...) DO UPDATE SET ...` map to `updateOneOrAdd`, while
`ON DUPLICATE KEY DELETE` maps to `toggleOne`; all need exactly one row.
`ON CONFLICT DO NOTHING` is rejected because ValtheraDB has no skip-on-duplicate
method. `INSERT INTO users SET a = 1, b = 2` is accepted as an `add`.

`UPDATE` requires `WHERE`; use `WHERE 1` for a full update. `DELETE` without
`WHERE` clears the collection. Values may be single or double quoted, numeric
literals become numbers, and `TRUE`/`FALSE` become booleans. A self-referencing
assignment such as `SET count = count + 1` maps to core `$inc` (`-` maps to
`$dec`) and can be mixed with plain assignments.

## Collections and indexes

```sql
CREATE TABLE IF NOT EXISTS users
DROP TABLE IF EXISTS users
EXISTS TABLE users
CREATE UNIQUE INDEX IF NOT EXISTS uq ON users (email, age)
DROP INDEX uq ON users (email, age)
```

Index names may be wrapped in backticks; fields may use `/` for paths.

## Options

```typescript
interface Opts {
	defaultDbKey: string;
	tableDbMap?: Record<string, string>;
}
```

`defaultDbKey` is required to build relations for JOIN queries. `tableDbMap` maps
a table to the database key it lives in, falling back to `defaultDbKey`.

## Errors

Invalid input throws an `Error` with a descriptive message. Unknown commands
suggest the closest match, for example
`Unknown SQL command 'SELECTT'. Did you mean 'SELECT'?`. Empty queries,
unterminated string literals and multiple statements passed to `parse` are also
reported explicitly.

`HAVING`, subqueries and `LIMIT`/`ORDER BY` on `UPDATE` or `DELETE` are not
supported because the current ValtheraDB API has no equivalent.

## License

MIT. See [LICENSE](LICENSE).
