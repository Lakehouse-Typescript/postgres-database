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
import { gzipSync } from 'node:zlib';
import { DATA, HOME } from '../src/embed/backend.ts';
import { MemoryFiles } from '../src/embed/memfiles.ts';
import { pack } from '../src/embed/pack.ts';

const root = path.resolve(import.meta.dirname, '..'), dist = path.join(root, 'dist'), at = (p: string) => path.join(root, p);
fs.mkdirSync(dist, { recursive: true });

// types: only those that the public files lead to
const types = path.join(dist, 'types'); fs.rmSync(types, { recursive: true, force: true }); const all = fs.mkdtempSync(path.join(os.tmpdir(), 'types-'));
try {
  // TypeScript 7 can use several checkers in parallel. Keep the engine build within one checker's memory budget.
  const compilerOptions = Number(JSON.parse(fs.readFileSync(at('node_modules/typescript/package.json'), 'utf8')).version.split('.')[0]) >= 7 ? ['--singleThreaded'] : [];
  const declarations = spawnSync(process.execPath, [at('node_modules/typescript/bin/tsc'), '-p', root, '--noEmit', 'false', '--declaration', '--emitDeclarationOnly', ...compilerOptions, '--outDir', all], { stdio: 'inherit' });
  if (declarations.error) throw declarations.error;
  if (declarations.status !== 0) throw new Error('TypeScript declaration build failed');
  const wanted = ['index.d.ts', 'browser.d.ts', 'worker.d.ts']; for (const f of wanted) { const text = fs.readFileSync(path.join(all, f), 'utf8').replace(/((?:from|import)\s*\(?['"])(\.[^'"]*)\.ts(['"])/g, (_m, a, p, z) => { const to = path.posix.join(path.posix.dirname(f), `${p}.d.ts`); if (!wanted.includes(to)) wanted.push(to); return `${a}${p}.js${z}`; }); fs.mkdirSync(path.dirname(path.join(types, f)), { recursive: true }); fs.writeFileSync(path.join(types, f), text); }
  if (wanted.length > 20) throw new Error(`the public types reach into ${wanted.length} files`);
} finally { fs.rmSync(all, { recursive: true, force: true }); }

// Release the engine syntax tree before running initdb.
const bundle = spawnSync(process.execPath, [at('tools/bundle.ts'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: {
    ...process.env,
    GOMAXPROCS: process.env.GOMAXPROCS ?? '2',
    GOMEMLIMIT: process.env.GOMEMLIMIT ?? '750MiB',
  },
});
if (bundle.error) throw bundle.error;
if (bundle.status !== 0) throw new Error('Engine build failed: ' + (bundle.signal ?? bundle.status));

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
      for (const name of ['cli.mjs', 'thread.mjs', ...fs.readdirSync(dist).filter(name => /^engine-\d+\.mjs$/.test(name))]) {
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
// Re-export each bundle's own class so instanceof works across entry points.
const errorExports = 'export { DatabaseError, isDatabaseError }';
for (const [file, entry] of [['errors', 'index'], ['errors-browser', 'browser']]) {
  fs.writeFileSync(path.join(dist, `${file}.mjs`), `${errorExports} from './${entry}.mjs';\n`);
}
fs.writeFileSync(path.join(types, 'errors.d.ts'), `${errorExports} from './client/index.js';\n`);

for (const f of fs.readdirSync(dist)) if (!fs.statSync(path.join(dist, f)).isDirectory()) console.log(`${(fs.statSync(path.join(dist, f)).size / 1024).toFixed(0).padStart(7)} kB  ${f}`);
