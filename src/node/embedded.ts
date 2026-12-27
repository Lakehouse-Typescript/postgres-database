// Embedded databases on Node.js: in memory, or in a data folder.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Backend } from '../client/client.ts';
import { DATA, EngineBackend, Lines, embeddedHost, openInMemory, renew, type Assets, type Engine, type MemoryOptions } from '../embed/backend.ts';
import { BLOCK, MemoryFiles, type Node } from '../embed/memfiles.ts';
import { decompress, unpack } from '../embed/pack.ts';
import type { FileStat } from '../runtime/host.ts';
import { NodeFiles, lockedHere } from './files.ts';
import { nodeHost } from './host.ts';
import { libcVersion, systemLocale } from './locales.ts';
import { zstd } from './packing.ts';
import { Spare } from '../embed/parts.ts';
import { findEngine, loadEngine, type EngineFile } from './load.ts';

/** What a thread needs to know to open a database. */
export interface Place { /** Folder with the built files of the package. */ dist: string; /** Path of the postgres program. */ program: string; /** Null for memory. */ dataDir: string | null; database?: string; settings?: Record<string, string | number | boolean>; load?: Uint8Array; procs?: Int32Array }

let file: EngineFile | null = null, kept = false; const spare = new Spare();
/** Engines are made from one file, whose compiled code is kept for the next run. */
function engine(dist: string): Engine { file ??= loadEngine(findEngine(dist)); return spare.take() ?? file.make(); }
/** Called when the engine has run a while: what is compiled by then is what an ordinary program uses. */
function keepCode(): void { if (!kept) { kept = true; file!.save(); } }

const random = (b: Uint8Array): void => { crypto.randomFillSync(b); };
export const assets = (dist: string): Assets => ({ engine: async () => engine(dist), share: async () => fs.readFileSync(path.join(dist, 'share.bin')), template: async () => fs.readFileSync(path.join(dist, 'template.bin')) });

/** The server insists on owning its folder and on not being root. In a container that runs as root, root's files count as the user's own. */
class OwnFiles extends NodeFiles { override stat(p: string): FileStat | number { return own(super.stat(p)); } override fstat(fd: number): FileStat | number { return own(super.fstat(fd)); } override lstat(p: string): FileStat | number { return own(super.lstat(p)); } }
const NOBODY = 65534, own = (s: FileStat | number): FileStat | number => { if (typeof s !== 'number' && s.uid === 0) s.uid = NOBODY; return s; };

/** The lock file names the program that holds a folder. The program itself has to see to it that two of its threads do not open the same one. */
const lockOf = (dir: string): string => path.join(dir, 'postmaster.pid');
/** Returns what gives the folder free when its database is gone. Normally the lock file goes with the database. */
export function holdLock(dir: string): () => void {
  const look = () => { try { const s = fs.statSync(lockOf(dir)); return `${s.ino} ${s.birthtimeMs}`; } catch { return ''; } }, mine = look();
  return () => { if (mine && look() === mine) fs.rmSync(lockOf(dir), { force: true }); };
}

export async function openHere(p: Place, onLog?: (line: string) => void): Promise<Backend> {
  if (p.dataDir === null) { const o: MemoryOptions = { ...p, onLog, random, pid: process.pid, system: { locale: systemLocale, libcVersion, intlVersion: process.versions.icu, zstd } }; const b = await openInMemory(assets(p.dist), o); b.closed = () => { spare.give(b.engine); keepCode(); }; return b; }
  const dir = path.resolve(p.dataDir);
  if (await isNew(dir)) await fillFolder(assets(p.dist), dir, p.load, { cleanup: true });
  else if (p.load) throw new Error(`the folder ${dir} has a database already, so nothing can be loaded into it`);
  if (lockedHere(lockOf(dir))) throw new Error(`the database in ${dir} is open already`);
  const root = process.getuid?.() === 0, lines = new Lines(onLog), host = embeddedHost(process.pid, p.procs, { ...nodeHost({ program: p.program }), fs: root ? new OwnFiles() : new NodeFiles(), uid: root ? NOBODY : process.getuid?.() ?? 1000, cwd: process.cwd(), print: (_fd, b) => lines.add(b), input: () => null, env: new Map() });
  const b = new EngineBackend(engine(p.dist), host, dir, p, lines, null, 64 << 20), free = holdLock(dir); b.closed = () => { free(); spare.give(b.engine); keepCode(); }; return b;
}

async function isNew(dir: string): Promise<boolean> { try { const list = fs.readdirSync(dir); if (list.length && !list.includes('PG_VERSION')) throw new Error(`the folder ${dir} has other files in it and is no database`); return list.length === 0; } catch (e: any) { if (e.code === 'ENOENT') return true; throw e; } }

/** Make a data folder from the ready-made one, or from a saved database. */
export async function fillFolder(a: Assets, dir: string, load?: Uint8Array, o: { segmentMb?: number; replace?: Record<string, string>; fileMode?: number; dirMode?: number; cleanup?: boolean } = {}): Promise<void> {
  const mem = new MemoryFiles(); unpack(mem, await decompress(load ?? (await a.template()))); renew(mem, random, (o.segmentMb ?? 16) << 20); const block = new Uint8Array(1 << 20);
  // initdb handles its own cleanup and can use an existing WAL directory.
  const files: string[] = [], dirs: string[] = [];
  const mkdir = (to: string): void => {
    if (fs.mkdirSync(to, { recursive: true, mode: o.dirMode ?? 0o700 }) && o.cleanup) dirs.push(to);
  };
  const write = (n: Node, to: string): void => {
    if (n.names) {
      if (to !== dir && !fs.existsSync(to)) mkdir(to);
      for (const [name, x] of n.names) write(x, path.join(to, name));
      return;
    }
    if (n.target) {
      fs.symlinkSync(n.target, to);
      if (o.cleanup) files.push(to);
      return;
    }
    const fd = fs.openSync(to, 'wx', o.fileMode ?? 0o600);
    if (o.cleanup) files.push(to);
    try {
      for (let at = 0; at < n.size;) {
        const k = Math.min(block.length, n.size - at);
        for (let i = 0; i < k; i += BLOCK) {
          const b = n.blocks[(at + i) / BLOCK];
          if (b) block.set(b, i);
          else block.fill(0, i, i + BLOCK);
        }
        for (let offset = 0; offset < k;) {
          const written = fs.writeSync(fd, block, offset, k - offset);
          if (written === 0) throw new Error(`could not finish writing ${to}`);
          offset += written;
        }
        at += k;
      }
    } finally { fs.closeSync(fd); }
  };
  const top = mem.at(DATA)!, version = top.names!.get('PG_VERSION')!;
  top.names!.delete('PG_VERSION');
  let original: fs.Stats | undefined;
  try {
    mkdir(dir);
    if (o.cleanup && fs.readdirSync(dir).length) throw new Error(`the folder ${dir} is no longer empty`);
    if (o.cleanup && !dirs.length) original = fs.statSync(dir);
    fs.chmodSync(dir, o.dirMode ?? 0o700);
    write(top, dir);
    for (const [name, text] of Object.entries(o.replace ?? {})) fs.writeFileSync(path.join(dir, name), text, { mode: o.fileMode ?? 0o600 });
    write(version, path.join(dir, 'PG_VERSION'));
  } catch (error) {
    // Remove only our own entries. A concurrent writer may have added others.
    for (const file of files) try { fs.unlinkSync(file); } catch { /* preserve the write error */ }
    for (const folder of dirs.reverse()) try { fs.rmdirSync(folder); } catch { /* keep nonempty folders */ }
    if (original) try {
      const now = fs.statSync(dir);
      if (now.dev === original.dev && now.ino === original.ino) fs.chmodSync(dir, original.mode & 0o7777);
    } catch { /* preserve the write error */ }
    throw error;
  }
}
