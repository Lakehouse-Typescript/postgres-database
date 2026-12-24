import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';
import type { AttrNumber } from './attnum.ts';
import type { BrinDesc } from './brin_internal.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { BlockNumber } from '../storage/block.ts';

export const SizeOfBrinTuple = 5;
export const BRIN_NULLS_MASK = 128;
export const BRIN_PLACEHOLDER_MASK = 64;
export const BRIN_EMPTY_RANGE_MASK = 32;
export type brin_serialize_callback_type = (a0: BrinDesc, a1: Datum, a2: Arr<Datum>) => void;

/**
 * A BRIN index stores one index tuple per page range.  Each index tuple
 * has one BrinValues struct for each indexed column; in turn, each BrinValues
 * has (besides the null flags) an array of Datum whose size is determined by
 * the opclass.
 */
export class BrinValues extends Struct {
  /** index attribute number */
  bv_attno: AttrNumber = 0;
  /** are there any nulls in the page range? */
  bv_hasnulls: boolean = false;
  /** are all values nulls in the page range? */
  bv_allnulls: boolean = false;
  /** current accumulated values */
  bv_values: Arr<Datum> = null;
  /** expanded accumulated values */
  bv_mem_value: Datum = 0;
  bv_context: MemoryContextData = null;
  bv_serialize: brin_serialize_callback_type = null;
  $copy(s: any): void { this.bv_attno = s.bv_attno; this.bv_hasnulls = s.bv_hasnulls; this.bv_allnulls = s.bv_allnulls; this.bv_values = s.bv_values; this.bv_mem_value = s.bv_mem_value; this.bv_context = s.bv_context; this.bv_serialize = s.bv_serialize; }
  $clear(): void { this.bv_attno = 0; this.bv_hasnulls = false; this.bv_allnulls = false; this.bv_values = null; this.bv_mem_value = 0; this.bv_context = null; this.bv_serialize = null; }
  static at(p: BrinValues, i: number): BrinValues { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["bv_attno", 0, "i16", 0], ["bv_hasnulls", 2, "bool", 0], ["bv_allnulls", 3, "bool", 0], ["bv_values", 8, "ptr", 0], ["bv_mem_value", 16, "datum", 0], ["bv_context", 24, "ptr", 0], ["bv_serialize", 32, "ptr", 0]];
}

/**
 * This struct is used to represent an in-memory index tuple.  The values can
 * only be meaningfully decoded with an appropriate BrinDesc.
 */
export class BrinMemTuple extends Struct {
  /** this is a placeholder tuple */
  bt_placeholder: boolean = false;
  /** range represents no tuples */
  bt_empty_range: boolean = false;
  /** heap blkno that the tuple is for */
  bt_blkno: BlockNumber = 0;
  /** memcxt holding the bt_columns values */
  bt_context: MemoryContextData = null;
  /** values array */
  bt_values: Arr<Datum> = null;
  /** allnulls array */
  bt_allnulls: Arr<boolean> = null;
  /** hasnulls array */
  bt_hasnulls: Arr<boolean> = null;
  bt_columns: BrinValues[] = null;
  $copy(s: any): void { this.bt_placeholder = s.bt_placeholder; this.bt_empty_range = s.bt_empty_range; this.bt_blkno = s.bt_blkno; this.bt_context = s.bt_context; this.bt_values = s.bt_values; this.bt_allnulls = s.bt_allnulls; this.bt_hasnulls = s.bt_hasnulls; }
  $clear(): void { this.bt_placeholder = false; this.bt_empty_range = false; this.bt_blkno = 0; this.bt_context = null; this.bt_values = null; this.bt_allnulls = null; this.bt_hasnulls = null; }
  static at(p: BrinMemTuple, i: number): BrinMemTuple { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["bt_placeholder", 0, "bool", 0], ["bt_empty_range", 1, "bool", 0], ["bt_blkno", 4, "u32", 0], ["bt_context", 8, "ptr", 0], ["bt_values", 16, "ptr", 0], ["bt_allnulls", 24, "ptr", 0], ["bt_hasnulls", 32, "ptr", 0], ["bt_columns", 40, "obj[]", -1, () => BrinValues]];
}

/**
 * An on-disk BRIN tuple.  This is possibly followed by a nulls bitmask, with
 * room for 2 null bits (two bits for each indexed column); an opclass-defined
 * number of Datum values for each column follow.
 */
export class BrinTuple extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get bt_blkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set bt_blkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get bt_info(): number { return this.$m.getU8(this.$o + 4); }
  set bt_info(v: number) { this.$m.setU8(this.$o + 4, v); }
  static of(p: any): BrinTuple { return p === null || p.constructor === BrinTuple ? p : p.$m !== undefined ? new BrinTuple(p.$m, p.$o) : asView(BrinTuple, p); }
  static at(p: Ptr, i: number): BrinTuple { return new BrinTuple(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): BrinTuple { return new BrinTuple(p.$m, p.$o + n); }
  static alloc(n: number = 8): BrinTuple { const o = reserve(n); return new BrinTuple(reserved, o); }
  static palloc(n: number = 8): BrinTuple { const o = allocator.take(allocator.current(), n); return new BrinTuple(reserved, o); }
  static $size = 8;
}
