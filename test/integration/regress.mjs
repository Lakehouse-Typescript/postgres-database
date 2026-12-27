// Run PostgreSQL's own schedule against a fresh test build over a private socket.
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Server } from '../../dist/index.mjs';

const run = promisify(execFile);
if (!process.env.PG_SRC || !process.env.PG_BIN) throw new Error('Set PG_SRC and PG_BIN to the PostgreSQL 19 source and binary directories');
const suite = resolve(process.env.PG_SRC, 'src/test/regress');
const bin = resolve(process.env.PG_BIN);
const { stdout } = await run(join(bin, 'psql'), ['--version']);
if (!/PostgreSQL\) 19\./.test(stdout)) throw new Error(`Expected PostgreSQL 19, found ${stdout}`);
const dir = await mkdtemp(join(tmpdir(), 'pg-regress-'));
const dataDir = join(dir, 'data');
const tests = process.argv.slice(2);
console.log(`PostgreSQL regression output in ${dir}`);
let server;
try {
  server = await Server.start({
    dataDir, host: '', socketDir: dir, log: join(dir, 'server.log'),
    settings: { max_prepared_transactions: 2 },
  });
  const child = run(join(suite, 'pg_regress'), [
    `--bindir=${bin}`, `--inputdir=${suite}`, `--outputdir=${dir}`, `--dlpath=${dir}/lib`,
    `--host=${dir}`, `--port=${server.port}`, '--user=postgres', '--max-connections=6',
    ...(tests.length ? ['test_setup', ...tests] : [`--schedule=${suite}/parallel_schedule`]),
  ], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  child.child.stdout.pipe(process.stdout);
  child.child.stderr.pipe(process.stderr);
  await child;
} finally {
  await server?.stop();
  await rm(dataDir, { recursive: true, force: true });
}
