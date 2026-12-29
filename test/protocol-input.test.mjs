import assert from 'node:assert/strict';
import test from 'node:test';
import { Postgres } from 'postgres-database';

function frame(type, text = '') {
  const data = Buffer.from(text);
  const bytes = Buffer.alloc(5 + data.length);
  bytes[0] = type.charCodeAt(0);
  bytes.writeUInt32BE(data.length + 4, 1);
  bytes.set(data, 5);
  return bytes;
}

function types(reply) {
  const bytes = Buffer.from(reply);
  let tags = '';
  for (let at = 0; at < bytes.length; at += 1 + bytes.readUInt32BE(at + 1))
    tags += String.fromCharCode(bytes[at]);
  return tags;
}

test('a worker requests COPY input after the real CopyInResponse and resumes ordinary commands', { timeout: 60000 }, async t => {
  const db = await Postgres.open('memory://', { worker: true });
  t.after(() => db.close());
  await db.exec('create table receipts(id bigint primary key, body text)');
  const command = frame('Q', 'copy receipts from stdin\0');
  const body = 'é'.repeat(100000);
  const data = [frame('d', '9007199254740993\t' + body + '\n'), frame('d', '9\tmore\n'), frame('c')];
  const replies = [];
  const result = await db.protocolWithInput(command, async partial => {
    replies.push(types(partial));
    await new Promise(resolve => setImmediate(resolve));
    return data.shift() ?? null;
  });
  assert.deepEqual(replies, ['G', '', '']);
  assert.equal(types(result), 'CZ');
  assert.deepEqual((await db.query('select id::text, body from receipts order by id desc')).rows[0],
    { id: '9007199254740993', body });
  for (const end of [null, frame('f', 'input closed\0')]) {
    const messages = [frame('d', '10\tpartial\n'), end];
    const failed = await db.protocolWithInput(command, () => messages.shift() ?? null);
    assert.equal(types(failed), 'EZ');
  }
  const rejected = await db.protocolWithInput(frame('Q', 'copy missing_table from stdin\0'), () => assert.fail('unexpected input'));
  assert.equal(types(rejected), 'EZ');
  assert.equal((await db.query('select count(*)::int as n from receipts')).rows[0].n, 2);
  assert.equal(types(await db.protocolWithInput(frame('Q', 'select 1\0'), () => assert.fail('unexpected input'))), 'TDCZ');
});

test('input failures release the waiting worker and reach the caller', { timeout: 60000 }, async t => {
  const db = await Postgres.open('memory://', { worker: true });
  t.after(() => db.close());
  await db.exec('create table events (id int)');
  const source = new Error('source closed');
  let first = true;
  await assert.rejects(db.protocolWithInput(frame('Q', 'copy events from stdin\0'), async () => {
    if (first) { first = false; return frame('d', '2\n'); }
    throw source;
  }), source);
  assert.equal(db.closed, false);
  assert.deepEqual((await db.query('select * from events')).rows, []);
  await db.exec('begin');
  await assert.rejects(db.protocolWithInput(frame('Q', 'copy events from stdin\0'), () => { throw source; }), source);
  await assert.rejects(db.query('select 1'), { code: '25P02' });
  await db.exec('rollback');
  assert.deepEqual((await db.query('select * from events')).rows, []);
});

test('a truncated input frame releases the waiting worker', { timeout: 60000 }, async t => {
  const db = await Postgres.open('memory://', { worker: true });
  t.after(() => db.close());
  await db.exec('create table events (id int)');
  const partial = frame('d', '1\n').subarray(0, 5);
  await assert.rejects(db.protocolWithInput(frame('Q', 'copy events from stdin\0'), () => partial),
    /one complete PostgreSQL message/);
  assert.deepEqual((await db.query('select * from events')).rows, []);
});

test('checking interactive input support preserves a worker with private memory', { timeout: 60000 }, async t => {
  const shared = globalThis.SharedArrayBuffer;
  let db;
  try {
    globalThis.SharedArrayBuffer = undefined;
    db = await Postgres.open('memory://', { worker: true });
  } finally { globalThis.SharedArrayBuffer = shared; }
  t.after(() => db.close());
  await db.exec('create table events (id int); insert into events values (7)');
  await assert.rejects(db.protocolWithInput(frame('Q', 'copy events from stdin\0'), () => null), /shared memory/);
  assert.deepEqual((await db.query('select * from events')).rows, [{ id: 7 }]);
});

test('COPY processes statement timeouts that expire while waiting for the next frame', { timeout: 60000 }, async t => {
  const db = await Postgres.open('memory://', { worker: true });
  t.after(() => db.close());
  await db.exec("create table events (id int); set statement_timeout = '100ms'");
  let first = true;
  const failed = await db.protocolWithInput(frame('Q', 'copy events from stdin\0'), async () => {
    if (!first) return frame('c');
    first = false;
    await new Promise(resolve => setTimeout(resolve, 250));
    return frame('d', '1\n');
  });
  assert.equal(first, false);
  assert.equal(types(failed), 'EZ');
  assert.ok(Buffer.from(failed).includes('C57014\0'));
  await db.exec('reset statement_timeout');
  assert.deepEqual((await db.query('select * from events')).rows, []);
});
