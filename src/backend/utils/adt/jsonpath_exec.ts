// jsonpath_exec.c
//  Routines for SQL/JSON path execution.
//
// Jsonpath is executed in the global context stored in JsonPathExecContext,
// which is passed to almost every function involved into execution.  Entry
// point for jsonpath execution is executeJsonPath() function, which
// initializes execution context including initial JsonPathItem and JsonbValue,
// flags, stack for calculation of @ in filters.
//
// The result of jsonpath query execution is enum JsonPathExecResult and
// if succeeded sequence of JsonbValue, written to JsonValueList *found, which
// is passed through the jsonpath items.  When found == NULL, we're inside
// exists-query and we're interested only in whether result is empty.  In this
// case execution is stopped once first result item is found, and the only
// execution result is JsonPathExecResult.  The values of JsonPathExecResult
// are following:
// - jperOk      -- result sequence is not empty
// - jperNotFound  -- result sequence is empty
// - jperError    -- error occurred during execution
//
// Jsonpath is executed recursively (see executeItem()) starting form the
// first path item (which in turn might be, for instance, an arithmetic
// expression evaluated separately).  On each step single JsonbValue obtained
// from previous path item is processed.  The result of processing is a
// sequence of JsonbValue (probably empty), which is passed to the next path
// item one by one.  When there is no next path item, then JsonbValue is added
// to the 'found' list.  When found == NULL, then execution functions just
// return jperOk (see executeNextItem()).
//
// Many of jsonpath operations require automatic unwrapping of arrays in lax
// mode.  So, if input value is array, then corresponding operation is
// processed not on array itself, but on all of its members one by one.
// executeItemOptUnwrapTarget() function have 'unwrap' argument, which indicates
// whether unwrapping of array is needed.  When unwrap == true, each of array
// members is passed to executeItemOptUnwrapTarget() again but with unwrap == false
// in order to avoid subsequent array unwrapping.
//
// All boolean expressions (predicates) are evaluated by executeBoolItem()
// function, which returns tri-state JsonPathBool.  When error is occurred
// during predicate execution, it returns jpbUnknown.  According to standard
// predicates can be only inside filters.  But we support their usage as
// jsonpath expression.  This helps us to implement @@ operator.  In this case
// resulting JsonPathBool is transformed into jsonb bool or null.
//
// Arithmetic and boolean expression are evaluated recursively from expression
// tree top down to the leaves.  Therefore, for binary arithmetic expressions
// we calculate operands first.  Then we check that results are numeric
// singleton lists, calculate the result and pass it to the next path item.
//
// Copyright (c) 2019-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
// src/backend/utils/adt/jsonpath_exec.c
import { lappend } from '../../nodes/list.ts';
import { exprType, exprTypmod } from '../../nodes/nodeFuncs.ts';
import { parse_bool } from './bool.ts';
import { AdjustTimeForTypmod, anytime_typmod_check, date_cmp, date_cmp_timestamp_internal, date_cmp_timestamptz_internal, date_timestamp, date_timestamptz, time_cmp, time_timetz, timestamp_date, timestamp_time, timestamptz_date, timestamptz_time, timestamptz_timetz, timetz_cmp, timetz_time } from './date.ts';
import { DetermineTimeZoneOffset, j2date } from './datetime.ts';
import { float8in_internal } from './float.ts';
import { format_type_be } from './format_type.ts';
import { parse_datetime } from './formatting.ts';
import { int4in } from './int.ts';
import { int8in } from './int8.ts';
import { JsonEncodeDateTime } from './json.ts';
import { JsonbExtractScalar, JsonbTypeName, jsonb_in } from './jsonb.ts';
import { JsonbIteratorInit, JsonbIteratorNext, JsonbValueToJsonb, findJsonbValueFromContainer, getIthJsonbValueFromContainer, pushJsonbValue } from './jsonb_util.ts';
import { jspGetArg, jspGetArraySubscript, jspGetBool, jspGetLeftArg, jspGetNext, jspGetNumeric, jspGetRightArg, jspGetString, jspInit, jspInitByBuffer, jspOperationName } from './jsonpath.ts';
import { jspConvertRegexFlags } from './jsonpath_gram.ts';
import { float4_numeric, float8_numeric, int2_numeric, int4_numeric, int64_to_numeric, int8_numeric, make_numeric_typmod_safe, numeric_abs, numeric_add_safe, numeric_ceil, numeric_cmp, numeric_div_safe, numeric_floor, numeric_in, numeric_int4_safe, numeric_int8_safe, numeric_is_inf, numeric_is_nan, numeric_mod_safe, numeric_mul_safe, numeric_out, numeric_sub_safe, numeric_trunc, numeric_uminus } from './numeric.ts';
import { btrim, btrim1, initcap, lower, ltrim, ltrim1, rtrim, rtrim1, upper } from './oracle_compat.ts';
import { RE_compile_and_execute } from './regexp.ts';
import { AdjustTimestampForTypmod, anytimestamp_typmod_check, timestamp2tm, timestamp_cmp, timestamp_cmp_timestamptz_internal, timestamp_timestamptz, timestamptz_timestamp } from './timestamp.ts';
import { cstring_to_text, cstring_to_text_with_len, replace_text, split_part, text_to_cstring } from './varlena.ts';
import { getTypeOutputInfo, get_type_category_preferred } from '../cache/lsyscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { DirectFunctionCall1Coll, DirectFunctionCall2Coll, DirectFunctionCall3Coll, DirectInputFunctionCallSafe, OidOutputFunctionCall, pg_detoast_datum, pg_detoast_datum_packed } from '../fmgr/fmgr.ts';
import { end_MultiFuncCall, init_MultiFuncCall, per_MultiFuncCall } from '../fmgr/funcapi.ts';
import { GetDatabaseEncoding, pg_server_to_any } from '../mb/mbutils.ts';
import { CurrentMemoryContext, MemoryContextResetOnly, TopMemoryContext, pnstrdup, pstrdup } from '../mmgr/mcxt.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { DEFAULT_COLLATION_OID } from '../../../include/catalog/pg_collation_d.ts';
import { BOOLOID, BPCHAROID, DATEOID, FLOAT4OID, FLOAT8OID, INT2OID, INT4OID, INT8OID, JSONBOID, JSONOID, NAMEOID, NUMERICOID, TEXTOID, TIMEOID, TIMESTAMPOID, TIMESTAMPTZOID, TIMETZOID, TYPCATEGORY_STRING, VARCHAROID } from '../../../include/catalog/pg_type_d.ts';
import { POSTGRES_EPOCH_JDATE } from '../../../include/datatype/timestamp.ts';
import { ExecEvalExpr } from '../../../include/executor/executor.inline.ts';
import { TableFuncRoutine } from '../../../include/executor/tablefunc.ts';
import { PG_SQL_ASCII, PG_UTF8 } from '../../../include/mb/pg_wchar.ts';
import { ExprEndResult, ExprMultipleResult } from '../../../include/nodes/execnodes.ts';
import { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import { T_ErrorSaveContext, T_JsonTablePathScan, T_JsonTableSiblingJoin, T_TableFuncScanState } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { JSW_CONDITIONAL, JSW_NONE, JSW_UNCONDITIONAL, JSW_UNSPEC } from '../../../include/nodes/primnodes.ts';
import { pg_tm } from '../../../include/pgtime.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { DatumGetDateADT, DatumGetTimeADT, DatumGetTimeTzADTP, TimeADTGetDatum, TimeTzADTPGetDatum } from '../../../include/utils/date.inline.ts';
import { JB_FOBJECT, Jsonb, JsonbInState, JsonbValue, WJB_BEGIN_ARRAY, WJB_BEGIN_OBJECT, WJB_DONE, WJB_ELEM, WJB_END_ARRAY, WJB_END_OBJECT, WJB_KEY, WJB_VALUE, jbvArray, jbvBinary, jbvBool, jbvDatetime, jbvNull, jbvNumeric, jbvObject, jbvString } from '../../../include/utils/jsonb.ts';
import { DatumGetJsonbP, DatumGetJsonbPCopy, JsonbPGetDatum } from '../../../include/utils/jsonb.inline.ts';
import { JSONPATH_LAX, JsonPath, JsonPathItem, JsonPathVariable, jpiAbs, jpiAdd, jpiAnd, jpiAny, jpiAnyArray, jpiAnyKey, jpiBigint, jpiBool, jpiBoolean, jpiCeiling, jpiCurrent, jpiDate, jpiDatetime, jpiDecimal, jpiDiv, jpiDouble, jpiEqual, jpiExists, jpiFilter, jpiFloor, jpiGreater, jpiGreaterOrEqual, jpiIndexArray, jpiInteger, jpiIsUnknown, jpiKey, jpiKeyValue, jpiLast, jpiLess, jpiLessOrEqual, jpiLikeRegex, jpiMinus, jpiMod, jpiMul, jpiNot, jpiNotEqual, jpiNull, jpiNumber, jpiNumeric, jpiOr, jpiPlus, jpiRoot, jpiSize, jpiStartsWith, jpiStrBtrim, jpiStrInitcap, jpiStrLower, jpiStrLtrim, jpiStrReplace, jpiStrRtrim, jpiStrSplitPart, jpiStrUpper, jpiString, jpiStringFunc, jpiSub, jpiTime, jpiTimeTz, jpiTimestamp, jpiTimestampTz, jpiType, jpiVariable } from '../../../include/utils/jsonpath.ts';
import { DatumGetJsonPathP, DatumGetJsonPathPCopy } from '../../../include/utils/jsonpath.inline.ts';
import { DatumGetNumeric, NumericGetDatum } from '../../../include/utils/numeric.inline.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { DatumGetTimestamp, DatumGetTimestampTz, TimestampGetDatum, TimestampTzGetDatum } from '../../../include/utils/timestamp.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, allocOf, assignAs, byteBox, elemAt, fieldBox, isinf, memcmp, newArray, newBytes, padArray, refAt, samePtr, setArr, struct, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetInt32, DatumGetName, DatumGetPointer, Float8GetDatum, Int32GetDatum, Int64GetDatum, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strlen, strncmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import { session_timezone } from '../../../timezone/pgtz.ts';
import type { NumericData } from './numeric.ts';
import type { Timestamp, TimestampTz, fsec_t } from '../../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData, PGFunction } from '../../../include/fmgr.ts';
import type { FuncCallContext } from '../../../include/funcapi.ts';
import type { ExprContext, ExprState, PlanState, ReturnSetInfo, TableFuncScanState } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { TableFuncScan } from '../../../include/nodes/plannodes.ts';
import type { JsonExpr, JsonTablePathScan, JsonTablePlan, JsonTableSiblingJoin, JsonWrapper, TableFunc } from '../../../include/nodes/primnodes.ts';
import type { String } from '../../../include/nodes/value.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { DateADT, TimeADT, TimeTzADT } from '../../../include/utils/date.ts';
import type { JsonbContainer, JsonbIterator, JsonbIteratorToken } from '../../../include/utils/jsonb.ts';

export const BASE_JVL_ITEMS = 2;
export const JSON_TABLE_EXEC_CONTEXT_MAGIC = 418352867;

/** Result of jsonpath predicate evaluation */

export const jpbFalse: number = 0;
export const jpbTrue: number = 1;
export const jpbUnknown: number = 2;

/** Result of jsonpath expression evaluation */

export const jperOk: number = 0;
export const jperNotFound: number = 1;
export const jperError: number = 2;

export type JsonPathGetVarCallback = (a0: any, a1: Ptr, a2: number, a3: JsonbValue, a4: Arr<number>) => JsonbValue;

export type JsonPathCountVarsCallback = (a0: any) => number;

export type JsonPathBool = number;

export type JsonPathExecResult = number;

export type JsonPathPredicateCallback = (a0: JsonPathItem, a1: JsonbValue, a2: JsonbValue, a3: any) => number;

export type BinaryArithmFunc = (a0: NumericData, a1: NumericData, a2: Node) => NumericData;

/** Represents "base object" and its "id" for .keyvalue() evaluation. */
export class JsonBaseObjectInfo extends Struct {
  jbc: JsonbContainer = null;
  id: number = 0;
  $copy(s: any): void { this.jbc = s.jbc; this.id = s.id; }
  $clear(): void { this.jbc = null; this.id = 0; }
  static at(p: JsonBaseObjectInfo, i: number): JsonBaseObjectInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["jbc", 0, "ptr", 0], ["id", 8, "i32", 0]];
}

/** Context of jsonpath execution. */
export class JsonPathExecContext extends Struct {
  /** variables to substitute into jsonpath */
  vars: any = null;
  getVar: (a0: any, a1: Ptr, a2: number, a3: JsonbValue, a4: Arr<number>) => JsonbValue = null;
  /** for $ evaluation */
  root: JsonbValue = null;
  /** for @ evaluation */
  current: JsonbValue = null;
  baseObject: JsonBaseObjectInfo = new JsonBaseObjectInfo();
  lastGeneratedObjectId: number = 0;
  /** for LAST array index evaluation */
  innermostArraySize: number = 0;
  laxMode: boolean = false;
  ignoreStructuralErrors: boolean = false;
  throwErrors: boolean = false;
  useTz: boolean = false;
  $copy(s: any): void { this.vars = s.vars; this.getVar = s.getVar; this.root = s.root; this.current = s.current; this.baseObject.$set(s.baseObject); this.lastGeneratedObjectId = s.lastGeneratedObjectId; this.innermostArraySize = s.innermostArraySize; this.laxMode = s.laxMode; this.ignoreStructuralErrors = s.ignoreStructuralErrors; this.throwErrors = s.throwErrors; this.useTz = s.useTz; }
  $clear(): void { this.vars = null; this.getVar = null; this.root = null; this.current = null; this.baseObject.$zero(); this.lastGeneratedObjectId = 0; this.innermostArraySize = 0; this.laxMode = false; this.ignoreStructuralErrors = false; this.throwErrors = false; this.useTz = false; }
  static at(p: JsonPathExecContext, i: number): JsonPathExecContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["vars", 0, "ptr", 0], ["getVar", 8, "ptr", 0], ["root", 16, "ptr", 0], ["current", 24, "ptr", 0], ["baseObject", 32, "obj", 0, () => JsonBaseObjectInfo], ["lastGeneratedObjectId", 48, "i32", 0], ["innermostArraySize", 52, "i32", 0], ["laxMode", 56, "bool", 0], ["ignoreStructuralErrors", 57, "bool", 0], ["throwErrors", 58, "bool", 0], ["useTz", 59, "bool", 0]];
}

/** Context for LIKE_REGEX execution. */
export class JsonLikeRegexContext extends Struct {
  regex: Ptr = null;
  cflags$v: number = 0;
  cflags$p: Arr<number> = null;
  get cflags(): number { const p = this.cflags$p; return p === null ? this.cflags$v : p[0]; }
  set cflags(v: number) { const p = this.cflags$p; if (p === null) this.cflags$v = v; else p[0] = v; }
  get cflags$(): Arr<number> { return (this.cflags$p ??= fieldBox(this.cflags$v, "i32")); }
  $copy(s: any): void { this.regex = s.regex; this.cflags = s.cflags; }
  $clear(): void { this.regex = null; this.cflags = 0; }
  static at(p: JsonLikeRegexContext, i: number): JsonLikeRegexContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["regex", 0, "ptr", 0], ["cflags", 8, "i32", 0]];
}

export class JsonValueList extends Struct {
  /** number of items stored in this chunk */
  nitems: number = 0;
  /** allocated length of items[] */
  maxitems: number = 0;
  /** => next chunk, if any */
  next: JsonValueList = null;
  /** => last chunk (only valid in base chunk) */
  last: JsonValueList = null;
  items: JsonbValue[] = allocArray(JsonbValue, 2);
  $copy(s: any): void { this.nitems = s.nitems; this.maxitems = s.maxitems; this.next = s.next; this.last = s.last; setArr(this.items, s.items, 2); }
  $clear(): void { this.nitems = 0; this.maxitems = 0; this.next = null; this.last = null; zeroArr(this.items, "obj", 2, null); }
  static at(p: JsonValueList, i: number): JsonValueList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["nitems", 0, "i32", 0], ["maxitems", 4, "i32", 0], ["next", 8, "ptr", 0], ["last", 16, "ptr", 0], ["items", 24, "obj[]", 2, () => JsonbValue]];
}

/** State data for iterating through a JsonValueList */
export class JsonValueListIterator extends Struct {
  /** current chunk of list */
  chunk: JsonValueList = null;
  /** index of next value to return in chunk */
  nextitem: number = 0;
  $copy(s: any): void { this.chunk = s.chunk; this.nextitem = s.nextitem; }
  $clear(): void { this.chunk = null; this.nextitem = 0; }
  static at(p: JsonValueListIterator, i: number): JsonValueListIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["chunk", 0, "ptr", 0], ["nextitem", 8, "i32", 0]];
}

/**
 * Struct holding the result of jsonpath evaluation, to be used as source row
 * for JsonTableGetValue() which in turn computes the values of individual
 * JSON_TABLE columns.
 */
export class JsonTablePlanRowSource extends Struct {
  value: Datum = 0;
  isnull: boolean = false;
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.value = 0; this.isnull = false; }
  static at(p: JsonTablePlanRowSource, i: number): JsonTablePlanRowSource { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "datum", 0], ["isnull", 8, "bool", 0]];
}

/**
 * State of evaluation of row pattern derived by applying jsonpath given in
 * a JsonTablePlan to an input document given in the parent TableFunc.
 */
export class JsonTablePlanState extends Struct {
  plan: JsonTablePlan = null;
  path: JsonPath = null;
  mcxt: MemoryContextData = null;
  args: List = null;
  found: JsonValueList = new JsonValueList();
  iter: JsonValueListIterator = new JsonValueListIterator();
  current: JsonTablePlanRowSource = new JsonTablePlanRowSource();
  ordinal: number = 0;
  nested: JsonTablePlanState = null;
  left: JsonTablePlanState = null;
  right: JsonTablePlanState = null;
  parent: JsonTablePlanState = null;
  $copy(s: any): void { this.plan = s.plan; this.path = s.path; this.mcxt = s.mcxt; this.args = s.args; this.found.$set(s.found); this.iter.$set(s.iter); this.current.$set(s.current); this.ordinal = s.ordinal; this.nested = s.nested; this.left = s.left; this.right = s.right; this.parent = s.parent; }
  $clear(): void { this.plan = null; this.path = null; this.mcxt = null; this.args = null; this.found.$zero(); this.iter.$zero(); this.current.$zero(); this.ordinal = 0; this.nested = null; this.left = null; this.right = null; this.parent = null; }
  static at(p: JsonTablePlanState, i: number): JsonTablePlanState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 192;
  static $layout: Layout = [["plan", 0, "ptr", 0], ["path", 8, "ptr", 0], ["mcxt", 16, "ptr", 0], ["args", 24, "ptr", 0], ["found", 32, "obj", 0, () => JsonValueList], ["iter", 120, "obj", 0, () => JsonValueListIterator], ["current", 136, "obj", 0, () => JsonTablePlanRowSource], ["ordinal", 152, "i32", 0], ["nested", 160, "ptr", 0], ["left", 168, "ptr", 0], ["right", 176, "ptr", 0], ["parent", 184, "ptr", 0]];
}

export class JsonTableExecContext extends Struct {
  magic: number = 0;
  rootplanstate: JsonTablePlanState = null;
  colplanstates: Arr<JsonTablePlanState> = null;
  $copy(s: any): void { this.magic = s.magic; this.rootplanstate = s.rootplanstate; this.colplanstates = s.colplanstates; }
  $clear(): void { this.magic = 0; this.rootplanstate = null; this.colplanstates = null; }
  static at(p: JsonTableExecContext, i: number): JsonTableExecContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["magic", 0, "i32", 0], ["rootplanstate", 8, "ptr", 0], ["colplanstates", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'jsonpath_exec.c';

// Represents "base object" and its "id" for .keyvalue() evaluation.
// Callbacks for executeJsonPath()
// Context of jsonpath execution.
// variables to substitute into jsonpath
// callback to extract a given variable
// from 'vars'
// for $ evaluation
// for @ evaluation
// "base object" for .keyvalue()
// evaluation
// "id" counter for .keyvalue()
// evaluation
// for LAST array index evaluation
// true for "lax" mode, false for "strict"
// mode
// with "true" structural errors such
// as absence of required json item or
// unexpected json item type are
// ignored
// with "false" all suppressible errors are
// suppressed
// Context for LIKE_REGEX execution.
// Result of jsonpath predicate evaluation
// Result of jsonpath expression evaluation
// List (or really array) of JsonbValues.  This is the output representation
// of jsonpath evaluation.
//
// The initial or "base" chunk of a list is typically a local variable in
// a calling function.  If we need more entries than will fit in the base
// chunk, we palloc more chunks.  For notational simplicity, those are also
// treated as being of type JsonValueList, although they will have items[]
// arrays that are larger than BASE_JVL_ITEMS.
//
// Callers *must* initialize the base chunk with JsonValueListInit().
// Typically they should free any extra chunks when done, using
// JsonValueListClear(), although some top-level functions skip that
// on the assumption that the caller's context will be reset soon.
//
// Note that most types of JsonbValue include pointers to external data, which
// will not be managed by the JsonValueList functions.  We expect that such
// data is part of the input to the jsonpath operation, and the caller will
// see to it that it holds still for the duration of the operation.
//
// Most lists are short, though some can be quite long.  So we set
// BASE_JVL_ITEMS small to conserve stack space, but grow the extra
// chunks aggressively.
// number of items a base chunk holds
// min number of items an extra chunk holds
// number of items stored in this chunk
// allocated length of items[]
// => next chunk, if any
// => last chunk (only valid in base chunk)
// State data for iterating through a JsonValueList
// current chunk of list
// index of next value to return in chunk
// Structures for JSON_TABLE execution
// Struct holding the result of jsonpath evaluation, to be used as source row
// for JsonTableGetValue() which in turn computes the values of individual
// JSON_TABLE columns.
// State of evaluation of row pattern derived by applying jsonpath given in
// a JsonTablePlan to an input document given in the parent TableFunc.
// Original plan
// The following fields are only valid for JsonTablePathScan plans
// jsonpath to evaluate against the input doc to get the row pattern
// Memory context to use when evaluating the row pattern from the jsonpath
// PASSING arguments passed to jsonpath executor
// List and iterator of jsonpath result values
// Currently selected row for JsonTableGetValue() to use
// Counter for ORDINAL columns
// Nested plan, if any
// Left sibling, if any
// Right sibling, if any
// Parent plan, if this is a nested plan
// Random number to identify JsonTableExecContext for sanity checking
// State of the plan providing a row evaluated from "root" jsonpath
// Per-column JsonTablePlanStates for all columns including the nested
// ones.
// strict/lax flags is decomposed into four [un]wrap/error flags
// Convenience macro: return or throw error depending on context
export const JsonbTableRoutine: TableFuncRoutine = struct(TableFuncRoutine, { InitOpaque: JsonTableInitOpaque, SetDocument: JsonTableSetDocument, SetNamespace: null, SetRowFilter: null, SetColumnFilter: null, FetchRow: JsonTableFetchRow, GetValue: JsonTableGetValue, DestroyOpaque: JsonTableDestroyOpaque });

// User interface to JsonPath executor

/**
 * jsonb_path_exists
 *   Returns true if jsonpath returns at least one item for the specified
 *   jsonb value.  This function and jsonb_path_match() are used to
 *   implement @? and @@ operators, which in turn are intended to have an
 *   index support.  Thus, it's desirable to make it easier to achieve
 *   consistency between index scan results and sequential scan results.
 *   So, we throw as few errors as possible.  Regarding this function,
 *   such behavior also matches behavior of JSON_EXISTS() clause of
 *   SQL/JSON.  Regarding jsonb_path_match(), this function doesn't have
 *   an analogy in SQL/JSON, so we define its behavior on our own.
 */
export function jsonb_path_exists_internal(fcinfo: FunctionCallInfoBaseData, tz: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jp: JsonPath = DatumGetJsonPathP(fcinfo.args[1].value);
  let res: number = 0;
  let vars_: Jsonb = null;
  let silent: boolean = true;
  if (fcinfo.nargs === 4) {
    vars_ = DatumGetJsonbP(fcinfo.args[2].value);
    silent = DatumGetBool(fcinfo.args[3].value);
  }
  res = executeJsonPath(jp, vars_, getJsonPathVariableFromJsonb, countVariablesFromJsonb, jb, !silent, null, tz);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jb);
  }
  if (!samePtr(jp, JsonPath.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jp);
  }
  if (res === jperError) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(res === jperOk);
}

export function jsonb_path_exists(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_exists_internal(fcinfo, false);
}

export function jsonb_path_exists_tz(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_exists_internal(fcinfo, true);
}

/**
 * jsonb_path_exists_opr
 *   Implementation of operator "jsonb @? jsonpath" (2-argument version of
 *   jsonb_path_exists()).
 */
export function jsonb_path_exists_opr(fcinfo: FunctionCallInfoBaseData): Datum {
  // just call the other one -- it can handle both cases
  return jsonb_path_exists_internal(fcinfo, false);
}

/**
 * jsonb_path_match
 *   Returns jsonpath predicate result item for the specified jsonb value.
 *   See jsonb_path_exists() comment for details regarding error handling.
 */
export function jsonb_path_match_internal(fcinfo: FunctionCallInfoBaseData, tz: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jp: JsonPath = DatumGetJsonPathP(fcinfo.args[1].value);
  let vars_: Jsonb = null;
  let silent: boolean = true;
  if (fcinfo.nargs === 4) {
    vars_ = DatumGetJsonbP(fcinfo.args[2].value);
    silent = DatumGetBool(fcinfo.args[3].value);
  }
  const found = new JsonValueList();
  JsonValueListInit(found);
  executeJsonPath(jp, vars_, getJsonPathVariableFromJsonb, countVariablesFromJsonb, jb, !silent, found, tz);
  if (!samePtr(jb, Jsonb.of(DatumGetPointer(fcinfo.args[0].value)))) {
    pfree(jb);
  }
  if (!samePtr(jp, JsonPath.of(DatumGetPointer(fcinfo.args[1].value)))) {
    pfree(jp);
  }
  if (JsonValueListIsSingleton(found)) {
    const jbv: JsonbValue = JsonValueListHead(found);
    if (jbv.type === jbvBool) {
      return BoolGetDatum(jbv.val.boolean);
    }
    if (jbv.type === jbvNull) {
      fcinfo.isnull = true;
      return 0;
    }
  }
  if (!silent) {
    throw ereport(21, $c, 520, 'jsonb_path_match_internal')(errcode(135004290), errmsg("single boolean result is expected"));
  }
  fcinfo.isnull = true;
  return 0;
}

export function jsonb_path_match(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_match_internal(fcinfo, false);
}

export function jsonb_path_match_tz(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_match_internal(fcinfo, true);
}

/**
 * jsonb_path_match_opr
 *   Implementation of operator "jsonb @@ jsonpath" (2-argument version of
 *   jsonb_path_match()).
 */
export function jsonb_path_match_opr(fcinfo: FunctionCallInfoBaseData): Datum {
  // just call the other one -- it can handle both cases
  return jsonb_path_match_internal(fcinfo, false);
}

/**
 * jsonb_path_query
 *   Executes jsonpath for given jsonb document and returns result as
 *   rowset.
 */
export function jsonb_path_query_internal(fcinfo: FunctionCallInfoBaseData, tz: boolean): Datum {
  let funcctx: FuncCallContext = null;
  let iter: JsonValueListIterator = null;
  let v: JsonbValue = null;
  if (fcinfo.flinfo.fn_extra === null) {
    let jp: JsonPath = null;
    let jb: Jsonb = null;
    let vars_: Jsonb = null;
    let silent: boolean = false;
    let oldcontext: MemoryContextData = null;
    let found: JsonValueList = null;
    funcctx = init_MultiFuncCall(fcinfo);
    oldcontext = MemoryContextSwitchTo(funcctx.multi_call_memory_ctx);
    jb = DatumGetJsonbPCopy(fcinfo.args[0].value);
    jp = DatumGetJsonPathPCopy(fcinfo.args[1].value);
    vars_ = DatumGetJsonbPCopy(fcinfo.args[2].value);
    silent = DatumGetBool(fcinfo.args[3].value);
    found = new JsonValueList();
    JsonValueListInit(found);
    executeJsonPath(jp, vars_, getJsonPathVariableFromJsonb, countVariablesFromJsonb, jb, !silent, found, tz);
    iter = new JsonValueListIterator();
    JsonValueListInitIterator(found, iter);
    funcctx.user_fctx = iter;
    MemoryContextSwitchTo(oldcontext);
  }
  funcctx = per_MultiFuncCall(fcinfo);
  iter = funcctx.user_fctx;
  v = JsonValueListNext(iter);
  if (v === null) {
    {
      let rsi: ReturnSetInfo = null;
      end_MultiFuncCall(fcinfo, funcctx);
      rsi = fcinfo.resultinfo as any as ReturnSetInfo;
      rsi.isDone = ExprEndResult;
      fcinfo.isnull = true;
      return 0;
    }
  }
  {
    let rsi: ReturnSetInfo = null;
    funcctx.call_cntr++;
    rsi = fcinfo.resultinfo as any as ReturnSetInfo;
    rsi.isDone = ExprMultipleResult;
    return JsonbPGetDatum(JsonbValueToJsonb(v));
  }
}

export function jsonb_path_query(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_query_internal(fcinfo, false);
}

export function jsonb_path_query_tz(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_query_internal(fcinfo, true);
}

/**
 * jsonb_path_query_array
 *   Executes jsonpath for given jsonb document and returns result as
 *   jsonb array.
 */
export function jsonb_path_query_array_internal(fcinfo: FunctionCallInfoBaseData, tz: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jp: JsonPath = DatumGetJsonPathP(fcinfo.args[1].value);
  const vars_: Jsonb = DatumGetJsonbP(fcinfo.args[2].value);
  const silent: boolean = DatumGetBool(fcinfo.args[3].value);
  const found = new JsonValueList();
  JsonValueListInit(found);
  executeJsonPath(jp, vars_, getJsonPathVariableFromJsonb, countVariablesFromJsonb, jb, !silent, found, tz);
  return JsonbValueToJsonb(wrapItemsInArray(found)) ?? 0;
}

export function jsonb_path_query_array(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_query_array_internal(fcinfo, false);
}

export function jsonb_path_query_array_tz(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_query_array_internal(fcinfo, true);
}

/**
 * jsonb_path_query_first
 *   Executes jsonpath for given jsonb document and returns first result
 *   item.  If there are no items, NULL returned.
 */
export function jsonb_path_query_first_internal(fcinfo: FunctionCallInfoBaseData, tz: boolean): Datum {
  const jb: Jsonb = DatumGetJsonbP(fcinfo.args[0].value);
  const jp: JsonPath = DatumGetJsonPathP(fcinfo.args[1].value);
  const vars_: Jsonb = DatumGetJsonbP(fcinfo.args[2].value);
  const silent: boolean = DatumGetBool(fcinfo.args[3].value);
  const found = new JsonValueList();
  JsonValueListInit(found);
  executeJsonPath(jp, vars_, getJsonPathVariableFromJsonb, countVariablesFromJsonb, jb, !silent, found, tz);
  if (!JsonValueListIsEmpty(found)) {
    return JsonbValueToJsonb(JsonValueListHead(found)) ?? 0;
  } else {
    fcinfo.isnull = true;
    return 0;
  }
}

export function jsonb_path_query_first(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_query_first_internal(fcinfo, false);
}

export function jsonb_path_query_first_tz(fcinfo: FunctionCallInfoBaseData): Datum {
  return jsonb_path_query_first_internal(fcinfo, true);
}

// Execute functions for JsonPath

/**
 * Interface to jsonpath executor
 *
 * 'path' - jsonpath to be executed
 * 'vars' - variables to be substituted to jsonpath
 * 'getVar' - callback used by getJsonPathVariable() to extract variables from
 *   'vars'
 * 'countVars' - callback to count the number of jsonpath variables in 'vars'
 * 'json' - target document for jsonpath evaluation
 * 'throwErrors' - whether we should throw suppressible errors
 * 'result' - list to store result items into
 *
 * Returns an error if a recoverable error happens during processing, or NULL
 * on no error.
 *
 * Note, jsonb and jsonpath values should be available and untoasted during
 * work because JsonPathItem, JsonbValue and result item could have pointers
 * into input values.  If caller needs to just check if document matches
 * jsonpath, then it doesn't provide a result arg.  In this case executor
 * works till first positive result and does not check the rest if possible.
 * In other case it tries to find all the satisfied result items.
 */
export function executeJsonPath(path: JsonPath, vars_: any, getVar: (a0: any, a1: Ptr, a2: number, a3: JsonbValue, a4: Arr<number>) => JsonbValue, countVars: (a0: any) => number, json: Jsonb, throwErrors: boolean, result: JsonValueList, useTz: boolean): number {
  let res: number = 0;
  const jsp = new JsonPathItem();
  jspInit(jsp, path);
  const jbv = new JsonbValue();
  if (!JsonbExtractScalar(json.root, jbv)) {
    JsonbInitBinary(jbv, json);
  }
  const cxt = new JsonPathExecContext();
  cxt.vars = vars_;
  cxt.getVar = getVar;
  cxt.laxMode = (path.header & JSONPATH_LAX) >>> 0 !== 0;
  cxt.ignoreStructuralErrors = cxt.laxMode;
  cxt.root = jbv;
  cxt.current = jbv;
  cxt.baseObject.jbc = null;
  cxt.baseObject.id = 0;
  // 1 + number of base objects in vars
  cxt.lastGeneratedObjectId = 1 + countVars(vars_);
  cxt.innermostArraySize = -1;
  cxt.throwErrors = throwErrors;
  cxt.useTz = useTz;
  if (!cxt.laxMode && result === null) {
    // In strict mode we must get a complete list of values to check that
    // there are no errors at all.
    let isempty: boolean = false;
    const vals = new JsonValueList();
    JsonValueListInit(vals);
    res = executeItem(cxt, jsp, jbv, vals);
    isempty = JsonValueListIsEmpty(vals);
    JsonValueListClear(vals);
    if (res === jperError) {
      return res;
    }
    return (isempty ? jperNotFound : jperOk) >>> 0;
  }
  res = executeItem(cxt, jsp, jbv, result);
  return res;
}

/** Execute jsonpath with automatic unwrapping of current item in lax mode. */
export function executeItem(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, found: JsonValueList): number {
  return executeItemOptUnwrapTarget(cxt, jsp, jb, found, cxt.laxMode);
}

/**
 * Main jsonpath executor function: walks on jsonpath structure, finds
 * relevant parts of jsonb and evaluates expressions over them.
 * When 'unwrap' is true current SQL/JSON item is unwrapped if it is an array.
 */
export function executeItemOptUnwrapTarget(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, found: JsonValueList, unwrap: boolean): number {
  let res: number = jperNotFound;
  check_stack_depth();
  CHECK_FOR_INTERRUPTS();
  let baseObject = new JsonBaseObjectInfo();
  const elem = new JsonPathItem();
  switch (jsp.type) {
    case jpiNull:
    case jpiBool:
    case jpiNumeric:
    case jpiString:
    case jpiVariable:
      {
        const hasNext: boolean = jspGetNext(jsp, elem);
        if (!hasNext && found === null && jsp.type !== jpiVariable) {
          // Skip evaluation, but not for variables.  We must
          // trigger an error for the missing variable.
          res = jperOk;
          break;
        }
        baseObject.$set(cxt.baseObject);
        const v = new JsonbValue();
        getJsonPathItem(cxt, jsp, v);
        res = executeNextItem(cxt, jsp, elem, v, found);
        cxt.baseObject.$set(baseObject);
      }
      break;
    // all boolean item types:
    case jpiAnd:
    case jpiOr:
    case jpiNot:
    case jpiIsUnknown:
    case jpiEqual:
    case jpiNotEqual:
    case jpiLess:
    case jpiGreater:
    case jpiLessOrEqual:
    case jpiGreaterOrEqual:
    case jpiExists:
    case jpiStartsWith:
    case jpiLikeRegex:
      {
        const st: number = executeBoolItem(cxt, jsp, jb, true);
        res = appendBoolResult(cxt, jsp, found, st);
        break;
      }
    case jpiAdd:
      return executeBinaryArithmExpr(cxt, jsp, jb, numeric_add_safe, found);
    case jpiSub:
      return executeBinaryArithmExpr(cxt, jsp, jb, numeric_sub_safe, found);
    case jpiMul:
      return executeBinaryArithmExpr(cxt, jsp, jb, numeric_mul_safe, found);
    case jpiDiv:
      return executeBinaryArithmExpr(cxt, jsp, jb, numeric_div_safe, found);
    case jpiMod:
      return executeBinaryArithmExpr(cxt, jsp, jb, numeric_mod_safe, found);
    case jpiPlus:
      return executeUnaryArithmExpr(cxt, jsp, jb, null, found);
    case jpiMinus:
      return executeUnaryArithmExpr(cxt, jsp, jb, numeric_uminus, found);
    case jpiAnyArray:
      if (JsonbType(jb) === jbvArray) {
        const hasNext: boolean = jspGetNext(jsp, elem);
        res = executeItemUnwrapTargetArray(cxt, hasNext ? elem : null, jb, found, cxt.laxMode);
      } else if (cxt.laxMode) {
        res = executeNextItem(cxt, jsp, null, jb, found);
      } else if (!cxt.ignoreStructuralErrors) {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 889, 'executeItemOptUnwrapTarget')(errcode(151781506), errmsg("jsonpath wildcard array accessor can only be applied to an array"));
        } else {
          return jperError;
        }
      }
      break;
    case jpiAnyKey:
      if (JsonbType(jb) === jbvObject) {
        const hasNext: boolean = jspGetNext(jsp, elem);
        if (jb.type !== jbvBinary) {
          throw elog(21, $c, 900, 'executeItemOptUnwrapTarget')("invalid jsonb object type: %d", jb.type);
        }
        return executeAnyItem(cxt, hasNext ? elem : null, jb.val.binary.data, found, 1, 1, 1, false, cxt.laxMode);
      } else if (unwrap && JsonbType(jb) === jbvArray) {
        return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
      } else if (!cxt.ignoreStructuralErrors) {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 912, 'executeItemOptUnwrapTarget')(errcode(319553666), errmsg("jsonpath wildcard member accessor can only be applied to an object"));
        } else {
          return jperError;
        }
      }
      break;
    case jpiIndexArray:
      if (JsonbType(jb) === jbvArray || cxt.laxMode) {
        const innermostArraySize: number = cxt.innermostArraySize;
        let i: number = 0;
        let size: number = JsonbArraySize(jb);
        const singleton: boolean = size < 0;
        const hasNext: boolean = jspGetNext(jsp, elem);
        if (singleton) {
          size = 1;
        }
        cxt.innermostArraySize = size; // for LAST evaluation
        for (i = 0; i < jsp.content.array.nelems; i++) {
          let index: number = 0;
          const index_from = [0];
          const index_to = [0];
          const to = new JsonPathItem();
          const from = new JsonPathItem();
          const range: boolean = jspGetArraySubscript(jsp, from, to, i);
          res = getArrayIndex(cxt, from, jb, index_from);
          if (res === jperError) {
            break;
          }
          if (range) {
            res = getArrayIndex(cxt, to, jb, index_to);
            if (res === jperError) {
              break;
            }
          } else {
            index_to[0] = index_from[0];
          }
          if (!cxt.ignoreStructuralErrors && (index_from[0] < 0 || index_from[0] > index_to[0] || index_to[0] >= size)) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 961, 'executeItemOptUnwrapTarget')(errcode(51118210), errmsg("jsonpath array subscript is out of bounds"));
            } else {
              return jperError;
            }
          }
          if (index_from[0] < 0) {
            index_from[0] = 0;
          }
          if (index_to[0] >= size) {
            index_to[0] = size - 1;
          }
          res = jperNotFound;
          for (index = index_from[0]; index <= index_to[0]; index++) {
            let v: JsonbValue = null;
            if (singleton) {
              v = jb;
            } else {
              v = getIthJsonbValueFromContainer(jb.val.binary.data, index >>> 0);
              if (v === null) {
                continue;
              }
            }
            if (!hasNext && found === null) {
              return jperOk;
            }
            res = executeNextItem(cxt, jsp, elem, v, found);
            if (res === jperError) {
              break;
            }
            if (res === jperOk && found === null) {
              break;
            }
          }
          if (res === jperError) {
            break;
          }
          if (res === jperOk && found === null) {
            break;
          }
        }
        cxt.innermostArraySize = innermostArraySize;
      } else if (!cxt.ignoreStructuralErrors) {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 1013, 'executeItemOptUnwrapTarget')(errcode(151781506), errmsg("jsonpath array accessor can only be applied to an array"));
        } else {
          return jperError;
        }
      }
      break;
    case jpiAny:
      {
        const hasNext: boolean = jspGetNext(jsp, elem);
        // first try without any intermediate steps
        if (jsp.content.anybounds.first === 0) {
          let savedIgnoreStructuralErrors: boolean = false;
          savedIgnoreStructuralErrors = cxt.ignoreStructuralErrors;
          cxt.ignoreStructuralErrors = true;
          res = executeNextItem(cxt, jsp, elem, jb, found);
          cxt.ignoreStructuralErrors = savedIgnoreStructuralErrors;
          if (res === jperOk && found === null) {
            break;
          }
        }
        if (jb.type === jbvBinary) {
          res = executeAnyItem(cxt, hasNext ? elem : null, jb.val.binary.data, found, 1, jsp.content.anybounds.first, jsp.content.anybounds.last, true, cxt.laxMode);
        }
        break;
      }
    case jpiKey:
      if (JsonbType(jb) === jbvObject) {
        let v: JsonbValue = null;
        const key = new JsonbValue();
        key.type = jbvString;
        key.val.string.val = jspGetString(jsp, key.val.string.len$);
        v = findJsonbValueFromContainer(jb.val.binary.data, JB_FOBJECT, key);
        if (v !== null) {
          res = executeNextItem(cxt, jsp, null, v, found);
          pfree(v);
        } else if (!cxt.ignoreStructuralErrors) {
          if (!cxt.throwErrors) {
            return jperError;
          }
          throw ereport(21, $c, 1074, 'executeItemOptUnwrapTarget')(errcode(285999234), errmsg("JSON object does not contain key \"%s\"", pnstrdup(key.val.string.val, key.val.string.len)));
        }
      } else if (unwrap && JsonbType(jb) === jbvArray) {
        return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
      } else if (!cxt.ignoreStructuralErrors) {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 1086, 'executeItemOptUnwrapTarget')(errcode(285999234), errmsg("jsonpath member accessor can only be applied to an object"));
        } else {
          return jperError;
        }
      }
      break;
    case jpiCurrent:
      res = executeNextItem(cxt, jsp, null, cxt.current, found);
      break;
    case jpiRoot:
      jb = cxt.root;
      baseObject.$set(setBaseObject(cxt, jb, 0));
      res = executeNextItem(cxt, jsp, null, jb, found);
      cxt.baseObject.$set(baseObject);
      break;
    case jpiFilter:
      {
        let st: number = 0;
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        jspGetArg(jsp, elem);
        st = executeNestedBoolItem(cxt, elem, jb);
        if (st !== jpbTrue) {
          res = jperNotFound;
        } else {
          res = executeNextItem(cxt, jsp, null, jb, found);
        }
        break;
      }
    case jpiType:
      {
        const jbv = new JsonbValue();
        jbv.type = jbvString;
        jbv.val.string.val = pstrdup(JsonbTypeName(jb));
        jbv.val.string.len = strlen(jbv.val.string.val) | 0;
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiSize:
      {
        let size: number = JsonbArraySize(jb);
        if (size < 0) {
          if (!cxt.laxMode) {
            if (!cxt.ignoreStructuralErrors) {
              if (cxt.throwErrors) {
                throw ereport(21, $c, 1143, 'executeItemOptUnwrapTarget')(errcode(151781506), errmsg("jsonpath item method .%s() can only be applied to an array", jspOperationName(jsp.type)));
              } else {
                return jperError;
              }
            }
            break;
          }
          size = 1;
        }
        const jbv = new JsonbValue();
        jbv.type = jbvNumeric;
        jbv.val.numeric = int64_to_numeric(BigInt(size));
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiAbs:
      return executeNumericItemMethod(cxt, jsp, jb, unwrap, numeric_abs, found);
    case jpiFloor:
      return executeNumericItemMethod(cxt, jsp, jb, unwrap, numeric_floor, found);
    case jpiCeiling:
      return executeNumericItemMethod(cxt, jsp, jb, unwrap, numeric_ceil, found);
    case jpiDouble:
      {
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        if (jb.type === jbvNumeric) {
          const tmp: Ptr = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(jb.val.numeric)));
          let val: number = 0;
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          val = float8in_internal(tmp, null, $("double precision"), tmp, escontext as any as Node);
          if (escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1194, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", tmp, jspOperationName(jsp.type), "double precision"));
            } else {
              return jperError;
            }
          }
          if (isinf(val) !== 0 || Number.isNaN(val)) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1199, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("NaN or Infinity is not allowed for jsonpath item method .%s()", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
          }
          res = jperOk;
        } else {
          if (jb.type === jbvString) {
            // cast string as double
            let val: number = 0;
            const tmp: Ptr = pnstrdup(jb.val.string.val, jb.val.string.len);
            const escontext = new ErrorSaveContext();
            escontext.type = T_ErrorSaveContext;
            val = float8in_internal(tmp, null, $("double precision"), tmp, escontext as any as Node);
            if (escontext.error_occurred) {
              if (cxt.throwErrors) {
                throw ereport(21, $c, 1220, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", tmp, jspOperationName(jsp.type), "double precision"));
              } else {
                return jperError;
              }
            }
            if (isinf(val) !== 0 || Number.isNaN(val)) {
              if (cxt.throwErrors) {
                throw ereport(21, $c, 1225, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("NaN or Infinity is not allowed for jsonpath item method .%s()", jspOperationName(jsp.type)));
              } else {
                return jperError;
              }
            }
            const jbv = new JsonbValue();
            jb = jbv;
            jb.type = jbvNumeric;
            jb.val.numeric = DatumGetNumeric(DirectFunctionCall1Coll(float8_numeric, 0, Float8GetDatum(val)));
            res = jperOk;
          }
        }
        if (res === jperNotFound) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 1238, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a string or numeric value", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        res = executeNextItem(cxt, jsp, null, jb, found);
      }
      break;
    case jpiDatetime:
    case jpiDate:
    case jpiTime:
    case jpiTimeTz:
    case jpiTimestamp:
    case jpiTimestampTz:
      if (unwrap && JsonbType(jb) === jbvArray) {
        return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
      }
      return executeDateTimeMethod(cxt, jsp, jb, found);
    case jpiKeyValue:
      if (unwrap && JsonbType(jb) === jbvArray) {
        return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
      }
      return executeKeyValueMethod(cxt, jsp, jb, found);
    case jpiLast:
      {
        let last: number = 0;
        const hasNext: boolean = jspGetNext(jsp, elem);
        if (cxt.innermostArraySize < 0) {
          throw elog(21, $c, 1271, 'executeItemOptUnwrapTarget')("evaluating jsonpath LAST outside of array subscript");
        }
        if (!hasNext && found === null) {
          res = jperOk;
          break;
        }
        last = cxt.innermostArraySize - 1;
        const jbv = new JsonbValue();
        jbv.type = jbvNumeric;
        jbv.val.numeric = int64_to_numeric(BigInt(last));
        res = executeNextItem(cxt, jsp, elem, jbv, found);
      }
      break;
    case jpiBigint:
      {
        const datum: Datum[] = [0];
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        if (jb.type === jbvNumeric) {
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          let val: bigint = 0n;
          val = numeric_int8_safe(jb.val.numeric, escontext as any as Node);
          if (escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1306, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(jb.val.numeric))), jspOperationName(jsp.type), "bigint"));
            } else {
              return jperError;
            }
          }
          datum[0] = Int64GetDatum(val);
          res = jperOk;
        } else if (jb.type === jbvString) {
          // cast string as bigint
          const tmp: Ptr = pnstrdup(jb.val.string.val, jb.val.string.len);
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          let noerr: boolean = false;
          noerr = DirectInputFunctionCallSafe(int8in, tmp, InvalidOid, -1, escontext as any as Node, datum);
          if (!noerr || escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1331, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", tmp, jspOperationName(jsp.type), "bigint"));
            } else {
              return jperError;
            }
          }
          res = jperOk;
        }
        if (res === jperNotFound) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 1339, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a string or numeric value", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        const jbv = new JsonbValue();
        jbv.type = jbvNumeric;
        jbv.val.numeric = DatumGetNumeric(DirectFunctionCall1Coll(int8_numeric, 0, datum[0]));
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiBoolean:
      {
        const bval = [false];
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        if (jb.type === jbvBool) {
          bval[0] = jb.val.boolean;
          res = jperOk;
        } else if (jb.type === jbvNumeric) {
          let ival: number = 0;
          const datum: Datum[] = [0];
          let noerr: boolean = false;
          const tmp: Ptr = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(jb.val.numeric)));
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          noerr = DirectInputFunctionCallSafe(int4in, tmp, InvalidOid, -1, escontext as any as Node, datum);
          if (!noerr || escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1382, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", tmp, jspOperationName(jsp.type), "boolean"));
            } else {
              return jperError;
            }
          }
          ival = DatumGetInt32(datum[0]);
          if (ival === 0) {
            bval[0] = false;
          } else {
            bval[0] = true;
          }
          res = jperOk;
        } else if (jb.type === jbvString) {
          // cast string as boolean
          const tmp: Ptr = pnstrdup(jb.val.string.val, jb.val.string.len);
          if (!parse_bool(tmp, bval)) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1402, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", tmp, jspOperationName(jsp.type), "boolean"));
            } else {
              return jperError;
            }
          }
          res = jperOk;
        }
        if (res === jperNotFound) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 1411, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a boolean, string, or numeric value", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        const jbv = new JsonbValue();
        jbv.type = jbvBool;
        jbv.val.boolean = bval[0];
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiDecimal:
    case jpiNumber:
      {
        let num: NumericData = null;
        let numstr: Ptr = null;
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        if (jb.type === jbvNumeric) {
          num = jb.val.numeric;
          if (numeric_is_nan(num) || numeric_is_inf(num)) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1438, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("NaN or Infinity is not allowed for jsonpath item method .%s()", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
          }
          if (jsp.type === jpiDecimal) {
            numstr = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(num)));
          }
          res = jperOk;
        } else if (jb.type === jbvString) {
          // cast string as number
          const datum: Datum[] = [0];
          let noerr: boolean = false;
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          numstr = pnstrdup(jb.val.string.val, jb.val.string.len);
          noerr = DirectInputFunctionCallSafe(numeric_in, numstr, InvalidOid, -1, escontext as any as Node, datum);
          if (!noerr || escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1463, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", numstr, jspOperationName(jsp.type), "numeric"));
            } else {
              return jperError;
            }
          }
          num = DatumGetNumeric(datum[0]);
          if (numeric_is_nan(num) || numeric_is_inf(num)) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1470, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("NaN or Infinity is not allowed for jsonpath item method .%s()", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
          }
          res = jperOk;
        }
        if (res === jperNotFound) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 1479, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a string or numeric value", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        // If we have arguments, then they must be the precision and
        // optional scale used in .decimal().  Convert them to the
        // typmod equivalent and then truncate the numeric value per
        // this typmod details.
        if (jsp.type === jpiDecimal && jsp.content.args.left !== 0) {
          const numdatum: Datum[] = [0];
          let dtypmod: number = 0;
          let precision: number = 0;
          let scale: number = 0;
          let noerr: boolean = false;
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          jspGetLeftArg(jsp, elem);
          if (elem.type !== jpiNumeric) {
            throw elog(21, $c, 1501, 'executeItemOptUnwrapTarget')("invalid jsonpath item type for .decimal() precision");
          }
          precision = numeric_int4_safe(jspGetNumeric(elem), escontext as any as Node);
          if (escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1506, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("precision of jsonpath item method .%s() is out of range for type integer", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
          }
          if (jsp.content.args.right) {
            jspGetRightArg(jsp, elem);
            if (elem.type !== jpiNumeric) {
              throw elog(21, $c, 1515, 'executeItemOptUnwrapTarget')("invalid jsonpath item type for .decimal() scale");
            }
            scale = numeric_int4_safe(jspGetNumeric(elem), escontext as any as Node);
            if (escontext.error_occurred) {
              if (cxt.throwErrors) {
                throw ereport(21, $c, 1520, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("scale of jsonpath item method .%s() is out of range for type integer", jspOperationName(jsp.type)));
              } else {
                return jperError;
              }
            }
          }
          // Pack the precision and scale into a numeric typmod
          dtypmod = make_numeric_typmod_safe(precision, scale, cxt.throwErrors ? null : escontext as any as Node);
          if (escontext.error_occurred) {
            return jperError;
          }
          // Convert numstr to Numeric with typmod
          noerr = DirectInputFunctionCallSafe(numeric_in, numstr, InvalidOid, dtypmod, escontext as any as Node, numdatum);
          if (!noerr || escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1540, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", numstr, jspOperationName(jsp.type), "numeric"));
            } else {
              return jperError;
            }
          }
          num = DatumGetNumeric(numdatum[0]);
        }
        const jbv = new JsonbValue();
        jbv.type = jbvNumeric;
        jbv.val.numeric = num;
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiInteger:
      {
        const datum: Datum[] = [0];
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        if (jb.type === jbvNumeric) {
          let val: number = 0;
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          val = numeric_int4_safe(jb.val.numeric, escontext as any as Node);
          if (escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1572, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(jb.val.numeric))), jspOperationName(jsp.type), "integer"));
            } else {
              return jperError;
            }
          }
          datum[0] = Int32GetDatum(val);
          res = jperOk;
        } else if (jb.type === jbvString) {
          // cast string as integer
          const tmp: Ptr = pnstrdup(jb.val.string.val, jb.val.string.len);
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          let noerr: boolean = false;
          noerr = DirectInputFunctionCallSafe(int4in, tmp, InvalidOid, -1, escontext as any as Node, datum);
          if (!noerr || escontext.error_occurred) {
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1596, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("argument \"%s\" of jsonpath item method .%s() is invalid for type %s", tmp, jspOperationName(jsp.type), "integer"));
            } else {
              return jperError;
            }
          }
          res = jperOk;
        }
        if (res === jperNotFound) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 1604, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a string or numeric value", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        const jbv = new JsonbValue();
        jbv.type = jbvNumeric;
        jbv.val.numeric = DatumGetNumeric(DirectFunctionCall1Coll(int4_numeric, 0, datum[0]));
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiStringFunc:
      {
        let tmp: Ptr = null;
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        switch (JsonbType(jb)) {
          case jbvString:
            // Value is not necessarily null-terminated, so we do
            // pnstrdup() here.
            tmp = pnstrdup(jb.val.string.val, jb.val.string.len);
            break;
          case jbvNumeric:
            tmp = DatumGetCString(DirectFunctionCall1Coll(numeric_out, 0, NumericGetDatum(jb.val.numeric)));
            break;
          case jbvBool:
            tmp = jb.val.boolean ? $("true") : $("false");
            break;
          case jbvDatetime:
            {
              const buf = newBytes(129);
              JsonEncodeDateTime(buf, jb.val.datetime.value, jb.val.datetime.typid, jb.val.datetime.tz$);
              tmp = pstrdup(buf);
            }
            break;
          case jbvNull:
          case jbvArray:
          case jbvObject:
          case jbvBinary:
            if (cxt.throwErrors) {
              throw ereport(21, $c, 1658, 'executeItemOptUnwrapTarget')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a boolean, string, numeric, or datetime value", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
            break;
        } // We must have set tmp above
        const jbv = new JsonbValue();
        jbv.val.string.val = tmp;
        jbv.val.string.len = strlen(jbv.val.string.val) | 0;
        jbv.type = jbvString;
        res = executeNextItem(cxt, jsp, null, jbv, found);
      }
      break;
    case jpiStrReplace:
    case jpiStrLower:
    case jpiStrUpper:
    case jpiStrLtrim:
    case jpiStrRtrim:
    case jpiStrBtrim:
    case jpiStrInitcap:
    case jpiStrSplitPart:
      {
        if (unwrap && JsonbType(jb) === jbvArray) {
          return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
        }
        return executeStringInternalMethod(cxt, jsp, jb, found);
      }
      break;
    default:
      throw elog(21, $c, 1691, 'executeItemOptUnwrapTarget')("unrecognized jsonpath item type: %d", jsp.type);
  }
  return res;
}

/** Unwrap current array item and execute jsonpath for each of its elements. */
export function executeItemUnwrapTargetArray(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, found: JsonValueList, unwrapElements: boolean): number {
  if (jb.type !== jbvBinary) {
    throw elog(21, $c, 1708, 'executeItemUnwrapTargetArray')("invalid jsonb array value type: %d", jb.type);
  }
  return executeAnyItem(cxt, jsp, jb.val.binary.data, found, 1, 1, 1, false, unwrapElements);
}

/**
 * Execute next jsonpath item if exists.  Otherwise put "v" to the "found"
 * list if provided.
 */
export function executeNextItem(cxt: JsonPathExecContext, cur: JsonPathItem, next: JsonPathItem, v: JsonbValue, found: JsonValueList): number {
  let hasNext: boolean = false;
  if (cur === null) {
    hasNext = next !== null;
  } else {
    if (next) {
      hasNext = cur.nextPos > 0;
    } else {
      const elem = new JsonPathItem();
      next = elem;
      hasNext = jspGetNext(cur, next);
    }
  }
  if (hasNext) {
    return executeItem(cxt, next, v, found);
  }
  if (found) {
    JsonValueListAppend(found, v);
  }
  return jperOk;
}

/**
 * Same as executeItem(), but when "unwrap == true" automatically unwraps
 * each array item from the resulting sequence in lax mode.
 */
export function executeItemOptUnwrapResult(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, unwrap: boolean, found: JsonValueList): number {
  if (unwrap && cxt.laxMode) {
    let res: number = 0;
    let item: JsonbValue = null;
    const seq = new JsonValueList();
    JsonValueListInit(seq);
    res = executeItem(cxt, jsp, jb, seq);
    if (res === jperError) {
      JsonValueListClear(seq);
      return res;
    }
    const it = new JsonValueListIterator();
    JsonValueListInitIterator(seq, it);
    while (item = JsonValueListNext(it)) {
      if (JsonbType(item) === jbvArray) {
        executeItemUnwrapTargetArray(cxt, null, item, found, false);
      } else {
        JsonValueListAppend(found, item);
      }
    }
    JsonValueListClear(seq);
    return jperOk;
  }
  return executeItem(cxt, jsp, jb, found);
}

/** Same as executeItemOptUnwrapResult(), but with error suppression. */
export function executeItemOptUnwrapResultNoThrow(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, unwrap: boolean, found: JsonValueList): number {
  let res: number = 0;
  const throwErrors: boolean = cxt.throwErrors;
  cxt.throwErrors = false;
  res = executeItemOptUnwrapResult(cxt, jsp, jb, unwrap, found);
  cxt.throwErrors = throwErrors;
  return res;
}

/** Execute boolean-valued jsonpath expression. */
export function executeBoolItem(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, canHaveNext: boolean): number {
  let res: number = 0;
  let res2: number = 0;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  if (!canHaveNext && jsp.nextPos > 0) {
    throw elog(21, $c, 1825, 'executeBoolItem')("boolean jsonpath item cannot have next item");
  }
  const rarg = new JsonPathItem();
  const larg = new JsonPathItem();
  switch (jsp.type) {
    case jpiAnd:
      jspGetLeftArg(jsp, larg);
      res = executeBoolItem(cxt, larg, jb, false);
      if (res === jpbFalse) {
        return jpbFalse;
      }
      // SQL/JSON says that we should check second arg in case of
      // jperError
      jspGetRightArg(jsp, rarg);
      res2 = executeBoolItem(cxt, rarg, jb, false);
      return res2 === jpbTrue ? res : res2;
    case jpiOr:
      jspGetLeftArg(jsp, larg);
      res = executeBoolItem(cxt, larg, jb, false);
      if (res === jpbTrue) {
        return jpbTrue;
      }
      jspGetRightArg(jsp, rarg);
      res2 = executeBoolItem(cxt, rarg, jb, false);
      return res2 === jpbFalse ? res : res2;
    case jpiNot:
      jspGetArg(jsp, larg);
      res = executeBoolItem(cxt, larg, jb, false);
      if (res === jpbUnknown) {
        return jpbUnknown;
      }
      return (res === jpbTrue ? jpbFalse : jpbTrue) >>> 0;
    case jpiIsUnknown:
      jspGetArg(jsp, larg);
      res = executeBoolItem(cxt, larg, jb, false);
      return (res === jpbUnknown ? jpbTrue : jpbFalse) >>> 0;
    case jpiEqual:
    case jpiNotEqual:
    case jpiLess:
    case jpiGreater:
    case jpiLessOrEqual:
    case jpiGreaterOrEqual:
      jspGetLeftArg(jsp, larg);
      jspGetRightArg(jsp, rarg);
      return executePredicate(cxt, jsp, larg, rarg, jb, true, executeComparison, cxt);
    case jpiStartsWith: // 'whole STARTS WITH initial'
      jspGetLeftArg(jsp, larg); // 'whole'
      jspGetRightArg(jsp, rarg); // 'initial'
      return executePredicate(cxt, jsp, larg, rarg, jb, false, executeStartsWith, null);
    case jpiLikeRegex: // 'expr LIKE_REGEX pattern FLAGS flags'
      {
        // 'expr' is a sequence-returning expression.  'pattern' is a
        // regex string literal.  SQL/JSON standard requires XQuery
        // regexes, but we use Postgres regexes here.  'flags' is a
        // string literal converted to integer flags at compile-time.
        jspInitByBuffer(larg, jsp.base, jsp.content.like_regex.expr);
        const lrcxt = new JsonLikeRegexContext();
        return executePredicate(cxt, jsp, larg, null, jb, false, executeLikeRegex, lrcxt);
      }
    case jpiExists:
      jspGetArg(jsp, larg);
      if (!cxt.laxMode) {
        // In strict mode we must get a complete list of values to
        // check that there are no errors at all.
        let res: number = 0;
        let isempty: boolean = false;
        const vals = new JsonValueList();
        JsonValueListInit(vals);
        res = executeItemOptUnwrapResultNoThrow(cxt, larg, jb, false, vals);
        isempty = JsonValueListIsEmpty(vals);
        JsonValueListClear(vals);
        if (res === jperError) {
          return jpbUnknown;
        }
        return (isempty ? jpbFalse : jpbTrue) >>> 0;
      } else {
        const res: number = executeItemOptUnwrapResultNoThrow(cxt, larg, jb, false, null);
        if (res === jperError) {
          return jpbUnknown;
        }
        return (res === jperOk ? jpbTrue : jpbFalse) >>> 0;
      }
    default:
      throw elog(21, $c, 1946, 'executeBoolItem')("invalid boolean jsonpath item type: %d", jsp.type);
      return jpbUnknown;
  }
}

/**
 * Execute nested (filters etc.) boolean expression pushing current SQL/JSON
 * item onto the stack.
 */
export function executeNestedBoolItem(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue): number {
  let prev: JsonbValue = null;
  let res: number = 0;
  prev = cxt.current;
  cxt.current = jb;
  res = executeBoolItem(cxt, jsp, jb, false);
  cxt.current = prev;
  return res;
}

/**
 * Implementation of several jsonpath nodes:
 *  - jpiAny (.** accessor),
 *  - jpiAnyKey (.* accessor),
 *  - jpiAnyArray ([*] accessor)
 */
export function executeAnyItem(cxt: JsonPathExecContext, jsp: JsonPathItem, jbc: JsonbContainer, found: JsonValueList, level: number, first: number, last: number, ignoreStructuralErrors: boolean, unwrapNext: boolean): number {
  let res: number = jperNotFound;
  const it = [null] as Arr<JsonbIterator>;
  let r: number = 0;
  check_stack_depth();
  if (level > last) {
    return res;
  }
  it[0] = JsonbIteratorInit(jbc);
  const v = new JsonbValue();
  // Recursively iterate over jsonb objects/arrays
  while ((r = JsonbIteratorNext(it, v, true) | 0) !== WJB_DONE) {
    if (r === WJB_KEY) {
      r = JsonbIteratorNext(it, v, true) | 0;
    }
    if (r === WJB_VALUE || r === WJB_ELEM) {
      if (level >= first || first === PG_UINT32_MAX && last === PG_UINT32_MAX && v.type !== jbvBinary) {
        // leaves only requested
        // check expression
        if (jsp) {
          if (ignoreStructuralErrors) {
            let savedIgnoreStructuralErrors: boolean = false;
            savedIgnoreStructuralErrors = cxt.ignoreStructuralErrors;
            cxt.ignoreStructuralErrors = true;
            res = executeItemOptUnwrapTarget(cxt, jsp, v, found, unwrapNext);
            cxt.ignoreStructuralErrors = savedIgnoreStructuralErrors;
          } else {
            res = executeItemOptUnwrapTarget(cxt, jsp, v, found, unwrapNext);
          }
          if (res === jperError) {
            break;
          }
          if (res === jperOk && found === null) {
            break;
          }
        } else if (found) {
          JsonValueListAppend(found, v);
        } else {
          return jperOk;
        }
      }
      if (level < last && v.type === jbvBinary) {
        res = executeAnyItem(cxt, jsp, v.val.binary.data, found, (level + 1) >>> 0, first, last, ignoreStructuralErrors, unwrapNext);
        if (res === jperError) {
          break;
        }
        if (res === jperOk && found === null) {
          break;
        }
      }
    }
  }
  return res;
}

/**
 * Execute unary or binary predicate.
 *
 * Predicates have existence semantics, because their operands are item
 * sequences.  Pairs of items from the left and right operand's sequences are
 * checked.  TRUE returned only if any pair satisfying the condition is found.
 * In strict mode, even if the desired pair has already been found, all pairs
 * still need to be examined to check the absence of errors.  If any error
 * occurs, UNKNOWN (analogous to SQL NULL) is returned.
 */
export function executePredicate(cxt: JsonPathExecContext, pred: JsonPathItem, larg: JsonPathItem, rarg: JsonPathItem, jb: JsonbValue, unwrapRightArg: boolean, exec: (a0: JsonPathItem, a1: JsonbValue, a2: JsonbValue, a3: any) => number, param: any): number {
  let res: number = 0;
  let lseqit: JsonValueListIterator;
  let lseq: JsonValueList;
  let rseq: JsonValueList;
  let lval: JsonbValue = null;
  let error: boolean = false;
  let found: boolean = false;
  exit: {
    lseqit = new JsonValueListIterator();
    lseq = new JsonValueList();
    rseq = new JsonValueList();
    error = false;
    found = false;
    JsonValueListInit(lseq);
    JsonValueListInit(rseq);
    // Left argument is always auto-unwrapped.
    res = executeItemOptUnwrapResultNoThrow(cxt, larg, jb, true, lseq);
    if (res === jperError) {
      error = true;
      break exit;
    }
    if (rarg) {
      // Right argument is conditionally auto-unwrapped.
      res = executeItemOptUnwrapResultNoThrow(cxt, rarg, jb, unwrapRightArg, rseq);
      if (res === jperError) {
        error = true;
        break exit;
      }
    }
    JsonValueListInitIterator(lseq, lseqit);
    while (lval = JsonValueListNext(lseqit)) {
      let rval: JsonbValue = null;
      let first: boolean = true;
      const rseqit = new JsonValueListIterator();
      JsonValueListInitIterator(rseq, rseqit);
      if (rarg) {
        rval = JsonValueListNext(rseqit);
      } else {
        rval = null;
      }
      // Loop over right arg sequence or do single pass otherwise
      while (rarg ? rval !== null : first) {
        const res: number = exec(pred, lval, rval, param);
        if (res === jpbUnknown) {
          error = true;
          if (!cxt.laxMode) {
            found = false; // return unknown, not success
            break exit;
          }
        } else if (res === jpbTrue) {
          found = true;
          if (cxt.laxMode) {
            break exit;
          }
        }
        first = false;
        if (rarg) {
          rval = JsonValueListNext(rseqit);
        }
      }
    }
  }
  JsonValueListClear(lseq);
  JsonValueListClear(rseq);
  if (found) { // possible only in strict mode
    return jpbTrue;
  }
  if (error) { // possible only in lax mode
    return jpbUnknown;
  }
  return jpbFalse;
}

/**
 * Execute binary arithmetic expression on singleton numeric operands.
 * Array operands are automatically unwrapped in lax mode.
 */
export function executeBinaryArithmExpr(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, func: (a0: NumericData, a1: NumericData, a2: Node) => NumericData, found: JsonValueList): number {
  let jper: number = 0;
  let lval: JsonbValue = null;
  let rval: JsonbValue = null;
  let res: NumericData = null;
  const lseq = new JsonValueList();
  JsonValueListInit(lseq);
  const rseq = new JsonValueList();
  JsonValueListInit(rseq);
  const elem = new JsonPathItem();
  jspGetLeftArg(jsp, elem);
  // XXX: By standard only operands of multiplicative expressions are
  // unwrapped.  We extend it to other binary arithmetic expressions too.
  jper = executeItemOptUnwrapResult(cxt, elem, jb, true, lseq);
  if (jper === jperError) {
    JsonValueListClear(lseq);
    JsonValueListClear(rseq);
    return jper;
  }
  jspGetRightArg(jsp, elem);
  jper = executeItemOptUnwrapResult(cxt, elem, jb, true, rseq);
  if (jper === jperError) {
    JsonValueListClear(lseq);
    JsonValueListClear(rseq);
    return jper;
  }
  if (!JsonValueListIsSingleton(lseq) || (lval = getScalar(JsonValueListHead(lseq), jbvNumeric)) === null) {
    JsonValueListClear(lseq);
    JsonValueListClear(rseq);
    if (cxt.throwErrors) {
      throw ereport(21, $c, 2207, 'executeBinaryArithmExpr')(errcode(135004290), errmsg("left operand of jsonpath operator %s is not a single numeric value", jspOperationName(jsp.type)));
    } else {
      return jperError;
    }
  }
  if (!JsonValueListIsSingleton(rseq) || (rval = getScalar(JsonValueListHead(rseq), jbvNumeric)) === null) {
    JsonValueListClear(lseq);
    JsonValueListClear(rseq);
    if (cxt.throwErrors) {
      throw ereport(21, $c, 2218, 'executeBinaryArithmExpr')(errcode(135004290), errmsg("right operand of jsonpath operator %s is not a single numeric value", jspOperationName(jsp.type)));
    } else {
      return jperError;
    }
  }
  if (cxt.throwErrors) {
    res = func(lval.val.numeric, rval.val.numeric, null);
  } else {
    const escontext = new ErrorSaveContext();
    escontext.type = T_ErrorSaveContext;
    res = func(lval.val.numeric, rval.val.numeric, escontext as any as Node);
    if (escontext.error_occurred) {
      JsonValueListClear(lseq);
      JsonValueListClear(rseq);
      return jperError;
    }
  }
  JsonValueListClear(lseq);
  JsonValueListClear(rseq);
  if (!jspGetNext(jsp, elem) && found === null) {
    return jperOk;
  }
  const resval = new JsonbValue();
  resval.type = jbvNumeric;
  resval.val.numeric = res;
  return executeNextItem(cxt, jsp, elem, resval, found);
}

/**
 * Execute unary arithmetic expression for each numeric item in its operand's
 * sequence.  Array operand is automatically unwrapped in lax mode.
 */
export function executeUnaryArithmExpr(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, func: PGFunction, found: JsonValueList): number {
  let jper: number = 0;
  let jper2: number = 0;
  let elem: JsonPathItem;
  let seq: JsonValueList;
  let it: JsonValueListIterator;
  let val: JsonbValue = null;
  let hasNext: boolean = false;
  exit: {
    elem = new JsonPathItem();
    seq = new JsonValueList();
    it = new JsonValueListIterator();
    JsonValueListInit(seq);
    jspGetArg(jsp, elem);
    jper = executeItemOptUnwrapResult(cxt, elem, jb, true, seq);
    if (jper === jperError) {
      break exit;
    }
    jper = jperNotFound;
    hasNext = jspGetNext(jsp, elem);
    JsonValueListInitIterator(seq, it);
    while (val = JsonValueListNext(it)) {
      if (val = getScalar(val, jbvNumeric)) {
        if (found === null && !hasNext) {
          jper = jperOk;
          break exit;
        }
      } else {
        if (found === null && !hasNext) {
          continue;
        }
        // skip non-numerics processing
        JsonValueListClear(seq);
        if (cxt.throwErrors) {
          throw ereport(21, $c, 2299, 'executeUnaryArithmExpr')(errcode(302776450), errmsg("operand of unary jsonpath operator %s is not a numeric value", jspOperationName(jsp.type)));
        } else {
          return jperError;
        }
      }
      if (func) {
        val.val.numeric = DatumGetNumeric(DirectFunctionCall1Coll(func, 0, NumericGetDatum(val.val.numeric)));
      }
      jper2 = executeNextItem(cxt, jsp, elem, val, found);
      if (jper2 === jperError) {
        jper = jper2;
        break exit;
      }
      if (jper2 === jperOk) {
        jper = jperOk;
        if (found === null) {
          break exit;
        }
      }
    }
  }
  JsonValueListClear(seq);
  return jper;
}

/**
 * STARTS_WITH predicate callback.
 *
 * Check if the 'whole' string starts from 'initial' string.
 */
export function executeStartsWith(jsp: JsonPathItem, whole: JsonbValue, initial: JsonbValue, param: any): number {
  if ((whole = getScalar(whole, jbvString)) === null) {
    return jpbUnknown; // error
  }
  if ((initial = getScalar(initial, jbvString)) === null) {
    return jpbUnknown; // error
  }
  if (whole.val.string.len >= initial.val.string.len && memcmp(whole.val.string.val, initial.val.string.val, initial.val.string.len) === 0) {
    return jpbTrue;
  }
  return jpbFalse;
}

/**
 * LIKE_REGEX predicate callback.
 *
 * Check if the string matches regex pattern.
 */
export function executeLikeRegex(jsp: JsonPathItem, str: JsonbValue, rarg: JsonbValue, param: any): number {
  const cxt: JsonLikeRegexContext = param;
  if ((str = getScalar(str, jbvString)) === null) {
    return jpbUnknown;
  }
  // Cache regex text and converted flags.
  if (cxt.regex === null) {
    cxt.regex = cstring_to_text_with_len(jsp.content.like_regex.pattern, jsp.content.like_regex.patternlen);
    jspConvertRegexFlags(jsp.content.like_regex.flags, cxt.cflags$, null);
  }
  if (RE_compile_and_execute(cxt.regex, str.val.string.val, str.val.string.len, cxt.cflags, DEFAULT_COLLATION_OID, 0, null)) {
    return jpbTrue;
  }
  return jpbFalse;
}

/**
 * Execute numeric item methods (.abs(), .floor(), .ceil()) using the specified
 * user function 'func'.
 */
export function executeNumericItemMethod(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, unwrap: boolean, func: PGFunction, found: JsonValueList): number {
  let datum: Datum = 0;
  if (unwrap && JsonbType(jb) === jbvArray) {
    return executeItemUnwrapTargetArray(cxt, jsp, jb, found, false);
  }
  if ((jb = getScalar(jb, jbvNumeric)) === null) {
    if (cxt.throwErrors) {
      throw ereport(21, $c, 2405, 'executeNumericItemMethod')(errcode(101449858), errmsg("jsonpath item method .%s() can only be applied to a numeric value", jspOperationName(jsp.type)));
    } else {
      return jperError;
    }
  }
  datum = DirectFunctionCall1Coll(func, 0, NumericGetDatum(jb.val.numeric));
  const next = new JsonPathItem();
  if (!jspGetNext(jsp, next) && found === null) {
    return jperOk;
  }
  const jbv = new JsonbValue();
  jbv.type = jbvNumeric;
  jbv.val.numeric = DatumGetNumeric(datum);
  return executeNextItem(cxt, jsp, next, jbv, found);
}

/**
 * Implementation of the .datetime() and related methods.
 *
 * Converts a string into a date/time value. The actual type is determined at
 * run time.
 * If an argument is provided, this argument is used as a template string.
 * Otherwise, the first fitting ISO format is selected.
 *
 * .date(), .time(), .time_tz(), .timestamp(), .timestamp_tz() methods don't
 * have a format, so ISO format is used.  However, except for .date(), they all
 * take an optional time precision.
 */
let executeDateTimeMethod$fmt_str: Arr<Ptr> = [$("yyyy-mm-dd"), $("HH24:MI:SS.USTZ"), $("HH24:MI:SSTZ"), $("HH24:MI:SS.US"), $("HH24:MI:SS"), $("yyyy-mm-dd HH24:MI:SS.USTZ"), $("yyyy-mm-dd HH24:MI:SSTZ"), $("yyyy-mm-dd\"T\"HH24:MI:SS.USTZ"), $("yyyy-mm-dd\"T\"HH24:MI:SSTZ"), $("yyyy-mm-dd HH24:MI:SS.US"), $("yyyy-mm-dd HH24:MI:SS"), $("yyyy-mm-dd\"T\"HH24:MI:SS.US"), $("yyyy-mm-dd\"T\"HH24:MI:SS")];
let executeDateTimeMethod$fmt_txt: Arr<Ptr> = padArray(newArray(13, null), [null]);

export function executeDateTimeMethod(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, found: JsonValueList): number {
  let value: Datum = 0;
  let datetime: Ptr = null;
  let collid: Oid = 0;
  const typid = [0];
  const typmod = [-1];
  const tz = [0];
  let hasNext: boolean = false;
  let res: number = jperNotFound;
  let time_precision: number = -1;
  if ((jb = getScalar(jb, jbvString)) === null) {
    if (cxt.throwErrors) {
      throw ereport(21, $c, 2450, 'executeDateTimeMethod')(errcode(17563778), errmsg("jsonpath item method .%s() can only be applied to a string", jspOperationName(jsp.type)));
    } else {
      return jperError;
    }
  }
  datetime = cstring_to_text_with_len(jb.val.string.val, jb.val.string.len);
  // At some point we might wish to have callers supply the collation to
  // use, but right now it's unclear that they'd be able to do better than
  // DEFAULT_COLLATION_OID anyway.
  collid = DEFAULT_COLLATION_OID;
  const elem = new JsonPathItem();
  // .datetime(template) has an argument, the rest of the methods don't have
  // an argument.  So we handle that separately.
  if (jsp.type === jpiDatetime && jsp.content.arg !== 0) {
    let template: Ptr = null;
    let template_str: Ptr = null;
    const template_len = [0];
    const escontext = new ErrorSaveContext();
    escontext.type = T_ErrorSaveContext;
    jspGetArg(jsp, elem);
    if (elem.type !== jpiString) {
      throw elog(21, $c, 2479, 'executeDateTimeMethod')("invalid jsonpath item type for .datetime() argument");
    }
    template_str = jspGetString(elem, template_len);
    template = cstring_to_text_with_len(template_str, template_len[0]);
    value = parse_datetime(datetime, template, collid, true, typid, typmod, tz, cxt.throwErrors ? null : escontext as any as Node);
    if (escontext.error_occurred) {
      res = jperError;
    } else {
      res = jperOk;
    }
  } else {
    // According to SQL/JSON standard enumerate ISO formats for: date,
    // timetz, time, timestamptz, timestamp.
    //
    // We also support ISO 8601 format (with "T") for timestamps, because
    // to_json[b]() functions use this format.
    // date
    // timetz
    // time without tz
    // timestamptz
    // timestamp without tz
    // cache for format texts
    let i: number = 0;
    // Check for optional precision for methods other than .datetime() and
    // .date()
    if (jsp.type !== jpiDatetime && jsp.type !== jpiDate && jsp.content.arg !== 0) {
      const escontext = new ErrorSaveContext();
      escontext.type = T_ErrorSaveContext;
      jspGetArg(jsp, elem);
      if (elem.type !== jpiNumeric) {
        throw elog(21, $c, 2537, 'executeDateTimeMethod')("invalid jsonpath item type for %s argument", jspOperationName(jsp.type));
      }
      time_precision = numeric_int4_safe(jspGetNumeric(elem), escontext as any as Node);
      if (escontext.error_occurred) {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 2543, 'executeDateTimeMethod')(errcode(17563778), errmsg("time precision of jsonpath item method .%s() is out of range for type integer", jspOperationName(jsp.type)));
        } else {
          return jperError;
        }
      }
    }
    // loop until datetime format fits
    for (i = 0; i < 13; i++) {
      const escontext = new ErrorSaveContext();
      escontext.type = T_ErrorSaveContext;
      if (executeDateTimeMethod$fmt_txt[i] === null) {
        const oldcxt: MemoryContextData = MemoryContextSwitchTo(TopMemoryContext);
        executeDateTimeMethod$fmt_txt[i] = cstring_to_text(executeDateTimeMethod$fmt_str[i]);
        MemoryContextSwitchTo(oldcxt);
      }
      value = parse_datetime(datetime, executeDateTimeMethod$fmt_txt[i], collid, true, typid, typmod, tz, escontext as any as Node);
      if (!escontext.error_occurred) {
        res = jperOk;
        break;
      }
    }
    if (res === jperNotFound) {
      if (jsp.type === jpiDatetime) {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 2577, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", "datetime", text_to_cstring(datetime)), errhint("Use a datetime template argument to specify the input data format."));
        } else {
          return jperError;
        }
      } else {
        if (cxt.throwErrors) {
          throw ereport(21, $c, 2583, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", jspOperationName(jsp.type), text_to_cstring(datetime)));
        } else {
          return jperError;
        }
      }
    }
  }
  // parse_datetime() processes the entire input string per the template or
  // ISO format and returns the Datum in best fitted datetime type.  So, if
  // this call is for a specific datatype, then we do the conversion here.
  // Throw an error for incompatible types.
  switch (jsp.type) {
    case jpiDatetime: // Nothing to do for DATETIME
      break;
    case jpiDate:
      {
        // Convert result type to date
        switch (typid[0]) {
          case DATEOID: // Nothing to do for DATE
            break;
          case TIMEOID:
          case TIMETZOID:
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2610, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", "date", text_to_cstring(datetime)));
            } else {
              return jperError;
            }
            break;
          case TIMESTAMPOID:
            value = DirectFunctionCall1Coll(timestamp_date, 0, value);
            break;
          case TIMESTAMPTZOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("timestamptz"), $("date"));
            value = DirectFunctionCall1Coll(timestamptz_date, 0, value);
            break;
          default:
            throw elog(21, $c, 2626, 'executeDateTimeMethod')("type with oid %u not supported", typid[0]);
        }
        typid[0] = DATEOID;
      }
      break;
    case jpiTime:
      {
        // Convert result type to time without time zone
        switch (typid[0]) {
          case DATEOID:
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2638, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", "time", text_to_cstring(datetime)));
            } else {
              return jperError;
            }
            break;
          case TIMEOID: // Nothing to do for TIME
            break;
          case TIMETZOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("timetz"), $("time"));
            value = DirectFunctionCall1Coll(timetz_time, 0, value);
            break;
          case TIMESTAMPOID:
            value = DirectFunctionCall1Coll(timestamp_time, 0, value);
            break;
          case TIMESTAMPTZOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("timestamptz"), $("time"));
            value = DirectFunctionCall1Coll(timestamptz_time, 0, value);
            break;
          default:
            throw elog(21, $c, 2662, 'executeDateTimeMethod')("type with oid %u not supported", typid[0]);
        }
        // Force the user-given time precision, if any
        if (time_precision !== -1) {
          const result = [0n];
          // Get a warning when precision is reduced
          time_precision = anytime_typmod_check(false, time_precision);
          result[0] = DatumGetTimeADT(value);
          AdjustTimeForTypmod(result, time_precision);
          value = TimeADTGetDatum(result[0]);
          // Update the typmod value with the user-given precision
          typmod[0] = time_precision;
        }
        typid[0] = TIMEOID;
      }
      break;
    case jpiTimeTz:
      {
        // Convert result type to time with time zone
        switch (typid[0]) {
          case DATEOID:
          case TIMESTAMPOID:
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2691, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", "time_tz", text_to_cstring(datetime)));
            } else {
              return jperError;
            }
            break;
          case TIMEOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("time"), $("timetz"));
            value = DirectFunctionCall1Coll(time_timetz, 0, value);
            break;
          case TIMETZOID: // Nothing to do for TIMETZ
            break;
          case TIMESTAMPTZOID:
            value = DirectFunctionCall1Coll(timestamptz_timetz, 0, value);
            break;
          default:
            throw elog(21, $c, 2709, 'executeDateTimeMethod')("type with oid %u not supported", typid[0]);
        }
        // Force the user-given time precision, if any
        if (time_precision !== -1) {
          let result: TimeTzADT = null;
          // Get a warning when precision is reduced
          time_precision = anytime_typmod_check(true, time_precision);
          result = DatumGetTimeTzADTP(value);
          AdjustTimeForTypmod(refAt(result, 0, "i64"), time_precision);
          value = TimeTzADTPGetDatum(result);
          // Update the typmod value with the user-given precision
          typmod[0] = time_precision;
        }
        typid[0] = TIMETZOID;
      }
      break;
    case jpiTimestamp:
      {
        // Convert result type to timestamp without time zone
        switch (typid[0]) {
          case DATEOID:
            value = DirectFunctionCall1Coll(date_timestamp, 0, value);
            break;
          case TIMEOID:
          case TIMETZOID:
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2742, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", "timestamp", text_to_cstring(datetime)));
            } else {
              return jperError;
            }
            break;
          case TIMESTAMPOID: // Nothing to do for TIMESTAMP
            break;
          case TIMESTAMPTZOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("timestamptz"), $("timestamp"));
            value = DirectFunctionCall1Coll(timestamptz_timestamp, 0, value);
            break;
          default:
            throw elog(21, $c, 2756, 'executeDateTimeMethod')("type with oid %u not supported", typid[0]);
        }
        // Force the user-given time precision, if any
        if (time_precision !== -1) {
          const result = [0n];
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          // Get a warning when precision is reduced
          time_precision = anytimestamp_typmod_check(false, time_precision);
          result[0] = DatumGetTimestamp(value);
          AdjustTimestampForTypmod(result, time_precision, escontext as any as Node);
          if (escontext.error_occurred) { // should not happen
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2772, 'executeDateTimeMethod')(errcode(17563778), errmsg("time precision of jsonpath item method .%s() is invalid", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
          }
          value = TimestampGetDatum(result[0]);
          // Update the typmod value with the user-given precision
          typmod[0] = time_precision;
        }
        typid[0] = TIMESTAMPOID;
      }
      break;
    case jpiTimestampTz:
      {
        const fsec = [0];
        const tm = new pg_tm();
        // Convert result type to timestamp with time zone
        switch (typid[0]) {
          case DATEOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("date"), $("timestamptz"));
            // Get the timezone value explicitly since JsonbValue
            // keeps that separate.
            j2date(DatumGetDateADT(value) + POSTGRES_EPOCH_JDATE, tm.tm_year$, tm.tm_mon$, tm.tm_mday$);
            tm.tm_hour = 0;
            tm.tm_min = 0;
            tm.tm_sec = 0;
            tz[0] = DetermineTimeZoneOffset(tm, session_timezone);
            value = DirectFunctionCall1Coll(date_timestamptz, 0, value);
            break;
          case TIMEOID:
          case TIMETZOID:
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2813, 'executeDateTimeMethod')(errcode(17563778), errmsg("%s format is not recognized: \"%s\"", "timestamp_tz", text_to_cstring(datetime)));
            } else {
              return jperError;
            }
            break;
          case TIMESTAMPOID:
            checkTimezoneIsUsedForCast(cxt.useTz, $("timestamp"), $("timestamptz"));
            // Get the timezone value explicitly since JsonbValue
            // keeps that separate.
            if (timestamp2tm(DatumGetTimestamp(value), null, tm, fsec, null, null) === 0) {
              tz[0] = DetermineTimeZoneOffset(tm, session_timezone);
            }
            value = DirectFunctionCall1Coll(timestamp_timestamptz, 0, value);
            break;
          case TIMESTAMPTZOID: // Nothing to do for TIMESTAMPTZ
            break;
          default:
            throw elog(21, $c, 2837, 'executeDateTimeMethod')("type with oid %u not supported", typid[0]);
        }
        // Force the user-given time precision, if any
        if (time_precision !== -1) {
          const result = [0n];
          const escontext = new ErrorSaveContext();
          escontext.type = T_ErrorSaveContext;
          // Get a warning when precision is reduced
          time_precision = anytimestamp_typmod_check(true, time_precision);
          result[0] = DatumGetTimestampTz(value);
          AdjustTimestampForTypmod(result, time_precision, escontext as any as Node);
          if (escontext.error_occurred) { // should not happen
            if (cxt.throwErrors) {
              throw ereport(21, $c, 2853, 'executeDateTimeMethod')(errcode(17563778), errmsg("time precision of jsonpath item method .%s() is invalid", jspOperationName(jsp.type)));
            } else {
              return jperError;
            }
          }
          value = TimestampTzGetDatum(result[0]);
          // Update the typmod value with the user-given precision
          typmod[0] = time_precision;
        }
        typid[0] = TIMESTAMPTZOID;
      }
      break;
    default:
      throw elog(21, $c, 2867, 'executeDateTimeMethod')("unrecognized jsonpath item type: %d", jsp.type);
  }
  pfree(datetime);
  if (res === jperError) {
    return res;
  }
  hasNext = jspGetNext(jsp, elem);
  if (!hasNext && found === null) {
    return res;
  }
  const jbv = new JsonbValue();
  jbv.type = jbvDatetime;
  jbv.val.datetime.value = value;
  jbv.val.datetime.typid = typid[0];
  jbv.val.datetime.typmod = typmod[0];
  jbv.val.datetime.tz = tz[0];
  return executeNextItem(cxt, jsp, elem, jbv, found);
}

/**
 * Implementation of .upper(), .lower() et al. string methods,
 * that forward their actual implementation to internal functions.
 */
export function executeStringInternalMethod(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, found: JsonValueList): number {
  let hasNext: boolean = false;
  let res: number = jperNotFound;
  let str: Datum = 0;
  // Datum representation for the current string
  // value. The first argument to internal
  // functions
  let resStr: Ptr = null;
  if ((jb = getScalar(jb, jbvString)) === null) {
    if (cxt.throwErrors) {
      throw ereport(21, $c, 2916, 'executeStringInternalMethod')(errcode(50856066), errmsg("jsonpath item method .%s() can only be applied to a string", jspOperationName(jsp.type)));
    } else {
      return jperError;
    }
  }
  str = cstring_to_text_with_len(jb.val.string.val, jb.val.string.len) ?? 0;
  const elem = new JsonPathItem();
  // Dispatch to the appropriate internal string function
  switch (jsp.type) {
    case jpiStrReplace:
      {
        let from_str: Ptr = null;
        let to_str: Ptr = null;
        jspGetLeftArg(jsp, elem);
        if (elem.type !== jpiString) {
          throw elog(21, $c, 2933, 'executeStringInternalMethod')("invalid jsonpath item type for .replace() from");
        }
        from_str = jspGetString(elem, null);
        jspGetRightArg(jsp, elem);
        if (elem.type !== jpiString) {
          throw elog(21, $c, 2939, 'executeStringInternalMethod')("invalid jsonpath item type for .replace() to");
        }
        to_str = jspGetString(elem, null);
        resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall3Coll(replace_text, 100, str, cstring_to_text(from_str) ?? 0, cstring_to_text(to_str) ?? 0)));
        break;
      }
    case jpiStrLower:
      resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall1Coll(lower, 100, str)));
      break;
    case jpiStrUpper:
      resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall1Coll(upper, 100, str)));
      break;
    case jpiStrLtrim:
    case jpiStrRtrim:
    case jpiStrBtrim:
      {
        let func1: PGFunction = null;
        let func2: PGFunction = null;
        switch (jsp.type) {
          case jpiStrLtrim:
            func1 = ltrim1;
            func2 = ltrim;
            break;
          case jpiStrRtrim:
            func1 = rtrim1;
            func2 = rtrim;
            break;
          case jpiStrBtrim:
            func1 = btrim1;
            func2 = btrim;
            break;
          default:
            break;
        }
        if (jsp.content.arg) {
          let characters_str: Ptr = null;
          jspGetArg(jsp, elem);
          if (elem.type !== jpiString) {
            throw elog(21, $c, 2987, 'executeStringInternalMethod')("invalid jsonpath item type for .%s() argument", jspOperationName(jsp.type));
          }
          characters_str = jspGetString(elem, null);
          resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall2Coll(func2, 100, str, cstring_to_text(characters_str) ?? 0)));
        } else {
          resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall1Coll(func1, 100, str)));
        }
        break;
      }
    case jpiStrInitcap:
      resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall1Coll(initcap, 100, str)));
      break;
    case jpiStrSplitPart:
      {
        let from_str: Ptr = null;
        let n: number = 0;
        const escontext = new ErrorSaveContext();
        escontext.type = T_ErrorSaveContext;
        jspGetLeftArg(jsp, elem);
        if (elem.type !== jpiString) {
          throw elog(21, $c, 3014, 'executeStringInternalMethod')("invalid jsonpath item type for .split_part()");
        }
        from_str = jspGetString(elem, null);
        jspGetRightArg(jsp, elem);
        if (elem.type !== jpiNumeric) {
          throw elog(21, $c, 3020, 'executeStringInternalMethod')("invalid jsonpath item type for .split_part()");
        }
        n = numeric_int4_safe(jspGetNumeric(elem), escontext as any as Node);
        if (escontext.error_occurred) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 3025, 'executeStringInternalMethod')(errcode(50856066), errmsg("field position of jsonpath item method .%s() is out of range for type integer", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        if (n === 0) {
          if (cxt.throwErrors) {
            throw ereport(21, $c, 3031, 'executeStringInternalMethod')(errcode(50856066), errmsg("field position of jsonpath item method .%s() must not be zero", jspOperationName(jsp.type)));
          } else {
            return jperError;
          }
        }
        resStr = text_to_cstring(DatumGetPointer(DirectFunctionCall3Coll(split_part, 100, str, cstring_to_text(from_str) ?? 0, Int32GetDatum(n))));
        break;
      }
    default:
      throw elog(21, $c, 3044, 'executeStringInternalMethod')("unsupported jsonpath item type: %d", jsp.type);
  }
  if (resStr) {
    res = jperOk;
  }
  hasNext = jspGetNext(jsp, elem);
  if (!hasNext && found === null) {
    return res;
  }
  const jbv = new JsonbValue();
  jbv.type = jbvString;
  jbv.val.string.val = resStr;
  jbv.val.string.len = strlen(resStr) | 0;
  return executeNextItem(cxt, jsp, elem, jbv, found);
}

/**
 * Implementation of .keyvalue() method.
 *
 * .keyvalue() method returns a sequence of object's key-value pairs in the
 * following format: '{ "key": key, "value": value, "id": id }'.
 *
 * "id" field is an object identifier which is constructed from the two parts:
 * base object id and its binary offset in base object's jsonb:
 * id = 10000000000 * base_object_id + obj_offset_in_base_object
 *
 * 10000000000 (10^10) -- is a first round decimal number greater than 2^32
 * (maximal offset in jsonb).  Decimal multiplier is used here to improve the
 * readability of identifiers.
 *
 * Base object is usually a root object of the path: context item '$' or path
 * variable '$var', literals can't produce objects for now.  But if the path
 * contains generated objects (.keyvalue() itself, for example), then they
 * become base object for the subsequent .keyvalue().
 *
 * Id of '$' is 0. Id of '$var' is its ordinal (positive) number in the list
 * of variables (see getJsonPathVariable()).  Ids for generated objects
 * are assigned using global counter JsonPathExecContext.lastGeneratedObjectId.
 */
export function executeKeyValueMethod(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, found: JsonValueList): number {
  let res: number = jperNotFound;
  let jbc: JsonbContainer = null;
  const it = [null] as Arr<JsonbIterator>;
  let tok: JsonbIteratorToken = 0;
  let id: bigint = 0n;
  let hasNext: boolean = false;
  if (JsonbType(jb) !== jbvObject || jb.type !== jbvBinary) {
    if (cxt.throwErrors) {
      throw ereport(21, $c, 3104, 'executeKeyValueMethod')(errcode(319553666), errmsg("jsonpath item method .%s() can only be applied to an object", jspOperationName(jsp.type)));
    } else {
      return jperError;
    }
  }
  jbc = jb.val.binary.data;
  if ((jbc.header & 0xfffffff) === 0) {
    return jperNotFound; // no key-value pairs
  }
  const next = new JsonPathItem();
  hasNext = jspGetNext(jsp, next);
  const keystr = new JsonbValue();
  keystr.type = jbvString;
  keystr.val.string.val = $("key");
  keystr.val.string.len = 3;
  const valstr = new JsonbValue();
  valstr.type = jbvString;
  valstr.val.string.val = $("value");
  valstr.val.string.len = 5;
  const idstr = new JsonbValue();
  idstr.type = jbvString;
  idstr.val.string.val = $("id");
  idstr.val.string.len = 2;
  // construct object id from its base object and offset inside that
  id = jb.type !== jbvBinary ? 0n : BigInt(jbc.$o - cxt.baseObject.jbc.$o);
  id = BigInt.asIntN(64, id + BigInt.asIntN(64, BigInt(cxt.baseObject.id) * 10000000000n));
  const idval = new JsonbValue();
  idval.type = jbvNumeric;
  idval.val.numeric = int64_to_numeric(id);
  it[0] = JsonbIteratorInit(jbc);
  const val = new JsonbValue();
  const key = new JsonbValue();
  while ((tok = JsonbIteratorNext(it, key, true)) !== WJB_DONE) {
    let jsonb: Jsonb = null;
    if (tok !== WJB_KEY) {
      continue;
    }
    res = jperOk;
    if (!hasNext && found === null) {
      break;
    }
    tok = JsonbIteratorNext(it, val, true);
    const ps = new JsonbInState();
    pushJsonbValue(ps, WJB_BEGIN_OBJECT, null);
    pushJsonbValue(ps, WJB_KEY, keystr);
    pushJsonbValue(ps, WJB_VALUE, key);
    pushJsonbValue(ps, WJB_KEY, valstr);
    pushJsonbValue(ps, WJB_VALUE, val);
    pushJsonbValue(ps, WJB_KEY, idstr);
    pushJsonbValue(ps, WJB_VALUE, idval);
    pushJsonbValue(ps, WJB_END_OBJECT, null);
    jsonb = JsonbValueToJsonb(ps.result);
    const obj = new JsonbValue();
    JsonbInitBinary(obj, jsonb);
    let baseObject = new JsonBaseObjectInfo();
    baseObject.$set(setBaseObject(cxt, obj, cxt.lastGeneratedObjectId++));
    res = executeNextItem(cxt, jsp, next, obj, found);
    cxt.baseObject.$set(baseObject);
    if (res === jperError) {
      return res;
    }
    if (res === jperOk && found === null) {
      break;
    }
  }
  return res;
}

/**
 * Convert boolean execution status 'res' to a boolean JSON item and execute
 * next jsonpath.
 */
export function appendBoolResult(cxt: JsonPathExecContext, jsp: JsonPathItem, found: JsonValueList, res: number): number {
  const next = new JsonPathItem();
  if (!jspGetNext(jsp, next) && found === null) {
    return jperOk; // found singleton boolean value
  }
  const jbv = new JsonbValue();
  if (res === jpbUnknown) {
    jbv.type = jbvNull;
  } else {
    jbv.type = jbvBool;
    jbv.val.boolean = res === jpbTrue;
  }
  return executeNextItem(cxt, jsp, next, jbv, found);
}

/**
 * Convert jsonpath's scalar or variable node to actual jsonb value.
 *
 * If node is a variable then its id returned, otherwise 0 returned.
 */
export function getJsonPathItem(cxt: JsonPathExecContext, item: JsonPathItem, value: JsonbValue): void {
  switch (item.type) {
    case jpiNull:
      value.type = jbvNull;
      break;
    case jpiBool:
      value.type = jbvBool;
      value.val.boolean = jspGetBool(item);
      break;
    case jpiNumeric:
      value.type = jbvNumeric;
      value.val.numeric = jspGetNumeric(item);
      break;
    case jpiString:
      value.type = jbvString;
      value.val.string.val = jspGetString(item, value.val.string.len$);
      break;
    case jpiVariable:
      getJsonPathVariable(cxt, item, value);
      return;
    default:
      throw elog(21, $c, 3249, 'getJsonPathItem')("unexpected jsonpath item type");
  }
}

/** Returns the computed value of a JSON path variable with given name. */
export function GetJsonPathVar(cxt: any, varName: Ptr, varNameLen: number, baseObject: JsonbValue, baseObjectId: Arr<number>): JsonbValue {
  let var_: JsonPathVariable = null;
  const vars_: List = cxt;
  let lc: ListCell = null;
  let result: JsonbValue = null;
  let id: number = 1;
  for (let lc__state = { l: vars_, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const curvar: JsonPathVariable = lc.ptr_value;
    if (curvar.namelen === varNameLen && strncmp(curvar.name, varName, varNameLen) === 0) {
      var_ = curvar;
      break;
    }
    id++;
  }
  if (var_ === null) {
    baseObjectId[0] = -1;
    return null;
  }
  result = new JsonbValue();
  if (var_.isnull) {
    baseObjectId[0] = 0;
    result.type = jbvNull;
  } else {
    JsonItemFromDatum(var_.value, var_.typid, var_.typmod, result);
  }
  assignAs(JsonbValue, baseObject, result);
  baseObjectId[0] = id;
  return result;
}

export function CountJsonPathVars(cxt: any): number {
  const vars_: List = cxt;
  return list_length(vars_);
}

/**
 * Initialize JsonbValue to pass to jsonpath executor from given
 * datum value of the specified type.
 */
export function JsonItemFromDatum(val: Datum, typid: Oid, typmod: number, res: JsonbValue): void {
  switch (typid) {
    case BOOLOID:
      res.type = jbvBool;
      res.val.boolean = DatumGetBool(val);
      break;
    case NUMERICOID:
      JsonbValueInitNumericDatum(res, val);
      break;
    case INT2OID:
      JsonbValueInitNumericDatum(res, DirectFunctionCall1Coll(int2_numeric, 0, val));
      break;
    case INT4OID:
      JsonbValueInitNumericDatum(res, DirectFunctionCall1Coll(int4_numeric, 0, val));
      break;
    case INT8OID:
      JsonbValueInitNumericDatum(res, DirectFunctionCall1Coll(int8_numeric, 0, val));
      break;
    case FLOAT4OID:
      JsonbValueInitNumericDatum(res, DirectFunctionCall1Coll(float4_numeric, 0, val));
      break;
    case FLOAT8OID:
      JsonbValueInitNumericDatum(res, DirectFunctionCall1Coll(float8_numeric, 0, val));
      break;
    case TEXTOID:
    case VARCHAROID:
    case BPCHAROID:
      {
        // Note that bpchar values keep their padding, as in
        // to_jsonb()
        const txt: Ptr = pg_detoast_datum_packed(DatumGetPointer(val));
        res.type = jbvString;
        res.val.string.val = VARDATA_ANY(txt);
        res.val.string.len = VARSIZE_ANY_EXHDR(txt) | 0;
        break;
      }
    case NAMEOID:
      {
        const str: Ptr = DatumGetName(val).data;
        res.type = jbvString;
        res.val.string.val = str;
        res.val.string.len = strlen(str) | 0;
        break;
      }
    case DATEOID:
    case TIMEOID:
    case TIMETZOID:
    case TIMESTAMPOID:
    case TIMESTAMPTZOID:
      res.type = jbvDatetime;
      res.val.datetime.value = val;
      res.val.datetime.typid = typid;
      res.val.datetime.typmod = typmod;
      res.val.datetime.tz = 0;
      break;
    case JSONBOID:
      {
        const jbv: JsonbValue = res;
        const jb: Jsonb = DatumGetJsonbP(val);
        if ((jb.root.header & 0x10000000) !== 0) {
          let result: boolean = false;
          result = JsonbExtractScalar(jb.root, jbv);
        } else {
          JsonbInitBinary(jbv, jb);
        }
        break;
      }
    case JSONOID:
      {
        const txt: Ptr = pg_detoast_datum(DatumGetPointer(val));
        const str: Ptr = text_to_cstring(txt);
        let jb: Jsonb = null;
        jb = DatumGetJsonbP(DirectFunctionCall1Coll(jsonb_in, 0, CStringGetDatum(str)));
        pfree(str);
        JsonItemFromDatum(JsonbPGetDatum(jb), JSONBOID, -1, res);
        break;
      }
    default:
      {
        const typcategory = byteBox(0);
        const typispreferred = [false];
        // transformJsonValueExpr() passes values of any type of the
        // string category as they are, so handle those not covered
        // above (such as extension types) using their output
        // function, as to_jsonb() does.
        get_type_category_preferred(typid, typcategory, typispreferred);
        if (typcategory.$m.i8[typcategory.$o] === TYPCATEGORY_STRING) {
          const typoutput = [0];
          const typisvarlena = [false];
          let str: Ptr = null;
          getTypeOutputInfo(typid, typoutput, typisvarlena);
          str = OidOutputFunctionCall(typoutput[0], val);
          res.type = jbvString;
          res.val.string.val = str;
          res.val.string.len = strlen(str) | 0;
          break;
        }
        throw ereport(21, $c, 3433, 'JsonItemFromDatum')(errcode(50856066), errmsg("could not convert value of type %s to jsonpath", format_type_be(typid)));
      }
  }
}

/** Initialize numeric value from the given datum */
export function JsonbValueInitNumericDatum(jbv: JsonbValue, num: Datum): void {
  jbv.type = jbvNumeric;
  jbv.val.numeric = DatumGetNumeric(num);
}

/** Get the value of variable passed to jsonpath executor */
export function getJsonPathVariable(cxt: JsonPathExecContext, variable: JsonPathItem, value: JsonbValue): void {
  let varName: Ptr = null;
  const varNameLength = [0];
  const baseObjectId = [0];
  let v: JsonbValue = null;
  varName = jspGetString(variable, varNameLength);
  const baseObject = new JsonbValue();
  if (cxt.vars === null || (v = cxt.getVar(cxt.vars, varName, varNameLength[0], baseObject, baseObjectId)) === null) {
    throw ereport(21, $c, 3468, 'getJsonPathVariable')(errcode(67137668), errmsg("could not find jsonpath variable \"%s\"", pnstrdup(varName, varNameLength[0])));
  }
  if (baseObjectId[0] > 0) {
    assignAs(JsonbValue, value, v);
    setBaseObject(cxt, baseObject, baseObjectId[0]);
  }
}

/**
 * Definition of JsonPathGetVarCallback for when JsonPathExecContext.vars
 * is specified as a jsonb value.
 */
export function getJsonPathVariableFromJsonb(varsJsonb: any, varName: Ptr, varNameLength: number, baseObject: JsonbValue, baseObjectId: Arr<number>): JsonbValue {
  const vars_: Jsonb = Jsonb.of(varsJsonb);
  let result: JsonbValue = null;
  const tmp = new JsonbValue();
  tmp.type = jbvString;
  tmp.val.string.val = varName;
  tmp.val.string.len = varNameLength;
  result = findJsonbValueFromContainer(vars_.root, JB_FOBJECT, tmp);
  if (result === null) {
    baseObjectId[0] = -1;
    return null;
  }
  baseObjectId[0] = 1;
  JsonbInitBinary(baseObject, vars_);
  return result;
}

/**
 * Definition of JsonPathCountVarsCallback for when JsonPathExecContext.vars
 * is specified as a jsonb value.
 */
export function countVariablesFromJsonb(varsJsonb: any): number {
  const vars_: Jsonb = Jsonb.of(varsJsonb);
  if (vars_ !== null && !((vars_.root.header & 0x20000000) !== 0)) {
    throw ereport(21, $c, 3521, 'countVariablesFromJsonb')(errcode(50856066), errmsg("\"vars\" argument is not an object"), errdetail("Jsonpath parameters should be encoded as key-value pairs of \"vars\" object."));
  }
  // count of base objects
  return vars_ !== null ? 1 : 0;
}

// Support functions for JsonPath execution

/** Returns the size of an array item, or -1 if item is not an array. */
export function JsonbArraySize(jb: JsonbValue): number {
  if (jb.type === jbvBinary) {
    const jbc: JsonbContainer = jb.val.binary.data;
    if ((jbc.header & 0x40000000) !== 0 && !((jbc.header & 0x10000000) !== 0)) {
      return jbc.header & 0xfffffff | 0;
    }
  }
  return -1;
}

/** Comparison predicate callback. */
export function executeComparison(cmp: JsonPathItem, lv: JsonbValue, rv: JsonbValue, p: any): number {
  const cxt: JsonPathExecContext = p;
  return compareItems(cmp.type | 0, lv, rv, cxt.useTz);
}

/** Perform per-byte comparison of two strings. */
export function binaryCompareStrings(s1: Ptr, len1: number, s2: Ptr, len2: number): number {
  let cmp: number = 0;
  cmp = memcmp(s1, s2, len1 < len2 ? len1 : len2);
  if (cmp !== 0) {
    return cmp;
  }
  if (len1 === len2) {
    return 0;
  }
  return len1 < len2 ? -1 : 1;
}

/**
 * Compare two strings in the current server encoding using Unicode codepoint
 * collation.
 */
export function compareStrings(mbstr1: Ptr, mblen1: number, mbstr2: Ptr, mblen2: number): number {
  if (GetDatabaseEncoding() === PG_SQL_ASCII || GetDatabaseEncoding() === PG_UTF8) {
    // It's known property of UTF-8 strings that their per-byte comparison
    // result matches codepoints comparison result.  ASCII can be
    // considered as special case of UTF-8.
    return binaryCompareStrings(mbstr1, mblen1, mbstr2, mblen2);
  } else {
    let utf8str1: Ptr = null;
    let utf8str2: Ptr = null;
    let cmp: number = 0;
    let utf8len1: number = 0;
    let utf8len2: number = 0;
    // We have to convert other encodings to UTF-8 first, then compare.
    // Input strings may be not null-terminated and pg_server_to_any() may
    // return them "as is".  So, use strlen() only if there is real
    // conversion.
    utf8str1 = pg_server_to_any(mbstr1, mblen1, PG_UTF8);
    utf8str2 = pg_server_to_any(mbstr2, mblen2, PG_UTF8);
    utf8len1 = (samePtr(mbstr1, utf8str1) ? mblen1 : strlen(utf8str1)) | 0;
    utf8len2 = (samePtr(mbstr2, utf8str2) ? mblen2 : strlen(utf8str2)) | 0;
    cmp = binaryCompareStrings(utf8str1, utf8len1, utf8str2, utf8len2);
    // If pg_server_to_any() did no real conversion, then we actually
    // compared original strings.  So, we already done.
    if (samePtr(mbstr1, utf8str1) && samePtr(mbstr2, utf8str2)) {
      return cmp;
    }
    // Free memory if needed
    if (!samePtr(mbstr1, utf8str1)) {
      pfree(utf8str1);
    }
    if (!samePtr(mbstr2, utf8str2)) {
      pfree(utf8str2);
    }
    // When all Unicode codepoints are equal, return result of binary
    // comparison.  In some edge cases, same characters may have different
    // representations in encoding.  Then our behavior could diverge from
    // standard.  However, that allow us to do simple binary comparison
    // for "==" operator, which is performance critical in typical cases.
    // In future to implement strict standard conformance, we can do
    // normalization of input JSON strings.
    if (cmp === 0) {
      return binaryCompareStrings(mbstr1, mblen1, mbstr2, mblen2);
    } else {
      return cmp;
    }
  }
}

/** Compare two SQL/JSON items using comparison operation 'op'. */
export function compareItems(op: number, jb1: JsonbValue, jb2: JsonbValue, useTz: boolean): number {
  let cmp: number = 0;
  let res: boolean = false;
  if (jb1.type !== jb2.type) {
    if (jb1.type === jbvNull || jb2.type === jbvNull) {
      // Equality and order comparison of nulls to non-nulls returns
      // always false, but inequality comparison returns true.
      return (op === jpiNotEqual ? jpbTrue : jpbFalse) >>> 0;
    }
    // Non-null items of different types are not comparable.
    return jpbUnknown;
  }
  switch (jb1.type) {
    case jbvNull:
      cmp = 0;
      break;
    case jbvBool:
      cmp = jb1.val.boolean === jb2.val.boolean ? 0 : jb1.val.boolean ? 1 : -1;
      break;
    case jbvNumeric:
      cmp = compareNumeric(jb1.val.numeric, jb2.val.numeric);
      break;
    case jbvString:
      if (op === jpiEqual) {
        return (jb1.val.string.len !== jb2.val.string.len || memcmp(jb1.val.string.val, jb2.val.string.val, jb1.val.string.len) !== 0 ? jpbFalse : jpbTrue) >>> 0;
      }
      cmp = compareStrings(jb1.val.string.val, jb1.val.string.len, jb2.val.string.val, jb2.val.string.len);
      break;
    case jbvDatetime:
      {
        const cast_error = [false];
        cmp = compareDatetime(jb1.val.datetime.value, jb1.val.datetime.typid, jb2.val.datetime.value, jb2.val.datetime.typid, useTz, cast_error);
        if (cast_error[0]) {
          return jpbUnknown;
        }
      }
      break;
    case jbvBinary:
    case jbvArray:
    case jbvObject:
      return jpbUnknown; // non-scalars are not comparable
    default:
      throw elog(21, $c, 3716, 'compareItems')("invalid jsonb value type %d", jb1.type);
  }
  switch (op) {
    case jpiEqual:
      res = cmp === 0;
      break;
    case jpiNotEqual:
      res = cmp !== 0;
      break;
    case jpiLess:
      res = cmp < 0;
      break;
    case jpiGreater:
      res = cmp > 0;
      break;
    case jpiLessOrEqual:
      res = cmp <= 0;
      break;
    case jpiGreaterOrEqual:
      res = cmp >= 0;
      break;
    default:
      throw elog(21, $c, 3740, 'compareItems')("unrecognized jsonpath operation: %d", op);
      return jpbUnknown;
  }
  return (res ? jpbTrue : jpbFalse) >>> 0;
}

/** Compare two numerics */
export function compareNumeric(a: NumericData, b: NumericData): number {
  return DatumGetInt32(DirectFunctionCall2Coll(numeric_cmp, 0, NumericGetDatum(a), NumericGetDatum(b)));
}

export function copyJsonbValue(src: JsonbValue): JsonbValue {
  const dst: JsonbValue = new JsonbValue();
  assignAs(JsonbValue, dst, src);
  return dst;
}

/**
 * Execute array subscript expression and convert resulting numeric item to
 * the integer type with truncation.
 */
export function getArrayIndex(cxt: JsonPathExecContext, jsp: JsonPathItem, jb: JsonbValue, index: Arr<number>): number {
  let jbv: JsonbValue = null;
  let res: number = 0;
  let numeric_index: Datum = 0;
  const escontext = new ErrorSaveContext();
  escontext.type = T_ErrorSaveContext;
  const found = new JsonValueList();
  JsonValueListInit(found);
  res = executeItem(cxt, jsp, jb, found);
  if (res === jperError) {
    JsonValueListClear(found);
    return res;
  }
  if (!JsonValueListIsSingleton(found) || (jbv = getScalar(JsonValueListHead(found), jbvNumeric)) === null) {
    JsonValueListClear(found);
    if (cxt.throwErrors) {
      throw ereport(21, $c, 3794, 'getArrayIndex')(errcode(51118210), errmsg("jsonpath array subscript is not a single numeric value"));
    } else {
      return jperError;
    }
  }
  numeric_index = DirectFunctionCall2Coll(numeric_trunc, 0, NumericGetDatum(jbv.val.numeric), Int32GetDatum(0));
  index[0] = numeric_int4_safe(DatumGetNumeric(numeric_index), escontext as any as Node);
  JsonValueListClear(found);
  if (escontext.error_occurred) {
    if (cxt.throwErrors) {
      throw ereport(21, $c, 3809, 'getArrayIndex')(errcode(51118210), errmsg("jsonpath array subscript is out of integer range"));
    } else {
      return jperError;
    }
  }
  return jperOk;
}

/** Save base object and its id needed for the execution of .keyvalue(). */
export function setBaseObject(cxt: JsonPathExecContext, jbv: JsonbValue, id: number): JsonBaseObjectInfo {
  const baseObject = cxt.baseObject.$clone();
  cxt.baseObject.jbc = jbv.type !== jbvBinary ? null : jbv.val.binary.data;
  cxt.baseObject.id = id;
  return baseObject;
}

/** JsonValueList support functions */
export function JsonValueListInit(jvl: JsonValueList): void {
  jvl.nitems = 0;
  jvl.maxitems = BASE_JVL_ITEMS;
  jvl.next = null;
  jvl.last = jvl;
}

export function JsonValueListClear(jvl: JsonValueList): void {
  let nxt: JsonValueList = null;
  // Release any extra chunks
  for (let chunk: JsonValueList = jvl.next; chunk !== null; chunk = nxt) {
    nxt = chunk.next;
    pfree(chunk);
  }
  // ... and reset to empty
  jvl.nitems = 0;
  jvl.next = null;
  jvl.last = jvl;
}

export function JsonValueListAppend(jvl: JsonValueList, jbv: JsonbValue): void {
  const last: JsonValueList = jvl.last;
  if (last.nitems < last.maxitems) {
    // there's still room in the last existing chunk
    assignAs(JsonbValue, last.items[last.nitems], jbv);
    last.nitems++;
  } else {
    // need a new last chunk
    let nxt: JsonValueList = null;
    let nxtsize: number = 0;
    nxtsize = last.maxitems * 2; // double the size with each chunk
    nxtsize = nxtsize > 16 ? nxtsize : 16; // but at least this
    nxt = allocOf(JsonValueList, 24 /* items */ + nxtsize * JsonbValue.$size);
    nxt.nitems = 1;
    nxt.maxitems = nxtsize;
    nxt.next = null;
    assignAs(JsonbValue, nxt.items[0], jbv);
    last.next = nxt;
    jvl.last = nxt;
  }
}

export function JsonValueListIsEmpty(jvl: JsonValueList): boolean {
  // We need not examine extra chunks for this
  return jvl.nitems === 0;
}

export function JsonValueListIsSingleton(jvl: JsonValueList): boolean {
  // We need not examine extra chunks in this case
  return jvl.nitems === 1;
}

export function JsonValueListHasMultipleItems(jvl: JsonValueList): boolean {
  // We need not examine extra chunks in this case
  return jvl.nitems > 1;
}

export function JsonValueListHead(jvl: JsonValueList): JsonbValue {
  return jvl.items[0];
}

/** JsonValueListIterator functions */
export function JsonValueListInitIterator(jvl: JsonValueList, it: JsonValueListIterator): void {
  it.chunk = jvl;
  it.nextitem = 0;
}

/**
 * Get the next item from the sequence advancing iterator.
 * Returns NULL if no more items.
 */
export function JsonValueListNext(it: JsonValueListIterator): JsonbValue {
  if (it.chunk === null) {
    return null;
  }
  if (it.nextitem >= it.chunk.nitems) {
    it.chunk = it.chunk.next;
    if (it.chunk === null) {
      return null;
    }
    it.nextitem = 0;
  }
  return it.chunk.items[it.nextitem++];
}

/** Initialize a binary JsonbValue with the given jsonb container. */
export function JsonbInitBinary(jbv: JsonbValue, jb: Jsonb): JsonbValue {
  jbv.type = jbvBinary;
  jbv.val.binary.data = jb.root;
  jbv.val.binary.len = VARSIZE_ANY_EXHDR(jb) | 0;
  return jbv;
}

/** Returns jbv* type of JsonbValue. Note, it never returns jbvBinary as is. */
export function JsonbType(jb: JsonbValue): number {
  let type: number = jb.type | 0;
  if (jb.type === jbvBinary) {
    const jbc: JsonbContainer = jb.val.binary.data;
    // Scalars should be always extracted during jsonpath execution.
    if ((jbc.header & 0x20000000) !== 0) {
      type = jbvObject;
    } else if ((jbc.header & 0x40000000) !== 0) {
      type = jbvArray;
    } else {
      throw elog(21, $c, 3990, 'JsonbType')("invalid jsonb container type: 0x%08x", jbc.header);
    }
  }
  return type;
}

/** Get scalar of given type or NULL on type mismatch */
export function getScalar(scalar: JsonbValue, type: number): JsonbValue {
  // Scalars should be always extracted during jsonpath execution.
  return scalar.type === type ? scalar : null;
}

/** Construct a JSON array from the item list */
export function wrapItemsInArray(items: JsonValueList): JsonbValue {
  let jbv: JsonbValue = null;
  const ps = new JsonbInState();
  pushJsonbValue(ps, WJB_BEGIN_ARRAY, null);
  const it = new JsonValueListIterator();
  JsonValueListInitIterator(items, it);
  while (jbv = JsonValueListNext(it)) {
    pushJsonbValue(ps, WJB_ELEM, jbv);
  }
  pushJsonbValue(ps, WJB_END_ARRAY, null);
  return ps.result;
}

/** Check if the timezone required for casting from type1 to type2 is used */
export function checkTimezoneIsUsedForCast(useTz: boolean, type1: Ptr, type2: Ptr): void {
  if (!useTz) {
    throw ereport(21, $c, 4031, 'checkTimezoneIsUsedForCast')(errcode(1088), errmsg("cannot convert value from %s to %s without time zone usage", type1, type2), errhint("Use *_tz() function for time zone support."));
  }
}

/** Convert time datum to timetz datum */
export function castTimeToTimeTz(time: Datum, useTz: boolean): Datum {
  checkTimezoneIsUsedForCast(useTz, $("time"), $("timetz"));
  return DirectFunctionCall1Coll(time_timetz, 0, time);
}

/**
 * Compare date to timestamp.
 * Note that this doesn't involve any timezone considerations.
 */
export function cmpDateToTimestamp(date1: DateADT, ts2: Timestamp, useTz: boolean): number {
  return date_cmp_timestamp_internal(date1, ts2);
}

/** Compare date to timestamptz. */
export function cmpDateToTimestampTz(date1: DateADT, tstz2: TimestampTz, useTz: boolean): number {
  checkTimezoneIsUsedForCast(useTz, $("date"), $("timestamptz"));
  return date_cmp_timestamptz_internal(date1, tstz2);
}

/** Compare timestamp to timestamptz. */
export function cmpTimestampToTimestampTz(ts1: Timestamp, tstz2: TimestampTz, useTz: boolean): number {
  checkTimezoneIsUsedForCast(useTz, $("timestamp"), $("timestamptz"));
  return timestamp_cmp_timestamptz_internal(ts1, tstz2);
}

/**
 * Cross-type comparison of two datetime SQL/JSON items.  If items are
 * uncomparable *cast_error flag is set, otherwise *cast_error is unset.
 * If the cast requires timezone and it is not used, then explicit error is thrown.
 */
export function compareDatetime(val1: Datum, typid1: Oid, val2: Datum, typid2: Oid, useTz: boolean, cast_error: Arr<boolean>): number {
  let cmpfunc: PGFunction = null;
  cast_error[0] = false;
  switch (typid1) {
    case DATEOID:
      switch (typid2) {
        case DATEOID:
          cmpfunc = date_cmp;
          break;
        case TIMESTAMPOID:
          return cmpDateToTimestamp(DatumGetDateADT(val1), DatumGetTimestamp(val2), useTz);
        case TIMESTAMPTZOID:
          return cmpDateToTimestampTz(DatumGetDateADT(val1), DatumGetTimestampTz(val2), useTz);
        case TIMEOID:
        case TIMETZOID:
          cast_error[0] = true; // uncomparable types
          return 0;
        default:
          throw elog(21, $c, 4118, 'compareDatetime')("unrecognized SQL/JSON datetime type oid: %u", typid2);
      }
      break;
    case TIMEOID:
      switch (typid2) {
        case TIMEOID:
          cmpfunc = time_cmp;
          break;
        case TIMETZOID:
          val1 = castTimeToTimeTz(val1, useTz);
          cmpfunc = timetz_cmp;
          break;
        case DATEOID:
        case TIMESTAMPOID:
        case TIMESTAMPTZOID:
          cast_error[0] = true; // uncomparable types
          return 0;
        default:
          throw elog(21, $c, 4144, 'compareDatetime')("unrecognized SQL/JSON datetime type oid: %u", typid2);
      }
      break;
    case TIMETZOID:
      switch (typid2) {
        case TIMEOID:
          val2 = castTimeToTimeTz(val2, useTz);
          cmpfunc = timetz_cmp;
          break;
        case TIMETZOID:
          cmpfunc = timetz_cmp;
          break;
        case DATEOID:
        case TIMESTAMPOID:
        case TIMESTAMPTZOID:
          cast_error[0] = true; // uncomparable types
          return 0;
        default:
          throw elog(21, $c, 4170, 'compareDatetime')("unrecognized SQL/JSON datetime type oid: %u", typid2);
      }
      break;
    case TIMESTAMPOID:
      switch (typid2) {
        case DATEOID:
          return -cmpDateToTimestamp(DatumGetDateADT(val2), DatumGetTimestamp(val1), useTz);
        case TIMESTAMPOID:
          cmpfunc = timestamp_cmp;
          break;
        case TIMESTAMPTZOID:
          return cmpTimestampToTimestampTz(DatumGetTimestamp(val1), DatumGetTimestampTz(val2), useTz);
        case TIMEOID:
        case TIMETZOID:
          cast_error[0] = true; // uncomparable types
          return 0;
        default:
          throw elog(21, $c, 4199, 'compareDatetime')("unrecognized SQL/JSON datetime type oid: %u", typid2);
      }
      break;
    case TIMESTAMPTZOID:
      switch (typid2) {
        case DATEOID:
          return -cmpDateToTimestampTz(DatumGetDateADT(val2), DatumGetTimestampTz(val1), useTz);
        case TIMESTAMPOID:
          return -cmpTimestampToTimestampTz(DatumGetTimestamp(val2), DatumGetTimestampTz(val1), useTz);
        case TIMESTAMPTZOID:
          cmpfunc = timestamp_cmp;
          break;
        case TIMEOID:
        case TIMETZOID:
          cast_error[0] = true; // uncomparable types
          return 0;
        default:
          throw elog(21, $c, 4228, 'compareDatetime')("unrecognized SQL/JSON datetime type oid: %u", typid2);
      }
      break;
    default:
      throw elog(21, $c, 4234, 'compareDatetime')("unrecognized SQL/JSON datetime type oid: %u", typid1);
  }
  if (cast_error[0]) {
    return 0; // cast error
  }
  return DatumGetInt32(DirectFunctionCall2Coll(cmpfunc, 0, val1, val2));
}

/**
 * Executor-callable JSON_EXISTS implementation
 *
 * Returns NULL instead of throwing errors if 'error' is not NULL, setting
 * *error to true.
 */
export function JsonPathExists(jb: Datum, jp: JsonPath, error: Arr<boolean>, vars_: List): boolean {
  let res: number = 0;
  res = executeJsonPath(jp, vars_, GetJsonPathVar, CountJsonPathVars, DatumGetJsonbP(jb), error === null, null, true);
  if (error !== null && res === jperError) {
    error[0] = true;
  }
  return res === jperOk;
}

/**
 * Executor-callable JSON_QUERY implementation
 *
 * Returns NULL instead of throwing errors if 'error' is not NULL, setting
 * *error to true.  *empty is set to true if no match is found.
 */
export function JsonPathQuery(jb: Datum, jp: JsonPath, wrapper: JsonWrapper, empty: Arr<boolean>, error: Arr<boolean>, vars_: List, column_name: Ptr): Datum {
  let wrap: boolean = false;
  let res: number = 0;
  const found = new JsonValueList();
  JsonValueListInit(found);
  res = executeJsonPath(jp, vars_, GetJsonPathVar, CountJsonPathVars, DatumGetJsonbP(jb), error === null, found, true);
  if (error !== null && res === jperError) {
    error[0] = true;
    empty[0] = false;
    return 0;
  }
  // Determine whether to wrap the result in a JSON array or not.
  //
  // If the returned JsonValueList is empty, no wrapping is necessary.
  //
  // If the wrapper mode is JSW_NONE or JSW_UNSPEC, wrapping is explicitly
  // disabled. This enforces a WITHOUT WRAPPER clause, which is also the
  // default when no WRAPPER clause is specified.
  //
  // If the mode is JSW_UNCONDITIONAL, wrapping is enforced regardless of
  // the number of SQL/JSON items, enforcing a WITH WRAPPER or WITH
  // UNCONDITIONAL WRAPPER clause.
  //
  // For JSW_CONDITIONAL, wrapping occurs only if there is more than one
  // SQL/JSON item in the list, enforcing a WITH CONDITIONAL WRAPPER clause.
  if (JsonValueListIsEmpty(found)) {
    wrap = false;
  } else if (wrapper === JSW_NONE || wrapper === JSW_UNSPEC) {
    wrap = false;
  } else if (wrapper === JSW_UNCONDITIONAL) {
    wrap = true;
  } else if (wrapper === JSW_CONDITIONAL) {
    wrap = JsonValueListHasMultipleItems(found);
  } else {
    throw elog(21, $c, 4320, 'JsonPathQuery')("unrecognized json wrapper %d", wrapper | 0);
    wrap = false;
  }
  if (wrap) {
    return JsonbPGetDatum(JsonbValueToJsonb(wrapItemsInArray(found)));
  }
  // No wrapping means at most one item is expected.
  if (JsonValueListHasMultipleItems(found)) {
    if (error) {
      error[0] = true;
      return 0;
    }
    if (column_name) {
      throw ereport(21, $c, 4337, 'JsonPathQuery')(errcode(67895426), errmsg("JSON path expression for column \"%s\" must return single item when no wrapper is requested", column_name), errhint("Use the WITH WRAPPER clause to wrap SQL/JSON items into an array."));
    } else {
      throw ereport(21, $c, 4343, 'JsonPathQuery')(errcode(67895426), errmsg("JSON path expression in JSON_QUERY must return single item when no wrapper is requested"), errhint("Use the WITH WRAPPER clause to wrap SQL/JSON items into an array."));
    }
  }
  if (!JsonValueListIsEmpty(found)) {
    return JsonbPGetDatum(JsonbValueToJsonb(JsonValueListHead(found)));
  }
  empty[0] = true;
  return 0;
}

/**
 * Executor-callable JSON_VALUE implementation
 *
 * Returns NULL instead of throwing errors if 'error' is not NULL, setting
 * *error to true.  *empty is set to true if no match is found.
 */
export function JsonPathValue(jb: Datum, jp: JsonPath, empty: Arr<boolean>, error: Arr<boolean>, vars_: List, column_name: Ptr): JsonbValue {
  let res: JsonbValue = null;
  let jper: number = 0;
  const found = new JsonValueList();
  JsonValueListInit(found);
  jper = executeJsonPath(jp, vars_, GetJsonPathVar, CountJsonPathVars, DatumGetJsonbP(jb), error === null, found, true);
  if (error !== null && jper === jperError) {
    error[0] = true;
    empty[0] = false;
    return null;
  }
  empty[0] = JsonValueListIsEmpty(found);
  if (empty[0]) {
    return null;
  }
  // JSON_VALUE expects to get only singletons.
  if (JsonValueListHasMultipleItems(found)) {
    if (error) {
      error[0] = true;
      return null;
    }
    if (column_name) {
      throw ereport(21, $c, 4400, 'JsonPathValue')(errcode(67895426), errmsg("JSON path expression for column \"%s\" must return single scalar item", column_name));
    } else {
      throw ereport(21, $c, 4405, 'JsonPathValue')(errcode(67895426), errmsg("JSON path expression in JSON_VALUE must return single scalar item"));
    }
  }
  res = copyJsonbValue(JsonValueListHead(found));
  if (res.type === jbvBinary && (res.val.binary.data.header & 0x10000000) !== 0) {
    JsonbExtractScalar(res.val.binary.data, res);
  }
  // JSON_VALUE expects to get only scalars.
  if (!(res.type >= jbvNull && res.type <= jbvBool || res.type === jbvDatetime)) {
    if (error) {
      error[0] = true;
      return null;
    }
    if (column_name) {
      throw ereport(21, $c, 4424, 'JsonPathValue')(errcode(369885314), errmsg("JSON path expression for column \"%s\" must return single scalar item", column_name));
    } else {
      throw ereport(21, $c, 4429, 'JsonPathValue')(errcode(369885314), errmsg("JSON path expression in JSON_VALUE must return single scalar item"));
    }
  }
  if (res.type === jbvNull) {
    return null;
  }
  return res;
}

// JSON_TABLE functions

/**
 * Sanity-checks and returns the opaque JsonTableExecContext from the
 * given executor state struct.
 */
export function GetJsonTableExecContext(state_: TableFuncScanState, fname: Ptr): JsonTableExecContext {
  let result: JsonTableExecContext = null;
  if ((state_ as any as Node).type !== T_TableFuncScanState) {
    throw elog(21, $c, 4452, 'GetJsonTableExecContext')("%s called with invalid TableFuncScanState", fname);
  }
  result = state_.opaque;
  if (result.magic !== JSON_TABLE_EXEC_CONTEXT_MAGIC) {
    throw elog(21, $c, 4455, 'GetJsonTableExecContext')("%s called with invalid TableFuncScanState", fname);
  }
  return result;
}

/**
 * JsonTableInitOpaque
 *   Fill in TableFuncScanState->opaque for processing JSON_TABLE
 *
 * This initializes the PASSING arguments and the JsonTablePlanState for
 * JsonTablePlan given in TableFunc.
 */
export function JsonTableInitOpaque(state_: TableFuncScanState, natts: number): void {
  let cxt: JsonTableExecContext = null;
  const ps: PlanState = state_;
  const tfs: TableFuncScan = ps.plan as any as TableFuncScan;
  const tf: TableFunc = tfs.tablefunc;
  const rootplan: JsonTablePlan = tf.plan as any as JsonTablePlan;
  const je: JsonExpr = tf.docexpr as any as JsonExpr;
  let args: List = null;
  cxt = new JsonTableExecContext();
  cxt.magic = JSON_TABLE_EXEC_CONTEXT_MAGIC;
  // Evaluate JSON_TABLE() PASSING arguments to be passed to the jsonpath
  // executor via JsonPathVariables.
  if (state_.passingvalexprs) {
    let exprlc: ListCell = null;
    let namelc: ListCell = null;
    for (let exprlc__state = { l1: state_.passingvalexprs, l2: je.passing_names, i: 0 } as ForBothState; (exprlc = exprlc__state.l1 !== null && exprlc__state.i < exprlc__state.l1.length ? ListCell.at(exprlc__state.l1.elements, exprlc__state.i) : null, namelc = exprlc__state.l2 !== null && exprlc__state.i < exprlc__state.l2.length ? ListCell.at(exprlc__state.l2.elements, exprlc__state.i) : null, exprlc !== null && namelc !== null); exprlc__state.i++) {
      const state_: ExprState = exprlc.ptr_value;
      const name: String = namelc.ptr_value;
      const var_: JsonPathVariable = new JsonPathVariable();
      var_.name = pstrdup(name.sval);
      var_.namelen = strlen(var_.name) | 0;
      var_.typid = exprType(state_.expr as any as Node);
      var_.typmod = exprTypmod(state_.expr as any as Node);
      // Evaluate the expression and save the value to be returned by
      // GetJsonPathVar().
      var_.value = ExecEvalExpr(state_, ps.ps_ExprContext, var_.isnull$);
      args = lappend(args, var_);
    }
  }
  cxt.colplanstates = newArray(list_length(tf.colvalexprs), null);
  // Initialize plan for the root path and, recursively, also any child
  // plans that compute the NESTED paths.
  cxt.rootplanstate = JsonTableInitPlan(cxt, rootplan, null, args, CurrentMemoryContext);
  state_.opaque = cxt;
}

/**
 * JsonTableDestroyOpaque
 *   Resets state->opaque
 */
export function JsonTableDestroyOpaque(state_: TableFuncScanState): void {
  const cxt: JsonTableExecContext = GetJsonTableExecContext(state_, $("JsonTableDestroyOpaque"));
  // not valid anymore
  cxt.magic = 0;
  state_.opaque = null;
}

/**
 * JsonTableInitPlan
 *   Initialize information for evaluating jsonpath in the given
 *   JsonTablePlan and, recursively, in any child plans
 */
export function JsonTableInitPlan(cxt: JsonTableExecContext, plan: JsonTablePlan, parentstate: JsonTablePlanState, args: List, mcxt: MemoryContextData): JsonTablePlanState {
  const planstate: JsonTablePlanState = new JsonTablePlanState();
  planstate.plan = plan;
  planstate.parent = parentstate;
  JsonValueListInit(planstate.found);
  if ((plan as any as Node).type === T_JsonTablePathScan) {
    const scan: JsonTablePathScan = plan as any as JsonTablePathScan;
    let i: number = 0;
    planstate.path = DatumGetJsonPathP(scan.path.value.constvalue);
    planstate.args = args;
    planstate.mcxt = AllocSetContextCreateInternal(mcxt, $("JsonTableExecContext"), 0, 8192, 8388608);
    // No row pattern evaluated yet.
    planstate.current.value = 0;
    planstate.current.isnull = true;
    for (i = scan.colMin; i >= 0 && i <= scan.colMax; i++) {
      cxt.colplanstates[i] = planstate;
    }
    planstate.nested = scan.child ? JsonTableInitPlan(cxt, scan.child, planstate, args, mcxt) : null;
  } else if ((plan as any as Node).type === T_JsonTableSiblingJoin) {
    const join: JsonTableSiblingJoin = plan as any as JsonTableSiblingJoin;
    planstate.left = JsonTableInitPlan(cxt, join.lplan, parentstate, args, mcxt);
    planstate.right = JsonTableInitPlan(cxt, join.rplan, parentstate, args, mcxt);
  }
  return planstate;
}

/**
 * JsonTableSetDocument
 *   Install the input document and evaluate the row pattern
 */
export function JsonTableSetDocument(state_: TableFuncScanState, value: Datum): void {
  const cxt: JsonTableExecContext = GetJsonTableExecContext(state_, $("JsonTableSetDocument"));
  JsonTableResetRowPattern(cxt.rootplanstate, value);
}

/**
 * Evaluate a JsonTablePlan's jsonpath to get a new row pattern from
 * the given context item
 */
export function JsonTableResetRowPattern(planstate: JsonTablePlanState, item: Datum): void {
  const scan: JsonTablePathScan = planstate.plan as any as JsonTablePathScan;
  let oldcxt: MemoryContextData = null;
  let res: number = 0;
  const js: Jsonb = DatumGetJsonbP(item);
  JsonValueListClear(planstate.found);
  MemoryContextResetOnly(planstate.mcxt);
  oldcxt = MemoryContextSwitchTo(planstate.mcxt);
  res = executeJsonPath(planstate.path, planstate.args, GetJsonPathVar, CountJsonPathVars, js, scan.errorOnError, planstate.found, true);
  MemoryContextSwitchTo(oldcxt);
  if (res === jperError) {
    JsonValueListClear(planstate.found);
  }
  // Reset plan iterator to the beginning of the item list
  JsonValueListInitIterator(planstate.found, planstate.iter);
  planstate.current.value = 0;
  planstate.current.isnull = true;
  planstate.ordinal = 0;
}

/**
 * Fetch next row from a JsonTablePlan.
 *
 * Returns false if the plan has run out of rows, true otherwise.
 */
export function JsonTablePlanNextRow(planstate: JsonTablePlanState): boolean {
  if ((planstate.plan as any as Node).type === T_JsonTablePathScan) {
    return JsonTablePlanScanNextRow(planstate);
  } else if ((planstate.plan as any as Node).type === T_JsonTableSiblingJoin) {
    return JsonTablePlanJoinNextRow(planstate);
  } else {
    throw elog(21, $c, 4657, 'JsonTablePlanNextRow')("invalid JsonTablePlan %d", planstate.plan.type | 0);
  }
  // Appease compiler
  return false;
}

/**
 * Fetch next row from a JsonTablePlan's path evaluation result and from
 * any child nested path(s).
 *
 * Returns true if any of the paths (this or the nested) has more rows to
 * return.
 *
 * By fetching the nested path(s)'s rows based on the parent row at each
 * level, this essentially joins the rows of different levels.  If a nested
 * path at a given level has no matching rows, the columns of that level will
 * compute to NULL, making it an OUTER join.
 */
export function JsonTablePlanScanNextRow(planstate: JsonTablePlanState): boolean {
  let jbv: JsonbValue = null;
  let oldcxt: MemoryContextData = null;
  // If planstate already has an active row and there is a nested plan,
  // check if it has an active row to join with the former.
  if (!planstate.current.isnull) {
    if (planstate.nested !== null && JsonTablePlanNextRow(planstate.nested)) {
      return true;
    }
  }
  // Fetch new row from the list of found values to set as active.
  jbv = JsonValueListNext(planstate.iter);
  // End of list?
  if (jbv === null) {
    planstate.current.value = 0;
    planstate.current.isnull = true;
    return false;
  }
  // Set current row item for subsequent JsonTableGetValue() calls for
  // evaluating individual columns.
  oldcxt = MemoryContextSwitchTo(planstate.mcxt);
  planstate.current.value = JsonbPGetDatum(JsonbValueToJsonb(jbv));
  planstate.current.isnull = false;
  MemoryContextSwitchTo(oldcxt);
  // Next row!
  planstate.ordinal++;
  // Process nested plan(s), if any.
  if (planstate.nested) {
    // Re-evaluate the nested path using the above parent row.
    JsonTableResetNestedPlan(planstate.nested);
    // Now fetch the nested plan's current row to be joined against the
    // parent row.  Any further nested plans' paths will be re-evaluated
    // recursively, level at a time, after setting each nested plan's
    // current row.
    JsonTablePlanNextRow(planstate.nested);
  }
  // There are more rows.
  return true;
}

/**
 * Re-evaluate the row pattern of a nested plan using the new parent row
 * pattern.
 */
export function JsonTableResetNestedPlan(planstate: JsonTablePlanState): void {
  // This better be a child plan.
  if ((planstate.plan as any as Node).type === T_JsonTablePathScan) {
    const parent: JsonTablePlanState = planstate.parent;
    if (!parent.current.isnull) {
      JsonTableResetRowPattern(planstate, parent.current.value);
    }
    // If this plan itself has a child nested plan, it will be reset when
    // the caller calls JsonTablePlanNextRow() on this plan.
  } else if ((planstate.plan as any as Node).type === T_JsonTableSiblingJoin) {
    JsonTableResetNestedPlan(planstate.left);
    JsonTableResetNestedPlan(planstate.right);
  }
}

/**
 * Fetch the next row from a JsonTableSiblingJoin.
 *
 * This is essentially a UNION between the rows from left and right siblings.
 */
export function JsonTablePlanJoinNextRow(planstate: JsonTablePlanState): boolean {
  // Fetch row from left sibling.
  if (!JsonTablePlanNextRow(planstate.left)) {
    // Left sibling ran out of rows, so start fetching from the right
    // sibling.
    if (!JsonTablePlanNextRow(planstate.right)) {
      // Right sibling ran out of rows too, so there are no more rows.
      return false;
    }
  }
  return true;
}

/**
 * JsonTableFetchRow
 *   Prepare the next "current" row for upcoming GetValue calls.
 *
 * Returns false if no more rows can be returned.
 */
export function JsonTableFetchRow(state_: TableFuncScanState): boolean {
  const cxt: JsonTableExecContext = GetJsonTableExecContext(state_, $("JsonTableFetchRow"));
  return JsonTablePlanNextRow(cxt.rootplanstate);
}

/**
 * JsonTableGetValue
 *   Return the value for column number 'colnum' for the current row.
 *
 * This leaks memory, so be sure to reset often the context in which it's
 * called.
 */
export function JsonTableGetValue(state_: TableFuncScanState, colnum: number, typid: Oid, typmod: number, isnull: Arr<boolean>): Datum {
  const cxt: JsonTableExecContext = GetJsonTableExecContext(state_, $("JsonTableGetValue"));
  const econtext: ExprContext = state_.ps_ExprContext;
  const estate: ExprState = list_nth(state_.colvalexprs, colnum);
  const planstate: JsonTablePlanState = cxt.colplanstates[colnum];
  const current: JsonTablePlanRowSource = planstate.current;
  let result: Datum = 0;
  // Row pattern value is NULL
  if (current.isnull) {
    result = 0;
    isnull[0] = true;
  // Evaluate JsonExpr.
  } else if (estate) {
    const saved_caseValue: Datum = econtext.caseValue_datum;
    const saved_caseIsNull: boolean = econtext.caseValue_isNull;
    // Pass the row pattern value via CaseTestExpr.
    econtext.caseValue_datum = current.value;
    econtext.caseValue_isNull = false;
    result = ExecEvalExpr(estate, econtext, isnull);
    econtext.caseValue_datum = saved_caseValue;
    econtext.caseValue_isNull = saved_caseIsNull;
  } else {
    // ORDINAL column
    result = Int32GetDatum(planstate.ordinal);
    isnull[0] = false;
  }
  return result;
}
