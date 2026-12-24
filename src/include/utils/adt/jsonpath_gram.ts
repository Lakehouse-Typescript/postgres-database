import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../../runtime/c.ts';
import type { List } from '../../nodes/pg_list.ts';
import type { JsonPathItemType, JsonPathParseItem, JsonPathParseResult } from '../jsonpath.ts';
import type { Arr } from '../../../runtime/c.ts';

/** Token kinds. */

export type yytokentype = number;
export const YYEMPTY: number = -2;
export const YYEOF: number = 0;
export const YYerror: number = 256;
export const YYUNDEF: number = 257;
export const TO_P: number = 258;
export const NULL_P: number = 259;
export const TRUE_P: number = 260;
export const FALSE_P: number = 261;
export const IS_P: number = 262;
export const UNKNOWN_P: number = 263;
export const EXISTS_P: number = 264;
export const IDENT_P: number = 265;
export const STRING_P: number = 266;
export const NUMERIC_P: number = 267;
export const INT_P: number = 268;
export const VARIABLE_P: number = 269;
export const OR_P: number = 270;
export const AND_P: number = 271;
export const NOT_P: number = 272;
export const LESS_P: number = 273;
export const LESSEQUAL_P: number = 274;
export const EQUAL_P: number = 275;
export const NOTEQUAL_P: number = 276;
export const GREATEREQUAL_P: number = 277;
export const GREATER_P: number = 278;
export const ANY_P: number = 279;
export const STRICT_P: number = 280;
export const LAX_P: number = 281;
export const LAST_P: number = 282;
export const STARTS_P: number = 283;
export const WITH_P: number = 284;
export const LIKE_REGEX_P: number = 285;
export const FLAG_P: number = 286;
export const ABS_P: number = 287;
export const SIZE_P: number = 288;
export const TYPE_P: number = 289;
export const FLOOR_P: number = 290;
export const DOUBLE_P: number = 291;
export const CEILING_P: number = 292;
export const KEYVALUE_P: number = 293;
export const DATETIME_P: number = 294;
export const BIGINT_P: number = 295;
export const BOOLEAN_P: number = 296;
export const DATE_P: number = 297;
export const DECIMAL_P: number = 298;
export const INTEGER_P: number = 299;
export const NUMBER_P: number = 300;
export const STRINGFUNC_P: number = 301;
export const TIME_P: number = 302;
export const TIME_TZ_P: number = 303;
export const TIMESTAMP_P: number = 304;
export const TIMESTAMP_TZ_P: number = 305;
export const STR_REPLACE_P: number = 306;
export const STR_LOWER_P: number = 307;
export const STR_UPPER_P: number = 308;
export const STR_LTRIM_P: number = 309;
export const STR_RTRIM_P: number = 310;
export const STR_BTRIM_P: number = 311;
export const STR_INITCAP_P: number = 312;
export const STR_SPLIT_PART_P: number = 313;
export const UMINUS: number = 314;

/** Value type. */
export class YYSTYPE extends Struct {
  val: Ptr = null;
  len: number = 0;
  total: number = 0;
  /** list of JsonPathParseItem */
  elems$v: List = null;
  elems$p: Arr<List> = null;
  get elems(): List { const p = this.elems$p; return p === null ? this.elems$v : p[0]; }
  set elems(v: List) { const p = this.elems$p; if (p === null) this.elems$v = v; else p[0] = v; }
  get elems$(): Arr<List> { return (this.elems$p ??= fieldBox(this.elems$v, "ptr")); }
  /** list of integers */
  get indexs(): List { return this.elems; }
  set indexs(v: List) { this.elems = v; }
  value$v: JsonPathParseItem = null;
  value$p: Arr<JsonPathParseItem> = null;
  get value(): JsonPathParseItem { const p = this.value$p; return p === null ? this.value$v : p[0]; }
  set value(v: JsonPathParseItem) { const p = this.value$p; if (p === null) this.value$v = v; else p[0] = v; }
  get value$(): Arr<JsonPathParseItem> { return (this.value$p ??= fieldBox(this.value$v, "ptr")); }
  result$v: JsonPathParseResult = null;
  result$p: Arr<JsonPathParseResult> = null;
  get result(): JsonPathParseResult { const p = this.result$p; return p === null ? this.result$v : p[0]; }
  set result(v: JsonPathParseResult) { const p = this.result$p; if (p === null) this.result$v = v; else p[0] = v; }
  get result$(): Arr<JsonPathParseResult> { return (this.result$p ??= fieldBox(this.result$v, "ptr")); }
  optype$v: JsonPathItemType = 0;
  optype$p: Arr<JsonPathItemType> = null;
  get optype(): JsonPathItemType { const p = this.optype$p; return p === null ? this.optype$v : p[0]; }
  set optype(v: JsonPathItemType) { const p = this.optype$p; if (p === null) this.optype$v = v; else p[0] = v; }
  get optype$(): Arr<JsonPathItemType> { return (this.optype$p ??= fieldBox(this.optype$v, "e32")); }
  boolean$v: boolean = false;
  boolean$p: Arr<boolean> = null;
  get boolean(): boolean { const p = this.boolean$p; return p === null ? this.boolean$v : p[0]; }
  set boolean(v: boolean) { const p = this.boolean$p; if (p === null) this.boolean$v = v; else p[0] = v; }
  get boolean$(): Arr<boolean> { return (this.boolean$p ??= fieldBox(this.boolean$v, "bool")); }
  integer$v: number = 0;
  integer$p: Arr<number> = null;
  get integer(): number { const p = this.integer$p; return p === null ? this.integer$v : p[0]; }
  set integer(v: number) { const p = this.integer$p; if (p === null) this.integer$v = v; else p[0] = v; }
  get integer$(): Arr<number> { return (this.integer$p ??= fieldBox(this.integer$v, "i32")); }
  $copy(s: any): void { this.val = s.val; this.len = s.len; this.total = s.total; this.elems = s.elems; this.value = s.value; this.result = s.result; this.optype = s.optype; this.boolean = s.boolean; this.integer = s.integer; }
  $clear(): void { this.val = null; this.len = 0; this.total = 0; this.elems = null; this.value = null; this.result = null; this.optype = 0; this.boolean = false; this.integer = 0; }
  static at(p: YYSTYPE, i: number): YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["val", 0, "ptr", 0], ["len", 8, "i32", 0], ["total", 12, "i32", 0], ["elems", 0, "ptr", 0], ["value", 0, "ptr", 0], ["result", 0, "ptr", 0], ["optype", 0, "e32", 0], ["boolean", 0, "bool", 0], ["integer", 0, "i32", 0]];
}
