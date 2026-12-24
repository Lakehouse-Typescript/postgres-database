// jsonpath.c
//  Input/output and supporting routines for jsonpath
//
// jsonpath expression is a chain of path items.  First path item is $, $var,
// literal or arithmetic expression.  Subsequent path items are accessors
// (.key, .*, [subscripts], [*]), filters (? (predicate)) and methods (.type(),
// .size() etc).
//
// For instance, structure of path items for simple expression:
//
//   $.a[*].type()
//
// is pretty evident:
//
//   $ => .a => [*] => .type()
//
// Some path items such as arithmetic operations, predicates or array
// subscripts may comprise subtrees.  For instance, more complex expression
//
//   ($.a + $[1 to 5, 7] ? (@ > 3).double()).type()
//
// have following structure of path items:
//
//       +  =>  .type()
//     ___/ \___
//    /       \
//   $ => .a   $  =>  []  =>  ?  =>  .double()
//             _||_    |
//            /    \   >
//           to    to   / \
//            / \    /   @   3
//           1   5  7
//
// Binary encoding of jsonpath constitutes a sequence of 4-bytes aligned
// variable-length path items connected by links.  Every item has a header
// consisting of item type (enum JsonPathItemType) and offset of next item
// (zero means no next item).  After the header, item may have payload
// depending on item type.  For instance, payload of '.key' accessor item is
// length of key name and key name itself.  Payload of '>' arithmetic operator
// item is offsets of right and left operands.
//
// So, binary representation of sample expression above is:
// (bottom arrows are next links, top lines are argument links)
//
//                 _____
//    _____          ___/____ \        __
//   _ /_    \     _____/__/____ \ \     __    _ /_ \
//  / /  \    \     /  /  /   \ \ \     /  \  / /  \ \
// +(LR)  $ .a  $  [](* to *, * to *) 1 5 7 ?(A)  >(LR)   @ 3 .double() .type()
// |    |  ^  |  ^|             ^|            ^       ^
// |    |__|  |__||________________________||___________________|       |
// |_______________________________________________________________________|
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
// src/backend/utils/adt/jsonpath.c
import { pq_begintypsend, pq_endtypsend, pq_getmsgint, pq_getmsgtext, pq_sendtext } from '../../libpq/pqformat.ts';
import { exprType } from '../../nodes/nodeFuncs.ts';
import { datetime_format_has_tz } from './formatting.ts';
import { escape_json_with_len } from './json.ts';
import { parsejsonpath } from './jsonpath_scan.ts';
import { NumericData, numeric_out } from './numeric.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll } from '../fmgr/fmgr.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString, enlargeStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { DATEOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID } from '../../../include/catalog/pg_type_d.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendint8 } from '../../../include/libpq/pqformat.inline.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { JSONPATH_HDRSZ, JSONPATH_LAX, JSONPATH_VERSION, JSP_REGEX_DOTALL, JSP_REGEX_ICASE, JSP_REGEX_MLINE, JSP_REGEX_QUOTE, JSP_REGEX_WSPACE, JsonPath, JsonPathItem, JsonPathItem_content_array_, JsonPathParseItem_value_array_, jpiAbs, jpiAdd, jpiAnd, jpiAny, jpiAnyArray, jpiAnyKey, jpiBigint, jpiBool, jpiBoolean, jpiCeiling, jpiCurrent, jpiDate, jpiDatetime, jpiDecimal, jpiDiv, jpiDouble, jpiEqual, jpiExists, jpiFilter, jpiFloor, jpiGreater, jpiGreaterOrEqual, jpiIndexArray, jpiInteger, jpiIsUnknown, jpiKey, jpiKeyValue, jpiLast, jpiLess, jpiLessOrEqual, jpiLikeRegex, jpiMinus, jpiMod, jpiMul, jpiNot, jpiNotEqual, jpiNull, jpiNumber, jpiNumeric, jpiOr, jpiPlus, jpiRoot, jpiSize, jpiStartsWith, jpiStrBtrim, jpiStrInitcap, jpiStrLower, jpiStrLtrim, jpiStrReplace, jpiStrRtrim, jpiStrSplitPart, jpiStrUpper, jpiString, jpiStringFunc, jpiSub, jpiSubscript, jpiTime, jpiTimeTz, jpiTimestamp, jpiTimestampTz, jpiType, jpiVariable } from '../../../include/utils/jsonpath.ts';
import { DatumGetJsonPathP } from '../../../include/utils/jsonpath.inline.ts';
import { NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, addrOf, alignDown, arrAt, elemAt, readU32, scalarBox, toInt8, typed } from '../../../runtime/c.ts';
import { CStringGetDatum, DatumGetCString, DatumGetPointer, SET_VARSIZE, VARSIZE } from '../../../runtime/datum.ts';
import { elog, errsave } from '../../../runtime/error.ts';
import { strlen, strncmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForBothState, List } from '../../../include/nodes/pg_list.ts';
import type { String } from '../../../include/nodes/value.ts';
import type { JsonPathItemType, JsonPathParseItem, JsonPathParseResult } from '../../../include/utils/jsonpath.ts';

/** SQL/JSON datatype status: */

export type JsonPathDatatypeStatus = number;
export const jpdsNonDateTime: number = 0;
export const jpdsUnknownDateTime: number = 1;
export const jpdsDateTimeZoned: number = 2;
export const jpdsDateTimeNonZoned: number = 3;

/** Context for jspIsMutableWalker() */
export class JsonPathMutableContext extends Struct {
  /** list of variable names */
  varnames: List = null;
  /** list of variable expressions */
  varexprs: List = null;
  /** status of @ item */
  current: number = 0;
  /** jsonpath is lax or strict */
  lax: boolean = false;
  /** resulting mutability status */
  mutable: boolean = false;
  $copy(s: any): void { this.varnames = s.varnames; this.varexprs = s.varexprs; this.current = s.current; this.lax = s.lax; this.mutable = s.mutable; }
  $clear(): void { this.varnames = null; this.varexprs = null; this.current = 0; this.lax = false; this.mutable = false; }
  static at(p: JsonPathMutableContext, i: number): JsonPathMutableContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["varnames", 0, "ptr", 0], ["varexprs", 8, "ptr", 0], ["current", 16, "e32", 0], ["lax", 20, "bool", 0], ["mutable", 21, "bool", 0]];
}

/** For error reports. */
const $c = 'jsonpath.c';

// INPUT/OUTPUT

/** jsonpath type input function */
export function jsonpath_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: Ptr = DatumGetCString(fcinfo.args[0].value);
  const len: number = strlen(in_) | 0;
  return jsonPathFromCstring(in_, len, fcinfo.context);
}

/**
 * jsonpath type recv function
 *
 * The type is sent as text in binary mode, so this is almost the same
 * as the input function, but it's prefixed with a version number so we
 * can change the binary format sent in future if necessary. For now,
 * only version 1 is supported.
 */
export function jsonpath_recv(fcinfo: FunctionCallInfoBaseData): Datum {
  const buf: StringInfoData = DatumGetPointer(fcinfo.args[0].value);
  const version: number = pq_getmsgint(buf, 1) | 0;
  let str: Ptr = null;
  const nbytes = [0];
  if (version === JSONPATH_VERSION) {
    str = pq_getmsgtext(buf, buf.len - buf.cursor, nbytes);
  } else {
    throw elog(21, $c, 125, 'jsonpath_recv')("unsupported jsonpath version number: %d", version);
  }
  return jsonPathFromCstring(str, nbytes[0], null);
}

/** jsonpath type output function */
export function jsonpath_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: JsonPath = DatumGetJsonPathP(fcinfo.args[0].value);
  return CStringGetDatum(jsonPathToCstring(null, in_, VARSIZE(in_) | 0));
}

/**
 * jsonpath type send function
 *
 * Just send jsonpath as a version number, then a string of text
 */
export function jsonpath_send(fcinfo: FunctionCallInfoBaseData): Datum {
  const in_: JsonPath = DatumGetJsonPathP(fcinfo.args[0].value);
  const version: number = JSONPATH_VERSION;
  const jtext = new StringInfoData();
  initStringInfo(jtext);
  jsonPathToCstring(jtext, in_, VARSIZE(in_) | 0);
  const buf = new StringInfoData();
  pq_begintypsend(buf);
  pq_sendint8(buf, version & 0xff);
  pq_sendtext(buf, jtext.data, jtext.len);
  pfree(jtext.data);
  return pq_endtypsend(buf) ?? 0;
}

/**
 * Converts C-string to a jsonpath value.
 *
 * Uses jsonpath parser to turn string into an AST, then
 * flattenJsonPathParseItem() does second pass turning AST into binary
 * representation of jsonpath.
 */
export function jsonPathFromCstring(in_: Ptr, len: number, escontext: Node): Datum {
  const jsonpath: JsonPathParseResult = parsejsonpath(in_, len, escontext);
  let res: JsonPath = null;
  if (escontext !== null && escontext.type === T_ErrorSaveContext && (escontext as any as ErrorSaveContext).error_occurred) {
    return 0;
  }
  if (jsonpath === null) {
    errsave(escontext, $c, 183, 'jsonPathFromCstring')?.(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "jsonpath", in_));
    return 0;
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  enlargeStringInfo(buf, 4 * len); // estimation
  appendStringInfoSpaces(buf, JSONPATH_HDRSZ);
  if (!flattenJsonPathParseItem(buf, null, escontext, jsonpath.expr, 0, false)) {
    return 0;
  }
  res = JsonPath.of(buf.data);
  SET_VARSIZE(res, buf.len);
  res.header = JSONPATH_VERSION;
  if (jsonpath.lax) {
    res.header = (res.header | JSONPATH_LAX) >>> 0;
  }
  return res ?? 0;
}

/**
 * Converts jsonpath value to a C-string.
 *
 * If 'out' argument is non-null, the resulting C-string is stored inside the
 * StringBuffer.  The resulting string is always returned.
 */
export function jsonPathToCstring(out: StringInfoData, in_: JsonPath, estimated_len: number): Ptr {
  if (out === null) {
    const buf = new StringInfoData();
    out = buf;
    initStringInfo(out);
  }
  enlargeStringInfo(out, estimated_len);
  if ((in_.header & JSONPATH_LAX) >>> 0 === 0) {
    appendStringInfoString(out, $("strict "));
  }
  const v = new JsonPathItem();
  jspInit(v, in_);
  printJsonPathItem(out, v, false, true);
  return out.data;
}

/**
 * Recursive function converting given jsonpath parse item and all its
 * children into a binary representation.
 */
export function flattenJsonPathParseItem(buf: StringInfoData, result: Arr<number>, escontext: Node, item: JsonPathParseItem, nestingLevel: number, insideArraySubscript: boolean): boolean {
  // position from beginning of jsonpath data
  const pos: number = buf.len - JSONPATH_HDRSZ | 0;
  const chld = [0];
  let next: number = 0;
  let argNestingLevel: number = 0;
  check_stack_depth();
  CHECK_FOR_INTERRUPTS();
  appendStringInfoChar(buf, toInt8(item.type));
  // We align buffer to int32 because a series of int32 values often goes
  // after the header, and we want to read them directly by dereferencing
  // int32 pointer (see jspInitByBuffer()).
  alignStringInfoInt(buf);
  // Reserve space for next item pointer.  Actual value will be recorded
  // later, after next and children items processing.
  next = reserveSpaceForItemPointer(buf);
  switch (item.type) {
    case jpiString:
    case jpiVariable:
    case jpiKey:
      appendBinaryStringInfo(buf, typed(item.value.string.len$, "u32"), 4);
      appendBinaryStringInfo(buf, item.value.string.val, item.value.string.len | 0);
      appendStringInfoChar(buf, 0 /* \x0 */);
      break;
    case jpiNumeric:
      appendBinaryStringInfo(buf, item.value.numeric, VARSIZE(item.value.numeric) | 0);
      break;
    case jpiBool:
      appendBinaryStringInfo(buf, typed(item.value.boolean$, "bool"), 1);
      break;
    case jpiAnd:
    case jpiOr:
    case jpiEqual:
    case jpiNotEqual:
    case jpiLess:
    case jpiGreater:
    case jpiLessOrEqual:
    case jpiGreaterOrEqual:
    case jpiAdd:
    case jpiSub:
    case jpiMul:
    case jpiDiv:
    case jpiMod:
    case jpiStartsWith:
    case jpiDecimal:
    case jpiStrReplace:
    case jpiStrSplitPart:
      {
        // First, reserve place for left/right arg's positions, then
        // record both args and sets actual position in reserved
        // places.
        const left: number = reserveSpaceForItemPointer(buf);
        const right: number = reserveSpaceForItemPointer(buf);
        if (item.value.args.left === null) {
          chld[0] = pos;
        } else if (!flattenJsonPathParseItem(buf, chld, escontext, item.value.args.left, nestingLevel + argNestingLevel, insideArraySubscript)) {
          return false;
        }
        arrAt(buf.data.$add(left), "i32")[0] = chld[0] - pos;
        if (item.value.args.right === null) {
          chld[0] = pos;
        } else if (!flattenJsonPathParseItem(buf, chld, escontext, item.value.args.right, nestingLevel + argNestingLevel, insideArraySubscript)) {
          return false;
        }
        arrAt(buf.data.$add(right), "i32")[0] = chld[0] - pos;
      }
      break;
    case jpiLikeRegex:
      {
        let offs: number = 0;
        appendBinaryStringInfo(buf, typed(item.value.like_regex.flags$, "u32"), 4);
        offs = reserveSpaceForItemPointer(buf);
        appendBinaryStringInfo(buf, typed(item.value.like_regex.patternlen$, "u32"), 4);
        appendBinaryStringInfo(buf, item.value.like_regex.pattern, item.value.like_regex.patternlen | 0);
        appendStringInfoChar(buf, 0 /* \x0 */);
        if (!flattenJsonPathParseItem(buf, chld, escontext, item.value.like_regex.expr, nestingLevel, insideArraySubscript)) {
          return false;
        }
        arrAt(buf.data.$add(offs), "i32")[0] = chld[0] - pos;
      }
      break;
    case jpiFilter:
      argNestingLevel++;
    case jpiIsUnknown:
    case jpiNot:
    case jpiPlus:
    case jpiMinus:
    case jpiExists:
    case jpiDatetime:
    case jpiTime:
    case jpiTimeTz:
    case jpiTimestamp:
    case jpiTimestampTz:
    case jpiStrLtrim:
    case jpiStrRtrim:
    case jpiStrBtrim:
      {
        const arg: number = reserveSpaceForItemPointer(buf);
        if (item.value.arg === null) {
          chld[0] = pos;
        } else if (!flattenJsonPathParseItem(buf, chld, escontext, item.value.arg, nestingLevel + argNestingLevel, insideArraySubscript)) {
          return false;
        }
        arrAt(buf.data.$add(arg), "i32")[0] = chld[0] - pos;
      }
      break;
    case jpiNull:
      break;
    case jpiRoot:
      break;
    case jpiAnyArray:
    case jpiAnyKey:
      break;
    case jpiCurrent:
      if (nestingLevel <= 0) {
        errsave(escontext, $c, 392, 'flattenJsonPathParseItem')?.(errcode(16801924), errmsg("@ is not allowed in root expressions"));
        return false;
      }
      break;
    case jpiLast:
      if (!insideArraySubscript) {
        errsave(escontext, $c, 398, 'flattenJsonPathParseItem')?.(errcode(16801924), errmsg("LAST is allowed only in array subscripts"));
        return false;
      }
      break;
    case jpiIndexArray:
      {
        const nelems = scalarBox("i32", item.value.array.nelems);
        let offset: number = 0;
        let i: number = 0;
        appendBinaryStringInfo(buf, typed(nelems, "i32"), 4);
        offset = buf.len;
        appendStringInfoSpaces(buf, 8 * nelems[0] | 0);
        for (i = 0; i < nelems[0]; i++) {
          let ppos: Arr<number> = null;
          const topos = [0];
          const frompos = [0];
          if (!flattenJsonPathParseItem(buf, frompos, escontext, JsonPathParseItem_value_array_.at(item.value.array.elems, i).from, nestingLevel, true)) {
            return false;
          }
          frompos[0] -= pos;
          if (JsonPathParseItem_value_array_.at(item.value.array.elems, i).to) {
            if (!flattenJsonPathParseItem(buf, topos, escontext, JsonPathParseItem_value_array_.at(item.value.array.elems, i).to, nestingLevel, true)) {
              return false;
            }
            topos[0] -= pos;
          } else {
            topos[0] = 0;
          }
          ppos = arrAt(buf.data.$add(offset + i * 2 * 4), "i32");
          ppos[0] = frompos[0];
          ppos[1] = topos[0];
        }
      }
      break;
    case jpiAny:
      appendBinaryStringInfo(buf, typed(item.value.anybounds.first$, "u32"), 4);
      appendBinaryStringInfo(buf, typed(item.value.anybounds.last$, "u32"), 4);
      break;
    case jpiType:
    case jpiSize:
    case jpiAbs:
    case jpiFloor:
    case jpiCeiling:
    case jpiDouble:
    case jpiKeyValue:
    case jpiBigint:
    case jpiBoolean:
    case jpiDate:
    case jpiInteger:
    case jpiNumber:
    case jpiStringFunc:
    case jpiStrLower:
    case jpiStrUpper:
    case jpiStrInitcap:
      break;
    default:
      throw elog(21, $c, 470, 'flattenJsonPathParseItem')("unrecognized jsonpath item type: %d", item.type);
  }
  if (item.next) {
    if (!flattenJsonPathParseItem(buf, chld, escontext, item.next, nestingLevel, insideArraySubscript)) {
      return false;
    }
    chld[0] -= pos;
    arrAt(buf.data.$add(next), "i32")[0] = chld[0];
  }
  if (result) {
    result[0] = pos;
  }
  return true;
}

/** Align StringInfo to int by adding zero padding bytes */
export function alignStringInfoInt(buf: StringInfoData): void {
  switch (alignDown(buf.len + 3, 4) - buf.len) {
    case 3:
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0) : (buf.data.$put(buf.len, 0), buf.data.$put(++buf.len, 0 /* \x0 */));
    case 2:
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0) : (buf.data.$put(buf.len, 0), buf.data.$put(++buf.len, 0 /* \x0 */));
    case 1:
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 0) : (buf.data.$put(buf.len, 0), buf.data.$put(++buf.len, 0 /* \x0 */));
    default:
      break;
  }
}

/**
 * Reserve space for int32 JsonPathItem pointer.  Now zero pointer is written,
 * actual value will be recorded at '(int32 *) &buf->data[pos]' later.
 */
export function reserveSpaceForItemPointer(buf: StringInfoData): number {
  const pos: number = buf.len;
  const ptr = scalarBox("i32", 0);
  appendBinaryStringInfo(buf, typed(ptr, "i32"), 4);
  return pos;
}

/** Prints text representation of given jsonpath item and all its children. */
export function printJsonPathItem(buf: StringInfoData, v: JsonPathItem, inKey: boolean, printBracketes: boolean): void {
  let i: number = 0;
  const len = [0];
  let str: Ptr = null;
  check_stack_depth();
  CHECK_FOR_INTERRUPTS();
  const elem = new JsonPathItem();
  switch (v.type) {
    case jpiNull:
      appendStringInfoString(buf, $("null"));
      break;
    case jpiString:
      str = jspGetString(v, len);
      escape_json_with_len(buf, str, len[0]);
      break;
    case jpiNumeric:
      if (v.nextPos > 0) {
        appendStringInfoChar(buf, 40 /* '(' */);
      }
      appendStringInfoString(buf, DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(jspGetNumeric(v)))));
      if (v.nextPos > 0) {
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case jpiBool:
      if (jspGetBool(v)) {
        appendStringInfoString(buf, $("true"));
      } else {
        appendStringInfoString(buf, $("false"));
      }
      break;
    case jpiAnd:
    case jpiOr:
    case jpiEqual:
    case jpiNotEqual:
    case jpiLess:
    case jpiGreater:
    case jpiLessOrEqual:
    case jpiGreaterOrEqual:
    case jpiAdd:
    case jpiSub:
    case jpiMul:
    case jpiDiv:
    case jpiMod:
    case jpiStartsWith:
      if (printBracketes) {
        appendStringInfoChar(buf, 40 /* '(' */);
      }
      jspGetLeftArg(v, elem);
      printJsonPathItem(buf, elem, false, operationPriority(elem.type) <= operationPriority(v.type));
      appendStringInfoChar(buf, 32 /* ' ' */);
      appendStringInfoString(buf, jspOperationName(v.type));
      appendStringInfoChar(buf, 32 /* ' ' */);
      jspGetRightArg(v, elem);
      printJsonPathItem(buf, elem, false, operationPriority(elem.type) <= operationPriority(v.type));
      if (printBracketes) {
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case jpiNot:
      appendStringInfoString(buf, $("!("));
      jspGetArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiIsUnknown:
      appendStringInfoChar(buf, 40 /* '(' */);
      jspGetArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoString(buf, $(") is unknown"));
      break;
    case jpiPlus:
    case jpiMinus:
      if (printBracketes) {
        appendStringInfoChar(buf, 40 /* '(' */);
      }
      appendStringInfoChar(buf, toInt8(v.type === jpiPlus ? 43 /* '+' */ : 45 /* '-' */));
      jspGetArg(v, elem);
      printJsonPathItem(buf, elem, false, operationPriority(elem.type) <= operationPriority(v.type));
      if (printBracketes) {
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case jpiAnyArray:
      appendStringInfoString(buf, $("[*]"));
      break;
    case jpiAnyKey:
      if (inKey) {
        appendStringInfoChar(buf, 46 /* '.' */);
      }
      appendStringInfoChar(buf, 42 /* \x2a */);
      break;
    case jpiIndexArray:
      appendStringInfoChar(buf, 91 /* '[' */);
      for (i = 0; i < v.content.array.nelems; i++) {
        const to = new JsonPathItem();
        const from = new JsonPathItem();
        const range: boolean = jspGetArraySubscript(v, from, to, i);
        if (i) {
          appendStringInfoChar(buf, 44 /* ',' */);
        }
        printJsonPathItem(buf, from, false, false);
        if (range) {
          appendStringInfoString(buf, $(" to "));
          printJsonPathItem(buf, to, false, false);
        }
      }
      appendStringInfoChar(buf, 93 /* ']' */);
      break;
    case jpiAny:
      if (inKey) {
        appendStringInfoChar(buf, 46 /* '.' */);
      }
      if (v.content.anybounds.first === 0 && v.content.anybounds.last === PG_UINT32_MAX) {
        appendStringInfoString(buf, $("**"));
      } else if (v.content.anybounds.first === v.content.anybounds.last) {
        if (v.content.anybounds.first === PG_UINT32_MAX) {
          appendStringInfoString(buf, $("**{last}"));
        } else {
          appendStringInfo(buf, "**{%u}", v.content.anybounds.first);
        }
      } else if (v.content.anybounds.first === PG_UINT32_MAX) {
        appendStringInfo(buf, "**{last to %u}", v.content.anybounds.last);
      } else if (v.content.anybounds.last === PG_UINT32_MAX) {
        appendStringInfo(buf, "**{%u to last}", v.content.anybounds.first);
      } else {
        appendStringInfo(buf, "**{%u to %u}", v.content.anybounds.first, v.content.anybounds.last);
      }
      break;
    case jpiKey:
      if (inKey) {
        appendStringInfoChar(buf, 46 /* '.' */);
      }
      str = jspGetString(v, len);
      escape_json_with_len(buf, str, len[0]);
      break;
    case jpiCurrent:
      appendStringInfoChar(buf, 64 /* '@' */);
      break;
    case jpiRoot:
      appendStringInfoChar(buf, 36 /* '$' */);
      break;
    case jpiVariable:
      appendStringInfoChar(buf, 36 /* '$' */);
      str = jspGetString(v, len);
      escape_json_with_len(buf, str, len[0]);
      break;
    case jpiFilter:
      appendStringInfoString(buf, $("?("));
      jspGetArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiExists:
      appendStringInfoString(buf, $("exists ("));
      jspGetArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiType:
      appendStringInfoString(buf, $(".type()"));
      break;
    case jpiSize:
      appendStringInfoString(buf, $(".size()"));
      break;
    case jpiAbs:
      appendStringInfoString(buf, $(".abs()"));
      break;
    case jpiFloor:
      appendStringInfoString(buf, $(".floor()"));
      break;
    case jpiCeiling:
      appendStringInfoString(buf, $(".ceiling()"));
      break;
    case jpiDouble:
      appendStringInfoString(buf, $(".double()"));
      break;
    case jpiDatetime:
      appendStringInfoString(buf, $(".datetime("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiKeyValue:
      appendStringInfoString(buf, $(".keyvalue()"));
      break;
    case jpiLast:
      appendStringInfoString(buf, $("last"));
      break;
    case jpiLikeRegex:
      if (printBracketes) {
        appendStringInfoChar(buf, 40 /* '(' */);
      }
      jspInitByBuffer(elem, v.base, v.content.like_regex.expr);
      printJsonPathItem(buf, elem, false, operationPriority(elem.type) <= operationPriority(v.type));
      appendStringInfoString(buf, $(" like_regex "));
      escape_json_with_len(buf, v.content.like_regex.pattern, v.content.like_regex.patternlen);
      if (v.content.like_regex.flags) {
        appendStringInfoString(buf, $(" flag \""));
        if (v.content.like_regex.flags & JSP_REGEX_ICASE) {
          appendStringInfoChar(buf, 105 /* 'i' */);
        }
        if (v.content.like_regex.flags & JSP_REGEX_DOTALL) {
          appendStringInfoChar(buf, 115 /* 's' */);
        }
        if (v.content.like_regex.flags & JSP_REGEX_MLINE) {
          appendStringInfoChar(buf, 109 /* 'm' */);
        }
        if (v.content.like_regex.flags & JSP_REGEX_WSPACE) {
          appendStringInfoChar(buf, 120 /* 'x' */);
        }
        if (v.content.like_regex.flags & JSP_REGEX_QUOTE) {
          appendStringInfoChar(buf, 113 /* 'q' */);
        }
        appendStringInfoChar(buf, 34 /* '"' */);
      }
      if (printBracketes) {
        appendStringInfoChar(buf, 41 /* ')' */);
      }
      break;
    case jpiBigint:
      appendStringInfoString(buf, $(".bigint()"));
      break;
    case jpiBoolean:
      appendStringInfoString(buf, $(".boolean()"));
      break;
    case jpiDate:
      appendStringInfoString(buf, $(".date()"));
      break;
    case jpiDecimal:
      appendStringInfoString(buf, $(".decimal("));
      if (v.content.args.left) {
        jspGetLeftArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      if (v.content.args.right) {
        appendStringInfoChar(buf, 44 /* ',' */);
        jspGetRightArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiInteger:
      appendStringInfoString(buf, $(".integer()"));
      break;
    case jpiNumber:
      appendStringInfoString(buf, $(".number()"));
      break;
    case jpiStringFunc:
      appendStringInfoString(buf, $(".string()"));
      break;
    case jpiTime:
      appendStringInfoString(buf, $(".time("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiTimeTz:
      appendStringInfoString(buf, $(".time_tz("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiTimestamp:
      appendStringInfoString(buf, $(".timestamp("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiTimestampTz:
      appendStringInfoString(buf, $(".timestamp_tz("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiStrReplace:
      appendStringInfoString(buf, $(".replace("));
      jspGetLeftArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 44 /* ',' */);
      jspGetRightArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiStrLower:
      appendStringInfoString(buf, $(".lower()"));
      break;
    case jpiStrUpper:
      appendStringInfoString(buf, $(".upper()"));
      break;
    case jpiStrSplitPart:
      appendStringInfoString(buf, $(".split_part("));
      jspGetLeftArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 44 /* ',' */);
      jspGetRightArg(v, elem);
      printJsonPathItem(buf, elem, false, false);
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiStrLtrim:
      appendStringInfoString(buf, $(".ltrim("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiStrRtrim:
      appendStringInfoString(buf, $(".rtrim("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiStrBtrim:
      appendStringInfoString(buf, $(".btrim("));
      if (v.content.arg) {
        jspGetArg(v, elem);
        printJsonPathItem(buf, elem, false, false);
      }
      appendStringInfoChar(buf, 41 /* ')' */);
      break;
    case jpiStrInitcap:
      appendStringInfoString(buf, $(".initcap()"));
      break;
    default:
      throw elog(21, $c, 897, 'printJsonPathItem')("unrecognized jsonpath item type: %d", v.type);
  }
  if (jspGetNext(v, elem)) {
    printJsonPathItem(buf, elem, true, true);
  }
}

export function jspOperationName(type: JsonPathItemType): Ptr {
  switch (type) {
    case jpiAnd:
      return $("&&");
    case jpiOr:
      return $("||");
    case jpiEqual:
      return $("==");
    case jpiNotEqual:
      return $("!=");
    case jpiLess:
      return $("<");
    case jpiGreater:
      return $(">");
    case jpiLessOrEqual:
      return $("<=");
    case jpiGreaterOrEqual:
      return $(">=");
    case jpiAdd:
    case jpiPlus:
      return $("+");
    case jpiSub:
    case jpiMinus:
      return $("-");
    case jpiMul:
      return $("*");
    case jpiDiv:
      return $("/");
    case jpiMod:
      return $("%");
    case jpiType:
      return $("type");
    case jpiSize:
      return $("size");
    case jpiAbs:
      return $("abs");
    case jpiFloor:
      return $("floor");
    case jpiCeiling:
      return $("ceiling");
    case jpiDouble:
      return $("double");
    case jpiDatetime:
      return $("datetime");
    case jpiKeyValue:
      return $("keyvalue");
    case jpiStartsWith:
      return $("starts with");
    case jpiLikeRegex:
      return $("like_regex");
    case jpiBigint:
      return $("bigint");
    case jpiBoolean:
      return $("boolean");
    case jpiDate:
      return $("date");
    case jpiDecimal:
      return $("decimal");
    case jpiInteger:
      return $("integer");
    case jpiNumber:
      return $("number");
    case jpiStringFunc:
      return $("string");
    case jpiTime:
      return $("time");
    case jpiTimeTz:
      return $("time_tz");
    case jpiTimestamp:
      return $("timestamp");
    case jpiTimestampTz:
      return $("timestamp_tz");
    case jpiStrReplace:
      return $("replace");
    case jpiStrLower:
      return $("lower");
    case jpiStrUpper:
      return $("upper");
    case jpiStrLtrim:
      return $("ltrim");
    case jpiStrRtrim:
      return $("rtrim");
    case jpiStrBtrim:
      return $("btrim");
    case jpiStrInitcap:
      return $("initcap");
    case jpiStrSplitPart:
      return $("split_part");
    default:
      throw elog(21, $c, 996, 'jspOperationName')("unrecognized jsonpath item type: %d", type);
      return null;
  }
}

export function operationPriority(op: JsonPathItemType): number {
  switch (op) {
    case jpiOr:
      return 0;
    case jpiAnd:
      return 1;
    case jpiEqual:
    case jpiNotEqual:
    case jpiLess:
    case jpiGreater:
    case jpiLessOrEqual:
    case jpiGreaterOrEqual:
    case jpiStartsWith:
      return 2;
    case jpiAdd:
    case jpiSub:
      return 3;
    case jpiMul:
    case jpiDiv:
    case jpiMod:
      return 4;
    case jpiPlus:
    case jpiMinus:
      return 5;
    default:
      return 6;
  }
}

// Support functions for JsonPath

// Support macros to read stored values

/** Read root node and fill root node representation */
export function jspInit(v: JsonPathItem, js: JsonPath): void {
  jspInitByBuffer(v, js.data, 0);
}

/** Read node from buffer and fill its representation */
export function jspInitByBuffer(v: JsonPathItem, base: Ptr, pos: number): void {
  v.base = base.$add(pos);
  v.type = base.$add(pos).$u8(0);
  pos += 1;
  pos = alignDown(addrOf(base.$add(pos)) + 3, 4) - addrOf(base) | 0;
  v.nextPos = readU32(base.$add(pos)) | 0;
  pos = pos + 4 | 0;
  switch (v.type) {
    case jpiNull:
    case jpiRoot:
    case jpiCurrent:
    case jpiAnyArray:
    case jpiAnyKey:
    case jpiType:
    case jpiSize:
    case jpiAbs:
    case jpiFloor:
    case jpiCeiling:
    case jpiDouble:
    case jpiKeyValue:
    case jpiLast:
    case jpiBigint:
    case jpiBoolean:
    case jpiDate:
    case jpiInteger:
    case jpiNumber:
    case jpiStringFunc:
    case jpiStrLower:
    case jpiStrUpper:
    case jpiStrInitcap:
      break;
    case jpiString:
    case jpiKey:
    case jpiVariable:
      v.content.value.datalen = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
    case jpiNumeric:
    case jpiBool:
      v.content.value.data = base.$add(pos);
      break;
    case jpiAnd:
    case jpiOr:
    case jpiEqual:
    case jpiNotEqual:
    case jpiLess:
    case jpiGreater:
    case jpiLessOrEqual:
    case jpiGreaterOrEqual:
    case jpiAdd:
    case jpiSub:
    case jpiMul:
    case jpiDiv:
    case jpiMod:
    case jpiStartsWith:
    case jpiDecimal:
    case jpiStrReplace:
    case jpiStrSplitPart:
      v.content.args.left = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
      v.content.args.right = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
      break;
    case jpiNot:
    case jpiIsUnknown:
    case jpiExists:
    case jpiPlus:
    case jpiMinus:
    case jpiFilter:
    case jpiDatetime:
    case jpiTime:
    case jpiTimeTz:
    case jpiTimestamp:
    case jpiTimestampTz:
    case jpiStrLtrim:
    case jpiStrRtrim:
    case jpiStrBtrim:
      v.content.arg = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
      break;
    case jpiIndexArray:
      v.content.array.nelems = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
      v.content.array.elems = JsonPathItem_content_array_.from(base, pos);
      pos = pos + 4 * v.content.array.nelems * 2 | 0;
      break;
    case jpiAny:
      v.content.anybounds.first = readU32(base.$add(pos));
      pos = pos + 4 | 0;
      v.content.anybounds.last = readU32(base.$add(pos));
      pos = pos + 4 | 0;
      break;
    case jpiLikeRegex:
      v.content.like_regex.flags = readU32(base.$add(pos));
      pos = pos + 4 | 0;
      v.content.like_regex.expr = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
      v.content.like_regex.patternlen = readU32(base.$add(pos)) | 0;
      pos = pos + 4 | 0;
      v.content.like_regex.pattern = base.$add(pos);
      break;
    default:
      throw elog(21, $c, 1162, 'jspInitByBuffer')("unrecognized jsonpath item type: %d", v.type);
  }
}

export function jspGetArg(v: JsonPathItem, a: JsonPathItem): void {
  jspInitByBuffer(a, v.base, v.content.arg);
}

export function jspGetNext(v: JsonPathItem, a: JsonPathItem): boolean {
  if (v.nextPos > 0) {
    if (a) {
      jspInitByBuffer(a, v.base, v.nextPos);
    }
    return true;
  }
  return false;
}

export function jspGetLeftArg(v: JsonPathItem, a: JsonPathItem): void {
  jspInitByBuffer(a, v.base, v.content.args.left);
}

export function jspGetRightArg(v: JsonPathItem, a: JsonPathItem): void {
  jspInitByBuffer(a, v.base, v.content.args.right);
}

export function jspGetBool(v: JsonPathItem): boolean {
  return v.content.value.data.$i8(0) !== 0;
}

export function jspGetNumeric(v: JsonPathItem): NumericData {
  return NumericData.of(v.content.value.data);
}

export function jspGetString(v: JsonPathItem, len: Arr<number>): Ptr {
  if (len) {
    len[0] = v.content.value.datalen;
  }
  return v.content.value.data;
}

export function jspGetArraySubscript(v: JsonPathItem, from: JsonPathItem, to: JsonPathItem, i: number): boolean {
  jspInitByBuffer(from, v.base, JsonPathItem_content_array_.at(v.content.array.elems, i).from);
  if (JsonPathItem_content_array_.at(v.content.array.elems, i).to === 0) {
    return false;
  }
  jspInitByBuffer(to, v.base, JsonPathItem_content_array_.at(v.content.array.elems, i).to);
  return true;
}

// SQL/JSON datatype status:

// null, bool, numeric, string, array, object

// unknown datetime type

// timetz, timestamptz

// time, timestamp, date

// Context for jspIsMutableWalker()

// list of variable names

// list of variable expressions

// status of @ item

// jsonpath is lax or strict

// resulting mutability status

/**
 * Function to check whether jsonpath expression is mutable to be used in the
 * planner function contain_mutable_functions().
 */
export function jspIsMutable(path: JsonPath, varnames: List, varexprs: List): boolean {
  const cxt = new JsonPathMutableContext();
  cxt.varnames = varnames;
  cxt.varexprs = varexprs;
  cxt.current = jpdsNonDateTime;
  cxt.lax = (path.header & JSONPATH_LAX) >>> 0 !== 0;
  cxt.mutable = false;
  const jpi = new JsonPathItem();
  jspInit(jpi, path);
  jspIsMutableWalker(jpi, cxt);
  return cxt.mutable;
}

/** Recursive walker for jspIsMutable() */
export function jspIsMutableWalker(jpi: JsonPathItem, cxt: JsonPathMutableContext): number {
  let status: number = jpdsNonDateTime;
  const next = new JsonPathItem();
  while (!cxt.mutable) {
    let leftStatus: number = 0;
    let rightStatus: number = 0;
    const arg = new JsonPathItem();
    switch (jpi.type) {
      case jpiRoot:
        break;
      case jpiCurrent:
        status = cxt.current;
        break;
      case jpiFilter:
        {
          const prevStatus: number = cxt.current;
          cxt.current = status;
          jspGetArg(jpi, arg);
          jspIsMutableWalker(arg, cxt);
          cxt.current = prevStatus;
          break;
        }
      case jpiVariable:
        {
          const len = [0];
          const name: Ptr = jspGetString(jpi, len);
          let lc1: ListCell = null;
          let lc2: ListCell = null;
          for (let lc1__state = { l1: cxt.varnames, l2: cxt.varexprs, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
            const varname: String = lc1.ptr_value;
            const varexpr: Node = lc2.ptr_value;
            if (strncmp(varname.sval, name, len[0])) {
              continue;
            }
            switch (exprType(varexpr)) {
              case DATEOID:
              case TIMEOID:
              case TIMESTAMPOID:
                status = jpdsDateTimeNonZoned;
                break;
              case TIMETZOID:
              case TIMESTAMPTZOID:
                status = jpdsDateTimeZoned;
                break;
              default:
                status = jpdsNonDateTime;
                break;
            }
            break;
          }
          break;
        }
      case jpiEqual:
      case jpiNotEqual:
      case jpiLess:
      case jpiGreater:
      case jpiLessOrEqual:
      case jpiGreaterOrEqual:
        jspGetLeftArg(jpi, arg);
        leftStatus = jspIsMutableWalker(arg, cxt);
        jspGetRightArg(jpi, arg);
        rightStatus = jspIsMutableWalker(arg, cxt);
        // Comparison of datetime type with different timezone status
        // is mutable.
        if (leftStatus !== jpdsNonDateTime && rightStatus !== jpdsNonDateTime && (leftStatus === jpdsUnknownDateTime || rightStatus === jpdsUnknownDateTime || leftStatus !== rightStatus)) {
          cxt.mutable = true;
        }
        break;
      case jpiNot:
      case jpiIsUnknown:
      case jpiExists:
      case jpiPlus:
      case jpiMinus:
        jspGetArg(jpi, arg);
        jspIsMutableWalker(arg, cxt);
        break;
      case jpiAnd:
      case jpiOr:
      case jpiAdd:
      case jpiSub:
      case jpiMul:
      case jpiDiv:
      case jpiMod:
      case jpiStartsWith:
        jspGetLeftArg(jpi, arg);
        jspIsMutableWalker(arg, cxt);
        jspGetRightArg(jpi, arg);
        jspIsMutableWalker(arg, cxt);
        break;
      case jpiIndexArray:
        for (let i: number = 0; i < jpi.content.array.nelems; i++) {
          const to = new JsonPathItem();
          const from = new JsonPathItem();
          if (jspGetArraySubscript(jpi, from, to, i)) {
            jspIsMutableWalker(to, cxt);
          }
          jspIsMutableWalker(from, cxt);
        }
      case jpiAnyArray:
        if (!cxt.lax) {
          status = jpdsNonDateTime;
        }
        break;
      case jpiAny:
        if (jpi.content.anybounds.first > 0) {
          status = jpdsNonDateTime;
        }
        break;
      case jpiDatetime:
        if (jpi.content.arg) {
          let template: Ptr = null;
          jspGetArg(jpi, arg);
          if (arg.type !== jpiString) {
            status = jpdsNonDateTime;
            break;
            // there will be runtime error
          }
          template = jspGetString(arg, null);
          if (datetime_format_has_tz(template)) {
            status = jpdsDateTimeZoned;
          } else {
            status = jpdsDateTimeNonZoned;
          }
        } else {
          status = jpdsUnknownDateTime;
        }
        break;
      case jpiLikeRegex:
        jspInitByBuffer(arg, jpi.base, jpi.content.like_regex.expr);
        jspIsMutableWalker(arg, cxt);
        break;
      // literals
      case jpiNull:
      case jpiString:
      case jpiNumeric:
      case jpiBool:
        break;
      // accessors
      case jpiKey:
      case jpiAnyKey:
      // special items
      case jpiSubscript:
      case jpiLast:
      // item methods
      case jpiType:
      case jpiSize:
      case jpiAbs:
      case jpiFloor:
      case jpiCeiling:
      case jpiDouble:
      case jpiKeyValue:
      case jpiBigint:
      case jpiBoolean:
      case jpiDecimal:
      case jpiInteger:
      case jpiNumber:
      case jpiStringFunc:
      case jpiStrReplace:
      case jpiStrLower:
      case jpiStrUpper:
      case jpiStrLtrim:
      case jpiStrRtrim:
      case jpiStrBtrim:
      case jpiStrInitcap:
      case jpiStrSplitPart:
        status = jpdsNonDateTime;
        break;
      case jpiTime:
      case jpiDate:
      case jpiTimestamp:
        status = jpdsDateTimeNonZoned;
        cxt.mutable = true;
        break;
      case jpiTimeTz:
      case jpiTimestampTz:
        status = jpdsDateTimeNonZoned;
        cxt.mutable = true;
        break;
    }
    if (!jspGetNext(jpi, next)) {
      break;
    }
    jpi = next;
  }
  return status;
}
