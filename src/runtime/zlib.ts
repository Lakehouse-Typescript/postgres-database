// gzip files for base backups. The host compresses piece by piece, here the
// pieces become one file.
import { host } from './host.ts';
import type { z_stream } from '../include/zlib.ts';

const PIECE = 256 << 10, WINDOW = 32 << 10;
const OK = 0, STREAM_END = 1, STREAM_ERROR = -2, FINISH = 4;

let table: Int32Array | undefined;
/** The checksum of gzip. */
function crc32(crc: number, b: Uint8Array): number {
  if (table === undefined) { table = new Int32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; table[i] = c; } }
  crc = ~crc; for (let i = 0; i < b.length; i++) crc = table[(crc ^ b[i]) & 255] ^ crc >>> 8; return ~crc;
}
interface Packer { level: number; waiting: Uint8Array; used: number; before: Uint8Array | undefined; out: Uint8Array[]; at: number; crc: number; size: number; over: boolean }

function piece(p: Packer): void {
  if (p.used === 0) return; const b = p.waiting.slice(0, p.used); p.used = 0; p.crc = crc32(p.crc, b); p.size = p.size + b.length | 0;
  p.out.push(host.deflate!(b, p.level, p.before)); p.before = b.length >= WINDOW ? b.subarray(b.length - WINDOW) : undefined;
}
export function deflateInit2(zs: z_stream, level: number, _method: number, _window: number, _memory: number, _strategy: number): number {
  if (host.deflate === undefined) return STREAM_ERROR;
  const p: Packer = { level, waiting: new Uint8Array(PIECE), used: 0, before: undefined, out: [Uint8Array.of(0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255)], at: 0, crc: 0, size: 0, over: false };
  (zs as any).state = p; return OK;
}
export function deflate(zs: z_stream, flush: number): number {
  const p = (zs as any).state as Packer | null; if (p === null) return STREAM_ERROR;
  while (zs.avail_in > 0) {
    const n = Math.min(zs.avail_in, PIECE - p.used), from = zs.next_in; p.waiting.set(from.$m.u8.subarray(from.$o, from.$o + n), p.used);
    p.used += n; zs.next_in = from.$add(n); zs.avail_in -= n; if (p.used === PIECE) piece(p);
  }
  if (flush === FINISH && !p.over) {
    piece(p); const end = new Uint8Array(10); end[0] = 3; new DataView(end.buffer).setInt32(2, p.crc, true); new DataView(end.buffer).setInt32(6, p.size, true); p.out.push(end); p.over = true;
  }
  while (p.out.length > 0 && zs.avail_out > 0) {
    const b = p.out[0], n = Math.min(b.length - p.at, zs.avail_out), to = zs.next_out; to.$m.u8.set(b.subarray(p.at, p.at + n), to.$o);
    p.at += n; zs.next_out = to.$add(n); zs.avail_out -= n; if (p.at === b.length) { p.out.shift(); p.at = 0; }
  }
  return p.over && p.out.length === 0 ? STREAM_END : OK;
}
export function deflateEnd(zs: z_stream): number { (zs as any).state = null; return OK; }
