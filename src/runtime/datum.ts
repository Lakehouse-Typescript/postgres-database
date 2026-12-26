// Fast versions of the small functions that run for every value and column:
// Datum conversions, varlena headers and tuple access.
//
// A Datum here is a plain JavaScript value:
//   types up to 4 bytes      signed 32-bit number (bool is 0 or 1)
//   int8, timestamp, money   bigint
//   float8                   number, or bigint bits when read from a tuple
//   everything else          the pointer itself; a null pointer is 0
import { Mem, Ptr, newBytes, memcpy, storeObj, datumPtr, storeDatum8, asView, rawOf, type Datum, type Arr } from './c.ts';
import { NameData } from '../include/c.ts';
import { elog } from './error.ts';
import { strlen } from './libc.ts';
import { FunctionCallInfoBaseData } from '../include/fmgr.ts';
import { NullableDatum } from '../include/postgres.ts';

const buf = new ArrayBuffer(8);
const f32 = new Float32Array(buf), i32 = new Int32Array(buf), f64 = new Float64Array(buf), i64 = new BigInt64Array(buf);

/** Room for a call with n arguments. */
export function callInfo(n: number): FunctionCallInfoBaseData {
  const f = new FunctionCallInfoBaseData(), a: any[] = new Array(n); for (let i = 0; i < n; i++) { const v = new NullableDatum(); v.$arr = a as any; v.$idx = i; a[i] = v; } f.args = a; return f;
}
let info1: FunctionCallInfoBaseData | null = null, info2: FunctionCallInfoBaseData | null = null;
/** The call data of functions with one and two arguments goes from one call to the next. A call inside a call makes its own. */
export function lendInfo1(): FunctionCallInfoBaseData { const f = info1; if (f === null) return callInfo(1); info1 = null; return f; }
export function lendInfo2(): FunctionCallInfoBaseData { const f = info2; if (f === null) return callInfo(2); info2 = null; return f; }
export function giveInfo1(f: FunctionCallInfoBaseData): void { info1 = f; }
export function giveInfo2(f: FunctionCallInfoBaseData): void { info2 = f; }
export function DatumGetBool(X: Datum): boolean { return X !== 0 && X !== 0n && X !== null; }
export function BoolGetDatum(X: boolean): Datum { return X ? 1 : 0; }
export function DatumGetChar(X: Datum): number { return (X << 24) >> 24; }
export function CharGetDatum(X: number): Datum { return (X << 24) >> 24; }
export function DatumGetUInt8(X: Datum): number { return X & 0xff; }
export function UInt8GetDatum(X: number): Datum { return (X << 24) >> 24; }
export function DatumGetInt16(X: Datum): number { return (X << 16) >> 16; }
export function Int16GetDatum(X: number): Datum { return X; }
export function DatumGetUInt16(X: Datum): number { return X & 0xffff; }
export function UInt16GetDatum(X: number): Datum { return (X << 16) >> 16; }
export function DatumGetInt32(X: Datum): number { return typeof X === 'bigint' ? Number(BigInt.asIntN(32, X)) : X | 0; }
export function Int32GetDatum(X: number): Datum { return X | 0; }
export function DatumGetUInt32(X: Datum): number { return typeof X === 'bigint' ? Number(BigInt.asUintN(32, X)) : X >>> 0; }
export function UInt32GetDatum(X: number): Datum { return X | 0; }
export function DatumGetObjectId(X: Datum): number { return X >>> 0; }
export function ObjectIdGetDatum(X: number): Datum { return X | 0; }
export function DatumGetTransactionId(X: Datum): number { return X >>> 0; }
export function TransactionIdGetDatum(X: number): Datum { return X | 0; }
export function MultiXactIdGetDatum(X: number): Datum { return X | 0; }
export function DatumGetCommandId(X: Datum): number { return X >>> 0; }
export function CommandIdGetDatum(X: number): Datum { return X | 0; }
export const DatumGetPointer = datumPtr as (X: Datum) => any;
export const DatumGetCString = datumPtr as (X: Datum) => Ptr;
export function CStringGetDatum(X: Ptr): Datum { return X ?? 0; }
export function DatumGetName(X: Datum): NameData { return asView(NameData, datumPtr(X)); }
export function NameGetDatum(X: NameData): Datum { return X ?? 0; }
export function DatumGetInt64(X: Datum): bigint { return typeof X === 'bigint' ? X : BigInt(X); }
export function Int64GetDatum(X: bigint): Datum { return X; }
export function DatumGetUInt64(X: Datum): bigint { return BigInt.asUintN(64, typeof X === 'bigint' ? X : BigInt(X)); }
export function UInt64GetDatum(X: bigint): Datum { return BigInt.asIntN(64, X); }
export function DatumGetObjectId8(X: Datum): bigint { return DatumGetUInt64(X); }
export function ObjectId8GetDatum(X: bigint): Datum { return BigInt.asIntN(64, X); }
export function DatumGetFloat4(X: Datum): number { i32[0] = X; return f32[0]; }
export function Float4GetDatum(X: number): Datum { f32[0] = X; return i32[0]; }
export function DatumGetFloat8(X: Datum): number { if (typeof X === 'number') return X; i64[0] = X; return f64[0]; }
export function Float8GetDatum(X: number): Datum { return X; }
/** An 8-byte value as its bits, whichever way it is held. */
export function datumBits(X: Datum): bigint { if (typeof X === 'bigint') return X; f64[0] = X; return i64[0]; }
/** Same by-value Datum, bit for bit. */
export function sameDatum(a: Datum, b: Datum, len: number): boolean { return a === b ? a !== 0 || len < 8 || Object.is(a, b) : len === 8 && typeof a !== 'object' && typeof b !== 'object' && datumBits(a) === datumBits(b); }

const eightBytes = (d: Datum): bigint => BigInt.asUintN(64, Number.isInteger(d) ? BigInt(d) : datumBits(d));
/** Which of two by-value Datums is larger, with their eight bytes taken as an unsigned number. */
export function datumOrder(a: Datum, b: Datum): number { const x = eightBytes(a), y = eightBytes(b); return x < y ? -1 : x > y ? 1 : 0; }

/** A by-value Datum just as it is, for sorts that go through a file: a mark for its kind and eight bytes. */
export function packDatum(d: Datum): Ptr { const p = newBytes(9); if (typeof d === 'bigint') { p.$m.u8[p.$o] = 1; p.$m.setI64(p.$o + 1, d); } else { p.$m.u8[p.$o] = 0; p.$m.setF64(p.$o + 1, d); } return p; }
export function unpackDatum(p: Ptr): Datum { return p.$m.u8[p.$o] === 1 ? p.$m.getI64(p.$o + 1) : p.$m.getF64(p.$o + 1); }

// ---------------------------------------------------------------- by-value Datums as bytes

/** Write a by-value Datum of the given type length as eight bytes. */
export function putDatum8(p: Ptr, v: Datum, typlen: number): Ptr { if (typlen === 8) storeDatum8(p.$m, p.$o, v); else p.$m.setI64(p.$o, BigInt(DatumGetInt32(v))); return p; }
/** Read it back. */
export function getDatum8(p: Ptr, typlen: number): Datum { const b = p.$m.getI64(p.$o); return typlen === 8 ? b : typlen === 1 ? Number(BigInt.asIntN(8, b)) : typlen === 2 ? Number(BigInt.asIntN(16, b)) : Number(BigInt.asIntN(32, b)); }
export function datumBytes(v: Datum, typlen: number): Ptr { return putDatum8(newBytes(8), v, typlen); }
export function datumArrayBytes(a: Arr<Datum>, n: number, typlen: number): Ptr { const p = newBytes(n * 8); for (let i = 0; i < n; i++) putDatum8(p.$add(i * 8), a[i] ?? 0, typlen); return p; }
export function datumArrayFrom(a: Arr<Datum>, p: Ptr, n: number, typlen: number): void { for (let i = 0; i < n; i++) a[i] = getDatum8(p.$add(i * 8), typlen); }

/** The first six bytes as a number: the short form of a sort key, quick to compare. */
export function shortKey(p: Ptr): number { const u = p.$m.u8, o = p.$o; return (u[o] * 0x1000000 + (u[o + 1] << 16) + (u[o + 2] << 8) + u[o + 3]) * 0x10000 + (u[o + 4] << 8) + u[o + 5]; }
/** The same for a network: family, network, netmask size and as much of the host part as fits, five more bits as a fraction. */
export function networkShortKey(family4: boolean, addr: Ptr, bits: number): number {
  const word = (i: number) => (((addr.$m.u8[addr.$o + i] << 24) | (addr.$m.u8[addr.$o + i + 1] << 16) | (addr.$m.u8[addr.$o + i + 2] << 8) | addr.$m.u8[addr.$o + i + 3]) >>> 0);
  if (family4) { const a = word(0), mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0; const host = (a & ~mask) >>> 0; return (((a & mask) >>> 0) * 0x100000 + bits * 0x4000 + (32 - bits > 14 ? host >>> (32 - bits - 14) : host)) / 32; }
  let hi = word(0), lo = word(4); if (bits < 32) { hi = bits === 0 ? 0 : (hi & (0xffffffff << (32 - bits))) >>> 0; lo = 0; } else if (bits < 64) lo = bits === 32 ? 0 : (lo & (0xffffffff << (64 - bits))) >>> 0;
  return (2 ** 52 + hi * 0x80000 + (lo >>> 13)) / 32;
}
/** The two halves of such a key mixed, for counting distinct ones. */
export function keyHash(k: number): number { return ((k >>> 0) ^ Math.floor(k / 0x100000000)) >>> 0; }

/** A heap tuple as one block: its description, then its bytes. */
export function tupleBytes(t: any): Ptr { const p = newBytes(24 + t.t_len); storeObj(p, t, 24); memcpy(p.$add(24), t.t_data, t.t_len); return p; }

// ---------------------------------------------------------------- varlena headers

export function VARTAG_IS_EXPANDED(tag: number): boolean { return (tag & ~1) === 2; }
export function VARTAG_SIZE(tag: number): number { return tag === 1 || (tag & ~1) === 2 ? 8 : tag === 18 ? 16 : 0; }
export function VARSIZE(p: any): number { return (p.$m.dv.getUint32(p.$o, true) >>> 2) & 0x3fffffff; }
export function VARDATA(p: any): Ptr { return new Ptr(p.$m, p.$o + 4); }
export function VARSIZE_SHORT(p: any): number { return p.$m.u8[p.$o] >> 1; }
export function VARDATA_SHORT(p: any): Ptr { return new Ptr(p.$m, p.$o + 1); }
export function VARTAG_EXTERNAL(p: any): number { return p.$m.u8[p.$o + 1]; }
export function VARSIZE_EXTERNAL(p: any): number { return 2 + VARTAG_SIZE(p.$m.u8[p.$o + 1]); }
export function VARDATA_EXTERNAL(p: any): Ptr { return new Ptr(p.$m, p.$o + 2); }
export function VARATT_IS_COMPRESSED(p: any): boolean { return (p.$m.u8[p.$o] & 3) === 2; }
export function VARATT_IS_EXTERNAL(p: any): boolean { return p.$m.u8[p.$o] === 1; }
export function VARATT_IS_EXTERNAL_ONDISK(p: any): boolean { return p.$m.u8[p.$o] === 1 && p.$m.u8[p.$o + 1] === 18; }
export function VARATT_IS_EXTERNAL_INDIRECT(p: any): boolean { return p.$m.u8[p.$o] === 1 && p.$m.u8[p.$o + 1] === 1; }
export function VARATT_IS_EXTERNAL_EXPANDED_RO(p: any): boolean { return p.$m.u8[p.$o] === 1 && p.$m.u8[p.$o + 1] === 2; }
export function VARATT_IS_EXTERNAL_EXPANDED_RW(p: any): boolean { return p.$m.u8[p.$o] === 1 && p.$m.u8[p.$o + 1] === 3; }
export function VARATT_IS_EXTERNAL_EXPANDED(p: any): boolean { return p.$m.u8[p.$o] === 1 && (p.$m.u8[p.$o + 1] & ~1) === 2; }
export function VARATT_IS_EXTERNAL_NON_EXPANDED(p: any): boolean { return p.$m.u8[p.$o] === 1 && (p.$m.u8[p.$o + 1] & ~1) !== 2; }
export function VARATT_IS_SHORT(p: any): boolean { return (p.$m.u8[p.$o] & 1) === 1; }
export function VARATT_IS_EXTENDED(p: any): boolean { return (p.$m.u8[p.$o] & 3) !== 0; }
export function VARATT_CAN_MAKE_SHORT(p: any): boolean { return (p.$m.u8[p.$o] & 3) === 0 && VARSIZE(p) - 3 <= 0x7f; }
export function VARATT_CONVERTED_SHORT_SIZE(p: any): number { return VARSIZE(p) - 3; }
export function SET_VARSIZE(p: any, len: number): void { p.$m.dv.setUint32(p.$o, len << 2, true); }
export function SET_VARSIZE_SHORT(p: any, len: number): void { p.$m.u8[p.$o] = (len << 1) | 1; }
export function SET_VARSIZE_COMPRESSED(p: any, len: number): void { p.$m.dv.setUint32(p.$o, (len << 2) | 2, true); }
export function SET_VARTAG_EXTERNAL(p: any, tag: number): void { p.$m.u8[p.$o] = 1; p.$m.u8[p.$o + 1] = tag; }
export function VARSIZE_ANY(p: any): number { const m: Mem = p.$m, o = p.$o, b = m.u8[o]; return b === 1 ? 2 + VARTAG_SIZE(m.u8[o + 1]) : (b & 1) === 1 ? b >> 1 : (m.dv.getUint32(o, true) >>> 2) & 0x3fffffff; }
export function VARSIZE_ANY_EXHDR(p: any): number { const m: Mem = p.$m, o = p.$o, b = m.u8[o]; return b === 1 ? VARTAG_SIZE(m.u8[o + 1]) : (b & 1) === 1 ? (b >> 1) - 1 : ((m.dv.getUint32(o, true) >>> 2) & 0x3fffffff) - 4; }
export function VARDATA_ANY(p: any): Ptr { return new Ptr(p.$m, p.$o + ((p.$m.u8[p.$o] & 1) === 1 ? 1 : 4)); }

/** Byte equality for uncompressed, inline values. A short header on one side
 * and a four-byte header on the other can describe the same payload. */
export function inlineEqual(a: Ptr, b: Ptr): boolean | null {
  if (VARATT_IS_EXTERNAL(a) || VARATT_IS_EXTERNAL(b) || VARATT_IS_COMPRESSED(a) || VARATT_IS_COMPRESSED(b)) return null;
  const n = VARSIZE_ANY_EXHDR(a);
  if (n !== VARSIZE_ANY_EXHDR(b)) return false;
  const u = a.$m.u8, v = b.$m.u8;
  let i = a.$o + (VARATT_IS_SHORT(a) ? 1 : 4), j = b.$o + (VARATT_IS_SHORT(b) ? 1 : 4);
  for (const end = i + n; i < end; i++, j++) if (u[i] !== v[j]) return false;
  return true;
}

// ---------------------------------------------------------------- tuples

export function att_isnull(att: number, bits: Ptr): boolean { return (bits.$m.u8[bits.$o + (att >> 3)] & (1 << (att & 7))) === 0; }
export function populate_isnull_array(bits: Ptr, natts: number, isnull: Arr<boolean>): void { const u = bits.$m.u8, o = bits.$o; for (let i = 0; i < natts; i++) isnull[i] = (u[o + (i >> 3)] & (1 << (i & 7))) === 0; }
export function first_null_attr(bits: Ptr, natts: number): number { const u = bits.$m.u8, o = bits.$o; for (let i = 0; i < natts; i++) if ((u[o + (i >> 3)] & (1 << (i & 7))) === 0) return i; return natts; }

function valueAt(m: Mem, o: number, attlen: number): Datum { switch (attlen) { case 4: return m.dv.getInt32(o, true); case 2: return m.dv.getInt16(o, true); case 1: return m.i8[o]; default: return m.dv.getBigInt64(o, true); } }
export function fetch_att(T: any, attbyval: boolean, attlen: number): Datum { if (!attbyval) return T; if (attlen !== 4 && attlen !== 8 && attlen !== 2 && attlen !== 1) throw elog(21)!('unsupported byval length: %d', attlen); return valueAt(T.$m, T.$o, attlen); }
export function fetch_att_noerr(T: any, attbyval: boolean, attlen: number): Datum { return attbyval ? valueAt(T.$m, T.$o, attlen) : T; }
export function align_fetch_then_add(tup: Ptr, off: Arr<number>, attbyval: boolean, attlen: number, align: number): Datum {
  const m = tup.$m; let o = off[0];
  if (attlen > 0) { o = (o + align - 1) & -align; off[0] = o + attlen; return attbyval ? valueAt(m, tup.$o + o, attlen) : new Ptr(m, tup.$o + o); }
  if (attlen === -1) { if ((m.u8[tup.$o + o] & 1) === 0) o = (o + align - 1) & -align; const p = new Ptr(m, tup.$o + o); off[0] = o + VARSIZE_ANY(p); return p; }
  o = (o + align - 1) & -align; const p = new Ptr(m, tup.$o + o); off[0] = o + strlen(p) + 1; return p;
}
export function store_att_byval(T: any, d: Datum, attlen: number): void {
  const m: Mem = T.$m, o = T.$o;
  switch (attlen) { case 1: m.i8[o] = d; break; case 2: m.dv.setInt16(o, d, true); break; case 4: m.dv.setInt32(o, d, true); break; case 8: storeDatum8(m, o, d); break; default: throw elog(21)!('unsupported byval length: %d', attlen); }
}

const keyHalves = new Uint32Array(2), keyBig = new BigInt64Array(keyHalves.buffer);
/** A sort key as two halves [low, high] that compare as unsigned numbers. Kinds: 0 signed 64-bit, 1 signed 32-bit, 2 unsigned (numbers are the first six bytes of a key). */
export function sortBytes(kind: number, d: Datum): Uint32Array {
  if (typeof d === 'bigint') { keyBig[0] = d; if (kind === 0) keyHalves[1] ^= 0x80000000; else if (kind === 1) { keyHalves[0] ^= 0x80000000; keyHalves[1] = 0; } }
  else if (kind === 1) { keyHalves[0] = d ^ 0x80000000; keyHalves[1] = 0; }
  else if (kind === 0) { keyBig[0] = BigInt(d); keyHalves[1] ^= 0x80000000; }
  else { keyHalves[1] = Math.floor(d / 0x10000); keyHalves[0] = (d % 0x10000) * 0x10000; }
  return keyHalves;
}

/** Is this a place inside the given stretch of memory? */
export function liesWithin(x: any, from: Ptr | null, to: Ptr | null): boolean { if (x === null || from === null) return false; const p = x instanceof Ptr ? x : rawOf(x); return p.$m === from.$m && p.$o >= from.$o && p.$o < to!.$o; }

/** Expanded objects have a class, flat values are bytes. */
export const isExpandedHeader = (p: any): boolean => p !== null && !(p instanceof Ptr);
