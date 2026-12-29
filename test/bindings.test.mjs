import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Postgres, sql, types } from 'postgres-database';

async function open(t, options = {}) {
  const db = await Postgres.open('memory://', { autovacuum: false, ...options });
  t.after(() => db.close());
  return db;
}

test('queued statements and transactions retain each submitted row', async t => {
  const db = await open(t);
  const insert = async (target, start) => {
    const row = [0, { items: [1, 2] }, Buffer.from([0, 7, 0]).subarray(1, 2), new Date(1234)];
    const writes = [];
    for (let i = start; i < start + 8; i++) {
      row[0] = i;
      row[1].items[1] = i;
      row[2][0] = i;
      row[3].setTime(i);
      writes.push(target.query('insert into events values ($1, $2, $3, $4)', row));
    }
    await Promise.all(writes);
  };
  await db.exec('create table events (id int, info jsonb, payload bytea, at timestamptz)');
  await insert(db, 0);
  await db.transaction(tx => insert(tx, 8));
  const { rows } = await db.query('table events order by id');
  assert.equal(rows.length, 16);
  for (const [i, row] of rows.entries()) {
    assert.deepEqual(row, { id: i, info: { items: [1, i] }, payload: Uint8Array.of(i), at: new Date(i) });
  }
});

test('template values are captured at submission and custom serializers receive their class', async t => {
  class Label {
    #text = 'custom';
    read() { return this.#text; }
  }
  const label = new Label();
  const db = await open(t, { serializers: { [types.text]: value => {
    assert.equal(value, label);
    return value.read();
  } } });
  const source = { number: 3 };
  const part = sql`${source}::jsonb`;
  source.number = 4;
  const result = db.sql`select ${part} as doc, ${label}::text as label`;
  source.number = 5;
  assert.deepEqual((await result).rows, [{ doc: { number: 4 }, label: 'custom' }]);
});

test('binary arrays preserve ArrayBuffer contents including empty and nested values', async t => {
  const db = await open(t);
  const data = Uint8Array.of(0, 34, 92, 255);
  const empty = new ArrayBuffer(0);
  const arg = [[data.buffer, null], [empty, Uint8Array.of(1, 2).buffer]];
  const response = db.query('select $1::bytea[] as bytes', [arg]);
  data.fill(0);
  assert.deepEqual((await response).rows[0].bytes, [
    [Uint8Array.of(0, 34, 92, 255), null], [new Uint8Array(), Uint8Array.of(1, 2)],
  ]);
});

test('negative zero retains its sign in floating parameters and array elements', async t => {
  const db = await open(t);
  for (const type of ['float4', 'float8']) {
    const { rows } = await db.query(`select $1::${type} as value, $2::${type}[] as items`, [-0, [-0, 0, null]]);
    assert.deepEqual(rows, [{ value: -0, items: [-0, 0, null] }]);
  }
});

test('JSON values keep custom conversions and exact numeric literals', async t => {
  const db = await open(t);
  const price = Object.defineProperty({ price: 2 }, 'toJSON', {
    value() { return { price: this.price * 100 }; },
  });
  const read = async value => (await db.query('select $1::jsonb::text as doc', [value])).rows[0].doc;
  assert.equal(await read(price), '{"price": 200}');
  if (JSON.rawJSON) assert.equal(await read({ id: JSON.rawJSON('9007199254740993') }), '{"id": 9007199254740993}');
});

test('custom serializers receive subclasses with their private fields', async t => {
  class Amounts extends Array { describe() { return this.join(':'); } }
  class Payload extends Uint8Array {
    #label;
    constructor(data, label) { super(data); this.#label = label; }
    describe() { return this.#label; }
  }
  const db = await open(t, { serializers: { [types.text]: value => value.describe() } });
  const args = [new Amounts(5, 10), new Payload([7], 'original')];
  assert.deepEqual((await db.query('select $1::text as a, $2::text as b', args)).rows, [{ a: '5:10', b: 'original' }]);
});

test('queued COPY captures inline byte buffers and arrays while keeping generators lazy', async t => {
  const db = await open(t);
  await db.exec('create table ids (id int)');
  const command = 'copy ids from stdin';
  const bytes = Buffer.from('0\n');
  const chunks = [bytes];
  const insert = async (target, start) => {
    const writes = [];
    for (let i = start; i < start + 4; i++) {
      bytes[0] = 48 + i;
      writes.push(target.copyFrom(command, i % 2 ? chunks : bytes));
    }
    bytes[0] = 0;
    await Promise.all(writes);
  };
  await insert(db, 0);
  await db.transaction(tx => insert(tx, 4));
  let started = false;
  function* generator() { started = true; yield '8\n'; }
  const copy = db.copyFrom(command, generator());
  assert.equal(started, false);
  await copy;
  assert.deepEqual((await db.query('select id from ids order by id')).rows.map(row => row.id), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
});
