# PostgreSQL storage, queries and server setup

[Project overview](../README.md) · [Quick start](../README.md#quick-start) · [CLI](../README.md#command-line) · [Features](../FEATURES.md)

[Embedded database](#embedded-database) · [Server](#server) · [What is inside](#what-is-inside) · [Building](#building) · [Verify the row shape at runtime](#verify-the-row-shape-at-runtime)

## Embedded database

### In the browser

```js
import { Postgres } from 'postgres-database/browser';

const db = await Postgres.open('idb://my-app', { worker: true });
```

`idb://name` keeps the database in IndexedDB. Use HTTPS or localhost with
Web Locks so one tab or worker owns the database at a time. Call
`await db.close()` to let another tab open it. `memory://` lasts as long as
the page. With `worker: true` the database runs in a worker and the page
stays responsive.

Each flush stores the changed pages and their file metadata in one IndexedDB
transaction. The default `strict` durability waits for the browser to confirm
the write. If storage rejects a flush, the operation rejects, `db.closed`
becomes true, and the lock is released. Open the same name again to recover
the last durable state. Ordinary SQL errors follow PostgreSQL transaction rules.

The first successful open saves the initial snapshot and startup changes together.
To retry the first open, reuse the same name and snapshot. A fatal error
or protocol shutdown releases the lock before the operation settles.

### Share a database across browser tabs

Use the same name in each tab. A shared handle waits for the database's
exclusive Web Lock at the start of each operation and releases it after the
session closes. The browser also releases ownership when the tab exits.

```js
import { Postgres } from 'postgres-database/browser';

const shared = Postgres.shared('idb://my-app', { worker: true });
try {
  await shared.transaction(async tx => {
    await tx.exec('CREATE TABLE IF NOT EXISTS events (id int PRIMARY KEY)');
    await tx.query('INSERT INTO events VALUES ($1) ON CONFLICT DO NOTHING', [42]);
  });
  console.log((await shared.query('TABLE events')).rows);
} finally {
  await shared.close();
}
```

Each call opens a fresh PostgreSQL session. With `worker: true` the session
runs in a dedicated worker. Batch related statements in `shared.transaction`
to pay startup costs once and commit them together. Use `shared.withSession`
for several operations that share temporary tables, settings or a connection.
Inside either callback, use the supplied transaction or session for every
statement. The callback holds the lock until cleanup completes.

Pass an `AbortSignal` to `query` or `exec` to cancel a queued request.
`shared.close()` withdraws waiting requests and lets active work finish.
For an exclusive, long-lived session, use `Postgres.open` and close it when
the shared handles can take over.

### Queries

```js
await db.query('select $1::int + 1 as n', [41]);          // one statement, with values
await db.exec('create table a (x int); select 1');        // a script
await db.sql`select * from users where id = ${id}`;       // a template; values stay values
await db.query('select 1, 2', [], { array: true });       // rows as arrays
```

Each `query()` accepts up to 65,535 parameters. For larger batches, split the
rows across statements in a transaction or use `copyFrom()`.

Queries capture ordinary arrays, plain records, dates, `Uint8Array`, Node
buffers and `ArrayBuffer` values at submission. You can reuse them while
a statement waits. Custom classes and records with a `toJSON()` method
keep their identity for serializers. Keep them stable until the query finishes.

A statement can be stopped with a signal when the database runs in a worker:

```js
await db.query('select * from big_report()', [], { signal: AbortSignal.timeout(5000) });
```

`set statement_timeout = '5s'` does the same everywhere.

`sql`, `identifier`, `raw` and `join` build larger statements from parts:

```js
import { sql, identifier, join } from 'postgres-database';

const where = sql`name in (${join(['Ada', 'Grace'])})`;
await db.query(sql`select * from ${identifier('users')} where ${where}`);
```

| PostgreSQL | JavaScript |
|---|---|
| `int2`, `int4`, `oid`, `float4`, `float8` | number |
| `int8` | number, and bigint where a number would lose digits |
| `bool` | boolean |
| `json`, `jsonb` | the parsed value |
| `timestamptz` | Date for supported years, PostgreSQL text for BC dates, infinity, and values outside the Date range |
| `bytea` | Uint8Array |
| arrays | arrays |
| everything else, such as `numeric`, `date`, `uuid` | string, exactly as PostgreSQL writes it |

Give `parsers` and `serializers` to `open()` to change this per type:

```js
import { Postgres, types } from 'postgres-database';

const db = await Postgres.open('./data', { parsers: { [types.numeric]: Number } });
```

### Transactions

```js
await db.transaction(async (tx) => {
  await tx.query('update accounts set balance = balance - 10 where id = 1');
  await tx.query('update accounts set balance = balance + 10 where id = 2');
});
```

Use `tx` inside the function. Calls on `tx` run in order, including calls made
together with `Promise.all()`. Other calls on `db` wait until the transaction ends.
Return from the callback to commit. Throw an error or call `await tx.rollback()`
to roll back. Read `tx.closed` to check whether the transaction has ended.

Each `tx.transaction()` creates a savepoint. Use the nested callback’s transaction
for all work inside it. The parent resumes when that savepoint finishes.
You can also make your own SQL savepoints inside the callback. Commands that
would end the managed transaction or discard its savepoint raise SQLSTATE `2D000`.

Pass options as the second argument to `db.transaction()`, for example
`{ isolation: 'serializable', readOnly: false, deferrable: false }`. Omitted
options inherit session defaults. Explicit values apply to this transaction.

For direct SQL control, use `db.exec()` with `BEGIN` and finish with `COMMIT`
or `ROLLBACK` before calling `db.transaction()`.

### Notifications, copies and snapshots

```js
const stop = await db.listen('jobs', (payload) => console.log(payload));
await db.query("select pg_notify('jobs', 'hello')");
await stop();

await db.copyFrom('copy users (name) from stdin', 'Ada\nGrace\n');
const csv = await db.copyTo('copy users to stdout (format csv, header)');

const saved = await db.save();                                  // one compressed file
const copy = await Postgres.open('memory://', { load: saved }); // a database of its own
```

`db.save()` uses gzip by default. For an in-memory handoff or a store that compresses
its own pages, use `await db.save({ compression: 'none' })`. The raw checkpoint takes
more space and skips compression. `Postgres.open` recognizes both formats on load.

For page stores, `await db.saveIncremental()` returns a PGP1 directory in
`header`, a `Uint32Array` of `references` and the new bytes in `pages`. Append
one 8 KiB block after the header for each reference, in order. A positive
reference selects a one-based block from the previous image's page area.
Each zero uses the next 8 KiB from `pages`. A store can reuse its previous
page IDs directly.

The first call uses the image passed to `load`, or includes every page for a
fresh database. Each following call uses the last incremental result from
that session. Regular `save()` calls keep this sequence intact. Persist each
result together with its new page map. After a failed publication, reopen
the last durable image to start a fresh sequence.

Call `db.listen()` and its stop function between transactions. Each registration
has its own stop function, even when several registrations use the same callback.

`copyFrom()` accepts text, bytes, or an iterable of text or byte chunks.
You can reuse a byte buffer or array of chunks immediately after submitting it.
Generators supply their chunks when the command reaches the front of the queue.
Consecutive strings can split a Unicode character across chunks.
The database reserves the copy’s place in the queue as soon as the call starts.
It buffers the input before sending it to PostgreSQL, so the producer can reuse
a byte buffer between chunks.

### Options of `Postgres.open(where, options)`

| Option | Meaning |
|---|---|
| `worker` | run in a thread or a worker |
| `database` | database to connect to, `postgres` by default |
| `settings` | server settings, as in `postgresql.conf` |
| `load` | start with a file that `save()` made |
| `parsers`, `serializers` | conversion of values, by type number |
| `onNotice`, `onLog` | notices for the client and lines of the server log |
| `autovacuum` | clean up and analyze changed tables while idle, on by default |
| `durability` | browser: `strict` waits for the disk, `relaxed` is faster |
| `assets` | browser: address of the folder with the files of `dist` |

Errors are `DatabaseError`s with `code` (the SQLSTATE), `detail`, `hint`,
`constraint`, `table` and the other fields of PostgreSQL.

## Server

Follow the [local client and server example](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs/blob/main/docs/guides/postgres-local.md)
to start the database on a temporary port and connect with `postgres-protocol`.

From your project directory, start the server as a regular user on a free local port.

```sh
npx postgres-database ./pgdata --port 5432
```

The command prints a connection URL when the server is ready, including on
restart. Use `--port 0` to choose a free port. In a second terminal, connect
with `psql` using the printed URL.

```sh
psql "postgresql://postgres@localhost:5432/postgres"
```

The commands of the original are there too: `initdb`, `pg_ctl` and `postgres`.

From a program:

```js
import { Server } from 'postgres-database';

const server = await Server.start({ dataDir: './pgdata', port: 5432, init: { password: 'secret' } });
console.log(server.url);
await server.stop();
```

Use `port: 0` to choose a free port and read it from `server.port`.
`server.dataDir` reports the active folder, including when `data_directory`
points to a separate location from the configuration files. For a
Unix socket, set `host: ''` and `socketDir` to an existing directory.
`server.url` includes the encoded socket directory so `psql` can use it directly.

TLS works as in the original: put `ssl = on`, `ssl_cert_file` and `ssl_key_file` into
`postgresql.conf`. Client certificates, SCRAM with channel binding, revocation lists and
several host names with `pg_hosts.conf` are supported, from TLS 1.2 on.

Each connection has a thread of its own, and all of them share one buffer pool, as
in the original. Threads stay warm for the next sessions and are let go after a quiet
minute. Under Linux, `pg_ctl` starts the server so that it gives freed memory back to the
system; for a server that you start directly, set `MALLOC_TRIM_THRESHOLD_=16777216` and
`MALLOC_ARENA_MAX=4` in its environment.

Streaming and logical replication work between this server and PostgreSQL 19, in both
directions.

## What is inside

All of the SQL language, PL/pgSQL, triggers and rules, partitioning, row security,
JSON and SQL/JSON, full-text search, ranges, window functions, stored procedures,
all index types (B-tree, hash, GIN, GiST, SP-GiST, BRIN), MVCC with all isolation
levels, two-phase commit, large objects, advisory locks, `LISTEN`/`NOTIFY`,
autovacuum, write-ahead log and crash recovery, archiving, full and incremental base
backups, streaming and logical replication.

Large values are compressed with LZ4 or pglz, the write-ahead log with LZ4, zstd or pglz,
and base backups with gzip, LZ4 or zstd, as in the packages of PostgreSQL.

New data folders use the builtin locale `C.UTF-8`, which sorts the same way on every
machine. `initdb --locale` and `--locale-provider` choose another one. The locales of
the operating system sort and change case exactly as they do in PostgreSQL on that
machine, so `initdb --locale en_US.UTF-8` makes a folder that both can use in turn.

The more than 800 collations of ICU 76.1 are part of the package. They give the same
order on every machine and in the browser:

```sql
select name from users order by name collate "sv-x-icu";
create collation phonebook (provider = icu, locale = 'de-u-co-phonebk');
create collation any_case (provider = icu, locale = 'und-u-ks-level2', deterministic = false);
create database shop template template0 locale_provider icu icu_locale 'fr' locale 'C';
```

## Narrow caught errors

Import `isDatabaseError` from `postgres-database` or
`postgres-database/errors` to narrow a caught value.
`isDatabaseError(error, '23505')` checks the class and the exact
`code`. Pass several values to handle a group, or just the error to
match the whole class.

## Building

Use Node.js 24 to build and test the source.

```sh
npm ci
npm run build     # dist/: engine, commands, types and the ready-made data folder
npm test
```

For local browser tests, crash recovery in both directions with native PostgreSQL 19,
and the upstream SQL regression schedule, see [Verifying persistence and compatibility](verification.md).

Build as a regular user when possible. When building as root, the template
step runs `initdb` as UID/GID 65534 in a temporary directory. That user must
exist and have access to the Node executable. Server startup still rejects root.

`src/backend`, `src/common`, `src/include`, `src/pl` and their neighbours are the
ported sources, file by file as in PostgreSQL. `src/runtime` is what C and the
operating system provide there: memory, files, processes, locks. `src/engine`,
`src/node`, `src/embed` and `src/client` are the ways to run it. `tools/port`
contains the tools the port was made with.

### Check worker cleanup

The lifecycle tests open a file worker from an inline module, cancel work
before dispatch and check that a failed exchange releases the backend exactly
once.

```sh
npm run build
node --test test/lifecycle.test.mjs
```

## Verify the row shape at runtime

Use `unknown` for a query that crosses a trust boundary. Validate each
result before using it as a domain object.

```ts
import type { Queryable } from 'postgres-database';

async function names(db: Queryable, signal: AbortSignal) {
  signal.throwIfAborted();
  const { rows } = await db.query<unknown>('SELECT name FROM users', [], { signal });
  return rows.map(row => {
    if (typeof row === 'object' && row !== null && 'name' in row &&
        typeof row.name === 'string') return row.name;
    throw new TypeError('Expected a text name');
  });
}
```

Check `db.cancellation` on the opened database. `"in-flight"` means a worker can interrupt a running statement on abort. `"before-start"` means the signal is checked when the statement reaches the front of the queue. In-process
execution runs synchronously on the calling thread, so check the signal
before starting and use bounded queries to keep that thread responsive.
