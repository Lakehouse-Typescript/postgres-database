import { FmgrInfo } from '../fmgr.ts';
import { Datum, Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { AttrNumber } from './attnum.ts';
import type { StrategyNumber } from './stratnum.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const SK_ISNULL = 1;
export const SK_SEARCHNULL = 64;
export const SK_SEARCHNOTNULL = 128;
export const SK_SEARCHARRAY = 32;
export const SK_ROW_HEADER = 4;
export const SK_ROW_END = 16;
export const SK_ORDER_BY = 256;
export const SK_ROW_MEMBER = 8;

/**
 * A ScanKey represents the application of a comparison operator between
 * a table or index column and a constant.  When it's part of an array of
 * ScanKeys, the comparison conditions are implicitly ANDed.  The index
 * column is the left argument of the operator, if it's a binary operator.
 * (The data structure can support unary indexable operators too; in that
 * case sk_argument would go unused.  This is not currently implemented.)
 *
 * For an index scan, sk_strategy and sk_subtype must be set correctly for
 * the operator.  When using a ScanKey in a heap scan, these fields are not
 * used and may be set to InvalidStrategy/InvalidOid.
 *
 * If the operator is collation-sensitive, sk_collation must be set
 * correctly as well.
 *
 * A ScanKey can also represent a ScalarArrayOpExpr, that is a condition
 * "column op ANY(ARRAY[...])".  This is signaled by the SK_SEARCHARRAY
 * flag bit.  The sk_argument is not a value of the operator's right-hand
 * argument type, but rather an array of such values, and the per-element
 * comparisons are to be ORed together.
 *
 * A ScanKey can also represent a condition "column IS NULL" or "column
 * IS NOT NULL"; these cases are signaled by the SK_SEARCHNULL and
 * SK_SEARCHNOTNULL flag bits respectively.  The argument is always NULL,
 * and the sk_strategy, sk_subtype, sk_collation, and sk_func fields are
 * not used (unless set by the index AM).
 *
 * SK_SEARCHARRAY, SK_SEARCHNULL and SK_SEARCHNOTNULL are supported only
 * for index scans, not heap scans; and not all index AMs support them,
 * only those that set amsearcharray or amsearchnulls respectively.
 *
 * A ScanKey can also represent an ordering operator invocation, that is
 * an ordering requirement "ORDER BY indexedcol op constant".  This looks
 * the same as a comparison operator, except that the operator doesn't
 * (usually) yield boolean.  We mark such ScanKeys with SK_ORDER_BY.
 * SK_SEARCHARRAY, SK_SEARCHNULL, SK_SEARCHNOTNULL cannot be used here.
 *
 * Note: in some places, ScanKeys are used as a convenient representation
 * for the invocation of an access method support procedure.  In this case
 * sk_strategy/sk_subtype are not meaningful (but sk_collation can be); and
 * sk_func may refer to a function that returns something other than boolean.
 */
export class ScanKeyData extends Struct {
  /** flags, see below */
  sk_flags$v: number = 0;
  sk_flags$p: Arr<number> = null;
  get sk_flags(): number { const p = this.sk_flags$p; return p === null ? this.sk_flags$v : p[0]; }
  set sk_flags(v: number) { const p = this.sk_flags$p; if (p === null) this.sk_flags$v = v; else p[0] = v; }
  get sk_flags$(): Arr<number> { return (this.sk_flags$p ??= fieldBox(this.sk_flags$v, "i32")); }
  /** table or index column number */
  sk_attno: AttrNumber = 0;
  /** operator strategy number */
  sk_strategy: StrategyNumber = 0;
  /** strategy subtype */
  sk_subtype: Oid = 0;
  /** collation to use, if needed */
  sk_collation: Oid = 0;
  /** lookup info for function to call */
  sk_func: FmgrInfo = new FmgrInfo();
  /** data to compare */
  sk_argument: Datum = 0;
  $copy(s: any): void { this.sk_flags = s.sk_flags; this.sk_attno = s.sk_attno; this.sk_strategy = s.sk_strategy; this.sk_subtype = s.sk_subtype; this.sk_collation = s.sk_collation; this.sk_func.$set(s.sk_func); this.sk_argument = s.sk_argument; }
  $clear(): void { this.sk_flags = 0; this.sk_attno = 0; this.sk_strategy = 0; this.sk_subtype = 0; this.sk_collation = 0; this.sk_func.$zero(); this.sk_argument = 0; }
  static at(p: ScanKeyData, i: number): ScanKeyData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["sk_flags", 0, "i32", 0], ["sk_attno", 4, "i16", 0], ["sk_strategy", 6, "u16", 0], ["sk_subtype", 8, "u32", 0], ["sk_collation", 12, "u32", 0], ["sk_func", 16, "obj", 0, () => FmgrInfo], ["sk_argument", 64, "datum", 0]];
}
