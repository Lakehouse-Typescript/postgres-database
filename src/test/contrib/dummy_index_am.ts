// dummy_index_am.c
//   Index AM template main file.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/test/modules/dummy_index_am/dummy_index_am.c
import { add_bool_reloption, add_enum_reloption, add_int_reloption, add_real_reloption, add_reloption_kind, add_string_reloption, add_ternary_reloption, build_reloptions } from '../../backend/access/common/reloptions.ts';
import { RelationGetIndexScan } from '../../backend/access/index/genam.ts';
import { errmsg } from '../../backend/utils/error/elog.ts';
import { IndexAmRoutine } from '../../include/access/amapi.ts';
import { IndexBuildResult } from '../../include/access/genam.ts';
import { RELOPT_TYPE_BOOL, RELOPT_TYPE_ENUM, RELOPT_TYPE_INT, RELOPT_TYPE_REAL, RELOPT_TYPE_STRING, RELOPT_TYPE_TERNARY, relopt_enum_elt_def, relopt_parse_elt } from '../../include/access/reloptions.ts';
import { VACUUM_OPTION_NO_PARALLEL } from '../../include/commands/vacuum.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { T_IndexAmRoutine } from '../../include/nodes/nodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock } from '../../include/storage/lockdefs.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, charArray, elemAt, firstOf, struct, structArray } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import type { IndexBulkDeleteCallback, IndexBulkDeleteResult, IndexUniqueCheck, IndexVacuumInfo } from '../../include/access/genam.ts';
import type { relopt_kind } from '../../include/access/reloptions.ts';
import type { IndexScanDescData } from '../../include/access/relscan.ts';
import type { ScanKeyData } from '../../include/access/skey.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { IndexInfo } from '../../include/nodes/execnodes.ts';
import type { Cost, Selectivity } from '../../include/nodes/nodes.ts';
import type { IndexPath, PlannerInfo } from '../../include/nodes/pathnodes.ts';
import type { pg_ternary } from '../../include/postgres.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ItemPointerData } from '../../include/storage/itemptr.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const DUMMY_AM_ENUM_ONE: number = 0;
export const DUMMY_AM_ENUM_TWO: number = 1;

export type DummyAmEnum = number;

/** Dummy index options */
export class DummyIndexOptions extends Struct {
  /** varlena header (do not touch directly!) */
  vl_len_: number = 0;
  option_int: number = 0;
  option_real: number = 0;
  option_bool: boolean = false;
  option_ternary_1: pg_ternary = 0;
  option_enum: number = 0;
  option_string_val_offset: number = 0;
  option_string_null_offset: number = 0;
  $copy(s: any): void { this.vl_len_ = s.vl_len_; this.option_int = s.option_int; this.option_real = s.option_real; this.option_bool = s.option_bool; this.option_ternary_1 = s.option_ternary_1; this.option_enum = s.option_enum; this.option_string_val_offset = s.option_string_val_offset; this.option_string_null_offset = s.option_string_null_offset; }
  $clear(): void { this.vl_len_ = 0; this.option_int = 0; this.option_real = 0; this.option_bool = false; this.option_ternary_1 = 0; this.option_enum = 0; this.option_string_val_offset = 0; this.option_string_null_offset = 0; }
  static at(p: DummyIndexOptions, i: number): DummyIndexOptions { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["vl_len_", 0, "i32", 0], ["option_int", 4, "i32", 0], ["option_real", 8, "f64", 0], ["option_bool", 16, "bool", 0], ["option_ternary_1", 20, "e32", 0], ["option_enum", 24, "e32", 0], ["option_string_val_offset", 28, "i32", 0], ["option_string_null_offset", 32, "i32", 0]];
}

/** For error reports. */
const $c = 'dummy_index_am.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// parse table for fillRelOptions
export const di_relopt_tab: relopt_parse_elt[] = allocArray(relopt_parse_elt, 8);

// Kind of relation options for dummy index
export let di_relopt_kind: relopt_kind = 0;
export function set_di_relopt_kind(v: relopt_kind): relopt_kind { return (di_relopt_kind = v); }

// Dummy index options
// varlena header (do not touch directly!)
export const dummyAmEnumValues: relopt_enum_elt_def[] = structArray(relopt_enum_elt_def, 3, [{ string_val: $("one"), symbol_val: DUMMY_AM_ENUM_ONE }, { string_val: $("two"), symbol_val: DUMMY_AM_ENUM_TWO }, { string_val: null }]);

// list terminator

/** Handler for index AM */
let pg_finfo_dihandler$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_dihandler(): Pg_finfo_record {
  return pg_finfo_dihandler$my_finfo;
}

/** Validation function for string relation options. */
export function validate_string_option(value: Ptr): void {
  ereport(18, $c, 65, 'validate_string_option')?.(errmsg("new option value for string parameter %s", value ? value : $("NULL")));
}

/**
 * This function creates a full set of relation option types,
 * with various patterns.
 */
export function create_reloptions_table(): void {
  let i: number = 0;
  di_relopt_kind = add_reloption_kind();
  add_int_reloption(di_relopt_kind, $("option_int"), $("Integer option for dummy_index_am"), 10, -10, 100, AccessExclusiveLock);
  di_relopt_tab[i].optname = $("option_int");
  di_relopt_tab[i].opttype = RELOPT_TYPE_INT;
  di_relopt_tab[i].offset = 4 /* option_int */;
  i++;
  add_real_reloption(di_relopt_kind, $("option_real"), $("Real option for dummy_index_am"), 3.1415, -10, 100, AccessExclusiveLock);
  di_relopt_tab[i].optname = $("option_real");
  di_relopt_tab[i].opttype = RELOPT_TYPE_REAL;
  di_relopt_tab[i].offset = 8 /* option_real */;
  i++;
  add_bool_reloption(di_relopt_kind, $("option_bool"), $("Boolean option for dummy_index_am"), true, AccessExclusiveLock);
  di_relopt_tab[i].optname = $("option_bool");
  di_relopt_tab[i].opttype = RELOPT_TYPE_BOOL;
  di_relopt_tab[i].offset = 16 /* option_bool */;
  i++;
  add_ternary_reloption(di_relopt_kind, $("option_ternary_1"), $("One ternary option for dummy_index_am"), AccessExclusiveLock);
  di_relopt_tab[i].optname = $("option_ternary_1");
  di_relopt_tab[i].opttype = RELOPT_TYPE_TERNARY;
  di_relopt_tab[i].offset = 20 /* option_ternary_1 */;
  i++;
  add_enum_reloption(di_relopt_kind, $("option_enum"), $("Enum option for dummy_index_am"), firstOf(dummyAmEnumValues), DUMMY_AM_ENUM_ONE, $("Valid values are \"one\" and \"two\"."), AccessExclusiveLock);
  di_relopt_tab[i].optname = $("option_enum");
  di_relopt_tab[i].opttype = RELOPT_TYPE_ENUM;
  di_relopt_tab[i].offset = 24 /* option_enum */;
  i++;
  add_string_reloption(di_relopt_kind, $("option_string_val"), $("String option for dummy_index_am with non-NULL default"), $("DefaultValue"), validate_string_option, AccessExclusiveLock);
  di_relopt_tab[i].optname = $("option_string_val");
  di_relopt_tab[i].opttype = RELOPT_TYPE_STRING;
  di_relopt_tab[i].offset = 28 /* option_string_val_offset */;
  i++;
  // String option for dummy_index_am with NULL default, and without
  // description.
  add_string_reloption(di_relopt_kind, $("option_string_null"), null, null, validate_string_option, AccessExclusiveLock);
  // description
  di_relopt_tab[i].optname = $("option_string_null");
  di_relopt_tab[i].opttype = RELOPT_TYPE_STRING;
  di_relopt_tab[i].offset = 32 /* option_string_null_offset */;
  i++;
}

/** Build a new index. */
export function dibuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  result = new IndexBuildResult();
  // let's pretend that no tuples were scanned
  result.heap_tuples = 0;
  // and no index tuples were created (that is true)
  result.index_tuples = 0;
  return result;
}

/** Build an empty index for the initialization fork. */
export function dibuildempty(index: RelationData): void {
  // No need to build an init fork for a dummy index
}

/** Insert new tuple to index AM. */
export function diinsert(index: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, ht_ctid: ItemPointerData, heapRel: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  // nothing to do
  return false;
}

/** Bulk deletion of all index entries pointing to a set of table tuples. */
export function dibulkdelete(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  // There is nothing to delete.  Return NULL as there is nothing to pass to
  // amvacuumcleanup.
  return null;
}

/** Post-VACUUM cleanup for index AM. */
export function divacuumcleanup(info: IndexVacuumInfo, stats: IndexBulkDeleteResult): IndexBulkDeleteResult {
  // Index has not been modified, so returning NULL is fine
  return null;
}

/** Estimate cost of index AM. */
export function dicostestimate(root: PlannerInfo, path: IndexPath, loop_count: number, indexStartupCost: Arr<Cost>, indexTotalCost: Arr<Cost>, indexSelectivity: Arr<Selectivity>, indexCorrelation: Arr<number>, indexPages: Arr<number>): void {
  // Tell planner to never use this index!
  indexStartupCost[0] = 10000000000;
  indexTotalCost[0] = 10000000000;
  // Do not care about the rest
  indexSelectivity[0] = 1;
  indexCorrelation[0] = 0;
  indexPages[0] = 1;
}

/**
 * Parse relation options for index AM, returning a DummyIndexOptions
 * structure filled with option values.
 */
export function dioptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, di_relopt_kind, DummyIndexOptions.$size, firstOf(di_relopt_tab), 8);
}

/** Validator for index AM. */
export function divalidate(opclassoid: Oid): boolean {
  // Index is dummy so we are happy with any opclass
  return true;
}

/** Begin scan of index AM. */
export function dibeginscan(r: RelationData, nkeys: number, norderbys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  // Let's pretend we are doing something
  scan = RelationGetIndexScan(r, nkeys, norderbys);
  return scan;
}

/** Rescan of index AM. */
export function direscan(scan: IndexScanDescData, scankey: ScanKeyData, nscankeys: number, orderbys: ScanKeyData, norderbys: number): void {
  // nothing to do
}

/** End scan of index AM. */
export function diendscan(scan: IndexScanDescData): void {
  // nothing to do
}

/**
 * Index AM handler function: returns IndexAmRoutine with access method
 * parameters and callbacks.
 */
let dihandler$amroutine: IndexAmRoutine = struct(IndexAmRoutine, { type: T_IndexAmRoutine, amstrategies: 0, amsupport: 1, amcanorder: false, amcanorderbyop: false, amcanhash: false, amconsistentequality: false, amconsistentordering: false, amcanbackward: false, amcanunique: false, amcanmulticol: false, amoptionalkey: false, amsearcharray: false, amsearchnulls: false, amstorage: false, amclusterable: false, ampredlocks: false, amcanparallel: false, amcanbuildparallel: false, amcaninclude: false, amusemaintenanceworkmem: false, amsummarizing: false, amparallelvacuumoptions: VACUUM_OPTION_NO_PARALLEL, amkeytype: InvalidOid, ambuild: dibuild, ambuildempty: dibuildempty, aminsert: diinsert, ambulkdelete: dibulkdelete, amvacuumcleanup: divacuumcleanup, amcanreturn: null, amcostestimate: dicostestimate, amgettreeheight: null, amoptions: dioptions, amproperty: null, ambuildphasename: null, amvalidate: divalidate, ambeginscan: dibeginscan, amrescan: direscan, amgettuple: null, amgetbitmap: null, amendscan: diendscan, ammarkpos: null, amrestrpos: null, amestimateparallelscan: null, aminitparallelscan: null, amparallelrescan: null });

export function dihandler(fcinfo: FunctionCallInfoBaseData): Datum {
  return dihandler$amroutine ?? 0;
}

export function _PG_init(): void {
  create_reloptions_table();
}
