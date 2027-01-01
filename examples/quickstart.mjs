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
