import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { Database } from 'postgres-database';
import { Postgres as Browser } from 'postgres-database/browser';

test('a file worker starts from an inline ES module', async () => {
  const entry = new URL('../dist/index.mjs', import.meta.url);
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    import { Postgres } from ${JSON.stringify(entry.href)};
    const db = await Postgres.open('memory://', { worker: true });
    if (db.cancellation !== 'in-flight') throw new Error('expected interruptible worker');
    try { console.log((await db.query('select 42 as n')).rows[0].n); }
    finally { await db.close(); }
  `]);
  assert.equal(stdout.trim(), '42');
});

test('a missing browser asset directory produces one rejected open', async (t) => {
  const assets = new URL('../dist/missing/', import.meta.url);
  const requests = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(Browser.open('memory://', { assets }), /could not load|Cannot find module/);
  assert.equal(requests.mock.callCount(), 2);
  // Let the other asset requests settle. The test runner catches unhandled rejections.
  await new Promise((resolve) => setImmediate(resolve));
});

test('close releases the backend exactly once after a fatal error', async () => {
  const fields = Buffer.from('SFATAL\0C57P01\0Mshutdown\0\0');
  const error = Buffer.concat([Buffer.from([69, 0, 0, 0, 0]), fields]);
  error.writeInt32BE(fields.length + 4, 1);
  let closed = 0;
  const db = new Database({
    greeting: new Uint8Array(),
    send: () => error,
    close: async () => { closed++; },
  });
  await assert.rejects(db.query('select 1'), { code: '57P01' });
  assert.equal(db.closed, true);
  assert.equal(closed, 1);
  await Promise.all([db.close(), db.close()]);
  assert.equal(closed, 1);
});

test('cancellation reflects the backend capability and checks before sending', async () => {
  for (const backend of [{}, { interrupt() {}, supportsInterrupt: false }, { interrupt() {} }]) {
    const db = new Database({
      greeting: new Uint8Array(), send: () => assert.fail('sent a cancelled query'),
      close: async () => {}, ...backend,
    });
    try {
      assert.equal(db.cancellation, backend.interrupt && backend.supportsInterrupt !== false ? 'in-flight' : 'before-start');
      const reason = new Error('stopped');
      await assert.rejects(db.query('select 1', [], { signal: AbortSignal.abort(reason) }), reason);
    } finally {
      await db.close();
    }
  }
});

test('a failed exchange releases the backend and stops queued work', async () => {
  for (const send of [db => db.exec('commit'), db => db.protocol(new Uint8Array())]) {
    const failure = new Error('storage transaction aborted');
    let sends = 0, closes = 0;
    const db = new Database({
      greeting: new Uint8Array(),
      send() { sends++; throw failure; },
      async close() { closes++; },
    });
    const failed = send(db);
    const queued = db.query('select 1');
    await assert.rejects(failed, failure);
    await assert.rejects(queued, /closed/);
    assert.equal(db.closed, true);
    assert.equal(closes, 1);
    await assert.rejects(db.save(), /closed/);
    await db.close();
    assert.equal(sends, 1);
    assert.equal(closes, 1);
  }
});
