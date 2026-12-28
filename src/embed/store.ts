/// <reference lib="dom" />
// Keeps the files of a database in IndexedDB. The ready-made folder is stored
// once, compressed; beside it are only the blocks that changed since. Every
// flush is one transaction, so what is stored is always a state the database
// was in.
import { BLOCK, MemoryFiles, Node } from './memfiles.ts';
import { SHARE, type FileStore } from './backend.ts';

type Shared = true | number[];
interface Listed { path: string; mode: number; ino: number; size: number; mtime: number; target?: string; /** Blocks that are still those of the pack. */ shared?: Shared }
interface Tree { version: 1; next: number; list: Listed[] }

const request = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = (t: IDBTransaction): Promise<void> => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error ?? new Error('the browser could not store the database')); });

export class IndexedDbStore implements FileStore {
  readonly #db: IDBDatabase; readonly #release: () => void; #initial = new Map<number, number>(); #durability: IDBTransactionDurability;
  private constructor(db: IDBDatabase, release: () => void, durability: IDBTransactionDurability) { this.#db = db; this.#release = release; this.#durability = durability; }

  static async open(name: string, durability: IDBTransactionDurability = 'strict', wait?: { signal?: AbortSignal }): Promise<IndexedDbStore> {
    const release = await lock(`postgres:${name}`, wait);
    try { const r = indexedDB.open(`postgres:${name}`, 1); r.onupgradeneeded = () => { r.result.createObjectStore('about'); r.result.createObjectStore('blocks'); }; return new IndexedDbStore(await request(r), release, durability); } catch (e) { release(); throw e; }
  }
  /** Delete a database. */
  static async remove(name: string): Promise<void> { const release = await lock(`postgres:${name}`); try { await request(indexedDB.deleteDatabase(`postgres:${name}`)); } finally { release(); } }

  /** The pack this database started from, or undefined for a new one. */
  base(): Promise<Uint8Array | undefined> { return request(this.#db.transaction('about').objectStore('about').get('pack')); }
  /** Remember the files as the pack left them. */
  started(fs: MemoryFiles): void { walk(fs.root, '', (_p, n) => { if (n.shared?.size) this.#initial.set(n.ino, n.shared.size); }); }

  /** Bring the files, which are those of the pack, to the stored state. */
  async load(fs: MemoryFiles): Promise<void> {
    const t = this.#db.transaction(['about', 'blocks']), tree: Tree = await request(t.objectStore('about').get('tree')), old = new Map<number, Node>(); walk(fs.root, '', (_p, n) => { old.set(n.ino, n); }); const now = new Map<number, Node>(); fs.root.names!.clear();
    for (const x of tree.list) {
      const n = now.get(x.ino) ?? new Node(x.ino, x.mode, x.mtime); if (now.has(x.ino)) n.links++; now.set(x.ino, n); n.size = x.size; if (x.target) n.target = x.target;
      const was = old.get(x.ino); if (x.shared && was) { const keep = x.shared === true ? was.shared! : new Set(x.shared); n.shared = new Set(); n.blocks = new Array(Math.ceil(x.size / BLOCK)).fill(null); for (const i of keep) { n.blocks[i] = was.blocks[i]; n.shared.add(i); } } else if (!n.names) n.blocks = new Array(Math.ceil(x.size / BLOCK)).fill(null);
      if (x.path === '') { for (const k of ['mode', 'mtime'] as const) fs.root[k] = n[k]; continue; } const cut = x.path.lastIndexOf('/'); fs.at(x.path.slice(0, cut) || '/')!.names!.set(x.path.slice(cut + 1), n);
    }
    fs.nextIno = tree.next; const blocks = t.objectStore('blocks'); let range: IDBKeyRange | undefined;
    for (;;) { const [keys, values] = await Promise.all([request(blocks.getAllKeys(range, 1024)), request(blocks.getAll(range, 1024))]); keys.forEach((k, i) => { const [ino, at] = k as [number, number], n = now.get(ino); if (n && at < n.blocks.length) { n.blocks[at] = values[i]; n.shared?.delete(at); } }); if (keys.length < 1024) break; range = IDBKeyRange.lowerBound(keys.at(-1), true); }
  }

  /** Store what changed, all of it or nothing. */
  async flush(fs: MemoryFiles, pack?: Uint8Array): Promise<void> {
    const c = fs.changes!;
    if (!pack && !c.tree && c.blocks.size === 0 && c.gone.size === 0) return;
    fs.track();
    const t = this.#db.transaction(['about', 'blocks'], 'readwrite', { durability: this.#durability });
    const over = finished(t);
    try {
      const blocks = t.objectStore('blocks'), about = t.objectStore('about');
      if (pack) about.put(pack, 'pack');
      for (const ino of c.gone) blocks.delete(IDBKeyRange.bound([ino, 0], [ino, Infinity]));
      for (const [n, set] of c.blocks) for (const i of set) {
        const b = n.blocks[i];
        if (b && !n.shared?.has(i)) blocks.put(b.length === b.buffer.byteLength ? b : b.slice(), [n.ino, i]);
        else if (!b) blocks.delete([n.ino, i]);
      }
      const list: Listed[] = [];
      walk(fs.root, '', (path, n) => {
        list.push({ path, mode: n.mode, ino: n.ino, size: n.size, mtime: n.mtime,
          ...(n.target && { target: n.target }),
          ...(n.shared?.size && { shared: n.shared.size === this.#initial.get(n.ino) ? true : [...n.shared] }) });
      });
      about.put({ version: 1, next: fs.nextIno, list } satisfies Tree, 'tree');
    } catch (error) {
      // A synchronous exception while queuing requests can leave earlier puts ready to commit.
      try { t.abort(); } catch { /* already aborting */ }
      await over.catch(() => {});
      throw error;
    }
    await over;
  }
  close(): void { this.#db.close(); this.#release(); }
}

/** Parents come before what is in them. The files that belong to the package are not looked at. */
function walk(n: Node, path: string, f: (path: string, n: Node) => void): void { if (path === SHARE) return; f(path, n); if (n.names) for (const [name, x] of n.names) walk(x, `${path}/${name}`, f); }

/** One page at a time can have a database open. */
async function lock(name: string, wait?: { signal?: AbortSignal }): Promise<() => void> {
  if (!globalThis.navigator?.locks) throw new Error('Persistent databases require Web Locks. Use a secure context or memory://');
  let release!: () => void; const held = new Promise<void>((ok) => { release = ok; });
  await new Promise<void>((ok, no) => { navigator.locks.request(name, wait ?? { ifAvailable: true }, (l) => { if (!l) { no(new Error('the database is already open, here or in another tab')); return; } ok(); return held; }).catch(no); }); return release;
}
