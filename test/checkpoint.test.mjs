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
