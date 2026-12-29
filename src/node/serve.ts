// postgres-database: a server with one command. It makes the data folder when
// there is none and stops with Ctrl+C.
import { initdb, type Program } from './initdb.ts';
import { parseOptions } from './options.ts';
import { postgresMain } from './postgres.ts';
import { freePort } from './address.ts';
import fs from 'node:fs';
import path from 'node:path';

const USAGE = `postgres-database runs a PostgreSQL server.

Usage:
  postgres-database [OPTION]... [FOLDER]

The data folder is ./pgdata unless you name another one. A new one is made when
it is missing or empty.

Options:
  -p, --port=PORT           port to listen on (default: 5432, 0 chooses a free port)
  -h, --host=HOST           addresses to listen on (default: localhost)
  -k, --socket-dir=DIR      also listen on a Unix socket in this folder
  -U, --username=NAME       superuser of a new data folder (default: postgres)
      --password=PASSWORD   password of the superuser of a new data folder;
                            connections then have to log in
  -c, --set NAME=VALUE      server setting, as in postgresql.conf
  -?, --help                show this help
  -V, --version             show the version

Example:
  postgres-database --port=0 ./pgdata

Use initdb, pg_ctl and postgres to manage a cluster in separate steps.
`;
const OPTIONS = { port: { type: 'string', short: 'p' }, host: { type: 'string', short: 'h' }, 'socket-dir': { type: 'string', short: 'k' }, username: { type: 'string', short: 'U' }, password: { type: 'string' }, set: { type: 'string', short: 'c', multiple: true }, help: { type: 'boolean', short: '?' }, version: { type: 'boolean', short: 'V' } } as const;

export async function serveMain(p: Program, argv: string[]): Promise<number> {
  try {
    let parsed;
    try {
      parsed = parseOptions(argv, OPTIONS);
      if (parsed.positionals.length > 1) throw new Error(`too many arguments: "${parsed.positionals[1]}"`);
    } catch (error) {
      process.stderr.write(`postgres-database: error: ${error instanceof Error ? error.message : String(error)}\nTry "postgres-database --help" for more information.\n`);
      return 1;
    }
    const { values: v, positionals } = parsed;
    if (v.help) { process.stdout.write(USAGE); return 0; }
    if (v.version) return postgresMain(p, ['--version']);
    const dir = path.resolve(positionals[0] ?? 'pgdata'), host = v.host ?? 'localhost', user = v.username ?? 'postgres';
    const port = v.port === '0' ? String(await freePort(host)) : v.port ?? '5432';
    if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) {
      process.stdout.write(`making a new database in ${dir}\n`);
      await initdb(p, { dataDir: dir, username: user, password: v.password, ...(v.password !== undefined && { authLocal: 'scram-sha-256', authHost: 'scram-sha-256' }) });
    }
    return await postgresMain(p, ['-D', dir, '-p', port, '-h', host, '-k', v['socket-dir'] ?? '', ...(v.set ?? []).flatMap((s) => ['-c', s])], user);
  } catch (e: any) { process.stderr.write(`postgres-database: error: ${e.message}\n`); if (e.hint) process.stderr.write(`postgres-database: hint: ${e.hint}\n`); return 1; }
}
