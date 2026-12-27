import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { newPage, openBrowser } from './browser.mjs';

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pg-browser-'));
  const context = await openBrowser(dir);
  t.after(async () => {
    await context.close();
    await rm(dir, { recursive: true, force: true });
  });
  return context;
}

for (const mode of ['abort', 'throw']) {
  test(`a failed IndexedDB write stays rolled back after reopen (${mode})`, async t => {
    const context = await setup(t);
    const page = await newPage(context);
    const result = await page.evaluate(async mode => {
      const name = 'idb://failure';
      const db = await Postgres.open(name, { autovacuum: false });
      await db.exec('create table items (id int primary key); insert into items values (1)');
      const put = IDBObjectStore.prototype.put;
      let blocks = 0;
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === 'blocks') blocks++;
        if (key !== 'tree') return put.call(this, value, key);
        IDBObjectStore.prototype.put = put;
        if (mode === 'throw') throw new Error('injected failure');
        const request = put.call(this, value, key);
        this.transaction.abort();
        return request;
      };
      const writes = await Promise.allSettled([
        db.exec('insert into items values (2)'), db.exec('insert into items values (3)'),
      ]);
      const closed = db.closed;
      const again = await Postgres.open(name, { worker: true });
      try {
        const { rows } = await again.query('select * from items order by id');
        return { blocks, closed, errors: writes.map(w => w.reason?.message), rows };
      } finally {
        await again.close();
        await db.close();
      }
    }, mode);
    assert.ok(result.blocks > 0);
    assert.equal(result.closed, true);
    assert.match(result.errors[0], mode === 'throw' ? /injected failure/ : /store the database/);
    assert.match(result.errors[1], /closed/);
    assert.deepEqual(result.rows, [{ id: 1 }]);
  });
}

test('tabs share one writer lock and release it on failed startup, close and deletion', async t => {
  const context = await setup(t);
  const first = await newPage(context);
  const second = await newPage(context);
  await first.evaluate(async () => {
    window.db = await Postgres.open('idb://locked', { worker: true });
    await db.exec('create table kept(i int)');
  });
  await assert.rejects(second.evaluate(() => Postgres.open('idb://locked')), /already open/);
  await assert.rejects(second.evaluate(() => Postgres.delete('idb://locked')), /already open/);
  await first.evaluate(() => db.close());
  await assert.rejects(second.evaluate(() => Postgres.open('idb://locked', { load: new Uint8Array() })), /exists already/);
  await second.evaluate(async () => {
    const db = await Postgres.open('idb://locked', { durability: 'relaxed' });
    await db.query('select * from kept');
    await db.close();
    await Postgres.delete('idb://locked');
  });
  assert.equal(await first.evaluate(async () => {
    const db = await Postgres.open('idb://locked');
    try { return (await db.query("select to_regclass('kept') as name")).rows[0].name; }
    finally { await db.close(); }
  }), null);
});

test('persistent opens require an exclusive lock while memory databases stay available', async t => {
  const context = await setup(t);
  const page = await newPage(context);
  await page.evaluate(() => { Object.defineProperty(navigator, 'locks', { value: undefined }); });
  await assert.rejects(page.evaluate(() => Postgres.open('idb://unlocked')), /Web Locks/);
  await assert.rejects(page.evaluate(() => Postgres.delete('idb://unlocked')), /Web Locks/);
  await page.evaluate(async () => (await Postgres.open()).close());
});

test('a worker reports a failed COMMIT and releases the database before the next open', async t => {
  const context = await setup(t);
  await context.route('http://localhost/fail-commit.mjs', route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import './worker.mjs';
      const dispatch = self.onmessage;
      self.onmessage = event => {
        if (event.data !== 'abort next flush') return dispatch(event);
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, key) {
          const request = put.call(this, value, key);
          if (key === 'tree') {
            IDBObjectStore.prototype.put = put;
            this.transaction.abort();
          }
          return request;
        };
      };
    `,
  }));
  const page = await newPage(context);
  const result = await page.evaluate(async () => {
    const worker = new Worker('/fail-commit.mjs', { type: 'module' });
    const db = await Postgres.open('idb://commit', { worker, autovacuum: false });
    await db.exec('create table t (id int primary key); insert into t values (1)');
    const error = await db.transaction(async tx => {
      await tx.exec('update t set id = 2');
      worker.postMessage('abort next flush');
    }).catch(e => e.message);
    const again = await Postgres.open('idb://commit');
    try { return { error, closed: db.closed, rows: (await again.query('select * from t')).rows }; }
    finally { await again.close(); await db.close(); }
  });
  assert.match(result.error, /store the database/);
  assert.equal(result.closed, true);
  assert.deepEqual(result.rows, [{ id: 1 }]);
});
