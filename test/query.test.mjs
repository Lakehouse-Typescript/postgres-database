import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseError, Postgres, types } from 'postgres-database';

async function open(t, options) {
  const db = await Postgres.open('memory://', { autovacuum: false, ...options });
  t.after(() => db.close());
  return db;
}

test('index scans and retries agree at the right edge of a multi-page bigint index', async t => {
  const db = await open(t);
  await db.exec(`
    create table ids (id bigint primary key);
    insert into ids select 9007199254740992 + i from generate_series(1, 4096) i;
    insert into ids values (-9223372036854775808), (-1), (0), (9223372036854775807);
    set enable_seqscan = off;
    set enable_bitmapscan = off`);
  const replay = await db.query(`
    insert into ids select 9007199254740992 + i from generate_series(4097, 1, -1) i
    on conflict do nothing returning id::text`);
  assert.deepEqual(replay.rows, [{ id: '9007199254745089' }]);
  const last = await db.query('select id::text as k from ids where id <= 9223372036854775807 order by id desc limit 3');
  assert.deepEqual(last.rows, [{ k: '9223372036854775807' }, { k: '9007199254745089' }, { k: '9007199254745088' }]);
  assert.equal((await db.query('select id from ids where id > 9223372036854775807')).rowCount, 0);
  const first = await db.query('select id::text as k from ids where id < 0 order by id');
  assert.deepEqual(first.rows, [{ k: '-9223372036854775808' }, { k: '-1' }]);
});

test('descending and composite index scans retain equal keys and null ordering', async t => {
  const db = await open(t);
  await db.exec(`
    create table events (k int, n int);
    create index by_key on events (k desc nulls last, n);
    insert into events select i % 8, i from generate_series(1, 4096) i;
    insert into events values (null, 1), (null, 2), (0, 4096);
    set enable_seqscan = off;
    set enable_bitmapscan = off`);
  const tail = await db.query('select k, n from events order by k asc nulls first, n desc limit 5');
  assert.deepEqual(tail.rows, [
    { k: null, n: 2 }, { k: null, n: 1 }, { k: 0, n: 4096 }, { k: 0, n: 4096 }, { k: 0, n: 4088 },
  ]);
  const range = await db.query('select n from events where k = 0 and n >= 4088 order by n');
  assert.deepEqual(range.rows, [{ n: 4088 }, { n: 4096 }, { n: 4096 }]);
});

test('an index with posting lists retains every duplicate when more equal keys arrive', async t => {
  const db = await open(t);
  await db.exec(`
    create table repeated (k int, n int);
    insert into repeated select 7, i from generate_series(1, 4096) i;
    create index on repeated (k);
    insert into repeated select 7, i from generate_series(4097, 4608) i;
    insert into repeated values (6, 0), (8, 4609);
    set enable_seqscan = off;
    set enable_bitmapscan = off`);
  const { rows } = await db.query('select n from repeated where k < 8 order by k desc');
  assert.equal(rows.pop().n, 0);
  assert.deepEqual(rows.map(r => r.n).sort((a, b) => a - b), Array.from({ length: 4608 }, (_, i) => i + 1));
});

test('local advisory locks keep separate counts by key and mode', async t => {
  const db = await open(t);
  await db.exec(`
    select pg_advisory_lock(1), pg_advisory_lock(1), pg_advisory_lock_shared(1);
    select pg_advisory_lock(i) from generate_series(2, 50) i`);
  const unlock = async sql => (await db.query(`select ${sql} as released`)).rows[0].released;
  assert.equal(await unlock('pg_advisory_unlock(1)'), true);
  assert.equal(await unlock('pg_advisory_unlock_shared(1)'), true);
  assert.equal(await unlock('pg_advisory_unlock_shared(1)'), false);
  assert.equal(await unlock('pg_advisory_unlock(1)'), true);
  assert.equal(await unlock('pg_advisory_unlock(1)'), false);
  const { rows } = await db.query('select pg_advisory_unlock(i) as released from generate_series(50, 2, -1) i');
  assert.deepEqual(rows, Array(49).fill({ released: true }));
});

test('COPY preserves long decimal fields, alternative syntax and soft conversion errors', async t => {
  const db = await open(t);
  await db.exec('create table numbers (v bigint, n int)');
  const values = ['0', '-9999999999', '10000000000', '9007199254740993', '-9223372036854775808', '9223372036854775807'];
  const input = values.map((v, i) => `${v}\t${i}\n`).join('');
  assert.equal(await db.copyFrom('copy numbers from stdin', [input.slice(0, 23), input.slice(23)]), values.length);
  assert.deepEqual((await db.query('select v::text from numbers order by n')).rows, values.map(v => ({ v })));
  for (const v of ['9223372036854775808', '-9223372036854775809']) {
    await assert.rejects(db.copyFrom('copy numbers from stdin', `${v}\t0\n`), { code: '22003' });
  }
  await assert.rejects(db.copyFrom('copy numbers from stdin', '12x\t0\n'), { code: '22P02' });
  assert.equal(await db.copyFrom('copy numbers from stdin (format csv, on_error ignore)',
    '0x2a,10\ninvalid,11\n" +4_2 ",12\n000000000000000000042,13\n,14\n'), 4);
  assert.deepEqual((await db.query('select v::text from numbers where n >= 10 order by n')).rows,
    [{ v: '42' }, { v: '42' }, { v: '42' }, { v: null }]);
});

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
