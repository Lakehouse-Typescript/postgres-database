// regress.c
//  Code for various C-language functions defined as part of the
//  regression tests.
//
// This code is released under the terms of the PostgreSQL License.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/test/regress/regress.c
import { detoast_external_attr } from '../../backend/access/common/detoast.ts';
import { DatumGetHeapTupleHeader, DatumGetHeapTupleHeaderCopy, heap_deform_tuple, heap_form_tuple } from '../../backend/access/common/heaptuple.ts';
import { DecrTupleDescRefCount } from '../../backend/access/common/tupdesc.ts';
import { IsCatalogTextUniqueIndexOid } from '../../backend/catalog/catalog.ts';
import { FindDefaultConversionProc } from '../../backend/catalog/namespace.ts';
import { BlessTupleDesc } from '../../backend/executor/execTuples.ts';
import { GetAttributeByName } from '../../backend/executor/execUtils.ts';
import { prepare_sql_fn_parse_info, sql_fn_parser_setup } from '../../backend/executor/functions.ts';
import { GetUserMapping } from '../../backend/foreign/foreign.ts';
import { cpu_operator_cost } from '../../backend/optimizer/path/costsize.ts';
import { join_selectivity, restriction_selectivity } from '../../backend/optimizer/util/plancat.ts';
import { IsBinaryCoercible } from '../../backend/parser/parse_coerce.ts';
import { pg_analyze_and_rewrite_withcb, pg_parse_query } from '../../backend/tcop/postgres.ts';
import { construct_array_builtin, deconstruct_array_builtin } from '../../backend/utils/adt/arrayfuncs.ts';
import { DatumGetExpandedRecord } from '../../backend/utils/adt/expandedrecord.ts';
import { format_type_be } from '../../backend/utils/adt/format_type.ts';
import { lseg_interpt, lseg_intersect, point_distance } from '../../backend/utils/adt/geo_ops.ts';
import { pg_newlocale_from_collation, pg_strcoll, pg_strfold, pg_strlower, pg_strncoll, pg_strnxfrm, pg_strnxfrm_prefix, pg_strtitle, pg_strupper, pg_strxfrm, pg_strxfrm_enabled, pg_strxfrm_prefix, pg_strxfrm_prefix_enabled } from '../../backend/utils/adt/pg_locale.ts';
import { quote_identifier } from '../../backend/utils/adt/ruleutils.ts';
import { cstring_to_text, text_to_cstring } from '../../backend/utils/adt/varlena.ts';
import { getTypeOutputInfo, type_is_rowtype } from '../../backend/utils/cache/lsyscache.ts';
import { lookup_rowtype_tupdesc } from '../../backend/utils/cache/typcache.ts';
import { errcode, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { DirectFunctionCall2Coll, OidOutputFunctionCall, get_fn_expr_argtype, pg_detoast_datum, pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { get_call_result_type } from '../../backend/utils/fmgr/funcapi.ts';
import { pg_do_encoding_conversion_buf, pg_encoding_mb2wchar_with_len, pg_encoding_wchar2mb_with_len, pg_mblen_cstr, pg_mblen_range, pg_mblen_unbounded, pg_mblen_with_len, report_invalid_encoding } from '../../backend/utils/mb/mbutils.ts';
import { superuser } from '../../backend/utils/misc/superuser.ts';
import { CurrentMemoryContext, TopTransactionContext } from '../../backend/utils/mmgr/mcxt.ts';
import { pg_char_to_encoding_private, pg_enc2name_tbl, pg_encoding_to_char_private, pg_valid_server_encoding_private } from '../../common/encnames.ts';
import { PGLZ_strategy_always, pglz_compress, pglz_decompress } from '../../common/pg_lzcompress.ts';
import { psprintf } from '../../common/psprintf.ts';
import { GetRelationPath } from '../../common/relpath.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { pg_encoding_max_length, pg_encoding_mblen, pg_encoding_set_invalid, pg_encoding_verifymbstr } from '../../common/wchar.ts';
import { INDIRECT_POINTER_SIZE } from '../../include/access/detoast.ts';
import { HeapTupleData } from '../../include/access/htup.ts';
import { HeapTupleHeaderClearDatum, HeapTupleHeaderGetDatumLength, HeapTupleHeaderGetTypMod, HeapTupleHeaderGetTypeId, HeapTupleHeaderIsVersionedDatum, HeapTupleHeaderSetTypMod } from '../../include/access/htup_details.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { PG_INT16_MAX, VARHDRSZ } from '../../include/c.ts';
import { Int4EqualOperator } from '../../include/catalog/pg_operator_d.ts';
import { INT4OID, TEXTOID, TYPSTORAGE_PLAIN } from '../../include/catalog/pg_type_d.ts';
import { INIT_FORKNUM, PROCNUMBER_CHARS, REL_PATH_STR_MAXLEN, RelPathStr } from '../../include/common/relpath.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { MAX_CONVERSION_GROWTH, PG_UNUSED_1, _PG_LAST_ENCODING_ } from '../../include/mb/pg_wchar.ts';
import { T_Const, T_FuncExpr, T_Query, T_SupportRequestCost, T_SupportRequestInlineInFrom, T_SupportRequestRows, T_SupportRequestSelectivity, T_TriggerData } from '../../include/nodes/nodes.ts';
import { list_length, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { pg_atomic_flag, pg_atomic_uint32, pg_atomic_uint64 } from '../../include/port/atomics.ts';
import { TICKS_TO_NS_SHIFT, instr_time } from '../../include/portability/instr_time.ts';
import { pg_ns_to_ticks } from '../../include/portability/instr_time.inline.ts';
import { InvalidOid, OID_MAX } from '../../include/postgres_ext.ts';
import { ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { MAX_BACKENDS } from '../../include/storage/procnumber.ts';
import { ESRCH } from '../../include/system.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { ExpandedRecordGetDatum, expanded_record_get_field, expanded_record_get_tupdesc } from '../../include/utils/expandedrecord.inline.ts';
import { LSEG, Point } from '../../include/utils/geo_decls.ts';
import { DatumGetPathP, DatumGetPointP, LsegPGetDatum, PointPGetDatum } from '../../include/utils/geo_decls.inline.ts';
import { MaxAllocSize } from '../../include/utils/memutils.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { VARTAG_INDIRECT, varatt_indirect } from '../../include/varatt.ts';
import { canonicalize_path } from '../../port/path.ts';
import { pg_atomic_add_fetch_u32, pg_atomic_add_fetch_u64, pg_atomic_clear_flag, pg_atomic_compare_exchange_u32, pg_atomic_compare_exchange_u64, pg_atomic_exchange_u32, pg_atomic_exchange_u64, pg_atomic_fetch_add_u32, pg_atomic_fetch_add_u64, pg_atomic_fetch_and_u32, pg_atomic_fetch_and_u64, pg_atomic_fetch_or_u32, pg_atomic_fetch_or_u64, pg_atomic_fetch_sub_u32, pg_atomic_fetch_sub_u64, pg_atomic_init_flag, pg_atomic_init_u32, pg_atomic_init_u64, pg_atomic_read_u32, pg_atomic_read_u64, pg_atomic_sub_fetch_u32, pg_atomic_sub_fetch_u64, pg_atomic_test_set_flag, pg_atomic_unlocked_test_flag, pg_atomic_write_u32, pg_atomic_write_u64 } from '../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, allocator, asArr, asView, bare, charArray, elemAt, fieldBox, memOf, memcmp, memcpy, memset, newArray, newBytes, numbers, offOf, padArray, ptrTo, reserve, reserved, setArr, setPlain, sizeof, struct, subArr, typed, zeroArr } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetBool, DatumGetCString, DatumGetFloat8, DatumGetInt32, DatumGetName, DatumGetObjectId, DatumGetPointer, Int32GetDatum, SET_VARSIZE, SET_VARTAG_EXTERNAL, UInt32GetDatum, VARATT_IS_EXTERNAL_INDIRECT, VARATT_IS_EXTERNAL_ONDISK, VARDATA, VARDATA_ANY, VARDATA_EXTERNAL, VARSIZE_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { atof, ceil, errno, log10, strcmp, strlen, strnlen } from '../../runtime/libc.ts';
import { MemoryContextAlloc, palloc, palloc0, pfree } from '../../runtime/memory.ts';
import { pg_snprintf, sscanf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockAcquire, SpinLockInit, SpinLockRelease, kill, pg_usleep } from '../../runtime/process.ts';
import { environ, pg_ticks_to_ns, setenv, ticks_per_ns_scaled } from '../../runtime/sys.ts';
import type { HeapTupleHeaderData } from '../../include/access/htup_details.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TriggerData } from '../../include/commands/trigger.ts';
import type { SQLFunctionParseInfo } from '../../include/executor/functions.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node, Selectivity } from '../../include/nodes/nodes.ts';
import type { Query, RangeTblFunction } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { Const, FuncExpr } from '../../include/nodes/primnodes.ts';
import type { SupportRequestCost, SupportRequestInlineInFrom, SupportRequestRows, SupportRequestSelectivity } from '../../include/nodes/supportnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { slock_t } from '../../include/storage/s_lock.ts';
import type { ExpandedRecordHeader } from '../../include/utils/expandedrecord.ts';
import type { PATH } from '../../include/utils/geo_decls.ts';
import type { pg_locale_struct } from '../../include/utils/pg_locale.ts';

export const NARGS = 3;
export const RDELIM = 41;
export const DELIM = 44;
export const LDELIM = 40;

export class WIDGET extends bare(Point) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get radius(): number { return this.$m.getF64(this.$o + 16); }
  set radius(v: number) { this.$m.setF64(this.$o + 16, v); }
  static of(p: any): WIDGET { return p === null || p.constructor === WIDGET ? p : p.$m !== undefined ? new WIDGET(p.$m, p.$o) : asView(WIDGET, p); }
  static at(p: Ptr, i: number): WIDGET { return new WIDGET(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): WIDGET { return new WIDGET(p.$m, p.$o + n); }
  static alloc(n: number = 24): WIDGET { const o = reserve(n); return new WIDGET(reserved, o); }
  static palloc(n: number = 24): WIDGET { const o = allocator.take(allocator.current(), n); return new WIDGET(reserved, o); }
  static $size = 24;
}

/**
 * Basic tests for spinlocks, as well as the underlying operations.
 *
 * We embed the spinlock in a struct with other members to test that the
 * spinlock operations don't perform too wide writes.
 */
export class test_lock_struct extends Struct {
  data_before: Ptr = newBytes(4);
  lock$v: slock_t = 0;
  lock$p: Arr<slock_t> = null;
  get lock(): slock_t { const p = this.lock$p; return p === null ? this.lock$v : p[0]; }
  set lock(v: slock_t) { const p = this.lock$p; if (p === null) this.lock$v = v; else p[0] = v; }
  get lock$(): Arr<slock_t> { return (this.lock$p ??= fieldBox(this.lock$v, "i32")); }
  data_after: Ptr = newBytes(4);
  $copy(s: any): void { setArr(this.data_before, s.data_before, 4); this.lock = s.lock; setArr(this.data_after, s.data_after, 4); }
  $clear(): void { zeroArr(this.data_before, "mem", 4, null); this.lock = 0; zeroArr(this.data_after, "mem", 4, null); }
  static at(p: test_lock_struct, i: number): test_lock_struct { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["data_before", 0, "mem[]", 4], ["lock", 4, "i32", 0], ["data_after", 8, "mem[]", 4]];
}

/** For error reports. */
const $c = 'regress.c';

// for MAX_BACKENDS

/** define our text domain for translations */
let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("regress"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

/** return the point where two paths intersect, or NULL if no intersection. */
let pg_finfo_interpt_pp$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_interpt_pp(): Pg_finfo_record {
  return pg_finfo_interpt_pp$my_finfo;
}

export function interpt_pp(fcinfo: FunctionCallInfoBaseData): Datum {
  const p1: PATH = DatumGetPathP(fcinfo.args[0].value);
  const p2: PATH = DatumGetPathP(fcinfo.args[1].value);
  let i: number = 0;
  let j: number = 0;
  let found: boolean = false; // We've found the intersection
  found = false; // Haven't found it yet
  const seg1 = LSEG.alloc();
  const seg2 = LSEG.alloc();
  for (i = 0; i < p1.npts - 1 && !found; i++) {
    regress_lseg_construct(seg1, Point.at(p1.p, i), Point.at(p1.p, i + 1));
    for (j = 0; j < p2.npts - 1 && !found; j++) {
      regress_lseg_construct(seg2, Point.at(p2.p, j), Point.at(p2.p, j + 1));
      if (DatumGetBool(DirectFunctionCall2Coll(lseg_intersect, 0, LsegPGetDatum(seg1), LsegPGetDatum(seg2)))) {
        found = true;
      }
    }
  }
  if (!found) {
    fcinfo.isnull = true;
    return 0;
  }
  // Note: DirectFunctionCall2 will kick out an error if lseg_interpt()
  // returns NULL, but that should be impossible since we know the two
  // segments intersect.
  return DirectFunctionCall2Coll(lseg_interpt, 0, LsegPGetDatum(seg1), LsegPGetDatum(seg2));
}

/** like lseg_construct, but assume space already allocated */
export function regress_lseg_construct(lseg: LSEG, pt1: Point, pt2: Point): void {
  lseg.p.x = pt1.x;
  lseg.p.y = pt1.y;
  Point.at(lseg.p, 1).x = pt2.x;
  Point.at(lseg.p, 1).y = pt2.y;
}

let pg_finfo_overpaid$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_overpaid(): Pg_finfo_record {
  return pg_finfo_overpaid$my_finfo;
}

export function overpaid(fcinfo: FunctionCallInfoBaseData): Datum {
  const tuple: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  const isnull = [false];
  let salary: number = 0;
  salary = DatumGetInt32(GetAttributeByName(tuple, $("salary"), isnull));
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  return BoolGetDatum(salary > 699);
}

/**
 * New type "widget"
 * This used to be "circle", but I added circle to builtins,
 * so needed to make sure the names do not collide. - tgl 97/04/21
 */
let pg_finfo_widget_in$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_widget_in(): Pg_finfo_record {
  return pg_finfo_widget_in$my_finfo;
}

let pg_finfo_widget_out$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_widget_out(): Pg_finfo_record {
  return pg_finfo_widget_out$my_finfo;
}

export function widget_in(fcinfo: FunctionCallInfoBaseData): Datum {
  const str: Ptr = DatumGetCString(fcinfo.args[0].value);
  let p$: Mem = null, p = 0;
  let i: number = 0;
  let result: WIDGET = null;
  const coord: Arr<Ptr> = newArray(3, null);
  for (i = 0, p$ = memOf(str), p = offOf(str); p$.i8[p] !== 0 && i < NARGS && p$.i8[p] !== RDELIM; ptrTo(p$, p++)) {
    if (p$.i8[p] === DELIM || p$.i8[p] === LDELIM && i === 0) {
      coord[i++] = ptrTo(p$, p + 1);
    }
  }
  // Note: DON'T convert this error to "soft" style (errsave/ereturn).  We
  // want this data type to stay permanently in the hard-error world so that
  // it can be used for testing that such cases still work reasonably.
  if (i < NARGS) {
    throw ereport(21, $c, 207, 'widget_in')(errcode(33685634), errmsg("invalid input syntax for type %s: \"%s\"", "widget", str));
  }
  result = WIDGET.palloc();
  result.$m.setF64(result.$o /* center.x */, atof(coord[0]));
  result.$m.setF64(result.$o + 8 /* center.y */, atof(coord[1]));
  result.radius = atof(coord[2]);
  return result ?? 0;
}

export function widget_out(fcinfo: FunctionCallInfoBaseData): Datum {
  const widget: WIDGET = WIDGET.of(DatumGetPointer(fcinfo.args[0].value));
  const str: Ptr = psprintf("(%g,%g,%g)", widget.$m.getF64(widget.$o /* center.x */), widget.$m.getF64(widget.$o + 8 /* center.y */), widget.radius);
  return CStringGetDatum(str);
}

let pg_finfo_pt_in_widget$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_pt_in_widget(): Pg_finfo_record {
  return pg_finfo_pt_in_widget$my_finfo;
}

export function pt_in_widget(fcinfo: FunctionCallInfoBaseData): Datum {
  const point: Point = DatumGetPointP(fcinfo.args[0].value);
  const widget: WIDGET = WIDGET.of(DatumGetPointer(fcinfo.args[1].value));
  let distance: number = 0;
  distance = DatumGetFloat8(DirectFunctionCall2Coll(point_distance, 0, PointPGetDatum(point), PointPGetDatum(widget)));
  return BoolGetDatum(distance < widget.radius);
}

let pg_finfo_reverse_name$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_reverse_name(): Pg_finfo_record {
  return pg_finfo_reverse_name$my_finfo;
}

export function reverse_name(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = DatumGetCString(fcinfo.args[0].value);
  let i: number = 0;
  let len: number = 0;
  let new_string: Ptr = null;
  new_string = palloc0(NAMEDATALEN);
  for (i = 0; i < NAMEDATALEN && string.$m.i8[string.$o + i] !== 0; ++i) {
  }
  if (i === NAMEDATALEN || string.$m.i8[string.$o + i] === 0) {
    --i;
  }
  len = i;
  for (; i >= 0; --i) {
    new_string.$m.i8[new_string.$o + (len - i)] = string.$m.i8[string.$o + i];
  }
  return CStringGetDatum(new_string);
}

let pg_finfo_trigger_return_old$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_trigger_return_old(): Pg_finfo_record {
  return pg_finfo_trigger_return_old$my_finfo;
}

export function trigger_return_old(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  let tuple: HeapTupleData = null;
  if (!(fcinfo.context !== null && fcinfo.context.type === T_TriggerData)) {
    throw elog(21, $c, 276, 'trigger_return_old')("trigger_return_old: not fired by trigger manager");
  }
  tuple = trigdata.tg_trigtuple;
  return tuple ?? 0;
}

// Type int44 has no real-world use, but the regression tests use it
// (under the alias "city_budget").  It's a four-element vector of int4's.

/**
 *   int44in      - converts "num, num, ..." to internal form
 *
 *   Note: Fills any missing positions with zeroes.
 */
let pg_finfo_int44in$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int44in(): Pg_finfo_record {
  return pg_finfo_int44in$my_finfo;
}

export function int44in(fcinfo: FunctionCallInfoBaseData): Datum {
  const input_string: Ptr = DatumGetCString(fcinfo.args[0].value);
  const result: Arr<number> = numbers(Int32Array, 4);
  let i: number = 0;
  i = sscanf(input_string, "%d, %d, %d, %d", result, subArr(result, 1), subArr(result, 2), subArr(result, 3));
  while (i < 4) {
    result[i++] = 0;
  }
  return result ?? 0;
}

/** int44out    - converts internal form to "num, num, ..." */
let pg_finfo_int44out$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_int44out(): Pg_finfo_record {
  return pg_finfo_int44out$my_finfo;
}

export function int44out(fcinfo: FunctionCallInfoBaseData): Datum {
  const an_array: Arr<number> = asArr(DatumGetPointer(fcinfo.args[0].value), "i32");
  const result: Ptr = palloc(64);
  pg_snprintf(result, 64, "%d,%d,%d,%d", an_array[0], an_array[1], an_array[2], an_array[3]);
  return CStringGetDatum(result);
}

let pg_finfo_test_canonicalize_path$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_canonicalize_path(): Pg_finfo_record {
  return pg_finfo_test_canonicalize_path$my_finfo;
}

export function test_canonicalize_path(fcinfo: FunctionCallInfoBaseData): Datum {
  const path: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  canonicalize_path(path);
  return cstring_to_text(path) ?? 0;
}

let pg_finfo_make_tuple_indirect$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_make_tuple_indirect(): Pg_finfo_record {
  return pg_finfo_make_tuple_indirect$my_finfo;
}

export function make_tuple_indirect(fcinfo: FunctionCallInfoBaseData): Datum {
  const rec: HeapTupleHeaderData = DatumGetHeapTupleHeader(fcinfo.args[0].value);
  let ncolumns: number = 0;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let tupType: Oid = 0;
  let tupTypmod: number = 0;
  let tupdesc: TupleDescData = null;
  let newtup: HeapTupleData = null;
  let i: number = 0;
  let old_context: MemoryContextData = null;
  // Extract type info from the tuple itself
  tupType = HeapTupleHeaderGetTypeId(rec);
  tupTypmod = HeapTupleHeaderGetTypMod(rec);
  tupdesc = lookup_rowtype_tupdesc(tupType, tupTypmod);
  ncolumns = tupdesc.natts;
  const tuple = new HeapTupleData();
  // Build a temporary HeapTuple control structure
  tuple.t_len = HeapTupleHeaderGetDatumLength(rec);
  ItemPointerSetInvalid(tuple.t_self);
  tuple.t_tableOid = InvalidOid;
  tuple.t_data = rec;
  values = newArray<Datum>(ncolumns, 0);
  nulls = newArray(ncolumns, false);
  heap_deform_tuple(tuple, tupdesc, values, nulls);
  old_context = MemoryContextSwitchTo(TopTransactionContext);
  for (i = 0; i < ncolumns; i++) {
    let attr: Ptr = null;
    let new_attr: Ptr = null;
    // only work on existing, not-null varlenas
    if (TupleDescAttr(tupdesc, i).attisdropped || nulls[i] || TupleDescAttr(tupdesc, i).attlen !== -1 || TupleDescAttr(tupdesc, i).attstorage === TYPSTORAGE_PLAIN) {
      continue;
    }
    attr = DatumGetPointer(values[i]);
    // don't recursively indirect
    if (VARATT_IS_EXTERNAL_INDIRECT(attr)) {
      continue;
    }
    // copy datum, so it still lives later
    if (VARATT_IS_EXTERNAL_ONDISK(attr)) {
      attr = detoast_external_attr(attr);
    } else {
      const oldattr: Ptr = attr;
      attr = palloc0(VARSIZE_ANY(oldattr));
      memcpy(attr, oldattr, VARSIZE_ANY(oldattr));
    }
    // build indirection Datum
    new_attr = palloc0(INDIRECT_POINTER_SIZE);
    const redirect_pointer = varatt_indirect.alloc();
    redirect_pointer.pointer = attr;
    SET_VARTAG_EXTERNAL(new_attr, VARTAG_INDIRECT);
    memcpy(VARDATA_EXTERNAL(new_attr), redirect_pointer, varatt_indirect.$size);
    values[i] = new_attr ?? 0;
  }
  newtup = heap_form_tuple(tupdesc, values, nulls);
  pfree(values);
  pfree(typed(nulls, "bool"));
  if (tupdesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(tupdesc);
  }
  MemoryContextSwitchTo(old_context);
  // We intentionally don't use PG_RETURN_HEAPTUPLEHEADER here, because that
  // would cause the indirect toast pointers to be flattened out of the
  // tuple immediately, rendering subsequent testing irrelevant.  So just
  // return the HeapTupleHeader pointer as-is.  This violates the general
  // rule that composite Datums shouldn't contain toast pointers, but so
  // long as the regression test scripts don't insert the result of this
  // function into a container type (record, array, etc) it should be OK.
  return newtup.t_data ?? 0;
}

// Functions for testing expanded records built from a flat composite datum.
//
// make_expanded_record_from_datum() is only reachable via
// DatumGetExpandedRecord(), i.e. PG_GETARG_EXPANDED_RECORD(), which has no
// in-core callers.

/**
 * Round-trip a composite datum through an expanded record.  Exercises
 * DatumGetExpandedRecord() and, via the flatten callback, ER_flatten_into().
 */
let pg_finfo_expanded_record_identity$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_expanded_record_identity(): Pg_finfo_record {
  return pg_finfo_expanded_record_identity$my_finfo;
}

export function expanded_record_identity(fcinfo: FunctionCallInfoBaseData): Datum {
  const erh: ExpandedRecordHeader = DatumGetExpandedRecord(fcinfo.args[0].value);
  return ExpandedRecordGetDatum(erh);
}

/**
 * Report the identity of an expanded record built from a flat datum.
 *
 * The typmod is only reported as "is the type's default", as the actual value
 * for a blessed RECORD is not reproducible.  A named rowtype must end up with
 * typmod -1, a RECORD with a registered one.
 */
let pg_finfo_expanded_record_info$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_expanded_record_info(): Pg_finfo_record {
  return pg_finfo_expanded_record_info$my_finfo;
}

export function expanded_record_info(fcinfo: FunctionCallInfoBaseData): Datum {
  const erh: ExpandedRecordHeader = DatumGetExpandedRecord(fcinfo.args[0].value);
  const tupdesc: TupleDescData = expanded_record_get_tupdesc(erh);
  return cstring_to_text(psprintf("type %s, typmod is default: %s, natts %d", format_type_be(erh.er_typeid), erh.er_typmod === -1 ? $("yes") : $("no"), tupdesc.natts)) ?? 0;
}

/**
 * Read one field out of an expanded record built from a flat datum, forcing
 * deconstruct_expanded_record() and thus a deform against the descriptor.
 */
let pg_finfo_expanded_record_field_text$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_expanded_record_field_text(): Pg_finfo_record {
  return pg_finfo_expanded_record_field_text$my_finfo;
}

export function expanded_record_field_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const erh: ExpandedRecordHeader = DatumGetExpandedRecord(fcinfo.args[0].value);
  const fnum: number = DatumGetInt32(fcinfo.args[1].value);
  const tupdesc: TupleDescData = expanded_record_get_tupdesc(erh);
  let val: Datum = 0;
  const isnull = [false];
  const outfunc = [0];
  const typIsVarlena = [false];
  if (fnum < 1 || fnum > tupdesc.natts) {
    throw elog(21, $c, 501, 'expanded_record_field_text')("field number %d out of range", fnum);
  }
  val = expanded_record_get_field(erh, fnum, isnull);
  if (isnull[0]) {
    fcinfo.isnull = true;
    return 0;
  }
  getTypeOutputInfo(TupleDescAttr(tupdesc, fnum - 1).atttypid, outfunc, typIsVarlena);
  return cstring_to_text(OidOutputFunctionCall(outfunc[0], val)) ?? 0;
}

/**
 * Return a copy of a composite datum with its version removed, i.e. as a
 * cluster predating the composite tuple versioning would have stored it.
 *
 * Such datums cannot be produced through SQL, but they have to stay readable
 * after a minor version upgrade or across pg_upgrade, so tests need a way to
 * generate one.
 */
let pg_finfo_make_tuple_unversioned$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_make_tuple_unversioned(): Pg_finfo_record {
  return pg_finfo_make_tuple_unversioned$my_finfo;
}

export function make_tuple_unversioned(fcinfo: FunctionCallInfoBaseData): Datum {
  let rec: HeapTupleHeaderData = null;
  if (!type_is_rowtype(get_fn_expr_argtype(fcinfo.flinfo, 0))) {
    throw elog(21, $c, 528, 'make_tuple_unversioned')("argument must be of a composite type");
  }
  // modified below, so a copy is needed
  rec = DatumGetHeapTupleHeaderCopy(fcinfo.args[0].value);
  if (!HeapTupleHeaderIsVersionedDatum(rec)) {
    throw elog(21, $c, 534, 'make_tuple_unversioned')("composite datum is not versioned");
  }
  // The version occupies the fields an unversioned datum uses for its
  // typmod and item pointer, so restore what forming one would have left
  // there: datums of a named composite type carry a typmod of -1, and
  // heap_form_tuple() clears t_ctid.
  HeapTupleHeaderSetTypMod(rec, -1);
  ItemPointerSetInvalid(rec.t_ctid);
  HeapTupleHeaderClearDatum(rec);
  // Use PG_RETURN_POINTER() instead of PG_RETURN_HEAPTUPLEHEADER(), to
  // prevent HeapTupleHeaderGetDatum() from failing assertions.
  return rec ?? 0;
}

let pg_finfo_get_environ$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_get_environ(): Pg_finfo_record {
  return pg_finfo_get_environ$my_finfo;
}

export function get_environ(fcinfo: FunctionCallInfoBaseData): Datum {
  let nvals: number = 0;
  let result: ArrayType = null;
  let env: Arr<Datum> = null;
  for (let s$: Arr<Ptr> = environ, s = 0; s$[s]; subArr(s$, s++)) {
    nvals++;
  }
  env = newArray<Datum>(nvals, 0);
  for (let i: number = 0; i < nvals; i++) {
    env[i] = cstring_to_text(environ[i]) ?? 0;
  }
  result = construct_array_builtin(env, nvals, TEXTOID);
  return result ?? 0;
}

let pg_finfo_regress_setenv$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_regress_setenv(): Pg_finfo_record {
  return pg_finfo_regress_setenv$my_finfo;
}

export function regress_setenv(fcinfo: FunctionCallInfoBaseData): Datum {
  const envvar: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const envval: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  if (!superuser()) {
    throw elog(21, $c, 587, 'regress_setenv')("must be superuser to change environment variables");
  }
  if (setenv(envvar, envval, 1) !== 0) {
    throw elog(21, $c, 590, 'regress_setenv')("could not set environment variable: %m");
  }
  return 0;
}

/** Sleep until no process has a given PID. */
let pg_finfo_wait_pid$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_wait_pid(): Pg_finfo_record {
  return pg_finfo_wait_pid$my_finfo;
}

export function wait_pid(fcinfo: FunctionCallInfoBaseData): Datum {
  const pid: number = DatumGetInt32(fcinfo.args[0].value);
  if (!superuser()) {
    throw elog(21, $c, 604, 'wait_pid')("must be superuser to check PID liveness");
  }
  while (kill(pid, 0) === 0) {
    CHECK_FOR_INTERRUPTS();
    pg_usleep(50000);
  }
  if (errno !== ESRCH) {
    throw elog(21, $c, 613, 'wait_pid')("could not check PID %d liveness: %m", pid);
  }
  return 0;
}

export function test_atomic_flag(): void {
  const flag = pg_atomic_flag.alloc();
  pg_atomic_init_flag(flag);
  if (!pg_atomic_unlocked_test_flag(flag)) {
    throw elog(21, $c, 624, 'test_atomic_flag')("%s was unexpectedly false in file \"%s\" line %u", "pg_atomic_unlocked_test_flag(&flag)", "src/test/regress/regress.c", 624);
  }
  if (!pg_atomic_test_set_flag(flag)) {
    throw elog(21, $c, 625, 'test_atomic_flag')("%s was unexpectedly false in file \"%s\" line %u", "pg_atomic_test_set_flag(&flag)", "src/test/regress/regress.c", 625);
  }
  if (pg_atomic_unlocked_test_flag(flag)) {
    throw elog(21, $c, 626, 'test_atomic_flag')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_unlocked_test_flag(&flag)", "src/test/regress/regress.c", 626);
  }
  if (pg_atomic_test_set_flag(flag)) {
    throw elog(21, $c, 627, 'test_atomic_flag')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_test_set_flag(&flag)", "src/test/regress/regress.c", 627);
  }
  pg_atomic_clear_flag(flag);
  if (!pg_atomic_unlocked_test_flag(flag)) {
    throw elog(21, $c, 629, 'test_atomic_flag')("%s was unexpectedly false in file \"%s\" line %u", "pg_atomic_unlocked_test_flag(&flag)", "src/test/regress/regress.c", 629);
  }
  if (!pg_atomic_test_set_flag(flag)) {
    throw elog(21, $c, 630, 'test_atomic_flag')("%s was unexpectedly false in file \"%s\" line %u", "pg_atomic_test_set_flag(&flag)", "src/test/regress/regress.c", 630);
  }
  pg_atomic_clear_flag(flag);
}

export function test_atomic_uint32(): void {
  const expected = [0];
  let i: number = 0;
  const var_ = pg_atomic_uint32.alloc();
  pg_atomic_init_u32(var_, 0);
  {
    const actual_result: number = pg_atomic_read_u32(var_);
    const expected_result: number = 0;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 642, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_read_u32(&var)", actual_result, "0", "src/test/regress/regress.c", 642);
    }
  }
  pg_atomic_write_u32(var_, 3);
  {
    const actual_result: number = pg_atomic_read_u32(var_);
    const expected_result: number = 3;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 644, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_read_u32(&var)", actual_result, "3", "src/test/regress/regress.c", 644);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, (pg_atomic_read_u32(var_) - 2) >>> 0 | 0);
    const expected_result: number = 3;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 645, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, pg_atomic_read_u32(&var) - 2)", actual_result, "3", "src/test/regress/regress.c", 646);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_sub_u32(var_, 1);
    const expected_result: number = 4;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 647, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_sub_u32(&var, 1)", actual_result, "4", "src/test/regress/regress.c", 647);
    }
  }
  {
    const actual_result: number = pg_atomic_sub_fetch_u32(var_, 3);
    const expected_result: number = 0;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 648, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_sub_fetch_u32(&var, 3)", actual_result, "0", "src/test/regress/regress.c", 648);
    }
  }
  {
    const actual_result: number = pg_atomic_add_fetch_u32(var_, 10);
    const expected_result: number = 10;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 649, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_add_fetch_u32(&var, 10)", actual_result, "10", "src/test/regress/regress.c", 649);
    }
  }
  {
    const actual_result: number = pg_atomic_exchange_u32(var_, 5);
    const expected_result: number = 10;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 650, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_exchange_u32(&var, 5)", actual_result, "10", "src/test/regress/regress.c", 650);
    }
  }
  {
    const actual_result: number = pg_atomic_exchange_u32(var_, 0);
    const expected_result: number = 5;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 651, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_exchange_u32(&var, 0)", actual_result, "5", "src/test/regress/regress.c", 651);
    }
  }
  // test around numerical limits
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, 2147483647);
    const expected_result: number = 0;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 654, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, INT_MAX)", actual_result, "0", "src/test/regress/regress.c", 654);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, 2147483647);
    const expected_result: number = 2147483647;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 655, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, INT_MAX)", actual_result, "INT_MAX", "src/test/regress/regress.c", 655);
    }
  }
  pg_atomic_fetch_add_u32(var_, 2); // wrap to 0
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, 32767);
    const expected_result: number = 0;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 657, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, PG_INT16_MAX)", actual_result, "0", "src/test/regress/regress.c", 657);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, 32768);
    const expected_result: number = 32767;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 658, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, PG_INT16_MAX + 1)", actual_result, "PG_INT16_MAX", "src/test/regress/regress.c", 659);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, -32768);
    const expected_result: number = 65535;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 660, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, PG_INT16_MIN)", actual_result, "2 * PG_INT16_MAX + 1", "src/test/regress/regress.c", 661);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_add_u32(var_, -32769);
    const expected_result: number = 32767;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 662, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u32(&var, PG_INT16_MIN - 1)", actual_result, "PG_INT16_MAX", "src/test/regress/regress.c", 663);
    }
  }
  pg_atomic_fetch_add_u32(var_, 1); // top up to UINT_MAX
  {
    const actual_result: number = pg_atomic_read_u32(var_);
    const expected_result: number = 4294967295;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 665, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_read_u32(&var)", actual_result, "UINT_MAX", "src/test/regress/regress.c", 665);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_sub_u32(var_, 2147483647);
    const expected_result: number = 4294967295;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 666, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_sub_u32(&var, INT_MAX)", actual_result, "UINT_MAX", "src/test/regress/regress.c", 666);
    }
  }
  {
    const actual_result: number = pg_atomic_read_u32(var_);
    const expected_result: number = 2147483648;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 667, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_read_u32(&var)", actual_result, "(uint32) INT_MAX + 1", "src/test/regress/regress.c", 667);
    }
  }
  {
    const actual_result: number = pg_atomic_sub_fetch_u32(var_, 2147483647);
    const expected_result: number = 1;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 668, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_sub_fetch_u32(&var, INT_MAX)", actual_result, "1", "src/test/regress/regress.c", 668);
    }
  }
  pg_atomic_sub_fetch_u32(var_, 1);
  expected[0] = PG_INT16_MAX;
  if (pg_atomic_compare_exchange_u32(var_, expected, 1)) {
    throw elog(21, $c, 671, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_compare_exchange_u32(&var, &expected, 1)", "src/test/regress/regress.c", 671);
  }
  expected[0] = PG_INT16_MAX + 1;
  if (pg_atomic_compare_exchange_u32(var_, expected, 1)) {
    throw elog(21, $c, 673, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_compare_exchange_u32(&var, &expected, 1)", "src/test/regress/regress.c", 673);
  }
  expected[0] = 4294934528;
  if (pg_atomic_compare_exchange_u32(var_, expected, 1)) {
    throw elog(21, $c, 675, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_compare_exchange_u32(&var, &expected, 1)", "src/test/regress/regress.c", 675);
  }
  expected[0] = 4294934527;
  if (pg_atomic_compare_exchange_u32(var_, expected, 1)) {
    throw elog(21, $c, 677, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_compare_exchange_u32(&var, &expected, 1)", "src/test/regress/regress.c", 677);
  }
  // fail exchange because of old expected
  expected[0] = 10;
  if (pg_atomic_compare_exchange_u32(var_, expected, 1)) {
    throw elog(21, $c, 681, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_compare_exchange_u32(&var, &expected, 1)", "src/test/regress/regress.c", 681);
  }
  // CAS is allowed to fail due to interrupts, try a couple of times
  for (i = 0; i < 1000; i++) {
    expected[0] = 0;
    if (!pg_atomic_compare_exchange_u32(var_, expected, 1)) {
      break;
    }
  }
  if (i === 1000) {
    throw elog(21, $c, 691, 'test_atomic_uint32')("atomic_compare_exchange_u32() never succeeded");
  }
  {
    const actual_result: number = pg_atomic_read_u32(var_);
    const expected_result: number = 1;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 692, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_read_u32(&var)", actual_result, "1", "src/test/regress/regress.c", 692);
    }
  }
  pg_atomic_write_u32(var_, 0);
  // try setting flagbits
  if (!((pg_atomic_fetch_or_u32(var_, 1) & 1) === 0)) {
    throw elog(21, $c, 696, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "!(pg_atomic_fetch_or_u32(&var, 1) & 1)", "src/test/regress/regress.c", 696);
  }
  if ((pg_atomic_fetch_or_u32(var_, 2) & 1) === 0) {
    throw elog(21, $c, 697, 'test_atomic_uint32')("%s was unexpectedly false in file \"%s\" line %u", "pg_atomic_fetch_or_u32(&var, 2) & 1", "src/test/regress/regress.c", 697);
  }
  {
    const actual_result: number = pg_atomic_read_u32(var_);
    const expected_result: number = 3;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 698, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_read_u32(&var)", actual_result, "3", "src/test/regress/regress.c", 698);
    }
  }
  // try clearing flagbits
  {
    const actual_result: number = pg_atomic_fetch_and_u32(var_, 4294967293) & 3;
    const expected_result: number = 3;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 700, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_and_u32(&var, ~2) & 3", actual_result, "3", "src/test/regress/regress.c", 700);
    }
  }
  {
    const actual_result: number = pg_atomic_fetch_and_u32(var_, 4294967294);
    const expected_result: number = 1;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 701, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_and_u32(&var, ~1)", actual_result, "1", "src/test/regress/regress.c", 701);
    }
  }
  // no bits set anymore
  {
    const actual_result: number = pg_atomic_fetch_and_u32(var_, 4294967295);
    const expected_result: number = 0;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 703, 'test_atomic_uint32')("%s yielded %u, expected %s in file \"%s\" line %u", "pg_atomic_fetch_and_u32(&var, ~0)", actual_result, "0", "src/test/regress/regress.c", 703);
    }
  }
}

export function test_atomic_uint64(): void {
  const expected = [0n];
  let i: number = 0;
  const var_ = pg_atomic_uint64.alloc();
  pg_atomic_init_u64(var_, 0n);
  {
    const actual_result: bigint = pg_atomic_read_u64(var_);
    const expected_result: bigint = 0n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 714, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_read_u64(&var)", actual_result, "0", "src/test/regress/regress.c", 714);
    }
  }
  pg_atomic_write_u64(var_, 3n);
  {
    const actual_result: bigint = pg_atomic_read_u64(var_);
    const expected_result: bigint = 3n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 716, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_read_u64(&var)", actual_result, "3", "src/test/regress/regress.c", 716);
    }
  }
  {
    const actual_result: bigint = pg_atomic_fetch_add_u64(var_, BigInt.asIntN(64, BigInt.asUintN(64, pg_atomic_read_u64(var_) - 2n)));
    const expected_result: bigint = 3n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 717, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_fetch_add_u64(&var, pg_atomic_read_u64(&var) - 2)", actual_result, "3", "src/test/regress/regress.c", 718);
    }
  }
  {
    const actual_result: bigint = pg_atomic_fetch_sub_u64(var_, 1n);
    const expected_result: bigint = 4n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 719, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_fetch_sub_u64(&var, 1)", actual_result, "4", "src/test/regress/regress.c", 719);
    }
  }
  {
    const actual_result: bigint = pg_atomic_sub_fetch_u64(var_, 3n);
    const expected_result: bigint = 0n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 720, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_sub_fetch_u64(&var, 3)", actual_result, "0", "src/test/regress/regress.c", 720);
    }
  }
  {
    const actual_result: bigint = pg_atomic_add_fetch_u64(var_, 10n);
    const expected_result: bigint = 10n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 721, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_add_fetch_u64(&var, 10)", actual_result, "10", "src/test/regress/regress.c", 721);
    }
  }
  {
    const actual_result: bigint = pg_atomic_exchange_u64(var_, 5n);
    const expected_result: bigint = 10n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 722, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_exchange_u64(&var, 5)", actual_result, "10", "src/test/regress/regress.c", 722);
    }
  }
  {
    const actual_result: bigint = pg_atomic_exchange_u64(var_, 0n);
    const expected_result: bigint = 5n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 723, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_exchange_u64(&var, 0)", actual_result, "5", "src/test/regress/regress.c", 723);
    }
  }
  // fail exchange because of old expected
  expected[0] = 10n;
  if (pg_atomic_compare_exchange_u64(var_, expected, 1n)) {
    throw elog(21, $c, 727, 'test_atomic_uint64')("%s was unexpectedly false in file \"%s\" line %u", "!pg_atomic_compare_exchange_u64(&var, &expected, 1)", "src/test/regress/regress.c", 727);
  }
  // CAS is allowed to fail due to interrupts, try a couple of times
  for (i = 0; i < 100; i++) {
    expected[0] = 0n;
    if (!pg_atomic_compare_exchange_u64(var_, expected, 1n)) {
      break;
    }
  }
  if (i === 100) {
    throw elog(21, $c, 737, 'test_atomic_uint64')("atomic_compare_exchange_u64() never succeeded");
  }
  {
    const actual_result: bigint = pg_atomic_read_u64(var_);
    const expected_result: bigint = 1n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 738, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_read_u64(&var)", actual_result, "1", "src/test/regress/regress.c", 738);
    }
  }
  pg_atomic_write_u64(var_, 0n);
  // try setting flagbits
  if ((pg_atomic_fetch_or_u64(var_, 1n) & 1n)) {
    throw elog(21, $c, 743, 'test_atomic_uint64')("%s was unexpectedly false in file \"%s\" line %u", "!(pg_atomic_fetch_or_u64(&var, 1) & 1)", "src/test/regress/regress.c", 743);
  }
  if (!(pg_atomic_fetch_or_u64(var_, 2n) & 1n)) {
    throw elog(21, $c, 744, 'test_atomic_uint64')("%s was unexpectedly false in file \"%s\" line %u", "pg_atomic_fetch_or_u64(&var, 2) & 1", "src/test/regress/regress.c", 744);
  }
  {
    const actual_result: bigint = pg_atomic_read_u64(var_);
    const expected_result: bigint = 3n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 745, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_read_u64(&var)", actual_result, "3", "src/test/regress/regress.c", 745);
    }
  }
  // try clearing flagbits
  {
    const actual_result: bigint = pg_atomic_fetch_and_u64(var_, 18446744073709551613n) & 3n;
    const expected_result: bigint = 3n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 747, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "(pg_atomic_fetch_and_u64(&var, ~2) & 3)", actual_result, "3", "src/test/regress/regress.c", 747);
    }
  }
  {
    const actual_result: bigint = pg_atomic_fetch_and_u64(var_, 18446744073709551614n);
    const expected_result: bigint = 1n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 748, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_fetch_and_u64(&var, ~1)", actual_result, "1", "src/test/regress/regress.c", 748);
    }
  }
  // no bits set anymore
  {
    const actual_result: bigint = pg_atomic_fetch_and_u64(var_, 18446744073709551615n);
    const expected_result: bigint = 0n;
    if (actual_result !== expected_result) {
      throw elog(21, $c, 750, 'test_atomic_uint64')("%s yielded %lu, expected %s in file \"%s\" line %u", "pg_atomic_fetch_and_u64(&var, ~0)", actual_result, "0", "src/test/regress/regress.c", 750);
    }
  }
}

/**
 * Perform, fairly minimal, testing of the spinlock implementation.
 *
 * It's likely worth expanding these to actually test concurrency etc, but
 * having some regularly run tests is better than none.
 */
export function test_spinlock(): void {
  {
    // Basic tests for spinlocks, as well as the underlying operations.
    //
    // We embed the spinlock in a struct with other members to test that the
    // spinlock operations don't perform too wide writes.
    const struct_w_lock = new test_lock_struct();
    memcpy(struct_w_lock.data_before, $("abcd"), 4);
    memcpy(struct_w_lock.data_after, $("ef12"), 4);
    // test basic operations via the SpinLock* API
    SpinLockInit(struct_w_lock.lock$);
    SpinLockAcquire(struct_w_lock.lock$);
    SpinLockRelease(struct_w_lock.lock$);
    // test basic operations via underlying S_* API
    SpinLockInit(struct_w_lock.lock$);
    SpinLockAcquire(struct_w_lock.lock$);
    SpinLockRelease(struct_w_lock.lock$);
    // and that "contended" acquisition works
    SpinLockAcquire(struct_w_lock.lock$);
    SpinLockRelease(struct_w_lock.lock$);
    // Check, using TAS directly, that a single spin cycle doesn't block
    // when acquiring an already acquired lock.
    // defined(TAS)
    // Verify that after all of this the non-lock contents are still
    // correct.
    if (memcmp(struct_w_lock.data_before, $("abcd"), 4) !== 0) {
      throw elog(21, $c, 816, 'test_spinlock')("padding before spinlock modified");
    }
    if (memcmp(struct_w_lock.data_after, $("ef12"), 4) !== 0) {
      throw elog(21, $c, 818, 'test_spinlock')("padding after spinlock modified");
    }
  }
}

let pg_finfo_test_atomic_ops$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_atomic_ops(): Pg_finfo_record {
  return pg_finfo_test_atomic_ops$my_finfo;
}

export function test_atomic_ops(fcinfo: FunctionCallInfoBaseData): Datum {
  test_atomic_flag();
  test_atomic_uint32();
  test_atomic_uint64();
  // Arguably this shouldn't be tested as part of this function, but it's
  // closely enough related that that seems ok for now.
  test_spinlock();
  return BoolGetDatum(true);
}

let pg_finfo_test_fdw_handler$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_fdw_handler(): Pg_finfo_record {
  return pg_finfo_test_fdw_handler$my_finfo;
}

export function test_fdw_handler(fcinfo: FunctionCallInfoBaseData): Datum {
  throw elog(21, $c, 845, 'test_fdw_handler')("test_fdw_handler is not implemented");
  fcinfo.isnull = true;
  return 0;
}

let pg_finfo_test_fdw_connection$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_fdw_connection(): Pg_finfo_record {
  return pg_finfo_test_fdw_connection$my_finfo;
}

export function test_fdw_connection(fcinfo: FunctionCallInfoBaseData): Datum {
  // Ensure the test fails if no valid user mapping exists.
  GetUserMapping(DatumGetObjectId(fcinfo.args[0].value), DatumGetObjectId(fcinfo.args[1].value));
  return cstring_to_text($("dbname=regress_doesnotexist user=doesnotexist password=secret")) ?? 0;
}

let pg_finfo_is_catalog_text_unique_index_oid$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_is_catalog_text_unique_index_oid(): Pg_finfo_record {
  return pg_finfo_is_catalog_text_unique_index_oid$my_finfo;
}

export function is_catalog_text_unique_index_oid(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(IsCatalogTextUniqueIndexOid(DatumGetObjectId(fcinfo.args[0].value)));
}

let pg_finfo_test_support_func$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_support_func(): Pg_finfo_record {
  return pg_finfo_test_support_func$my_finfo;
}

export function test_support_func(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  let ret: Node = null;
  if (rawreq.type === T_SupportRequestSelectivity) {
    // Assume that the target is int4eq; that's safe as long as we don't
    // attach this to any other boolean-returning function.
    const req: SupportRequestSelectivity = rawreq as any as SupportRequestSelectivity;
    let s1: Selectivity = 0;
    if (req.is_join) {
      s1 = join_selectivity(req.root, Int4EqualOperator, req.args, req.inputcollid, req.jointype, req.sjinfo);
    } else {
      s1 = restriction_selectivity(req.root, Int4EqualOperator, req.args, req.inputcollid, req.varRelid);
    }
    req.selectivity = s1;
    ret = req as any as Node;
  }
  if (rawreq.type === T_SupportRequestCost) {
    // Provide some generic estimate
    const req: SupportRequestCost = rawreq as any as SupportRequestCost;
    req.startup = 0;
    req.per_tuple = 2 * cpu_operator_cost;
    ret = req as any as Node;
  }
  if (rawreq.type === T_SupportRequestRows) {
    // Assume that the target is generate_series_int4; that's safe as long
    // as we don't attach this to any other set-returning function.
    const req: SupportRequestRows = rawreq as any as SupportRequestRows;
    if (req.node !== null && req.node.type === T_FuncExpr) {
      // be paranoid
      const args: List = (req.node as any as FuncExpr).args;
      const arg1: Node = list_nth_cell(args, 0).ptr_value;
      const arg2: Node = list_nth_cell(args, 1).ptr_value;
      if (arg1.type === T_Const && !(arg1 as any as Const).constisnull && arg2.type === T_Const && !(arg2 as any as Const).constisnull) {
        const val1: number = DatumGetInt32((arg1 as any as Const).constvalue);
        const val2: number = DatumGetInt32((arg2 as any as Const).constvalue);
        req.rows = val2 - val1 + 1;
        ret = req as any as Node;
      }
    }
  }
  return ret ?? 0;
}

let pg_finfo_test_inline_in_from_support_func$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_inline_in_from_support_func(): Pg_finfo_record {
  return pg_finfo_test_inline_in_from_support_func$my_finfo;
}

export function test_inline_in_from_support_func(fcinfo: FunctionCallInfoBaseData): Datum {
  const rawreq: Node = DatumGetPointer(fcinfo.args[0].value);
  if (rawreq.type === T_SupportRequestInlineInFrom) {
    // Assume that the target is foo_from_bar; that's safe as long as we
    // don't attach this to any other function.
    const req: SupportRequestInlineInFrom = rawreq as any as SupportRequestInlineInFrom;
    const rtfunc: RangeTblFunction = req.rtfunc;
    const expr: FuncExpr = rtfunc.funcexpr as any as FuncExpr;
    let node: Node = null;
    let c: Const = null;
    let colname: Ptr = null;
    let tablename: Ptr = null;
    let pinfo: SQLFunctionParseInfo = null;
    let raw_parsetree_list: List = null;
    let querytree_list: List = null;
    let querytree: Query = null;
    if (list_length(expr.args) !== 3) {
      ereport(19, $c, 965, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func called with %d args but expected 3", list_length(expr.args)));
      return 0;
    }
    // Get colname
    node = list_nth_cell(expr.args, 0).ptr_value;
    if (node.type !== T_Const) {
      ereport(19, $c, 973, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func called with non-Const parameters"));
      return 0;
    }
    c = node as any as Const;
    if (c.consttype !== TEXTOID || c.constisnull) {
      ereport(19, $c, 980, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func called with non-TEXT parameters"));
      return 0;
    }
    colname = text_to_cstring(DatumGetPointer(c.constvalue));
    // Get tablename
    node = list_nth_cell(expr.args, 1).ptr_value;
    if (node.type !== T_Const) {
      ereport(19, $c, 989, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func called with non-Const parameters"));
      return 0;
    }
    c = node as any as Const;
    if (c.consttype !== TEXTOID || c.constisnull) {
      ereport(19, $c, 996, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func called with non-TEXT parameters"));
      return 0;
    }
    tablename = text_to_cstring(DatumGetPointer(c.constvalue));
    const sql = new StringInfoData();
    // Begin constructing replacement SELECT query.
    initStringInfo(sql);
    appendStringInfo(sql, "SELECT %s::text FROM %s", quote_identifier(colname), quote_identifier(tablename));
    // Add filter expression if present.
    node = list_nth_cell(expr.args, 2).ptr_value;
    if (!(node.type === T_Const && (node as any as Const).constisnull)) {
      // We only filter if $3 is not constant-NULL.  This is not a very
      // exact implementation of the PL/pgSQL original, but it's close
      // enough for demonstration purposes.
      appendStringInfo(sql, " WHERE %s::text = $3", quote_identifier(colname));
    }
    // Build a SQLFunctionParseInfo with the parameters of my function.
    pinfo = prepare_sql_fn_parse_info(req.proc, expr as any as Node, expr.inputcollid);
    // Parse the generated SQL.
    raw_parsetree_list = pg_parse_query(sql.data);
    if (list_length(raw_parsetree_list) !== 1) {
      ereport(19, $c, 1029, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func parsed to more than one node"));
      return 0;
    }
    // Analyze the parse tree as if it were a SQL-language body.
    querytree_list = pg_analyze_and_rewrite_withcb(list_nth_cell(raw_parsetree_list, 0).ptr_value, sql.data, sql_fn_parser_setup as any, pinfo, null);
    if (list_length(querytree_list) !== 1) {
      ereport(19, $c, 1040, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func rewrote to more than one node"));
      return 0;
    }
    querytree = list_nth_cell(querytree_list, 0).ptr_value;
    if ((querytree as any as Node).type !== T_Query) {
      ereport(19, $c, 1047, 'test_inline_in_from_support_func')?.(errmsg("test_inline_in_from_support_func didn't parse to a Query"));
      return 0;
    }
    return querytree ?? 0;
  }
  return 0;
}

let pg_finfo_test_opclass_options_func$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_opclass_options_func(): Pg_finfo_record {
  return pg_finfo_test_opclass_options_func$my_finfo;
}

export function test_opclass_options_func(fcinfo: FunctionCallInfoBaseData): Datum {
  fcinfo.isnull = true;
  return 0;
}

/** one-time tests for encoding infrastructure */
let pg_finfo_test_enc_setup$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_enc_setup(): Pg_finfo_record {
  return pg_finfo_test_enc_setup$my_finfo;
}

export function test_enc_setup(fcinfo: FunctionCallInfoBaseData): Datum {
  // Test pg_encoding_set_invalid()
  for (let i: number = 0; i < _PG_LAST_ENCODING_; i++) {
    let len: number = 0;
    let mblen: number = 0;
    let valid: number = 0;
    if (!(i >= 0 && i < _PG_LAST_ENCODING_ && i !== PG_UNUSED_1)) {
      continue;
    }
    if (pg_encoding_max_length(i) === 1) {
      continue;
    }
    const buf = newBytes(2);
    pg_encoding_set_invalid(i, buf);
    len = strnlen(buf, 2) | 0;
    if (len !== 2) {
      elog(19, $c, 1085, 'test_enc_setup')?.("official invalid string for encoding \"%s\" has length %d", pg_enc2name_tbl[i].name, len);
    }
    mblen = pg_encoding_mblen(i, buf);
    if (mblen !== 2) {
      elog(19, $c, 1090, 'test_enc_setup')?.("official invalid string for encoding \"%s\" has mblen %d", pg_enc2name_tbl[i].name, mblen);
    }
    valid = pg_encoding_verifymbstr(i, buf, len);
    if (valid !== 0) {
      elog(19, $c, 1095, 'test_enc_setup')?.("official invalid string for encoding \"%s\" has valid prefix of length %d", pg_enc2name_tbl[i].name, valid);
    }
    valid = pg_encoding_verifymbstr(i, buf, 1);
    if (valid !== 0) {
      elog(19, $c, 1100, 'test_enc_setup')?.("first byte of official invalid string for encoding \"%s\" has valid prefix of length %d", pg_enc2name_tbl[i].name, valid);
    }
    const bigbuf = newBytes(16);
    memset(bigbuf, 32 /* ' ' */, 16);
    bigbuf.$m.i8[bigbuf.$o] = buf.$m.i8[buf.$o];
    bigbuf.$m.i8[bigbuf.$o + 1] = buf.$m.i8[buf.$o + 1];
    valid = pg_encoding_verifymbstr(i, bigbuf, 16);
    if (valid !== 0) {
      elog(19, $c, 1108, 'test_enc_setup')?.("trailing data changed official invalid string for encoding \"%s\" to have valid prefix of length %d", pg_enc2name_tbl[i].name, valid);
    }
  }
  return 0;
}

/**
 * Call an encoding conversion or verification function.
 *
 * Arguments:
 * string    bytea -- string to convert
 * src_enc    name  -- source encoding
 * dest_enc  name  -- destination encoding
 * noError    bool  -- if set, don't ereport() on invalid or untranslatable
 *            input
 *
 * Result is a tuple with two attributes:
 *  int4  -- number of input bytes successfully converted
 *  bytea  -- converted string
 */
let pg_finfo_test_enc_conversion$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_enc_conversion(): Pg_finfo_record {
  return pg_finfo_test_enc_conversion$my_finfo;
}

export function test_enc_conversion(fcinfo: FunctionCallInfoBaseData): Datum {
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const src_encoding_name: Ptr = DatumGetName(fcinfo.args[1].value).data;
  const src_encoding: number = pg_char_to_encoding_private(src_encoding_name);
  const dest_encoding_name: Ptr = DatumGetName(fcinfo.args[2].value).data;
  const dest_encoding: number = pg_char_to_encoding_private(dest_encoding_name);
  const noError: boolean = DatumGetBool(fcinfo.args[3].value);
  const tupdesc = [null] as Arr<TupleDescData>;
  let src: Ptr = null;
  let dst: Ptr = null;
  let retval: Ptr = null;
  let srclen: number = 0;
  let dstsize: number = 0;
  let proc: Oid = 0;
  let convertedbytes: number = 0;
  let dstlen: number = 0;
  let tuple: HeapTupleData = null;
  if (src_encoding < 0) {
    throw ereport(21, $c, 1154, 'test_enc_conversion')(errcode(50856066), errmsg("invalid source encoding name \"%s\"", src_encoding_name));
  }
  if (dest_encoding < 0) {
    throw ereport(21, $c, 1159, 'test_enc_conversion')(errcode(50856066), errmsg("invalid destination encoding name \"%s\"", dest_encoding_name));
  }
  // Build a tuple descriptor for our result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 1166, 'test_enc_conversion')("return type must be a row type");
  }
  tupdesc[0] = BlessTupleDesc(tupdesc[0]);
  srclen = VARSIZE_ANY_EXHDR(string);
  src = VARDATA_ANY(string);
  if (src_encoding === dest_encoding) {
    // just check that the source string is valid
    let oklen: number = 0;
    oklen = pg_encoding_verifymbstr(src_encoding, src, srclen | 0);
    if (oklen === srclen) {
      convertedbytes = oklen;
      retval = string;
    } else if (!noError) {
      report_invalid_encoding(src_encoding, src.$add(oklen), srclen - oklen | 0);
    } else {
      // build bytea data type structure.
      convertedbytes = oklen;
      retval = palloc(oklen + VARHDRSZ);
      SET_VARSIZE(retval, oklen + VARHDRSZ);
      memcpy(VARDATA(retval), src, oklen);
    }
  } else {
    proc = FindDefaultConversionProc(src_encoding, dest_encoding);
    if (proc === 0) {
      throw ereport(21, $c, 1204, 'test_enc_conversion')(errcode(52461700), errmsg("default conversion function for encoding \"%s\" to \"%s\" does not exist", pg_encoding_to_char_private(src_encoding), pg_encoding_to_char_private(dest_encoding)));
    }
    if (srclen >= Math.trunc(MaxAllocSize / MAX_CONVERSION_GROWTH)) {
      throw ereport(21, $c, 1211, 'test_enc_conversion')(errcode(261), errmsg("out of memory"), errdetail("String of %d bytes is too long for encoding conversion.", srclen | 0));
    }
    dstsize = srclen * MAX_CONVERSION_GROWTH + 1;
    dst = MemoryContextAlloc(CurrentMemoryContext, dstsize);
    // perform conversion
    convertedbytes = pg_do_encoding_conversion_buf(proc, src_encoding, dest_encoding, src, srclen | 0, dst, dstsize | 0, noError);
    dstlen = strlen(dst) | 0;
    // build bytea data type structure.
    retval = palloc(dstlen + VARHDRSZ);
    SET_VARSIZE(retval, dstlen + VARHDRSZ);
    memcpy(VARDATA(retval), dst, dstlen);
    pfree(dst);
  }
  const values = newArray<Datum>(2, 0);
  values[0] = Int32GetDatum(convertedbytes);
  values[1] = retval ?? 0;
  const nulls = padArray(newArray(2, false), [false]);
  tuple = heap_form_tuple(tupdesc[0], values, nulls);
  return HeapTupleGetDatum(tuple);
}

/** Convert bytea to text without validation for corruption tests from SQL. */
let pg_finfo_test_bytea_to_text$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_bytea_to_text(): Pg_finfo_record {
  return pg_finfo_test_bytea_to_text$my_finfo;
}

export function test_bytea_to_text(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)) ?? 0;
}

/** And the reverse. */
let pg_finfo_test_text_to_bytea$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_text_to_bytea(): Pg_finfo_record {
  return pg_finfo_test_text_to_bytea$my_finfo;
}

export function test_text_to_bytea(fcinfo: FunctionCallInfoBaseData): Datum {
  return pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)) ?? 0;
}

/** Corruption tests in C. */
let pg_finfo_test_mblen_func$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_mblen_func(): Pg_finfo_record {
  return pg_finfo_test_mblen_func$my_finfo;
}

export function test_mblen_func(fcinfo: FunctionCallInfoBaseData): Datum {
  const func: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const encoding: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value)));
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[2].value));
  const offset: number = DatumGetInt32(fcinfo.args[3].value);
  const data: Ptr = VARDATA_ANY(string);
  const size: number = VARSIZE_ANY_EXHDR(string);
  let result: number = 0;
  if (strcmp(func, $("pg_mblen_unbounded")) === 0) {
    result = pg_mblen_unbounded(data.$add(offset));
  } else if (strcmp(func, $("pg_mblen_cstr")) === 0) {
    result = pg_mblen_cstr(data.$add(offset));
  } else if (strcmp(func, $("pg_mblen_with_len")) === 0) {
    result = pg_mblen_with_len(data.$add(offset), size - offset | 0);
  } else if (strcmp(func, $("pg_mblen_range")) === 0) {
    result = pg_mblen_range(data.$add(offset), data.$add(size));
  } else if (strcmp(func, $("pg_encoding_mblen")) === 0) {
    result = pg_encoding_mblen(pg_char_to_encoding_private(encoding), data.$add(offset));
  } else {
    throw elog(21, $c, 1286, 'test_mblen_func')("unknown function");
  }
  return Int32GetDatum(result);
}

let pg_finfo_test_text_to_wchars$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_text_to_wchars(): Pg_finfo_record {
  return pg_finfo_test_text_to_wchars$my_finfo;
}

export function test_text_to_wchars(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const string: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const data: Ptr = VARDATA_ANY(string);
  const size: number = VARSIZE_ANY_EXHDR(string);
  const wchars: Arr<pg_wchar> = numbers(Uint32Array, size + 1);
  let datums: Arr<Datum> = null;
  let wlen: number = 0;
  let encoding: number = 0;
  encoding = pg_char_to_encoding_private(encoding_name);
  if (encoding < 0) {
    throw elog(21, $c, 1306, 'test_text_to_wchars')("unknown encoding name: %s", encoding_name);
  }
  if (size > 0) {
    datums = newArray<Datum>(size, 0);
    wlen = pg_encoding_mb2wchar_with_len(encoding, data, wchars, size | 0);
    for (let i: number = 0; i < wlen; ++i) {
      datums[i] = UInt32GetDatum(wchars[i]);
    }
  } else {
    datums = null;
    wlen = 0;
  }
  return construct_array_builtin(datums, wlen, 23) ?? 0;
}

let pg_finfo_test_wchars_to_text$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_wchars_to_text(): Pg_finfo_record {
  return pg_finfo_test_wchars_to_text$my_finfo;
}

export function test_wchars_to_text(fcinfo: FunctionCallInfoBaseData): Datum {
  const encoding_name: Ptr = text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)));
  const array: ArrayType = ArrayType.of(pg_detoast_datum(DatumGetPointer(fcinfo.args[1].value)));
  const datums = [null] as Arr<Arr<Datum>>;
  const nulls = [null] as Arr<Arr<boolean>>;
  let mb: Ptr = null;
  let result: Ptr = null;
  const wlen = [0];
  let bytes: number = 0;
  let encoding: number = 0;
  encoding = pg_char_to_encoding_private(encoding_name);
  if (encoding < 0) {
    throw elog(21, $c, 1347, 'test_wchars_to_text')("unknown encoding name: %s", encoding_name);
  }
  deconstruct_array_builtin(array, INT4OID, datums, nulls, wlen);
  if (wlen[0] > 0) {
    const wchars: Arr<pg_wchar> = numbers(Uint32Array, wlen[0]);
    for (let i: number = 0; i < wlen[0]; ++i) {
      if (nulls[0][i]) {
        throw elog(21, $c, 1358, 'test_wchars_to_text')("unexpected NULL in array");
      }
      wchars[i] = DatumGetInt32(datums[0][i]) >>> 0;
    }
    mb = palloc(pg_encoding_max_length(encoding) * wlen[0] + 1);
    bytes = pg_encoding_wchar2mb_with_len(encoding, wchars, mb, wlen[0]);
  } else {
    mb = $("");
    bytes = 0;
  }
  result = palloc(bytes + VARHDRSZ);
  SET_VARSIZE(result, bytes + VARHDRSZ);
  memcpy(VARDATA(result), mb, bytes);
  return result ?? 0;
}

let pg_finfo_test_valid_server_encoding$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_valid_server_encoding(): Pg_finfo_record {
  return pg_finfo_test_valid_server_encoding$my_finfo;
}

export function test_valid_server_encoding(fcinfo: FunctionCallInfoBaseData): Datum {
  return BoolGetDatum(pg_valid_server_encoding_private(text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value)))) >= 0);
}

/** Provide SQL access to IsBinaryCoercible() */
let pg_finfo_binary_coercible$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_binary_coercible(): Pg_finfo_record {
  return pg_finfo_binary_coercible$my_finfo;
}

export function binary_coercible(fcinfo: FunctionCallInfoBaseData): Datum {
  const srctype: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const targettype: Oid = DatumGetObjectId(fcinfo.args[1].value);
  return BoolGetDatum(IsBinaryCoercible(srctype, targettype));
}

/** Sanity checks for functions in relpath.h */
let pg_finfo_test_relpath$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_relpath(): Pg_finfo_record {
  return pg_finfo_test_relpath$my_finfo;
}

export function test_relpath(fcinfo: FunctionCallInfoBaseData): Datum {
  // Verify that PROCNUMBER_CHARS and MAX_BACKENDS stay in sync.
  // Unfortunately I don't know how to express that in a way suitable for a
  // static assert.
  if (Math.trunc(ceil(log10(MAX_BACKENDS))) !== PROCNUMBER_CHARS) {
    elog(19, $c, 1411, 'test_relpath')?.("mismatch between MAX_BACKENDS and PROCNUMBER_CHARS");
  }
  let rpath = RelPathStr.alloc();
  // verify that the max-length relpath is generated ok
  setPlain(rpath, GetRelationPath(OID_MAX, OID_MAX, OID_MAX, (MAX_BACKENDS - 1) >>> 0, INIT_FORKNUM), 72);
  if (strlen(rpath.str) !== REL_PATH_STR_MAXLEN) {
    elog(19, $c, 1418, 'test_relpath')?.("maximum length relpath is if length %zu instead of %zu", strlen(rpath.str), 71);
  }
  return 0;
}

/**
 * Simple test to verify NLS support, particularly that the PRI* macros work.
 *
 * A secondary objective is to verify that <inttypes.h>'s values for the
 * PRI* macros match what our snprintf.c code will do.  Therefore, we run
 * the ereport() calls even when we know that translation will not happen.
 */
let pg_finfo_test_translation$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_translation(): Pg_finfo_record {
  return pg_finfo_test_translation$my_finfo;
}

export function test_translation(fcinfo: FunctionCallInfoBaseData): Datum {
  elog(18, $c, 1473, 'test_translation')?.("NLS is not enabled");
  ereport(18, $c, 1476, 'test_translation')?.(errmsg("translated PRId64 = %ld", 424242424242n));
  ereport(18, $c, 1478, 'test_translation')?.(errmsg("translated PRId32 = %d", -1234));
  ereport(18, $c, 1480, 'test_translation')?.(errmsg("translated PRIdMAX = %ld", -123456789012));
  ereport(18, $c, 1482, 'test_translation')?.(errmsg("translated PRIdPTR = %ld", -9999));
  ereport(18, $c, 1485, 'test_translation')?.(errmsg("translated PRIu64 = %lu", 424242424242n));
  ereport(18, $c, 1487, 'test_translation')?.(errmsg("translated PRIu32 = %u", 4294966062));
  ereport(18, $c, 1489, 'test_translation')?.(errmsg("translated PRIuMAX = %lu", 123456789012));
  ereport(18, $c, 1491, 'test_translation')?.(errmsg("translated PRIuPTR = %lu", 9999));
  ereport(18, $c, 1494, 'test_translation')?.(errmsg("translated PRIx64 = %lx", 424242424242n));
  ereport(18, $c, 1496, 'test_translation')?.(errmsg("translated PRIx32 = %x", 4294966062));
  ereport(18, $c, 1498, 'test_translation')?.(errmsg("translated PRIxMAX = %lx", 123456789012));
  ereport(18, $c, 1500, 'test_translation')?.(errmsg("translated PRIxPTR = %lx", 9999));
  ereport(18, $c, 1503, 'test_translation')?.(errmsg("translated PRIX64 = %lX", 424242424242n));
  ereport(18, $c, 1505, 'test_translation')?.(errmsg("translated PRIX32 = %X", 4294966062));
  ereport(18, $c, 1507, 'test_translation')?.(errmsg("translated PRIXMAX = %lX", 123456789012));
  ereport(18, $c, 1509, 'test_translation')?.(errmsg("translated PRIXPTR = %lX", 9999));
  return 0;
}

/** Verify that pg_ticks_to_ns behaves correct, including overflow */
let pg_finfo_test_instr_time$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_instr_time(): Pg_finfo_record {
  return pg_finfo_test_instr_time$my_finfo;
}

export function test_instr_time(fcinfo: FunctionCallInfoBaseData): Datum {
  let max_err: bigint = 0n;
  // The ns-to-ticks-to-ns roundtrip may lose precision due to integer
  // truncation in the fixed-point conversion. The maximum error depends on
  // ticks_per_ns_scaled relative to the shift factor.
  max_err = BigInt.asIntN(64, BigInt.asUintN(64, (ticks_per_ns_scaled >> 14n) + 1n));
  const test_ns = [0n, 1000n, 1000000000000000n];
  const t = new instr_time();
  for (let i: number = 0; i < 3; i++) {
    let result: bigint = 0n;
    t.ticks = 0n;
    t.ticks = BigInt.asIntN(64, t.ticks + pg_ns_to_ticks(test_ns[i]));
    result = pg_ticks_to_ns(t.ticks);
    if (result < BigInt.asIntN(64, test_ns[i] - max_err) || result > test_ns[i]) {
      throw elog(21, $c, 1540, 'test_instr_time')("INSTR_TIME_GET_NANOSEC(t) yielded %ld, expected %ld (max_err %ld) in file \"%s\" line %u", result, test_ns[i], max_err, "src/test/regress/regress.c", 1544);
    }
  }
  return BoolGetDatum(true);
}

/**
 * test_pglz_compress
 *
 * Compress the input using pglz_compress().  Only the "always" strategy is
 * currently supported.
 *
 * Returns the compressed data, or NULL if compression fails.
 */
let pg_finfo_test_pglz_compress$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_pglz_compress(): Pg_finfo_record {
  return pg_finfo_test_pglz_compress$my_finfo;
}

export function test_pglz_compress(fcinfo: FunctionCallInfoBaseData): Datum {
  const input: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const source: Ptr = VARDATA_ANY(input);
  const slen: number = VARSIZE_ANY_EXHDR(input) | 0;
  const maxout: number = slen + 4;
  let result: Ptr = null;
  let clen: number = 0;
  result = palloc(maxout + VARHDRSZ);
  clen = pglz_compress(source, slen, VARDATA(result), PGLZ_strategy_always);
  if (clen < 0) {
    fcinfo.isnull = true;
    return 0;
  }
  SET_VARSIZE(result, clen + VARHDRSZ);
  return result ?? 0;
}

/**
 * test_pglz_decompress
 *
 * Decompress the input using pglz_decompress().
 *
 * The second argument is the expected uncompressed data size.  The third
 * argument is here for the check_complete flag.
 *
 * Returns the decompressed data, or raises an error if decompression fails.
 */
let pg_finfo_test_pglz_decompress$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_pglz_decompress(): Pg_finfo_record {
  return pg_finfo_test_pglz_decompress$my_finfo;
}

export function test_pglz_decompress(fcinfo: FunctionCallInfoBaseData): Datum {
  const input: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[0].value));
  const rawsize: number = DatumGetInt32(fcinfo.args[1].value);
  const check_complete: boolean = DatumGetBool(fcinfo.args[2].value);
  const source: Ptr = VARDATA_ANY(input);
  const slen: number = VARSIZE_ANY_EXHDR(input) | 0;
  let result: Ptr = null;
  let dlen: number = 0;
  if (rawsize < 0) {
    throw elog(21, $c, 1602, 'test_pglz_decompress')("rawsize must not be negative");
  }
  result = palloc(rawsize + VARHDRSZ);
  dlen = pglz_decompress(source, slen, VARDATA(result), rawsize, check_complete);
  if (dlen < 0) {
    throw elog(21, $c, 1609, 'test_pglz_decompress')("pglz_decompress failed");
  }
  SET_VARSIZE(result, dlen + VARHDRSZ);
  return result ?? 0;
}

export function test_case_mapping(locale: pg_locale_struct): void {
  let n: number = 0;
  n = pg_strlower(null, 0, $("AbC"), 3, locale);
  if (n !== 3) {
    throw elog(21, $c, 1623, 'test_case_mapping')("pg_strlower() size probe returned %zu, expected 3", n);
  }
  const buf = newBytes(32);
  n = pg_strlower(buf, 4, $("AbC"), 3, locale);
  if (n !== 3 || strcmp(buf, $("abc")) !== 0) {
    throw elog(21, $c, 1626, 'test_case_mapping')("pg_strlower() produced \"%s\"", buf);
  }
  n = pg_strupper(null, 0, $("AbC"), 3, locale);
  if (n !== 3) {
    throw elog(21, $c, 1630, 'test_case_mapping')("pg_strupper() size probe returned %zu, expected 3", n);
  }
  n = pg_strupper(buf, 4, $("AbC"), 3, locale);
  if (n !== 3 || strcmp(buf, $("ABC")) !== 0) {
    throw elog(21, $c, 1633, 'test_case_mapping')("pg_strupper() produced \"%s\"", buf);
  }
  n = pg_strfold(buf, 4, $("AbC"), 3, locale);
  if (n !== 3 || strcmp(buf, $("abc")) !== 0) {
    throw elog(21, $c, 1637, 'test_case_mapping')("pg_strfold() produced \"%s\"", buf);
  }
  buf.$m.i8[buf.$o] = 0 /* \x0 */;
  n = pg_strtitle(buf, 32, $("hello-world"), 11, locale);
  if (n !== 11) {
    throw elog(21, $c, 1642, 'test_case_mapping')("pg_strtitle() returned %zu, expected 11", n);
  }
  if (locale.ctype_is_c && strcmp(buf, $("Hello-World")) !== 0) {
    throw elog(21, $c, 1644, 'test_case_mapping')("pg_strtitle() produced \"%s\"", buf);
  }
}

export function test_collate(locale: pg_locale_struct): void {
  let n: number = 0;
  if (pg_strcoll($("abc"), $("abc"), locale) !== 0 || pg_strncoll($("abc"), 3, $("abc"), 3, locale) !== 0 || pg_strcoll($(""), $(""), locale) !== 0) {
    throw elog(21, $c, 1659, 'test_collate')("equal strings did not compare equal");
  }
  const pfx = newBytes(8);
  if (locale.collate_is_c) {
    if (locale.collate !== null) {
      throw elog(21, $c, 1664, 'test_collate')("collate_is_c but collate methods are set");
    }
    if (pg_strcoll($("abc"), $("abd"), locale) >= 0 || pg_strcoll($("abd"), $("abc"), locale) <= 0 || pg_strncoll($("ab"), 2, $("abc"), 3, locale) >= 0 || pg_strncoll($("abc"), 3, $("ab"), 2, locale) <= 0 || pg_strncoll($("xyz"), 3, $("abc"), 2, locale) <= 0) {
      throw elog(21, $c, 1670, 'test_collate')("C-locale comparison result is wrong");
    }
    if (!pg_strxfrm_enabled(locale)) {
      throw elog(21, $c, 1673, 'test_collate')("pg_strxfrm_enabled() is false for C locale");
    }
    n = pg_strnxfrm(null, 0, $("abc"), 3, locale);
    if (n !== 3) {
      throw elog(21, $c, 1676, 'test_collate')("pg_strnxfrm() size probe returned %zu, expected 3", n);
    }
    const buf = newBytes(32);
    n = pg_strnxfrm(buf, 4, $("abc"), 3, locale);
    if (n !== 3 || strcmp(buf, $("abc")) !== 0) {
      throw elog(21, $c, 1679, 'test_collate')("pg_strnxfrm() produced \"%s\"", buf);
    }
    n = pg_strxfrm(buf, $("abc"), 4, locale);
    if (n !== 3 || strcmp(buf, $("abc")) !== 0) {
      throw elog(21, $c, 1682, 'test_collate')("pg_strxfrm() produced \"%s\"", buf);
    }
    n = pg_strnxfrm(buf, 3, $("abc"), 3, locale);
    if (n !== 3) {
      throw elog(21, $c, 1685, 'test_collate')("pg_strnxfrm() destsize==srclen returned %zu", n);
    }
    n = pg_strnxfrm(buf, 2, $("abc"), 3, locale);
    if (n !== 3) {
      throw elog(21, $c, 1688, 'test_collate')("pg_strnxfrm() short dest returned %zu", n);
    }
    if (!pg_strxfrm_prefix_enabled(locale)) {
      throw elog(21, $c, 1691, 'test_collate')("pg_strxfrm_prefix_enabled() is false for C locale");
    }
    n = pg_strnxfrm_prefix(null, 0, $("abcdef"), 6, locale);
    if (n !== 0) {
      throw elog(21, $c, 1694, 'test_collate')("pg_strnxfrm_prefix() destsize 0 returned %zu", n);
    }
    n = pg_strnxfrm_prefix(pfx, 2, $("abcdef"), 6, locale);
    if (n !== 2 || memcmp(pfx, $("ab"), 2) !== 0) {
      throw elog(21, $c, 1697, 'test_collate')("pg_strnxfrm_prefix() produced a wrong prefix");
    }
    n = pg_strnxfrm_prefix(pfx, 8, $("abc"), 3, locale);
    if (n !== 3 || memcmp(pfx, $("abc"), 3) !== 0) {
      throw elog(21, $c, 1700, 'test_collate')("pg_strnxfrm_prefix() destsize>=srclen produced a wrong result");
    }
    n = pg_strxfrm_prefix(pfx, $("abcdef"), 2, locale);
    if (n !== 2 || memcmp(pfx, $("ab"), 2) !== 0) {
      throw elog(21, $c, 1703, 'test_collate')("pg_strxfrm_prefix() produced a wrong prefix");
    }
    const x2 = newBytes(8);
    const x1 = newBytes(8);
    if (pg_strxfrm(x1, $("abc"), 8, locale) >= 8 || pg_strxfrm(x2, $("abd"), 8, locale) >= 8 || strcmp(x1, x2) < 0 !== pg_strcoll($("abc"), $("abd"), locale) < 0) {
      throw elog(21, $c, 1708, 'test_collate')("pg_strxfrm() disagrees with pg_strcoll()");
    }
  } else {
    let tmp: Ptr = null;
    if (locale.collate === null) {
      throw elog(21, $c, 1715, 'test_collate')("collate methods missing for non-C locale");
    }
    n = pg_strnxfrm(null, 0, $("abc"), 3, locale);
    tmp = palloc(n + 1);
    if (pg_strnxfrm(tmp, n + 1, $("abc"), 3, locale) > n) {
      throw elog(21, $c, 1720, 'test_collate')("pg_strnxfrm() grew on the second call");
    }
    pfree(tmp);
    if (pg_strxfrm_prefix_enabled(locale) && pg_strnxfrm_prefix(pfx, 8, $("abc"), 3, locale) > 8) {
      throw elog(21, $c, 1725, 'test_collate')("pg_strnxfrm_prefix() exceeded destsize");
    }
  }
}

/** Test pg_locale.h APIs directly, to cover cases not easily reachable by SQL. */
let pg_finfo_test_pg_locale_apis$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_pg_locale_apis(): Pg_finfo_record {
  return pg_finfo_test_pg_locale_apis$my_finfo;
}

export function test_pg_locale_apis(fcinfo: FunctionCallInfoBaseData): Datum {
  let locale: pg_locale_struct = null;
  locale = pg_newlocale_from_collation(DatumGetObjectId(fcinfo.args[0].value));
  if (locale === null) {
    throw elog(21, $c, 1740, 'test_pg_locale_apis')("pg_newlocale_from_collation() returned NULL");
  }
  test_collate(locale);
  test_case_mapping(locale);
  return 0;
}
