// A file system in memory. Files are kept in blocks of 8 kB, the size of a
// database page; blocks that were never written are zeros and take no room.
// It remembers what changed, so that a store can keep the files somewhere.
import { ERRNO, type DirEntry, type FileStat, type FileSystem } from '../runtime/host.ts';

export const BLOCK = 8192;
const DIR = 0o040000, FILE = 0o100000, LINK = 0o120000, TYPE = 0o170000;
// flags of open(2) on Linux, which the engine uses everywhere
const ACCESS = 3, CREATE = 0o100, EXCLUSIVE = 0o200, TRUNCATE = 0o1000, DIRECTORY = 0o200000;

export class Node {
  ino: number; mode: number; mtime: number; links = 1; size = 0;
  /** Blocks of a file. */
  blocks: (Uint8Array | null)[] = [];
  /** Blocks from here on are shared with a pack and are copied before they change. */
  shared: Set<number> | null = null;
  /** Names in a folder. */
  names: Map<string, Node> | null = null;
  /** Where a symbolic link leads. */
  target = '';
  constructor(ino: number, mode: number, mtime: number) { this.ino = ino; this.mode = mode; this.mtime = mtime; if ((mode & TYPE) === DIR) this.names = new Map(); }
}

/** What changed since the last time somebody asked. */
export interface Changes { /** Changed blocks per file. */ blocks: Map<Node, Set<number>>; /** Names, sizes or modes changed. */ tree: boolean; /** Files that lost their last name. */ gone: Set<number> }

export class MemoryFiles implements FileSystem {
  readonly root: Node;
  #next = 1; #open: (Node | null)[] = [null]; #free: number[] = [];
  /** Null when nobody keeps the files. */
  changes: Changes | null = null;
  /** Page ordinals in the last incremental checkpoint, separate from store flushes. */
  checkpointPages?: WeakMap<Uint8Array, number>;

  constructor() { this.root = this.node(DIR | 0o755); }
  node(mode: number): Node { return new Node(this.#next++, mode, Date.now()); }
  get nextIno(): number { return this.#next; }
  set nextIno(n: number) { this.#next = n; }
  /** Begin a new list of changes; gives the old one. */
  track(): Changes | null { const c = this.changes; this.changes = { blocks: new Map(), tree: false, gone: new Set() }; return c; }
  /** Do something that nobody has to be told about. */
  quietly(f: () => void): void { const c = this.changes; this.changes = null; try { f(); } finally { this.changes = c; } }

  /** The folder a path is in and its last name, or an error. */
  #place(path: string, depth = 0): [Node, string] | number {
    const parts = path.split('/').filter((p) => p !== '' && p !== '.'); let at = this.root; const above: Node[] = [];
    for (let i = 0; i < parts.length - 1; i++) {
      if (parts[i] === '..') { at = above.pop() ?? this.root; continue; }
      let next = at.names!.get(parts[i]); if (!next) return -ERRNO.ENOENT;
      if ((next.mode & TYPE) === LINK) { const r = this.#find(next.target[0] === '/' ? next.target : `${parts.slice(0, i).join('/')}/${next.target}`, true, depth + 1); if (typeof r === 'number') return r; next = r; }
      if (!next.names) return -ERRNO.ENOTDIR; above.push(at); at = next;
    }
    return [at, parts.at(-1) ?? ''];
  }
  #find(path: string, follow: boolean, depth = 0): Node | number {
    if (depth > 20) return -ERRNO.ELOOP; const p = this.#place(path, depth); if (typeof p === 'number') return p; if (p[1] === '') return p[0];
    if (p[1] === '..') return this.#find(path.replace(/\/[^/]*\/\.\.\/*$/, '/') || '/', follow, depth + 1);
    const n = p[0].names!.get(p[1]); if (!n) return -ERRNO.ENOENT; if (follow && (n.mode & TYPE) === LINK) return this.#find(n.target[0] === '/' ? n.target : `${path.replace(/[^/]*\/*$/, '')}${n.target}`, true, depth + 1); return n;
  }
  #changed(): void { if (this.changes) this.changes.tree = true; }
  #dropped(n: Node): void { if (--n.links === 0 && this.changes) { this.changes.blocks.delete(n); this.changes.gone.add(n.ino); } this.#changed(); }
  #touched(n: Node, block: number): void {
    const page = n.blocks[block];
    if (page) this.checkpointPages?.delete(page);
    if (!this.changes || n.links === 0) return;
    let s = this.changes.blocks.get(n);
    if (!s) this.changes.blocks.set(n, (s = new Set()));
    s.add(block);
  }

  open(path: string, flags: number, mode: number): number {
    let n = this.#find(path, true);
    if (typeof n === 'number') {
      if (n !== -ERRNO.ENOENT || !(flags & CREATE)) return n; const p = this.#place(path); if (typeof p === 'number') return p; if (p[0].names!.has(p[1])) return -ERRNO.ENOENT;
      p[0].names!.set(p[1], (n = this.node(FILE | (mode & 0o777)))); this.#changed();
    } else if (flags & CREATE && flags & EXCLUSIVE) return -ERRNO.EEXIST;
    else if (n.names && (flags & ACCESS) !== 0) return -ERRNO.EISDIR; else if (!n.names && flags & DIRECTORY) return -ERRNO.ENOTDIR; else if (flags & TRUNCATE && (flags & ACCESS) !== 0) this.#cut(n, 0);
    const fd = this.#free.pop() ?? this.#open.length; this.#open[fd] = n; return fd;
  }
  close(fd: number): number { if (!this.#open[fd]) return -ERRNO.EBADF; this.#open[fd] = null; this.#free.push(fd); return 0; }

  read(fd: number, buf: Uint8Array, pos: number): number {
    const n = this.#open[fd]; if (!n) return -ERRNO.EBADF; if (n.names) return -ERRNO.EISDIR; const end = Math.min(buf.length, n.size - pos); if (end <= 0) return 0;
    for (let at = 0; at < end; ) { const i = Math.floor((pos + at) / BLOCK), o = (pos + at) % BLOCK, k = Math.min(BLOCK - o, end - at), b = n.blocks[i]; if (b) buf.set(o === 0 && k === BLOCK ? b : b.subarray(o, o + k), at); else buf.fill(0, at, at + k); at += k; }
    return end;
  }
  write(fd: number, buf: Uint8Array, pos: number): number {
    const n = this.#open[fd]; if (!n) return -ERRNO.EBADF; if (n.names) return -ERRNO.EISDIR;
    const end = buf.length; if (!end) return 0;
    for (let at = 0; at < end; ) {
      const i = Math.floor((pos + at) / BLOCK), o = (pos + at) % BLOCK, k = Math.min(BLOCK - o, end - at), part = k === end ? buf : buf.subarray(at, at + k); at += k;
      let b = n.blocks[i] ?? null; if (b === null) { if (isZero(part)) { while (n.blocks.length < i) n.blocks.push(null); n.blocks[i] = null; if ((i * BLOCK) + o + k > n.size) this.#touched(n, i); continue; } while (n.blocks.length < i) n.blocks.push(null); n.blocks[i] = b = new Uint8Array(BLOCK); }
      else if (n.shared?.delete(i)) n.blocks[i] = b = k === BLOCK ? new Uint8Array(BLOCK) : b.slice();
      b.set(part, o); this.#touched(n, i);
    }
    if (pos + end > n.size) { n.size = pos + end; this.#changed(); } n.mtime = Date.now(); return end;
  }
  #cut(n: Node, size: number): void {
    if (size < n.size) {
      const keep = Math.ceil(size / BLOCK); for (let i = keep; i < n.blocks.length; i++) { if (n.blocks[i]) this.#touched(n, i); n.shared?.delete(i); } if (n.blocks.length > keep) n.blocks.length = keep;
      const o = size % BLOCK, i = keep - 1; if (o && n.blocks[i]) { if (n.shared?.delete(i)) n.blocks[i] = n.blocks[i]!.slice(); n.blocks[i]!.fill(0, o); this.#touched(n, i); }
    }
    if (size !== n.size) { n.size = size; this.#changed(); } n.mtime = Date.now();
  }
  size(fd: number): number { return this.#open[fd]?.size ?? -ERRNO.EBADF; }
  truncate(fd: number, size: number): number { const n = this.#open[fd]; if (!n) return -ERRNO.EBADF; this.#cut(n, size); return 0; }
  sync(fd: number): number { return this.#open[fd] ? 0 : -ERRNO.EBADF; }
  fstat(fd: number): FileStat | number { const n = this.#open[fd]; return n ? about(n) : -ERRNO.EBADF; }
  stat(path: string): FileStat | number { const n = this.#find(path, true); return typeof n === 'number' ? n : about(n); }
  lstat(path: string): FileStat | number { const n = this.#find(path, false); return typeof n === 'number' ? n : about(n); }
  readdir(path: string): DirEntry[] | number {
    const n = this.#find(path, true); if (typeof n === 'number') return n; if (!n.names) return -ERRNO.ENOTDIR;
    return [...n.names].map(([name, x]) => ({ name, type: x.names ? 'dir' as const : (x.mode & TYPE) === LINK ? 'link' as const : 'file' as const }));
  }
  /** Give a new name to a new or existing node. */
  #add(path: string, make: () => Node): number { const p = this.#place(path); if (typeof p === 'number') return p; if (p[1] === '' || p[0].names!.has(p[1])) return -ERRNO.EEXIST; p[0].names!.set(p[1], make()); this.#changed(); return 0; }
  mkdir(path: string, mode: number): number { return this.#add(path, () => this.node(DIR | (mode & 0o7777))); }
  symlink(target: string, path: string): number { return this.#add(path, () => { const n = this.node(LINK | 0o777); n.target = target; return n; }); }
  link(from: string, to: string): number { const n = this.#find(from, false); if (typeof n === 'number') return n; if (n.names) return -ERRNO.EPERM; return this.#add(to, () => { n.links++; return n; }); }
  rmdir(path: string): number { const p = this.#place(path); if (typeof p === 'number') return p; const n = p[0].names!.get(p[1]); if (!n) return -ERRNO.ENOENT; if (!n.names) return -ERRNO.ENOTDIR; if (n.names.size) return -ERRNO.ENOTEMPTY; p[0].names!.delete(p[1]); this.#dropped(n); return 0; }
  unlink(path: string): number { const p = this.#place(path); if (typeof p === 'number') return p; const n = p[0].names!.get(p[1]); if (!n) return -ERRNO.ENOENT; if (n.names) return -ERRNO.EISDIR; p[0].names!.delete(p[1]); this.#dropped(n); return 0; }
  rename(from: string, to: string): number {
    const a = this.#place(from), b = this.#place(to); if (typeof a === 'number') return a; if (typeof b === 'number') return b; const n = a[0].names!.get(a[1]), old = b[0].names!.get(b[1]); if (!n) return -ERRNO.ENOENT; if (n === old) return 0;
    if (old) { if (old.names && !n.names) return -ERRNO.EISDIR; if (!old.names && n.names) return -ERRNO.ENOTDIR; if (old.names?.size) return -ERRNO.ENOTEMPTY; }
    a[0].names!.delete(a[1]); b[0].names!.set(b[1], n); if (old) this.#dropped(old); this.#changed(); return 0;
  }
  readlink(path: string): string | number { const n = this.#find(path, false); return typeof n === 'number' ? n : (n.mode & TYPE) === LINK ? n.target : -ERRNO.EINVAL; }
  chmod(path: string, mode: number): number { const n = this.#find(path, true); if (typeof n === 'number') return n; n.mode = (n.mode & TYPE) | (mode & 0o7777); this.#changed(); return 0; }
  touch(path: string): number { const n = this.#find(path, true); if (typeof n === 'number') return n; n.mtime = Date.now(); return 0; }

  /** The file or folder at this path, for those who fill or keep these files. */
  at(path: string): Node | undefined { const n = this.#find(path, true); return typeof n === 'number' ? undefined : n; }
}

const about = (n: Node): FileStat => ({ mode: n.mode, size: n.names ? 4096 : n.size, ino: n.ino, dev: 1, nlink: n.links, uid: 1000, gid: 1000, atimeMs: n.mtime, mtimeMs: n.mtime, ctimeMs: n.mtime });
function isZero(b: Uint8Array): boolean {
  if (!b.length) return true;
  if (b[0] || b[b.length - 1]) return false;
  let i = 0;
  for (; i < b.length && (b.byteOffset + i) % 4; i++) if (b[i]) return false;
  if (i === b.length) return true;
  const words = new Int32Array(b.buffer, b.byteOffset + i, (b.length - i) >> 2);
  for (const word of words) if (word) return false;
  for (i += words.byteLength; i < b.length; i++) if (b[i]) return false;
  return true;
}
