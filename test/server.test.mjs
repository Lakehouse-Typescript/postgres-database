import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Server, initdb } from 'postgres-database';

const root = process.getuid?.() === 0, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'server-')), bin = (n) => fileURLToPath(new URL(`../bin/${n}.mjs`, import.meta.url));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (command, ...args) => new Promise((ok) => { execFile(process.execPath, [bin(command), ...args], (e, out, err) => ok({ code: e ? e.code : 0, out, err })); });

/** The smallest client: one query, all rows as arrays of text. */
function query(port, sql, user = 'postgres') {
  return new Promise((ok, no) => {
    const s = net.connect(typeof port === 'number' ? { port, host: 'localhost' } : { path: port }), rows = []; let left = Buffer.alloc(0), asked = false, error = null; s.on('error', no); s.on('close', () => no(new Error('the server closed the connection')));
    s.on('connect', () => { const b = Buffer.from(`\0\0\0\0\0\x03\0\0user\0${user}\0database\0postgres\0\0`, 'latin1'); b.writeInt32BE(b.length); s.write(b); });
    s.on('data', (d) => { left = Buffer.concat([left, d]); while (left.length >= 5 && left.length > left.readInt32BE(1)) { const n = left.readInt32BE(1) + 1, k = String.fromCharCode(left[0]), m = left.subarray(5, n); left = left.subarray(n); if (k === 'E') { error = new Error(/\0M([^\0]*)/.exec(m.toString())[1]); if (!asked) { s.destroy(); no(error); return; } } if (k === 'D') { const row = []; for (let i = 0, at = 2; i < m.readInt16BE(0); i++) { const l = m.readInt32BE(at); at += 4; row.push(l < 0 ? null : m.toString('utf8', at, at + l)); if (l > 0) at += l; } rows.push(row); } if (k === 'Z') { if (asked) { s.end(); if (error) no(error); else ok(rows); return; } asked = true; const q = Buffer.from(`Q\0\0\0\0${sql}\0`); q.writeInt32BE(q.length - 1, 1); s.write(q); } } });
  });
}

test('a server in this process', { skip: root && 'needs a user other than root' }, async () => {
  const dataDir = path.join(tmp, 'a'); for (let round = 0; round < 2; round++) {
    const server = await Server.start({ dataDir, port: 0, settings: { work_mem: '7MB' } }); assert.match(server.url, /^postgresql:\/\/postgres@localhost:\d+\/postgres$/);
    assert.deepEqual(await query(server.port, `show work_mem`), [['7MB']]); if (round === 0) await query(server.port, 'create table t as select generate_series(1, 100) a');
    const many = await Promise.all(Array.from({ length: 8 }, (_, i) => query(server.port, `select count(*) + ${i} from t`))); assert.deepEqual(many.map((r) => Number(r[0][0])), [100, 101, 102, 103, 104, 105, 106, 107]);
    await assert.rejects(query(server.port, 'select 1/0'), /division by zero/); await server.stop(round ? 'immediate' : 'fast');
  }
  const again = await Server.start({ dataDir, port: 0 }); assert.deepEqual(await query(again.port, 'select sum(a) from t'), [['5050']]); await again.stop(); await assert.rejects(Server.start({ dataDir, port: 0, settings: { nonsense: true } }), /could not start/);
});

test('server.url reaches the active Unix socket', { skip: root || process.platform === 'win32' }, async () => {
  const socketDir = path.join(tmp, 'socket here');
  fs.mkdirSync(socketDir);
  const server = await Server.start({ dataDir: path.join(tmp, 'socket-data'), port: 0, host: '', socketDir });
  try {
    const url = new URL(server.url);
    assert.equal(decodeURIComponent(url.hostname), socketDir);
    assert.equal(Number(url.port), server.port);
    const socket = path.join(decodeURIComponent(url.hostname), '.s.PGSQL.' + url.port);
    assert.deepEqual(await query(socket, 'select 42', url.username), [['42']]);
  } finally { await server.stop(); }
});

test('readiness follows the configured data directory', { skip: root, timeout: 60_000 }, async () => {
  const active = path.join(tmp, 'active');
  await initdb({ dataDir: active, username: 'postgres' });
  const server = await Server.start({
    dataDir: path.join(tmp, 'config'), port: 0, settings: { data_directory: active },
  });
  try {
    assert.equal(server.dataDir, active);
    assert.deepEqual(await query(server.port, 'show data_directory'), [[active]]);
  } finally { await server.stop(); }
});

test('the CLI announces a usable ephemeral port on startup and restart', { skip: root, timeout: 90_000 }, async () => {
  const dataDir = path.join(tmp, 'cli');
  for (let i = 0; i < 2; i++) {
    const child = spawn(process.execPath, [bin('postgres-database'), dataDir, '--port=0']);
    const exited = once(child, 'exit');
    let output = '';
    child.stderr.on('data', chunk => { output += chunk; });
    try {
      const address = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('server startup timed out: ' + output)), 40_000);
        child.stdout.on('data', chunk => {
          output += chunk;
          const match = output.match(/connect with: psql "([^"]+)"/);
          if (match) { clearTimeout(timer); resolve(new URL(match[1])); }
        });
        child.once('exit', () => { clearTimeout(timer); reject(new Error(output)); });
      });
      assert.ok(Number(address.port) > 0);
      assert.deepEqual(await query(Number(address.port), 'select 42', address.username), [['42']]);
    } finally {
      if (child.exitCode === null) child.kill('SIGINT');
      await exited;
    }
  }
});

test('a stop while the server recovers', { skip: root && 'needs a user other than root' }, async () => {
  const dir = path.join(tmp, 'k'), port = 40000 + (process.pid % 20000); await initdb({ dataDir: dir, username: 'postgres' });
  const ctl = async (...args) => { const r = await run('pg_ctl', '-D', dir, ...args); assert.equal(r.code, 0, r.out + r.err); }, start = () => ctl('-l', path.join(tmp, 'k.log'), '-o', `-p ${port} -k ""`, '-w', 'start');
  await start(); await query(port, 'create table t (a int)');
  for (let round = 1; round <= 3; round++) {
    await query(port, 'insert into t select generate_series(1, 5000)'); const gone = query(port, 'select pg_sleep(20)').catch(() => 0); let busy = []; while (busy.length === 0) busy = await query(port, `select pid from pg_stat_activity where query = 'select pg_sleep(20)'`);
    await ctl('kill', 'KILL', busy[0][0]); await gone; await new Promise((r) => { setTimeout(r, round * 40); });
    await ctl('-t', '30', '-w', 'stop'); await start(); assert.deepEqual(await query(port, 'select count(*) from t'), [[String(round * 5000)]]);
  }
  await ctl('-w', 'stop');
});

test('changes of a large transaction', { skip: root && 'needs a user other than root' }, async () => {
  const server = await Server.start({ dataDir: path.join(tmp, 'c'), port: 0, settings: { wal_level: 'logical', logical_decoding_work_mem: '64kB' } }), q = (sql) => query(server.port, sql);
  try {
    await q('create table t (a int primary key, b text)'); await q('create publication p for table t'); await q(`select pg_create_logical_replication_slot('s', 'pgoutput')`);
    await q(`begin; insert into t select i, repeat(md5(i::text), 100) from generate_series(1, 3000) i; update t set b = 'new' where a % 3 = 0; delete from t where a % 5 = 0; commit`);
    const kinds = await q(`select chr(get_byte(data, 0)) k, count(*) from pg_logical_slot_get_binary_changes('s', null, null, 'proto_version', '1', 'publication_names', 'p') group by 1 order by 1`);
    assert.deepEqual(kinds, [['B', '1'], ['C', '1'], ['D', '600'], ['I', '3000'], ['R', '1'], ['U', '1000']]);
    assert.ok(Number((await q(`select pg_stat_force_next_flush(); select spill_count from pg_stat_replication_slots`)).at(-1)[0]) > 0);
    // tables that are newer than the slot
    await q('create publication every for all tables'); await q('create table u (a int)'); await q('insert into u values (1)'); await q('create table v (a int)'); await q('insert into v select a from u');
    assert.deepEqual(await q(`select chr(get_byte(data, 0)) from pg_logical_slot_peek_binary_changes('s', null, null, 'proto_version', '1', 'publication_names', 'every')`), ['B', 'R', 'I', 'C', 'B', 'R', 'I', 'C'].map((k) => [k]));
  } finally { await server.stop(); }
});

test('server help and version leave the engine cache untouched', async () => {
  const cache = path.join(tmp, 'info-cache');
  for (const [command, flag, expected] of [
    ['postgres', '--help', /postgres -D/],
    ['postgres', '--version', /^postgres \(PostgreSQL\) 19/],
    ['postgres-database', '--version', /^postgres \(PostgreSQL\) 19/],
  ]) {
    const output = await new Promise((resolve, reject) => {
      execFile(process.execPath, [bin(command), flag], { env: { ...process.env, POSTGRES_CACHE_DIR: cache } },
        (error, stdout) => error ? reject(error) : resolve(stdout));
    });
    assert.match(output, expected);
    assert.equal(fs.existsSync(cache), false);
  }
});

test('the commands', { skip: root && 'needs a user other than root' }, async () => {
  const dir = path.join(tmp, 'b'); await initdb({ dataDir: dir, username: 'ann', walSegmentMb: 4, checksums: false }); const port = 20000 + (process.pid % 20000);
  const start = await run('pg_ctl', '-D', dir, '-l', path.join(tmp, 'log'), '-o', `-p ${port} -k ""`, '-w', 'start'); assert.equal(start.code, 0, start.err); assert.deepEqual(await query(port, 'show data_checksums', 'ann'), [['off']]);
  assert.match((await run('pg_ctl', '-D', dir, 'status')).out, /server is running/); assert.equal((await run('pg_ctl', '-D', dir, '-w', 'stop')).code, 0); assert.equal((await run('pg_ctl', '-D', dir, 'status')).code, 3); assert.match((await run('postgres', '--version')).out, /^postgres \(PostgreSQL\) 19/);
});

test('a second server cannot claim a running server’s data folder', { skip: root && 'needs a user other than root' }, async () => {
  const dataDir = path.join(tmp, 'exclusive');
  const first = await Server.start({ dataDir, port: 0 });
  try {
    const before = fs.statSync(path.join(dataDir, 'postmaster.pid'));
    await assert.rejects(Server.start({ dataDir, port: 0 }), /could not start/);
    assert.equal(fs.statSync(path.join(dataDir, 'postmaster.pid')).ino, before.ino);
    assert.deepEqual(await query(first.port, 'select 42'), [['42']]);
  } finally { await first.stop(); }
});
