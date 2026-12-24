// relation_stats.c
//
//   PostgreSQL relation statistics manipulation
//
// Code supporting the direct import of relation statistics, similar to
// what is done by the ANALYZE command.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//       src/backend/statistics/relation_stats.c
import { heap_freetuple, heap_modify_tuple_by_cols } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { RecoveryInProgress } from '../access/transam/xlog.ts';
import { CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { RangeVarCallbackForStats, stats_check_required_arg, stats_fill_fcinfo_from_arg_pairs } from './stat_utils.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { get_namespace_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_relallfrozen, Anum_pg_class_relallvisible, Anum_pg_class_relpages, Anum_pg_class_reltuples, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FLOAT4OID, INT4OID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { StatsArgInfo } from '../../include/statistics/stat_utils.ts';
import { RowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { $, Arr, Datum, Ptr, assignAs, firstOf, isinf, newArray, padArray, scalarBox, structArray, typed } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetFloat4, DatumGetPointer, DatumGetUInt32, Float4GetDatum, ObjectIdGetDatum, UInt32GetDatum, callInfo } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export type relation_stats_argnum = number;
export const RELSCHEMA_ARG: number = 0;
export const RELNAME_ARG: number = 1;
export const RELPAGES_ARG: number = 2;
export const RELTUPLES_ARG: number = 3;
export const RELALLVISIBLE_ARG: number = 4;
export const RELALLFROZEN_ARG: number = 5;
export const NUM_RELATION_STATS_ARGS: number = 6;

/** For error reports. */
const $c = 'relation_stats.c';

// Positional argument numbers, names, and types for
// relation_statistics_update().
export const relarginfo: StatsArgInfo[] = structArray(StatsArgInfo, 7, [{ argname: $("schemaname"), argtype: TEXTOID }, { argname: $("relname"), argtype: TEXTOID }, { argname: $("relpages"), argtype: INT4OID }, { argname: $("reltuples"), argtype: FLOAT4OID }, { argname: $("relallvisible"), argtype: INT4OID }, { argname: $("relallfrozen"), argtype: INT4OID }, { argname: null }]);

/** Internal function for modifying statistics for a relation. */
export function relation_statistics_update(fcinfo: FunctionCallInfoBaseData): boolean {
  let nspname: Ptr = null;
  let relname: Ptr = null;
  let reloid: Oid = 0;
  const locked_table = scalarBox("u32", InvalidOid);
  stats_check_required_arg(fcinfo, firstOf(relarginfo), RELSCHEMA_ARG);
  stats_check_required_arg(fcinfo, firstOf(relarginfo), RELNAME_ARG);
  nspname = text_to_cstring(DatumGetPointer(fcinfo.args[RELSCHEMA_ARG].value));
  relname = text_to_cstring(DatumGetPointer(fcinfo.args[RELNAME_ARG].value));
  if (RecoveryInProgress()) {
    throw ereport(21, $c, 84, 'relation_statistics_update')(errcode(325), errmsg("recovery is in progress"), errhint("Statistics cannot be modified during recovery."));
  }
  reloid = RangeVarGetRelidExtended(makeRangeVar(nspname, relname, -1), ShareUpdateExclusiveLock, 0, RangeVarCallbackForStats, typed(locked_table, "u32"));
  return relation_statistics_update_internal(reloid, fcinfo);
}

/** Workhorse function for relation_statistics_update. */
export function relation_statistics_update_internal(reloid: Oid, fcinfo: FunctionCallInfoBaseData): boolean {
  let relpages: BlockNumber = 0;
  let update_relpages: boolean = false;
  let reltuples: number = Math.fround(0);
  let update_reltuples: boolean = false;
  let relallvisible: BlockNumber = 0;
  let update_relallvisible: boolean = false;
  let relallfrozen: BlockNumber = 0;
  let update_relallfrozen: boolean = false;
  let crel: RelationData = null;
  let ctup: HeapTupleData = null;
  let pgcform: FormData_pg_class = null;
  let nreplaces: number = 0;
  let result: boolean = true;
  if (!fcinfo.args[RELPAGES_ARG].isnull) {
    relpages = DatumGetUInt32(fcinfo.args[RELPAGES_ARG].value);
    update_relpages = true;
  }
  if (!fcinfo.args[RELTUPLES_ARG].isnull) {
    reltuples = DatumGetFloat4(fcinfo.args[RELTUPLES_ARG].value);
    if (Number.isNaN(reltuples) || isinf(reltuples) !== 0) {
      ereport(19, $c, 130, 'relation_statistics_update_internal')?.(errcode(50856066), errmsg("argument \"%s\" must be a finite value", "reltuples"));
      result = false;
    } else if (reltuples < -1) {
      ereport(19, $c, 137, 'relation_statistics_update_internal')?.(errcode(50856066), errmsg("argument \"%s\" must not be less than -1.0", "reltuples"));
      result = false;
    } else {
      update_reltuples = true;
    }
  }
  if (!fcinfo.args[RELALLVISIBLE_ARG].isnull) {
    relallvisible = DatumGetUInt32(fcinfo.args[RELALLVISIBLE_ARG].value);
    update_relallvisible = true;
  }
  if (!fcinfo.args[RELALLFROZEN_ARG].isnull) {
    relallfrozen = DatumGetUInt32(fcinfo.args[RELALLFROZEN_ARG].value);
    update_relallfrozen = true;
  }
  // Take RowExclusiveLock on pg_class, consistent with
  // vac_update_relstats().
  crel = table_open(RelationRelationId, RowExclusiveLock);
  ctup = SearchSysCache1(RELOID, ObjectIdGetDatum(reloid));
  if (ctup === null) {
    throw elog(21, $c, 166, 'relation_statistics_update_internal')("pg_class entry for relid %u not found", reloid);
  }
  pgcform = FormData_pg_class.of(GETSTRUCT(ctup));
  const values = padArray(newArray<Datum>(4, 0), [0]);
  const replaces = padArray(new Int32Array(4), [0]);
  if (update_relpages && relpages !== pgcform.relpages >>> 0) {
    replaces[nreplaces] = Anum_pg_class_relpages;
    values[nreplaces] = UInt32GetDatum(relpages);
    nreplaces++;
  }
  if (update_reltuples && reltuples !== pgcform.reltuples) {
    replaces[nreplaces] = Anum_pg_class_reltuples;
    values[nreplaces] = Float4GetDatum(reltuples);
    nreplaces++;
  }
  if (update_relallvisible && relallvisible !== pgcform.relallvisible >>> 0) {
    replaces[nreplaces] = Anum_pg_class_relallvisible;
    values[nreplaces] = UInt32GetDatum(relallvisible);
    nreplaces++;
  }
  if (update_relallfrozen && relallfrozen !== pgcform.relallfrozen >>> 0) {
    replaces[nreplaces] = Anum_pg_class_relallfrozen;
    values[nreplaces] = UInt32GetDatum(relallfrozen);
    nreplaces++;
  }
  if (nreplaces > 0) {
    const tupdesc: TupleDescData = crel.rd_att;
    let newtup: HeapTupleData = null;
    const nulls = padArray(newArray(4, false), [false]);
    newtup = heap_modify_tuple_by_cols(ctup, tupdesc, nreplaces, replaces, values, nulls);
    CatalogTupleUpdate(crel, newtup.t_self, newtup);
    heap_freetuple(newtup);
  }
  ReleaseSysCache(ctup);
  // release the lock, consistent with vac_update_relstats()
  table_close(crel, RowExclusiveLock);
  CommandCounterIncrement();
  return result;
}

/**
 * Clear statistics for a given pg_class entry; that is, set back to initial
 * stats for a newly-created table.
 */
export function pg_clear_relation_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const newfcinfo: FunctionCallInfoBaseData = callInfo(6);
  newfcinfo.flinfo = null;
  newfcinfo.context = null;
  newfcinfo.resultinfo = null;
  newfcinfo.fncollation = 0;
  newfcinfo.isnull = false;
  newfcinfo.nargs = 6;
  newfcinfo.args[0].value = fcinfo.args[0].value;
  newfcinfo.args[0].isnull = fcinfo.args[0].isnull;
  newfcinfo.args[1].value = fcinfo.args[1].value;
  newfcinfo.args[1].isnull = fcinfo.args[1].isnull;
  newfcinfo.args[2].value = UInt32GetDatum(0);
  newfcinfo.args[2].isnull = false;
  newfcinfo.args[3].value = Float4GetDatum(Math.fround(-1));
  newfcinfo.args[3].isnull = false;
  newfcinfo.args[4].value = UInt32GetDatum(0);
  newfcinfo.args[4].isnull = false;
  newfcinfo.args[5].value = UInt32GetDatum(0);
  newfcinfo.args[5].isnull = false;
  relation_statistics_update(newfcinfo);
  return 0;
}

export function pg_restore_relation_stats(fcinfo: FunctionCallInfoBaseData): Datum {
  const positional_fcinfo: FunctionCallInfoBaseData = callInfo(6);
  let result: boolean = true;
  positional_fcinfo.flinfo = null;
  positional_fcinfo.context = null;
  positional_fcinfo.resultinfo = null;
  positional_fcinfo.fncollation = 0;
  positional_fcinfo.isnull = false;
  positional_fcinfo.nargs = NUM_RELATION_STATS_ARGS;
  if (!stats_fill_fcinfo_from_arg_pairs(fcinfo, positional_fcinfo, firstOf(relarginfo))) {
    result = false;
  }
  if (!relation_statistics_update(positional_fcinfo)) {
    result = false;
  }
  return BoolGetDatum(result);
}

/**
 * Import relation statistics from NullableDatum inputs for all statistical
 * values.
 *
 * For now, the 'version' argument is ignored. In the future it can be used
 * to interpret older statistics properly.
 */
export function import_relation_statistics(rel: RelationData, version: NullableDatum, relpages: NullableDatum, reltuples: NullableDatum, relallvisible: NullableDatum, relallfrozen: NullableDatum): boolean {
  const newfcinfo: FunctionCallInfoBaseData = callInfo(6);
  newfcinfo.flinfo = null;
  newfcinfo.context = null;
  newfcinfo.resultinfo = null;
  newfcinfo.fncollation = 0;
  newfcinfo.isnull = false;
  newfcinfo.nargs = NUM_RELATION_STATS_ARGS;
  newfcinfo.args[RELSCHEMA_ARG].value = cstring_to_text(get_namespace_name(rel.rd_rel.relnamespace)) ?? 0;
  newfcinfo.args[RELSCHEMA_ARG].isnull = false;
  newfcinfo.args[RELNAME_ARG].value = cstring_to_text(rel.rd_rel.relname.data) ?? 0;
  newfcinfo.args[RELNAME_ARG].isnull = false;
  assignAs(NullableDatum, newfcinfo.args[RELPAGES_ARG], relpages);
  assignAs(NullableDatum, newfcinfo.args[RELTUPLES_ARG], reltuples);
  assignAs(NullableDatum, newfcinfo.args[RELALLVISIBLE_ARG], relallvisible);
  assignAs(NullableDatum, newfcinfo.args[RELALLFROZEN_ARG], relallfrozen);
  return relation_statistics_update_internal(rel.rd_id, newfcinfo);
}
