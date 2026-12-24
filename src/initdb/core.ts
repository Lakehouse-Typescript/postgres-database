// What initdb puts into a new data folder: the configuration files, the input
// of the bootstrap step and the SQL that finishes the system catalogs. Nothing
// here touches a file, so every place the engine runs in can use it.

export const VERSION = '19.0', MAJOR = '19';

export interface InitOptions {
  /** Name of the database superuser. */
  username: string;
  /** Server encoding by name, such as UTF8. */
  encoding: string;
  /** b is builtin, c is libc, i is ICU. */
  provider: 'b' | 'c' | 'i';
  /** Locale of the provider; null for libc. */
  datlocale: string | null;
  icuRules: string | null;
  collate: string; ctype: string; messages: string; monetary: string; numeric: string; time: string;
  authLocal: string;
  authHost: string;
  password: string | null;
  textSearch: string;
  timezone: string | null;
  checksums: boolean;
  /** Size of a WAL segment in megabytes. */
  segment: number;
  group: boolean;
  dateOrder: 'mdy' | 'dmy' | 'ymd';
  connections: number;
  /** Shared buffers, in blocks of 8 kB. */
  buffers: number;
  sharedMemory: string;
  /** Settings from -c, in order. */
  settings: [name: string, value: string][];
}

/** Folders of a new data folder, besides pg_wal. */
export const FOLDERS = ['global', 'pg_wal/archive_status', 'pg_wal/summaries', 'pg_commit_ts', 'pg_dynshmem', 'pg_notify', 'pg_serial', 'pg_snapshots', 'pg_subtrans', 'pg_twophase', 'pg_multixact', 'pg_multixact/members', 'pg_multixact/offsets', 'base', 'base/1', 'pg_replslot', 'pg_tblspc', 'pg_stat', 'pg_stat_tmp', 'pg_xact', 'pg_logical', 'pg_logical/snapshots', 'pg_logical/mappings'];
/** Files that initdb reads from the share folder. */
export const INPUTS = ['postgres.bki', 'pg_hba.conf.sample', 'pg_ident.conf.sample', 'pg_hosts.conf.sample', 'postgresql.conf.sample', 'snowball_create.sql', 'information_schema.sql', 'sql_features.txt', 'system_constraints.sql', 'system_functions.sql', 'system_views.sql'];
export type Share = (name: string) => string;

const BOOT = ['-F', '-c', 'log_checkpoints=false'];
/** Command line of the bootstrap step, which reads `bootstrapInput`. */
export const bootstrapArgs = (o: InitOptions, more: string[] = []): string[] => ['--boot', ...BOOT, ...more, '-X', String(o.segment * 2 ** 20), ...(o.checksums ? ['-k'] : [])];
/** Command line of the single-user step, which reads `setupScript`. */
export const setupArgs = (more: string[] = []): string[] => ['--single', '-F', '-O', '-j', '-c', 'search_path=pg_catalog', '-c', 'exit_on_error=true', '-c', 'log_checkpoints=false', ...more, 'template1'];

const quote = (s: string): string => s.replace(/['\\]/g, '$&$&');
const lines = (s: string): string[] => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const isSpace = (c: string | undefined): boolean => c === undefined || /[ \t\n\r\f\v]/.test(c);

/** Replace a word in every line that has it; only the first one in a line counts. */
function replaceWord(text: string[], word: string, by: string): string[] {
  return text.map((l) => { const at = l.indexOf(word); if (at < 0 || !isSpace(l[at - 1]) || !isSpace(l[at + word.length])) return l; return l.slice(0, at) + by + l.slice(at + word.length); });
}
const plain = (v: string): boolean => /^([a-zA-Z][a-zA-Z0-9]*|[0-9]+[a-zA-Z]*)$/.test(v);

/** Give a setting its value in postgresql.conf, keeping the comment behind it where it was. */
function setValue(text: string[], name: string, value: string, comment = false): string[] {
  const mark = comment ? '#' : '', shown = plain(value) ? value : `'${quote(value)}'`;
  for (let i = 0; i < text.length; i++) {
    const m = /^[#\s]*/.exec(text[i])![0].length, found = text[i].slice(m, m + name.length);
    if (found.toLowerCase() !== name.toLowerCase() || !/^\s*=/.test(text[i].slice(m + name.length))) continue;
    let line = `${mark}${found} = ${shown}`; const note = text[i].lastIndexOf('#');
    line = note > m ? line.padEnd(Math.max(note, line.length + 1)) + text[i].slice(note) : line + '\n';
    const next = text.slice(); next[i] = line; return next;
  }
  return [...text, `${mark}${name} = ${shown}\n`];
}

const TRUST = `# CAUTION: Configuring the system for local "trust" authentication
# allows any local user to connect as any PostgreSQL user, including
# the database superuser.  If you do not trust all your local users,
# use another authentication method.
`;
const walSize = (o: InitOptions, segments: number): string => { const n = o.segment * segments; return n % 1024 === 0 ? `${n / 1024}GB` : `${n}MB`; };

/** The text files of a new data folder, by name. */
export function configFiles(o: InitOptions, share: Share): Record<string, string> {
  let c = lines(share('postgresql.conf.sample'));
  const set = (name: string, value: string, comment = false) => { c = setValue(c, name, value, comment); };
  set('max_connections', String(o.connections)); set('autovacuum_worker_slots', String(Math.floor(o.connections / 6)));
  set('shared_buffers', o.buffers % 128 === 0 ? `${o.buffers / 128}MB` : `${o.buffers * 8}kB`);
  set('lc_messages', o.messages); set('lc_monetary', o.monetary); set('lc_numeric', o.numeric); set('lc_time', o.time);
  set('datestyle', `iso, ${o.dateOrder}`); set('default_text_search_config', `pg_catalog.${o.textSearch}`);
  if (o.timezone) { set('timezone', o.timezone); set('log_timezone', o.timezone); }
  set('dynamic_shared_memory_type', o.sharedMemory); set('min_wal_size', walSize(o, 5)); set('max_wal_size', walSize(o, 64));
  set('unix_socket_directories', '/tmp', true); set('port', '5432', true); set('bgwriter_flush_after', '512kB', true); set('checkpoint_flush_after', '256kB', true);
  if ((o.authLocal === 'md5' && o.authHost !== 'scram-sha-256') || (o.authHost === 'md5' && o.authLocal !== 'scram-sha-256')) set('password_encryption', 'md5');
  if (o.group) set('log_file_mode', '0640');
  for (const [name, value] of o.settings) set(name, value);
  let h = lines(share('pg_hba.conf.sample'));
  h = replaceWord(h, '@authmethodhost@', o.authHost); h = replaceWord(h, '@authmethodlocal@', o.authLocal); h = replaceWord(h, '@authcomment@', o.authLocal === 'trust' || o.authHost === 'trust' ? TRUST : '');
  return {
    'postgresql.conf': c.join(''), 'postgresql.auto.conf': '# Do not edit this file manually!\n# It will be overwritten by the ALTER SYSTEM command.\n',
    'pg_hba.conf': h.join(''), 'pg_ident.conf': share('pg_ident.conf.sample'), 'pg_hosts.conf': share('pg_hosts.conf.sample'),
  };
}

/** The rows of the system catalogs, for the bootstrap step. */
export function bootstrapInput(o: InitOptions, share: Share): string {
  let b = lines(share('postgres.bki')); if (b[0] !== `# PostgreSQL ${MAJOR}\n`) throw new Error(`input file "postgres.bki" does not belong to PostgreSQL ${VERSION}`);
  const q = (s: string | null): string => (s === null ? '_null_' : `'${quote(s)}'`);
  for (const [word, by] of [['NAMEDATALEN', '64'], ['SIZEOF_POINTER', '8'], ['ALIGNOF_POINTER', 'd'], ['POSTGRES', q(o.username)], ['ENCODING', String(encodingId(o.encoding))], ['LC_COLLATE', q(o.collate)], ['LC_CTYPE', q(o.ctype)], ['DATLOCALE', q(o.datlocale)], ['ICU_RULES', q(o.icuRules)], ['LOCALE_PROVIDER', o.provider]]) b = replaceWord(b, word, by);
  return b.join('');
}

const INFO_VERSION = `${MAJOR.padStart(2, '0')}.${VERSION.split('.')[1].padStart(2, '0')}.0000`;
const RELATIONS = `relkind IN ('r', 'v', 'm', 'S')`;
const initPrivs = (catalog: string, acl: string): string => `INSERT INTO pg_init_privs (objoid, classoid, objsubid, initprivs, privtype) SELECT oid, (SELECT oid FROM pg_class WHERE relname = '${catalog}'), 0, ${acl}, 'i' FROM ${catalog} WHERE ${acl} IS NOT NULL`;
/** The SQL that completes the system catalogs and creates the template0 and postgres databases. `features` is the path of sql_features.txt as the server sees it. */
export function setupScript(o: InitOptions, share: Share, features: string): string {
  const sql = [
    'REVOKE ALL ON pg_authid FROM public',
    ...(o.password === null ? [] : [`ALTER USER "${o.username.replaceAll('"', '""')}" WITH PASSWORD E'${quote(o.password)}'`]),
    share('system_constraints.sql'), share('system_functions.sql'), 'SELECT pg_stop_making_pinned_objects()', share('system_views.sql'),
    `WITH funcdescs AS (SELECT p.oid as p_oid, o.oid as o_oid, oprname FROM pg_proc p JOIN pg_operator o ON oprcode = p.oid) INSERT INTO pg_description SELECT p_oid, 'pg_proc'::regclass, 0, 'implementation of ' || oprname || ' operator' FROM funcdescs WHERE NOT EXISTS (SELECT 1 FROM pg_description WHERE objoid = p_oid AND classoid = 'pg_proc'::regclass) AND NOT EXISTS (SELECT 1 FROM pg_description WHERE objoid = o_oid AND classoid = 'pg_operator'::regclass AND description LIKE 'deprecated%')`,
    `UPDATE pg_collation SET collversion = pg_collation_actual_version(oid) WHERE collname = 'unicode'`, `SELECT pg_import_system_collations('pg_catalog')`,
    share('snowball_create.sql'),
    `UPDATE pg_class SET relacl = (SELECT array_agg(a.acl) FROM (SELECT E'=r/"${quote(o.username)}"' as acl UNION SELECT unnest(pg_catalog.acldefault(CASE WHEN relkind = 'S' THEN 's' ELSE 'r' END::"char",10::oid))) as a) WHERE ${RELATIONS} AND relacl IS NULL`,
    'GRANT USAGE ON SCHEMA pg_catalog, public TO PUBLIC', 'REVOKE ALL ON pg_largeobject FROM PUBLIC',
    `${initPrivs('pg_class', 'relacl')} AND ${RELATIONS}`,
    `INSERT INTO pg_init_privs (objoid, classoid, objsubid, initprivs, privtype) SELECT pg_class.oid, (SELECT oid FROM pg_class WHERE relname = 'pg_class'), pg_attribute.attnum, pg_attribute.attacl, 'i' FROM pg_class JOIN pg_attribute ON (pg_class.oid = pg_attribute.attrelid) WHERE pg_attribute.attacl IS NOT NULL AND pg_class.${RELATIONS}`,
    ...([['pg_proc', 'proacl'], ['pg_type', 'typacl'], ['pg_language', 'lanacl'], ['pg_largeobject_metadata', 'lomacl'], ['pg_namespace', 'nspacl'], ['pg_foreign_data_wrapper', 'fdwacl'], ['pg_foreign_server', 'srvacl']] as const).map(([t, a]) => initPrivs(t, a)),
    share('information_schema.sql'), `UPDATE information_schema.sql_implementation_info SET character_value = '${INFO_VERSION}' WHERE implementation_info_name = 'DBMS VERSION'`,
    `COPY information_schema.sql_features (feature_id, feature_name, sub_feature_id, sub_feature_name, is_supported, comments) FROM E'${quote(features)}'`,
    'CREATE EXTENSION plpgsql', 'ANALYZE', 'VACUUM FREEZE',
    'CREATE DATABASE template0 IS_TEMPLATE = true ALLOW_CONNECTIONS = false OID = 4 STRATEGY = file_copy', `UPDATE pg_database SET datcollversion = NULL WHERE datname = 'template0'`, `UPDATE pg_database SET datcollversion = pg_database_collation_actual_version(oid) WHERE datname = 'template1'`,
    'REVOKE CREATE,TEMPORARY ON DATABASE template1 FROM public', 'REVOKE CREATE,TEMPORARY ON DATABASE template0 FROM public', `COMMENT ON DATABASE template0 IS 'unmodifiable empty database'`, 'VACUUM pg_database',
    'CREATE DATABASE postgres OID = 5 STRATEGY = file_copy', `COMMENT ON DATABASE postgres IS 'default administrative connection database'`,
  ];
  return sql.map((s) => (s.endsWith('\n') ? `${s}\n\n` : `${s};\n\n`)).join('');
}

/** Encodings a server can use, with their numbers. */
const ENCODINGS: Record<string, number> = { SQL_ASCII: 0, EUC_JP: 1, EUC_CN: 2, EUC_KR: 3, EUC_TW: 4, EUC_JIS_2004: 5, UTF8: 6, LATIN1: 8, LATIN2: 9, LATIN3: 10, LATIN4: 11, LATIN5: 12, LATIN6: 13, LATIN7: 14, LATIN8: 15, LATIN9: 16, LATIN10: 17, WIN1256: 18, WIN1258: 19, WIN866: 20, WIN874: 21, KOI8R: 22, WIN1251: 23, WIN1252: 24, ISO_8859_5: 25, ISO_8859_6: 26, ISO_8859_7: 27, ISO_8859_8: 28, WIN1250: 29, WIN1253: 30, WIN1254: 31, WIN1255: 32, WIN1257: 33, KOI8U: 34 };
const ALIASES: Record<string, string> = { unicode: 'UTF8', koi8: 'KOI8R', alt: 'WIN866', win: 'WIN1251', tcvn: 'WIN1258', tcvn5712: 'WIN1258', vscii: 'WIN1258', abc: 'WIN1258', iso88591: 'LATIN1', iso88592: 'LATIN2', iso88593: 'LATIN3', iso88594: 'LATIN4', iso88599: 'LATIN5', iso885910: 'LATIN6', iso885913: 'LATIN7', iso885914: 'LATIN8', iso885915: 'LATIN9', iso885916: 'LATIN10' };
const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The encoding's usual name, or null when a server has none like it. */
export function encodingName(s: string): string | null { const k = squash(s); return Object.keys(ENCODINGS).find((n) => squash(n) === k) ?? ALIASES[k] ?? (/^windows\d+$/.test(k) ? encodingName(k.replace('windows', 'win')) : null); }
export const encodingId = (s: string): number => ENCODINGS[encodingName(s)!];

const LANGUAGES: Record<string, string> = { ar: 'arabic', hy: 'armenian', eu: 'basque', ca: 'catalan', da: 'danish', nl: 'dutch', c: 'english', posix: 'english', en: 'english', et: 'estonian', fi: 'finnish', fr: 'french', de: 'german', el: 'greek', hi: 'hindi', hu: 'hungarian', id: 'indonesian', ga: 'irish', it: 'italian', lt: 'lithuanian', ne: 'nepali', no: 'norwegian', pl: 'polish', pt: 'portuguese', ro: 'romanian', ru: 'russian', sr: 'serbian', es: 'spanish', sv: 'swedish', ta: 'tamil', tr: 'turkish', yi: 'yiddish' };
/** The text search configuration for a locale, or null when none is known. */
export function textSearchFor(ctype: string): string | null { const l = /^[^_.@-]*/.exec(ctype)![0].toLowerCase(); return LANGUAGES[l] ?? (Object.values(LANGUAGES).includes(l) ? l : null); }
/** In which order a locale writes day, month and year. */
export function dateOrder(locale: string): InitOptions['dateOrder'] {
  if (/^(C|POSIX)(\.|$)/i.test(locale)) return 'mdy';
  try { const p = new Intl.DateTimeFormat(locale.replace(/[.@].*$/, '').replace('_', '-'), { year: '2-digit', month: '2-digit', day: '2-digit' }).formatToParts(new Date(2033, 10, 22)).map((x) => x.type).filter((x) => x !== 'literal'); return p[0] === 'year' ? 'ymd' : p[0] === 'day' ? 'dmy' : 'mdy'; } catch { return 'mdy'; }
}
