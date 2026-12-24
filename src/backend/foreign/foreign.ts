// foreign.c
//     support for foreign-data wrappers, servers and user mappings.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//     src/backend/foreign/foreign.c
import { untransformRelOptions } from '../access/common/reloptions.ts';
import { pathkeys_contained_in, pathkeys_count_contained_in } from '../optimizer/path/pathkeys.ts';
import { restrict_nonsystem_relation_kind } from '../tcop/postgres.ts';
import { cstring_to_text, getClosestMatch, initClosestMatch, text_to_cstring, updateClosestMatch } from '../utils/adt/varlena.ts';
import { GetSysCacheOid, ReleaseSysCache, SearchSysCache1, SearchSysCache2, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { OidFunctionCall0Coll, OidFunctionCall3Coll, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { InitMaterializedSRF } from '../utils/fmgr/funcapi.ts';
import { GetUserNameFromId } from '../utils/init/miscinit.ts';
import { CacheMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { tuplestore_putvalues } from '../utils/sort/tuplestore.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { Anum_pg_attribute_attfdwoptions } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_foreign_data_wrapper } from '../../include/catalog/pg_foreign_data_wrapper.ts';
import { Anum_pg_foreign_data_wrapper_fdwoptions } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { FormData_pg_foreign_server } from '../../include/catalog/pg_foreign_server.ts';
import { Anum_pg_foreign_server_srvoptions, Anum_pg_foreign_server_srvtype, Anum_pg_foreign_server_srvversion, ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { FormData_pg_foreign_table } from '../../include/catalog/pg_foreign_table.ts';
import { Anum_pg_foreign_table_ftoptions } from '../../include/catalog/pg_foreign_table_d.ts';
import { FormData_pg_user_mapping } from '../../include/catalog/pg_user_mapping.ts';
import { Anum_pg_user_mapping_umoptions, UserMappingRelationId } from '../../include/catalog/pg_user_mapping_d.ts';
import { ATTNUM, FOREIGNDATAWRAPPERNAME, FOREIGNDATAWRAPPEROID, FOREIGNSERVERNAME, FOREIGNSERVEROID, FOREIGNTABLEREL, USERMAPPINGUSERSERVER } from '../../include/catalog/syscache_ids.ts';
import { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import { FDW_MISSING_OK, FSV_MISSING_OK, ForeignDataWrapper, ForeignServer, ForeignTable, UserMapping } from '../../include/foreign/foreign.ts';
import { MAT_SRF_USE_EXPECTED_DESC } from '../../include/funcapi.ts';
import { T_FdwRoutine, T_ForeignPath, T_HashJoin, T_HashPath, T_MergeJoin, T_MergePath, T_NestLoop, T_NestPath } from '../../include/nodes/nodes.ts';
import { FDW_IMPORT_SCHEMA_ALL, FDW_IMPORT_SCHEMA_EXCEPT, FDW_IMPORT_SCHEMA_LIMIT_TO } from '../../include/nodes/parsenodes.ts';
import { HashPath, MergePath, NestPath, RELOPT_JOINREL, RELOPT_OTHER_JOINREL } from '../../include/nodes/pathnodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { ClosestMatchState } from '../../include/utils/varlena.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, copyAs, elemAt, firstOf, makeNode, newArray, sizeof, structArray } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, DatumGetObjectId, DatumGetPointer, Int16GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { DefElem, ImportForeignSchemaStmt } from '../../include/nodes/parsenodes.ts';
import type { ForeignPath, JoinPath, Path, RelOptInfo } from '../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** Describes the valid options for postgresql FDW, server, and user mapping. */
export class ConnectionOption extends Struct {
  optname: Ptr = null;
  /** Oid of catalog in which option may appear */
  optcontext: Oid = 0;
  $copy(s: any): void { this.optname = s.optname; this.optcontext = s.optcontext; }
  $clear(): void { this.optname = null; this.optcontext = 0; }
  static at(p: ConnectionOption, i: number): ConnectionOption { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["optname", 0, "ptr", 0], ["optcontext", 8, "u32", 0]];
}

/** For error reports. */
const $c = 'foreign.c';

/** GetForeignDataWrapper -  look up the foreign-data wrapper by OID. */
export function GetForeignDataWrapper(fdwid: Oid): ForeignDataWrapper {
  return GetForeignDataWrapperExtended(fdwid, 0);
}

/**
 * GetForeignDataWrapperExtended -  look up the foreign-data wrapper
 * by OID. If flags uses FDW_MISSING_OK, return NULL if the object cannot
 * be found instead of raising an error.
 */
export function GetForeignDataWrapperExtended(fdwid: Oid, flags: number): ForeignDataWrapper {
  let fdwform: FormData_pg_foreign_data_wrapper = null;
  let fdw: ForeignDataWrapper = null;
  let datum: Datum = 0;
  let tp: HeapTupleData = null;
  const isnull = [false];
  tp = SearchSysCache1(FOREIGNDATAWRAPPEROID, ObjectIdGetDatum(fdwid));
  if (tp === null) {
    if ((flags & FDW_MISSING_OK) === 0) {
      throw elog(21, $c, 64, 'GetForeignDataWrapperExtended')("cache lookup failed for foreign-data wrapper %u", fdwid);
    }
    return null;
  }
  fdwform = FormData_pg_foreign_data_wrapper.of(GETSTRUCT(tp));
  fdw = new ForeignDataWrapper();
  fdw.fdwid = fdwid;
  fdw.owner = fdwform.fdwowner;
  fdw.fdwname = pstrdup(fdwform.fdwname.data);
  fdw.fdwhandler = fdwform.fdwhandler;
  fdw.fdwvalidator = fdwform.fdwvalidator;
  fdw.fdwconnection = fdwform.fdwconnection;
  // Extract the fdwoptions
  datum = SysCacheGetAttr(FOREIGNDATAWRAPPEROID, tp, Anum_pg_foreign_data_wrapper_fdwoptions, isnull);
  if (isnull[0]) {
    fdw.options = null;
  } else {
    fdw.options = untransformRelOptions(datum);
  }
  ReleaseSysCache(tp);
  return fdw;
}

/**
 * GetForeignDataWrapperByName - look up the foreign-data wrapper
 * definition by name.
 */
export function GetForeignDataWrapperByName(fdwname: Ptr, missing_ok: boolean): ForeignDataWrapper {
  const fdwId: Oid = get_foreign_data_wrapper_oid(fdwname, missing_ok);
  if (fdwId === 0) {
    return null;
  }
  return GetForeignDataWrapper(fdwId);
}

/** GetForeignServer - look up the foreign server definition. */
export function GetForeignServer(serverid: Oid): ForeignServer {
  return GetForeignServerExtended(serverid, 0);
}

/**
 * GetForeignServerExtended - look up the foreign server definition. If
 * flags uses FSV_MISSING_OK, return NULL if the object cannot be found
 * instead of raising an error.
 */
export function GetForeignServerExtended(serverid: Oid, flags: number): ForeignServer {
  let serverform: FormData_pg_foreign_server = null;
  let server: ForeignServer = null;
  let tp: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  tp = SearchSysCache1(FOREIGNSERVEROID, ObjectIdGetDatum(serverid));
  if (tp === null) {
    if ((flags & FSV_MISSING_OK) === 0) {
      throw elog(21, $c, 139, 'GetForeignServerExtended')("cache lookup failed for foreign server %u", serverid);
    }
    return null;
  }
  serverform = FormData_pg_foreign_server.of(GETSTRUCT(tp));
  server = new ForeignServer();
  server.serverid = serverid;
  server.servername = pstrdup(serverform.srvname.data);
  server.owner = serverform.srvowner;
  server.fdwid = serverform.srvfdw;
  // Extract server type
  datum = SysCacheGetAttr(FOREIGNSERVEROID, tp, Anum_pg_foreign_server_srvtype, isnull);
  server.servertype = isnull[0] ? null : text_to_cstring(DatumGetPointer(datum));
  // Extract server version
  datum = SysCacheGetAttr(FOREIGNSERVEROID, tp, Anum_pg_foreign_server_srvversion, isnull);
  server.serverversion = isnull[0] ? null : text_to_cstring(DatumGetPointer(datum));
  // Extract the srvoptions
  datum = SysCacheGetAttr(FOREIGNSERVEROID, tp, Anum_pg_foreign_server_srvoptions, isnull);
  if (isnull[0]) {
    server.options = null;
  } else {
    server.options = untransformRelOptions(datum);
  }
  ReleaseSysCache(tp);
  return server;
}

/** GetForeignServerByName - look up the foreign server definition by name. */
export function GetForeignServerByName(srvname: Ptr, missing_ok: boolean): ForeignServer {
  const serverid: Oid = get_foreign_server_oid(srvname, missing_ok);
  if (serverid === 0) {
    return null;
  }
  return GetForeignServer(serverid);
}

/**
 * Retrieve connection string from server's FDW.
 *
 * NB: leaks into CurrentMemoryContext.
 */
export function ForeignServerConnectionString(userid: Oid, server: ForeignServer): Ptr {
  let fdw: ForeignDataWrapper = null;
  let connection_datum: Datum = 0;
  fdw = GetForeignDataWrapper(server.fdwid);
  if (fdw.fdwconnection === 0) {
    throw ereport(21, $c, 210, 'ForeignServerConnectionString')(errcode(1088), errmsg("foreign-data wrapper \"%s\" does not support subscription connections", fdw.fdwname), errdetail("Foreign-data wrapper must be defined with CONNECTION specified."));
  }
  connection_datum = OidFunctionCall3Coll(fdw.fdwconnection, 0, ObjectIdGetDatum(userid), ObjectIdGetDatum(server.serverid), 0);
  return text_to_cstring(pg_detoast_datum_packed(DatumGetPointer(connection_datum)));
}

/**
 * GetUserMapping - look up the user mapping.
 *
 * If no mapping is found for the supplied user, we also look for
 * PUBLIC mappings (userid == InvalidOid).
 */
export function GetUserMapping(userid: Oid, serverid: Oid): UserMapping {
  return GetUserMappingExtended(userid, serverid, ERROR);
}

/**
 * Like GetUserMapping(), but allows caller to specify an elevel. If elevel is
 * less than ERROR, returns NULL if the user mapping doesn't exist.
 */
export function GetUserMappingExtended(userid: Oid, serverid: Oid, elevel: number): UserMapping {
  let datum: Datum = 0;
  let tp: HeapTupleData = null;
  const isnull = [false];
  let um: UserMapping = null;
  tp = SearchSysCache2(USERMAPPINGUSERSERVER, ObjectIdGetDatum(userid), ObjectIdGetDatum(serverid));
  if (tp === null) {
    // Not found for the specific user -- try PUBLIC
    tp = SearchSysCache2(USERMAPPINGUSERSERVER, ObjectIdGetDatum(InvalidOid), ObjectIdGetDatum(serverid));
  }
  if (tp === null) {
    const server: ForeignServer = GetForeignServer(serverid);
    ereport(elevel, $c, 265, 'GetUserMappingExtended')?.(errcode(67137668), errmsg("user mapping not found for user \"%s\", server \"%s\"", userid !== 0 ? GetUserNameFromId(userid, false) : $("public"), server.servername));
    return null;
  }
  um = new UserMapping();
  um.umid = FormData_pg_user_mapping.of(GETSTRUCT(tp)).oid;
  um.userid = userid;
  um.serverid = serverid;
  // Extract the umoptions
  datum = SysCacheGetAttr(USERMAPPINGUSERSERVER, tp, Anum_pg_user_mapping_umoptions, isnull);
  if (isnull[0]) {
    um.options = null;
  } else {
    um.options = untransformRelOptions(datum);
  }
  ReleaseSysCache(tp);
  return um;
}

/** GetForeignTable - look up the foreign table definition by relation oid. */
export function GetForeignTable(relid: Oid): ForeignTable {
  let tableform: FormData_pg_foreign_table = null;
  let ft: ForeignTable = null;
  let tp: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  tp = SearchSysCache1(FOREIGNTABLEREL, ObjectIdGetDatum(relid));
  if (tp === null) {
    throw elog(21, $c, 308, 'GetForeignTable')("cache lookup failed for foreign table %u", relid);
  }
  tableform = FormData_pg_foreign_table.of(GETSTRUCT(tp));
  ft = new ForeignTable();
  ft.relid = relid;
  ft.serverid = tableform.ftserver;
  // Extract the ftoptions
  datum = SysCacheGetAttr(FOREIGNTABLEREL, tp, Anum_pg_foreign_table_ftoptions, isnull);
  if (isnull[0]) {
    ft.options = null;
  } else {
    ft.options = untransformRelOptions(datum);
  }
  ReleaseSysCache(tp);
  return ft;
}

/**
 * GetForeignColumnOptions - Get attfdwoptions of given relation/attnum
 * as list of DefElem.
 */
export function GetForeignColumnOptions(relid: Oid, attnum: AttrNumber): List {
  let options: List = null;
  let tp: HeapTupleData = null;
  let datum: Datum = 0;
  const isnull = [false];
  tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(relid), Int16GetDatum(attnum));
  if (tp === null) {
    throw elog(21, $c, 347, 'GetForeignColumnOptions')("cache lookup failed for attribute %d of relation %u", attnum, relid);
  }
  datum = SysCacheGetAttr(ATTNUM, tp, Anum_pg_attribute_attfdwoptions, isnull);
  if (isnull[0]) {
    options = null;
  } else {
    options = untransformRelOptions(datum);
  }
  ReleaseSysCache(tp);
  return options;
}

/**
 * GetFdwRoutine - call the specified foreign-data wrapper handler routine
 * to get its FdwRoutine struct.
 */
export function GetFdwRoutine(fdwhandler: Oid): FdwRoutine {
  let datum: Datum = 0;
  let routine: FdwRoutine = null;
  // Check if the access to foreign tables is restricted
  if ((restrict_nonsystem_relation_kind & 0x2) !== 0) {
    // there must not be built-in FDW handler
    throw ereport(21, $c, 378, 'GetFdwRoutine')(errcode(325), errmsg("access to non-system foreign table is restricted"));
  }
  datum = OidFunctionCall0Coll(fdwhandler, 0);
  routine = DatumGetPointer(datum);
  if (routine === null || (routine as any as Node).type !== T_FdwRoutine) {
    throw elog(21, $c, 387, 'GetFdwRoutine')("foreign-data wrapper handler function %u did not return an FdwRoutine struct", fdwhandler);
  }
  return routine;
}

/**
 * GetForeignServerIdByRelId - look up the foreign server
 * for the given foreign table, and return its OID.
 */
export function GetForeignServerIdByRelId(relid: Oid): Oid {
  let tp: HeapTupleData = null;
  let tableform: FormData_pg_foreign_table = null;
  let serverid: Oid = 0;
  tp = SearchSysCache1(FOREIGNTABLEREL, ObjectIdGetDatum(relid));
  if (tp === null) {
    throw elog(21, $c, 407, 'GetForeignServerIdByRelId')("cache lookup failed for foreign table %u", relid);
  }
  tableform = FormData_pg_foreign_table.of(GETSTRUCT(tp));
  serverid = tableform.ftserver;
  ReleaseSysCache(tp);
  return serverid;
}

/**
 * GetFdwRoutineByServerId - look up the handler of the foreign-data wrapper
 * for the given foreign server, and retrieve its FdwRoutine struct.
 */
export function GetFdwRoutineByServerId(serverid: Oid): FdwRoutine {
  let tp: HeapTupleData = null;
  let fdwform: FormData_pg_foreign_data_wrapper = null;
  let serverform: FormData_pg_foreign_server = null;
  let fdwid: Oid = 0;
  let fdwhandler: Oid = 0;
  // Get foreign-data wrapper OID for the server.
  tp = SearchSysCache1(FOREIGNSERVEROID, ObjectIdGetDatum(serverid));
  if (tp === null) {
    throw elog(21, $c, 432, 'GetFdwRoutineByServerId')("cache lookup failed for foreign server %u", serverid);
  }
  serverform = FormData_pg_foreign_server.of(GETSTRUCT(tp));
  fdwid = serverform.srvfdw;
  ReleaseSysCache(tp);
  // Get handler function OID for the FDW.
  tp = SearchSysCache1(FOREIGNDATAWRAPPEROID, ObjectIdGetDatum(fdwid));
  if (tp === null) {
    throw elog(21, $c, 440, 'GetFdwRoutineByServerId')("cache lookup failed for foreign-data wrapper %u", fdwid);
  }
  fdwform = FormData_pg_foreign_data_wrapper.of(GETSTRUCT(tp));
  fdwhandler = fdwform.fdwhandler;
  // Complain if FDW has been set to NO HANDLER.
  if (fdwhandler === 0) {
    throw ereport(21, $c, 446, 'GetFdwRoutineByServerId')(errcode(325), errmsg("foreign-data wrapper \"%s\" has no handler", fdwform.fdwname.data));
  }
  ReleaseSysCache(tp);
  // And finally, call the handler function.
  return GetFdwRoutine(fdwhandler);
}

/**
 * GetFdwRoutineByRelId - look up the handler of the foreign-data wrapper
 * for the given foreign table, and retrieve its FdwRoutine struct.
 */
export function GetFdwRoutineByRelId(relid: Oid): FdwRoutine {
  let serverid: Oid = 0;
  // Get server OID for the foreign table.
  serverid = GetForeignServerIdByRelId(relid);
  // Now retrieve server's FdwRoutine struct.
  return GetFdwRoutineByServerId(serverid);
}

/**
 * GetFdwRoutineForRelation - look up the handler of the foreign-data wrapper
 * for the given foreign table, and retrieve its FdwRoutine struct.
 *
 * This function is preferred over GetFdwRoutineByRelId because it caches
 * the data in the relcache entry, saving a number of catalog lookups.
 *
 * If makecopy is true then the returned data is freshly palloc'd in the
 * caller's memory context.  Otherwise, it's a pointer to the relcache data,
 * which will be lost in any relcache reset --- so don't rely on it long.
 */
export function GetFdwRoutineForRelation(relation: RelationData, makecopy: boolean): FdwRoutine {
  let fdwroutine: FdwRoutine = null;
  let cfdwroutine: FdwRoutine = null;
  if (relation.rd_fdwroutine === null) {
    // Get the info by consulting the catalogs and the FDW code
    fdwroutine = GetFdwRoutineByRelId(relation.rd_id);
    // Save the data for later reuse in CacheMemoryContext
    cfdwroutine = new FdwRoutine();
    cfdwroutine.$set(fdwroutine);
    relation.rd_fdwroutine = cfdwroutine;
    // Give back the locally palloc'd copy regardless of makecopy
    return fdwroutine;
  }
  // We have valid cached data --- does the caller want a copy?
  if (makecopy) {
    fdwroutine = new FdwRoutine();
    fdwroutine.$set(relation.rd_fdwroutine);
    return fdwroutine;
  }
  // Only a short-lived reference is needed, so just hand back cached copy
  return relation.rd_fdwroutine;
}

/**
 * IsImportableForeignTable - filter table names for IMPORT FOREIGN SCHEMA
 *
 * Returns true if given table name should be imported according to the
 * statement's import filter options.
 */
export function IsImportableForeignTable(tablename: Ptr, stmt: ImportForeignSchemaStmt): boolean {
  let lc: ListCell = null;
  switch (stmt.list_type) {
    case FDW_IMPORT_SCHEMA_ALL:
      return true;
    case FDW_IMPORT_SCHEMA_LIMIT_TO:
      for (let lc__state = { l: stmt.table_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const rv: RangeVar = lc.ptr_value;
        if (strcmp(tablename, rv.relname) === 0) {
          return true;
        }
      }
      return false;
    case FDW_IMPORT_SCHEMA_EXCEPT:
      for (let lc__state = { l: stmt.table_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const rv: RangeVar = lc.ptr_value;
        if (strcmp(tablename, rv.relname) === 0) {
          return false;
        }
      }
      return true;
  }
  return false; // shouldn't get here
}

/**
 * pg_options_to_table - Convert options array to name/value table
 *
 * This is useful to provide details for information_schema and pg_dump.
 */
export function pg_options_to_table(fcinfo: FunctionCallInfoBaseData): Datum {
  const array: Datum = fcinfo.args[0].value;
  let cell: ListCell = null;
  let options: List = null;
  let rsinfo: ReturnSetInfo = null;
  options = untransformRelOptions(array);
  rsinfo = fcinfo.resultinfo as any as ReturnSetInfo;
  // prepare the result set
  InitMaterializedSRF(fcinfo, MAT_SRF_USE_EXPECTED_DESC);
  for (let cell__state = { l: options, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const def: DefElem = cell.ptr_value;
    const values = newArray<Datum>(2, 0);
    values[0] = cstring_to_text(def.defname) ?? 0;
    const nulls = newArray(2, false);
    nulls[0] = false;
    if (def.arg) {
      values[1] = cstring_to_text((def.arg as any as String).sval) ?? 0;
      nulls[1] = false;
    } else {
      values[1] = 0;
      nulls[1] = true;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}

// Describes the valid options for postgresql FDW, server, and user mapping.
// Oid of catalog in which option may appear
// Copied from fe-connect.c PQconninfoOptions.
//
// The list is small - don't bother with bsearch if it stays so.
export const libpq_conninfo_options: ConnectionOption[] = structArray(ConnectionOption, 16, [{ optname: $("authtype"), optcontext: ForeignServerRelationId }, { optname: $("service"), optcontext: ForeignServerRelationId }, { optname: $("user"), optcontext: UserMappingRelationId }, { optname: $("password"), optcontext: UserMappingRelationId }, { optname: $("connect_timeout"), optcontext: ForeignServerRelationId }, { optname: $("dbname"), optcontext: ForeignServerRelationId }, { optname: $("host"), optcontext: ForeignServerRelationId }, { optname: $("hostaddr"), optcontext: ForeignServerRelationId }, { optname: $("port"), optcontext: ForeignServerRelationId }, { optname: $("tty"), optcontext: ForeignServerRelationId }, { optname: $("options"), optcontext: ForeignServerRelationId }, { optname: $("requiressl"), optcontext: ForeignServerRelationId }, { optname: $("sslmode"), optcontext: ForeignServerRelationId }, { optname: $("gsslib"), optcontext: ForeignServerRelationId }, { optname: $("gssdelegation"), optcontext: ForeignServerRelationId }, { optname: null, optcontext: InvalidOid }]);

/**
 * Check if the provided option is one of libpq conninfo options.
 * context is the Oid of the catalog the option came from, or 0 if we
 * don't care.
 */
export function is_conninfo_option(option: Ptr, context: Oid): boolean {
  let opt: ConnectionOption = null;
  for (opt = firstOf(libpq_conninfo_options); opt.optname; opt = ConnectionOption.at(opt, 1)) {
    if (context === opt.optcontext && strcmp(opt.optname, option) === 0) {
      return true;
    }
  }
  return false;
}

/**
 * Validate the generic option given to SERVER or USER MAPPING.
 * Raise an ERROR if the option or its value is considered invalid.
 *
 * Valid server options are all libpq conninfo options except
 * user and password -- these may only appear in USER MAPPING options.
 *
 * Caution: this function is deprecated, and is now meant only for testing
 * purposes, because the list of options it knows about doesn't necessarily
 * square with those known to whichever libpq instance you might be using.
 * Inquire of libpq itself, instead.
 */
export function postgresql_fdw_validator(fcinfo: FunctionCallInfoBaseData): Datum {
  const options_list: List = untransformRelOptions(fcinfo.args[0].value);
  const catalog: Oid = DatumGetObjectId(fcinfo.args[1].value);
  let cell: ListCell = null;
  for (let cell__state = { l: options_list, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const def: DefElem = cell.ptr_value;
    if (!is_conninfo_option(def.defname, catalog)) {
      let opt: ConnectionOption = null;
      let closest_match: Ptr = null;
      let has_valid_options: boolean = false;
      const match_state = new ClosestMatchState();
      // Unknown option specified, complain about it. Provide a hint
      // with a valid option that looks similar, if there is one.
      initClosestMatch(match_state, def.defname, 4);
      for (opt = firstOf(libpq_conninfo_options); opt.optname; opt = ConnectionOption.at(opt, 1)) {
        if (catalog === opt.optcontext) {
          has_valid_options = true;
          updateClosestMatch(match_state, opt.optname);
        }
      }
      closest_match = getClosestMatch(match_state);
      throw ereport(21, $c, 702, 'postgresql_fdw_validator')(errcode(16801924), errmsg("invalid option \"%s\"", def.defname), has_valid_options ? closest_match ? errhint("Perhaps you meant the option \"%s\".", closest_match) : 0 : errhint("There are no valid options in this context."));
      return BoolGetDatum(false);
    }
  }
  return BoolGetDatum(true);
}

/**
 * get_foreign_data_wrapper_oid - given a FDW name, look up the OID
 *
 * If missing_ok is false, throw an error if name not found.  If true, just
 * return InvalidOid.
 */
export function get_foreign_data_wrapper_oid(fdwname: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(FOREIGNDATAWRAPPERNAME, 1, CStringGetDatum(fdwname), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 733, 'get_foreign_data_wrapper_oid')(errcode(67137668), errmsg("foreign-data wrapper \"%s\" does not exist", fdwname));
  }
  return oid;
}

/**
 * get_foreign_server_oid - given a server name, look up the OID
 *
 * If missing_ok is false, throw an error if name not found.  If true, just
 * return InvalidOid.
 */
export function get_foreign_server_oid(servername: Ptr, missing_ok: boolean): Oid {
  let oid: Oid = 0;
  oid = GetSysCacheOid(FOREIGNSERVERNAME, 1, CStringGetDatum(servername), 0, 0, 0);
  if (oid === 0 && !missing_ok) {
    throw ereport(21, $c, 755, 'get_foreign_server_oid')(errcode(67137668), errmsg("server \"%s\" does not exist", servername));
  }
  return oid;
}

/**
 * Get a copy of an existing local path for a given join relation.
 *
 * This function is usually helpful to obtain an alternate local path for EPQ
 * checks.
 *
 * Right now, this function only supports unparameterized foreign joins, so we
 * only search for unparameterized path in the given list of paths. Since we
 * are searching for a path which can be used to construct an alternative local
 * plan for a foreign join, we look for only MergeJoin, HashJoin or NestLoop
 * paths.
 *
 * If the inner or outer subpath of the chosen path is a ForeignScan, we
 * replace it with its outer subpath.  For this reason, and also because the
 * planner might free the original path later, the path returned by this
 * function is a shallow copy of the original.  There's no need to copy
 * the substructure, so we don't.
 *
 * Since the plan created using this path will presumably only be used to
 * execute EPQ checks, efficiency of the path is not a concern. But since the
 * path list in RelOptInfo is anyway sorted by total cost we are likely to
 * choose the most efficient path, which is all for the best.
 */
export function GetExistingLocalJoinPath(joinrel: RelOptInfo): Path {
  let lc: ListCell = null;
  for (let lc__state = { l: joinrel.pathlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const path: Path = lc.ptr_value;
    let joinpath: JoinPath = null;
    // Skip parameterized paths.
    if (path.param_info !== null) {
      continue;
    }
    switch (path.pathtype) {
      case T_HashJoin:
        {
          const hash_path: HashPath = makeNode(HashPath, T_HashPath);
          copyAs(hash_path, "obj", path, "obj", sizeof(HashPath));
          joinpath = hash_path;
        }
        break;
      case T_NestLoop:
        {
          const nest_path: NestPath = makeNode(NestPath, T_NestPath);
          copyAs(nest_path, "obj", path, "obj", sizeof(NestPath));
          joinpath = nest_path;
        }
        break;
      case T_MergeJoin:
        {
          const merge_path: MergePath = makeNode(MergePath, T_MergePath);
          copyAs(merge_path, "obj", path, "obj", sizeof(MergePath));
          joinpath = merge_path;
        }
        break;
      default:
        // Just skip anything else. We don't know if corresponding
        // plan would build the output row from whole-row references
        // of base relations and execute the EPQ checks.
        break;
    }
    // This path isn't good for us, check next.
    if (joinpath === null) {
      continue;
    }
    // If either inner or outer path is a ForeignPath corresponding to a
    // pushed down join, replace it with the fdw_outerpath, so that we
    // maintain path for EPQ checks built entirely of local join
    // strategies.
    if ((joinpath.outerjoinpath as any as Node).type === T_ForeignPath) {
      let foreign_path: ForeignPath = null;
      foreign_path = joinpath.outerjoinpath as any as ForeignPath;
      if (foreign_path.parent.reloptkind === RELOPT_JOINREL || foreign_path.parent.reloptkind === RELOPT_OTHER_JOINREL) {
        joinpath.outerjoinpath = foreign_path.fdw_outerpath;
        if (joinpath.pathtype === T_MergeJoin) {
          const merge_path: MergePath = joinpath as any as MergePath;
          // If the new outer path is already well enough ordered
          // for the mergejoin, we can skip doing an explicit sort.
          if (merge_path.outersortkeys !== null && pathkeys_count_contained_in(merge_path.outersortkeys, joinpath.outerjoinpath.pathkeys, merge_path.outer_presorted_keys$)) {
            merge_path.outersortkeys = null;
          }
        }
      }
    }
    if ((joinpath.innerjoinpath as any as Node).type === T_ForeignPath) {
      let foreign_path: ForeignPath = null;
      foreign_path = joinpath.innerjoinpath as any as ForeignPath;
      if (foreign_path.parent.reloptkind === RELOPT_JOINREL || foreign_path.parent.reloptkind === RELOPT_OTHER_JOINREL) {
        joinpath.innerjoinpath = foreign_path.fdw_outerpath;
        if (joinpath.pathtype === T_MergeJoin) {
          const merge_path: MergePath = joinpath as any as MergePath;
          // If the new inner path is already well enough ordered
          // for the mergejoin, we can skip doing an explicit sort.
          if (merge_path.innersortkeys !== null && pathkeys_contained_in(merge_path.innersortkeys, joinpath.innerjoinpath.pathkeys)) {
            merge_path.innersortkeys = null;
          }
        }
      }
    }
    return joinpath;
  }
  return null;
}
