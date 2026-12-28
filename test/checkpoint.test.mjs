import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Postgres } from 'postgres-database';

for (const worker of [false, true]) {
  test(`raw and gzip checkpoints restore independently (worker=${worker})`, async t => {
    const db = await Postgres.open('memory://', { worker, autovacuum: false });
    t.after(() => db.close());
    await db.exec('create unlogged table events as select 9007199254740993::bigint as id');
    await assert.rejects(db.save({ compression: 'bad' }), /compression/);
    const raw = await db.save({ compression: 'none' });
    assert.equal(Buffer.from(raw.subarray(0, 4)).toString(), 'PGP1');
    await db.exec('update events set id = 7');
    const saved = await db.save();
    assert.equal(gunzipSync(saved).subarray(0, 4).toString(), 'PGP1');
    for (const [load, expected] of [[raw, 9007199254740993n], [saved, 7]]) {
      const restored = await Postgres.open('memory://', { load });
      try {
        load.fill(0);
        assert.deepEqual((await restored.query('select id from events')).rows, [{ id: expected }]);
      } finally {
        await restored.close();
      }
    }
    assert.deepEqual((await db.query('select id from events')).rows, [{ id: 7 }]);
  });
}

const pageSize = 8192;
function materialize(previous, { header, references, pages }) {
  const start = previous ? Math.ceil((8 + previous.readUInt32BE(4)) / 8) * 8 : 0;
  const result = Buffer.alloc(header.length + references.length * pageSize);
  result.set(header);
  let fresh = 0;
  for (const [index, ref] of references.entries()) {
    const offset = ref ? start + (ref - 1) * pageSize : fresh;
    const page = (ref ? previous : pages).subarray(offset, offset + pageSize);
    assert.equal(page.length, pageSize);
    result.set(page, header.length + index * pageSize);
    if (!ref) fresh += pageSize;
  }
  assert.equal(fresh, pages.length);
  return result;
}

for (const worker of [false, true]) {
  test(`incremental checkpoints survive rewrites, reload and caller edits (worker=${worker})`, async t => {
    const db = await Postgres.open('memory://', { worker, autovacuum: false });
    t.after(() => db.close());
    await db.exec(`create unlogged table events as select i, repeat(md5(i::text), 8) as data
      from generate_series(1, 3000) as i`);
    const initial = await db.saveIncremental();
    assert.ok(initial.references.every(id => id === 0));
    const first = materialize(null, initial);
    initial.pages.fill(0);
    initial.header.fill(0);
    await db.exec("begin; update events set data = 'discarded' where i = 1");
    await assert.rejects(db.saveIncremental(), /transaction/);
    await db.exec("rollback; update events set data = 'committed' where i = 1");
    await db.save({ compression: 'none' });
    const delta = await db.saveIncremental();
    assert.ok(delta.pages.length > 0 && delta.pages.length < first.length / 4);
    const second = materialize(first, delta);
    delta.pages.fill(0);
    assert.equal((await db.query('select data from events where i = 1')).rows[0].data, 'committed');
    const copy = await Postgres.open('memory://', { load: second, worker, autovacuum: false });
    t.after(() => copy.close());
    assert.equal((await copy.query('select data from events where i = 1')).rows[0].data, 'committed');
    await copy.exec(`alter table events rename to logs;
      create table counters as select count(*) as n from logs;
      truncate logs; insert into logs values (7, 'last')`);
    const next = await copy.saveIncremental();
    assert.ok(next.references.some(id => id > 0));
    const third = materialize(second, next);
    const restored = await Postgres.open('memory://', { load: third, autovacuum: false });
    t.after(() => restored.close());
    assert.deepEqual((await restored.query('select * from logs cross join counters')).rows, [{ i: 7, data: 'last', n: 3000 }]);
  });
}
