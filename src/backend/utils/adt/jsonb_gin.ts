// jsonb_gin.c
//  GIN support functions for jsonb
//
// Copyright (c) 2014-2026, PostgreSQL Global Development Group
//
// We provide two opclasses for jsonb indexing: jsonb_ops and jsonb_path_ops.
// For their description see json.sgml and comments in jsonb.h.
//
// The operators support, among the others, "jsonb @? jsonpath" and
// "jsonb @@ jsonpath".  Expressions containing these operators are easily
// expressed through each other.
//
// jb @? 'path' <=> jb @@ 'EXISTS(path)'
// jb @@ 'expr' <=> jb @? '$ ? (expr)'
//
// Thus, we're going to consider only @@ operator, while regarding @? operator
// the same is true for jb @@ 'EXISTS(path)'.
//
// Result of jsonpath query extraction is a tree, which leaf nodes are index
// entries and non-leaf nodes are AND/OR logical expressions.  Basically we
// extract following statements out of jsonpath:
//
// 1) "accessors_chain = const",
// 2) "EXISTS(accessors_chain)".
//
// Accessors chain may consist of .key, [*] and [index] accessors.  jsonb_ops
// additionally supports .* and .**.
//
// For now, both jsonb_ops and jsonb_path_ops supports only statements of
// the 1st find.  jsonb_ops might also support statements of the 2nd kind,
// but given we have no statistics keys extracted from accessors chain
// are likely non-selective.  Therefore, we choose to not confuse optimizer
// and skip statements of the 2nd kind altogether.  In future versions that
// might be changed.
//
// In jsonb_ops statement of the 1st kind is split into expression of AND'ed
// keys and const.  Sometimes const might be interpreted as both value or key
// in jsonb_ops.  Then statement of 1st kind is decomposed into the expression
// below.
//
// key1 AND key2 AND ... AND keyN AND (const_as_value OR const_as_key)
//
// jsonb_path_ops transforms each statement of the 1st kind into single hash
// entry below.
//
// HASH(key1, key2, ... , keyN, const)
//
// Despite statements of the 2nd kind are not supported by both jsonb_ops and
// jsonb_path_ops, EXISTS(path) expressions might be still supported,
// when statements of 1st kind could be extracted out of their filters.
//
// IDENTIFICATION
//   src/backend/utils/adt/jsonb_gin.c
import { lappend } from '../../nodes/list.ts';
import { deconstruct_array_builtin } from './arrayfuncs.ts';
import { JsonbHashScalarValue, JsonbIteratorInit, JsonbIteratorNext } from './jsonb_util.ts';
import { jspGetArg, jspGetLeftArg, jspGetNext, jspGetRightArg, jspGetString, jspInit } from './jsonpath.ts';
import { NumericData, numeric_normalize } from './numeric.ts';
import { varstr_cmp } from './varlena.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { GIN_FALSE, GIN_MAYBE, GIN_SEARCH_MODE_ALL, GIN_TRUE } from '../../../include/access/gin.ts';
import { GinTernaryValueGetDatum } from '../../../include/access/gin.inline.ts';
import { VARHDRSZ } from '../../../include/c.ts';
import { C_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { TEXTOID } from '../../../include/catalog/pg_type_d.ts';
import { hash_any } from '../../../include/common/hashfn.inline.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth_cell } from '../../../include/nodes/pg_list.inline.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { JGINFLAG_BOOL, JGINFLAG_HASHED, JGINFLAG_KEY, JGINFLAG_NULL, JGINFLAG_NUM, JGINFLAG_STR, JGIN_MAXLENGTH, JsonbContainsStrategyNumber, JsonbExistsAllStrategyNumber, JsonbExistsAnyStrategyNumber, JsonbExistsStrategyNumber, JsonbJsonpathExistsStrategyNumber, JsonbJsonpathPredicateStrategyNumber, JsonbValue, WJB_BEGIN_ARRAY, WJB_BEGIN_OBJECT, WJB_DONE, WJB_ELEM, WJB_END_ARRAY, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvBool, jbvNull, jbvNumeric, jbvString } from '../../../include/utils/jsonb.ts';
import { DatumGetJsonbP } from '../../../include/utils/jsonb.inline.ts';
import { JSONPATH_LAX, JsonPathItem, jpiAnd, jpiAny, jpiAnyArray, jpiAnyKey, jpiBool, jpiCurrent, jpiEqual, jpiExists, jpiFilter, jpiIndexArray, jpiKey, jpiNot, jpiNotEqual, jpiNull, jpiNumeric, jpiOr, jpiRoot, jpiString } from '../../../include/utils/jsonpath.ts';
import { DatumGetJsonPathP } from '../../../include/utils/jsonpath.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocOf, arrAt, asArr, compareBytes, elemAt, fieldBox, memcpy, newArray, newBytes, readU32, reallocArr, samePtr, struct, toBytes, toInt8, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetInt32, DatumGetPointer, DatumGetUInt16, DatumGetUInt32, Int32GetDatum, SET_VARSIZE, UInt32GetDatum, VARDATA, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { strlen } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { GinTernaryValue } from '../../../include/access/gin.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Jsonb, JsonbIterator, JsonbIteratorToken } from '../../../include/utils/jsonb.ts';
import type { JsonPath, JsonPathItemType } from '../../../include/utils/jsonpath.ts';

export const JSP_GIN_OR: number = 0;
export const JSP_GIN_AND: number = 1;
export const JSP_GIN_ENTRY: number = 2;

export type JsonPathGinNodeType = number;

export type JsonPathGinAddPathItemFunc = (a0: JsonPathGinPath, a1: JsonPathItem) => boolean;

export type JsonPathGinExtractNodesFunc = (a0: JsonPathGinContext, a1: JsonPathGinPath, a2: JsonbValue, a3: List) => List;

export class PathHashStack extends Struct {
  hash$v: number = 0;
  hash$p: Arr<number> = null;
  get hash(): number { const p = this.hash$p; return p === null ? this.hash$v : p[0]; }
  set hash(v: number) { const p = this.hash$p; if (p === null) this.hash$v = v; else p[0] = v; }
  get hash$(): Arr<number> { return (this.hash$p ??= fieldBox(this.hash$v, "u32")); }
  parent: PathHashStack = null;
  $copy(s: any): void { this.hash = s.hash; this.parent = s.parent; }
  $clear(): void { this.hash = 0; this.parent = null; }
  static at(p: PathHashStack, i: number): PathHashStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["hash", 0, "u32", 0], ["parent", 8, "ptr", 0]];
}

/** Buffer for GIN entries */
export class GinEntries extends Struct {
  buf: Arr<Datum> = null;
  count: number = 0;
  allocated: number = 0;
  $copy(s: any): void { this.buf = s.buf; this.count = s.count; this.allocated = s.allocated; }
  $clear(): void { this.buf = null; this.count = 0; this.allocated = 0; }
  static at(p: GinEntries, i: number): GinEntries { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["buf", 0, "ptr", 0], ["count", 8, "i32", 0], ["allocated", 12, "i32", 0]];
}

/** Node in jsonpath expression tree */
export class JsonPathGinNode extends Struct {
  type: number = 0;
  val: JsonPathGinNode_val = new JsonPathGinNode_val();
  args: Arr<JsonPathGinNode> = null;
  $copy(s: any): void { this.type = s.type; this.val.$set(s.val); }
  $clear(): void { this.type = 0; this.val.$zero(); }
  static at(p: JsonPathGinNode, i: number): JsonPathGinNode { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["val", 8, "obj", 0, () => JsonPathGinNode_val], ["args", 16, "ptr[]", -1]];
}

export class JsonPathGinNode_val extends Struct {
  /** valid for OR and AND nodes */
  nargs: number = 0;
  get entryIndex(): number { return this.nargs; }
  set entryIndex(v: number) { this.nargs = v; }
  entryDatum: Datum = 0;
  $copy(s: any): void { this.nargs = s.nargs; this.entryDatum = s.entryDatum; }
  $clear(): void { this.nargs = 0; this.entryDatum = 0; }
  static at(p: JsonPathGinNode_val, i: number): JsonPathGinNode_val { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["nargs", 0, "i32", 0], ["entryDatum", 0, "datum", 0]];
}

/**
 * jsonb_ops entry extracted from jsonpath item.  Corresponding path item
 * may be: '.key', '.*', '.**', '[index]' or '[*]'.
 * Entry type is stored in 'type' field.
 */
export class JsonPathGinPathItem extends Struct {
  parent: JsonPathGinPathItem = null;
  /** key name (for '.key' path item) or NULL */
  keyName: Datum = 0;
  /** type of jsonpath item */
  type: JsonPathItemType = 0;
  $copy(s: any): void { this.parent = s.parent; this.keyName = s.keyName; this.type = s.type; }
  $clear(): void { this.parent = null; this.keyName = 0; this.type = 0; }
  static at(p: JsonPathGinPathItem, i: number): JsonPathGinPathItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["parent", 0, "ptr", 0], ["keyName", 8, "datum", 0], ["type", 16, "e32", 0]];
}

/** GIN representation of the extracted json path */
export class JsonPathGinPath extends Struct {
  /** list of path items (jsonb_ops) */
  items$v: JsonPathGinPathItem = null;
  items$p: Arr<JsonPathGinPathItem> = null;
  get items(): JsonPathGinPathItem { const p = this.items$p; return p === null ? this.items$v : p[0]; }
  set items(v: JsonPathGinPathItem) { const p = this.items$p; if (p === null) this.items$v = v; else p[0] = v; }
  get items$(): Arr<JsonPathGinPathItem> { return (this.items$p ??= fieldBox(this.items$v, "ptr")); }
  /** hash of the path (jsonb_path_ops) */
  hash$v: number = 0;
  hash$p: Arr<number> = null;
  get hash(): number { const p = this.hash$p; return p === null ? this.hash$v : p[0]; }
  set hash(v: number) { const p = this.hash$p; if (p === null) this.hash$v = v; else p[0] = v; }
  get hash$(): Arr<number> { return (this.hash$p ??= fieldBox(this.hash$v, "u32")); }
  $copy(s: any): void { this.items = s.items; this.hash = s.hash; }
  $clear(): void { this.items = null; this.hash = 0; }
  static at(p: JsonPathGinPath, i: number): JsonPathGinPath { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["items", 0, "ptr", 0], ["hash", 0, "u32", 0]];
}

/** Context for jsonpath entries extraction */
export class JsonPathGinContext extends Struct {
  add_path_item: (a0: JsonPathGinPath, a1: JsonPathItem) => boolean = null;
  extract_nodes: (a0: JsonPathGinContext, a1: JsonPathGinPath, a2: JsonbValue, a3: List) => List = null;
  lax: boolean = false;
  $copy(s: any): void { this.add_path_item = s.add_path_item; this.extract_nodes = s.extract_nodes; this.lax = s.lax; }
  $clear(): void { this.add_path_item = null; this.extract_nodes = null; this.lax = false; }
  static at(p: JsonPathGinContext, i: number): JsonPathGinContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["add_path_item", 0, "ptr", 0], ["extract_nodes", 8, "ptr", 0], ["lax", 16, "bool", 0]];
}

/** For error reports. */
const $c = 'jsonb_gin.c';

// Buffer for GIN entries

// Node in jsonpath expression tree

// valid for OR and AND nodes

// index in GinEntries array, valid for ENTRY
// nodes after entries output

// path hash or key name/scalar, valid for
// ENTRY nodes before entries output

// valid for OR and AND
// nodes

// jsonb_ops entry extracted from jsonpath item.  Corresponding path item
// may be: '.key', '.*', '.**', '[index]' or '[*]'.
// Entry type is stored in 'type' field.

// key name (for '.key' path item) or NULL

// type of jsonpath item

// GIN representation of the extracted json path

// list of path items (jsonb_ops)

// hash of the path (jsonb_path_ops)

// Callback, which stores information about path item into JsonPathGinPath

// Callback, which extracts set of nodes from statement of 1st kind
// (scalar != NULL) or statement of 2nd kind (scalar == NULL).

// Context for jsonpath entries extraction

/** Initialize GinEntries struct */
export function init_gin_entries(entries: GinEntries, preallocated: number): void {
  entries.allocated = preallocated;
  entries.buf = preallocated ? newArray<Datum>(preallocated, 0) : null;
  entries.count = 0;
}

/** Add new entry to GinEntries */
export function add_gin_entry(entries: GinEntries, entry: Datum): number {
  const id: number = entries.count;
  if (entries.count >= entries.allocated) {
    if (entries.allocated) {
      entries.allocated = entries.allocated * 2;
      entries.buf = reallocArr(entries.buf, "datum", 8 * entries.allocated);
    } else {
      entries.allocated = 8;
      entries.buf = newArray<Datum>(entries.allocated, 0);
    }
  }
  entries.buf[entries.count++] = entry;
  return id;
}

/** jsonb_ops GIN opclass support functions */
export function gin_compare_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  const a = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)), b = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  // Compare text as bttextcmp does, but always using C collation
  const u = a.$m.u8, v = b.$m.u8, n = VARSIZE_ANY_EXHDR(a), k = VARSIZE_ANY_EXHDR(b);
  const result = compareBytes(u, a.$o + (u[a.$o] & 1 ? 1 : 4), v, b.$o + (v[b.$o] & 1 ? 1 : 4), n < k ? n : k);
  return result !== 0 ? result : n < k ? -1 : n > k ? 1 : 0;
}

export function gin_extract_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const total: number = readU32(VARDATA(jb)) & 0xfffffff | 0;
  const it = [null] as Arr<JsonbIterator>;
  let r: JsonbIteratorToken = 0;
  // If the root level is empty, we certainly have no keys
  if (total === 0) {
    nentries[0] = 0;
    return 0;
  }
  const entries = new GinEntries();
  // Otherwise, use 2 * root count as initial estimate of result size
  init_gin_entries(entries, 2 * total);
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  while ((r = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    switch (r) {
      case WJB_KEY:
        add_gin_entry(entries, make_scalar_key(v, true));
        break;
      case WJB_ELEM:
        // Pretend string array elements are keys, see jsonb.h
        add_gin_entry(entries, make_scalar_key(v, v.type === jbvString));
        break;
      case WJB_VALUE:
        add_gin_entry(entries, make_scalar_key(v, false));
        break;
      default:
        // we can ignore structural items
        break;
    }
  }
  nentries[0] = entries.count;
  return entries.buf ?? 0;
}

/** Append JsonPathGinPathItem to JsonPathGinPath (jsonb_ops) */
export function jsonb_ops__add_path_item(path: JsonPathGinPath, jsp: JsonPathItem): boolean {
  let pentry: JsonPathGinPathItem = null;
  let keyName: Datum = 0;
  switch (jsp.type) {
    case jpiRoot:
      path.items = null; // reset path
      return true;
    case jpiKey:
      {
        const len = [0];
        const key: Ptr = jspGetString(jsp, len);
        keyName = make_text_key(JGINFLAG_KEY, key, len[0]);
        break;
      }
    case jpiAny:
    case jpiAnyKey:
    case jpiAnyArray:
    case jpiIndexArray:
      keyName = 0;
      break;
    default:
      // other path items like item methods are not supported
      return false;
  }
  pentry = new JsonPathGinPathItem();
  pentry.type = jsp.type;
  pentry.keyName = keyName;
  pentry.parent = path.items;
  path.items = pentry;
  return true;
}

/** Combine existing path hash with next key hash (jsonb_path_ops) */
export function jsonb_path_ops__add_path_item(path: JsonPathGinPath, jsp: JsonPathItem): boolean {
  switch (jsp.type) {
    case jpiRoot:
      path.hash = 0; // reset path hash
      return true;
    case jpiKey:
      {
        const jbv = new JsonbValue();
        jbv.type = jbvString;
        jbv.val.string.val = jspGetString(jsp, jbv.val.string.len$);
        JsonbHashScalarValue(jbv, path.hash$);
        return true;
      }
    case jpiIndexArray:
    case jpiAnyArray:
      return true; // path hash is unchanged
    default:
      // other items (wildcard paths, item methods) are not supported
      return false;
  }
}

export function make_jsp_entry_node(entry: Datum): JsonPathGinNode {
  const node: JsonPathGinNode = allocOf(JsonPathGinNode, 16 /* args */);
  node.type = JSP_GIN_ENTRY;
  node.val.entryDatum = entry;
  return node;
}

export function make_jsp_entry_node_scalar(scalar: JsonbValue, iskey: boolean): JsonPathGinNode {
  return make_jsp_entry_node(make_scalar_key(scalar, iskey));
}

export function make_jsp_expr_node(type: number, nargs: number): JsonPathGinNode {
  const node: JsonPathGinNode = allocOf(JsonPathGinNode, 16 /* args */ + 8 * nargs);
  node.type = type;
  node.val.nargs = nargs;
  return node;
}

export function make_jsp_expr_node_args(type: number, args: List): JsonPathGinNode {
  const node: JsonPathGinNode = make_jsp_expr_node(type, list_length(args));
  let lc: ListCell = null;
  let i: number = 0;
  for (let lc__state = { l: args, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    node.args[i++] = lc.ptr_value;
  }
  return node;
}

export function make_jsp_expr_node_binary(type: number, arg1: JsonPathGinNode, arg2: JsonPathGinNode): JsonPathGinNode {
  const node: JsonPathGinNode = make_jsp_expr_node(type, 2);
  node.args[0] = arg1;
  node.args[1] = arg2;
  return node;
}

/** Append a list of nodes from the jsonpath (jsonb_ops). */
export function jsonb_ops__extract_nodes(cxt: JsonPathGinContext, path: JsonPathGinPath, scalar: JsonbValue, nodes: List): List {
  let pentry: JsonPathGinPathItem = null;
  if (scalar) {
    let node: JsonPathGinNode = null;
    // Append path entry nodes only if scalar is provided.  See header
    // comment for details.
    for (pentry = path.items; pentry; pentry = pentry.parent) {
      if (pentry.type === jpiKey) {
        // only keys are indexed
        nodes = lappend(nodes, make_jsp_entry_node(pentry.keyName));
      }
    }
    // Append scalar node for equality queries.
    if (scalar.type === jbvString) {
      const last: JsonPathGinPathItem = path.items;
      let key_entry: GinTernaryValue = 0;
      // Assuming that jsonb_ops interprets string array elements as
      // keys, we may extract key or non-key entry or even both.  In the
      // latter case we create OR-node.  It is possible in lax mode
      // where arrays are automatically unwrapped, or in strict mode for
      // jpiAny items.  Also, root scalars are stored as single-element
      // arrays, so those will be key entries.
      if (cxt.lax) {
        key_entry = GIN_MAYBE;
      } else if (last === null) {
        // root ($)
        key_entry = GIN_TRUE;
      } else if (last.type === jpiAnyArray || last.type === jpiIndexArray) {
        key_entry = GIN_TRUE;
      } else if (last.type === jpiAny) {
        key_entry = GIN_MAYBE;
      } else {
        key_entry = GIN_FALSE;
      }
      if (key_entry === GIN_MAYBE) {
        const n1: JsonPathGinNode = make_jsp_entry_node_scalar(scalar, true);
        const n2: JsonPathGinNode = make_jsp_entry_node_scalar(scalar, false);
        node = make_jsp_expr_node_binary(JSP_GIN_OR, n1, n2);
      } else {
        node = make_jsp_entry_node_scalar(scalar, key_entry === GIN_TRUE);
      }
    } else {
      node = make_jsp_entry_node_scalar(scalar, false);
    }
    nodes = lappend(nodes, node);
  }
  return nodes;
}

/** Append a list of nodes from the jsonpath (jsonb_path_ops). */
export function jsonb_path_ops__extract_nodes(cxt: JsonPathGinContext, path: JsonPathGinPath, scalar: JsonbValue, nodes: List): List {
  if (scalar) {
    // append path hash node for equality queries
    const hash = [path.hash];
    JsonbHashScalarValue(scalar, hash);
    return lappend(nodes, make_jsp_entry_node(UInt32GetDatum(hash[0])));
  } else {
    // jsonb_path_ops doesn't support EXISTS queries => nothing to append
    return nodes;
  }
}

/**
 * Extract a list of expression nodes that need to be AND-ed by the caller.
 * Extracted expression is 'path == scalar' if 'scalar' is non-NULL, and
 * 'EXISTS(path)' otherwise.
 */
export function extract_jsp_path_expr_nodes(cxt: JsonPathGinContext, path: JsonPathGinPath, jsp: JsonPathItem, scalar: JsonbValue): List {
  let nodes: List = null;
  const next = new JsonPathItem();
  for (;;) {
    switch (jsp.type) {
      case jpiCurrent:
        break;
      case jpiFilter:
        {
          let filter: JsonPathGinNode = null;
          const arg = new JsonPathItem();
          jspGetArg(jsp, arg);
          filter = extract_jsp_bool_expr(cxt, path.$clone(), arg, false);
          if (filter) {
            nodes = lappend(nodes, filter);
          }
          break;
        }
      default:
        if (!cxt.add_path_item(path, jsp)) {
          // Path is not supported by the index opclass, return only
          // the extracted filter nodes.
          return nodes;
        }
        break;
    }
    if (!jspGetNext(jsp, next)) {
      break;
    }
    jsp = next;
  }
  // Append nodes from the path expression itself to the already extracted
  // list of filter nodes.
  return cxt.extract_nodes(cxt, path.$clone(), scalar, nodes);
}

/**
 * Extract an expression node from one of following jsonpath path expressions:
 *   EXISTS(jsp)    (when 'scalar' is NULL)
 *   jsp == scalar  (when 'scalar' is not NULL).
 * Returns NULL if no usable filter expression can be extracted.
 *
 * The current path (@) is passed in 'path'.
 */
export function extract_jsp_path_expr(cxt: JsonPathGinContext, path: JsonPathGinPath, jsp: JsonPathItem, scalar: JsonbValue): JsonPathGinNode {
  // extract a list of nodes to be AND-ed
  const nodes: List = extract_jsp_path_expr_nodes(cxt, path.$clone(), jsp, scalar);
  if (nodes === null) {
    // no nodes were extracted => full scan is needed for this path
    return null;
  }
  if (list_length(nodes) === 1) {
    return list_nth_cell(nodes, 0).ptr_value; // avoid extra AND-node
  }
  // construct AND-node for path with filters
  return make_jsp_expr_node_args(JSP_GIN_AND, nodes);
}

/**
 * Recursively extract a GIN qual from the boolean jsonpath expression.
 * Returns NULL if no usable indexqual can be extracted.
 */
export function extract_jsp_bool_expr(cxt: JsonPathGinContext, path: JsonPathGinPath, jsp: JsonPathItem, not: boolean): JsonPathGinNode {
  check_stack_depth();
  switch (jsp.type) {
    case jpiAnd: // expr && expr
    case jpiOr: // expr || expr
      {
        // We use De Morgan's laws to handle a passed-down NOT
        const is_and: boolean = (+not ^ +(jsp.type === jpiAnd)) !== 0;
        let larg: JsonPathGinNode = null;
        let rarg: JsonPathGinNode = null;
        let type: number = 0;
        const arg = new JsonPathItem();
        jspGetLeftArg(jsp, arg);
        larg = extract_jsp_bool_expr(cxt, path.$clone(), arg, not);
        jspGetRightArg(jsp, arg);
        rarg = extract_jsp_bool_expr(cxt, path.$clone(), arg, not);
        if (larg === null || rarg === null) {
          // For OR, we have to fail if either arm is unsupported.
          // For AND, we can just ignore the unsupported arm and
          // apply the supported one, relying on indexscan qual
          // recheck to reject rows that don't match the other arm.
          if (!is_and) {
            return null;
          }
          return larg ? larg : rarg;
        }
        type = (is_and ? JSP_GIN_AND : JSP_GIN_OR) >>> 0;
        return make_jsp_expr_node_binary(type, larg, rarg);
      }
    case jpiNot: // !expr
      {
        const arg = new JsonPathItem();
        jspGetArg(jsp, arg);
        // extract child expression inverting 'not' flag
        return extract_jsp_bool_expr(cxt, path.$clone(), arg, !not);
      }
    case jpiExists: // EXISTS(path)
      {
        if (not) {
          return null; // NOT EXISTS is not supported
        }
        const arg = new JsonPathItem();
        jspGetArg(jsp, arg);
        return extract_jsp_path_expr(cxt, path.$clone(), arg, null);
      }
    case jpiNotEqual:
      // 'not' == true case is not supported here because '!(path !=
      // scalar)' is not equivalent to 'path == scalar' in the general
      // case because of sequence comparison semantics: 'path == scalar'
      // === 'EXISTS (path, @ == scalar)', '!(path != scalar)' ===
      // 'FOR_ALL(path, @ == scalar)'. So, we should translate '!(path
      // != scalar)' into GIN query 'path == scalar || EMPTY(path)', but
      // 'EMPTY(path)' queries are not supported by the both jsonb
      // opclasses.  However in strict mode we could omit 'EMPTY(path)'
      // part if the path can return exactly one item (it does not
      // contain wildcard accessors or item methods like .keyvalue()
      // etc.).
      return null;
    case jpiEqual: // path == scalar
      {
        let path_item: JsonPathItem = null;
        let scalar_item: JsonPathItem = null;
        // Can't support !(x == y)
        if (not) {
          return null;
        }
        const left_item = new JsonPathItem();
        jspGetLeftArg(jsp, left_item);
        const right_item = new JsonPathItem();
        jspGetRightArg(jsp, right_item);
        // To build an indexqual, one side must be a simple scalar
        if (left_item.type >= jpiNull && left_item.type <= jpiBool && !(left_item.nextPos > 0)) {
          scalar_item = left_item;
          path_item = right_item;
        } else if (right_item.type >= jpiNull && right_item.type <= jpiBool && !(right_item.nextPos > 0)) {
          scalar_item = right_item;
          path_item = left_item;
        } else {
          return null;
        }
        const scalar = new JsonbValue();
        switch (scalar_item.type) {
          case jpiNull:
            scalar.type = jbvNull;
            break;
          case jpiBool:
            scalar.type = jbvBool;
            scalar.val.boolean = scalar_item.content.value.data.$i8(0) !== 0;
            break;
          case jpiNumeric:
            scalar.type = jbvNumeric;
            scalar.val.numeric = NumericData.of(scalar_item.content.value.data);
            break;
          case jpiString:
            scalar.type = jbvString;
            scalar.val.string.val = scalar_item.content.value.data;
            scalar.val.string.len = scalar_item.content.value.datalen;
            break;
          default:
            throw elog(21, $c, 722, 'extract_jsp_bool_expr')("invalid scalar jsonpath item type: %d", scalar_item.type);
            return null;
        }
        return extract_jsp_path_expr(cxt, path.$clone(), path_item, scalar);
      }
    default:
      return null; // not a boolean expression
  }
}

/** Recursively emit all GIN entries found in the node tree */
export function emit_jsp_gin_entries(node: JsonPathGinNode, entries: GinEntries): void {
  check_stack_depth();
  switch (node.type) {
    case JSP_GIN_ENTRY:
      // replace datum with its index in the array
      node.val.entryIndex = add_gin_entry(entries, node.val.entryDatum);
      break;
    case JSP_GIN_OR:
    case JSP_GIN_AND:
      {
        let i: number = 0;
        for (i = 0; i < node.val.nargs; i++) {
          emit_jsp_gin_entries(node.args[i], entries);
        }
        break;
      }
  }
}

/**
 * Recursively extract GIN entries from jsonpath query.
 * Root expression node is put into (*extra_data)[0].
 */
export function extract_jsp_query(jp: JsonPath, strat: StrategyNumber, pathOps: boolean, nentries: Arr<number>, extra_data: Arr<Arr<any>>): Arr<Datum> {
  let node: JsonPathGinNode = null;
  const cxt = new JsonPathGinContext();
  cxt.lax = (jp.header & JSONPATH_LAX) >>> 0 !== 0;
  if (pathOps) {
    cxt.add_path_item = jsonb_path_ops__add_path_item;
    cxt.extract_nodes = jsonb_path_ops__extract_nodes;
  } else {
    cxt.add_path_item = jsonb_ops__add_path_item;
    cxt.extract_nodes = jsonb_ops__extract_nodes;
  }
  const root = new JsonPathItem();
  jspInit(root, jp);
  const path = struct(JsonPathGinPath, { items: null });
  node = strat === JsonbJsonpathExistsStrategyNumber ? extract_jsp_path_expr(cxt, path.$clone(), root, null) : extract_jsp_bool_expr(cxt, path.$clone(), root, false);
  if (node === null) {
    nentries[0] = 0;
    return null;
  }
  const entries = new GinEntries();
  emit_jsp_gin_entries(node, entries);
  nentries[0] = entries.count;
  if (nentries[0] === 0) {
    return null;
  }
  extra_data[0] = newArray(entries.count, null);
  extra_data[0][0] = node;
  return entries.buf;
}

/**
 * Recursively execute jsonpath expression.
 * 'check' is a bool[] or a GinTernaryValue[] depending on 'ternary' flag.
 */
export function execute_jsp_gin_node(node: JsonPathGinNode, check: any, ternary: boolean): GinTernaryValue {
  let res: GinTernaryValue = 0;
  let v: GinTernaryValue = 0;
  let i: number = 0;
  switch (node.type) {
    case JSP_GIN_AND:
      res = GIN_TRUE;
      for (i = 0; i < node.val.nargs; i++) {
        v = execute_jsp_gin_node(node.args[i], check, ternary);
        if (v === GIN_FALSE) {
          return GIN_FALSE;
        } else if (v === GIN_MAYBE) {
          res = GIN_MAYBE;
        }
      }
      return res;
    case JSP_GIN_OR:
      res = GIN_FALSE;
      for (i = 0; i < node.val.nargs; i++) {
        v = execute_jsp_gin_node(node.args[i], check, ternary);
        if (v === GIN_TRUE) {
          return GIN_TRUE;
        } else if (v === GIN_MAYBE) {
          res = GIN_MAYBE;
        }
      }
      return res;
    case JSP_GIN_ENTRY:
      {
        const index: number = node.val.entryIndex;
        if (ternary) {
          return toBytes(check).$i8(index);
        } else {
          return toInt8(asArr(check, "bool")[index] ? GIN_TRUE : GIN_FALSE);
        }
      }
    default:
      throw elog(21, $c, 860, 'execute_jsp_gin_node')("invalid jsonpath gin node type: %d", node.type);
      return GIN_FALSE; // keep compiler quiet
  }
}

export function gin_extract_jsonb_query(fcinfo: FunctionCallInfoBaseData): Datum {
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const searchMode: Arr<number> = asArr(DatumGetPointer(fcinfo.args[6].value), "i32");
  let entries: Arr<Datum> = null;
  if (strategy === JsonbContainsStrategyNumber) {
    // Query is a jsonb, so just apply gin_extract_jsonb...
    entries = DatumGetPointer(DirectFunctionCall2Coll(gin_extract_jsonb, 0, fcinfo.args[0].value, nentries ?? 0));
    // ...although "contains {}" requires a full index scan
    if (nentries[0] === 0) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else if (strategy === JsonbExistsStrategyNumber) {
    // Query is a text string, which we treat as a key
    const query: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
    nentries[0] = 1;
    entries = newArray<Datum>(1, 0);
    entries[0] = make_text_key(JGINFLAG_KEY, VARDATA_ANY(query), VARSIZE_ANY_EXHDR(query) | 0);
  } else if (strategy === JsonbExistsAnyStrategyNumber || strategy === JsonbExistsAllStrategyNumber) {
    // Query is a text array; each element is treated as a key
    const query: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[0].value)));
    const key_datums = [null] as Arr<Arr<Datum>>;
    const key_nulls = [null] as Arr<Arr<boolean>>;
    const key_count = [0];
    let i: number = 0;
    let j: number = 0;
    deconstruct_array_builtin(query, TEXTOID, key_datums, key_nulls, key_count);
    entries = newArray<Datum>(key_count[0], 0);
    for (i = 0, j = 0; i < key_count[0]; i++) {
      // Nulls in the array are ignored
      if (key_nulls[0][i]) {
        continue;
      }
      // We rely on the array elements not being toasted
      entries[j++] = make_text_key(JGINFLAG_KEY, VARDATA_ANY(DatumGetPointer(key_datums[0][i])), VARSIZE_ANY_EXHDR(DatumGetPointer(key_datums[0][i])) | 0);
    }
    nentries[0] = j;
    // ExistsAll with no keys should match everything
    if (j === 0 && strategy === JsonbExistsAllStrategyNumber) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else if (strategy === JsonbJsonpathPredicateStrategyNumber || strategy === JsonbJsonpathExistsStrategyNumber) {
    const jp: JsonPath = DatumGetJsonPathP(fcinfo.args[0].value);
    const extra_data: Arr<Arr<any>> = DatumGetPointer(fcinfo.args[4].value);
    entries = extract_jsp_query(jp, strategy, false, nentries, extra_data);
    if (entries === null) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else {
    throw elog(21, $c, 939, 'gin_extract_jsonb_query')("unrecognized strategy number: %d", strategy);
    entries = null; // keep compiler quiet
  }
  return entries ?? 0;
}

export function gin_consistent_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[0].value), "bool");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const extra_data: Arr<any> = DatumGetPointer(fcinfo.args[4].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[5].value), "bool");
  let res: boolean = true;
  let i: number = 0;
  if (strategy === JsonbContainsStrategyNumber) {
    // We must always recheck, since we can't tell from the index whether
    // the positions of the matched items match the structure of the query
    // object.  (Even if we could, we'd also have to worry about hashed
    // keys and the index's failure to distinguish keys from string array
    // elements.)  However, the tuple certainly doesn't match unless it
    // contains all the query keys.
    recheck[0] = true;
    for (i = 0; i < nkeys; i++) {
      if (!check[i]) {
        res = false;
        break;
      }
    }
  } else if (strategy === JsonbExistsStrategyNumber) {
    // Although the key is certainly present in the index, we must recheck
    // because (1) the key might be hashed, and (2) the index match might
    // be for a key that's not at top level of the JSON object.  For (1),
    // we could look at the query key to see if it's hashed and not
    // recheck if not, but the index lacks enough info to tell about (2).
    recheck[0] = true;
    res = true;
  } else if (strategy === JsonbExistsAnyStrategyNumber) {
    // As for plain exists, we must recheck
    recheck[0] = true;
    res = true;
  } else if (strategy === JsonbExistsAllStrategyNumber) {
    // As for plain exists, we must recheck
    recheck[0] = true;
    // ... but unless all the keys are present, we can say "false"
    for (i = 0; i < nkeys; i++) {
      if (!check[i]) {
        res = false;
        break;
      }
    }
  } else if (strategy === JsonbJsonpathPredicateStrategyNumber || strategy === JsonbJsonpathExistsStrategyNumber) {
    recheck[0] = true;
    if (nkeys > 0) {
      res = execute_jsp_gin_node(extra_data[0], typed(check, "bool"), false) !== GIN_FALSE;
    }
  } else {
    throw elog(21, $c, 1025, 'gin_consistent_jsonb')("unrecognized strategy number: %d", strategy);
  }
  return BoolGetDatum(res);
}

export function gin_triconsistent_jsonb(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Ptr = DatumGetPointer(fcinfo.args[0].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const extra_data: Arr<any> = DatumGetPointer(fcinfo.args[4].value);
  let res: GinTernaryValue = GIN_MAYBE;
  let i: number = 0;
  // Note that we never return GIN_TRUE, only GIN_MAYBE or GIN_FALSE; this
  // corresponds to always forcing recheck in the regular consistent
  // function, for the reasons listed there.
  if (strategy === JsonbContainsStrategyNumber || strategy === JsonbExistsAllStrategyNumber) {
    // All extracted keys must be present
    for (i = 0; i < nkeys; i++) {
      if (check.$m.i8[check.$o + i] === GIN_FALSE) {
        res = GIN_FALSE;
        break;
      }
    }
  } else if (strategy === JsonbExistsStrategyNumber || strategy === JsonbExistsAnyStrategyNumber) {
    // At least one extracted key must be present
    res = GIN_FALSE;
    for (i = 0; i < nkeys; i++) {
      if (check.$m.i8[check.$o + i] === GIN_TRUE || check.$m.i8[check.$o + i] === GIN_MAYBE) {
        res = GIN_MAYBE;
        break;
      }
    }
  } else if (strategy === JsonbJsonpathPredicateStrategyNumber || strategy === JsonbJsonpathExistsStrategyNumber) {
    if (nkeys > 0) {
      res = execute_jsp_gin_node(extra_data[0], check, true);
      // Should always recheck the result
      if (res === GIN_TRUE) {
        res = GIN_MAYBE;
      }
    }
  } else {
    throw elog(21, $c, 1090, 'gin_triconsistent_jsonb')("unrecognized strategy number: %d", strategy);
  }
  return GinTernaryValueGetDatum(res);
}

/**
 * jsonb_path_ops GIN opclass support functions
 *
 * In a jsonb_path_ops index, the GIN keys are uint32 hashes, one per JSON
 * value; but the JSON key(s) leading to each value are also included in its
 * hash computation.  This means we can only support containment queries,
 * but the index can distinguish, for example, {"foo": 42} from {"bar": 42}
 * since different hashes will be generated.
 */
export function gin_extract_jsonb_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const total: number = readU32(VARDATA(jb)) & 0xfffffff | 0;
  const it = [null] as Arr<JsonbIterator>;
  let r: JsonbIteratorToken = 0;
  let stack: PathHashStack = null;
  // If the root level is empty, we certainly have no keys
  if (total === 0) {
    nentries[0] = 0;
    return 0;
  }
  const entries = new GinEntries();
  // Otherwise, use 2 * root count as initial estimate of result size
  init_gin_entries(entries, 2 * total);
  const tail = new PathHashStack();
  // We keep a stack of partial hashes corresponding to parent key levels
  tail.parent = null;
  tail.hash = 0;
  stack = tail;
  it[0] = JsonbIteratorInit(jb.root);
  const v = new JsonbValue();
  while ((r = JsonbIteratorNext(it, v, false)) !== WJB_DONE) {
    let parent: PathHashStack = null;
    switch (r) {
      case WJB_BEGIN_ARRAY:
      case WJB_BEGIN_OBJECT:
        // Push a stack level for this object
        parent = stack;
        stack = new PathHashStack();
        // We pass forward hashes from outer nesting levels so that
        // the hashes for nested values will include outer keys as
        // well as their own keys.
        //
        // Nesting an array within another array will not alter
        // innermost scalar element hash values, but that seems
        // inconsequential.
        stack.hash = parent.hash;
        stack.parent = parent;
        break;
      case WJB_KEY:
        // mix this key into the current outer hash
        JsonbHashScalarValue(v, stack.hash$);
        // hash is now ready to incorporate the value
        break;
      case WJB_ELEM:
      case WJB_VALUE:
        // mix the element or value's hash into the prepared hash
        JsonbHashScalarValue(v, stack.hash$);
        // and emit an index entry
        add_gin_entry(entries, UInt32GetDatum(stack.hash));
        // reset hash for next key, value, or sub-object
        stack.hash = stack.parent.hash;
        break;
      case WJB_END_ARRAY:
      case WJB_END_OBJECT:
        // Pop the stack
        parent = stack.parent;
        pfree(stack);
        stack = parent;
        // reset hash for next key, value, or sub-object
        if (stack.parent) {
          stack.hash = stack.parent.hash;
        } else {
          stack.hash = 0;
        }
        break;
      default:
        throw elog(21, $c, 1188, 'gin_extract_jsonb_path')("invalid JsonbIteratorNext rc: %d", r | 0);
    }
  }
  nentries[0] = entries.count;
  return entries.buf ?? 0;
}

export function gin_extract_jsonb_query_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const nentries: Arr<number> = asArr(DatumGetPointer(fcinfo.args[1].value), "i32");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[2].value);
  const searchMode: Arr<number> = asArr(DatumGetPointer(fcinfo.args[6].value), "i32");
  let entries: Arr<Datum> = null;
  if (strategy === JsonbContainsStrategyNumber) {
    // Query is a jsonb, so just apply gin_extract_jsonb_path ...
    entries = DatumGetPointer(DirectFunctionCall2Coll(gin_extract_jsonb_path, 0, fcinfo.args[0].value, nentries ?? 0));
    // ... although "contains {}" requires a full index scan
    if (nentries[0] === 0) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else if (strategy === JsonbJsonpathPredicateStrategyNumber || strategy === JsonbJsonpathExistsStrategyNumber) {
    const jp: JsonPath = DatumGetJsonPathP(fcinfo.args[0].value);
    const extra_data: Arr<Arr<any>> = DatumGetPointer(fcinfo.args[4].value);
    entries = extract_jsp_query(jp, strategy, true, nentries, extra_data);
    if (entries === null) {
      searchMode[0] = GIN_SEARCH_MODE_ALL;
    }
  } else {
    throw elog(21, $c, 1230, 'gin_extract_jsonb_query_path')("unrecognized strategy number: %d", strategy);
    entries = null;
  }
  return entries ?? 0;
}

export function gin_consistent_jsonb_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[0].value), "bool");
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const extra_data: Arr<any> = DatumGetPointer(fcinfo.args[4].value);
  const recheck: Arr<boolean> = asArr(DatumGetPointer(fcinfo.args[5].value), "bool");
  let res: boolean = true;
  let i: number = 0;
  if (strategy === JsonbContainsStrategyNumber) {
    // jsonb_path_ops is necessarily lossy, not only because of hash
    // collisions but also because it doesn't preserve complete
    // information about the structure of the JSON object.  Besides, there
    // are some special rules around the containment of raw scalars in
    // arrays that are not handled here.  So we must always recheck a
    // match.  However, if not all of the keys are present, the tuple
    // certainly doesn't match.
    recheck[0] = true;
    for (i = 0; i < nkeys; i++) {
      if (!check[i]) {
        res = false;
        break;
      }
    }
  } else if (strategy === JsonbJsonpathPredicateStrategyNumber || strategy === JsonbJsonpathExistsStrategyNumber) {
    recheck[0] = true;
    if (nkeys > 0) {
      res = execute_jsp_gin_node(extra_data[0], typed(check, "bool"), false) !== GIN_FALSE;
    }
  } else {
    throw elog(21, $c, 1284, 'gin_consistent_jsonb_path')("unrecognized strategy number: %d", strategy);
  }
  return BoolGetDatum(res);
}

export function gin_triconsistent_jsonb_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const check: Ptr = DatumGetPointer(fcinfo.args[0].value);
  const strategy: StrategyNumber = DatumGetUInt16(fcinfo.args[1].value);
  const nkeys: number = DatumGetInt32(fcinfo.args[3].value);
  const extra_data: Arr<any> = DatumGetPointer(fcinfo.args[4].value);
  let res: GinTernaryValue = GIN_MAYBE;
  let i: number = 0;
  if (strategy === JsonbContainsStrategyNumber) {
    // Note that we never return GIN_TRUE, only GIN_MAYBE or GIN_FALSE;
    // this corresponds to always forcing recheck in the regular
    // consistent function, for the reasons listed there.
    for (i = 0; i < nkeys; i++) {
      if (check.$m.i8[check.$o + i] === GIN_FALSE) {
        res = GIN_FALSE;
        break;
      }
    }
  } else if (strategy === JsonbJsonpathPredicateStrategyNumber || strategy === JsonbJsonpathExistsStrategyNumber) {
    if (nkeys > 0) {
      res = execute_jsp_gin_node(extra_data[0], check, true);
      // Should always recheck the result
      if (res === GIN_TRUE) {
        res = GIN_MAYBE;
      }
    }
  } else {
    throw elog(21, $c, 1332, 'gin_triconsistent_jsonb_path')("unrecognized strategy number: %d", strategy);
  }
  return GinTernaryValueGetDatum(res);
}

/**
 * Construct a jsonb_ops GIN key from a flag byte and a textual representation
 * (which need not be null-terminated).  This function is responsible
 * for hashing overlength text representations; it will add the
 * JGINFLAG_HASHED bit to the flag value if it does that.
 */
export function make_text_key(flag: number, str: Ptr, len: number): Datum {
  let item: Ptr = null;
  if (len > JGIN_MAXLENGTH) {
    let hashval: number = 0;
    hashval = DatumGetUInt32(hash_any(str, len));
    const hashbuf = newBytes(10);
    pg_snprintf(hashbuf, 10, "%08x", hashval);
    str = hashbuf;
    len = 8;
    flag |= JGINFLAG_HASHED;
  }
  // Now build the text Datum.  For simplicity we build a 4-byte-header
  // varlena text Datum here, but we expect it will get converted to short
  // header format when stored in the index.
  item = palloc(VARHDRSZ + len + 1);
  SET_VARSIZE(item, VARHDRSZ + len + 1);
  VARDATA(item).$put(0, flag);
  memcpy(VARDATA(item).$add(1), str, len);
  return item ?? 0;
}

/**
 * Create a textual representation of a JsonbValue that will serve as a GIN
 * key in a jsonb_ops index.  is_key is true if the JsonbValue is a key,
 * or if it is a string array element (since we pretend those are keys,
 * see jsonb.h).
 */
export function make_scalar_key(scalarVal: JsonbValue, is_key: boolean): Datum {
  let item: Datum = 0;
  let cstr_: Ptr = null;
  switch (scalarVal.type) {
    case jbvNull:
      item = make_text_key(JGINFLAG_NULL, $(""), 0);
      break;
    case jbvBool:
      item = make_text_key(JGINFLAG_BOOL, scalarVal.val.boolean ? $("t") : $("f"), 1);
      break;
    case jbvNumeric:
      // A normalized textual representation, free of trailing zeroes,
      // is required so that numerically equal values will produce equal
      // strings.
      //
      // It isn't ideal that numerics are stored in a relatively bulky
      // textual format.  However, it's a notationally convenient way of
      // storing a "union" type in the GIN B-Tree, and indexing Jsonb
      // strings takes precedence.
      cstr_ = numeric_normalize(scalarVal.val.numeric);
      item = make_text_key(JGINFLAG_NUM, cstr_, strlen(cstr_) | 0);
      pfree(cstr_);
      break;
    case jbvString:
      item = make_text_key(toInt8(is_key ? JGINFLAG_KEY : JGINFLAG_STR), scalarVal.val.string.val, scalarVal.val.string.len);
      break;
    default:
      throw elog(21, $c, 1421, 'make_scalar_key')("unrecognized jsonb scalar type: %d", scalarVal.type);
      item = 0; // keep compiler quiet
      break;
  }
  return item;
}
