// The commands of the package: postgres-database, postgres, initdb and pg_ctl.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initdbMain, type Program } from './initdb.ts';
import { launchDetached, pgCtlMain } from './pg_ctl.ts';
import { postgresMain } from './postgres.ts';
import { serveMain } from './serve.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Run a command; `bin` is the file it was started with. */
export async function run(command: string, bin: string, argv: string[]): Promise<void> {
  const program = process.env.PGPROGRAM ?? path.resolve(here, '../bin/postgres'), p: Program = { worker: path.join(here, 'thread.mjs'), program };
  process.exitCode = command === 'serve' ? await serveMain(p, argv) : command === 'postgres' ? await postgresMain(p, argv) : command === 'initdb' ? await initdbMain(p, argv) : await pgCtlMain({ ...p, launch: launchDetached(path.join(path.dirname(bin), 'postgres.mjs')) }, argv);
}
