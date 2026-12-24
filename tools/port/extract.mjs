// Runs extract.cpp over every C file of the server, several at a time.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync, spawn } from 'node:child_process';
import { MODULES } from './contrib.mjs';

const [src, tool, out, filter] = process.argv.slice(2).map((p, i) => (i < 3 ? path.resolve(p) : p));
const skip = [/\/backend\/jit\//, /\/backend\/port\//, /be-secure-gssapi/, /be-gssapi/, /\.funcs\.c$/, /\.switch\.c$/, /\.inc\.c$/, /_data\.c$/,
  /pgstat_wait_event\.c$/, /wait_event_funcs_data/, /ppport/, /\/lmgr\/generate/, /zic\.c$/, /win32/, /tas\//, /like_match\.c$/, /levenshtein\.c$/, /s_lock\.c$/, /instr_time\.c$/, /(regc_\w+|rege_dfa)\.c$/];
const common = 'archive base64 binaryheap blkreftable checksum_helper compression config_info controldata_utils d2s encnames f2s file_perm file_utils hashfn instr_time ip jsonapi keywords kwlookup md5_common parse_manifest percentrepl pg_get_line pg_lzcompress pg_prng pgfnames psprintf relpath rmtree saslprep scram-common string stringinfo unicode_case unicode_category unicode_norm username wait_error wchar cryptohash hmac md5 sha1 sha2'.split(' ');
const port = 'pg_getopt_ctx chklocale bsearch_arg inet_net_ntop path pg_bitutils pg_crc32c_sb8 pgcheckdir pgmkdirp pgstrcasecmp quotes tar pg_localeconv_r pgstrsignal'.split(' ');
const client = 'fe-auth fe-auth-oauth fe-auth-scram fe-cancel fe-connect fe-exec fe-lobj fe-misc fe-protocol3 fe-secure fe-secure-common fe-secure-openssl fe-trace libpq-events pqexpbuffer'.split(' ');
export function files() {
  const list = execSync(`cd ${src} && find src/backend src/pl/plpgsql/src -name '*.c'`).toString().trim().split('\n').filter((f) => !skip.some((r) => r.test('/' + f)));
  list.push(...common.map((f) => `src/common/${f}.c`), ...port.map((f) => `src/port/${f}.c`), 'src/timezone/localtime.c', 'src/timezone/pgtz.c', 'src/timezone/strftime.c', 'src/test/regress/regress.c', ...MODULES.flatMap((m) => m.files).map((f) => `src/test/contrib/${f}.c`));
  list.push(...client.map((f) => `src/interfaces/libpq/${f}.c`));
  return list.sort();
}
const todo = files().filter((f) => !filter || f.includes(filter));
fs.mkdirSync(out, { recursive: true });
let bad = 0, running = 0, i = 0;
await new Promise((done) => {
  const next = () => {
    if (i >= todo.length && running === 0) return done();
    while (running < os.cpus().length && i < todo.length) {
      const f = todo[i++]; running++;
      const dir = path.dirname(f), extra = [];
      if (f.includes('/snowball/')) extra.push(`-I${src}/src/include/snowball`, `-I${src}/src/include/snowball/libstemmer`);
      if (f.includes('src/interfaces/')) extra.push('-DFRONTEND', '-D_REENTRANT', '-DUSE_PRIVATE_ENCODING_FUNCS', '-Dlo_read=pq_lo_read', '-Dlo_write=pq_lo_write', `-I${src}/src/port`);
      if (f.includes('libpqwalreceiver')) extra.push('-UBUILDING_DLL', `-I${src}/src/interfaces/libpq`);
      if (f.includes('src/port/')) extra.push(`-I${src}/src/port`);
      if (f.includes('src/common') ) extra.push(`-I${src}/src/common`, '-DVAL_CC=""', '-DVAL_CPPFLAGS=""', '-DVAL_CFLAGS=""', '-DVAL_CFLAGS_SL=""', '-DVAL_LDFLAGS=""', '-DVAL_LDFLAGS_EX=""', '-DVAL_LDFLAGS_SL=""', '-DVAL_LIBS=""');
      const dst = path.join(out, f.replaceAll('/', '+') + '.json');
      const p = spawn(tool, [dst, path.join(src, f), `-I${src}/${dir}`, `-I${src}/src/include`, `-I${src}/src/backend`, '-D_GNU_SOURCE', '-DEXEC_BACKEND', '-DBUILDING_DLL', '-resource-dir=/usr/lib/llvm-18/lib/clang/18', '-w', '-ferror-limit=5', '-fno-blocks', ...extra]);
      let err = ''; p.stderr.on('data', (d) => (err += d)); p.stdout.on('data', (d) => (err += d));
      p.on('close', (code) => { running--; if (code || /error|unhandled/.test(err)) { bad++; console.log(`${f}: ${err.split('\n').filter((l) => /error|unhandled/.test(l)).slice(0, 4).join('\n   ')}`); } next(); });
    }
  };
  next();
});
console.log(`${todo.length} files, ${bad} with problems`);
