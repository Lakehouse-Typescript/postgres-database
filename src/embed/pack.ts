// Several files as one: their blocks of 8 kB, each kept once, after a list of
// names. The ready-made data folder of the package is one of these.
import type { IncrementalCheckpoint } from '../client/client.ts';
import { BLOCK, MemoryFiles, type Node } from './memfiles.ts';

interface Listed { /** Path, mode, size and blocks; block 0 is zeros, -n stands for n more that follow each other. */ files: [string, number, number, number[]][]; dirs: [string, number][]; links: [string, string][] }

/** Everything under a path as one array of bytes, but for what is skipped. Some files can get other contents. */
export function pack(fs: MemoryFiles, root: string, skip: (path: string) => boolean = () => false, instead: Map<string, Uint8Array> = new Map()): Uint8Array {
  const blocks: Uint8Array[] = [], known = new Map<number, number[]>();
  const add = (b: Uint8Array | null): number => {
    if (b === null) return 0; const w = new Int32Array(b.buffer, b.byteOffset, BLOCK / 4); let h = 0, any = 0; for (let i = 0; i < w.length; i++) { h = (Math.imul(h, 31) + w[i]) | 0; any |= w[i]; } if (any === 0) return 0;
    const same = known.get(h) ?? []; for (const n of same) if (equal(blocks[n - 1], w)) return n; blocks.push(b); known.set(h, [...same, blocks.length]); return blocks.length;
  };
  const header = directory(fs, root, skip, instead, add);
  const out = new Uint8Array(header.length + blocks.length * BLOCK);
  out.set(header);
  blocks.forEach((block, i) => out.set(block, header.length + i * BLOCK));
  return out;
}

function directory(fs: MemoryFiles, root: string, skip: (path: string) => boolean,
                   instead: Map<string, Uint8Array>, add: (page: Uint8Array | null) => number): Uint8Array {
  const list: Listed = { files: [], dirs: [], links: [] };
  const walk = (n: Node, as: string): void => {
    if (skip(as)) return;
    if (n.names) {
      list.dirs.push([as, n.mode & 0o7777]);
      for (const [name, x] of [...n.names].sort((a, b) => (a[0] < b[0] ? -1 : 1))) walk(x, `${as}/${name}`);
      return;
    }
    if (n.target) { list.links.push([as, n.target]); return; }
    const other = instead.get(as), out: number[] = [];
    let last = -9;
    for (let i = 0; i < Math.ceil(n.size / BLOCK); i++) {
      const k = add(other ? other.subarray(i * BLOCK, (i + 1) * BLOCK) : n.blocks[i] ?? null);
      if (k !== 0 && k === last + 1) {
        if (out.at(-1)! < 0) out[out.length - 1]--;
        else out.push(-1);
      } else out.push(k);
      last = k === 0 ? -9 : k;
    }
    list.files.push([as, n.mode & 0o7777, n.size, out]);
  };
  walk(fs.at(root || '/')!, root);
  const text = new TextEncoder().encode(JSON.stringify(list));
  const header = new Uint8Array(Math.ceil((8 + text.length) / 8) * 8);
  const v = new DataView(header.buffer);
  v.setUint32(0, MAGIC);
  v.setUint32(4, text.length);
  header.set(text, 8);
  return header;
}

/** Each file points at the new directory's page ordinals, even after a rename or truncation. */
export function packIncremental(fs: MemoryFiles, skip: (path: string) => boolean,
                                instead: Map<string, Uint8Array>): IncrementalCheckpoint {
  const previous = fs.checkpointPages;
  const next = new WeakMap<Uint8Array, number>();
  const remap = new Map<number, number>();
  const references: number[] = [];
  const changed: Uint8Array[] = [];
  const header = directory(fs, '', skip, instead, page => {
    if (!page) return 0;
    const old = previous?.get(page) ?? 0;
    // Distinct views can share a physical page in the loaded pack.
    const earlier = next.get(page) ?? remap.get(old);
    if (earlier) {
      next.set(page, earlier);
      return earlier;
    }
    const ordinal = references.push(old);
    if (old) remap.set(old, ordinal);
    else changed.push(page);
    next.set(page, ordinal);
    return ordinal;
  });
  const pages = new Uint8Array(changed.length * BLOCK);
  changed.forEach((page, i) => pages.set(page, i * BLOCK));
  const result = { header, references: Uint32Array.from(references), pages };
  fs.checkpointPages = next;
  return result;
}
const MAGIC = 0x50475031;
const equal = (b: Uint8Array, w: Int32Array): boolean => { const v = new Int32Array(b.buffer, b.byteOffset, BLOCK / 4); for (let i = 0; i < w.length; i++) if (v[i] !== w[i]) return false; return true; };

/** Put the files of a pack under a path. Their blocks are read from the pack until somebody writes them. */
export function unpack(fs: MemoryFiles, bytes: Uint8Array): void {
  const v = new DataView(bytes.buffer, bytes.byteOffset); if (bytes.length < 8 || v.getUint32(0) !== MAGIC) throw new Error('these bytes are not a saved database'); const n = v.getUint32(4), start = Math.ceil((8 + n) / 8) * 8;
  const available = (bytes.length - start) / BLOCK;
  if (available < 0 || !Number.isInteger(available)) throw new Error('incomplete database snapshot');
  const list: Listed = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n)));
  for (const [path, mode] of list.dirs) if (path !== '' && !fs.at(path)) { fs.mkdir(path, mode); fs.chmod(path, mode); }
  for (const [path, mode, size, blocks] of list.files) {
    const fd = fs.open(path, 0o102, mode); if (fd < 0) throw new Error(`could not create ${path}`); fs.close(fd); const f = fs.at(path)!; f.mode = 0o100000 | mode; f.size = size; f.shared = new Set();
    if (!Number.isSafeInteger(size) || size < 0) throw new Error(`invalid snapshot size for ${path}`);
    const expected = Math.ceil(size / BLOCK);
    let last = 0;
    for (const b of blocks) {
      const count = b < 0 ? -b : 1;
      const end = b < 0 ? last + count : b;
      if (!Number.isSafeInteger(b) || end > available || f.blocks.length + count > expected) {
        throw new Error(`invalid snapshot blocks for ${path}`);
      }
      for (let i = 0; i < count; i++) {
        last = b < 0 ? last + 1 : b;
        if (last !== 0) f.shared.add(f.blocks.length);
        const page = last === 0 ? null : bytes.subarray(start + (last - 1) * BLOCK, start + last * BLOCK);
        if (page) fs.checkpointPages?.set(page, last);
        f.blocks.push(page);
      }
    }
    if (f.blocks.length !== expected) throw new Error(`incomplete snapshot blocks for ${path}`);
  }
  for (const [path, target] of list.links) fs.symlink(target, path);
}

async function through(bytes: Uint8Array, by: CompressionStream | DecompressionStream): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by)).arrayBuffer()); }
export const compress = (bytes: Uint8Array): Promise<Uint8Array> => through(bytes, new CompressionStream('gzip'));
/** Even an unpacked input needs private, aligned backing storage for shared pages. */
export const decompress = async (bytes: Uint8Array): Promise<Uint8Array> => (bytes[0] === 0x1f && bytes[1] === 0x8b ? through(bytes, new DecompressionStream('gzip')) : new Uint8Array(bytes));
