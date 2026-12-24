import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, bare, elemAt, fieldBox, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { NumericData } from '../../backend/utils/adt/numeric.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Node } from '../nodes/nodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const JENTRY_OFFLENMASK = 268435455;
export const JGINFLAG_KEY = 1;
export const JsonbJsonpathExistsStrategyNumber = 15;
export const JsonbContainsStrategyNumber = 7;
export const JsonbExistsStrategyNumber = 9;
export const JsonbExistsAnyStrategyNumber = 10;
export const JsonbExistsAllStrategyNumber = 11;
export const JsonbJsonpathPredicateStrategyNumber = 16;
export const JGIN_MAXLENGTH = 125;
export const JGINFLAG_HASHED = 16;
export const JGINFLAG_NULL = 2;
export const JGINFLAG_BOOL = 3;
export const JGINFLAG_NUM = 4;
export const JGINFLAG_STR = 5;
export const JB_FOBJECT = 536870912;
export const JB_FARRAY = 1073741824;
export const JB_FSCALAR = 268435456;
export const JB_OFFSET_STRIDE = 32;
export const JENTRY_TYPEMASK = 1879048192;
export const JENTRY_HAS_OFF = 2147483648;
export const JENTRY_ISCONTAINER = 1342177280;
export const JENTRY_ISNULL = 1073741824;
export const JENTRY_ISNUMERIC = 268435456;
export const JENTRY_ISBOOL_TRUE = 805306368;
export const JENTRY_ISBOOL_FALSE = 536870912;
export type jbvType = number;
export const jbvNull: number = 0;
export const jbvString: number = 1;
export const jbvNumeric: number = 2;
export const jbvBool: number = 3;
export const jbvArray: number = 16;
export const jbvObject: number = 17;
export const jbvBinary: number = 18;
export const jbvDatetime: number = 32;

/** Tokens used when sequentially processing a jsonb value */

export const WJB_DONE: number = 0;
export const WJB_KEY: number = 1;
export const WJB_VALUE: number = 2;
export const WJB_ELEM: number = 3;
export const WJB_BEGIN_ARRAY: number = 4;
export const WJB_END_ARRAY: number = 5;
export const WJB_BEGIN_OBJECT: number = 6;
export const WJB_END_OBJECT: number = 7;

/**
 * JsonbIterator holds details of the type for each iteration. It also stores a
 * Jsonb varlena buffer, which can be directly accessed in some contexts.
 */

export const JBI_ARRAY_START: number = 0;
export const JBI_ARRAY_ELEM: number = 1;
export const JBI_OBJECT_START: number = 2;
export const JBI_OBJECT_KEY: number = 3;
export const JBI_OBJECT_VALUE: number = 4;
export type JEntry = number;
export type JsonbIteratorToken = number;
export type JsonbIterState = number;

/**
 * A jsonb array or object node, within a Jsonb Datum.
 *
 * An array has one child for each element, stored in array order.
 *
 * An object has two children for each key/value pair.  The keys all appear
 * first, in key sort order; then the values appear, in an order matching the
 * key order.  This arrangement keeps the keys compact in memory, making a
 * search for a particular key more cache-friendly.
 */
export class JsonbContainer extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get header(): number { return this.$m.getU32(this.$o); }
  set header(v: number) { this.$m.setU32(this.$o, v); }
  children$at(i: number): JEntry { return this.$m.getU32(this.$o + 4 + i * 4); }
  children$put(i: number, v: JEntry): JEntry { this.$m.setU32(this.$o + 4 + i * 4, v); return v; }
  get children(): Arr<JEntry> { return arrIn(this.$m, this.$o + 4, "u32", -1) as any; }
  set children(v: Arr<JEntry>) { setArr(this.children, v, -1); }
  static of(p: any): JsonbContainer { return p === null || p.constructor === JsonbContainer ? p : p.$m !== undefined ? new JsonbContainer(p.$m, p.$o) : asView(JsonbContainer, p); }
  static at(p: Ptr, i: number): JsonbContainer { return new JsonbContainer(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): JsonbContainer { return new JsonbContainer(p.$m, p.$o + n); }
  static alloc(n: number = 4): JsonbContainer { const o = reserve(n); return new JsonbContainer(reserved, o); }
  static palloc(n: number = 4): JsonbContainer { const o = allocator.take(allocator.current(), n); return new JsonbContainer(reserved, o); }
  static $size = 4;
}

/** The top-level on-disk format for a jsonb datum. */
export class Jsonb extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  get root(): JsonbContainer { return new JsonbContainer(this.$m, this.$o + 4); }
  set root(v: JsonbContainer) { this.root.$set(v); }
  static of(p: any): Jsonb { return p === null || p.constructor === Jsonb ? p : p.$m !== undefined ? new Jsonb(p.$m, p.$o) : asView(Jsonb, p); }
  static at(p: Ptr, i: number): Jsonb { return new Jsonb(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Jsonb { return new Jsonb(p.$m, p.$o + n); }
  static alloc(n: number = 8): Jsonb { const o = reserve(n); return new Jsonb(reserved, o); }
  static palloc(n: number = 8): Jsonb { const o = allocator.take(allocator.current(), n); return new Jsonb(reserved, o); }
  static $size = 8;
}

/**
 * JsonbValue:  In-memory representation of Jsonb.  This is a convenient
 * deserialized representation, that can easily support using the "val"
 * union across underlying types during manipulation.  The Jsonb on-disk
 * representation has various alignment considerations.
 */
export class JsonbValue extends Struct {
  /** Influences sort order */
  type: number = 0;
  val: JsonbValue_val = new JsonbValue_val();
  $copy(s: any): void { this.type = s.type; this.val.$set(s.val); }
  $clear(): void { this.type = 0; this.val.$zero(); }
  static at(p: JsonbValue, i: number): JsonbValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["val", 8, "obj", 0, () => JsonbValue_val]];
}

export class JsonbValue_val extends Struct {
  numeric: NumericData = null;
  boolean: boolean = false;
  /** String primitive type */
  $string: JsonbValue_val_string = undefined;
  get string(): JsonbValue_val_string { return (this.$string ??= new JsonbValue_val_string()); }
  set string(v: JsonbValue_val_string) { this.string.$set(v); }
  /** Array container type */
  $array: JsonbValue_val_array = undefined;
  get array(): JsonbValue_val_array { return (this.$array ??= new JsonbValue_val_array()); }
  set array(v: JsonbValue_val_array) { this.array.$set(v); }
  /** Associative container type */
  $object: JsonbValue_val_object = undefined;
  get object(): JsonbValue_val_object { return (this.$object ??= new JsonbValue_val_object()); }
  set object(v: JsonbValue_val_object) { this.object.$set(v); }
  /** Array or object, in on-disk format */
  $binary: JsonbValue_val_binary = undefined;
  get binary(): JsonbValue_val_binary { return (this.$binary ??= new JsonbValue_val_binary()); }
  set binary(v: JsonbValue_val_binary) { this.binary.$set(v); }
  $datetime: JsonbValue_val_datetime = undefined;
  get datetime(): JsonbValue_val_datetime { return (this.$datetime ??= new JsonbValue_val_datetime()); }
  set datetime(v: JsonbValue_val_datetime) { this.datetime.$set(v); }
  $copy(s: any): void { this.numeric = s.numeric; this.boolean = s.boolean; if (s.$string !== undefined) this.string.$set(s.$string); if (s.$array !== undefined) this.array.$set(s.$array); if (s.$object !== undefined) this.object.$set(s.$object); if (s.$binary !== undefined) this.binary.$set(s.$binary); if (s.$datetime !== undefined) this.datetime.$set(s.$datetime); }
  $clear(): void { this.numeric = null; this.boolean = false; this.$string = undefined; this.$array = undefined; this.$object = undefined; this.$binary = undefined; this.$datetime = undefined; }
  static at(p: JsonbValue_val, i: number): JsonbValue_val { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["numeric", 0, "ptr", 0], ["boolean", 0, "bool", 0], ["string", 0, "lazy", 0], ["array", 0, "lazy", 0], ["object", 0, "lazy", 0], ["binary", 0, "lazy", 0], ["datetime", 0, "lazy", 0]];
}

export class JsonbValue_val_string extends Struct {
  len$v: number = 0;
  len$p: Arr<number> = null;
  get len(): number { const p = this.len$p; return p === null ? this.len$v : p[0]; }
  set len(v: number) { const p = this.len$p; if (p === null) this.len$v = v; else p[0] = v; }
  get len$(): Arr<number> { return (this.len$p ??= fieldBox(this.len$v, "i32")); }
  /** Not necessarily null-terminated */
  val: Ptr = null;
  $copy(s: any): void { this.len = s.len; this.val = s.val; }
  $clear(): void { this.len = 0; this.val = null; }
  static at(p: JsonbValue_val_string, i: number): JsonbValue_val_string { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["val", 8, "ptr", 0]];
}

export class JsonbValue_val_array extends Struct {
  nElems: number = 0;
  elems: JsonbValue = null;
  /** Top-level "raw scalar" array? */
  rawScalar: boolean = false;
  $copy(s: any): void { this.nElems = s.nElems; this.elems = s.elems; this.rawScalar = s.rawScalar; }
  $clear(): void { this.nElems = 0; this.elems = null; this.rawScalar = false; }
  static at(p: JsonbValue_val_array, i: number): JsonbValue_val_array { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["nElems", 0, "i32", 0], ["elems", 8, "ptr", 0], ["rawScalar", 16, "bool", 0]];
}

export class JsonbValue_val_object extends Struct {
  /** 1 pair, 2 elements */
  nPairs: number = 0;
  pairs: JsonbPair = null;
  $copy(s: any): void { this.nPairs = s.nPairs; this.pairs = s.pairs; }
  $clear(): void { this.nPairs = 0; this.pairs = null; }
  static at(p: JsonbValue_val_object, i: number): JsonbValue_val_object { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["nPairs", 0, "i32", 0], ["pairs", 8, "ptr", 0]];
}

export class JsonbValue_val_binary extends Struct {
  len: number = 0;
  data: JsonbContainer = null;
  $copy(s: any): void { this.len = s.len; this.data = s.data; }
  $clear(): void { this.len = 0; this.data = null; }
  static at(p: JsonbValue_val_binary, i: number): JsonbValue_val_binary { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["len", 0, "i32", 0], ["data", 8, "ptr", 0]];
}

export class JsonbValue_val_datetime extends Struct {
  value: Datum = 0;
  typid: Oid = 0;
  typmod: number = 0;
  tz$v: number = 0;
  tz$p: Arr<number> = null;
  get tz(): number { const p = this.tz$p; return p === null ? this.tz$v : p[0]; }
  set tz(v: number) { const p = this.tz$p; if (p === null) this.tz$v = v; else p[0] = v; }
  get tz$(): Arr<number> { return (this.tz$p ??= fieldBox(this.tz$v, "i32")); }
  $copy(s: any): void { this.value = s.value; this.typid = s.typid; this.typmod = s.typmod; this.tz = s.tz; }
  $clear(): void { this.value = 0; this.typid = 0; this.typmod = 0; this.tz = 0; }
  static at(p: JsonbValue_val_datetime, i: number): JsonbValue_val_datetime { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["value", 0, "datum", 0], ["typid", 8, "u32", 0], ["typmod", 12, "i32", 0], ["tz", 16, "i32", 0]];
}

/**
 * Key/value pair within an Object.
 *
 * This struct type is only used briefly while constructing a Jsonb; it is
 * *not* the on-disk representation.
 *
 * Pairs with duplicate keys are de-duplicated.  We store the originally
 * observed pair ordering for the purpose of removing duplicates in a
 * well-defined way (which is "last observed wins").
 */
export class JsonbPair extends bare(JsonbValue) {
  /** May be of any type */
  value: JsonbValue = new JsonbValue();
  /** Pair's index in original sequence */
  order: number = 0;
  constructor() { super(); this.type = 0; this.val = new JsonbValue_val(); }
  $copy(s: any): void { super.$copy(s); this.value.$set(s.value); this.order = s.order; }
  $clear(): void { super.$clear(); this.value.$zero(); this.order = 0; }
  static at(p: JsonbPair, i: number): JsonbPair { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["value", 32, "obj", 0, () => JsonbValue], ["order", 64, "u32", 0]];
}

/**
 * State used while constructing or manipulating a JsonbValue.
 * For example, when parsing Jsonb from text, we construct a JsonbValue
 * data structure and then flatten that into the Jsonb on-disk format.
 * JsonbValues are also useful in aggregation and type coercion.
 *
 * Callers providing a JsonbInState must initialize it to zeroes/nulls,
 * except for optionally setting outcontext (if that's left NULL,
 * CurrentMemoryContext is used) and escontext (if that's left NULL,
 * parsing errors are thrown via ereport).
 */
export class JsonbInState extends Struct {
  /** The completed value; NULL until complete */
  result: JsonbValue = null;
  /** The context to build it in, or NULL */
  outcontext: MemoryContextData = null;
  /** Optional soft-error-reporting context */
  escontext: Node = null;
  /** Stack of parsing contexts */
  parseState: JsonbParseState = null;
  /** Check object key uniqueness */
  unique_keys: boolean = false;
  $copy(s: any): void { this.result = s.result; this.outcontext = s.outcontext; this.escontext = s.escontext; this.parseState = s.parseState; this.unique_keys = s.unique_keys; }
  $clear(): void { this.result = null; this.outcontext = null; this.escontext = null; this.parseState = null; this.unique_keys = false; }
  static at(p: JsonbInState, i: number): JsonbInState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["result", 0, "ptr", 0], ["outcontext", 8, "ptr", 0], ["escontext", 16, "ptr", 0], ["parseState", 24, "ptr", 0], ["unique_keys", 32, "bool", 0]];
}

/**
 * Parsing context for one level of Jsonb array or object nesting.
 * The contVal will be part of the constructed JsonbValue tree,
 * but the other fields are just transient state.
 */
export class JsonbParseState extends bare(JsonbValue) {
  /** Allocated length of array or object */
  size: number = 0;
  /** Link to next outer level, if any */
  next: JsonbParseState = null;
  /** Check object key uniqueness */
  unique_keys: boolean = false;
  /** Skip null object fields */
  skip_nulls: boolean = false;
  constructor() { super(); this.type = 0; this.val = new JsonbValue_val(); }
  $copy(s: any): void { super.$copy(s); this.size = s.size; this.next = s.next; this.unique_keys = s.unique_keys; this.skip_nulls = s.skip_nulls; }
  $clear(): void { super.$clear(); this.size = 0; this.next = null; this.unique_keys = false; this.skip_nulls = false; }
  static at(p: JsonbParseState, i: number): JsonbParseState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["size", 32, "un64", 0], ["next", 40, "ptr", 0], ["unique_keys", 48, "bool", 0], ["skip_nulls", 49, "bool", 0]];
}

export class JsonbIterator extends Struct {
  container: JsonbContainer = null;
  nElems: number = 0;
  /** Pseudo-array scalar value? */
  isScalar: boolean = false;
  /** JEntrys for child nodes */
  children: Arr<JEntry> = null;
  dataProper: Ptr = null;
  curIndex: number = 0;
  curDataOffset: number = 0;
  curValueOffset: number = 0;
  state: JsonbIterState = 0;
  parent: JsonbIterator = null;
  $copy(s: any): void { this.container = s.container; this.nElems = s.nElems; this.isScalar = s.isScalar; this.children = s.children; this.dataProper = s.dataProper; this.curIndex = s.curIndex; this.curDataOffset = s.curDataOffset; this.curValueOffset = s.curValueOffset; this.state = s.state; this.parent = s.parent; }
  $clear(): void { this.container = null; this.nElems = 0; this.isScalar = false; this.children = null; this.dataProper = null; this.curIndex = 0; this.curDataOffset = 0; this.curValueOffset = 0; this.state = 0; this.parent = null; }
  static at(p: JsonbIterator, i: number): JsonbIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["container", 0, "ptr", 0], ["nElems", 8, "u32", 0], ["isScalar", 12, "bool", 0], ["children", 16, "ptr", 0], ["dataProper", 24, "ptr", 0], ["curIndex", 32, "i32", 0], ["curDataOffset", 36, "u32", 0], ["curValueOffset", 40, "u32", 0], ["state", 44, "e32", 0], ["parent", 48, "ptr", 0]];
}
