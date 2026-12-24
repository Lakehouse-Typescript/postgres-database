import { ItemPointerData } from '../storage/itemptr.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { CommandId, TransactionId } from '../c.ts';
import type { Oid } from '../postgres_ext.ts';

export const MaxHeapTuplesPerPage = 291;
export const HEAP_HASNULL = 1;
export const HEAP_HASVARWIDTH = 2;
export const HEAP_HASEXTERNAL = 4;
export const SizeofMinimalTupleHeader = 15;
export const MINIMAL_TUPLE_OFFSET = 8;
export const HEAP_IS_DATUM = 3072;
export const MaxTupleAttributeNumber = 1664;
export const HEAP_XMAX_INVALID = 2048;
export const HEAP_XMAX_COMMITTED = 1024;
export const SizeofHeapTupleHeader = 23;
export const HEAP_XACT_MASK = 65520;
export const HEAP2_XACT_MASK = 57344;
export const HEAP_XMAX_IS_MULTI = 4096;
export const HEAP_XMAX_LOCK_ONLY = 128;
export const HEAP_XMAX_EXCL_LOCK = 64;
export const HEAP_XMAX_KEYSHR_LOCK = 16;
export const HEAP_KEYS_UPDATED = 8192;
export const HEAP_LOCK_MASK = 80;
export const HEAP_XMAX_BITS = 7376;
export const HEAP_MOVED = 49152;
export const HEAP_UPDATED = 8192;
export const HEAP_XMAX_SHR_LOCK = 80;
export const HEAP_XMIN_FROZEN = 768;
export const HEAP_MOVED_OFF = 16384;
export const HEAP_HOT_UPDATED = 16384;
export const HEAP_COMBOCID = 32;
export const HEAP_XMIN_COMMITTED = 256;
export const HEAP_XMIN_INVALID = 512;
export const HEAP_ONLY_TUPLE = 32768;
export const HEAP_MOVED_IN = 32768;
export const MaxHeapTupleSize = 8160;
export const MaxHeapAttributeNumber = 1600;
export const HEAP_TUPLE_HAS_MATCH = 32768;
export const MaxAttrSize = 10485760;
export const MINIMAL_TUPLE_DATA_OFFSET = 10;
export const HEAP_HASOID_OLD = 8;
export const MinHeapTupleSize = 24;
export const HEAP_NATTS_MASK = 2047;

/** possible values for composite_type_mismatch */

export type CompositeTypeMismatchOptions = number;
export const COMPOSITE_TYPE_MISMATCH_ERROR: number = 0;
export const COMPOSITE_TYPE_MISMATCH_WARN: number = 1;
export const COMPOSITE_TYPE_MISMATCH_DISABLED: number = 2;

export class HeapTupleFields extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** inserting xact ID */
  get t_xmin(): TransactionId { return this.$m.getU32(this.$o); }
  set t_xmin(v: TransactionId) { this.$m.setU32(this.$o, v); }
  /** deleting or locking xact ID */
  get t_xmax(): TransactionId { return this.$m.getU32(this.$o + 4); }
  set t_xmax(v: TransactionId) { this.$m.setU32(this.$o + 4, v); }
  get t_field3(): HeapTupleFields_t_field3 { return new HeapTupleFields_t_field3(this.$m, this.$o + 8); }
  set t_field3(v: HeapTupleFields_t_field3) { this.t_field3.$set(v); }
  static of(p: any): HeapTupleFields { return p === null || p.constructor === HeapTupleFields ? p : p.$m !== undefined ? new HeapTupleFields(p.$m, p.$o) : asView(HeapTupleFields, p); }
  static at(p: Ptr, i: number): HeapTupleFields { return new HeapTupleFields(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): HeapTupleFields { return new HeapTupleFields(p.$m, p.$o + n); }
  static alloc(n: number = 12): HeapTupleFields { const o = reserve(n); return new HeapTupleFields(reserved, o); }
  static palloc(n: number = 12): HeapTupleFields { const o = allocator.take(allocator.current(), n); return new HeapTupleFields(reserved, o); }
  static $size = 12;
}

export class HeapTupleFields_t_field3 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** inserting or deleting command ID, or both */
  get t_cid(): CommandId { return this.$m.getU32(this.$o); }
  set t_cid(v: CommandId) { this.$m.setU32(this.$o, v); }
  /** old-style VACUUM FULL xact ID */
  get t_xvac(): TransactionId { return this.$m.getU32(this.$o); }
  set t_xvac(v: TransactionId) { this.$m.setU32(this.$o, v); }
  static of(p: any): HeapTupleFields_t_field3 { return p === null || p.constructor === HeapTupleFields_t_field3 ? p : p.$m !== undefined ? new HeapTupleFields_t_field3(p.$m, p.$o) : asView(HeapTupleFields_t_field3, p); }
  static at(p: Ptr, i: number): HeapTupleFields_t_field3 { return new HeapTupleFields_t_field3(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): HeapTupleFields_t_field3 { return new HeapTupleFields_t_field3(p.$m, p.$o + n); }
  static alloc(n: number = 4): HeapTupleFields_t_field3 { const o = reserve(n); return new HeapTupleFields_t_field3(reserved, o); }
  static palloc(n: number = 4): HeapTupleFields_t_field3 { const o = allocator.take(allocator.current(), n); return new HeapTupleFields_t_field3(reserved, o); }
  static $size = 4;
}

export class DatumTupleFields extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get datum_len_(): number { return this.$m.getI32(this.$o); }
  set datum_len_(v: number) { this.$m.setI32(this.$o, v); }
  get datum_typmod(): number { return this.$m.getI32(this.$o + 4); }
  set datum_typmod(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** composite type OID, or RECORDOID */
  get datum_typeid(): Oid { return this.$m.getU32(this.$o + 8); }
  set datum_typeid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  static of(p: any): DatumTupleFields { return p === null || p.constructor === DatumTupleFields ? p : p.$m !== undefined ? new DatumTupleFields(p.$m, p.$o) : asView(DatumTupleFields, p); }
  static at(p: Ptr, i: number): DatumTupleFields { return new DatumTupleFields(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): DatumTupleFields { return new DatumTupleFields(p.$m, p.$o + n); }
  static alloc(n: number = 12): DatumTupleFields { const o = reserve(n); return new DatumTupleFields(reserved, o); }
  static palloc(n: number = 12): DatumTupleFields { const o = allocator.take(allocator.current(), n); return new DatumTupleFields(reserved, o); }
  static $size = 12;
}

export class HeapTupleHeaderData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get t_choice(): HeapTupleHeaderData_t_choice { return new HeapTupleHeaderData_t_choice(this.$m, this.$o); }
  set t_choice(v: HeapTupleHeaderData_t_choice) { this.t_choice.$set(v); }
  get t_ctid(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 12); }
  set t_ctid(v: ItemPointerData) { this.t_ctid.$set(v); }
  /** number of attributes + various flags */
  get t_infomask2(): number { return this.$m.getU16(this.$o + 18); }
  set t_infomask2(v: number) { this.$m.setU16(this.$o + 18, v); }
  /** various flag bits, see below */
  get t_infomask(): number { return this.$m.getU16(this.$o + 20); }
  set t_infomask(v: number) { this.$m.setU16(this.$o + 20, v); }
  /** sizeof header incl. bitmap, padding */
  get t_hoff(): number { return this.$m.getU8(this.$o + 22); }
  set t_hoff(v: number) { this.$m.setU8(this.$o + 22, v); }
  /** bitmap of NULLs */
  t_bits$at(i: number): number { return this.$m.getU8(this.$o + 23 + i); }
  t_bits$put(i: number, v: number): number { this.$m.setU8(this.$o + 23 + i, v); return v; }
  get t_bits(): Ptr { return new Ptr(this.$m, this.$o + 23); }
  set t_bits(v: Ptr) { setArr(this.t_bits, v, -1); }
  static of(p: any): HeapTupleHeaderData { return p === null || p.constructor === HeapTupleHeaderData ? p : p.$m !== undefined ? new HeapTupleHeaderData(p.$m, p.$o) : asView(HeapTupleHeaderData, p); }
  static at(p: Ptr, i: number): HeapTupleHeaderData { return new HeapTupleHeaderData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): HeapTupleHeaderData { return new HeapTupleHeaderData(p.$m, p.$o + n); }
  static alloc(n: number = 24): HeapTupleHeaderData { const o = reserve(n); return new HeapTupleHeaderData(reserved, o); }
  static palloc(n: number = 24): HeapTupleHeaderData { const o = allocator.take(allocator.current(), n); return new HeapTupleHeaderData(reserved, o); }
  static $size = 24;
}

export class HeapTupleHeaderData_t_choice extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get t_heap(): HeapTupleFields { return new HeapTupleFields(this.$m, this.$o); }
  set t_heap(v: HeapTupleFields) { this.t_heap.$set(v); }
  get t_datum(): DatumTupleFields { return new DatumTupleFields(this.$m, this.$o); }
  set t_datum(v: DatumTupleFields) { this.t_datum.$set(v); }
  static of(p: any): HeapTupleHeaderData_t_choice { return p === null || p.constructor === HeapTupleHeaderData_t_choice ? p : p.$m !== undefined ? new HeapTupleHeaderData_t_choice(p.$m, p.$o) : asView(HeapTupleHeaderData_t_choice, p); }
  static at(p: Ptr, i: number): HeapTupleHeaderData_t_choice { return new HeapTupleHeaderData_t_choice(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): HeapTupleHeaderData_t_choice { return new HeapTupleHeaderData_t_choice(p.$m, p.$o + n); }
  static alloc(n: number = 12): HeapTupleHeaderData_t_choice { const o = reserve(n); return new HeapTupleHeaderData_t_choice(reserved, o); }
  static palloc(n: number = 12): HeapTupleHeaderData_t_choice { const o = allocator.take(allocator.current(), n); return new HeapTupleHeaderData_t_choice(reserved, o); }
  static $size = 12;
}

export class MinimalTupleData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** actual length of minimal tuple */
  get t_len(): number { return this.$m.getU32(this.$o); }
  set t_len(v: number) { this.$m.setU32(this.$o, v); }
  mt_padding$at(i: number): number { return this.$m.getI8(this.$o + 4 + i); }
  mt_padding$put(i: number, v: number): number { this.$m.setI8(this.$o + 4 + i, v); return v; }
  get mt_padding(): Ptr { return new Ptr(this.$m, this.$o + 4); }
  set mt_padding(v: Ptr) { setArr(this.mt_padding, v, 6); }
  /** number of attributes + various flags */
  get t_infomask2(): number { return this.$m.getU16(this.$o + 10); }
  set t_infomask2(v: number) { this.$m.setU16(this.$o + 10, v); }
  /** various flag bits, see below */
  get t_infomask(): number { return this.$m.getU16(this.$o + 12); }
  set t_infomask(v: number) { this.$m.setU16(this.$o + 12, v); }
  /** sizeof header incl. bitmap, padding */
  get t_hoff(): number { return this.$m.getU8(this.$o + 14); }
  set t_hoff(v: number) { this.$m.setU8(this.$o + 14, v); }
  /** bitmap of NULLs */
  t_bits$at(i: number): number { return this.$m.getU8(this.$o + 15 + i); }
  t_bits$put(i: number, v: number): number { this.$m.setU8(this.$o + 15 + i, v); return v; }
  get t_bits(): Ptr { return new Ptr(this.$m, this.$o + 15); }
  set t_bits(v: Ptr) { setArr(this.t_bits, v, -1); }
  static of(p: any): MinimalTupleData { return p === null || p.constructor === MinimalTupleData ? p : p.$m !== undefined ? new MinimalTupleData(p.$m, p.$o) : asView(MinimalTupleData, p); }
  static at(p: Ptr, i: number): MinimalTupleData { return new MinimalTupleData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): MinimalTupleData { return new MinimalTupleData(p.$m, p.$o + n); }
  static alloc(n: number = 16): MinimalTupleData { const o = reserve(n); return new MinimalTupleData(reserved, o); }
  static palloc(n: number = 16): MinimalTupleData { const o = allocator.take(allocator.current(), n); return new MinimalTupleData(reserved, o); }
  static $size = 16;
}
