import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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

test('a failed first open leaves the name available for a snapshot retry', async t => {
  const context = await setup(t);
  const page = await newPage(context);
  const result = await page.evaluate(async () => {
    const seed = await Postgres.open();
    let load;
    try {
      await seed.exec('create table seed as select 42 as answer');
      load = await seed.save();
    } finally { await seed.close(); }
    const name = 'idb://startup';
    const code = await Postgres.open(name, { database: 'missing', load }).catch(e => e.code);
    const db = await Postgres.open(name, { worker: true, load });
    let early;
    try {
      early = await db.transaction(tx => tx.exec('delete from seed; commit')).catch(e => e.code);
    } finally { await db.close(); }
    const again = await Postgres.open(name);
    try { return { code, early, rows: (await again.query('table seed')).rows }; }
    finally { await again.close(); }
  });
  assert.deepEqual(result, { code: '3D000', early: '2D000', rows: [{ answer: 42 }] });
});

test('fatal errors and protocol termination release the browser lock before returning', async t => {
  const context = await setup(t);
  const page = await newPage(context);
  for (const worker of [false, true]) {
    const result = await page.evaluate(async worker => {
      const name = 'idb://terminated';
      const first = await Postgres.open(name, { worker });
      try {
        await first.exec('create table t as select 1 as n');
        await first.exec('begin; update t set n = 2');
        const code = await first.query('select pg_terminate_backend(pg_backend_pid())').catch(e => e.code);
        const second = await Postgres.open(name, { worker });
        try {
          await second.protocol(Uint8Array.of(88, 0, 0, 0, 4));
          const third = await Postgres.open(name);
          try { return { code, closed: [first.closed, second.closed], rows: (await third.query('table t')).rows }; }
          finally { await third.close(); }
        } finally { await second.close(); }
      } finally { await first.close(); await Postgres.delete(name); }
    }, worker);
    assert.deepEqual(result, { code: '57P01', closed: [true, true], rows: [{ n: 1 }] });
  }
});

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

test('shared tabs queue complete transactions and keep temporary tables local to a session', async t => {
  const context = await setup(t);
  const first = await newPage(context), second = await newPage(context);
  await first.evaluate(async () => {
    window.shared = Postgres.shared('idb://turns');
    await shared.exec('CREATE TABLE tally(i int); INSERT INTO tally VALUES (10)');
    window.release = Promise.withResolvers();
    const ready = Promise.withResolvers();
    window.writing = shared.transaction(async tx => {
      await tx.query('UPDATE tally SET i=i+1');
      ready.resolve();
      await release.promise;
      await tx.query('UPDATE tally SET i=i+2');
    });
    await Promise.race([ready.promise, writing]);
  });
  await second.evaluate(() => {
    window.shared = Postgres.shared('idb://turns', { worker: true });
    window.waiting = shared.query('UPDATE tally SET i=i+$1 RETURNING i', [4]);
  });
  await second.waitForFunction(async () => (await navigator.locks.query()).pending.some(lock => lock.name === 'postgres:turns'));
  await assert.rejects(second.evaluate(() => Postgres.open('idb://turns')), /already open/);
  await first.evaluate(async () => { release.resolve(); await writing; });
  assert.deepEqual(await second.evaluate(async () => (await waiting).rows), [{ i: 17 }]);
  const result = await first.evaluate(async () => {
    await shared.transaction(async tx => {
      await tx.exec('UPDATE tally SET i=99');
      throw new Error('rollback');
    }).catch(err => { if (err.message !== 'rollback') throw err; });
    const temp = await shared.withSession(async db => {
      await db.exec('CREATE TEMP TABLE scratch AS SELECT i FROM tally');
      return (await db.query('TABLE scratch')).rows;
    });
    const after = await shared.sql`SELECT to_regclass('scratch') AS temp, i FROM tally`;
    await shared.close();
    return { temp, rows: after.rows };
  });
  assert.deepEqual(result, { temp: [{ i: 17 }], rows: [{ temp: null, i: 17 }] });
  await second.evaluate(async () => { await shared.close(); await Postgres.delete('idb://turns'); });
});

test('a waiting tab takes over after the owner exits mid-transaction', async t => {
  const context = await setup(t);
  const first = await newPage(context), second = await newPage(context);
  await first.evaluate(async () => {
    const db = Postgres.shared('idb://handoff', { worker: true });
    const ready = Promise.withResolvers();
    window.pending = db.withSession(async session => {
      await session.exec('CREATE TABLE t(i int); INSERT INTO t VALUES (1)');
      await session.transaction(async tx => {
        await tx.exec('UPDATE t SET i = 99');
        ready.resolve();
        await new Promise(() => {});
      });
    });
    await Promise.race([ready.promise, pending]);
  });
  await second.evaluate(() => {
    window.shared = Postgres.shared('idb://handoff');
    window.result = shared.query('UPDATE t SET i=i+1 RETURNING i');
  });
  await second.waitForFunction(async () => (await navigator.locks.query()).pending.some(lock => lock.name === 'postgres:handoff'));
  await first.close();
  assert.deepEqual(await second.evaluate(async () => (await result).rows), [{ i: 2 }]);
  await second.evaluate(async () => { await shared.close(); await Postgres.delete('idb://handoff'); });
});

test('queued shared calls honor abort and close in both the page and a dedicated worker', async t => {
  const context = await setup(t);
  const first = await newPage(context), second = await newPage(context);
  await first.evaluate(async () => { window.db = await Postgres.open('idb://busy'); });
  for (const worker of [false, true]) {
    await second.evaluate(worker => {
      window.shared = Postgres.shared('idb://busy', { worker });
      window.controller = new AbortController();
      window.pending = shared.query('SELECT 1', [], { signal: controller.signal }).catch(e => e.name);
    }, worker);
    await second.waitForFunction(async () => (await navigator.locks.query()).pending.some(lock => lock.name === 'postgres:busy'));
    assert.equal(await second.evaluate(() => { controller.abort(); return pending; }), 'AbortError');
    await second.evaluate(() => { window.pending = shared.exec('SELECT 2').catch(e => e.name); });
    await second.waitForFunction(async () => (await navigator.locks.query()).pending.some(lock => lock.name === 'postgres:busy'));
    assert.equal(await second.evaluate(async () => { await shared.close(); return pending; }), 'AbortError');
    await assert.rejects(second.evaluate(() => shared.query('SELECT 3')), /closed/);
  }
  await first.evaluate(async () => { await db.close(); await Postgres.delete('idb://busy'); });
});

test('each asset directory supplies its own engine, including after a warm reopen', async t => {
  const context = await setup(t);
  const page = await newPage(context);
  await page.route('http://localhost/alternate/**', async route => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    if (file.endsWith('.bin')) {
      return route.fulfill({ body: await readFile(new URL('../../dist/' + file, import.meta.url)) });
    }
    const body = `import build from '/${file}';
      export default (...args) => { window.usedParts.push('${file}'); return build(...args); };`;
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  const result = await page.evaluate(async () => {
    window.usedParts = [];
    async function open(assets) {
      const db = await Postgres.open('memory://', { assets });
      try {
        const { rows } = await db.query("select to_regclass('state') as previous");
        await db.exec('create table state (n int)');
        return rows[0].previous;
      } finally { await db.close(); }
    }
    const previous = [];
    for (const assets of [undefined, '/alternate/', undefined, '/alternate/']) previous.push(await open(assets));
    return { previous, boots: window.usedParts.filter(file => file === 'engine-0.mjs').length,
      global: Symbol.for('postgres.engine') in globalThis };
  });
  assert.deepEqual(result, { previous: [null, null, null, null], boots: 1, global: false });
});

test('opening a database identifies an incompatible engine file before the first query', async t => {
  const page = await newPage(await setup(t));
  await page.route('http://localhost/engine-9.mjs', route =>
    route.fulfill({ contentType: 'text/javascript', body: 'export const legacy = true;' }));
  await assert.rejects(page.evaluate(() => Postgres.open('memory://')), /Invalid engine part: engine-9\.mjs/);
});
