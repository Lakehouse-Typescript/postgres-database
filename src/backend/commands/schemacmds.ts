// schemacmds.c
//   schema creation/manipulation commands
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/schemacmds.c
import { heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck } from '../catalog/aclchk.ts';
import { IsReservedName } from '../catalog/catalog.ts';
import { CatalogTupleUpdate } from '../catalog/indexing.ts';
import { get_namespace_oid, namespace_search_path } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress, get_object_address } from '../catalog/objectaddress.ts';
import { checkMembershipInCurrentExtension } from '../catalog/pg_depend.ts';
import { NamespaceCreate } from '../catalog/pg_namespace.ts';
import { changeDependencyOnOwner } from '../catalog/pg_shdepend.ts';
import { EventTriggerCollectSimpleCommand } from './event_trigger.ts';
import { makeString } from '../nodes/value.ts';
import { transformCreateSchemaStmtElements } from '../parser/parse_utilcmd.ts';
import { scanner_isspace } from '../parser/scansup.ts';
import { None_Receiver } from '../tcop/dest.ts';
import { ProcessUtility } from '../tcop/utility.ts';
import { aclnewowner, check_can_set_role, get_rolespec_oid } from '../utils/adt/acl.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { quote_identifier } from '../utils/adt/ruleutils.ts';
import { get_database_name } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId, allowSystemTableMods } from '../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, set_config_option } from '../utils/misc/guc.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoString, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_authid } from '../../include/catalog/pg_authid.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { FormData_pg_namespace } from '../../include/catalog/pg_namespace.ts';
import { Anum_pg_namespace_nspacl, Anum_pg_namespace_nspowner, NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { AUTHOID, NAMESPACENAME, NAMESPACEOID } from '../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { SECURITY_LOCAL_USERID_CHANGE } from '../../include/miscadmin.ts';
import { CMD_UTILITY, T_PlannedStmt } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, OBJECT_DATABASE, OBJECT_SCHEMA } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { PLAN_STMT_INTERNAL, PlannedStmt } from '../../include/nodes/plannodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { PROCESS_UTILITY_SUBCOMMAND } from '../../include/tcop/utility.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { GUC_ACTION_SAVE, PGC_S_SESSION, PGC_USERSET } from '../../include/utils/guc.ts';
import { $, Arr, Datum, Mem, Ptr, assignAs, cloneAs, fillAs, makeNode, memOf, newArray, offOf, ptrTo } from '../../runtime/c.ts';
import { CStringGetDatum, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { CreateSchemaStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'schemacmds.c';

/**
 * CREATE SCHEMA
 *
 * Note: caller should pass in location information for the whole
 * CREATE SCHEMA statement, which in turn we pass down as the location
 * of the component commands.  This comports with our general plan of
 * reporting location/len for the whole command even when executing
 * a subquery.
 */
export function CreateSchemaCommand(pstate: ParseState, stmt: CreateSchemaStmt, stmt_location: number, stmt_len: number): Oid {
  let schemaName: Ptr = stmt.schemaname;
  let namespaceId: Oid = 0;
  let parsetree_list: List = null;
  let parsetree_item: ListCell = null;
  let owner_uid: Oid = 0;
  const saved_uid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  let nsp$: Mem = memOf(namespace_search_path), nsp = offOf(namespace_search_path);
  let aclresult: AclResult = 0;
  GetUserIdAndSecContext(saved_uid, save_sec_context);
  // Who is supposed to own the new schema?
  if (stmt.authrole) {
    owner_uid = get_rolespec_oid(stmt.authrole, false);
  } else {
    owner_uid = saved_uid[0];
  }
  // fill schema name with the user name if not specified
  if (schemaName === null) {
    let tuple: HeapTupleData = null;
    tuple = SearchSysCache1(AUTHOID, ObjectIdGetDatum(owner_uid));
    if (tuple === null) {
      throw elog(21, $c, 85, 'CreateSchemaCommand')("cache lookup failed for role %u", owner_uid);
    }
    schemaName = pstrdup(FormData_pg_authid.of(GETSTRUCT(tuple)).rolname.data);
    ReleaseSysCache(tuple);
  }
  // To create a schema, must have schema-create privilege on the current
  // database and must be able to become the target role (this does not
  // imply that the target role itself must have create-schema privilege).
  // The latter provision guards against "giveaway" attacks.  Note that a
  // superuser will always have both of these privileges a fortiori.
  aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, saved_uid[0], 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
  }
  check_can_set_role(saved_uid[0], owner_uid);
  // Additional check to protect reserved schema names
  if (!allowSystemTableMods && IsReservedName(schemaName)) {
    throw ereport(21, $c, 107, 'CreateSchemaCommand')(errcode(151818372), errmsg("unacceptable schema name \"%s\"", schemaName), errdetail("The prefix \"pg_\" is reserved for system schemas."));
  }
  const address = new ObjectAddress();
  // If if_not_exists was given and the schema already exists, bail out.
  // (Note: we needn't check this when not if_not_exists, because
  // NamespaceCreate will complain anyway.)  We could do this before making
  // the permissions checks, but since CREATE TABLE IF NOT EXISTS makes its
  // creation-permission check first, we do likewise.
  if (stmt.if_not_exists) {
    namespaceId = get_namespace_oid(schemaName, true);
    if (namespaceId !== 0) {
      // If we are in an extension script, insist that the pre-existing
      // object be a member of the extension, to avoid security risks.
      address.classId = 2615;
      address.objectId = namespaceId;
      address.objectSubId = 0;
      checkMembershipInCurrentExtension(address);
      // OK to skip
      ereport(18, $c, 132, 'CreateSchemaCommand')?.(errcode(100794500), errmsg("schema \"%s\" already exists, skipping", schemaName));
      return InvalidOid;
    }
  }
  // If the requested authorization is different from the current user,
  // temporarily set the current user so that the object(s) will be created
  // with the correct ownership.
  //
  // (The setting will be restored at the end of this routine, or in case of
  // error, transaction abort will clean things up.)
  if (saved_uid[0] !== owner_uid) {
    SetUserIdAndSecContext(owner_uid, save_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE);
  }
  // Create the schema's namespace
  namespaceId = NamespaceCreate(schemaName, owner_uid, false);
  // Advance cmd counter to make the namespace visible
  CommandCounterIncrement();
  // Prepend the new schema to the current search path.
  //
  // We use the equivalent of a function SET option to allow the setting to
  // persist for exactly the duration of the schema creation.  guc.c also
  // takes care of undoing the setting on error.
  save_nestlevel = NewGUCNestLevel();
  const pathbuf = new StringInfoData();
  initStringInfo(pathbuf);
  appendStringInfoString(pathbuf, quote_identifier(schemaName));
  while (scanner_isspace(nsp$.i8[nsp])) {
    nsp++;
  }
  if (nsp$.i8[nsp] !== 0 /* \x0 */) {
    appendStringInfo(pathbuf, ", %s", ptrTo(nsp$, nsp));
  }
  set_config_option($("search_path"), pathbuf.data, PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  // Report the new schema to possibly interested event triggers.  Note we
  // must do this here and not in ProcessUtilitySlow because otherwise the
  // objects created below are reported before the schema, which would be
  // wrong.
  address.classId = 2615;
  address.objectId = namespaceId;
  address.objectSubId = 0;
  EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, InvalidObjectAddress), stmt as any as Node);
  // Examine the list of commands embedded in the CREATE SCHEMA command, and
  // reorganize them into a sequentially executable order with no forward
  // references.  Note that the result is still a list of raw parsetrees ---
  // we cannot, in general, run parse analysis on one statement until we
  // have actually executed the prior ones.
  parsetree_list = transformCreateSchemaStmtElements(pstate, stmt.schemaElts, schemaName);
  // Execute each command contained in the CREATE SCHEMA.  Since the grammar
  // allows only utility commands in CREATE SCHEMA, there is no need to pass
  // them through parse_analyze_*() or the rewriter; we can just hand them
  // straight to ProcessUtility.
  for (let parsetree_item__state = { l: parsetree_list, i: 0 } as ForEachState; parsetree_item__state.l !== null && parsetree_item__state.i < parsetree_item__state.l.length ? (parsetree_item = ListCell.at(parsetree_item__state.l.elements, parsetree_item__state.i), 1) : (parsetree_item = null, 0); parsetree_item__state.i++) {
    const stmt: Node = parsetree_item.ptr_value;
    let wrapper: PlannedStmt = null;
    // need to make a wrapper PlannedStmt
    wrapper = makeNode(PlannedStmt, T_PlannedStmt);
    wrapper.commandType = CMD_UTILITY;
    wrapper.canSetTag = false;
    wrapper.utilityStmt = stmt;
    wrapper.stmt_location = stmt_location;
    wrapper.stmt_len = stmt_len;
    wrapper.planOrigin = PLAN_STMT_INTERNAL;
    // do this step
    ProcessUtility(wrapper, pstate.p_sourcetext, false, PROCESS_UTILITY_SUBCOMMAND, null, null, None_Receiver, null);
    // make sure later steps can see the object created here
    CommandCounterIncrement();
  }
  // Restore the GUC variable search_path we set above.
  AtEOXact_GUC(true, save_nestlevel);
  // Reset current user and security context
  SetUserIdAndSecContext(saved_uid[0], save_sec_context[0]);
  return namespaceId;
}

/** Rename schema */
export function RenameSchema(oldname: Ptr, newname: Ptr): ObjectAddress {
  let nspOid: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let aclresult: AclResult = 0;
  let nspform: FormData_pg_namespace = null;
  let address = new ObjectAddress();
  // Locking before priv checks is bad, but DROP SCHEMA does the same.
  assignAs(ObjectAddress, address, get_object_address(OBJECT_SCHEMA, makeString(pstrdup(oldname)) as any as Node, null, AccessExclusiveLock, false));
  nspOid = address.objectId;
  rel = table_open(NamespaceRelationId, RowExclusiveLock);
  tup = SearchSysCacheCopy(NAMESPACEOID, ObjectIdGetDatum(nspOid), 0, 0, 0);
  if (tup === null) {
    throw elog(21, $c, 271, 'RenameSchema')("cache lookup failed for schema %u", nspOid);
  }
  nspform = FormData_pg_namespace.of(GETSTRUCT(tup));
  // make sure the new name doesn't exist
  if (get_namespace_oid(newname, true) !== 0) {
    throw ereport(21, $c, 277, 'RenameSchema')(errcode(100794500), errmsg("schema \"%s\" already exists", newname));
  }
  // must be owner
  if (!object_ownercheck(NamespaceRelationId, nspOid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_SCHEMA, oldname);
  }
  // must have CREATE privilege on database
  aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 512n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
  }
  if (!allowSystemTableMods && IsReservedName(newname)) {
    throw ereport(21, $c, 293, 'RenameSchema')(errcode(151818372), errmsg("unacceptable schema name \"%s\"", newname), errdetail("The prefix \"pg_\" is reserved for system schemas."));
  }
  // rename
  namestrcpy(nspform.nspname, newname);
  CatalogTupleUpdate(rel, tup.t_self, tup);
  if (object_access_hook) {
    RunObjectPostAlterHook(2615, nspOid, 0, 0, false);
  }
  table_close(rel, NoLock);
  heap_freetuple(tup);
  return address;
}

export function AlterSchemaOwner_oid(schemaoid: Oid, newOwnerId: Oid): void {
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  rel = table_open(NamespaceRelationId, RowExclusiveLock);
  tup = SearchSysCache1(NAMESPACEOID, ObjectIdGetDatum(schemaoid));
  if (tup === null) {
    throw elog(21, $c, 320, 'AlterSchemaOwner_oid')("cache lookup failed for schema %u", schemaoid);
  }
  AlterSchemaOwner_internal(tup, rel, newOwnerId);
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
}

/** Change schema owner */
export function AlterSchemaOwner(name: Ptr, newOwnerId: Oid): ObjectAddress {
  let nspOid: Oid = 0;
  let tup: HeapTupleData = null;
  let rel: RelationData = null;
  let nspform: FormData_pg_namespace = null;
  rel = table_open(NamespaceRelationId, RowExclusiveLock);
  tup = SearchSysCache1(NAMESPACENAME, CStringGetDatum(name));
  if (tup === null) {
    throw ereport(21, $c, 346, 'AlterSchemaOwner')(errcode(1411), errmsg("schema \"%s\" does not exist", name));
  }
  nspform = FormData_pg_namespace.of(GETSTRUCT(tup));
  nspOid = nspform.oid;
  AlterSchemaOwner_internal(tup, rel, newOwnerId);
  const address = new ObjectAddress();
  address.classId = 2615;
  address.objectId = nspOid;
  address.objectSubId = 0;
  ReleaseSysCache(tup);
  table_close(rel, RowExclusiveLock);
  return address;
}

export function AlterSchemaOwner_internal(tup: HeapTupleData, rel: RelationData, newOwnerId: Oid): void {
  let nspForm: FormData_pg_namespace = null;
  nspForm = FormData_pg_namespace.of(GETSTRUCT(tup));
  // If the new owner is the same as the existing owner, consider the
  // command to have succeeded.  This is for dump restoration purposes.
  if (nspForm.nspowner !== newOwnerId) {
    let newAcl: ArrayType = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let newtuple: HeapTupleData = null;
    let aclresult: AclResult = 0;
    // Otherwise, must be owner of the existing object
    if (!object_ownercheck(NamespaceRelationId, nspForm.oid, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_SCHEMA, nspForm.nspname.data);
    }
    // Must be able to become new owner
    check_can_set_role(GetUserId(), newOwnerId);
    // must have create-schema rights
    //
    // NOTE: This is different from other alter-owner checks in that the
    // current user is checked for create privileges instead of the
    // destination owner.  This is consistent with the CREATE case for
    // schemas.  Because superusers will always have this right, we need
    // no special case for them.
    aclresult = object_aclcheck(DatabaseRelationId, MyDatabaseId, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_DATABASE, get_database_name(MyDatabaseId));
    }
    const repl_null = newArray(4, false);
    fillAs(repl_null, "bool", 0, 4);
    const repl_repl = newArray(4, false);
    fillAs(repl_repl, "bool", 0, 4);
    repl_repl[Anum_pg_namespace_nspowner - 1] = true;
    const repl_val = newArray<Datum>(4, 0);
    repl_val[Anum_pg_namespace_nspowner - 1] = ObjectIdGetDatum(newOwnerId);
    // Determine the modified ACL for the new owner.  This is only
    // necessary when the ACL is non-null.
    aclDatum = SysCacheGetAttr(NAMESPACENAME, tup, Anum_pg_namespace_nspacl, isNull);
    if (!isNull[0]) {
      newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), nspForm.nspowner, newOwnerId);
      repl_repl[Anum_pg_namespace_nspacl - 1] = true;
      repl_val[Anum_pg_namespace_nspacl - 1] = newAcl ?? 0;
    }
    newtuple = heap_modify_tuple(tup, rel.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(rel, newtuple.t_self, newtuple);
    heap_freetuple(newtuple);
    // Update owner dependency reference
    changeDependencyOnOwner(NamespaceRelationId, nspForm.oid, newOwnerId);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(2615, nspForm.oid, 0, 0, false);
  }
}
