// initdb: make a new data folder, with the options of the original program.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseOptions } from './options.ts';
import { Worker } from 'node:worker_threads';
import type { OneRun } from './thread.ts';
import { findEngine, workerArgs } from './load.ts';
import { assets, fillFolder } from './embedded.ts';
import type { InitdbOptions } from './types.ts';
import { quoteIdentifier, quoteLiteral } from '../client/client.ts';
import { Characters, LocaleFile } from '../runtime/localefile.ts';
import { systemLocale } from './locales.ts';
import * as icu from '../icu/index.ts';
import { FOLDERS, INPUTS, MAJOR, VERSION, bootstrapArgs, bootstrapInput, configFiles, dateOrder, encodingName, setupArgs, setupScript, textSearchFor, type InitOptions } from '../initdb/core.ts';

/** A problem to report to the user, without a stack. */
class Problem extends Error { hint: string; detail: string; constructor(message: string, hint = '', detail = '') { super(message); this.hint = hint; this.detail = detail; } }
const HELP = `Try "initdb --help" for more information.`;
const LOCAL = ['trust', 'reject', 'scram-sha-256', 'md5', 'password', 'peer'], HOST = ['trust', 'reject', 'scram-sha-256', 'md5', 'password', 'ident', 'cert'];

const OPTIONS = {
  pgdata: { type: 'string', short: 'D' }, encoding: { type: 'string', short: 'E' }, locale: { type: 'string' }, 'lc-collate': { type: 'string' }, 'lc-ctype': { type: 'string' }, 'lc-monetary': { type: 'string' }, 'lc-numeric': { type: 'string' }, 'lc-time': { type: 'string' }, 'lc-messages': { type: 'string' },
  'no-locale': { type: 'boolean' }, 'text-search-config': { type: 'string', short: 'T' }, auth: { type: 'string', short: 'A' }, 'auth-local': { type: 'string' }, 'auth-host': { type: 'string' }, pwprompt: { type: 'boolean', short: 'W' }, pwfile: { type: 'string' }, username: { type: 'string', short: 'U' },
  help: { type: 'boolean', short: '?' }, version: { type: 'boolean', short: 'V' }, debug: { type: 'boolean', short: 'd' }, show: { type: 'boolean', short: 's' }, noclean: { type: 'boolean' }, 'no-clean': { type: 'boolean', short: 'n' }, nosync: { type: 'boolean' }, 'no-sync': { type: 'boolean', short: 'N' }, 'no-instructions': { type: 'boolean' },
  set: { type: 'string', short: 'c', multiple: true }, 'sync-only': { type: 'boolean', short: 'S' }, waldir: { type: 'string', short: 'X' }, 'wal-segsize': { type: 'string' }, 'data-checksums': { type: 'boolean', short: 'k' }, 'no-data-checksums': { type: 'boolean' }, 'allow-group-access': { type: 'boolean', short: 'g' }, 'discard-caches': { type: 'boolean' },
  'locale-provider': { type: 'string' }, 'builtin-locale': { type: 'string' }, 'icu-locale': { type: 'string' }, 'icu-rules': { type: 'string' }, 'sync-method': { type: 'string' }, 'no-sync-data-files': { type: 'boolean' }, 'share': { type: 'string', short: 'L' },
} as const satisfies Record<string, import('./options.ts').Option>;

export interface Program {
  /** File that threads of the engine run; the engine is next to it. */
  worker: string;
  /** Path of the postgres program; share is found next to its folder. */
  program: string;
}

const shareOf = (p: Program): string => { const near = path.resolve(path.dirname(p.program), '../share'); return fs.existsSync(path.join(near, 'postgresql')) ? path.join(near, 'postgresql') : near; };
/** Run the program once in a thread of its own; resolves with its exit code. */
export function runThread(p: Program, run: Omit<OneRun, 'program'>): Promise<number> {
  return new Promise((ok, no) => { const w = new Worker(p.worker, { execArgv: workerArgs(), workerData: { engine: findEngine(path.dirname(p.worker)), once: { program: p.program, ...run } satisfies OneRun }, resourceLimits: { stackSizeMb: 64, maxOldGenerationSizeMb: 8192 } }); w.once('error', no); w.once('exit', ok); });
}

function syncTree(dir: string): void {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const at = path.join(dir, e.name); if (e.isDirectory() || (e.isSymbolicLink() && fs.statSync(at).isDirectory())) syncTree(at); else if (e.isFile()) syncOne(at); }
  syncOne(dir);
}
function syncOne(at: string): void { let fd = -1; try { fd = fs.openSync(at, 'r'); fs.fsyncSync(fd); } catch (e: any) { if (!['EACCES', 'EPERM', 'EISDIR', 'EINVAL', 'EBADF'].includes(e.code)) throw e; } finally { if (fd >= 0) fs.closeSync(fd); } }

function useFolder(dir: string, mode: number, say: (s: string) => void, hint: string): 'made' | 'found' {
  let list: string[] | null = null; try { list = fs.readdirSync(dir); } catch (e: any) { if (e.code !== 'ENOENT') throw new Problem(`could not access directory "${dir}": ${e.message}`); }
  if (list === null) { say(`creating directory ${dir}`); fs.mkdirSync(dir, { recursive: true, mode }); fs.chmodSync(dir, mode); return 'made'; }
  if (list.length === 0) { say(`fixing permissions on existing directory ${dir}`); fs.chmodSync(dir, mode); return 'found'; }
  throw new Problem(`directory "${dir}" exists but is not empty`, list.every((n) => n.startsWith('.') || n === 'lost+found') ? 'Using a mount point directly as the data directory is not recommended.\nCreate a subdirectory under the mount point.' : hint);
}

function checkLocale(name: string): string {
  if (/^(C|POSIX)$/.test(name)) return name; if (/^C\.UTF-?8$/i.test(name)) return 'C.UTF-8'; const own = systemLocale(name);
  const m = /^([a-z]{2,3}(_[A-Z]{2})?)\.(UTF-?8)(@\w+)?$/i.exec(name); let ok = typeof own === 'function'; if (!ok && m) try { ok = own === 'bytes' || Intl.Collator.supportedLocalesOf([m[1].replace('_', '-')]).length > 0; } catch { /* no such language */ }
  if (!ok) throw new Problem(`invalid locale name "${name}"`, 'If the locale name is specific to ICU, use --icu-locale.'); return name;
}
/** Encodings by the names the C library has for them, where those are not alike. */
const CODESETS: Record<string, string> = { 'ANSI_X3.4-1968': 'SQL_ASCII', 'UTF-8': 'UTF8', 'ISO-8859-1': 'LATIN1', 'ISO-8859-2': 'LATIN2', 'ISO-8859-3': 'LATIN3', 'ISO-8859-4': 'LATIN4', 'ISO-8859-9': 'LATIN5', 'ISO-8859-10': 'LATIN6', 'ISO-8859-13': 'LATIN7', 'ISO-8859-14': 'LATIN8', 'ISO-8859-15': 'LATIN9', 'ISO-8859-16': 'LATIN10', 'ISO-8859-5': 'ISO_8859_5', 'ISO-8859-6': 'ISO_8859_6', 'ISO-8859-7': 'ISO_8859_7', 'ISO-8859-8': 'ISO_8859_8', 'KOI8-R': 'KOI8R', 'KOI8-U': 'KOI8U', GB2312: 'EUC_CN' };
/** The encoding of a locale, or null when any will do. */
function encodingOf(locale: string): string | null {
  if (/^(C|POSIX)$/.test(locale)) return null; const own = systemLocale(locale), b = typeof own === 'function' ? own(0) : null; if (b === null) return 'UTF8';
  const c = new Characters(new LocaleFile(b)).codeset, e = CODESETS[c] ?? encodingName(c.replace(/^CP(\d+)$/, 'WIN$1').replace(/-/g, '_')); if (!e) throw new Problem(`could not find suitable encoding for locale "${locale}"`, 'Rerun initdb with the -E option.'); return e;
}
/** The language tag for a locale name of ICU, when it knows the language. Other mistakes show when the database opens the collation. */
function languageTag(name: string, share: string): string {
  icu.load(fs.readFileSync(path.join(share, 'icu.bin'))); const latin1 = Buffer.from(name).toString('latin1'), attempt = <T>(f: () => T, what: string): T => { try { return f(); } catch (e) { if (e instanceof icu.IcuError) throw new Problem(`${what}: ${e.name}`); throw e; } };
  const tag = attempt(() => icu.toLanguageTag(latin1, true), `could not convert locale name "${name}" to language tag`), language = attempt(() => icu.getLanguage(tag), `could not get language from locale "${tag}"`);
  if (!['', 'root', 'und'].includes(language) && !icu.available().some((l) => icu.getLanguage(l) === language)) throw new Problem(`locale "${tag}" has unknown language "${language}"`); return tag;
}
/** Encodings without a converter in ICU. */
const NOT_IN_ICU = ['SQL_ASCII', 'EUC_JIS_2004', 'LATIN10', 'WIN874'];
const AGAIN = 'Rerun initdb and either do not specify an encoding explicitly, or choose a matching combination.';
const localTimezone = (share: string): string | null => { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; return z && fs.existsSync(path.join(share, 'timezone', ...z.split('/'))) ? (z === 'UTC' ? 'Etc/UTC' : z) : null; };

/** Fill in what was left open and check the rest. */
function complete(o: InitdbOptions, share: string): InitOptions {
  const provider = o.localeProvider ?? (o.locale || o.collate || o.ctype ? 'libc' : 'builtin'), base = o.locale ?? (provider === 'libc' ? 'C.UTF-8' : 'C');
  const pick = (v: string | undefined) => checkLocale(v ?? base), ctype = pick(o.ctype), collate = pick(o.collate);
  let datlocale: string | null = null;
  if (provider !== 'libc') {
    datlocale = o.datLocale ?? o.locale ?? (provider === 'builtin' ? 'C.UTF-8' : null); if (!datlocale) throw new Problem(`locale must be specified if provider is ${provider}`);
    if (provider === 'builtin') { if (/^C\.UTF-?8$/.test(datlocale)) datlocale = 'C.UTF-8'; else if (datlocale !== 'C' && datlocale !== 'PG_UNICODE_FAST') throw new Problem(`invalid locale name "${datlocale}" for builtin provider`); }
    else datlocale = languageTag(datlocale, share);
  }
  let encoding: string | null; if (o.encoding) { encoding = encodingName(o.encoding); if (!encoding) throw new Problem(`"${o.encoding}" is not a valid server encoding name`); } else encoding = provider === 'builtin' && datlocale !== 'C' ? 'UTF8' : encodingOf(ctype) ?? (provider === 'icu' ? 'UTF8' : 'SQL_ASCII');
  for (const l of [ctype, collate]) { const e = encodingOf(l); if (e !== null && e !== encoding && encoding !== 'SQL_ASCII') throw new Problem('encoding mismatch', AGAIN, `The encoding you selected (${encoding}) and the encoding that the selected locale uses (${e}) do not match. This would lead to misbehavior in various character string processing functions.`); }
  if (provider === 'icu' && NOT_IN_ICU.includes(encoding)) throw new Problem('encoding mismatch', AGAIN, `The encoding you selected (${encoding}) is not supported with the ICU provider.`);
  if (provider === 'builtin' && datlocale !== 'C' && encoding !== 'UTF8') throw new Problem(`${provider} provider locale "${datlocale}" requires encoding "UTF-8"`);
  const username = o.username ?? os.userInfo().username; if (username.startsWith('pg_')) throw new Problem(`superuser name "${username}" is disallowed; role names cannot begin with "pg_"`);
  const authLocal = o.authLocal ?? 'trust', authHost = o.authHost ?? 'trust';
  if (!LOCAL.includes(authLocal)) throw new Problem(`invalid authentication method "${authLocal}" for "local" connections`); if (!HOST.includes(authHost)) throw new Problem(`invalid authentication method "${authHost}" for "host" connections`);
  const secret = ['md5', 'password', 'scram-sha-256']; if (secret.includes(authLocal) && secret.includes(authHost) && o.password === undefined) throw new Problem('must specify a password for the superuser to enable password authentication');
  const segment = o.walSegmentMb ?? 16; if (!(segment >= 1 && segment <= 1024 && Number.isInteger(Math.log2(segment)))) throw new Problem('argument of --wal-segsize must be a power of two between 1 and 1024');
  const time = pick(o.time);
  return {
    username, encoding, provider: provider === 'builtin' ? 'b' : provider === 'icu' ? 'i' : 'c', datlocale, icuRules: o.icuRules ?? null, collate, ctype, messages: pick(o.messages), monetary: pick(o.monetary), numeric: pick(o.numeric), time,
    authLocal, authHost, password: o.password ?? null, textSearch: o.textSearchConfig ?? textSearchFor(ctype) ?? 'simple', timezone: o.timezone ?? localTimezone(share), checksums: o.checksums ?? true, segment, group: o.groupAccess ?? false,
    dateOrder: dateOrder(time), connections: 100, buffers: 16384, sharedMemory: 'posix', settings: Array.isArray(o.settings) ? o.settings : Object.entries(o.settings ?? {}),
  };
}

/** Whether the ready-made data folder has these catalogs. The rest is in the configuration files. */
const isUsual = (o: InitOptions): boolean => o.encoding === 'UTF8' && o.provider === 'b' && o.datlocale === 'C.UTF-8' && o.collate === 'C' && o.ctype === 'C' && o.icuRules === null && o.checksums;

/** Make a new data folder. `chosen` is told what was picked before the work starts. */
export async function initdb(p: Program, o: InitdbOptions, chosen?: (o: InitOptions) => void): Promise<InitOptions> {
  const share = o.share ?? shareOf(p), read = (n: string) => fs.readFileSync(path.join(share, n), 'utf8'), full = complete(o, share), dir = path.resolve(o.dataDir), say = o.onProgress ?? (() => {});
  for (const n of INPUTS) if (!fs.existsSync(path.join(share, n))) throw new Problem(`file "${path.join(share, n)}" does not exist`, 'This might mean you have a corrupted installation or identified the wrong directory with the invocation option -L.');
  chosen?.(full);
  const folder = full.group ? 0o750 : 0o700, file = full.group ? 0o640 : 0o600, before = process.umask(full.group ? 0o027 : 0o077); const made: [string, 'made' | 'found'][] = [];
  const put = (n: string, text: string) => { fs.writeFileSync(path.join(dir, n), text, { mode: file }); };
  try {
    made.push([dir, useFolder(dir, folder, say, `If you want to create a new database system, either remove or empty the directory "${dir}" or run initdb with an argument other than "${dir}".`)]);
    if (o.walDir) { if (!path.isAbsolute(o.walDir)) throw new Problem('WAL directory location must be an absolute path'); made.push([o.walDir, useFolder(o.walDir, folder, say, `If you want to store the WAL there, either remove or empty the directory "${o.walDir}".`)]); fs.symlinkSync(o.walDir, path.join(dir, 'pg_wal')); } else fs.mkdirSync(path.join(dir, 'pg_wal'), { mode: folder });
    const dist = path.dirname(p.worker), env = Object.entries({ ...process.env, PGDATA: dir }).filter((e) => e[1] !== undefined && e[0] !== 'PGCLIENTENCODING') as [string, string][];
    const step = async (name: string, args: string[], input: string) => { say(name); const code = await runThread(p, { args, env, input, quiet: true }); if (code !== 0) throw new Problem(`${name} failed with exit code ${code}`); };
    if (isUsual(full) && !o.serverArgs?.length && !o.debug && !o.share && fs.existsSync(path.join(dist, 'template.bin'))) {
      say('copying the ready-made system catalogs'); await fillFolder(assets(dist), dir, undefined, { segmentMb: full.segment, replace: configFiles(full, read), fileMode: file, dirMode: folder });
      const own = [full.username === 'postgres' ? '' : `UPDATE pg_authid SET rolname = ${quoteLiteral(full.username)} WHERE oid = 10;\n`, full.password === null ? '' : `ALTER ROLE ${quoteIdentifier(full.username)} PASSWORD ${quoteLiteral(full.password)};\n`].join(''); if (own) await step('naming the superuser', ['--single', '-F', '-c', 'exit_on_error=true', '-c', 'log_checkpoints=false', 'template1'], own);
      if (o.sync ?? true) { say('syncing data to disk'); syncTree(dir); } return full;
    }
    say('creating subdirectories'); for (const f of FOLDERS) fs.mkdirSync(path.join(dir, f), { mode: folder }); put('PG_VERSION', `${MAJOR}\n`);
    say('creating configuration files'); for (const [n, text] of Object.entries(configFiles(full, read))) put(n, text);
    const more = [...(o.serverArgs ?? [])];
    await step('running bootstrap script', bootstrapArgs(full, [...more, ...(o.debug ? ['-d', '5'] : [])]), bootstrapInput(full, read)); put('base/1/PG_VERSION', `${MAJOR}\n`);
    await step('performing post-bootstrap initialization', setupArgs(more), setupScript(full, read, path.join(share, 'sql_features.txt')));
    if (o.sync ?? true) { say('syncing data to disk'); syncTree(dir); }
    return full;
  } catch (e) {
    if (!o.keep) for (const [d, how] of made.reverse()) { if (how === 'made') fs.rmSync(d, { recursive: true, force: true }); else for (const n of fs.readdirSync(d)) fs.rmSync(path.join(d, n), { recursive: true, force: true }); }
    throw e;
  } finally { process.umask(before); }
}

const USAGE = `initdb initializes a PostgreSQL database cluster.

Usage:
  initdb [OPTION]... [DATADIR]

Options:
  -A, --auth=METHOD         default authentication method for local connections
      --auth-host=METHOD    default authentication method for local TCP/IP connections
      --auth-local=METHOD   default authentication method for local-socket connections
 [-D, --pgdata=]DATADIR     location for this database cluster
  -E, --encoding=ENCODING   set default encoding for new databases
  -g, --allow-group-access  allow group read/execute on data directory
      --icu-locale=LOCALE   set ICU locale ID for new databases
      --icu-rules=RULES     set additional ICU collation rules for new databases
  -k, --data-checksums      use data page checksums
      --locale=LOCALE       set default locale for new databases
      --lc-collate=, --lc-ctype=, --lc-messages=LOCALE
      --lc-monetary=, --lc-numeric=, --lc-time=LOCALE
                            set default locale in the respective category for
                            new databases
      --no-locale           equivalent to --locale=C
      --builtin-locale=LOCALE
                            set builtin locale name for new databases
      --locale-provider={builtin|libc|icu}
                            set default locale provider for new databases
                            (default is builtin with C.UTF-8)
      --no-data-checksums   do not use data page checksums
      --pwfile=FILE         read password for the new superuser from file
  -T, --text-search-config=CFG
                            default text search configuration
  -U, --username=NAME       database superuser name
  -W, --pwprompt            prompt for a password for the new superuser
  -X, --waldir=WALDIR       location for the write-ahead log directory
      --wal-segsize=SIZE    size of WAL segments, in megabytes

Less commonly used options:
  -c, --set NAME=VALUE      override default setting for server parameter
  -d, --debug               generate lots of debugging output
      --discard-caches      set debug_discard_caches=1
  -L DIRECTORY              where to find the input files
  -n, --no-clean            do not clean up after errors
  -N, --no-sync             do not wait for changes to be written safely to disk
      --no-instructions     do not print instructions for next steps
  -S, --sync-only           only sync database files to disk, then exit

Other options:
  -V, --version             output version information, then exit
  -?, --help                Show this help, then exit

The data directory defaults to the value of PGDATA.

Example:
  initdb -D ./pgdata -U postgres
`;

/** Ask for a password without showing it. */
function askPassword(prompt: string): string {
  const fd = fs.openSync('/dev/tty', 'r+'), b = Buffer.alloc(1); let s = Buffer.alloc(0); const raw = process.stdin.isTTY; if (raw) process.stdin.setRawMode(true);
  try { fs.writeSync(fd, prompt); while (fs.readSync(fd, b) === 1) { if (b[0] === 13 || b[0] === 10) break; if (b[0] === 3) process.exit(130); if (b[0] === 127 || b[0] === 8) s = s.subarray(0, -1); else s = Buffer.concat([s, b]); } fs.writeSync(fd, '\n'); return s.toString('utf8'); } finally { if (raw) process.stdin.setRawMode(false); fs.closeSync(fd); }
}

/** What the new data folder will be like, in the words of the original program. */
function describe(o: InitOptions, asked?: string): string {
  const all = [o.collate, o.ctype, o.messages, o.monetary, o.numeric, o.time], one = o.provider === 'c' && new Set(all).size === 1, [collate, ctype, messages, monetary, numeric, time] = all;
  return [
    ...(o.provider === 'i' ? [`Using language tag "${o.datlocale}" for ICU locale "${asked}".`] : []),
    ...(one ? [`The database cluster will be initialized with locale "${ctype}".`] : ['The database cluster will be initialized with this locale configuration:', `  locale provider:   ${{ b: 'builtin', c: 'libc', i: 'icu' }[o.provider]}`, ...(o.datlocale === null ? [] : [`  default collation: ${o.datlocale}`]),
      `  LC_COLLATE:  ${collate}`, `  LC_CTYPE:    ${ctype}`, `  LC_MESSAGES: ${messages}`, `  LC_MONETARY: ${monetary}`, `  LC_NUMERIC:  ${numeric}`, `  LC_TIME:     ${time}`]),
    `The default database encoding will be set to "${o.encoding}".`, `The default text search configuration will be set to "${o.textSearch}".`, '', `Data page checksums are ${o.checksums ? 'enabled' : 'disabled'}.`, '', '',
  ].join('\n');
}

/** The initdb command. */
export async function initdbMain(p: Program, argv: string[]): Promise<number> {
  const out = (s: string) => { fs.writeSync(1, s); }, err = (s: string) => { fs.writeSync(2, s); };
  try {
    let parsed; try { parsed = parseOptions(argv, OPTIONS); } catch (e: any) { throw new Problem(e.message, HELP); }
    const v = parsed.values, rest = [...parsed.positionals];
    if (v.help) { out(USAGE); return 0; } if (v.version) { out(`initdb (PostgreSQL) ${VERSION}\n`); return 0; }
    const dir = v.pgdata ?? rest.shift() ?? process.env.PGDATA; if (rest.length) throw new Problem(`too many command-line arguments (first is "${rest[0]}")`, HELP);
    if (!dir) throw new Problem('no data directory specified', 'You must identify the directory where the data for this database system will reside.  Do this with either the invocation option -D or the environment variable PGDATA.');
    if (v['sync-only']) { if (!fs.existsSync(dir)) throw new Problem(`could not access directory "${dir}"`); out('syncing data to disk ... '); syncTree(dir); out('ok\n'); return 0; }
    const provider = v['locale-provider']; if (provider && !['builtin', 'libc', 'icu'].includes(provider)) throw new Problem(`unrecognized locale provider: ${provider}`);
    if (provider === 'builtin' && !v['builtin-locale'] && !v.locale && !v['no-locale']) throw new Problem('locale must be specified if provider is builtin');
    if (v['builtin-locale'] && provider && provider !== 'builtin') throw new Problem('--builtin-locale cannot be specified unless locale provider "builtin" is chosen');
    for (const o of ['icu-locale', 'icu-rules'] as const) if (v[o] && provider !== 'icu') throw new Problem(`--${o} cannot be specified unless locale provider "icu" is chosen`);
    if (v.pwprompt && v.pwfile) throw new Problem('password prompt and password file cannot be specified together');
    let password: string | undefined;
    if (v.pwprompt) { password = askPassword('Enter new superuser password: '); if (askPassword('Enter it again: ') !== password) throw new Problem("Passwords didn't match."); } else if (v.pwfile) { password = fs.readFileSync(v.pwfile, 'utf8').split(/\r?\n/)[0]; if (!password) throw new Problem(`password file "${v.pwfile}" is empty`); }
    const settings = (v.set ?? []).map((s): [string, string] => { const at = s.indexOf('='); if (at < 0) throw new Problem(`-c ${s} requires a value`, HELP); return [s.slice(0, at), s.slice(at + 1)]; });
    let local = v.auth, over = v.auth; if (local === 'ident') local = 'peer'; if (over === 'peer') over = 'ident'; local = v['auth-local'] ?? local; over = v['auth-host'] ?? over;
    out(`The files belonging to this database system will be owned by user "${os.userInfo().username}".\nThis user must also own the server process.\n\n`);
    // a C library locale that is not named is that of the environment
    const env = process.env, usual = (category: string): string | undefined => (provider === 'libc' && !v.locale && !v['no-locale'] ? env.LC_ALL || env[category] || env.LANG || 'C' : undefined);
    let open = false; const done = () => { if (open) out('ok\n'); open = false; };
    const o = await initdb(p, {
      dataDir: dir, username: v.username, password, encoding: v.encoding, localeProvider: (provider ?? (v['builtin-locale'] ? 'builtin' : undefined)) as InitdbOptions['localeProvider'], datLocale: v['builtin-locale'] ?? v['icu-locale'], icuRules: v['icu-rules'], locale: v['no-locale'] ? 'C' : v.locale,
      collate: v['lc-collate'] ?? usual('LC_COLLATE'), ctype: v['lc-ctype'] ?? usual('LC_CTYPE'), messages: v['lc-messages'] ?? usual('LC_MESSAGES'), monetary: v['lc-monetary'] ?? usual('LC_MONETARY'), numeric: v['lc-numeric'] ?? usual('LC_NUMERIC'), time: v['lc-time'] ?? usual('LC_TIME'), authLocal: local, authHost: over, textSearchConfig: v['text-search-config'], checksums: !v['no-data-checksums'], walSegmentMb: v['wal-segsize'] === undefined ? undefined : Number(v['wal-segsize']),
      walDir: v.waldir, groupAccess: v['allow-group-access'], settings, sync: !(v['no-sync'] || v.nosync), keep: v['no-clean'] || v.noclean, serverArgs: v['discard-caches'] ? ['-c', 'debug_discard_caches=1'] : [], debug: v.debug, share: v.share, onProgress: (s) => { done(); out(`${s} ... `); open = true; },
    }, (o) => out(describe(o, v['icu-locale'] ?? v.locale))).finally(() => { if (open) out(''); });
    done();
    if (v['no-sync'] || v.nosync) out('\nSync to disk skipped.\nThe data directory might become corrupt if the operating system crashes.\n');
    if (!local || !over) err('\ninitdb: warning: enabling "trust" authentication for local connections\ninitdb: hint: You can change this by editing pg_hba.conf or using the option -A, or --auth-local and --auth-host, the next time you run initdb.\n');
    if (!v['no-instructions']) out(`\nSuccess. You can now start the database server using:\n\n    ${path.join(path.dirname(p.program), 'pg_ctl')} -D ${dir} -l logfile start\n\n`);
    return 0;
  } catch (e: any) { err(`initdb: error: ${e instanceof Problem ? e.message : e.stack ?? e}\n`); if (e.detail) err(`initdb: detail: ${e.detail}\n`); if (e.hint) err(`initdb: hint: ${e.hint}\n`); return 1; }
}
