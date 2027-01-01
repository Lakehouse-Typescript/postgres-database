// pg_ctl: start, stop and look after a server, with the options of the original program.
import { FIRST_PID } from '../runtime/shared.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { parseOptions } from './options.ts';
import { VERSION } from '../initdb/core.ts';
import { initdbMain, type Program } from './initdb.ts';

const OPTIONS = {
  pgdata: { type: 'string', short: 'D' }, silent: { type: 'boolean', short: 's' }, timeout: { type: 'string', short: 't' }, wait: { type: 'boolean', short: 'w' }, 'no-wait': { type: 'boolean', short: 'W' }, version: { type: 'boolean', short: 'V' }, help: { type: 'boolean', short: '?' },
  'core-files': { type: 'boolean', short: 'c' }, log: { type: 'string', short: 'l' }, options: { type: 'string', short: 'o' }, mode: { type: 'string', short: 'm' }, program: { type: 'string', short: 'p' },
} as const;
const USAGE = `pg_ctl is a utility to initialize, start, stop, or control a PostgreSQL server.

Usage:
  pg_ctl init[db]   [-D DATADIR] [-s] [-o OPTIONS]
  pg_ctl start      [-D DATADIR] [-l FILENAME] [-W] [-t SECS] [-s] [-o OPTIONS]
  pg_ctl stop       [-D DATADIR] [-m SHUTDOWN-MODE] [-W] [-t SECS] [-s]
  pg_ctl restart    [-D DATADIR] [-m SHUTDOWN-MODE] [-W] [-t SECS] [-s] [-o OPTIONS]
  pg_ctl reload     [-D DATADIR] [-s]
  pg_ctl status     [-D DATADIR]
  pg_ctl promote    [-D DATADIR] [-W] [-t SECS] [-s]
  pg_ctl logrotate  [-D DATADIR] [-s]
  pg_ctl kill       [-D DATADIR] SIGNALNAME PID

Common options:
  -D, --pgdata=DATADIR   location of the database storage area
  -s, --silent           only print errors, no informational messages
  -t, --timeout=SECS     seconds to wait when using -w option
  -V, --version          output version information, then exit
  -w, --wait             wait until operation completes (default)
  -W, --no-wait          do not wait until operation completes
  -?, --help             Show this help, then exit
If the -D option is omitted, the environment variable PGDATA is used.

Options for start or restart:
  -l, --log=FILENAME     write (or append) server log to FILENAME
  -o, --options=OPTIONS  command line options to pass to postgres
                         (PostgreSQL server executable) or initdb

Options for stop or restart:
  -m, --mode=MODE        MODE can be "smart", "fast", or "immediate"

Shutdown modes are:
  smart       quit after all clients have disconnected
  fast        quit directly, with proper shutdown (default)
  immediate   quit without complete shutdown; will lead to recovery on restart

Allowed signal names for kill:
  ABRT HUP INT KILL QUIT TERM USR1 USR2

Example:
  pg_ctl status -D ./pgdata
`;

/** Leaves the program with this message and exit code. */
class Stop extends Error { code: number; constructor(message: string, code = 1) { super(message); this.code = code; } }
const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === 'EPERM'; } };
/** DBState, which follows the identifier and two versions at the start of pg_control. */
const IN_ARCHIVE_RECOVERY = 5, IN_PRODUCTION = 6;
const state = (dir: string): number => fs.readFileSync(path.join(dir, 'global/pg_control')).readInt32LE(16);
/** Split a string of options the way a shell does. */
export function words(s: string): string[] {
  const out: string[] = []; let word: string | null = null;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === "'") { const e = s.indexOf("'", i + 1), to = e < 0 ? s.length : e; word = (word ?? '') + s.slice(i + 1, to); i = to; } else if (c === '"') { word ??= ''; for (i++; i < s.length && s[i] !== '"'; i++) { if (s[i] === '\\' && /["\\$`]/.test(s[i + 1] ?? '')) i++; word += s[i]; } } else if (c === '\\') word = (word ?? '') + (s[++i] ?? ''); else if (/\s/.test(c)) { if (word !== null) out.push(word); word = null; } else word = (word ?? '') + c; }
  if (word !== null) out.push(word); return out;
}

/** A process of a server is a thread: its server passes the signal on. */
async function killThread(dir: string | undefined, pid: number, name: string): Promise<void> {
  const failed = (why: string) => new Stop(`pg_ctl: could not send signal ${name} (PID: ${pid}): ${why}`);
  if (!dir) throw failed('name the data directory of its server with -D'); const file = path.join(dir, 'kill'); let server = 0;
  try { server = Number(fs.readFileSync(path.join(dir, 'postmaster.pid'), 'utf8').split('\n')[0]); fs.writeFileSync(file, `${pid} ${os.constants.signals[`SIG${name}` as NodeJS.Signals]}`, { mode: 0o600 }); process.kill(server, 'SIGUSR1'); } catch (e: any) { fs.rmSync(file, { force: true }); throw failed(e.message); }
  for (let i = 0; i < 500; i++) { let size; try { size = fs.statSync(file).size; } catch { return; } if (size === 0) { fs.rmSync(file, { force: true }); throw failed('No such process'); } await pause(10); }
  fs.rmSync(file, { force: true }); throw failed('the server does not answer');
}

/** The pg_ctl command. `server` starts a server that outlives this program. */
export async function pgCtlMain(p: Program & { launch: (args: string[], log: number) => ChildProcess }, argv: string[]): Promise<number> {
  const err = (s: string) => { fs.writeSync(2, `${s}\n`); }; let quiet = false; const say = (s: string) => { if (!quiet) fs.writeSync(1, s); };
  try {
    let parsed; try { parsed = parseOptions(argv, OPTIONS); } catch (e: any) { throw new Stop(`pg_ctl: ${e.message}\nTry "pg_ctl --help" for more information.`); }
    const v = parsed.values, [what, ...rest] = parsed.positionals; quiet = v.silent ?? false;
    if (v.help) { fs.writeSync(1, USAGE); return 0; } if (v.version) { fs.writeSync(1, `pg_ctl (PostgreSQL) ${VERSION}\n`); return 0; }
    if (!what) throw new Stop('pg_ctl: no operation specified\nTry "pg_ctl --help" for more information.');
    if (what === 'kill') { const [name, pid] = rest; if (!/^(ABRT|HUP|INT|KILL|QUIT|TERM|USR1|USR2)$/.test(name ?? '')) throw new Stop(`pg_ctl: unrecognized signal name "${name}"`); if (Number(pid) >= FIRST_PID) { await killThread(v.pgdata ?? process.env.PGDATA, Number(pid), name); return 0; } try { process.kill(Number(pid), `SIG${name}` as NodeJS.Signals); } catch (e: any) { throw new Stop(`pg_ctl: could not send signal ${name} (PID: ${pid}): ${e.message}`); } return 0; }
    const dir = v.pgdata ?? process.env.PGDATA; if (!dir) throw new Stop('pg_ctl: no database directory specified and environment variable PGDATA unset\nTry "pg_ctl --help" for more information.');
    if (what === 'init' || what === 'initdb') return await initdbMain(p, [...(quiet ? ['--no-instructions'] : []), '-D', dir, ...words(v.options ?? '')]);
    // new files can be read by the group if the folder can
    let group = false; try { group = (fs.statSync(dir).mode & 0o050) === 0o050; } catch { /* reported later */ } process.umask(group ? 0o027 : 0o077);
    const pidFile = path.join(dir, 'postmaster.pid'), wait = !v['no-wait'], seconds = Number(v.timeout ?? process.env.PGCTLTIMEOUT ?? 60), tries = seconds * 10;
    const mode = v.mode ?? 'fast', sig = ({ smart: 'SIGTERM', s: 'SIGTERM', fast: 'SIGINT', f: 'SIGINT', immediate: 'SIGQUIT', i: 'SIGQUIT' } as Record<string, NodeJS.Signals>)[mode]; if (!sig) throw new Stop(`pg_ctl: unrecognized shutdown mode "${mode}"\nTry "pg_ctl --help" for more information.`);
    const lock = (): string[] | null => { try { return fs.readFileSync(pidFile, 'utf8').split('\n'); } catch (e: any) { if (e.code === 'ENOENT') return null; throw new Stop(`pg_ctl: could not open PID file "${pidFile}": ${e.message}`); } };
    const running = (): number => { const l = lock(); if (!l) return 0; const n = Number(l[0]); if (!Number.isInteger(n) || n === 0) throw new Stop(l[0] === '' ? `pg_ctl: the PID file "${pidFile}" is empty` : `pg_ctl: invalid data in PID file "${pidFile}"`); return n; };
    const checkFolder = (code: number) => { if (!fs.existsSync(dir)) throw new Stop(`pg_ctl: directory "${dir}" does not exist`, code); if (!fs.existsSync(path.join(dir, 'PG_VERSION'))) throw new Stop(`pg_ctl: directory "${dir}" is not a database cluster directory`, code); };
    const need = (verb: string): number => { checkFolder(1); const pid = running(); if (!pid) throw new Stop(`pg_ctl: PID file "${pidFile}" does not exist\nIs server running?`); if (pid < 0) throw new Stop(`pg_ctl: cannot ${verb} server; single-user server is running (PID: ${-pid})`); return pid; };
    const signal = (pid: number, s: NodeJS.Signals, name: string) => { try { process.kill(pid, s); } catch (e: any) { throw new Stop(`pg_ctl: could not send ${name} signal (PID: ${pid}): ${e.message}`); } };
    const gone = async (): Promise<boolean> => { for (let i = 0; i < tries; i++) { const pid = running(); if (pid === 0) return true; if (!alive(pid)) return running() === 0; if (i % 10 === 0) say('.'); await pause(100); } return false; };

    const start = async (options: string[]): Promise<number> => {
      checkFolder(1); if (lock()) err('pg_ctl: another server might be running; trying to start server anyway');
      const from = Math.floor(Date.now() / 1000); let log = 1; if (v.log) try { log = fs.openSync(v.log, 'a', 0o640); } catch (e: any) { throw new Stop(`pg_ctl: could not open log file "${v.log}": ${e.message}`); }
      const child = p.launch([...(v.pgdata ? ['-D', v.pgdata] : []), ...options], log); let ended = false; child.once('exit', () => { ended = true; }); child.once('error', () => { ended = true; }); if (log > 2) fs.closeSync(log);
      if (!wait) { say('server starting\n'); child.unref(); return 0; } say('waiting for server to start...');
      for (let i = 0; i < tries; i++) {
        const l = lock(); if (l && l.length >= 8 && Number(l[2]) >= from - 2 && Number(l[0]) === child.pid && /^(ready|standby)\s*$/.test(l[7])) { say(' done\nserver started\n'); child.unref(); return 0; }
        if (ended) { say(' stopped waiting\n'); throw new Stop(`pg_ctl: could not start server${v.log ? '\nExamine the log output.' : ''}`); } if (i % 10 === 0) say('.'); await pause(100);
      }
      say(' stopped waiting\n'); child.unref(); throw new Stop('pg_ctl: server did not start in time');
    };
    const stop = async (pid: number): Promise<void> => { signal(pid, sig, 'stop'); if (!wait) return; say('waiting for server to shut down...'); if (!(await gone())) { say(' failed\n'); throw new Stop(`pg_ctl: server does not shut down${sig === 'SIGTERM' ? '\nHINT: The "-m fast" option immediately disconnects sessions rather than\nwaiting for session-initiated disconnection.' : ''}`); } say(' done\nserver stopped\n'); };

    switch (what) {
      case 'start': return await start(words(v.options ?? ''));
      case 'stop': { const pid = need('stop'); await stop(pid); if (!wait) say('server shutting down\n'); return 0; }
      case 'restart': {
        checkFolder(1); let options = words(v.options ?? ''); if (v.options === undefined) try { options = words(fs.readFileSync(path.join(dir, 'postmaster.opts'), 'utf8').split('\n')[0]).slice(1); } catch { /* it never ran */ } const at = options.indexOf('-D'); if (at >= 0 && v.pgdata) options.splice(at, 2);
        const pid = running(); if (pid === 0) err(`pg_ctl: PID file "${pidFile}" does not exist\nIs server running?\ntrying to start server anyway`); else if (pid < 0) throw new Stop(`pg_ctl: cannot restart server; single-user server is running (PID: ${-pid})\nPlease terminate the single-user server and try again.`);
        else if (alive(pid)) { signal(pid, sig, 'stop'); say('waiting for server to shut down...'); if (!(await gone())) { say(' failed\n'); throw new Stop('pg_ctl: server does not shut down'); } say(' done\nserver stopped\n'); } else err(`pg_ctl: old server process (PID: ${pid}) seems to be gone\nstarting server anyway`);
        return await start(options);
      }
      case 'reload': signal(need('reload'), 'SIGHUP', 'reload'); say('server signaled\n'); return 0;
      case 'logrotate': { const pid = need('rotate log file for'); fs.writeFileSync(path.join(dir, 'logrotate'), '', { mode: 0o640 }); signal(pid, 'SIGUSR1', 'log rotation'); say('server signaled to rotate log file\n'); return 0; }
      case 'status': {
        checkFolder(4); const pid = running(); if (pid > 0 && alive(pid)) { fs.writeSync(1, `pg_ctl: server is running (PID: ${pid})\n`); try { fs.writeSync(1, `${fs.readFileSync(path.join(dir, 'postmaster.opts'), 'utf8').split('\n')[0]}\n`); } catch { /* it was removed */ } return 0; }
        if (pid < 0 && alive(-pid)) { fs.writeSync(1, `pg_ctl: single-user server is running (PID: ${-pid})\n`); return 0; } fs.writeSync(1, 'pg_ctl: no server running\n'); return 3;
      }
      case 'promote': {
        const pid = need('promote'); if (state(dir) !== IN_ARCHIVE_RECOVERY) throw new Stop('pg_ctl: cannot promote server; server is not in standby mode');
        const mark = path.join(dir, 'promote'); fs.writeFileSync(mark, '', { mode: 0o640 }); try { signal(pid, 'SIGUSR1', 'promote'); } catch (e) { fs.rmSync(mark, { force: true }); throw e; } if (!wait) { say('server promoting\n'); return 0; }
        say('waiting for server to promote...'); for (let i = 0; i < tries && running() === pid && alive(pid); i++) { if (state(dir) === IN_PRODUCTION) { say(' done\nserver promoted\n'); return 0; } if (i % 10 === 0) say('.'); await pause(100); } say(' stopped waiting\n'); throw new Stop('pg_ctl: server did not promote in time');
      }
      default: throw new Stop(`pg_ctl: unrecognized operation mode "${what}"\nTry "pg_ctl --help" for more information.`);
    }
  } catch (e: any) { if (!(e instanceof Stop)) throw e; err(e.message); return e.code; }
}
/** Start a program that goes on after this one has ended. */
/** With this the C library of Linux gives the memory of finished sessions back to the system. */
const ENV = process.platform === 'linux' ? { MALLOC_TRIM_THRESHOLD_: String(2 ** 24), MALLOC_ARENA_MAX: '4', ...process.env } : process.env;
export const launchDetached = (file: string, nodeArgs: string[] = []) => (args: string[], log: number): ChildProcess => spawn(process.execPath, [...nodeArgs, file, ...args], { env: ENV, detached: true, stdio: ['ignore', log === 1 ? 'inherit' : log, log === 1 ? 'inherit' : log], windowsHide: true });
