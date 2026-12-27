import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { Postgres } from 'postgres-database';
import { newPage, openBrowser } from './browser.mjs';

const run = promisify(execFile);
const schema = `
  create table ledger (id int primary key, amount numeric(12,2) check (amount >= 0), note text, meta jsonb);
  alter table ledger alter column note set storage external;
  create index by_amount on ledger(amount);
  insert into ledger values (0, 9.99, 'München 🐘', '{"origin":"node"}');
`;
// Enough changed pages to cross the store's 1024-block read boundary.
const populate = `
  begin;
  insert into ledger select i, i / 100.0, repeat(md5(i::text), 300), jsonb_build_object('row', i)
    from generate_series(1, 1100) i;
  savepoint undo;
  delete from ledger;
  rollback to undo;
  update ledger set amount = amount + 0.10 where id % 17 = 0;
  commit;
`;
const afterCheckpoint = "update ledger set amount = 42.42 where id = 0";
const nativeInsert = "insert into ledger values (1102, 1.00, 'native', null)";
const amend = `
  begin;
  delete from ledger where id % 13 = 1;
  update ledger set note = 'updated' where id % 11 = 0 and id > 0;
  insert into ledger values (1101, 88.50, null, null);
  commit;
`;
const unfinished = `
  begin;
  update ledger set amount = 0;
  delete from ledger where id = 0;
  create table interrupted (id int);
`;
const report = `copy (select id, amount, md5(note), meta, to_regclass('interrupted')
  from ledger order by id) to stdout`;
const read = async db => new TextDecoder().decode(await db.copyTo(report));

async function native(dir, socket, work, stop = 'fast') {
  const bin = resolve(process.env.PG_BIN);
  const ctl = (...args) => run(join(bin, 'pg_ctl'), ['-D', dir, '-w', '-t', '30', ...args]);
  await ctl('start', '-l', join(socket, 'postgres.log'), '-o', `-c listen_addresses= -k '${socket}'`);
  try {
    const query = async sql => (await run(join(bin, 'psql'), [
      '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', socket, '-p', '5432', '-U', 'postgres', '-d', 'postgres', '-c', sql,
    ])).stdout;
    return await work(query);
  } finally { await ctl('stop', '-m', stop); }
}

test('PostgreSQL 19, Node and IndexedDB agree across crashes and snapshot transfers', { timeout: 180_000 }, async t => {
  if (!process.env.PG_BIN) throw new Error('Set PG_BIN to the PostgreSQL 19 binary directory');
  const bin = resolve(process.env.PG_BIN);
  assert.match((await run(join(bin, 'postgres'), ['--version'])).stdout, /PostgreSQL\) 19\./);
  const dir = await mkdtemp(join(tmpdir(), 'pg-recovery-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const reference = join(dir, 'reference'), profile = join(dir, 'browser'), folder = join(dir, 'data');
  await run(join(bin, 'initdb'), ['-D', reference, '-U', 'postgres', '-A', 'trust', '--locale=C', '-E', 'UTF8']);
  const [initial, final, recovered] = await native(reference, dir, async query => {
    await query(schema);
    await query(populate);
    await query(afterCheckpoint);
    const initial = await query(report);
    await query(amend);
    const final = await query(report);
    await query(nativeInsert);
    return [initial, final, await query(report)];
  });

  const seed = await Postgres.open();
  let snapshot;
  try {
    await seed.exec(schema);
    snapshot = await seed.save();
  } finally { await seed.close(); }

  // Drop the entire browser session with an open transaction and no database close.
  const first = await openBrowser(profile);
  try {
    await first.route('http://localhost/snapshot', route => route.fulfill({ body: Buffer.from(snapshot) }));
    const page = await newPage(first);
    await page.evaluate(async ({ populate, afterCheckpoint, unfinished }) => {
      const load = await (await fetch('/snapshot')).arrayBuffer();
      window.db = await Postgres.open('idb://ledger', { worker: true, load });
      await db.exec(populate);
      await db.exec('checkpoint');
      await db.exec(afterCheckpoint);
      await db.exec(unfinished);
    }, { populate, afterCheckpoint, unfinished });
    await page.close();
  } finally { await first.close(); }

  const second = await openBrowser(profile);
  try {
    const page = await newPage(second);
    const result = await page.evaluate(async report => {
      const db = await Postgres.open('idb://ledger');
      try {
        const rows = new TextDecoder().decode(await db.copyTo(report));
        const saved = await db.save();
        const reader = new FileReader();
        const encoded = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(new Blob([saved]));
        });
        return { rows, encoded };
      } finally { await db.close(); }
    }, report);
    assert.equal(result.rows, initial);
    await writeFile(join(dir, 'snapshot'), Buffer.from(result.encoded, 'base64'));
  } finally { await second.close(); }

  // Let native PostgreSQL replay the port's WAL, then reverse their roles.
  const entry = new URL('../../dist/index.mjs', import.meta.url).href;
  const child = `
    import { readFile } from 'node:fs/promises';
    import { Postgres } from '${entry}';
    const db = await Postgres.open(process.argv[1], { load: await readFile(process.argv[2]), worker: true });
    await db.exec(${JSON.stringify(amend)});
    await db.exec(${JSON.stringify(unfinished)});
    process.kill(process.pid, 'SIGKILL');
  `;
  await assert.rejects(run(process.execPath, ['--input-type=module', '-e', child, folder, join(dir, 'snapshot')]), { signal: 'SIGKILL' });
  await native(folder, dir, async query => {
    assert.equal(await query(report), final);
    await query(nativeInsert);
  }, 'immediate');
  for (const worker of [false, true]) {
    const db = await Postgres.open(folder, { worker });
    try {
      assert.equal(await read(db), recovered);
      await assert.rejects(db.query('insert into ledger(id) values (1102)'), { code: '23505' });
    } finally { await db.close(); }
  }
});
