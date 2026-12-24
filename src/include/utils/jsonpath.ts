import { Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { NumericData } from '../../backend/utils/adt/numeric.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const JSONPATH_LAX = 2147483648;
export const JSONPATH_VERSION = 1;
export const JSONPATH_HDRSZ = 8;
export const JSP_REGEX_ICASE = 1;
export const JSP_REGEX_DOTALL = 2;
export const JSP_REGEX_MLINE = 4;
export const JSP_REGEX_WSPACE = 8;
export const JSP_REGEX_QUOTE = 16;

/**
 * All node's type of jsonpath expression
 *
 * These become part of the on-disk representation of the jsonpath type.
 * Therefore, to preserve pg_upgradability, the order must not be changed, and
 * new values must be added at the end.
 *
 * It is recommended that switch cases etc. in other parts of the code also
 * use this order, to maintain some consistency.
 */

export const jpiNull: number = 0;
export const jpiString: number = 1;
export const jpiNumeric: number = 2;
export const jpiBool: number = 3;
export const jpiAnd: number = 4;
export const jpiOr: number = 5;
export const jpiNot: number = 6;
export const jpiIsUnknown: number = 7;
export const jpiEqual: number = 8;
export const jpiNotEqual: number = 9;
export const jpiLess: number = 10;
export const jpiGreater: number = 11;
export const jpiLessOrEqual: number = 12;
export const jpiGreaterOrEqual: number = 13;
export const jpiAdd: number = 14;
export const jpiSub: number = 15;
export const jpiMul: number = 16;
export const jpiDiv: number = 17;
export const jpiMod: number = 18;
export const jpiPlus: number = 19;
export const jpiMinus: number = 20;
export const jpiAnyArray: number = 21;
export const jpiAnyKey: number = 22;
export const jpiIndexArray: number = 23;
export const jpiAny: number = 24;
export const jpiKey: number = 25;
export const jpiCurrent: number = 26;
export const jpiRoot: number = 27;
export const jpiVariable: number = 28;
export const jpiFilter: number = 29;
export const jpiExists: number = 30;
export const jpiType: number = 31;
export const jpiSize: number = 32;
export const jpiAbs: number = 33;
export const jpiFloor: number = 34;
export const jpiCeiling: number = 35;
export const jpiDouble: number = 36;
export const jpiDatetime: number = 37;
export const jpiKeyValue: number = 38;
export const jpiSubscript: number = 39;
export const jpiLast: number = 40;
export const jpiStartsWith: number = 41;
export const jpiLikeRegex: number = 42;
export const jpiBigint: number = 43;
export const jpiBoolean: number = 44;
export const jpiDate: number = 45;
export const jpiDecimal: number = 46;
export const jpiInteger: number = 47;
export const jpiNumber: number = 48;
export const jpiStringFunc: number = 49;
export const jpiTime: number = 50;
export const jpiTimeTz: number = 51;
export const jpiTimestamp: number = 52;
export const jpiTimestampTz: number = 53;
export const jpiStrReplace: number = 54;
export const jpiStrLower: number = 55;
export const jpiStrUpper: number = 56;
export const jpiStrLtrim: number = 57;
export const jpiStrRtrim: number = 58;
export const jpiStrBtrim: number = 59;
export const jpiStrInitcap: number = 60;
export const jpiStrSplitPart: number = 61;
export type JsonPathItemType = number;

export class JsonPath extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** version and flags (see below) */
  get header(): number { return this.$m.getU32(this.$o + 4); }
  set header(v: number) { this.$m.setU32(this.$o + 4, v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): JsonPath { return p === null || p.constructor === JsonPath ? p : p.$m !== undefined ? new JsonPath(p.$m, p.$o) : asView(JsonPath, p); }
  static at(p: Ptr, i: number): JsonPath { return new JsonPath(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): JsonPath { return new JsonPath(p.$m, p.$o + n); }
  static alloc(n: number = 8): JsonPath { const o = reserve(n); return new JsonPath(reserved, o); }
  static palloc(n: number = 8): JsonPath { const o = allocator.take(allocator.current(), n); return new JsonPath(reserved, o); }
  static $size = 8;
}

export class JsonPathItem extends Struct {
  type: JsonPathItemType = 0;
  nextPos: number = 0;
  base: Ptr = null;
  content: JsonPathItem_content = new JsonPathItem_content();
  $copy(s: any): void { this.type = s.type; this.nextPos = s.nextPos; this.base = s.base; this.content.$set(s.content); }
  $clear(): void { this.type = 0; this.nextPos = 0; this.base = null; this.content.$zero(); }
  static at(p: JsonPathItem, i: number): JsonPathItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["nextPos", 4, "i32", 0], ["base", 8, "ptr", 0], ["content", 16, "obj", 0, () => JsonPathItem_content]];
}

export class JsonPathItem_content extends Struct {
  $args: JsonPathItem_content_args = undefined;
  get args(): JsonPathItem_content_args { return (this.$args ??= new JsonPathItem_content_args()); }
  set args(v: JsonPathItem_content_args) { this.args.$set(v); }
  arg: number = 0;
  $array: JsonPathItem_content_array = undefined;
  get array(): JsonPathItem_content_array { return (this.$array ??= new JsonPathItem_content_array()); }
  set array(v: JsonPathItem_content_array) { this.array.$set(v); }
  $anybounds: JsonPathItem_content_anybounds = undefined;
  get anybounds(): JsonPathItem_content_anybounds { return (this.$anybounds ??= new JsonPathItem_content_anybounds()); }
  set anybounds(v: JsonPathItem_content_anybounds) { this.anybounds.$set(v); }
  $value: JsonPathItem_content_value = undefined;
  get value(): JsonPathItem_content_value { return (this.$value ??= new JsonPathItem_content_value()); }
  set value(v: JsonPathItem_content_value) { this.value.$set(v); }
  $like_regex: JsonPathItem_content_like_regex = undefined;
  get like_regex(): JsonPathItem_content_like_regex { return (this.$like_regex ??= new JsonPathItem_content_like_regex()); }
  set like_regex(v: JsonPathItem_content_like_regex) { this.like_regex.$set(v); }
  $copy(s: any): void { if (s.$args !== undefined) this.args.$set(s.$args); this.arg = s.arg; if (s.$array !== undefined) this.array.$set(s.$array); if (s.$anybounds !== undefined) this.anybounds.$set(s.$anybounds); if (s.$value !== undefined) this.value.$set(s.$value); if (s.$like_regex !== undefined) this.like_regex.$set(s.$like_regex); }
  $clear(): void { this.$args = undefined; this.arg = 0; this.$array = undefined; this.$anybounds = undefined; this.$value = undefined; this.$like_regex = undefined; }
  static at(p: JsonPathItem_content, i: number): JsonPathItem_content { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["args", 0, "lazy", 0], ["arg", 0, "i32", 0], ["array", 0, "lazy", 0], ["anybounds", 0, "lazy", 0], ["value", 0, "lazy", 0], ["like_regex", 0, "lazy", 0]];
}

/** classic operator with two operands: and, or etc */
export class JsonPathItem_content_args extends Struct {
  left: number = 0;
  right: number = 0;
  $copy(s: any): void { this.left = s.left; this.right = s.right; }
  $clear(): void { this.left = 0; this.right = 0; }
  static at(p: JsonPathItem_content_args, i: number): JsonPathItem_content_args { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["left", 0, "i32", 0], ["right", 4, "i32", 0]];
}

/** storage for jpiIndexArray: indexes of array */
export class JsonPathItem_content_array extends Struct {
  nelems: number = 0;
  elems: JsonPathItem_content_array_ = null;
  $copy(s: any): void { this.nelems = s.nelems; this.elems = s.elems; }
  $clear(): void { this.nelems = 0; this.elems = null; }
  static at(p: JsonPathItem_content_array, i: number): JsonPathItem_content_array { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nelems", 0, "i32", 0], ["elems", 8, "ptr", 0]];
}

export class JsonPathItem_content_array_ extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get from(): number { return this.$m.getI32(this.$o); }
  set from(v: number) { this.$m.setI32(this.$o, v); }
  get to(): number { return this.$m.getI32(this.$o + 4); }
  set to(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): JsonPathItem_content_array_ { return p === null || p.constructor === JsonPathItem_content_array_ ? p : p.$m !== undefined ? new JsonPathItem_content_array_(p.$m, p.$o) : asView(JsonPathItem_content_array_, p); }
  static at(p: Ptr, i: number): JsonPathItem_content_array_ { return new JsonPathItem_content_array_(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): JsonPathItem_content_array_ { return new JsonPathItem_content_array_(p.$m, p.$o + n); }
  static alloc(n: number = 8): JsonPathItem_content_array_ { const o = reserve(n); return new JsonPathItem_content_array_(reserved, o); }
  static palloc(n: number = 8): JsonPathItem_content_array_ { const o = allocator.take(allocator.current(), n); return new JsonPathItem_content_array_(reserved, o); }
  static $size = 8;
}

/** jpiAny: levels */
export class JsonPathItem_content_anybounds extends Struct {
  first: number = 0;
  last: number = 0;
  $copy(s: any): void { this.first = s.first; this.last = s.last; }
  $clear(): void { this.first = 0; this.last = 0; }
  static at(p: JsonPathItem_content_anybounds, i: number): JsonPathItem_content_anybounds { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["first", 0, "u32", 0], ["last", 4, "u32", 0]];
}

export class JsonPathItem_content_value extends Struct {
  /** for bool, numeric and string/key */
  data: Ptr = null;
  /** filled only for string/key */
  datalen: number = 0;
  $copy(s: any): void { this.data = s.data; this.datalen = s.datalen; }
  $clear(): void { this.data = null; this.datalen = 0; }
  static at(p: JsonPathItem_content_value, i: number): JsonPathItem_content_value { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["data", 0, "ptr", 0], ["datalen", 8, "i32", 0]];
}

export class JsonPathItem_content_like_regex extends Struct {
  expr: number = 0;
  pattern: Ptr = null;
  patternlen: number = 0;
  flags: number = 0;
  $copy(s: any): void { this.expr = s.expr; this.pattern = s.pattern; this.patternlen = s.patternlen; this.flags = s.flags; }
  $clear(): void { this.expr = 0; this.pattern = null; this.patternlen = 0; this.flags = 0; }
  static at(p: JsonPathItem_content_like_regex, i: number): JsonPathItem_content_like_regex { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["expr", 0, "i32", 0], ["pattern", 8, "ptr", 0], ["patternlen", 16, "i32", 0], ["flags", 20, "u32", 0]];
}

export class JsonPathParseItem extends Struct {
  type: JsonPathItemType = 0;
  /** next in path */
  next: JsonPathParseItem = null;
  value: JsonPathParseItem_value = new JsonPathParseItem_value();
  $copy(s: any): void { this.type = s.type; this.next = s.next; this.value.$set(s.value); }
  $clear(): void { this.type = 0; this.next = null; this.value.$zero(); }
  static at(p: JsonPathParseItem, i: number): JsonPathParseItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["next", 8, "ptr", 0], ["value", 16, "obj", 0, () => JsonPathParseItem_value]];
}

export class JsonPathParseItem_value extends Struct {
  $args: JsonPathParseItem_value_args = undefined;
  get args(): JsonPathParseItem_value_args { return (this.$args ??= new JsonPathParseItem_value_args()); }
  set args(v: JsonPathParseItem_value_args) { this.args.$set(v); }
  arg$v: JsonPathParseItem = null;
  arg$p: Arr<JsonPathParseItem> = null;
  get arg(): JsonPathParseItem { const p = this.arg$p; return p === null ? this.arg$v : p[0]; }
  set arg(v: JsonPathParseItem) { const p = this.arg$p; if (p === null) this.arg$v = v; else p[0] = v; }
  get arg$(): Arr<JsonPathParseItem> { return (this.arg$p ??= fieldBox(this.arg$v, "ptr")); }
  $array: JsonPathParseItem_value_array = undefined;
  get array(): JsonPathParseItem_value_array { return (this.$array ??= new JsonPathParseItem_value_array()); }
  set array(v: JsonPathParseItem_value_array) { this.array.$set(v); }
  $anybounds: JsonPathParseItem_value_anybounds = undefined;
  get anybounds(): JsonPathParseItem_value_anybounds { return (this.$anybounds ??= new JsonPathParseItem_value_anybounds()); }
  set anybounds(v: JsonPathParseItem_value_anybounds) { this.anybounds.$set(v); }
  $like_regex: JsonPathParseItem_value_like_regex = undefined;
  get like_regex(): JsonPathParseItem_value_like_regex { return (this.$like_regex ??= new JsonPathParseItem_value_like_regex()); }
  set like_regex(v: JsonPathParseItem_value_like_regex) { this.like_regex.$set(v); }
  numeric$v: NumericData = null;
  numeric$p: Arr<NumericData> = null;
  get numeric(): NumericData { const p = this.numeric$p; return p === null ? this.numeric$v : p[0]; }
  set numeric(v: NumericData) { const p = this.numeric$p; if (p === null) this.numeric$v = v; else p[0] = v; }
  get numeric$(): Arr<NumericData> { return (this.numeric$p ??= fieldBox(this.numeric$v, "ptr")); }
  boolean$v: boolean = false;
  boolean$p: Arr<boolean> = null;
  get boolean(): boolean { const p = this.boolean$p; return p === null ? this.boolean$v : p[0]; }
  set boolean(v: boolean) { const p = this.boolean$p; if (p === null) this.boolean$v = v; else p[0] = v; }
  get boolean$(): Arr<boolean> { return (this.boolean$p ??= fieldBox(this.boolean$v, "bool")); }
  $string: JsonPathParseItem_value_string = undefined;
  get string(): JsonPathParseItem_value_string { return (this.$string ??= new JsonPathParseItem_value_string()); }
  set string(v: JsonPathParseItem_value_string) { this.string.$set(v); }
  $copy(s: any): void { if (s.$args !== undefined) this.args.$set(s.$args); this.arg = s.arg; if (s.$array !== undefined) this.array.$set(s.$array); if (s.$anybounds !== undefined) this.anybounds.$set(s.$anybounds); if (s.$like_regex !== undefined) this.like_regex.$set(s.$like_regex); this.numeric = s.numeric; this.boolean = s.boolean; if (s.$string !== undefined) this.string.$set(s.$string); }
  $clear(): void { this.$args = undefined; this.arg = null; this.$array = undefined; this.$anybounds = undefined; this.$like_regex = undefined; this.numeric = null; this.boolean = false; this.$string = undefined; }
  static at(p: JsonPathParseItem_value, i: number): JsonPathParseItem_value { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["args", 0, "lazy", 0], ["arg", 0, "ptr", 0], ["array", 0, "lazy", 0], ["anybounds", 0, "lazy", 0], ["like_regex", 0, "lazy", 0], ["numeric", 0, "ptr", 0], ["boolean", 0, "bool", 0], ["string", 0, "lazy", 0]];
}

/** classic operator with two operands: and, or etc */
export class JsonPathParseItem_value_args extends Struct {
  left: JsonPathParseItem = null;
  right: JsonPathParseItem = null;
  $copy(s: any): void { this.left = s.left; this.right = s.right; }
  $clear(): void { this.left = null; this.right = null; }
  static at(p: JsonPathParseItem_value_args, i: number): JsonPathParseItem_value_args { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["left", 0, "ptr", 0], ["right", 8, "ptr", 0]];
}

/** storage for jpiIndexArray: indexes of array */
export class JsonPathParseItem_value_array extends Struct {
  nelems: number = 0;
  elems: JsonPathParseItem_value_array_ = null;
  $copy(s: any): void { this.nelems = s.nelems; this.elems = s.elems; }
  $clear(): void { this.nelems = 0; this.elems = null; }
  static at(p: JsonPathParseItem_value_array, i: number): JsonPathParseItem_value_array { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nelems", 0, "i32", 0], ["elems", 8, "ptr", 0]];
}

export class JsonPathParseItem_value_array_ extends Struct {
  from: JsonPathParseItem = null;
  to: JsonPathParseItem = null;
  $copy(s: any): void { this.from = s.from; this.to = s.to; }
  $clear(): void { this.from = null; this.to = null; }
  static at(p: JsonPathParseItem_value_array_, i: number): JsonPathParseItem_value_array_ { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["from", 0, "ptr", 0], ["to", 8, "ptr", 0]];
}

/** jpiAny: levels */
export class JsonPathParseItem_value_anybounds extends Struct {
  first$v: number = 0;
  first$p: Arr<number> = null;
  get first(): number { const p = this.first$p; return p === null ? this.first$v : p[0]; }
  set first(v: number) { const p = this.first$p; if (p === null) this.first$v = v; else p[0] = v; }
  get first$(): Arr<number> { return (this.first$p ??= fieldBox(this.first$v, "u32")); }
  last$v: number = 0;
  last$p: Arr<number> = null;
  get last(): number { const p = this.last$p; return p === null ? this.last$v : p[0]; }
  set last(v: number) { const p = this.last$p; if (p === null) this.last$v = v; else p[0] = v; }
  get last$(): Arr<number> { return (this.last$p ??= fieldBox(this.last$v, "u32")); }
  $copy(s: any): void { this.first = s.first; this.last = s.last; }
  $clear(): void { this.first = 0; this.last = 0; }
  static at(p: JsonPathParseItem_value_anybounds, i: number): JsonPathParseItem_value_anybounds { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["first", 0, "u32", 0], ["last", 4, "u32", 0]];
}

export class JsonPathParseItem_value_like_regex extends Struct {
  expr: JsonPathParseItem = null;
  /** could not be not null-terminated */
  pattern: Ptr = null;
  patternlen$v: number = 0;
  patternlen$p: Arr<number> = null;
  get patternlen(): number { const p = this.patternlen$p; return p === null ? this.patternlen$v : p[0]; }
  set patternlen(v: number) { const p = this.patternlen$p; if (p === null) this.patternlen$v = v; else p[0] = v; }
  get patternlen$(): Arr<number> { return (this.patternlen$p ??= fieldBox(this.patternlen$v, "u32")); }
  flags$v: number = 0;
  flags$p: Arr<number> = null;
  get flags(): number { const p = this.flags$p; return p === null ? this.flags$v : p[0]; }
  set flags(v: number) { const p = this.flags$p; if (p === null) this.flags$v = v; else p[0] = v; }
  get flags$(): Arr<number> { return (this.flags$p ??= fieldBox(this.flags$v, "u32")); }
  $copy(s: any): void { this.expr = s.expr; this.pattern = s.pattern; this.patternlen = s.patternlen; this.flags = s.flags; }
  $clear(): void { this.expr = null; this.pattern = null; this.patternlen = 0; this.flags = 0; }
  static at(p: JsonPathParseItem_value_like_regex, i: number): JsonPathParseItem_value_like_regex { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["expr", 0, "ptr", 0], ["pattern", 8, "ptr", 0], ["patternlen", 16, "u32", 0], ["flags", 20, "u32", 0]];
}

/** scalars */
export class JsonPathParseItem_value_string extends Struct {
  len$v: number = 0;
  len$p: Arr<number> = null;
  get len(): number { const p = this.len$p; return p === null ? this.len$v : p[0]; }
  set len(v: number) { const p = this.len$p; if (p === null) this.len$v = v; else p[0] = v; }
  get len$(): Arr<number> { return (this.len$p ??= fieldBox(this.len$v, "u32")); }
  /** could not be not null-terminated */
  val: Ptr = null;
  $copy(s: any): void { this.len = s.len; this.val = s.val; }
  $clear(): void { this.len = 0; this.val = null; }
  static at(p: JsonPathParseItem_value_string, i: number): JsonPathParseItem_value_string { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "u32", 0], ["val", 8, "ptr", 0]];
}

export class JsonPathParseResult extends Struct {
  expr: JsonPathParseItem = null;
  lax: boolean = false;
  $copy(s: any): void { this.expr = s.expr; this.lax = s.lax; }
  $clear(): void { this.expr = null; this.lax = false; }
  static at(p: JsonPathParseResult, i: number): JsonPathParseResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["expr", 0, "ptr", 0], ["lax", 8, "bool", 0]];
}

/** Struct for details about external variables passed into jsonpath executor */
export class JsonPathVariable extends Struct {
  name: Ptr = null;
  /** strlen(name) as cache for GetJsonPathVar() */
  namelen: number = 0;
  typid: Oid = 0;
  typmod: number = 0;
  value$v: Datum = 0;
  value$p: Arr<Datum> = null;
  get value(): Datum { const p = this.value$p; return p === null ? this.value$v : p[0]; }
  set value(v: Datum) { const p = this.value$p; if (p === null) this.value$v = v; else p[0] = v; }
  get value$(): Arr<Datum> { return (this.value$p ??= fieldBox(this.value$v, "datum")); }
  isnull$v: boolean = false;
  isnull$p: Arr<boolean> = null;
  get isnull(): boolean { const p = this.isnull$p; return p === null ? this.isnull$v : p[0]; }
  set isnull(v: boolean) { const p = this.isnull$p; if (p === null) this.isnull$v = v; else p[0] = v; }
  get isnull$(): Arr<boolean> { return (this.isnull$p ??= fieldBox(this.isnull$v, "bool")); }
  $copy(s: any): void { this.name = s.name; this.namelen = s.namelen; this.typid = s.typid; this.typmod = s.typmod; this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.name = null; this.namelen = 0; this.typid = 0; this.typmod = 0; this.value = 0; this.isnull = false; }
  static at(p: JsonPathVariable, i: number): JsonPathVariable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["name", 0, "ptr", 0], ["namelen", 8, "i32", 0], ["typid", 12, "u32", 0], ["typmod", 16, "i32", 0], ["value", 24, "datum", 0], ["isnull", 32, "bool", 0]];
}
