import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Postgres } from 'postgres-database';

async function open(t, worker) {
  const db = await Postgres.open('memory://', { worker, autovacuum: false });
  t.after(() => db.close());
  await db.exec('create table ledger (id int primary key)');
  return db;
}

for (const worker of [false, true]) {
  test(`SQL cannot end a managed transaction early, worker=${worker}`, async t => {
    const db = await open(t, worker);
    // The same prepared statement is valid outside the callback.
    for (let i = 0; i < 2; i++) {
      await db.exec('begin');
      await db.query('commit');
    }
    for (const finish of [
      tx => tx.query('commit'),
      tx => tx.exec('/* comment */ end work and chain; insert into ledger values (2)'),
      tx => tx.exec('select 1; abort; insert into ledger values (3)'),
      tx => tx.query('rollback and chain'),
      tx => tx.exec("prepare transaction 'early'"),
      tx => tx.copyFrom('copy ledger from stdin; commit', '4\n'),
      tx => tx.copyTo('copy ledger to stdout; commit'),
    ]) {
      await assert.rejects(db.transaction(async tx => {
        await tx.query('insert into ledger values (1)');
        await finish(tx);
      }), { code: '2D000' });
      assert.deepEqual((await db.query('table ledger')).rows, []);
    }
    await db.transaction(async tx => {
      await tx.exec("do $$ begin perform 'commit'; end $$; insert into ledger values (5)");
      await tx.exec('savepoint mine; delete from ledger; rollback to mine; release mine');
    });
    await db.exec('begin; insert into ledger values (6); commit');
    assert.deepEqual((await db.query('table ledger order by id')).rows, [{ id: 5 }, { id: 6 }]);
  });

  test(`each nested callback owns its savepoint, worker=${worker}`, async t => {
    const db = await open(t, worker);
    await db.transaction(async tx => {
      await tx.exec('savepoint earlier; insert into ledger values (1)');
      for (const command of ['release earlier', 'rollback to earlier', 'release tx_1', 'savepoint tx_1', 'commit']) {
        await assert.rejects(tx.transaction(async nested => {
          await nested.exec('insert into ledger values (2)');
          await nested.exec(command);
        }), { code: '2D000' });
      }
      await tx.transaction(async nested => {
        await nested.exec('insert into ledger values (3); savepoint local_change; delete from ledger; rollback to local_change');
        await nested.transaction(sub => sub.query('insert into ledger values (4)'));
      });
      await tx.exec('release earlier');
    });
    assert.deepEqual((await db.query('table ledger order by id')).rows, [{ id: 1 }, { id: 3 }, { id: 4 }]);
  });
}

test('transaction options distinguish explicit false from the session defaults', async t => {
  const db = await open(t, false);
  await db.exec('set default_transaction_read_only=on; set default_transaction_deferrable=on');
  const settings = async tx => (await tx.query(`select current_setting('transaction_read_only') as ro,
    current_setting('transaction_deferrable') as def, current_setting('transaction_isolation') as isolation`)).rows[0];
  const defaults = { ro: 'on', def: 'on', isolation: 'read committed' };
  assert.deepEqual(await db.transaction(settings), defaults);
  await db.transaction(async tx => {
    assert.deepEqual(await settings(tx), { ro: 'off', def: 'off', isolation: 'serializable' });
    await tx.exec('insert into ledger values (1)');
  }, { readOnly: false, deferrable: false, isolation: 'SERIALIZABLE' });
  assert.deepEqual(await db.transaction(settings), defaults);
  await assert.rejects(db.transaction(() => assert.fail(), { isolation: 'serializable; commit' }), TypeError);
  assert.equal((await db.query('table ledger')).rowCount, 1);
});

test('callback subscriptions follow the session queue and survive a rejected stop', async t => {
  const db = await open(t, false);
  const received = [];
  const handler = payload => received.push(payload);
  await Promise.all([db.exec('begin'), assert.rejects(db.listen('events', handler), /transaction/)]);
  await db.exec('rollback');
  const stop = await db.listen('events', handler);
  await db.exec('begin');
  await assert.rejects(stop(), /transaction/);
  await db.exec("rollback; notify events, 'kept'");
  const second = await db.listen('events', handler);
  await stop();
  await stop();
  await db.exec("notify events, 'second'");
  await second();
  await db.exec("notify events, 'done'");
  assert.deepEqual(received, ['kept', 'second']);
});
