// Run the memory-intensive engine bundler in a separate process from tools/build.ts.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { build, stop, transform, type BuildOptions } from 'esbuild';
import { fresh } from '../src/embed/parts.ts';
import { instrument, read, split } from './split.ts';

const root = path.resolve(import.meta.dirname, '..'), dist = path.join(root, 'dist'), at = (p: string) => path.join(root, p), test = process.argv.includes('--test'), plain = process.argv.includes('--plain');
const common: BuildOptions = { bundle: true, define: { TESTING: String(test) }, target: 'es2022', logLevel: 'warning', legalComments: 'none', absWorkingDir: root };
// the engine in parts, see split.ts
const whole = await build({ ...common, entryPoints: [test ? 'src/test/engine.ts' : 'src/engine.ts'], format: 'cjs', platform: 'browser', minifySyntax: true, charset: 'ascii', write: false }); await stop(); const program = read(whole.outputFiles[0].text);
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

await stop();
