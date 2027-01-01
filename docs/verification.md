# Verifying persistence and compatibility

[Project overview](../README.md) · [Quick start](../README.md#quick-start) · [CLI](../README.md#command-line) · [Features](../FEATURES.md) · [Guide](usage.md)

Run these checks locally as a regular user. Each run uses fresh temporary
databases. The native server and the TypeScript regression server listen on
private Unix sockets.

## Build and run the package tests

Use Node.js 24 and run these commands from the checkout.

```sh
npm ci
npm run build
npm run check
npm test
```

The restore tests cover partial writes, retries, cluster versions and snapshots
loaded from a view into a reusable buffer. The client tests check that a parser
error leaves a completed write intact and that each nested transaction owns
its savepoint. The server tests connect over TCP and a Unix socket.

## Exercise browser storage

```sh
npx playwright-core install chromium firefox webkit
npm run test:browser
BROWSER=firefox npm run test:browser
BROWSER=webkit npm run test:browser
```

Chromium is the default. Set `BROWSER_BIN` to use a compatible local executable.
These checks exercise Web Locks across tabs, transaction isolation, ownership
transfer after a tab exits, queued cancellation, worker commits, deletion, startup
retries, fatal errors and protocol shutdown. They force an IndexedDB abort and an exception
while requests are being queued. Each test reopens the database and checks
the rows that survived.

## Compare recovery with native PostgreSQL 19

Set `PG_BIN` to the directory containing the PostgreSQL 19 versions of
`initdb`, `postgres`, `pg_ctl` and `psql`. Use a compatible native build on
the same machine for the physical data directory exchange.

```sh
export PG_BIN=/path/to/postgresql-19/bin
npm run test:recovery
BROWSER=firefox npm run test:recovery
BROWSER=webkit npm run test:recovery
```

A separate native cluster produces ordered COPY output for each committed
state. The test compares the values, including hashes of large text fields,
JSON, decimals, nulls and the visibility of transactional DDL.

1. Load a Node snapshot in a browser worker. Commit a batch with a savepoint,
   checkpoint it, commit an update, then close the page during a transaction.
2. Restart the browser with the same profile, read the rows through IndexedDB
   and export a fresh snapshot.
3. Restore the snapshot into a Node data directory, commit more changes and
   kill that process with a transaction open. Native PostgreSQL replays the
   write-ahead log and checks the result.
4. Commit another row in native PostgreSQL, request immediate shutdown, then
   open the directory in Node and again in a Node worker. Both check the rows
   and enforce the unique index.

This verifies process and page interruptions. Power-loss testing additionally
requires control over the storage device and operating system.

## Run PostgreSQL’s regression suite

Use a built PostgreSQL 19 source tree with `src/test/regress/pg_regress`,
the SQL scripts and their expected output. The test build includes the
translated regression functions. The final build restores the release engine.

```sh
export PG_SRC=/path/to/postgresql-19.0
export PG_BIN=/path/to/postgresql-19/bin
node tools/build.ts --test
npm run test:regress
POSTGRES_COMPILE_AFTER=1 npm run test:regress
npm run build
```

The runner prints the output directory, keeps the results and server log
there, and removes its temporary cluster. To focus on a few scripts, run
`npm run test:regress -- int4 int8 numeric` with the test build. The runner
starts with `test_setup`. The upstream `parallel_schedule` gives the order
for scripts with further prerequisites.
