// The loops that take tuples apart and put them together.
import type { Arr, Datum, Mem } from './c.ts';
import { Ptr, copyAs, storeDatum8 } from './c.ts';
import { DatumGetPointer, VARSIZE, VARSIZE_ANY, VARATT_IS_EXTERNAL_EXPANDED, first_null_attr } from './datum.ts';
import { strlen } from './libc.ts';
import { writerOf } from './writer.ts';
import type { CompactAttribute, TupleDescData } from '../include/access/tupdesc.ts';
import { DatumGetEOHP, EOH_flatten_into, EOH_get_flat_size } from '../backend/utils/adt/expandeddatum.ts';

/** Reads the columns from `at` up to `end`, none of which is null, out of the bytes at `tp`. `off` and the result are places after `tp`. */
export function deformColumns(m: Mem, tp: number, attrs: CompactAttribute[], values: Arr<Datum>, isnull: Arr<boolean>, at: number, end: number, off: number): number {
  const dv = m.dv;
  for (; at < end; at++) {
    const a = attrs[at], len = a.attlen, align = a.attalignby;
    if (len > 0) {
      off = (off + align - 1) & -align; const o = tp + off; off += len;
      values[at] = !a.attbyval ? new Ptr(m, o) : len === 4 ? dv.getInt32(o, true) : len === 8 ? dv.getBigInt64(o, true) : len === 2 ? dv.getInt16(o, true) : m.i8[o];
    } else {
      // a short header or a string needs no alignment, and the padding in front of others is zero
      if (len !== -1 || (m.u8[tp + off] & 1) === 0) off = (off + align - 1) & -align;
      const p = new Ptr(m, tp + off); off += len === -1 ? VARSIZE_ANY(p) : strlen(p) + 1; values[at] = p;
    }
    isnull[at] = false;
  }
  return off;
}
/** Reads all columns up to `end`; `bits` is where the bitmap of the nulls starts, or -1. */
export function deformAll(m: Mem, tp: number, bits: number, attrs: CompactAttribute[], values: Arr<Datum>, isnull: Arr<boolean>, end: number): number {
  if (bits < 0) return deformColumns(m, tp, attrs, values, isnull, 0, end, 0);
  const first = first_null_attr(new Ptr(m, bits), end), u = m.u8; let off = deformColumns(m, tp, attrs, values, isnull, 0, first, 0);
  for (let i = first; i < end; i++) if ((u[bits + (i >> 3)] & (1 << (i & 7))) === 0) { values[i] = 0; isnull[i] = true; } else off = deformColumns(m, tp, attrs, values, isnull, i, i + 1, off);
  return off;
}

/** Bytes that the columns take in a tuple. */
export function dataSize(tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>): number {
  const attrs = tupleDesc.compact_attrs, n = tupleDesc.natts; let size = 0;
  if (tupleDesc.writer$ !== null && !hasNull(isnull, n)) return tupleDesc.writer$.size(values);
  for (let i = 0; i < n; i++) {
    if (isnull[i]) continue; const a = attrs[i], len = a.attlen;
    if (len > 0) size = pad(size, a.attalignby) + len; else if (len === -1) size = sizeWithVar(size, values[i], a.attalignby, a.attispackable); else size = pad(size, a.attalignby) + strlen(DatumGetPointer(values[i])) + 1;
  }
  return size;
}
/** Sizes may pass 32 bits before somebody looks at them. */
const pad = (n: number, to: number): number => { const r = n % to; return r === 0 ? n : n + to - r; };
/** The size with a value whose length is in its header. */
export function sizeWithVar(size: number, value: Datum, align: number, packable: boolean): number {
  const v: any = DatumGetPointer(value), b = v.$m.u8[v.$o];
  if ((b & 1) === 0) { const all = VARSIZE(v); return packable && (b & 2) === 0 && all - 3 <= 0x7f ? size + all - 3 : pad(size, align) + all; }
  if (b === 1) return VARATT_IS_EXTERNAL_EXPANDED(v) ? pad(size, align) + EOH_get_flat_size(DatumGetEOHP(value)) : size + VARSIZE_ANY(v);
  return size + (b >> 1);
}

const HASNULL = 1, HASVARWIDTH = 2, HASEXTERNAL = 4;
export function putBytes(m: Mem, o: number, v: any, n: number): void {
  if (!(v instanceof Ptr) || v.$m.refs !== null) { copyAs(new Ptr(m, o), 'mem', v, 'any', n); return; }
  const u = m.u8, s = v.$m.u8; let b = v.$o; if (n < 48) for (const e = o + n; o < e; ) u[o++] = s[b++]; else u.set(s.subarray(b, b + n), o);
}
let external = 0;
/** Whether putVar() has met a value that is stored elsewhere since the last call, as a bit of infomask. */
export function wasExternal(): number { const e = external; external = 0; return e; }
/** Writes a value whose length is in its header, and returns where it ends. */
export function putVar(m: Mem, o: number, value: Datum, align: number, packable: boolean): number {
  const p: any = DatumGetPointer(value), b = p.$m.u8[p.$o]; let size: number;
  if ((b & 1) === 0) {
    size = VARSIZE(p);
    if (packable && (b & 2) === 0 && size - 3 <= 0x7f) {
      // convert to a short header, which needs no alignment
      size -= 3; m.u8[o] = (size << 1) | 1; putBytes(m, o + 1, new Ptr(p.$m, p.$o + 4), size - 1); return o + size;
    }
    o = (o + align - 1) & -align;
  } else if (b !== 1) size = b >> 1;
  else if (VARATT_IS_EXTERNAL_EXPANDED(p)) {
    // the flat form of an expanded value is made right here
    const eoh = DatumGetEOHP(value); o = (o + align - 1) & -align; size = EOH_get_flat_size(eoh); EOH_flatten_into(eoh, new Ptr(m, o), size); return o + size;
  } else { external = HASEXTERNAL; size = VARSIZE_ANY(p); }
  putBytes(m, o, p, size); return o + size;
}
/** Loads the data part of a tuple from values and isnull. Also fills the bitmap of the nulls, if there is one, and says in infomask what the tuple holds. */
export function heap_fill_tuple(tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>, data: Ptr, _data_size: number, infomask: Arr<number>, bit: Ptr): void {
  const m = data.$m, u = m.u8, dv = m.dv, attrs = tupleDesc.compact_attrs, n = tupleDesc.natts; const bits = bit === null ? u : bit.$m.u8; let o = data.$o, seen = 0, at = bit === null ? 0 : bit.$o - 1, mask = 128;
  if (bit === null && values !== null && (o & 7) === 0) {
    const writer = writerOf(tupleDesc);
    if (writer !== null) { infomask[0] = (infomask[0] & ~(HASNULL | HASVARWIDTH | HASEXTERNAL)) | writer.fill(m, o, values); return; }
  }
  for (let i = 0; i < n; i++) {
    if (bit !== null) {
      if (mask !== 128) mask <<= 1; else { bits[++at] = 0; mask = 1; }
      if (isnull === null || isnull[i]) { seen |= HASNULL; continue; }
      bits[at] |= mask;
    }
    const a = attrs[i], len = a.attlen, align = a.attalignby, v = values === null ? 0 : values[i];
    if (len === -1) { seen |= HASVARWIDTH; o = putVar(m, o, v, align, a.attispackable); continue; }
    if (len === -2) { seen |= HASVARWIDTH; const p: any = DatumGetPointer(v), size = strlen(p) + 1; putBytes(m, o, p, size); o += size; continue; }
    o = (o + align - 1) & -align;
    if (!a.attbyval) putBytes(m, o, DatumGetPointer(v), len); else if (len === 4) dv.setInt32(o, v, true); else if (len === 8) storeDatum8(m, o, v); else if (len === 2) dv.setInt16(o, v, true); else m.i8[o] = v;
    o += len;
  }
  infomask[0] = (infomask[0] & ~(HASNULL | HASVARWIDTH | HASEXTERNAL)) | seen | wasExternal();
}

const MINIMAL_HEADER = 15, MINIMAL_OFFSET = 8;
/** Where the data of a minimal tuple starts. */
export function minimalStart(natts: number, isnull: Arr<boolean>): number {
  return hasNull(isnull, natts) ? (MINIMAL_HEADER + ((natts + 7) >> 3) + 7) & -8 : 16;
}
/** Makes a minimal tuple of `len` bytes at a place that holds zeros. */
export function formMinimal(m: Mem, o: number, tupleDesc: TupleDescData, values: Arr<Datum>, isnull: Arr<boolean>, start: number, len: number): void {
  const dv = m.dv, mask = [0];
  dv.setUint32(o, len, true); dv.setUint16(o + 10, tupleDesc.natts, true); m.u8[o + 14] = start + MINIMAL_OFFSET;
  heap_fill_tuple(tupleDesc, values, isnull, new Ptr(m, o + start), len - start, mask, start > 16 || hasNull(isnull, tupleDesc.natts) ? new Ptr(m, o + MINIMAL_HEADER) : null!);
  dv.setUint16(o + 12, mask[0], true);
}
function hasNull(isnull: Arr<boolean>, n: number): boolean { for (let i = 0; i < n; i++) if (isnull[i]) return true; return false; }
