import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DatabaseError, Postgres, identifier, join, sql, types } from 'postgres-database';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'embedded-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
/** Open a database that is closed after the test. */
const open = async (t, ...args) => { const db = await Postgres.open(...args); t.after(() => db.close()); return db; };

test('values', async (t) => {
  const db = await open(t);
  const { rows, fields, command, rowCount } = await db.query(`select 1::int2 a, 2 b, 3::int8 c, 9007199254740993::int8 d, 1.50::numeric e, 0.1::float8 f, 'NaN'::float8 g, true h, null i,
    '{"x":[1,null]}'::jsonb j, '\\x00ff'::bytea k, '2026-01-02 03:04:05.678+02'::timestamptz l, '2026-01-02'::date m, array[[1,2],[3,null]] n, array['a"b', 'NULL', null, 'c,d', ''] o, '0044-03-15 BC'::date p, 'infinity'::timestamptz q`);
  assert.deepEqual(rows[0], { a: 1, b: 2, c: 3, d: 9007199254740993n, e: '1.50', f: 0.1, g: NaN, h: true, i: null, j: { x: [1, null] }, k: Uint8Array.of(0, 255), l: new Date('2026-01-02T01:04:05.678Z'), m: '2026-01-02', n: [[1, 2], [3, null]], o: ['a"b', 'NULL', null, 'c,d', ''], p: '0044-03-15 BC', q: 'infinity' });
  assert.equal(fields[1].type, types.int4); assert.equal(command, 'SELECT'); assert.equal(rowCount, 1);
  const given = [true, 12n, 1.5, 'ü"\\', new Date(0), Uint8Array.of(1, 2), { a: 1 }, ['x', null, 'y"z'], [{ b: 2 }], null];
  const back = await db.query('select $1::bool, $2::int8, $3::float8, $4::text, $5::timestamptz, $6::bytea, $7::jsonb, $8::text[], $9::jsonb[], $10::int', given, { array: true });
  assert.deepEqual(back.rows[0], [true, 12, 1.5, 'ü"\\', new Date(0), Uint8Array.of(1, 2), { a: 1 }, ['x', null, 'y"z'], [{ b: 2 }], null]);
});

test('statements that are run again', async (t) => {
  const db = await open(t); await db.exec('create table t (a int primary key, b text)');
  for (let i = 0; i < 50; i++) assert.equal((await db.query('insert into t values ($1, $2)', [i, `n${i}`])).rowCount, 1);
  for (let i = 0; i < 5; i++) assert.deepEqual((await db.query('select * from t where a = $1', [i])).rows, [{ a: i, b: `n${i}` }]);
  await db.exec('alter table t add c int default 7'); assert.deepEqual((await db.query('select * from t where a = $1', [1])).rows, [{ a: 1, b: 'n1', c: 7 }]);
  await db.query("do $$ begin alter table t drop b; end $$"); assert.deepEqual((await db.query('select * from t where a = $1', [1])).rows, [{ a: 1, c: 7 }]);
  await db.exec('deallocate all'); assert.equal((await db.query('select * from t where a = $1', [2])).rows.length, 1);
  assert.equal((await db.query('update t set c = 1 where a < $1', [10])).rowCount, 10); assert.equal((await db.query('delete from t')).rowCount, 50);
});

test('errors', async (t) => {
  const db = await open(t); await db.exec('create table t (a int constraint small check (a < 10))');
  await assert.rejects(db.query('insert into t values ($1)', [11]), (e) => e instanceof DatabaseError && e.code === '23514' && e.constraint === 'small' && e.table === 't' && e.query === 'insert into t values ($1)');
  await assert.rejects(db.query('selec 1'), { code: '42601', position: 1 }); await assert.rejects(db.query('select 1; select 2'), /multiple commands/); await assert.rejects(db.query('select $1::int', []), { code: '08P01' }); await assert.rejects(db.query('select $1::int', [1, 2]), TypeError); await assert.rejects(db.query('select $1::int', ['x']), { code: '22P02' });
  assert.deepEqual((await db.query('select 1 as x')).rows, [{ x: 1 }]);
});

test('transactions', async (t) => {
  const db = await open(t); await db.exec('create table t (a int)'); const count = async () => (await db.query('select count(*) from t')).rows[0].count;
  assert.equal(await db.transaction(async (tx) => { await tx.query('insert into t values (1)'); return 5; }), 5);
  await assert.rejects(db.transaction(async (tx) => { await tx.query('insert into t values (2)'); throw new Error('no'); }), /no/); assert.equal(await count(), 1);
  await db.transaction(async (tx) => { await tx.query('insert into t values (3)'); await assert.rejects(tx.transaction(async (p) => { await p.query('insert into t values (4)'); await p.query('select 1/0'); }), { code: '22012' }); await tx.query('insert into t values (5)'); }); assert.equal(await count(), 3);
  await db.transaction(async (tx) => { await tx.query('delete from t'); await tx.rollback(); }); assert.equal(await count(), 3);
  await assert.rejects(db.transaction(async (tx) => { await tx.query('select 1/0').catch(() => {}); }), /rolled back/);
  await assert.rejects(db.transaction((tx) => tx.query('insert into t values (1)'), { readOnly: true }), { code: '25006' });
  const all = await Promise.all([db.transaction(async (tx) => (await tx.query('select 1 as x')).rows[0].x), db.query('select 2 as x').then((r) => r.rows[0].x), db.query('select 3 as x').then((r) => r.rows[0].x)]); assert.deepEqual(all, [1, 2, 3]);
});

test('templates', async (t) => {
  const db = await open(t); await db.exec('create table "odd name" (id int, "Col" text)'); await db.sql`insert into ${identifier('odd name')} values ${join([[1, 'a'], [2, "b'"], [3, 'c']].map(([i, t]) => sql`(${i}, ${t})`))}`;
  const where = sql`${identifier('Col')} in (${join(['a', "b'"])})`; assert.deepEqual((await db.sql`select id from "odd name" where ${where} and id > ${1}`).rows, [{ id: 2 }]);
});

test('notifications and notices', async (t) => {
  const notices = []; const db = await open(t, 'memory://', { onNotice: (n) => notices.push(n.message) }); const got = [], stop = await db.listen('Chan', (p) => got.push(p));
  await db.query(`select pg_notify('Chan', 'one')`); await db.transaction((tx) => tx.exec(`notify "Chan", 'two'`)); await stop(); await db.query(`select pg_notify('Chan', 'three')`); assert.deepEqual(got, ['one', 'two']);
  await db.exec(`do $$ begin raise notice 'hello %', 1; end $$`); assert.deepEqual(notices, ['hello 1']);
});

test('copy', async (t) => {
  const db = await open(t); await db.exec('create table t (a int, b text)'); assert.equal(await db.copyFrom('copy t from stdin (format csv)', ['1,x\n2,', '"y ""z"""\n']), 2);
  const big = 'x'.repeat(100000); assert.equal(await db.copyFrom('copy t from stdin', `3\t${big}\n`), 1); assert.equal(new TextDecoder().decode(await db.copyTo('copy (select a, left(b, 5) from t order by a) to stdout')), '1\tx\n2\ty "z"\n3\txxxxx\n');
  await assert.rejects(db.copyFrom('copy t from stdin', 'nonsense\n'), { code: '22P02' }); await assert.rejects(db.exec('copy t from stdin'), /too early/); assert.equal((await db.query('select count(*) from t')).rows[0].count, 3);
});

test('a data folder', async (t) => {
  const dir = path.join(tmp, 'folder'); for (let i = 0; i < 3; i++) { const db = await Postgres.open(dir); await db.exec('create table if not exists t (a serial, b text); insert into t (b) select md5(i::text) from generate_series(1, 1000) i'); assert.equal((await db.query('select count(*) from t')).rows[0].count, (i + 1) * 1000); await assert.rejects(Postgres.open(dir), /open already/); await db.close(); assert.equal(db.closed, true); await assert.rejects(db.query('select 1'), /closed/); }
  fs.mkdirSync(path.join(tmp, 'other')); fs.writeFileSync(path.join(tmp, 'other/file'), ''); await assert.rejects(Postgres.open(path.join(tmp, 'other')), /other files/); await assert.rejects(Postgres.open(dir, { database: 'nope' }), { code: '3D000' });
});

test('who may open a folder', async (t) => {
  const dir = path.join(tmp, 'held'), here = new URL('../dist/index.mjs', import.meta.url).href; let db = await Postgres.open(dir); await db.exec('create table t (x int)');
  const elsewhere = (code) => new Promise((ok) => { const c = spawn(process.execPath, ['--input-type=module', '-e', `import { Postgres } from '${here}'; const db = await Postgres.open(${JSON.stringify(dir)}); ${code}`], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('close', (status, signal) => ok({ status, signal, err })); });
  await assert.rejects(Postgres.open(dir), /open already/); await assert.rejects(Postgres.open(dir, { worker: true }), /open already/); assert.match((await elsewhere('await db.close()')).err, /already exists.*PID \d+/); await db.close();
  // a program that was killed leaves its lock behind
  assert.equal((await elsewhere("await db.exec('insert into t values (1)'); process.kill(process.pid, 'SIGKILL')")).signal, 'SIGKILL'); assert.ok(fs.existsSync(path.join(dir, 'postmaster.pid')));
  db = await Postgres.open(dir, { worker: true }); assert.deepEqual((await db.query('select x from t')).rows, [{ x: 1 }]); await db.close(); assert.ok(!fs.existsSync(path.join(dir, 'postmaster.pid')));
});

test('time', async (t) => {
  const db = await open(t); let from = performance.now(); await db.query('select pg_sleep(0.2)'); assert.ok(performance.now() - from >= 199); await db.exec("set statement_timeout = '100ms'");
  for (const q of ['select pg_sleep(20)', 'select count(*) from generate_series(1, 1000000000)', 'do $$ begin loop null; end loop; end $$']) { from = performance.now(); await assert.rejects(db.query(q), { code: '57014' }); assert.ok(performance.now() - from < 5000); }
});

test('stopping a statement', async (t) => {
  const db = await open(t, 'memory://', { worker: true }), after = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return { signal: c.signal }; }; await db.exec('create table t (x int)');
  await assert.rejects(db.query('select pg_sleep(20)', [], after(50)), { name: 'AbortError' }); await assert.rejects(db.query('select count(*) from generate_series(1, $1::int8)', [1e10], after(50)), { name: 'AbortError' });
  await assert.rejects(db.exec('insert into t values (1); do $$ begin loop null; end loop; end $$', after(50)), { name: 'AbortError' }); await assert.rejects(db.query('select 1', [], { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.deepEqual((await db.query('select count(*) from t', [], after(5000))).rows, [{ count: 0 }]);
});

test('save and load', async (t) => {
  const db = await open(t); await db.exec(`create table t as select i, repeat('x', i) r from generate_series(1, 5000) i; create index on t (i); create sequence s; select nextval('s'), nextval('s'); create unlogged table u as select 1 as a`);
  const saved = await db.save(); await db.exec('drop table t');
  for (const where of ['memory://', path.join(tmp, 'loaded')]) { const other = await Postgres.open(where, { load: saved }); assert.deepEqual((await other.query('select count(*), sum(length(r)) from t')).rows, [{ count: 5000, sum: 12502500 }]); assert.ok((await other.query(`select nextval('s') as n`)).rows[0].n >= 3); assert.equal((await other.query('select * from u')).rowCount, 1); await other.exec('insert into t values (0, null)'); await other.exec('vacuum t'); await other.close(); }
});

test('languages', async (t) => {
  const db = await open(t), list = async (q) => (await db.query(q, [], { array: true })).rows.map((r) => r[0]); await db.exec(`create table w (x text); insert into w values ('zebra'), ('Ärger'), ('apfel'), ('Öl'), ('ohr'), ('10'), ('9')`);
  assert.deepEqual(await list(`select x from w order by x collate "de-x-icu"`), ['10', '9', 'apfel', 'Ärger', 'ohr', 'Öl', 'zebra']); assert.deepEqual(await list(`select x from w order by x collate "sv-x-icu"`), ['10', '9', 'apfel', 'ohr', 'zebra', 'Ärger', 'Öl']);
  await db.exec(`create collation numbers (provider = icu, locale = 'en-u-kn'); create collation loose (provider = icu, locale = 'und-u-ks-level1', deterministic = false)`); assert.deepEqual(await list(`select x from w order by x collate numbers limit 2`), ['9', '10']); assert.deepEqual(await list(`select x from w where x = 'ARGER' collate loose`), ['Ärger']);
  assert.deepEqual((await db.query(`select upper('istanbul' collate "tr-x-icu") a, initcap('ijsland der''s' collate "nl-x-icu") b, casefold('Straße' collate "de-x-icu") c`)).rows, [{ a: 'İSTANBUL', b: "IJsland Der's", c: 'strasse' }]);
});

test('words, zones and shifts', async (t) => {
  const db = await open(t, 'memory://', { settings: { timezone: 'UTC' } }), one = async (q) => (await db.query(q, [], { array: true })).rows.map((r) => r[0]).join(' ');
  assert.equal(await one(`select (ts_lexize(d::regdictionary, w))[1] from (values ('dutch_stem', 'gebeurtenissen'), ('dutch_stem', 'herinneringen'), ('german_stem', 'aufeinanderfolgenden'), ('finnish_stem', 'edeltäjiinsä'), ('spanish_stem', 'comunicándose'), ('danish_stem', 'indtægterne')) v(d, w)`), 'beurtenis herinner aufeinanderfolg edeltäj comunic indtæg');
  assert.equal(await one(`select ((timestamptz '1916-04-30 22:00Z' + n * interval '1 second') at time zone 'Europe/Berlin')::text from generate_series(-1, 0) n`), '1916-04-30 22:59:59 1916-05-01 00:00:00');
  assert.equal(await one(`select (1::int8 << n)::text from unnest(array[1, 63, 65, -1]) n`), '2 -9223372036854775808 2 -9223372036854775808');
});

test('large values', async (t) => {
  const db = await Postgres.open(); t.after(() => db.close());
  await db.exec(`create table big (id int, a text, b text compression pglz); insert into big select i, string_agg(md5(j::text) || ' and much more of the same text', ''), string_agg(md5(j::text) || ' and much more of the same text', '') from generate_series(1, 5) i, generate_series(1, 2000) j group by i`);
  const { rows } = await db.query(`select pg_column_compression(a) x, pg_column_compression(b) y, a = b same, length(a) n, substr(a, 80001, 9) part, pg_column_size(a) < length(a) smaller from big limit 1`);
  assert.deepEqual({ ...rows[0] }, { x: 'lz4', y: 'pglz', same: true, n: 126000, part: rows[0].part, smaller: true }); assert.equal(rows[0].part.length, 9);
});

test('a thread', async (t) => {
  const lines = []; const db = await open(t, 'memory://', { worker: true, onLog: (l) => lines.push(l) }); assert.deepEqual((await db.query('select $1::text as t', ['x'])).rows, [{ t: 'x' }]); await assert.rejects(db.query('select 1/0'), (e) => e instanceof DatabaseError && e.code === '22012'); assert.ok(lines.some((l) => l.includes('division by zero')));
  let ticks = 0; const timer = setInterval(() => ticks++, 5); await db.query('select count(*) from generate_series(1, 300000)'); clearInterval(timer); assert.ok(ticks > 3); await assert.rejects(Postgres.open('memory://', { worker: true, database: 'nope' }), { code: '3D000' });
});

test('hash groups keep nulls, exact keys and separate aggregate states', async (t) => {
  const db = await open(t);
  await db.exec(`create table t as select i, case when i % 9 <> 0 then i % 7 - 3 end as k
    from generate_series(1, 6000) i; analyze t`);
  const queries = [
    'select k, count(*), sum(i), max(i) filter (where i % 2 = 0) from t group by k order by k',
    'select k::smallint, sum(i) from t group by 1 order by 1',
    'select 9007199254740996 + k, sum(i) from t group by 1 order by 1',
    'select distinct k from t order by k',
    'select k >= 0, sum(i) from t group by 1 order by 1',
    "select date '2026-01-01' + k, sum(i) from t group by 1 order by 1",
    "select timestamp '2000-01-01' + k * interval '1 microsecond', sum(i) from t group by 1 order by 1",
    "select timestamptz '2026-01-01 00:00Z' + k * interval '1 hour', sum(i) from t group by 1 order by 1",
    // The same plan rescans the inner aggregate with a different input each time.
    `select n, (select max(s) from (select k, sum(i) s from t where i <= n group by k) g)
       from (values (2000), (6000), (3000)) v(n) order by n`,
  ];
  for (const sql of queries) {
    const plan = await db.query('explain (costs off) ' + sql, [], { array: true });
    assert.match(plan.rows.flat().join('\n'), /HashAggregate/);
    const hashed = await db.query(sql);
    await db.exec('set enable_hashagg = off');
    const sorted = await db.query(sql);
    assert.deepEqual(hashed.rows, sorted.rows);
    await db.exec('reset enable_hashagg');
  }
});

test('integer hash groups preserve counts when the table grows and spills', async (t) => {
  const db = await open(t);
  await db.exec(`set work_mem = '64kB'; set hash_mem_multiplier = 1; set enable_sort = off;
    create table t as select i from generate_series(1, 6000) i; analyze t`);
  const sql = `select count(*) groups, min(n), max(n), sum(s)::bigint total from
    (select i % 2000, count(*) n, sum(i) s from t group by 1) g`;
  const plan = await db.query('explain (analyze, costs off, timing off) ' + sql, [], { array: true });
  assert.match(plan.rows.flat().join('\n'), /Disk Usage:/);
  assert.deepEqual((await db.query(sql)).rows, [{ groups: 2000, min: 3, max: 3, total: 18003000 }]);
});

test('compiled integer membership preserves SQL nulls and exact bigint keys', async (t) => {
  const db = await open(t);
  await db.exec(`create table t as select i, nullif(i % 16, 0) as x,
    9007199254740992 + i % 16 as wide from generate_series(1, 2400) i`);
  const { rows } = await db.query(`select i,
    x in (1, 1, 5) as hit, x not in (2, 4, null) as miss,
    x in (1,2,3,4,5,6,7,8,null,10) as mixed,
    x not in (1,2,3,4,5,6,7,8,9,10) as excluded,
    (-x)::smallint = any('{ -1, -3 }'::smallint[]) as small,
    wide in (9007199254740993, 9007199254740995) as exact,
    x = any('{}'::int[]) as empty_any, x <> all('{}'::int[]) as empty_all,
    x = any(array[i % 3, i % 5]) as varying,
    x = all(array[1,2]) as all_eq, x <> any(array[1,2]) as any_ne
    from t order by i`);
  assert.equal(rows.length, 2400);
  for (let i = 1; i <= rows.length; i++) {
    const x = i % 16;
    assert.deepEqual(rows[i - 1], {
      i, hit: x ? x === 1 || x === 5 : null, miss: x === 2 || x === 4 ? false : null,
      mixed: (x >= 1 && x <= 8) || x === 10 ? true : null, excluded: x ? x > 10 : null,
      small: x ? x === 1 || x === 3 : null, exact: x === 1 || x === 3,
      empty_any: false, empty_all: true, varying: x ? x === i % 3 || x === i % 5 : null,
      all_eq: x ? false : null, any_ne: x ? true : null,
    });
  }
  // Reuse the compiled shape with different constants.
  for (const [list, n] of [['1,2,3', 450], ['4,4,5', 300], ['null,null,null', 0]]) {
    assert.deepEqual((await db.query(`select count(*) n from t where x in (${list})`)).rows, [{ n }]);
  }
});

test('compiled scans keep the right offset across nulls, padding and added columns', async (t) => {
  const db = await open(t);
  await db.exec(`create table t (flag bool, small smallint, id int, wide bigint);
    insert into t select i % 2 = 0, -i, i, 9007199254740992 + i from generate_series(1, 1500) i;
    alter table t add column extra int default 7;
    alter table t add column label text default 'old';
    insert into t select i % 2 = 0, case when i % 3 <> 0 then -i end, i, 9007199254740992 + i, 9, 'row-' || i
      from generate_series(1501, 3000) i`);
  const { rows } = await db.query(`select id, small, wide, extra, label from t
    where flag and wide > 9007199254740992 order by id`);
  assert.equal(rows.length, 1500);
  for (let i = 2; i <= 3000; i += 2) {
    assert.deepEqual(rows[i / 2 - 1], {
      id: i, small: i > 1500 && i % 3 === 0 ? null : -i, wide: 9007199254740992n + BigInt(i),
      extra: i <= 1500 ? 7 : 9, label: i <= 1500 ? 'old' : `row-${i}`,
    });
  }
  assert.deepEqual((await db.query('select extra, count(*), sum(id) from t where extra >= 7 group by extra order by extra')).rows,
    [{ extra: 7, count: 1500, sum: 1125750 }, { extra: 9, count: 1500, sum: 3375750 }]);
});

test('compiled scans read past short, long and external text', async (t) => {
  const db = await open(t);
  await db.exec(`create table t (flag bool, label text, wide bigint, suffix text, id int);
    alter table t alter column label set storage external;
    insert into t select i % 2 = 0,
      case i % 8 when 0 then '' when 1 then 'Hà Nội' when 2 then 'Hà NộI'
        when 3 then repeat('a', 126) when 4 then repeat('a', 127)
        when 5 then 'x' when 6 then 'xy' end,
      9007199254740992 + i, 'end-' || i, i from generate_series(1, 2400) i;
    insert into t values (true, repeat('z', 6000), 9007199254743393, 'end-2401', 2401)`);
  // The filter reads up to label. The projection must resume at the right byte.
  const { rows } = await db.query(`select wide, suffix, id from t where label <> 'Hà Nội' order by id`);
  const expected = [];
  for (let id = 1; id <= 2401; id++) {
    if (id <= 2400 && (id % 8 === 1 || id % 8 === 7)) continue;
    expected.push({ wide: 9007199254740992n + BigInt(id), suffix: 'end-' + id, id });
  }
  assert.deepEqual(rows, expected);
  for (const [value, n] of [['', 300], ['Hà Nội', 300], ['a'.repeat(126), 300], ['a'.repeat(127), 300],
    ['a'.repeat(126) + 'b', 0], ['z'.repeat(6000), 1], ['z'.repeat(5999) + 'x', 0]]) {
    assert.deepEqual((await db.query('select count(*) n from t where label = $1', [value])).rows, [{ n }]);
  }
  assert.deepEqual((await db.query(`select count(*) n from t where id > 1200 and wide = 9007199254740992 + id
    and suffix = 'end-' || id`)).rows, [{ n: 1201 }]);
  // A nondeterministic collation can consider different bytes equal.
  await db.exec("create collation ci (provider = icu, locale = 'und-u-ks-level2', deterministic = false)");
  assert.deepEqual((await db.query(`select count(*) filter (where label collate ci = 'Hà Nội') eq,
    count(*) filter (where label collate ci <> 'Hà Nội') ne from t`)).rows, [{ eq: 600, ne: 1501 }]);
});

test('much data', async (t) => {
  const db = await open(t, 'memory://', { settings: { shared_buffers: '2MB' } }); await db.exec(`create table t (id int primary key, a text, b numeric); create index on t (b)`);
  for (let i = 0; i < 2; i++) await db.query('insert into t select i, md5(i::text), i % 1000 from generate_series($1::int, $1::int + 9999) i', [i * 10000]); await db.query('update t set b = b + 1 where id % 3 = 0'); await db.query('delete from t where id % 5 = 0'); await db.exec('vacuum analyze t');
  assert.deepEqual((await db.query('select count(*), sum(b)::text s from t')).rows, [{ count: 16000, s: String([...Array(20000).keys()].filter((i) => i % 5).reduce((n, i) => n + (i % 1000) + (i % 3 ? 0 : 1), 0)) }]); assert.ok((await db.query('select sum(size)::int8 s from pg_ls_waldir()')).rows[0].s < 64 << 20);
});

for (const worker of [false, true]) test(`db.transaction leaves manual transactions alone, worker=${worker}`, async (t) => {
  const db = await open(t, 'memory://', { worker });
  await db.exec('create table ledger (id int)');
  let calls = 0;
  const work = (tx) => { calls++; return tx.query('insert into ledger values (2)'); };

  // Check the session when the queued call runs, after BEGIN has completed.
  await Promise.all([
    db.exec('begin; insert into ledger values (1); savepoint caller'),
    assert.rejects(db.transaction(work), /transaction is already open/),
  ]);
  assert.equal(calls, 0);
  assert.deepEqual((await db.query('table ledger')).rows, [{ id: 1 }]);

  await assert.rejects(db.query('select 1/0'), { code: '22012' });
  await assert.rejects(db.transaction(work), /transaction is already open/);
  await db.exec('rollback to caller');
  assert.deepEqual((await db.query('table ledger')).rows, [{ id: 1 }]);

  // A queued ROLLBACK makes the session available again.
  await Promise.all([db.exec('rollback'), db.transaction(work)]);
  assert.equal(calls, 1);
  assert.deepEqual((await db.query('table ledger')).rows, [{ id: 2 }]);
});

for (const worker of [false, true]) test(`overlapping transaction calls, worker=${worker}`, async (t) => {
  const db = await open(t, 'memory://', { worker });
  await db.exec('create table changes (v int)');
  await db.transaction(async (tx) => {
    const [a, b] = await Promise.all([
      tx.query('select $1::int + 1 as n', [1]),
      tx.query('select upper($1::text) as name', ['alice']),
    ]);
    assert.deepEqual(a.rows, [{ n: 2 }]);
    assert.deepEqual(b.rows, [{ name: 'ALICE' }]);

    await Promise.all([
      tx.transaction(async (nested) => {
        await nested.query('insert into changes values (1)');
        await nested.rollback();
        await assert.rejects(nested.query('select 1'), /transaction is over/);
      }),
      tx.transaction((nested) => nested.query('insert into changes values (2)')),
      tx.query('insert into changes values (3)'),
    ]);
    const [copy, result] = await Promise.all([
      tx.copyFrom('copy changes from stdin', '4\n'),
      tx.query('select array_agg(v order by v) as values from changes'),
    ]);
    assert.equal(copy, 1);
    assert.deepEqual(result.rows, [{ values: [2, 3, 4] }]);
  });

  // A rejected Promise.all can leave work queued when the callback exits.
  await assert.rejects(db.transaction((tx) => Promise.all([
    tx.query('select 1/0'),
    tx.copyFrom('copy changes from stdin', '5\n'),
  ])), { code: '22012' });
  assert.deepEqual((await db.query('select count(*) from changes')).rows, [{ count: 3 }]);
});

test('COPY reserves its turn before reading input and close waits for it', async (t) => {
  const db = await open(t);
  await db.exec('create table t (v text)');
  async function* source() { yield 'a\n'; await Promise.resolve(); yield 'b\n'; }
  const copy = db.copyFrom('copy t from stdin', source());
  const rows = db.query('select v from t order by v');
  const closed = db.close();
  assert.equal(await copy, 2);
  assert.deepEqual((await rows).rows, [{ v: 'a' }, { v: 'b' }]);
  await closed;
  await assert.rejects(db.copyFrom('copy t from stdin', source()), /closed/);
});

test('statement errors leave the session usable and prepared statements bounded', async (t) => {
  const db = await open(t);
  for (const run of [() => db.query('select\0'), () => db.exec('select\0'), () => db.copyTo('copy\0'), () => db.copyFrom('copy\0', '')]) {
    await assert.rejects(run(), TypeError);
    assert.deepEqual((await db.query('select 42 as n')).rows, [{ n: 42 }]);
  }
  const bad = 'select 1 / $1::int';
  for (let i = 0; i < 8; i++) await assert.rejects(db.query(bad, [0]), { code: '22012' });
  assert.equal((await db.query('select count(*) from pg_prepared_statements where statement = $1', [bad])).rows[0].count, 1);
  assert.equal((await db.query(bad, [1], { array: true })).rows[0][0], 1);
});

test('text, timestamps and array element types survive conversion', async (t) => {
  const db = await open(t, 'memory://', { serializers: { [types.jsonb]: (v) => JSON.stringify({ wrapped: v }) } });
  const boxes = [['(1,1),(0,0)', '(3,3),(2,2)'], [null, '(4,4),(0,0)']];
  const { rows } = await db.query(`select $1::text as "\ufeffname", $2::box[] boxes, $3::jsonb[] docs,
      '280000-01-01'::timestamptz distant, '[3:4]={abc,NULL}'::text[] names, array['127.0.0.1'::inet] addresses`,
    ['\ufefftext', boxes, [42, null]], { parsers: { [types.text]: (s) => s.toUpperCase(), 869: (s) => 'ip=' + s } });
  assert.deepEqual(rows, [{
    '\ufeffname': '\ufeffTEXT', boxes, docs: [{ wrapped: 42 }, null], distant: '280000-01-01 00:00:00+00',
    names: ['ABC', null], addresses: ['ip=127.0.0.1'],
  }]);
});

test('COPY accepts reusable chunks and discards a partial request if input fails', async (t) => {
  const db = await open(t);
  await db.exec('create table t (v text)');
  async function* chunks() {
    const chunk = Buffer.from('a\n');
    yield chunk;
    chunk[0] = 98;
    yield chunk;
  }
  function* broken() { yield 'partial\n'; throw new Error('input failed'); }
  await assert.rejects(db.copyFrom('copy t from stdin', broken()), /input failed/);
  assert.equal(await db.copyFrom('copy t from stdin', chunks()), 2);
  assert.deepEqual((await db.query('select v from t order by v')).rows, [{ v: 'a' }, { v: 'b' }]);
});

test('the client processes settings after a parser or notice callback throws', async (t) => {
  const problem = new Error('callback failed');
  const fail = () => { throw problem; };
  const db = await open(t, 'memory://', { onNotice: fail });
  await assert.rejects(db.exec("select 1; set timezone = 'Europe/Berlin'", { parsers: { [types.int4]: fail } }), (e) => e === problem);
  assert.equal(db.parameters.get('TimeZone'), 'Europe/Berlin');
  await assert.rejects(db.exec("do $$ begin raise notice 'hello'; end $$; set timezone = 'UTC'"), (e) => e === problem);
  assert.equal(db.parameters.get('TimeZone'), 'UTC');
  assert.deepEqual((await db.query('select 42 as "__proto__"', [], { array: true })).rows, [[42]]);
  assert.deepEqual((await db.query('select 42 as "__proto__"')).rows, [{ ['__proto__']: 42 }]);
});

test('raw protocol exchanges preserve caller buffers and release cached plans', async (t) => {
  const db = await open(t, 'memory://', { worker: true });
  const sync = Uint8Array.of(83, 0, 0, 0, 4), text = 'select $1::int as n';
  for (let i = 0; i < 5; i++) {
    assert.deepEqual((await db.query(text, [i])).rows, [{ n: i }]);
    assert.deepEqual(await db.protocol(sync), Uint8Array.of(90, 0, 0, 0, 5, 73));
    assert.equal(sync.byteLength, 5);
  }
  assert.equal((await db.query('select count(*) from pg_prepared_statements where statement = $1', [text])).rows[0].count, 0);
});
