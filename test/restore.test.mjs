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
