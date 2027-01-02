// Loads the engine on Node.js, with the compiled code that an earlier run left
// in the user's cache folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { fresh, type Engine } from '../embed/parts.ts';

export type { Engine };

/** Node accepts --input-type for stdin and eval, but every worker starts from a file. */
export function workerArgs(): string[] | undefined {
  const args = process.execArgv;
  if (!args.some((a) => a === '--input-type' || a.startsWith('--input-type='))) return undefined;
  return args.filter((a, i) => a !== '--input-type' && !a.startsWith('--input-type=') && args[i - 1] !== '--input-type');
}
export interface EngineFile {
  /** A fresh engine. */ make(): Engine;
  /** Keep the code that is compiled by now, when it is clearly more than what there was. Says whether it did. */ save(): boolean;
  /** Has a part been compiled from its text alone? */ readonly fresh: boolean;
  /** How many parts are compiled. */ readonly loaded: number;
}

/** A folder that only this user can write to, or null. */
function cacheFolder(): string | null {
  const own = process.env.POSTGRES_CACHE_DIR; if (own === '') return null;
  const base = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_CACHE_HOME || (os.homedir() && path.join(os.homedir(), '.cache')); const dir = own || (base ? path.join(base, 'postgres-database') : null); if (!dir) return null;
  try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const s = fs.statSync(dir), uid = process.getuid?.(); return uid === undefined || (s.uid === uid && (s.mode & 0o022) === 0) ? dir : null; } catch { return null; }
}
const DAY = 86_400_000;
/** Marks a file as in use, once a day. */
function touch(file: string): void { try { const now = new Date(); if (now.getTime() - fs.statSync(file).mtimeMs > DAY) fs.utimesSync(file, now, now); } catch { /* somebody else's file, or gone */ } }
/** Removes the code of other versions once nobody has used it for a month. */
function prune(dir: string): void {
  try { for (const f of fs.readdirSync(dir)) if (/^engine-/.test(f) && Date.now() - fs.statSync(path.join(dir, f)).mtimeMs > 30 * DAY) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* another process did it */ }
}
/** The parts of the engine: their text, which all threads read from the same memory, and the files that keep their compiled code. */
export interface EngineSource { parts: { file: string; text: SharedArrayBuffer; cache: string | null }[]; /** Is there code from an earlier run? */ cached: boolean }
export function findEngine(dist: string): EngineSource {
  const dir = cacheFolder(), parts: EngineSource['parts'] = [];
  for (let k = 0; ; k++) {
    const file = path.join(dist, `engine-${k}.mjs`), s = fs.statSync(file, { throwIfNoEntry: false }); if (!s) { if (k === 0) throw new Error(`${file} is missing`); break; }
    parts.push({ file, text: readShared(file), cache: dir && path.join(dir, `engine-${k}-${v8.cachedDataVersionTag().toString(16)}-${process.arch}-${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}`) });
  }
  return { parts, cached: parts[0].cache !== null && fs.existsSync(parts[0].cache) };
}
function readShared(file: string): SharedArrayBuffer {
  const fd = fs.openSync(file, 'r');
  try { const n = fs.fstatSync(fd).size, b = new SharedArrayBuffer(n), u = new Uint8Array(b); for (let at = 0; at < n; ) { const k = fs.readSync(fd, u, at, n - at, at); if (k === 0) throw new Error(`${file} got shorter`); at += k; } return b; } finally { fs.closeSync(fd); }
}
// The build emits one default export per file. Node evaluates its expression as a
// script so each engine has its own functions while V8 can share compiled code.
export const partExport = 'export default ';
export function compilePart(source: string, filename: string, cachedData?: Buffer): vm.Script {
  if (!source.startsWith(partExport)) throw new Error(`Invalid engine part: ${filename}`);
  const expression = source.slice(partExport.length).trimEnd().replace(/;$/, '');
  return new vm.Script(`(${expression})`, { filename, cachedData });
}

export function loadEngine(e: EngineSource): EngineFile {
  const done: { script: vm.Script; known: number }[] = [];
  const part = (k: number) => (done[k] ??= (() => {
    const p = e.parts[k];
    if (!p) throw new Error(`Missing engine part: engine-${k}.mjs`);
    let kept: Buffer | undefined; try { kept = p.cache === null ? undefined : fs.readFileSync(p.cache); if (p.cache !== null) touch(p.cache); } catch { /* the first run has none */ }
    const script = compilePart(Buffer.from(p.text).toString('latin1'), p.file, kept); return { script, known: kept && !script.cachedDataRejected ? kept.length : 0 };
  })());
  return {
    // the script runs once for each engine: with functions of its own an engine sees objects of its own classes only, which is what fast code needs
    make: () => fresh((k) => part(k).script.runInThisContext()), get fresh() { return done.some((d) => d.known === 0); }, get loaded() { return done.length; },
    save() {
      let any = false;
      for (const [k, d] of done.entries()) {
        const cache = d && e.parts[k].cache; if (!cache) continue;
        try { const b = d.script.createCachedData(); if (b.length < d.known * 1.05) continue; const t = `${cache}.${process.pid}.${Math.random().toString(36).slice(2)}`; fs.writeFileSync(t, b, { mode: 0o600 }); fs.renameSync(t, cache); d.known = b.length; any = true; } catch { /* the cache is a help, not a need */ }
      }
      if (any) prune(path.dirname(e.parts[0].cache!));
      return any;
    },
  };
}
