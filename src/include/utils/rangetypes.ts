import { Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, reserve, reserved } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const RANGE_LB_INF = 8;
export const RANGE_LB_INC = 2;
export const RANGE_UB_INF = 16;
export const RANGE_UB_INC = 4;
export const RANGE_EMPTY = 1;
export const RANGE_CONTAIN_EMPTY = 128;
export const RANGESTRAT_BEFORE = 1;
export const RANGESTRAT_OVERLEFT = 2;
export const RANGESTRAT_OVERLAPS = 3;
export const RANGESTRAT_OVERRIGHT = 4;
export const RANGESTRAT_AFTER = 5;
export const RANGESTRAT_ADJACENT = 6;
export const RANGESTRAT_CONTAINS = 7;
export const RANGESTRAT_CONTAINED_BY = 8;
export const RANGESTRAT_EQ = 18;
export const RANGESTRAT_CONTAINS_ELEM = 16;

/**
 * Ranges are varlena objects, so must meet the varlena convention that
 * the first int32 of the object contains the total object size in bytes.
 * Be sure to use VARSIZE() and SET_VARSIZE() to access it, though!
 */
export class RangeType extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** range type's own OID */
  get rangetypid(): Oid { return this.$m.getU32(this.$o + 4); }
  set rangetypid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): RangeType { return p === null || p.constructor === RangeType ? p : p.$m !== undefined ? new RangeType(p.$m, p.$o) : asView(RangeType, p); }
  static at(p: Ptr, i: number): RangeType { return new RangeType(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): RangeType { return new RangeType(p.$m, p.$o + n); }
  static alloc(n: number = 8): RangeType { const o = reserve(n); return new RangeType(reserved, o); }
  static palloc(n: number = 8): RangeType { const o = allocator.take(allocator.current(), n); return new RangeType(reserved, o); }
  static $size = 8;
}

/** Internal representation of either bound of a range (not what's on disk) */
export class RangeBound extends Struct {
  /** the bound value, if any */
  val$v: Datum = 0;
  val$p: Arr<Datum> = null;
  get val(): Datum { const p = this.val$p; return p === null ? this.val$v : p[0]; }
  set val(v: Datum) { const p = this.val$p; if (p === null) this.val$v = v; else p[0] = v; }
  get val$(): Arr<Datum> { return (this.val$p ??= fieldBox(this.val$v, "datum")); }
  /** bound is +/- infinity */
  infinite: boolean = false;
  /** bound is inclusive (vs exclusive) */
  inclusive: boolean = false;
  /** this is the lower (vs upper) bound */
  lower: boolean = false;
  $copy(s: any): void { this.val = s.val; this.infinite = s.infinite; this.inclusive = s.inclusive; this.lower = s.lower; }
  $clear(): void { this.val = 0; this.infinite = false; this.inclusive = false; this.lower = false; }
  static at(p: RangeBound, i: number): RangeBound { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["val", 0, "datum", 0], ["infinite", 8, "bool", 0], ["inclusive", 9, "bool", 0], ["lower", 10, "bool", 0]];
}
