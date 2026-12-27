import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseError, Postgres, types } from 'postgres-database';

async function open(t, options) {
  const db = await Postgres.open('memory://', { autovacuum: false, ...options });
  t.after(() => db.close());
  return db;
}

test('an error from a result parser never replays a completed write', async t => {
  const db = await open(t);
  await db.exec('create table events (id int)');
  const insert = 'insert into events values ($1) returning id';
  await db.query(insert, [1]);
  for (const [id, code, message] of [[2, '26000', 'missing statement'], [3, '0A000', 'cached plan failed']]) {
    const error = new DatabaseError({ C: code, M: message });
    const parsers = { [types.int4]: () => { throw error; } };
    await assert.rejects(db.query(insert, [id], { parsers }), e => e === error);
  }
  assert.deepEqual((await db.query('table events order by id')).rows, [{ id: 1 }, { id: 2 }, { id: 3 }]);
});

test('SQLSTATEs raised by a function leave its sequence advanced exactly once per call', async t => {
  const db = await open(t, { worker: true });
  await db.exec(`
    create sequence calls;
    create function fail(code text) returns int language plpgsql as $$
    begin
      perform nextval('calls');
      raise exception 'cached plan error in function' using errcode = code;
    end $$`);
  for (const code of ['26000', '26000', '0A000']) {
    await assert.rejects(db.query('select fail($1)', [code]), { code, message: 'cached plan error in function' });
  }
  assert.deepEqual((await db.query('select last_value from calls')).rows, [{ last_value: 3 }]);
});

test('a real plan invalidation refreshes fields before the statement executes', async t => {
  const db = await open(t);
  await db.exec(`
    create table events (id int);
    create function extend_events() returns void language plpgsql as $$
    begin alter table events add note text default 'new'; end $$`);
  const insert = 'insert into events (id) values ($1) returning *';
  for (const id of [1, 2]) await db.query(insert, [id]);
  await db.query('select extend_events()');
  assert.deepEqual((await db.query(insert, [3])).rows, [{ id: 3, note: 'new' }]);
  assert.equal((await db.query('table events')).rowCount, 3);
});

test('each result owns the field descriptions used to decode its rows', async t => {
  const db = await open(t);
  const sql = 'select $1::int as n, $2::text as label';
  const original = await db.query(sql, [1, 'a']);
  const previous = await db.query(sql, [2, 'b']);
  previous.fields[0].type = types.text;
  previous.fields[0].name = 'changed';
  previous.fields.pop();
  const next = await db.query(sql, [3, 'c']);
  assert.deepEqual(next.rows, [{ n: 3, label: 'c' }]);
  assert.deepEqual(next.fields, original.fields);
});

test('a throwing notice handler during Parse leaves no plans or open command cycle', async t => {
  const failure = new Error('notice failed');
  const db = await open(t, { onNotice() { throw failure; } });
  const sql = 'select $1::text as "' + 'x'.repeat(65) + '"';
  for (let i = 0; i < 4; i++) await assert.rejects(db.query(sql, ['ok']), e => e === failure);
  assert.equal((await db.query('select * from pg_prepared_statements')).rowCount, 0);
  await db.transaction(tx => tx.query('select 1'));
});

test('parameter counts use all 16 bits of the wire format', async t => {
  const db = await open(t);
  const count = 65535;
  const values = Array.from({ length: count }, (_, i) => i);
  const sql = 'select (array[' + values.map(i => '$' + (i + 1) + '::int').join(',') + '])[65535] as last';
  assert.deepEqual((await db.query(sql, values)).rows, [{ last: 65534 }]);
  await assert.rejects(db.query(sql, [...values, 0]), /65535/);
  assert.deepEqual((await db.query('select 1 as n')).rows, [{ n: 1 }]);
});

test('COPY preserves Unicode characters split across string chunks', async t => {
  const db = await open(t);
  await db.exec('create table names (v text)');
  const text = 'München 🐘\n😄🐘\n';
  async function* chunks() {
    for (const unit of text.split('')) { yield unit; yield ''; }
    yield Buffer.from('bytes\n');
  }
  assert.equal(await db.copyFrom('copy names from stdin', chunks()), 3);
  assert.equal(new TextDecoder().decode(await db.copyTo('copy names to stdout')), text + 'bytes\n');
});
