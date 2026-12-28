# Postgres Database — Embedded PostgreSQL in TypeScript

Run SQL, PL/pgSQL and transactions in Node.js or a browser with a TypeScript port of PostgreSQL 19. Embed the database in your app or start a server for psql and PostgreSQL drivers.

Node.js 20+ · [`postgres-database` on npm](https://www.npmjs.com/package/postgres-database) · [Quick start](#quick-start) · [Features](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/FEATURES.md) · [Ecosystem](https://github.com/Lakehouse-Typescript/lakehouse-ecosystem-docs) · [Apache 2.0](LICENSE) · [Notice](NOTICE)

## Quick start

Install the package in your project.

```sh
npm install postgres-database
```

Save the [embedded example](#embedded) as `users.mjs` in the same directory
and run `node users.mjs`. The example creates
an in-memory table, inserts two users in one statement, and prints `Ada Ben`.
The JSON containment operator `@>` selects each user by their admin tag.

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

Use `Postgres.open('./data')` to keep the database between runs.
Batch inserts with a multi-row statement or `db.copyFrom()` to share a round trip and commit across rows.

## Server

Run `npx postgres-database ./pgdata --port 0` as a regular user. Connect with psql using the printed URL. The [server guide](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#server) covers configuration and client connections.

## Verify the row shape at runtime

[Validate returned rows](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#verify-the-row-shape-at-runtime) before passing them to your application.

[Browser and IndexedDB](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#in-the-browser) · [Query API](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#queries) · [Snapshots and incremental checkpoints](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/usage.md#notifications-copies-and-snapshots) · [How the port works](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/porting.md) · [Verification](https://github.com/Lakehouse-Typescript/postgres-database/blob/main/docs/verification.md)

Postgres and PostgreSQL are trademarks of the PostgreSQL Community Association of Canada.
