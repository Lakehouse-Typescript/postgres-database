// foreigncmds.c
//   foreign-data wrapper/server creation/manipulation commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/commands/foreigncmds.c
import { heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { untransformRelOptions } from '../access/common/reloptions.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex } from '../catalog/catalog.ts';
import { performDeletion } from '../catalog/dependency.ts';
import { CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { LookupCreationNamespace, NameListToString } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress } from '../catalog/objectaddress.ts';
import { checkMembershipInCurrentExtension, deleteDependencyRecordsForClass, recordDependencyOn, recordDependencyOnCurrentExtension } from '../catalog/pg_depend.ts';
import { changeDependencyOnOwner, recordDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { defGetString, errorConflictingDefElem } from './define.ts';
import { GetFdwRoutine, GetForeignDataWrapper, GetForeignDataWrapperByName, GetForeignServerByName, IsImportableForeignTable, get_foreign_server_oid } from '../foreign/foreign.ts';
import { lappend, list_delete_cell } from '../nodes/list.ts';
import { LookupFuncName } from '../parser/parse_func.ts';
import { None_Receiver } from '../tcop/dest.ts';
import { pg_parse_query } from '../tcop/postgres.ts';
import { ProcessUtility } from '../tcop/utility.ts';
import { aclnewowner, check_can_set_role, get_rolespec_oid } from '../utils/adt/acl.ts';
import { accumArrayResult, construct_empty_array, makeArrayResult } from '../utils/adt/arrayfuncs.ts';
import { namein } from '../utils/adt/name.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { get_func_rettype } from '../utils/cache/lsyscache.ts';
import { GetSysCacheOid, SearchSysCacheCopy, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errcontext_msg, errhint, errmsg, error_context_stack, errposition, geterrposition, internalerrposition, internalerrquery, set_error_context_stack } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, OidFunctionCall2Coll, pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { GetUserId, GetUserNameFromId } from '../utils/init/miscinit.ts';
import { superuser, superuser_arg } from '../utils/misc/superuser.ts';
import { CurrentMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { VARHDRSZ } from '../../include/c.ts';
import { DEPENDENCY_NORMAL } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_foreign_data_wrapper } from '../../include/catalog/pg_foreign_data_wrapper.ts';
import { Anum_pg_foreign_data_wrapper_fdwacl, Anum_pg_foreign_data_wrapper_fdwconnection, Anum_pg_foreign_data_wrapper_fdwhandler, Anum_pg_foreign_data_wrapper_fdwname, Anum_pg_foreign_data_wrapper_fdwoptions, Anum_pg_foreign_data_wrapper_fdwowner, Anum_pg_foreign_data_wrapper_fdwvalidator, Anum_pg_foreign_data_wrapper_oid, ForeignDataWrapperOidIndexId, ForeignDataWrapperRelationId } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { FormData_pg_foreign_server } from '../../include/catalog/pg_foreign_server.ts';
import { Anum_pg_foreign_server_oid, Anum_pg_foreign_server_srvacl, Anum_pg_foreign_server_srvfdw, Anum_pg_foreign_server_srvname, Anum_pg_foreign_server_srvoptions, Anum_pg_foreign_server_srvowner, Anum_pg_foreign_server_srvtype, Anum_pg_foreign_server_srvversion, ForeignServerOidIndexId, ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { Anum_pg_foreign_table_ftoptions, Anum_pg_foreign_table_ftrelid, Anum_pg_foreign_table_ftserver, ForeignTableRelationId } from '../../include/catalog/pg_foreign_table_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { FDW_HANDLEROID, INTERNALOID, OIDOID, TEXTARRAYOID, TEXTOID } from '../../include/catalog/pg_type_d.ts';
import { Anum_pg_user_mapping_oid, Anum_pg_user_mapping_umoptions, Anum_pg_user_mapping_umserver, Anum_pg_user_mapping_umuser, UserMappingOidIndexId, UserMappingRelationId } from '../../include/catalog/pg_user_mapping_d.ts';
import { FOREIGNDATAWRAPPERNAME, FOREIGNDATAWRAPPEROID, FOREIGNSERVERNAME, FOREIGNSERVEROID, USERMAPPINGOID, USERMAPPINGUSERSERVER } from '../../include/catalog/syscache_ids.ts';
import { CMD_UTILITY, T_CreateForeignTableStmt, T_PlannedStmt } from '../../include/nodes/nodes.ts';
import { ACL_USAGE, DEFELEM_ADD, DEFELEM_DROP, DEFELEM_SET, DEFELEM_UNSPEC, DROP_CASCADE, OBJECT_FDW, OBJECT_FOREIGN_SERVER, ROLESPEC_PUBLIC } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { PLAN_STMT_INTERNAL, PlannedStmt } from '../../include/nodes/plannodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { PROCESS_UTILITY_SUBCOMMAND } from '../../include/tcop/utility.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK, ACL_ID_PUBLIC } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { ErrorContextCallback } from '../../include/utils/elog.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, cloneAs, elemAt, fillAs, makeNode, newArray } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetPointer, ObjectIdGetDatum, SET_VARSIZE, VARDATA } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strchr, strcmp, strlen } from '../../runtime/libc.ts';
import { palloc } from '../../runtime/memory.ts';
import { pg_sprintf } from '../../runtime/printf.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { ForeignDataWrapper, ForeignServer } from '../../include/foreign/foreign.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterFdwStmt, AlterForeignServerStmt, AlterUserMappingStmt, CreateFdwStmt, CreateForeignServerStmt, CreateForeignTableStmt, CreateUserMappingStmt, DefElem, DropUserMappingStmt, ImportForeignSchemaStmt, RawStmt, RoleSpec } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { ArrayBuildState } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export class import_error_callback_arg extends Struct {
  tablename: Ptr = null;
  cmd: Ptr = null;
  $copy(s: any): void { this.tablename = s.tablename; this.cmd = s.cmd; }
  $clear(): void { this.tablename = null; this.cmd = null; }
  static at(p: import_error_callback_arg, i: number): import_error_callback_arg { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["tablename", 0, "ptr", 0], ["cmd", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'foreigncmds.c';

// Internal functions

/**
 * Convert a DefElem list to the text array format that is used in
 * pg_foreign_data_wrapper, pg_foreign_server, pg_user_mapping, and
 * pg_foreign_table.
 *
 * Returns the array in the form of a Datum, or PointerGetDatum(NULL)
 * if the list is empty.
 *
 * Note: The array is usually stored to database without further
 * processing, hence any validation should be done before this
 * conversion.
 */
export function optionListToArray(options: List): Datum {
  let astate: ArrayBuildState = null;
  let cell: ListCell = null;
  for (let cell__state = { l: options, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const def: DefElem = cell.ptr_value;
    let name: Ptr = null;
    let value: Ptr = null;
    let len: number = 0;
    let t: Ptr = null;
    name = def.defname;
    value = defGetString(def);
    // Insist that name not contain "=", else "a=b=c" is ambiguous
    if (strchr(name, 61 /* '=' */) !== null) {
      throw ereport(21, $c, 84, 'optionListToArray')(errcode(50856066), errmsg("invalid option name \"%s\": must not contain \"=\"", name));
    }
    len = VARHDRSZ + strlen(name) + 1 + strlen(value);
    // +1 leaves room for sprintf's trailing null
    t = palloc(len + 1);
    SET_VARSIZE(t, len);
    pg_sprintf(VARDATA(t), "%s=%s", name, value);
    astate = accumArrayResult(astate, t ?? 0, false, TEXTOID, CurrentMemoryContext);
  }
  if (astate) {
    return makeArrayResult(astate, CurrentMemoryContext);
  }
  return 0;
}

/**
 * Transform a list of DefElem into text array format.  This is substantially
 * the same thing as optionListToArray(), except we recognize SET/ADD/DROP
 * actions for modifying an existing list of options, which is passed in
 * Datum form as oldOptions.  Also, if fdwvalidator isn't InvalidOid
 * it specifies a validator function to call on the result.
 *
 * Returns the array in the form of a Datum, or PointerGetDatum(NULL)
 * if the list is empty.
 *
 * This is used by CREATE/ALTER of FOREIGN DATA WRAPPER/SERVER/USER MAPPING/
 * FOREIGN TABLE.
 */
export function transformGenericOptions(catalogId: Oid, oldOptions: Datum, options: List, fdwvalidator: Oid): Datum {
  let resultOptions: List = untransformRelOptions(oldOptions);
  let optcell: ListCell = null;
  let result: Datum = 0;
  for (let optcell__state = { l: options, i: 0 } as ForEachState; optcell__state.l !== null && optcell__state.i < optcell__state.l.length ? (optcell = ListCell.at(optcell__state.l.elements, optcell__state.i), 1) : (optcell = null, 0); optcell__state.i++) {
    const od: DefElem = optcell.ptr_value;
    let cell: ListCell = null;
    // Find the element in resultOptions.  We need this for validation in
    // all cases.
    for (let cell__state = { l: resultOptions, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const def: DefElem = cell.ptr_value;
      if (strcmp(def.defname, od.defname) === 0) {
        break;
      }
    }
    // It is possible to perform multiple SET/DROP actions on the same
    // option.  The standard permits this, as long as the options to be
    // added are unique.  Note that an unspecified action is taken to be
    // ADD.
    switch (od.defaction) {
      case DEFELEM_DROP:
        if (cell === null) {
          throw ereport(21, $c, 157, 'transformGenericOptions')(errcode(67137668), errmsg("option \"%s\" not found", od.defname));
        }
        resultOptions = list_delete_cell(resultOptions, cell);
        break;
      case DEFELEM_SET:
        if (cell === null) {
          throw ereport(21, $c, 166, 'transformGenericOptions')(errcode(67137668), errmsg("option \"%s\" not found", od.defname));
        }
        cell.ptr_value = od;
        break;
      case DEFELEM_ADD:
      case DEFELEM_UNSPEC:
        if (cell) {
          throw ereport(21, $c, 176, 'transformGenericOptions')(errcode(290948), errmsg("option \"%s\" provided more than once", od.defname));
        }
        resultOptions = lappend(resultOptions, od);
        break;
      default:
        throw elog(21, $c, 184, 'transformGenericOptions')("unrecognized action %d on option \"%s\"", od.defaction | 0, od.defname);
        break;
    }
  }
  result = optionListToArray(resultOptions);
  if (fdwvalidator !== 0) {
    let valarg: Datum = result;
    // Pass a null options list as an empty array, so that validators
    // don't have to be declared non-strict to handle the case.
    if (DatumGetPointer(valarg) === null) {
      valarg = construct_empty_array(25) ?? 0;
    }
    OidFunctionCall2Coll(fdwvalidator, 0, valarg, ObjectIdGetDatum(catalogId));
  }
  return result;
}

/**
 * Internal workhorse for changing a data wrapper's owner.
 *
 * Allow this only for superusers; also the new owner must be a
 * superuser.
 */
export function AlterForeignDataWrapperOwner_internal(rel: RelationData, tup: HeapTupleData, newOwnerId: Oid): void {
  let form: FormData_pg_foreign_data_wrapper = null;
  let newAcl: ArrayType = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  form = FormData_pg_foreign_data_wrapper.of(GETSTRUCT(tup));
  // Must be a superuser to change a FDW owner
  if (!superuser()) {
    throw ereport(21, $c, 230, 'AlterForeignDataWrapperOwner_internal')(errcode(16797828), errmsg("permission denied to change owner of foreign-data wrapper \"%s\"", form.fdwname.data), errhint("Must be superuser to change owner of a foreign-data wrapper."));
  }
  // New owner must also be a superuser
  if (!superuser_arg(newOwnerId)) {
    throw ereport(21, $c, 238, 'AlterForeignDataWrapperOwner_internal')(errcode(16797828), errmsg("permission denied to change owner of foreign-data wrapper \"%s\"", form.fdwname.data), errhint("The owner of a foreign-data wrapper must be a superuser."));
  }
  if (form.fdwowner !== newOwnerId) {
    const repl_null = newArray(8, false);
    fillAs(repl_null, "bool", 0, 8);
    const repl_repl = newArray(8, false);
    fillAs(repl_repl, "bool", 0, 8);
    repl_repl[Anum_pg_foreign_data_wrapper_fdwowner - 1] = true;
    const repl_val = newArray<Datum>(8, 0);
    repl_val[Anum_pg_foreign_data_wrapper_fdwowner - 1] = ObjectIdGetDatum(newOwnerId);
    aclDatum = heap_getattr(tup, Anum_pg_foreign_data_wrapper_fdwacl, rel.rd_att, isNull);
    // Null ACLs do not require changes
    if (!isNull[0]) {
      newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), form.fdwowner, newOwnerId);
      repl_repl[Anum_pg_foreign_data_wrapper_fdwacl - 1] = true;
      repl_val[Anum_pg_foreign_data_wrapper_fdwacl - 1] = newAcl ?? 0;
    }
    tup = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    // Update owner dependency reference
    changeDependencyOnOwner(ForeignDataWrapperRelationId, form.oid, newOwnerId);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(2328, form.oid, 0, 0, false);
  }
}

/**
 * Change foreign-data wrapper owner -- by name
 *
 * Note restrictions in the "_internal" function, above.
 */
export function AlterForeignDataWrapperOwner(name: Ptr, newOwnerId: Oid): ObjectAddress {
  let fdwId: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let form: FormData_pg_foreign_data_wrapper = null;
  rel = table_open(ForeignDataWrapperRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(FOREIGNDATAWRAPPERNAME, CStringGetDatum(name), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 300, 'AlterForeignDataWrapperOwner')(errcode(67137668), errmsg("foreign-data wrapper \"%s\" does not exist", name));
  }
  form = FormData_pg_foreign_data_wrapper.of(GETSTRUCT(tup));
  fdwId = form.oid;
  AlterForeignDataWrapperOwner_internal(rel, tup, newOwnerId);
  const address = new ObjectAddress();
  address.classId = 2328;
  address.objectId = fdwId;
  address.objectSubId = 0;
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

/**
 * Change foreign-data wrapper owner -- by OID
 *
 * Note restrictions in the "_internal" function, above.
 */
export function AlterForeignDataWrapperOwner_oid(fwdId: Oid, newOwnerId: Oid): void {
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  rel = table_open(ForeignDataWrapperRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(FOREIGNDATAWRAPPEROID, ObjectIdGetDatum(fwdId), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 334, 'AlterForeignDataWrapperOwner_oid')(errcode(67137668), errmsg("foreign-data wrapper with OID %u does not exist", fwdId));
  }
  AlterForeignDataWrapperOwner_internal(rel, tup, newOwnerId);
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

/** Internal workhorse for changing a foreign server's owner */
export function AlterForeignServerOwner_internal(rel: RelationData, tup: HeapTupleData, newOwnerId: Oid): void {
  let form: FormData_pg_foreign_server = null;
  let newAcl: ArrayType = null;
  let aclDatum: Datum = 0;
  const isNull = [false];
  form = FormData_pg_foreign_server.of(GETSTRUCT(tup));
  if (form.srvowner !== newOwnerId) {
    // Superusers can always do it
    if (!superuser()) {
      let srvId: Oid = 0;
      let aclresult: AclResult = 0;
      srvId = form.oid;
      // Must be owner
      if (!object_ownercheck(ForeignServerRelationId, srvId, GetUserId())) {
        aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_FOREIGN_SERVER, form.srvname.data);
      }
      // Must be able to become new owner
      check_can_set_role(GetUserId(), newOwnerId);
      // New owner must have USAGE privilege on foreign-data wrapper
      aclresult = object_aclcheck(ForeignDataWrapperRelationId, form.srvfdw, newOwnerId, 256n);
      if (aclresult !== ACLCHECK_OK) {
        const fdw: ForeignDataWrapper = GetForeignDataWrapper(form.srvfdw);
        aclcheck_error(aclresult, OBJECT_FDW, fdw.fdwname);
      }
    }
    const repl_null = newArray(8, false);
    fillAs(repl_null, "bool", 0, 8);
    const repl_repl = newArray(8, false);
    fillAs(repl_repl, "bool", 0, 8);
    repl_repl[Anum_pg_foreign_server_srvowner - 1] = true;
    const repl_val = newArray<Datum>(8, 0);
    repl_val[Anum_pg_foreign_server_srvowner - 1] = ObjectIdGetDatum(newOwnerId);
    aclDatum = heap_getattr(tup, Anum_pg_foreign_server_srvacl, rel.rd_att, isNull);
    // Null ACLs do not require changes
    if (!isNull[0]) {
      newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), form.srvowner, newOwnerId);
      repl_repl[Anum_pg_foreign_server_srvacl - 1] = true;
      repl_val[Anum_pg_foreign_server_srvacl - 1] = newAcl ?? 0;
    }
    tup = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(rel, tup.t_self, tup);
    // Update owner dependency reference
    changeDependencyOnOwner(ForeignServerRelationId, form.oid, newOwnerId);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1417, form.oid, 0, 0, false);
  }
}

/** Change foreign server owner -- by name */
export function AlterForeignServerOwner(name: Ptr, newOwnerId: Oid): ObjectAddress {
  let servOid: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let form: FormData_pg_foreign_server = null;
  rel = table_open(ForeignServerRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(FOREIGNSERVERNAME, CStringGetDatum(name), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 439, 'AlterForeignServerOwner')(errcode(67137668), errmsg("server \"%s\" does not exist", name));
  }
  form = FormData_pg_foreign_server.of(GETSTRUCT(tup));
  servOid = form.oid;
  AlterForeignServerOwner_internal(rel, tup, newOwnerId);
  const address = new ObjectAddress();
  address.classId = 1417;
  address.objectId = servOid;
  address.objectSubId = 0;
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

/** Change foreign server owner -- by OID */
export function AlterForeignServerOwner_oid(srvId: Oid, newOwnerId: Oid): void {
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  rel = table_open(ForeignServerRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(FOREIGNSERVEROID, ObjectIdGetDatum(srvId), 0, 0, 0);
  if (tup === null) {
    throw ereport(21, $c, 471, 'AlterForeignServerOwner_oid')(errcode(67137668), errmsg("foreign server with OID %u does not exist", srvId));
  }
  AlterForeignServerOwner_internal(rel, tup, newOwnerId);
  heap_freetuple(tup);
  table_close(rel, RowExclusiveLock);
}

/** Convert a handler function name passed from the parser to an Oid. */
export function lookup_fdw_handler_func(handler: DefElem): Oid {
  let handlerOid: Oid = 0;
  if (handler === null || handler.arg === null) {
    return InvalidOid;
  }
  // handlers have no arguments
  handlerOid = LookupFuncName(handler.arg as any as List, 0, null, false);
  // check that handler has correct return type
  if (get_func_rettype(handlerOid) !== FDW_HANDLEROID) {
    throw ereport(21, $c, 498, 'lookup_fdw_handler_func')(errcode(151027844), errmsg("function %s must return type %s", NameListToString(handler.arg as any as List), "fdw_handler"));
  }
  return handlerOid;
}

/** Convert a validator function name passed from the parser to an Oid. */
export function lookup_fdw_validator_func(validator: DefElem): Oid {
  if (validator === null || validator.arg === null) {
    return InvalidOid;
  }
  const funcargtypes = new Uint32Array(2);
  // validators take text[], oid
  funcargtypes[0] = TEXTARRAYOID;
  funcargtypes[1] = OIDOID;
  return LookupFuncName(validator.arg as any as List, 2, funcargtypes, false);
  // validator's return value is ignored, so we don't check the type
}

/** Convert a connection string function name passed from the parser to an Oid. */
export function lookup_fdw_connection_func(connection: DefElem): Oid {
  let connectionOid: Oid = 0;
  if (connection === null || connection.arg === null) {
    return InvalidOid;
  }
  const funcargtypes = new Uint32Array(3);
  // connection string functions take user oid, server oid
  funcargtypes[0] = OIDOID;
  funcargtypes[1] = OIDOID;
  funcargtypes[2] = INTERNALOID;
  connectionOid = LookupFuncName(connection.arg as any as List, 3, funcargtypes, false);
  // check that connection string function has correct return type
  if (get_func_rettype(connectionOid) !== TEXTOID) {
    throw ereport(21, $c, 546, 'lookup_fdw_connection_func')(errcode(151027844), errmsg("function %s must return type %s", NameListToString(connection.arg as any as List), "text"));
  }
  return connectionOid;
}

/** Process function options of CREATE/ALTER FDW */
export function parse_func_options(pstate: ParseState, func_options: List, handler_given: Arr<boolean>, fdwhandler: Arr<Oid>, validator_given: Arr<boolean>, fdwvalidator: Arr<Oid>, connection_given: Arr<boolean>, fdwconnection: Arr<Oid>): void {
  let cell: ListCell = null;
  handler_given[0] = false;
  validator_given[0] = false;
  connection_given[0] = false;
  // return InvalidOid if not given
  fdwhandler[0] = InvalidOid;
  fdwvalidator[0] = InvalidOid;
  fdwconnection[0] = InvalidOid;
  for (let cell__state = { l: func_options, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const def: DefElem = cell.ptr_value;
    if (strcmp(def.defname, $("handler")) === 0) {
      if (handler_given[0]) {
        errorConflictingDefElem(def, pstate);
      }
      handler_given[0] = true;
      fdwhandler[0] = lookup_fdw_handler_func(def);
    } else if (strcmp(def.defname, $("validator")) === 0) {
      if (validator_given[0]) {
        errorConflictingDefElem(def, pstate);
      }
      validator_given[0] = true;
      fdwvalidator[0] = lookup_fdw_validator_func(def);
    } else if (strcmp(def.defname, $("connection")) === 0) {
      if (connection_given[0]) {
        errorConflictingDefElem(def, pstate);
      }
      connection_given[0] = true;
      fdwconnection[0] = lookup_fdw_connection_func(def);
    } else {
      throw elog(21, $c, 599, 'parse_func_options')("option \"%s\" not recognized", def.defname);
    }
  }
}

/** Create a foreign-data wrapper */
export function CreateForeignDataWrapper(pstate: ParseState, stmt: CreateFdwStmt): ObjectAddress {
  let rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let fdwId: Oid = 0;
  const handler_given = [false];
  const validator_given = [false];
  const connection_given = [false];
  const fdwhandler = [0];
  const fdwvalidator = [0];
  const fdwconnection = [0];
  let fdwoptions: Datum = 0;
  let ownerId: Oid = 0;
  rel = table_open(ForeignDataWrapperRelationId, RowExclusiveLock);
  // Must be superuser
  if (!superuser()) {
    throw ereport(21, $c, 630, 'CreateForeignDataWrapper')(errcode(16797828), errmsg("permission denied to create foreign-data wrapper \"%s\"", stmt.fdwname), errhint("Must be superuser to create a foreign-data wrapper."));
  }
  // For now the owner cannot be specified on create. Use effective user ID.
  ownerId = GetUserId();
  // Check that there is no other foreign-data wrapper by this name.
  if (GetForeignDataWrapperByName(stmt.fdwname, true) !== null) {
    throw ereport(21, $c, 643, 'CreateForeignDataWrapper')(errcode(290948), errmsg("foreign-data wrapper \"%s\" already exists", stmt.fdwname));
  }
  const values = newArray<Datum>(8, 0);
  // Insert tuple into pg_foreign_data_wrapper.
  fillAs(values, "datum", 0, 64);
  const nulls = newArray(8, false);
  fillAs(nulls, "bool", 0, 8);
  fdwId = GetNewOidWithIndex(rel, ForeignDataWrapperOidIndexId, Anum_pg_foreign_data_wrapper_oid);
  values[Anum_pg_foreign_data_wrapper_oid - 1] = ObjectIdGetDatum(fdwId);
  values[Anum_pg_foreign_data_wrapper_fdwname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.fdwname));
  values[Anum_pg_foreign_data_wrapper_fdwowner - 1] = ObjectIdGetDatum(ownerId);
  // Lookup handler and validator functions, if given
  parse_func_options(pstate, stmt.func_options, handler_given, fdwhandler, validator_given, fdwvalidator, connection_given, fdwconnection);
  values[Anum_pg_foreign_data_wrapper_fdwhandler - 1] = ObjectIdGetDatum(fdwhandler[0]);
  values[Anum_pg_foreign_data_wrapper_fdwvalidator - 1] = ObjectIdGetDatum(fdwvalidator[0]);
  values[Anum_pg_foreign_data_wrapper_fdwconnection - 1] = ObjectIdGetDatum(fdwconnection[0]);
  nulls[Anum_pg_foreign_data_wrapper_fdwacl - 1] = true;
  fdwoptions = transformGenericOptions(ForeignDataWrapperRelationId, 0, stmt.options, fdwvalidator[0]);
  if (DatumGetPointer(fdwoptions) !== null) {
    values[Anum_pg_foreign_data_wrapper_fdwoptions - 1] = fdwoptions;
  } else {
    nulls[Anum_pg_foreign_data_wrapper_fdwoptions - 1] = true;
  }
  tuple = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tuple);
  heap_freetuple(tuple);
  const myself = new ObjectAddress();
  // record dependencies
  myself.classId = ForeignDataWrapperRelationId;
  myself.objectId = fdwId;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  if (fdwhandler[0] !== 0) {
    referenced.classId = ProcedureRelationId;
    referenced.objectId = fdwhandler[0];
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
  if (fdwvalidator[0] !== 0) {
    referenced.classId = ProcedureRelationId;
    referenced.objectId = fdwvalidator[0];
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
  if (fdwconnection[0] !== 0) {
    referenced.classId = ProcedureRelationId;
    referenced.objectId = fdwconnection[0];
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
  recordDependencyOnOwner(ForeignDataWrapperRelationId, fdwId, ownerId);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new foreign data wrapper
  if (object_access_hook) {
    RunObjectPostCreateHook(2328, fdwId, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/** Alter foreign-data wrapper */
export function AlterForeignDataWrapper(pstate: ParseState, stmt: AlterFdwStmt): ObjectAddress {
  let rel: RelationData = null;
  let tp: HeapTupleData = null;
  let fdwForm: FormData_pg_foreign_data_wrapper = null;
  let fdwId: Oid = 0;
  const isnull = [false];
  let datum: Datum = 0;
  const handler_given = [false];
  const validator_given = [false];
  const connection_given = [false];
  const fdwhandler = [0];
  const fdwvalidator = [0];
  const fdwconnection = [0];
  rel = table_open(ForeignDataWrapperRelationId, RowExclusiveLock);
  // Must be superuser
  if (!superuser()) {
    throw ereport(21, $c, 759, 'AlterForeignDataWrapper')(errcode(16797828), errmsg("permission denied to alter foreign-data wrapper \"%s\"", stmt.fdwname), errhint("Must be superuser to alter a foreign-data wrapper."));
  }
  tp = SearchSysCacheCopy(FOREIGNDATAWRAPPERNAME, CStringGetDatum(stmt.fdwname), 0, 0, 0);
  if (tp === null) {
    throw ereport(21, $c, 769, 'AlterForeignDataWrapper')(errcode(67137668), errmsg("foreign-data wrapper \"%s\" does not exist", stmt.fdwname));
  }
  fdwForm = FormData_pg_foreign_data_wrapper.of(GETSTRUCT(tp));
  fdwId = fdwForm.oid;
  const repl_val = newArray<Datum>(8, 0);
  fillAs(repl_val, "datum", 0, 64);
  const repl_null = newArray(8, false);
  fillAs(repl_null, "bool", 0, 8);
  const repl_repl = newArray(8, false);
  fillAs(repl_repl, "bool", 0, 8);
  parse_func_options(pstate, stmt.func_options, handler_given, fdwhandler, validator_given, fdwvalidator, connection_given, fdwconnection);
  if (handler_given[0]) {
    repl_val[Anum_pg_foreign_data_wrapper_fdwhandler - 1] = ObjectIdGetDatum(fdwhandler[0]);
    repl_repl[Anum_pg_foreign_data_wrapper_fdwhandler - 1] = true;
    // It could be that the behavior of accessing foreign table changes
    // with the new handler.  Warn about this.
    ereport(19, $c, 794, 'AlterForeignDataWrapper')?.(errmsg("changing the foreign-data wrapper handler can change behavior of existing foreign tables"));
  } else {
    // handler unchanged
    fdwhandler[0] = fdwForm.fdwhandler;
  }
  if (validator_given[0]) {
    repl_val[Anum_pg_foreign_data_wrapper_fdwvalidator - 1] = ObjectIdGetDatum(fdwvalidator[0]);
    repl_repl[Anum_pg_foreign_data_wrapper_fdwvalidator - 1] = true;
    // It could be that existing options for the FDW or dependent SERVER,
    // USER MAPPING or FOREIGN TABLE objects are no longer valid according
    // to the new validator.  Warn about this.
    if (fdwvalidator[0] !== 0) {
      ereport(19, $c, 814, 'AlterForeignDataWrapper')?.(errmsg("changing the foreign-data wrapper validator can cause the options for dependent objects to become invalid"));
    }
  } else {
    // Validator is not changed, but we need it for validating options.
    fdwvalidator[0] = fdwForm.fdwvalidator;
  }
  if (connection_given[0]) {
    repl_val[Anum_pg_foreign_data_wrapper_fdwconnection - 1] = ObjectIdGetDatum(fdwconnection[0]);
    repl_repl[Anum_pg_foreign_data_wrapper_fdwconnection - 1] = true;
    // If the connection function is changed, behavior of dependent
    // subscriptions can change.  If NO CONNECTION, dependent
    // subscriptions will fail.
    if (fdwForm.fdwconnection !== 0) {
      if (fdwconnection[0] !== 0) {
        ereport(19, $c, 839, 'AlterForeignDataWrapper')?.(errmsg("changing the foreign-data wrapper connection function can cause the options for dependent objects to become invalid"));
      } else {
        ereport(19, $c, 843, 'AlterForeignDataWrapper')?.(errmsg("removing the foreign-data wrapper connection function will cause dependent subscriptions to fail"));
      }
    }
  } else {
    // connection function unchanged
    fdwconnection[0] = fdwForm.fdwconnection;
  }
  // If options specified, validate and update.
  if (stmt.options) {
    // Extract the current options
    datum = SysCacheGetAttr(FOREIGNDATAWRAPPEROID, tp, Anum_pg_foreign_data_wrapper_fdwoptions, isnull);
    if (isnull[0]) {
      datum = 0;
    }
    // Transform the options
    datum = transformGenericOptions(ForeignDataWrapperRelationId, datum, stmt.options, fdwvalidator[0]);
    if (DatumGetPointer(datum) !== null) {
      repl_val[Anum_pg_foreign_data_wrapper_fdwoptions - 1] = datum;
    } else {
      repl_null[Anum_pg_foreign_data_wrapper_fdwoptions - 1] = true;
    }
    repl_repl[Anum_pg_foreign_data_wrapper_fdwoptions - 1] = true;
  }
  // Everything looks good - update the tuple
  tp = heap_modify_tuple(tp, rel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(rel, tp.t_self, tp);
  heap_freetuple(tp);
  const myself = new ObjectAddress();
  myself.classId = 2328;
  myself.objectId = fdwId;
  myself.objectSubId = 0;
  // Update function dependencies if we changed them
  if (handler_given[0] || validator_given[0] || connection_given[0]) {
    // Flush all existing dependency records of this FDW on functions; we
    // assume there can be none other than the ones we are fixing.
    deleteDependencyRecordsForClass(ForeignDataWrapperRelationId, fdwId, ProcedureRelationId, DEPENDENCY_NORMAL);
    const referenced = new ObjectAddress();
    // And build new ones.
    if (fdwhandler[0] !== 0) {
      referenced.classId = ProcedureRelationId;
      referenced.objectId = fdwhandler[0];
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
    }
    if (fdwvalidator[0] !== 0) {
      referenced.classId = ProcedureRelationId;
      referenced.objectId = fdwvalidator[0];
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
    }
    if (fdwconnection[0] !== 0) {
      referenced.classId = ProcedureRelationId;
      referenced.objectId = fdwconnection[0];
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
    }
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(2328, fdwId, 0, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/** Create a foreign server */
export function CreateForeignServer(stmt: CreateForeignServerStmt): ObjectAddress {
  let rel: RelationData = null;
  let srvoptions: Datum = 0;
  let tuple: HeapTupleData = null;
  let srvId: Oid = 0;
  let ownerId: Oid = 0;
  let aclresult: AclResult = 0;
  let fdw: ForeignDataWrapper = null;
  rel = table_open(ForeignServerRelationId, RowExclusiveLock);
  // For now the owner cannot be specified on create. Use effective user ID.
  ownerId = GetUserId();
  // Check that there is no other foreign server by this name.  If there is
  // one, do nothing if IF NOT EXISTS was specified.
  srvId = get_foreign_server_oid(stmt.servername, true);
  const myself = new ObjectAddress();
  if (srvId !== 0) {
    if (stmt.if_not_exists) {
      // If we are in an extension script, insist that the pre-existing
      // object be a member of the extension, to avoid security risks.
      myself.classId = 1417;
      myself.objectId = srvId;
      myself.objectSubId = 0;
      checkMembershipInCurrentExtension(myself);
      // OK to skip
      ereport(18, $c, 980, 'CreateForeignServer')?.(errcode(290948), errmsg("server \"%s\" already exists, skipping", stmt.servername));
      table_close(rel, RowExclusiveLock);
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    } else {
      throw ereport(21, $c, 988, 'CreateForeignServer')(errcode(290948), errmsg("server \"%s\" already exists", stmt.servername));
    }
  }
  // Check that the FDW exists and that we have USAGE on it. Also get the
  // actual FDW for option validation etc.
  fdw = GetForeignDataWrapperByName(stmt.fdwname, false);
  aclresult = object_aclcheck(ForeignDataWrapperRelationId, fdw.fdwid, ownerId, 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FDW, fdw.fdwname);
  }
  const values = newArray<Datum>(8, 0);
  // Insert tuple into pg_foreign_server.
  fillAs(values, "datum", 0, 64);
  const nulls = newArray(8, false);
  fillAs(nulls, "bool", 0, 8);
  srvId = GetNewOidWithIndex(rel, ForeignServerOidIndexId, Anum_pg_foreign_server_oid);
  values[Anum_pg_foreign_server_oid - 1] = ObjectIdGetDatum(srvId);
  values[Anum_pg_foreign_server_srvname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.servername));
  values[Anum_pg_foreign_server_srvowner - 1] = ObjectIdGetDatum(ownerId);
  values[Anum_pg_foreign_server_srvfdw - 1] = ObjectIdGetDatum(fdw.fdwid);
  // Add server type if supplied
  if (stmt.servertype) {
    values[Anum_pg_foreign_server_srvtype - 1] = cstring_to_text(stmt.servertype) ?? 0;
  } else {
    nulls[Anum_pg_foreign_server_srvtype - 1] = true;
  }
  // Add server version if supplied
  if (stmt.version) {
    values[Anum_pg_foreign_server_srvversion - 1] = cstring_to_text(stmt.version) ?? 0;
  } else {
    nulls[Anum_pg_foreign_server_srvversion - 1] = true;
  }
  // Start with a blank acl
  nulls[Anum_pg_foreign_server_srvacl - 1] = true;
  // Add server options
  srvoptions = transformGenericOptions(ForeignServerRelationId, 0, stmt.options, fdw.fdwvalidator);
  if (DatumGetPointer(srvoptions) !== null) {
    values[Anum_pg_foreign_server_srvoptions - 1] = srvoptions;
  } else {
    nulls[Anum_pg_foreign_server_srvoptions - 1] = true;
  }
  tuple = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tuple);
  heap_freetuple(tuple);
  // record dependencies
  myself.classId = ForeignServerRelationId;
  myself.objectId = srvId;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = ForeignDataWrapperRelationId;
  referenced.objectId = fdw.fdwid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  recordDependencyOnOwner(ForeignServerRelationId, srvId, ownerId);
  // dependency on extension
  recordDependencyOnCurrentExtension(myself, false);
  // Post creation hook for new foreign server
  if (object_access_hook) {
    RunObjectPostCreateHook(1417, srvId, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/** Alter foreign server */
export function AlterForeignServer(stmt: AlterForeignServerStmt): ObjectAddress {
  let rel: RelationData = null;
  let tp: HeapTupleData = null;
  let srvId: Oid = 0;
  let srvForm: FormData_pg_foreign_server = null;
  rel = table_open(ForeignServerRelationId, RowExclusiveLock);
  tp = SearchSysCacheCopy(FOREIGNSERVERNAME, CStringGetDatum(stmt.servername), 0, 0, 0);
  if (tp === null) {
    throw ereport(21, $c, 1097, 'AlterForeignServer')(errcode(67137668), errmsg("server \"%s\" does not exist", stmt.servername));
  }
  srvForm = FormData_pg_foreign_server.of(GETSTRUCT(tp));
  srvId = srvForm.oid;
  // Only owner or a superuser can ALTER a SERVER.
  if (!object_ownercheck(ForeignServerRelationId, srvId, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_FOREIGN_SERVER, stmt.servername);
  }
  const repl_val = newArray<Datum>(8, 0);
  fillAs(repl_val, "datum", 0, 64);
  const repl_null = newArray(8, false);
  fillAs(repl_null, "bool", 0, 8);
  const repl_repl = newArray(8, false);
  fillAs(repl_repl, "bool", 0, 8);
  if (stmt.has_version) {
    // Change the server VERSION string.
    if (stmt.version) {
      repl_val[Anum_pg_foreign_server_srvversion - 1] = cstring_to_text(stmt.version) ?? 0;
    } else {
      repl_null[Anum_pg_foreign_server_srvversion - 1] = true;
    }
    repl_repl[Anum_pg_foreign_server_srvversion - 1] = true;
  }
  if (stmt.options) {
    const fdw: ForeignDataWrapper = GetForeignDataWrapper(srvForm.srvfdw);
    let datum: Datum = 0;
    const isnull = [false];
    // Extract the current srvoptions
    datum = SysCacheGetAttr(FOREIGNSERVEROID, tp, Anum_pg_foreign_server_srvoptions, isnull);
    if (isnull[0]) {
      datum = 0;
    }
    // Prepare the options array
    datum = transformGenericOptions(ForeignServerRelationId, datum, stmt.options, fdw.fdwvalidator);
    if (DatumGetPointer(datum) !== null) {
      repl_val[Anum_pg_foreign_server_srvoptions - 1] = datum;
    } else {
      repl_null[Anum_pg_foreign_server_srvoptions - 1] = true;
    }
    repl_repl[Anum_pg_foreign_server_srvoptions - 1] = true;
  }
  // Everything looks good - update the tuple
  tp = heap_modify_tuple(tp, rel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(rel, tp.t_self, tp);
  if (object_access_hook) {
    RunObjectPostAlterHook(1417, srvId, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1417;
  address.objectId = srvId;
  address.objectSubId = 0;
  heap_freetuple(tp);
  table_close(rel, RowExclusiveLock);
  return address;
}

/**
 * Common routine to check permission for user-mapping-related DDL
 * commands.  We allow server owners to operate on any mapping, and
 * users to operate on their own mapping.
 */
export function user_mapping_ddl_aclcheck(umuserid: Oid, serverid: Oid, servername: Ptr): void {
  const curuserid: Oid = GetUserId();
  if (!object_ownercheck(ForeignServerRelationId, serverid, curuserid)) {
    if (umuserid === curuserid) {
      let aclresult: AclResult = 0;
      aclresult = object_aclcheck(ForeignServerRelationId, serverid, curuserid, 256n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, OBJECT_FOREIGN_SERVER, servername);
      }
    } else {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_FOREIGN_SERVER, servername);
    }
  }
}

/** Create user mapping */
export function CreateUserMapping(stmt: CreateUserMappingStmt): ObjectAddress {
  let rel: RelationData = null;
  let useoptions: Datum = 0;
  let tuple: HeapTupleData = null;
  let useId: Oid = 0;
  let umId: Oid = 0;
  let srv: ForeignServer = null;
  let fdw: ForeignDataWrapper = null;
  const role: RoleSpec = stmt.user;
  rel = table_open(UserMappingRelationId, RowExclusiveLock);
  if (role.roletype === ROLESPEC_PUBLIC) {
    useId = ACL_ID_PUBLIC;
  } else {
    useId = get_rolespec_oid(stmt.user, false);
  }
  // Check that the server exists.
  srv = GetForeignServerByName(stmt.servername, false);
  user_mapping_ddl_aclcheck(useId, srv.serverid, stmt.servername);
  // Check that the user mapping is unique within server.
  umId = GetSysCacheOid(USERMAPPINGUSERSERVER, 1, ObjectIdGetDatum(useId), ObjectIdGetDatum(srv.serverid), 0, 0);
  if (umId !== 0) {
    if (stmt.if_not_exists) {
      // Since user mappings aren't members of extensions (see comments
      // below), no need for checkMembershipInCurrentExtension here.
      ereport(18, $c, 1248, 'CreateUserMapping')?.(errcode(290948), errmsg("user mapping for \"%s\" already exists for server \"%s\", skipping", useId !== 0 ? GetUserNameFromId(useId, false) : $("public"), stmt.servername));
      table_close(rel, RowExclusiveLock);
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    } else {
      throw ereport(21, $c, 1258, 'CreateUserMapping')(errcode(290948), errmsg("user mapping for \"%s\" already exists for server \"%s\"", useId !== 0 ? GetUserNameFromId(useId, false) : $("public"), stmt.servername));
    }
  }
  fdw = GetForeignDataWrapper(srv.fdwid);
  const values = newArray<Datum>(4, 0);
  // Insert tuple into pg_user_mapping.
  fillAs(values, "datum", 0, 32);
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  umId = GetNewOidWithIndex(rel, UserMappingOidIndexId, Anum_pg_user_mapping_oid);
  values[Anum_pg_user_mapping_oid - 1] = ObjectIdGetDatum(umId);
  values[Anum_pg_user_mapping_umuser - 1] = ObjectIdGetDatum(useId);
  values[Anum_pg_user_mapping_umserver - 1] = ObjectIdGetDatum(srv.serverid);
  // Add user options
  useoptions = transformGenericOptions(UserMappingRelationId, 0, stmt.options, fdw.fdwvalidator);
  if (DatumGetPointer(useoptions) !== null) {
    values[Anum_pg_user_mapping_umoptions - 1] = useoptions;
  } else {
    nulls[Anum_pg_user_mapping_umoptions - 1] = true;
  }
  tuple = heap_form_tuple(rel.rd_att, values, nulls);
  CatalogTupleInsert(rel, tuple);
  heap_freetuple(tuple);
  const myself = new ObjectAddress();
  // Add dependency on the server
  myself.classId = UserMappingRelationId;
  myself.objectId = umId;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = ForeignServerRelationId;
  referenced.objectId = srv.serverid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  if (useId !== 0) {
    // Record the mapped user dependency
    recordDependencyOnOwner(UserMappingRelationId, umId, useId);
  }
  // Perhaps someday there should be a recordDependencyOnCurrentExtension
  // call here; but since roles aren't members of extensions, it seems like
  // user mappings shouldn't be either.  Note that the grammar and pg_dump
  // would need to be extended too if we change this.
  // Post creation hook for new user mapping
  if (object_access_hook) {
    RunObjectPostCreateHook(1418, umId, 0, false);
  }
  table_close(rel, RowExclusiveLock);
  return myself;
}

/** Alter user mapping */
export function AlterUserMapping(stmt: AlterUserMappingStmt): ObjectAddress {
  let rel: RelationData = null;
  let tp: HeapTupleData = null;
  let useId: Oid = 0;
  let umId: Oid = 0;
  let srv: ForeignServer = null;
  const role: RoleSpec = stmt.user;
  rel = table_open(UserMappingRelationId, RowExclusiveLock);
  if (role.roletype === ROLESPEC_PUBLIC) {
    useId = ACL_ID_PUBLIC;
  } else {
    useId = get_rolespec_oid(stmt.user, false);
  }
  srv = GetForeignServerByName(stmt.servername, false);
  umId = GetSysCacheOid(USERMAPPINGUSERSERVER, 1, ObjectIdGetDatum(useId), ObjectIdGetDatum(srv.serverid), 0, 0);
  if (umId === 0) {
    throw ereport(21, $c, 1358, 'AlterUserMapping')(errcode(67137668), errmsg("user mapping for \"%s\" does not exist for server \"%s\"", useId !== 0 ? GetUserNameFromId(useId, false) : $("public"), stmt.servername));
  }
  user_mapping_ddl_aclcheck(useId, srv.serverid, stmt.servername);
  tp = SearchSysCacheCopy(USERMAPPINGOID, ObjectIdGetDatum(umId), 0, 0, 0);
  if (tp === null) {
    throw elog(21, $c, 1368, 'AlterUserMapping')("cache lookup failed for user mapping %u", umId);
  }
  const repl_val = newArray<Datum>(4, 0);
  fillAs(repl_val, "datum", 0, 32);
  const repl_null = newArray(4, false);
  fillAs(repl_null, "bool", 0, 4);
  const repl_repl = newArray(4, false);
  fillAs(repl_repl, "bool", 0, 4);
  if (stmt.options) {
    let fdw: ForeignDataWrapper = null;
    let datum: Datum = 0;
    const isnull = [false];
    // Process the options.
    fdw = GetForeignDataWrapper(srv.fdwid);
    datum = SysCacheGetAttr(USERMAPPINGUSERSERVER, tp, Anum_pg_user_mapping_umoptions, isnull);
    if (isnull[0]) {
      datum = 0;
    }
    // Prepare the options array
    datum = transformGenericOptions(UserMappingRelationId, datum, stmt.options, fdw.fdwvalidator);
    if (DatumGetPointer(datum) !== null) {
      repl_val[Anum_pg_user_mapping_umoptions - 1] = datum;
    } else {
      repl_null[Anum_pg_user_mapping_umoptions - 1] = true;
    }
    repl_repl[Anum_pg_user_mapping_umoptions - 1] = true;
  }
  // Everything looks good - update the tuple
  tp = heap_modify_tuple(tp, rel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(rel, tp.t_self, tp);
  if (object_access_hook) {
    RunObjectPostAlterHook(1418, umId, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1418;
  address.objectId = umId;
  address.objectSubId = 0;
  heap_freetuple(tp);
  table_close(rel, RowExclusiveLock);
  return address;
}

/** Drop user mapping */
export function RemoveUserMapping(stmt: DropUserMappingStmt): Oid {
  let useId: Oid = 0;
  let umId: Oid = 0;
  let srv: ForeignServer = null;
  const role: RoleSpec = stmt.user;
  if (role.roletype === ROLESPEC_PUBLIC) {
    useId = ACL_ID_PUBLIC;
  } else {
    useId = get_rolespec_oid(stmt.user, stmt.missing_ok);
    if (useId === 0) {
      // IF EXISTS specified, role not found and not public. Notice this
      // and leave.
      elog(18, $c, 1449, 'RemoveUserMapping')?.("role \"%s\" does not exist, skipping", role.rolename);
      return InvalidOid;
    }
  }
  srv = GetForeignServerByName(stmt.servername, true);
  if (srv === null) {
    if (!stmt.missing_ok) {
      throw ereport(21, $c, 1460, 'RemoveUserMapping')(errcode(67137668), errmsg("server \"%s\" does not exist", stmt.servername));
    }
    // IF EXISTS, just note it
    ereport(18, $c, 1465, 'RemoveUserMapping')?.(errmsg("server \"%s\" does not exist, skipping", stmt.servername));
    return InvalidOid;
  }
  umId = GetSysCacheOid(USERMAPPINGUSERSERVER, 1, ObjectIdGetDatum(useId), ObjectIdGetDatum(srv.serverid), 0, 0);
  if (umId === 0) {
    if (!stmt.missing_ok) {
      throw ereport(21, $c, 1478, 'RemoveUserMapping')(errcode(67137668), errmsg("user mapping for \"%s\" does not exist for server \"%s\"", useId !== 0 ? GetUserNameFromId(useId, false) : $("public"), stmt.servername));
    }
    // IF EXISTS specified, just note it
    ereport(18, $c, 1484, 'RemoveUserMapping')?.(errmsg("user mapping for \"%s\" does not exist for server \"%s\", skipping", useId !== 0 ? GetUserNameFromId(useId, false) : $("public"), stmt.servername));
    return InvalidOid;
  }
  user_mapping_ddl_aclcheck(useId, srv.serverid, srv.servername);
  const object = new ObjectAddress();
  // Do the deletion
  object.classId = UserMappingRelationId;
  object.objectId = umId;
  object.objectSubId = 0;
  performDeletion(object, DROP_CASCADE, 0);
  return umId;
}

/**
 * Create a foreign table
 * call after DefineRelation().
 */
export function CreateForeignTable(stmt: CreateForeignTableStmt, relid: Oid): void {
  let ftrel: RelationData = null;
  let ftoptions: Datum = 0;
  let tuple: HeapTupleData = null;
  let aclresult: AclResult = 0;
  let ownerId: Oid = 0;
  let fdw: ForeignDataWrapper = null;
  let server: ForeignServer = null;
  // Advance command counter to ensure the pg_attribute tuple is visible;
  // the tuple might be updated to add constraints in previous step.
  CommandCounterIncrement();
  ftrel = table_open(ForeignTableRelationId, RowExclusiveLock);
  // For now the owner cannot be specified on create. Use effective user ID.
  ownerId = GetUserId();
  // Check that the foreign server exists and that we have USAGE on it. Also
  // get the actual FDW for option validation etc.
  server = GetForeignServerByName(stmt.servername, false);
  aclresult = object_aclcheck(ForeignServerRelationId, server.serverid, ownerId, 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FOREIGN_SERVER, server.servername);
  }
  fdw = GetForeignDataWrapper(server.fdwid);
  const values = newArray<Datum>(3, 0);
  // Insert tuple into pg_foreign_table.
  fillAs(values, "datum", 0, 24);
  const nulls = newArray(3, false);
  fillAs(nulls, "bool", 0, 3);
  values[Anum_pg_foreign_table_ftrelid - 1] = ObjectIdGetDatum(relid);
  values[Anum_pg_foreign_table_ftserver - 1] = ObjectIdGetDatum(server.serverid);
  // Add table generic options
  ftoptions = transformGenericOptions(ForeignTableRelationId, 0, stmt.options_, fdw.fdwvalidator);
  if (DatumGetPointer(ftoptions) !== null) {
    values[Anum_pg_foreign_table_ftoptions - 1] = ftoptions;
  } else {
    nulls[Anum_pg_foreign_table_ftoptions - 1] = true;
  }
  tuple = heap_form_tuple(ftrel.rd_att, values, nulls);
  CatalogTupleInsert(ftrel, tuple);
  heap_freetuple(tuple);
  const myself = new ObjectAddress();
  // Add pg_class dependency on the server
  myself.classId = RelationRelationId;
  myself.objectId = relid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = ForeignServerRelationId;
  referenced.objectId = server.serverid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  table_close(ftrel, RowExclusiveLock);
}

/** Import a foreign schema */
export function ImportForeignSchema(stmt: ImportForeignSchemaStmt): void {
  let server: ForeignServer = null;
  let fdw: ForeignDataWrapper = null;
  let fdw_routine: FdwRoutine = null;
  let aclresult: AclResult = 0;
  let cmd_list: List = null;
  let lc: ListCell = null;
  // Check that the foreign server exists and that we have USAGE on it
  server = GetForeignServerByName(stmt.server_name, false);
  aclresult = object_aclcheck(ForeignServerRelationId, server.serverid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_FOREIGN_SERVER, server.servername);
  }
  // Check that the schema exists and we have CREATE permissions on it
  LookupCreationNamespace(stmt.local_schema);
  // Get the FDW and check it supports IMPORT
  fdw = GetForeignDataWrapper(server.fdwid);
  if (fdw.fdwhandler === 0) {
    throw ereport(21, $c, 1611, 'ImportForeignSchema')(errcode(325), errmsg("foreign-data wrapper \"%s\" has no handler", fdw.fdwname));
  }
  fdw_routine = GetFdwRoutine(fdw.fdwhandler);
  if (fdw_routine.ImportForeignSchema === null) {
    throw ereport(21, $c, 1617, 'ImportForeignSchema')(errcode(536873368), errmsg("foreign-data wrapper \"%s\" does not support IMPORT FOREIGN SCHEMA", fdw.fdwname));
  }
  // Call FDW to get a list of commands
  cmd_list = fdw_routine.ImportForeignSchema(stmt, server.serverid);
  // Parse and execute each command
  for (let lc__state = { l: cmd_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cmd: Ptr = lc.ptr_value;
    let raw_parsetree_list: List = null;
    let lc2: ListCell = null;
    const callback_arg = new import_error_callback_arg();
    // Setup error traceback support for ereport().  This is so that any
    // error in the generated SQL will be displayed nicely.
    callback_arg.tablename = null; // not known yet
    callback_arg.cmd = cmd;
    const sqlerrcontext = new ErrorContextCallback();
    sqlerrcontext.callback = import_error_callback;
    sqlerrcontext.arg = callback_arg;
    sqlerrcontext.previous = error_context_stack;
    set_error_context_stack(sqlerrcontext);
    // Parse the SQL string into a list of raw parse trees.
    raw_parsetree_list = pg_parse_query(cmd);
    // Process each parse tree (we allow the FDW to put more than one
    // command per string, though this isn't really advised).
    for (let lc2__state = { l: raw_parsetree_list, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const rs: RawStmt = lc2.ptr_value;
      const cstmt: CreateForeignTableStmt = rs.stmt as any as CreateForeignTableStmt;
      let pstmt: PlannedStmt = null;
      // Because we only allow CreateForeignTableStmt, we can skip parse
      // analysis, rewrite, and planning steps here.
      if ((cstmt as any as Node).type !== T_CreateForeignTableStmt) {
        throw elog(21, $c, 1665, 'ImportForeignSchema')("foreign-data wrapper \"%s\" returned incorrect statement type %d", fdw.fdwname, (cstmt as any as Node).type | 0);
      }
      // Ignore commands for tables excluded by filter options
      if (!IsImportableForeignTable(cstmt.relation.relname, stmt)) {
        continue;
      }
      // Enable reporting of current table's name on error
      callback_arg.tablename = cstmt.relation.relname;
      // Ensure creation schema is the one given in IMPORT statement
      cstmt.relation.schemaname = pstrdup(stmt.local_schema);
      // No planning needed, just make a wrapper PlannedStmt
      pstmt = makeNode(PlannedStmt, T_PlannedStmt);
      pstmt.commandType = CMD_UTILITY;
      pstmt.canSetTag = false;
      pstmt.utilityStmt = cstmt as any as Node;
      pstmt.stmt_location = rs.stmt_location;
      pstmt.stmt_len = rs.stmt_len;
      pstmt.planOrigin = PLAN_STMT_INTERNAL;
      // Execute statement
      ProcessUtility(pstmt, cmd, false, PROCESS_UTILITY_SUBCOMMAND, null, null, None_Receiver, null);
      // Be sure to advance the command counter between subcommands
      CommandCounterIncrement();
      callback_arg.tablename = null;
    }
    set_error_context_stack(sqlerrcontext.previous);
  }
}

/** error context callback to let us supply the failing SQL statement's text */
export function import_error_callback(arg: any): void {
  const callback_arg: import_error_callback_arg = arg;
  let syntaxerrposition: number = 0;
  // If it's a syntax error, convert to internal syntax error report
  syntaxerrposition = geterrposition();
  if (syntaxerrposition > 0) {
    errposition(0);
    internalerrposition(syntaxerrposition);
    internalerrquery(callback_arg.cmd);
  }
  if (callback_arg.tablename) {
    errcontext_msg("importing foreign table \"%s\"", callback_arg.tablename);
  }
}
