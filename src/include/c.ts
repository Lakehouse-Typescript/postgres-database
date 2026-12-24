import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, elemAt, reserve, reserved, setArr } from '../runtime/c.ts';
import type { Oid } from './postgres_ext.ts';

export const HIGHBIT = 128;
export const VARHDRSZ = 4;
export const PG_INT32_MAX = 2147483647;
export const PG_INT32_MIN = -2147483648;
export const PG_INT16_MAX = 32767;
export const InvalidCommandId = 4294967295;
export const FirstCommandId = 0;
export const PG_BINARY = 0;
export const PG_INT64_MAX = 9223372036854775807n;
export const InvalidOid8 = 0;
export const OID8_MAX = 18446744073709551615;
export const PG_UINT32_MAX = 4294967295;
export const TopSubTransactionId = 1;
export const InvalidSubTransactionId = 0;
export const PG_UINT64_MAX = 18446744073709551615;
export const ESCAPE_STRING_SYNTAX = 69;
export const STATUS_OK = 0;
export const PG_UINT16_MAX = 65535;
export const STATUS_EOF = -2;
export const STATUS_ERROR = -1;
export type uint32 = number;
export type int64 = bigint;
export type Size = number;
export type uint16 = number;
export type uint8 = number;
export type uint64 = bigint;
export type int16 = number;
export type int32 = number;
export type SubTransactionId = number;
export type TransactionId = number;
export type CommandId = number;
export type RegProcedure = number;
export type regproc = number;
export type float4 = number;
export type MultiXactId = number;
export type Index = number;
export type float8 = number;
export type int8 = number;
export type Oid8 = bigint;
export type MultiXactOffset = number;
export type LocalTransactionId = number;
export type pg_funcptr_t = () => void;
export type int128 = bigint;
export type Offset = number;
export type uint128 = bigint;



/**
 * Specialized array types.  These are physically laid out just the same
 * as regular arrays (so that the regular array subscripting code works
 * with them).  They exist as distinct types mostly for historical reasons:
 * they have nonstandard I/O behavior which we don't want to change for fear
 * of breaking applications that look at the system catalogs.  There is also
 * an implementation issue for oidvector: it's part of the primary key for
 * pg_proc, and we can't use the normal btree array support routines for that
 * without circularity.
 */
export class int2vector extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** these fields must match ArrayType! */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** always 1 for int2vector */
  get ndim(): number { return this.$m.getI32(this.$o + 4); }
  set ndim(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** always 0 for int2vector */
  get dataoffset(): number { return this.$m.getI32(this.$o + 8); }
  set dataoffset(v: number) { this.$m.setI32(this.$o + 8, v); }
  get elemtype(): Oid { return this.$m.getU32(this.$o + 12); }
  set elemtype(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get dim1(): number { return this.$m.getI32(this.$o + 16); }
  set dim1(v: number) { this.$m.setI32(this.$o + 16, v); }
  get lbound1(): number { return this.$m.getI32(this.$o + 20); }
  set lbound1(v: number) { this.$m.setI32(this.$o + 20, v); }
  values$at(i: number): number { return this.$m.getI16(this.$o + 24 + i * 2); }
  values$put(i: number, v: number): number { this.$m.setI16(this.$o + 24 + i * 2, v); return v; }
  get values(): Arr<number> { return arrIn(this.$m, this.$o + 24, "i16", -1) as any; }
  set values(v: Arr<number>) { setArr(this.values, v, -1); }
  static of(p: any): int2vector { return p === null || p.constructor === int2vector ? p : p.$m !== undefined ? new int2vector(p.$m, p.$o) : asView(int2vector, p); }
  static at(p: Ptr, i: number): int2vector { return new int2vector(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): int2vector { return new int2vector(p.$m, p.$o + n); }
  static alloc(n: number = 24): int2vector { const o = reserve(n); return new int2vector(reserved, o); }
  static palloc(n: number = 24): int2vector { const o = allocator.take(allocator.current(), n); return new int2vector(reserved, o); }
  static $size = 24;
}

export class oidvector extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** these fields must match ArrayType! */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** always 1 for oidvector */
  get ndim(): number { return this.$m.getI32(this.$o + 4); }
  set ndim(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** always 0 for oidvector */
  get dataoffset(): number { return this.$m.getI32(this.$o + 8); }
  set dataoffset(v: number) { this.$m.setI32(this.$o + 8, v); }
  get elemtype(): Oid { return this.$m.getU32(this.$o + 12); }
  set elemtype(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  get dim1(): number { return this.$m.getI32(this.$o + 16); }
  set dim1(v: number) { this.$m.setI32(this.$o + 16, v); }
  get lbound1(): number { return this.$m.getI32(this.$o + 20); }
  set lbound1(v: number) { this.$m.setI32(this.$o + 20, v); }
  values$at(i: number): Oid { return this.$m.getU32(this.$o + 24 + i * 4); }
  values$put(i: number, v: Oid): Oid { this.$m.setU32(this.$o + 24 + i * 4, v); return v; }
  get values(): Arr<Oid> { return arrIn(this.$m, this.$o + 24, "u32", -1) as any; }
  set values(v: Arr<Oid>) { setArr(this.values, v, -1); }
  static of(p: any): oidvector { return p === null || p.constructor === oidvector ? p : p.$m !== undefined ? new oidvector(p.$m, p.$o) : asView(oidvector, p); }
  static at(p: Ptr, i: number): oidvector { return new oidvector(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): oidvector { return new oidvector(p.$m, p.$o + n); }
  static alloc(n: number = 24): oidvector { const o = reserve(n); return new oidvector(reserved, o); }
  static palloc(n: number = 24): oidvector { const o = allocator.take(allocator.current(), n); return new oidvector(reserved, o); }
  static $size = 24;
}

/**
 * Representation of a Name: effectively just a C string, but null-padded to
 * exactly NAMEDATALEN bytes.  The use of a struct is historical.
 */
export class NameData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 64); }
  static of(p: any): NameData { return p === null || p.constructor === NameData ? p : p.$m !== undefined ? new NameData(p.$m, p.$o) : asView(NameData, p); }
  static at(p: Ptr, i: number): NameData { return new NameData(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): NameData { return new NameData(p.$m, p.$o + n); }
  static alloc(n: number = 64): NameData { const o = reserve(n); return new NameData(reserved, o); }
  static palloc(n: number = 64): NameData { const o = allocator.take(allocator.current(), n); return new NameData(reserved, o); }
  static $size = 64;
}

/**
 * Use this, not "char buf[BLCKSZ]", to declare a field or local variable
 * holding a page buffer, if that page might be accessed as a page.  Otherwise
 * the variable might be under-aligned, causing problems on alignment-picky
 * hardware.
 */
export class PGAlignedBlock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 8192); }
  static of(p: any): PGAlignedBlock { return p === null || p.constructor === PGAlignedBlock ? p : p.$m !== undefined ? new PGAlignedBlock(p.$m, p.$o) : asView(PGAlignedBlock, p); }
  static at(p: Ptr, i: number): PGAlignedBlock { return new PGAlignedBlock(p.$m, p.$o + i * 8192); }
  static from(p: Ptr, n: number): PGAlignedBlock { return new PGAlignedBlock(p.$m, p.$o + n); }
  static alloc(n: number = 8192): PGAlignedBlock { const o = reserve(n); return new PGAlignedBlock(reserved, o); }
  static palloc(n: number = 8192): PGAlignedBlock { const o = allocator.take(allocator.current(), n); return new PGAlignedBlock(reserved, o); }
  static $size = 8192;
}

/**
 * Use this to declare a field or local variable holding a page buffer, if that
 * page might be accessed as a page or passed to an SMgr I/O function.  If
 * allocating using the MemoryContext API, the aligned allocation functions
 * should be used with PG_IO_ALIGN_SIZE.  This alignment may be more efficient
 * for I/O in general, but may be strictly required on some platforms when
 * using direct I/O.
 */
export class PGIOAlignedBlock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 8192); }
  static of(p: any): PGIOAlignedBlock { return p === null || p.constructor === PGIOAlignedBlock ? p : p.$m !== undefined ? new PGIOAlignedBlock(p.$m, p.$o) : asView(PGIOAlignedBlock, p); }
  static at(p: Ptr, i: number): PGIOAlignedBlock { return new PGIOAlignedBlock(p.$m, p.$o + i * 8192); }
  static from(p: Ptr, n: number): PGIOAlignedBlock { return new PGIOAlignedBlock(p.$m, p.$o + n); }
  static alloc(n: number = 8192): PGIOAlignedBlock { const o = reserve(n); return new PGIOAlignedBlock(reserved, o); }
  static palloc(n: number = 8192): PGIOAlignedBlock { const o = allocator.take(allocator.current(), n); return new PGIOAlignedBlock(reserved, o); }
  static $size = 8192;
}

/** Same, but for an XLOG_BLCKSZ-sized buffer */
export class PGAlignedXLogBlock extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 8192); }
  static of(p: any): PGAlignedXLogBlock { return p === null || p.constructor === PGAlignedXLogBlock ? p : p.$m !== undefined ? new PGAlignedXLogBlock(p.$m, p.$o) : asView(PGAlignedXLogBlock, p); }
  static at(p: Ptr, i: number): PGAlignedXLogBlock { return new PGAlignedXLogBlock(p.$m, p.$o + i * 8192); }
  static from(p: Ptr, n: number): PGAlignedXLogBlock { return new PGAlignedXLogBlock(p.$m, p.$o + n); }
  static alloc(n: number = 8192): PGAlignedXLogBlock { const o = reserve(n); return new PGAlignedXLogBlock(reserved, o); }
  static palloc(n: number = 8192): PGAlignedXLogBlock { const o = allocator.take(allocator.current(), n); return new PGAlignedXLogBlock(reserved, o); }
  static $size = 8192;
}

export class pg_signal_info extends Struct {
  /** pid of sending process or 0 if unknown */
  pid: number = 0;
  uid: number = 0;
  $copy(s: any): void { this.pid = s.pid; this.uid = s.uid; }
  $clear(): void { this.pid = 0; this.uid = 0; }
  static at(p: pg_signal_info, i: number): pg_signal_info { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pid", 0, "u32", 0], ["uid", 4, "u32", 0]];
}
