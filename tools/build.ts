// Builds the package into dist/: node tools/build.ts [--template] [--test]
//   --template  make the ready-made data folder again, with initdb itself
//   --test      put the libraries of the tests into the engine
//   --plain     keep the names in the engine, for debugging
//   --report    say what the parts of the engine have
//   --profile   an engine that writes down which functions run, see split.ts
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';
import { build, transform, type BuildOptions } from 'esbuild';
import { DATA, HOME } from '../src/embed/backend.ts';
import { MemoryFiles } from '../src/embed/memfiles.ts';
import { fresh } from '../src/embed/parts.ts';
import { pack } from '../src/embed/pack.ts';
import { instrument, read, split } from './split.ts';

const root = path.resolve(import.meta.dirname, '..'), dist = path.join(root, 'dist'), at = (p: string) => path.join(root, p), test = process.argv.includes('--test'), plain = process.argv.includes('--plain');
const common: BuildOptions = { bundle: true, define: { TESTING: String(test) }, target: 'es2022', logLevel: 'warning', legalComments: 'none', absWorkingDir: root };
fs.mkdirSync(dist, { recursive: true });

// the engine in parts, see split.ts
const whole = await build({ ...common, entryPoints: [test ? 'src/test/engine.ts' : 'src/engine.ts'], format: 'cjs', platform: 'browser', minifySyntax: true, charset: 'ascii', write: false }), program = read(whole.outputFiles[0].text);
const [background, session] = fs.readFileSync(at('tools/parts.txt'), 'utf8').split('\n\n').map((l) => new Set(l.split('\n').slice(1)));
/** What is rarely used is split by subject; the first part of these has what fits no other. */
const RARE = [/^$/, /backend\/utils\/adt\//, /backend\/(commands|catalog|statistics|rewrite|partitioning)\//, /backend\/(snowball|tsearch|utils\/mb)\/|adt\/(ts|to_ts)/, /backend\/(replication|backup|bootstrap|access\/rmgrdesc)\/|interfaces\/libpq/, /backend\/access\/(gin|gist|spgist|brin|hash)\//, /backend\/nodes\//, /src\/icu\/|runtime\/icu\.|pg_locale_icu/];
/** The small functions of the runtime, which everything uses. The bundler may number their names, so a list would miss some. */
const BASE = /^src\/runtime\/(?!compile|der|icu|localefile|lz4|openssl|spill|zlib|zstd)/;
const { parts, report } = split(program, 2 + RARE.length, (name, file) => (background.has(name) || BASE.test(file) ? 0 : session.has(name) ? 1 : 2 + Math.max(0, RARE.findLastIndex((r) => r.test(file))))); if (process.argv.includes('--report')) console.log(report);
const texts = process.argv.includes('--profile') ? [`function(module){${instrument(program)};module.load=()=>{}}`, ...parts.slice(1).map(() => 'null')] : parts;
await Promise.all(texts.map(async (t, k) => { const r = await transform(`(globalThis[Symbol.for("postgres.engine")]??=[])[${k}]=${t}`, { minify: !plain, target: 'es2022', legalComments: 'none', charset: 'ascii' }); fs.writeFileSync(path.join(dist, `engine-${k}.mjs`), r.code); }));
// every part has to load on its own, whatever is there already
{ const e = ((globalThis as any)[Symbol.for('postgres.engine')] = [] as any[]); for (const k of texts.keys()) new vm.Script(fs.readFileSync(path.join(dist, `engine-${k}.mjs`), 'latin1'), { filename: `engine-${k}.mjs` }).runInThisContext(); if (texts === parts) for (const k of [...texts.keys()].slice(1)) fresh((i) => e[i]).load(k); }
const node: Record<string, string> = { index: 'src/index.ts', cli: 'src/node/cli.ts', thread: 'src/node/thread.ts', 'worker-node': 'src/node/embedded-worker.ts' };
const own = { ...common, format: 'esm', splitting: false } as const;
for (const [name, file] of Object.entries(node)) await build({ ...own, entryPoints: [file], outfile: `dist/${name}.mjs`, platform: 'node' });
for (const name of ['browser', 'worker']) await build({ ...own, entryPoints: [`src/${name}.ts`], outfile: `dist/${name}.mjs`, platform: 'browser', external: ['./engine-*.mjs'] });

/** Read a real folder into memory. */
function take(from: string, to: string, mem: MemoryFiles): void {
  const s = fs.lstatSync(from); if (!s.isFile() && !s.isDirectory()) throw new Error(`Unexpected template entry: ${from}`); if (s.isDirectory()) { let p = ''; for (const part of to.split('/').filter(Boolean)) if (!mem.at((p += `/${part}`))) mem.mkdir(p, 0o700); for (const n of fs.readdirSync(from).sort()) take(path.join(from, n), `${to}/${n}`, mem); return; }
  const fd = mem.open(to, 0o102, 0o600); mem.write(fd, fs.readFileSync(from), 0); mem.close(fd);
}
const put = (name: string, b: Uint8Array): void => { fs.writeFileSync(path.join(dist, name), gzipSync(b, { level: 9 })); };

// what the server looks for in its share folder while it runs
const share = new MemoryFiles(); for (const d of ['timezone', 'timezonesets', 'tsearch_data', 'extension']) take(at(`share/postgresql/${d}`), `${HOME}/share/postgresql/${d}`, share); take(at('share/postgresql/icu.bin'), `${HOME}/share/postgresql/icu.bin`, share); put('share.bin', pack(share, ''));

if (process.argv.includes('--template') || !fs.existsSync(path.join(dist, 'template.bin'))) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'template-')), dir = path.join(temp, 'data');
  try {
    // Even when a container builds as root, postgres --boot must run as a normal user.
    // Stage only the files it needs, since the checkout itself can be under /root.
    const user = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : undefined;
    if (user) {
      fs.mkdirSync(dir, { mode: 0o700 });
      fs.chownSync(dir, user.uid, user.gid);
      fs.mkdirSync(path.join(temp, 'bin'));
      fs.mkdirSync(path.join(temp, 'dist'));
      fs.copyFileSync(at('bin/initdb.mjs'), path.join(temp, 'bin/initdb.mjs'));
      for (const name of ['cli.mjs', 'thread.mjs', ...texts.map((_, k) => `engine-${k}.mjs`)]) {
        fs.copyFileSync(path.join(dist, name), path.join(temp, 'dist', name));
      }
      fs.cpSync(at('share'), path.join(temp, 'share'), { recursive: true });
      fs.chmodSync(temp, 0o711);
    }
    const cwd = user ? temp : root;
    // An explicit share directory tells initdb to bootstrap from source, even on --template rebuilds.
    const r = spawnSync(process.execPath, ['bin/initdb.mjs', '-L', path.join(cwd, 'share/postgresql'), '-D', dir, '-U', 'postgres', '--no-sync', '--no-instructions', '-c', 'timezone=Etc/UTC', '-c', 'log_timezone=Etc/UTC'], {
      cwd, ...user, stdio: 'inherit',
      env: user ? { PATH: process.env.PATH, HOME: dir, POSTGRES_CACHE_DIR: '' } : process.env,
    });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('initdb failed');
    const mem = new MemoryFiles();
    take(dir, DATA, mem);
    put('template.bin', pack(mem, '', (p) => p.startsWith(`${DATA}/pg_wal/`)));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
// types: only those that the public files lead to
const types = path.join(dist, 'types'); fs.rmSync(types, { recursive: true, force: true }); const all = fs.mkdtempSync(path.join(os.tmpdir(), 'types-'));
try {
  const declarations = spawnSync(process.execPath, [at('node_modules/typescript/bin/tsc'), '-p', root, '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', '--outDir', all], { stdio: 'inherit' });
  if (declarations.error) throw declarations.error;
  if (declarations.status !== 0) throw new Error('TypeScript declaration build failed');
  const wanted = ['index.d.ts', 'browser.d.ts', 'worker.d.ts']; for (const f of wanted) { const text = fs.readFileSync(path.join(all, f), 'utf8').replace(/((?:from|import)\s*\(?['"])(\.[^'"]*)\.ts(['"])/g, (_m, a, p, z) => { const to = path.posix.join(path.posix.dirname(f), `${p}.d.ts`); if (!wanted.includes(to)) wanted.push(to); return `${a}${p}.js${z}`; }); fs.mkdirSync(path.dirname(path.join(types, f)), { recursive: true }); fs.writeFileSync(path.join(types, f), text); }
  if (wanted.length > 20) throw new Error(`the public types reach into ${wanted.length} files`);
} finally { fs.rmSync(all, { recursive: true, force: true }); }

// Re-export each bundle's own class so instanceof works across entry points.
const errorExports = 'export { DatabaseError, isDatabaseError }';
for (const [file, entry] of [['errors', 'index'], ['errors-browser', 'browser']]) {
  fs.writeFileSync(path.join(dist, `${file}.mjs`), `${errorExports} from './${entry}.mjs';\n`);
}
fs.writeFileSync(path.join(types, 'errors.d.ts'), `${errorExports} from './client/index.js';\n`);

for (const f of fs.readdirSync(dist)) if (!fs.statSync(path.join(dist, f)).isDirectory()) console.log(`${(fs.statSync(path.join(dist, f)).size / 1024).toFixed(0).padStart(7)} kB  ${f}`);
