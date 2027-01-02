# Postgres Database - Embed PostgreSQL in Node.js and browsers

Embed PostgreSQL 19 in a Node.js app or a browser. This TypeScript port runs SQL, PL/pgSQL and transactions in your process. In Node.js, you can also start a server for `psql` and PostgreSQL drivers.

Node.js 20+ · [`postgres-database` on npm](https://www.npmjs.com/package/postgres-database) · [Quick start](#quick-start) · [Install from source](#install-from-source) · [CLI](#command-line) · [Features](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/FEATURES.md) · [Guide](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE) · [Notice](NOTICE)

## Quick start

Try an in-memory database in your Node.js project.

```sh
npm install postgres-database
```

Save the [embedded example](#embedded) as `users.mjs` and run `node users.mjs`. It inserts two users in one statement. The JSON containment operator `@>` finds Ada by her `admin: true` tag and Ben by `admin: false`. You’ll see `Ada Ben`.

## Embedded

```js
import { Postgres } from 'postgres-database';

const db = await Postgres.open();
try {
  await db.exec(`
    CREATE TABLE users (
      id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name text NOT NULL,
      tags jsonb
    );
    CREATE INDEX ON users USING gin (tags);
  `);
  await db.query(
    'INSERT INTO users (name, tags) VALUES ($1, $2), ($3, $4)',
    ['Ada', { admin: true }, 'Ben', { admin: false }],
  );
  const byTag = 'SELECT name FROM users WHERE tags @> $1 ORDER BY id';
  const admins = await db.query(byTag, [{ admin: true }]);
  const members = await db.query(byTag, [{ admin: false }]);
  console.log(admins.rows[0].name, members.rows[0].name); // Ada Ben
} finally {
  await db.close();
}
```

To keep data between runs, open the database with `Postgres.open('./data')`. For bulk writes, use a multi-row insert or `db.copyFrom()`.

## Server

As a regular user, run `npx postgres-database ./pgdata --port 0`. The server picks a free port and prints a URL you can pass to `psql`. The [server guide](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#server) covers configuration and client connections.

## Verify the row shape at runtime

[Validate returned rows](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#verify-the-row-shape-at-runtime) before passing them to your application.

[Browser and IndexedDB](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#in-the-browser) · [Query API](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#queries) · [Snapshots and incremental checkpoints](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#notifications-copies-and-snapshots) · [How the port works](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/porting.md) · [Verification](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/verification.md)

Postgres and PostgreSQL are trademarks of the PostgreSQL Community Association of Canada.

## Command line

Run `npx postgres-database --help` to see available options. Run `npx postgres-database --version` to check the installed version.

Use `--port=0` to let the operating system choose a free port for a server. The [wire client example](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs/blob/main/docs/guides/postgres-local.md) binds `41` as a parameter, reads `42` and closes the temporary database.

## Run the example locally

After installing dependencies, run `npm run demo` from the repository root to try the [local example](examples/quickstart.mjs). The two tag lookups print `Ada Ben`.

## Install from source

### Run the local CLI

After `npm install` and `npm run build` in the repository root, use these commands to see the options and version for `postgres-database`.

```sh
npm run --silent cli -- --help
npm run --silent cli -- --version
```

Run `npm run` to list the other tools. For example, `npm run --silent cli:postgres -- --help` shows the options for `postgres`.

### Test the npm archive

From the repository root, install this checkout in a temporary project. The installed `postgres-database` command reports its compatibility version.

```sh
npm install
app=$(mktemp -d)
npm pack --silent --pack-destination "$app"
npm --prefix "$app" install "$app"/*.tgz
"$app/node_modules/.bin/postgres-database" --version
```
