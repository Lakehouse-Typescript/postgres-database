import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Postgres } from 'postgres-database';

function folder(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'pg-restore-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'data');
}

test('an incomplete snapshot is rejected before the destination is created', async t => {
  const dir = folder(t);
  const raw = gunzipSync(fs.readFileSync(new URL('../dist/template.bin', import.meta.url)));
  for (const missing of [1, 8192]) {
    await assert.rejects(Postgres.open(dir, { load: raw.subarray(0, -missing) }), /snapshot/);
    assert.equal(fs.existsSync(dir), false);
  }
});

test('a snapshot needs the matching cluster version before a restore writes files', async t => {
  const dir = folder(t);
  const raw = gunzipSync(fs.readFileSync(new URL('../dist/template.bin', import.meta.url)));
  const end = 8 + raw.readUInt32BE(4);
  const { files } = JSON.parse(raw.toString('utf8', 8, end));
  const [, , , [block]] = files.find(([name]) => name === '/postgres/data/PG_VERSION');
  raw.write('18\n', Math.ceil(end / 8) * 8 + (block - 1) * 8192);
  for (const where of [dir, 'memory://']) {
    await assert.rejects(Postgres.open(where, { load: raw }), /snapshot.*version/i);
  }
  assert.equal(fs.existsSync(dir), false);
});

test('a failed restore removes its own partial files and allows a retry', async t => {
  const dir = folder(t);
  const load = fs.readFileSync(new URL('../dist/template.bin', import.meta.url));
  const write = fs.writeSync;
  let interrupted = false;
  t.mock.method(fs, 'writeSync', (fd, data, offset, length, ...rest) => {
    if (!interrupted && length === 1024 * 1024) {
      interrupted = true;
      return 0;
    }
    return write(fd, data, offset, length, ...rest);
  });
  await assert.rejects(Postgres.open(dir, { load }), /finish writing/);
  assert.equal(fs.existsSync(dir), false);
  const db = await Postgres.open(dir, { load });
  try { assert.equal((await db.query('select 42 as n')).rows[0].n, 42); }
  finally { await db.close(); }
});

test('restore cleanup preserves the existing directory and unrelated entries', async t => {
  const dir = folder(t);
  fs.mkdirSync(dir, { mode: 0o750 });
  const before = fs.statSync(dir);
  const write = fs.writeSync;
  const failure = new Error('write interrupted');
  t.mock.method(fs, 'writeSync', (fd, data, offset, length, ...rest) => {
    if (length === 1024 * 1024) {
      fs.writeFileSync(join(dir, 'keep.txt'), 'unrelated');
      throw failure;
    }
    return write(fd, data, offset, length, ...rest);
  });
  await assert.rejects(Postgres.open(dir), e => e === failure);
  assert.equal(fs.statSync(dir).ino, before.ino);
  assert.equal(fs.statSync(dir).mode, before.mode);
  assert.deepEqual(fs.readdirSync(dir), ['keep.txt']);
  assert.equal(fs.readFileSync(join(dir, 'keep.txt'), 'utf8'), 'unrelated');
});

test('a short write during restore preserves every byte of the WAL segment', async t => {
  const dir = folder(t);
  const write = fs.writeSync;
  let shortened = false;
  t.mock.method(fs, 'writeSync', (fd, data, offset, length, ...rest) => {
    if (!shortened && length === 1024 * 1024) {
      shortened = true;
      return write(fd, data, offset, 123, ...rest);
    }
    return write(fd, data, offset, length, ...rest);
  });
  const db = await Postgres.open(dir);
  try {
    assert.ok(shortened);
    const wal = join(dir, 'pg_wal');
    const sizes = fs.readdirSync(wal).filter(name => /^[\dA-F]{24}$/.test(name))
      .map(name => fs.statSync(join(wal, name)).size);
    assert.deepEqual(sizes, [16 * 1024 * 1024]);
  } finally { await db.close(); }
});

test('raw snapshots accept an unaligned view and survive reuse of its buffer', async () => {
  const raw = gunzipSync(fs.readFileSync(new URL('../dist/template.bin', import.meta.url)));
  const input = new Uint8Array(raw.length + 1).subarray(1);
  input.set(raw);
  const db = await Postgres.open('memory://', { load: input });
  try {
    input.fill(0);
    await db.exec('create table restored as select 42 as answer');
    const copy = await Postgres.open('memory://', { load: await db.save() });
    try { assert.deepEqual((await copy.query('select * from restored')).rows, [{ answer: 42 }]); }
    finally { await copy.close(); }
  } finally { await db.close(); }
});
