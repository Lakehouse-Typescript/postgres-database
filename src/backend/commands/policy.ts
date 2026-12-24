// policy.c
//   Commands for manipulating policies.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/commands/policy.c
import { heap_copytuple, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { aclcheck_error, object_ownercheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsSystemClass, IsSystemRelation } from '../catalog/catalog.ts';
import { CheckUsageOnTypesInExpr, recordDependencyOnExpr } from '../catalog/dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { RangeVarGetRelidExtended } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { deleteDependencyRecordsFor, recordDependencyOn } from '../catalog/pg_depend.ts';
import { deleteSharedDependencyRecordsFor, recordSharedDependencyOn } from '../catalog/pg_shdepend.ts';
import { lcons } from '../nodes/list.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { transformWhereClause } from '../parser/parse_clause.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { free_parsestate, make_parsestate } from '../parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation } from '../parser/parse_relation.ts';
import { checkExprHasSubLink } from '../rewrite/rewriteManip.ts';
import { get_rolespec_oid } from '../utils/adt/acl.ts';
import { construct_array_builtin } from '../utils/adt/arrayfuncs.ts';
import { namein, namestrcpy } from '../utils/adt/name.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelcache, CacheInvalidateRelcacheByTuple } from '../utils/cache/inval.ts';
import { get_rel_name, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1 } from '../utils/cache/syscache.ts';
import { errcode, errhint, errmsg } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, pg_detoast_datum_copy } from '../utils/fmgr/fmgr.ts';
import { allowSystemTableMods } from '../utils/init/globals.ts';
import { GetUserId, GetUserNameFromId } from '../utils/init/miscinit.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextSetIdentifier, MemoryContextSetParent, MemoryContextStrdup } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_NORMAL, SHARED_DEPENDENCY_POLICY } from '../../include/catalog/dependency.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AuthIdRelationId } from '../../include/catalog/pg_authid_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_policy } from '../../include/catalog/pg_policy.ts';
import { Anum_pg_policy_oid, Anum_pg_policy_polcmd, Anum_pg_policy_polname, Anum_pg_policy_polpermissive, Anum_pg_policy_polqual, Anum_pg_policy_polrelid, Anum_pg_policy_polroles, Anum_pg_policy_polwithcheck, PolicyOidIndexId, PolicyPolrelidPolnameIndexId, PolicyRelationId } from '../../include/catalog/pg_policy_d.ts';
import { OIDOID } from '../../include/catalog/pg_type_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { ROLESPEC_PUBLIC } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { EXPR_KIND_POLICY } from '../../include/parser/parse_node.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowSecurityDesc, RowSecurityPolicy } from '../../include/rewrite/rowsecurity.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACL_DELETE_CHR, ACL_ID_PUBLIC, ACL_INSERT_CHR, ACL_SELECT_CHR, ACL_UPDATE_CHR } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { F_NAMEEQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Ptr, alignDown, allocArray, arrAt, fillAs, firstOf, newArray, readI32 } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetChar, DatumGetObjectId, DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { AlterPolicyStmt, CreatePolicyStmt, RenameStmt, RoleSpec } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { RangeVar } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'policy.c';

/**
 * Callback to RangeVarGetRelidExtended().
 *
 * Checks the following:
 * - the relation specified is a table.
 * - current user owns the table.
 * - the table is not a system table.
 *
 * If any of these checks fails then an error is raised.
 */
export function RangeVarCallbackForPolicy(rv: RangeVar, relid: Oid, oldrelid: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  let classform: FormData_pg_class = null;
  let relkind: number = 0;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    return;
  }
  classform = FormData_pg_class.of(GETSTRUCT(tuple));
  relkind = classform.relkind;
  // Must own relation.
  if (!object_ownercheck(RelationRelationId, relid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relid)), rv.relname);
  }
  // No system table modifications unless explicitly allowed.
  if (!allowSystemTableMods && IsSystemClass(relid, classform)) {
    throw ereport(21, $c, 84, 'RangeVarCallbackForPolicy')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rv.relname));
  }
  // Relation type MUST be a table.
  if (relkind !== RELKIND_RELATION && relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 91, 'RangeVarCallbackForPolicy')(errcode(151027844), errmsg("\"%s\" is not a table", rv.relname));
  }
  ReleaseSysCache(tuple);
}

/**
 * parse_policy_command -
 *  helper function to convert full command strings to their char
 *  representation.
 *
 * cmd_name - full string command name. Valid values are 'all', 'select',
 *       'insert', 'update' and 'delete'.
 */
export function parse_policy_command(cmd_name: Ptr): number {
  let polcmd: number = 0;
  if (cmd_name === null) {
    throw elog(21, $c, 113, 'parse_policy_command')("unrecognized policy command");
  }
  if (strcmp(cmd_name, $("all")) === 0) {
    polcmd = 42 /* \x2a */;
  } else if (strcmp(cmd_name, $("select")) === 0) {
    polcmd = ACL_SELECT_CHR;
  } else if (strcmp(cmd_name, $("insert")) === 0) {
    polcmd = ACL_INSERT_CHR;
  } else if (strcmp(cmd_name, $("update")) === 0) {
    polcmd = ACL_UPDATE_CHR;
  } else if (strcmp(cmd_name, $("delete")) === 0) {
    polcmd = ACL_DELETE_CHR;
  } else {
    throw elog(21, $c, 126, 'parse_policy_command')("unrecognized policy command");
  }
  return polcmd;
}

/**
 * policy_role_list_to_array
 *  helper function to convert a list of RoleSpecs to an array of
 *  role id Datums.
 */
export function policy_role_list_to_array(roles: List, num_roles: Arr<number>): Arr<Datum> {
  let role_oids: Arr<Datum> = null;
  let cell: ListCell = null;
  let i: number = 0;
  // Handle no roles being passed in as being for public
  if (roles === null) {
    num_roles[0] = 1;
    role_oids = newArray<Datum>(num_roles[0], 0);
    role_oids[0] = ObjectIdGetDatum(ACL_ID_PUBLIC);
    return role_oids;
  }
  num_roles[0] = list_length(roles);
  role_oids = newArray<Datum>(num_roles[0], 0);
  for (let cell__state = { l: roles, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const spec: RoleSpec = cell.ptr_value;
    // PUBLIC covers all roles, so it only makes sense alone.
    if (spec.roletype === ROLESPEC_PUBLIC) {
      if (num_roles[0] !== 1) {
        ereport(19, $c, 167, 'policy_role_list_to_array')?.(errcode(50856066), errmsg("ignoring specified roles other than PUBLIC"), errhint("All roles are members of the PUBLIC role."));
        num_roles[0] = 1;
      }
      role_oids[0] = ObjectIdGetDatum(ACL_ID_PUBLIC);
      return role_oids;
    } else {
      role_oids[i++] = ObjectIdGetDatum(get_rolespec_oid(spec, false));
    }
  }
  return role_oids;
}

/**
 * Load row security policy from the catalog, and store it in
 * the relation's relcache entry.
 *
 * Note that caller should have verified that pg_class.relrowsecurity
 * is true for this relation.
 */
export function RelationBuildRowSecurity(relation: RelationData): void {
  let rscxt: MemoryContextData = null;
  const oldcxt: MemoryContextData = CurrentMemoryContext;
  let rsdesc: RowSecurityDesc = null;
  let catalog: RelationData = null;
  let sscan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  // Create a memory context to hold everything associated with this
  // relation's row security policy.  This makes it easy to clean up during
  // a relcache flush.  However, to cover the possibility of an error
  // partway through, we don't make the context long-lived till we're done.
  rscxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("row security descriptor"), 0, 1024, 8192);
  MemoryContextSetIdentifier(rscxt, MemoryContextStrdup(rscxt, relation.rd_rel.relname.data));
  rsdesc = new RowSecurityDesc();
  rsdesc.rscxt = rscxt;
  // Now scan pg_policy for RLS policies associated with this relation.
  // Because we use the index on (polrelid, polname), we should consistently
  // visit the rel's policies in name order, at least when system indexes
  // aren't disabled.  This simplifies equalRSDesc().
  catalog = table_open(PolicyRelationId, AccessShareLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  sscan = systable_beginscan(catalog, PolicyPolrelidPolnameIndexId, true, null, 1, skey);
  while ((tuple = systable_getnext(sscan)) !== null) {
    const policy_form: FormData_pg_policy = FormData_pg_policy.of(GETSTRUCT(tuple));
    let policy: RowSecurityPolicy = null;
    let datum: Datum = 0;
    const isnull = [false];
    let str_value: Ptr = null;
    policy = new RowSecurityPolicy();
    // Note: we must be sure that pass-by-reference data gets copied into
    // rscxt.  We avoid making that context current over wider spans than
    // we have to, though.
    // Get policy command
    policy.polcmd = policy_form.polcmd;
    // Get policy, permissive or restrictive
    policy.permissive = policy_form.polpermissive;
    // Get policy name
    policy.policy_name = MemoryContextStrdup(rscxt, policy_form.polname.data);
    // Get policy roles
    datum = heap_getattr(tuple, Anum_pg_policy_polroles, catalog.rd_att, isnull);
    // shouldn't be null, but let's check for luck
    if (isnull[0]) {
      throw elog(21, $c, 265, 'RelationBuildRowSecurity')("unexpected null value in pg_policy.polroles");
    }
    MemoryContextSwitchTo(rscxt);
    policy.roles = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(datum)));
    MemoryContextSwitchTo(oldcxt);
    // Get policy qual
    datum = heap_getattr(tuple, Anum_pg_policy_polqual, catalog.rd_att, isnull);
    if (!isnull[0]) {
      str_value = text_to_cstring(DatumGetPointer(datum));
      MemoryContextSwitchTo(rscxt);
      policy.qual = stringToNode(str_value);
      MemoryContextSwitchTo(oldcxt);
      pfree(str_value);
    } else {
      policy.qual = null;
    }
    // Get WITH CHECK qual
    datum = heap_getattr(tuple, Anum_pg_policy_polwithcheck, catalog.rd_att, isnull);
    if (!isnull[0]) {
      str_value = text_to_cstring(DatumGetPointer(datum));
      MemoryContextSwitchTo(rscxt);
      policy.with_check_qual = stringToNode(str_value);
      MemoryContextSwitchTo(oldcxt);
      pfree(str_value);
    } else {
      policy.with_check_qual = null;
    }
    // We want to cache whether there are SubLinks in these expressions
    policy.hassublinks = checkExprHasSubLink(policy.qual as any as Node) || checkExprHasSubLink(policy.with_check_qual as any as Node);
    // Add this object to list.  For historical reasons, the list is built
    // in reverse order.
    MemoryContextSwitchTo(rscxt);
    rsdesc.policies = lcons(policy, rsdesc.policies);
    MemoryContextSwitchTo(oldcxt);
  }
  systable_endscan(sscan);
  table_close(catalog, AccessShareLock);
  // Success.  Reparent the descriptor's memory context under
  // CacheMemoryContext so that it will live indefinitely, then attach the
  // policy descriptor to the relcache entry.
  MemoryContextSetParent(rscxt, CacheMemoryContext);
  relation.rd_rsdesc = rsdesc;
}

/**
 * RemovePolicyById -
 *  remove a policy by its OID.  If a policy does not exist with the provided
 *  oid, then an error is raised.
 *
 * policy_id - the oid of the policy.
 */
export function RemovePolicyById(policy_id: Oid): void {
  let pg_policy_rel: RelationData = null;
  let sscan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let relid: Oid = 0;
  let rel: RelationData = null;
  pg_policy_rel = table_open(PolicyRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 1);
  // Find the policy to delete.
  ScanKeyInit(skey[0], Anum_pg_policy_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(policy_id));
  sscan = systable_beginscan(pg_policy_rel, PolicyOidIndexId, true, null, 1, firstOf(skey));
  tuple = systable_getnext(sscan);
  // If the policy exists, then remove it, otherwise raise an error.
  if (tuple === null) {
    throw elog(21, $c, 358, 'RemovePolicyById')("could not find tuple for policy %u", policy_id);
  }
  // Open and exclusive-lock the relation the policy belongs to.  (We need
  // exclusive lock to lock out queries that might otherwise depend on the
  // set of policies the rel has; furthermore we've got to hold the lock
  // till commit.)
  relid = FormData_pg_policy.of(GETSTRUCT(tuple)).polrelid;
  rel = table_open(relid, AccessExclusiveLock);
  if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 371, 'RemovePolicyById')(errcode(151027844), errmsg("\"%s\" is not a table", rel.rd_rel.relname.data));
  }
  if (!allowSystemTableMods && IsSystemRelation(rel)) {
    throw ereport(21, $c, 377, 'RemovePolicyById')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rel.rd_rel.relname.data));
  }
  CatalogTupleDelete(pg_policy_rel, tuple.t_self);
  systable_endscan(sscan);
  // Note that, unlike some of the other flags in pg_class, relrowsecurity
  // is not just an indication of if policies exist.  When relrowsecurity is
  // set by a user, then all access to the relation must be through a
  // policy.  If no policy is defined for the relation then a default-deny
  // policy is created and all records are filtered (except for queries from
  // the owner).
  CacheInvalidateRelcache(rel);
  table_close(rel, NoLock);
  // Clean up
  table_close(pg_policy_rel, RowExclusiveLock);
}

/**
 * RemoveRoleFromObjectPolicy -
 *  remove a role from a policy's applicable-roles list.
 *
 * Returns true if the role was successfully removed from the policy.
 * Returns false if the role was not removed because it would have left
 * polroles empty (which is disallowed, though perhaps it should not be).
 * On false return, the caller should instead drop the policy altogether.
 * Note that a warning is raised and true is returned if we don't own the
 * table, as the policy should be left alone in that case.
 *
 * roleid - the oid of the role to remove
 * classid - should always be PolicyRelationId
 * policy_id - the oid of the policy.
 */
export function RemoveRoleFromObjectPolicy(roleid: Oid, classid: Oid, policy_id: Oid): boolean {
  let pg_policy_rel: RelationData = null;
  let sscan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let relid: Oid = 0;
  let policy_roles: ArrayType = null;
  let roles_datum: Datum = 0;
  let roles: Arr<Oid> = null;
  let num_roles: number = 0;
  let role_oids: Arr<Datum> = null;
  const attr_isnull = [false];
  let keep_policy: boolean = true;
  let i: number = 0;
  let j: number = 0;
  pg_policy_rel = table_open(PolicyRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 1);
  // Find the policy to update.
  ScanKeyInit(skey[0], Anum_pg_policy_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(policy_id));
  sscan = systable_beginscan(pg_policy_rel, PolicyOidIndexId, true, null, 1, firstOf(skey));
  tuple = systable_getnext(sscan);
  // Raise an error if we don't find the policy.
  if (tuple === null) {
    throw elog(21, $c, 454, 'RemoveRoleFromObjectPolicy')("could not find tuple for policy %u", policy_id);
  }
  // Identify rel the policy belongs to
  relid = FormData_pg_policy.of(GETSTRUCT(tuple)).polrelid;
  // Only the table owner can remove the role from the policy, so leave it
  // alone if we aren't the owner.
  if (!object_ownercheck(RelationRelationId, relid, GetUserId())) {
    ereport(19, $c, 465, 'RemoveRoleFromObjectPolicy')?.(errcode(100663360), errmsg("role \"%s\" could not be removed from policy \"%s\" for table \"%s\"", GetUserNameFromId(roleid, false), FormData_pg_policy.of(GETSTRUCT(tuple)).polname.data, get_rel_name(relid)));
    systable_endscan(sscan);
    table_close(pg_policy_rel, RowExclusiveLock);
    return true;
  }
  // Get the current set of roles
  roles_datum = heap_getattr(tuple, Anum_pg_policy_polroles, pg_policy_rel.rd_att, attr_isnull);
  policy_roles = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(roles_datum)));
  roles = arrAt(policy_roles.$add(policy_roles.dataoffset !== 0 ? policy_roles.dataoffset : alignDown(ArrayType.$size + 8 * policy_roles.ndim + 7, 8)), "u32");
  num_roles = readI32(policy_roles.$add(ArrayType.$size));
  // Rebuild the polroles array, without any mentions of the target role.
  // Ordinarily there'd be exactly one, but we must cope with duplicate
  // mentions, since CREATE/ALTER POLICY historically have allowed that.
  role_oids = newArray<Datum>(num_roles, 0);
  for (i = 0, j = 0; i < num_roles; i++) {
    if (roles[i] !== roleid) {
      role_oids[j++] = ObjectIdGetDatum(roles[i]);
    }
  }
  num_roles = j;
  // If any roles remain, update the policy entry.
  if (num_roles > 0) {
    let role_ids: ArrayType = null;
    let new_tuple: HeapTupleData = null;
    let reltup: HeapTupleData = null;
    const values = newArray<Datum>(8, 0);
    // zero-clear
    fillAs(values, "datum", 0, 64);
    const replaces = newArray(8, false);
    fillAs(replaces, "bool", 0, 8);
    const isnull = newArray(8, false);
    fillAs(isnull, "bool", 0, 8);
    // This is the array for the new tuple
    role_ids = construct_array_builtin(role_oids, num_roles, OIDOID);
    replaces[Anum_pg_policy_polroles - 1] = true;
    values[Anum_pg_policy_polroles - 1] = role_ids ?? 0;
    new_tuple = heap_modify_tuple(tuple, pg_policy_rel.rd_att, values, isnull, replaces);
    CatalogTupleUpdate(pg_policy_rel, new_tuple.t_self, new_tuple);
    // Remove all the old shared dependencies (roles)
    deleteSharedDependencyRecordsFor(PolicyRelationId, policy_id, 0);
    const myself = new ObjectAddress();
    // Record the new shared dependencies (roles)
    myself.classId = PolicyRelationId;
    myself.objectId = policy_id;
    myself.objectSubId = 0;
    const target = new ObjectAddress();
    target.classId = AuthIdRelationId;
    target.objectSubId = 0;
    for (i = 0; i < num_roles; i++) {
      target.objectId = DatumGetObjectId(role_oids[i]);
      // no need for dependency on the public role
      if (target.objectId !== ACL_ID_PUBLIC) {
        recordSharedDependencyOn(myself, target, SHARED_DEPENDENCY_POLICY);
      }
    }
    if (object_access_hook) {
      RunObjectPostAlterHook(3256, policy_id, 0, 0, false);
    }
    heap_freetuple(new_tuple);
    // Make updates visible
    CommandCounterIncrement();
    // Invalidate relcache entry for rel the policy belongs to, to force
    // redoing any dependent plans.  In case of a race condition where the
    // rel was just dropped, we need do nothing.
    reltup = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
    if (reltup !== null) {
      CacheInvalidateRelcacheByTuple(reltup);
      ReleaseSysCache(reltup);
    }
  } else {
    // No roles would remain, so drop the policy instead.
    keep_policy = false;
  }
  // Clean up.
  systable_endscan(sscan);
  table_close(pg_policy_rel, RowExclusiveLock);
  return keep_policy;
}

/**
 * CreatePolicy -
 *  handles the execution of the CREATE POLICY command.
 *
 * stmt - the CreatePolicyStmt that describes the policy to create.
 */
export function CreatePolicy(stmt: CreatePolicyStmt): ObjectAddress {
  let pg_policy_rel: RelationData = null;
  let policy_id: Oid = 0;
  let target_table: RelationData = null;
  let table_id: Oid = 0;
  let polcmd: number = 0;
  let role_oids: Arr<Datum> = null;
  const nitems = [0];
  let role_ids: ArrayType = null;
  let qual_pstate: ParseState = null;
  let with_check_pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  let qual: Node = null;
  let with_check_qual: Node = null;
  let sscan: SysScanDescData = null;
  let policy_tuple: HeapTupleData = null;
  let i: number = 0;
  // Parse command
  polcmd = parse_policy_command(stmt.cmd_name);
  // If the command is SELECT or DELETE then WITH CHECK should be NULL.
  if ((polcmd === ACL_SELECT_CHR || polcmd === ACL_DELETE_CHR) && stmt.with_check !== null) {
    throw ereport(21, $c, 622, 'CreatePolicy')(errcode(16801924), errmsg("WITH CHECK cannot be applied to SELECT or DELETE"));
  }
  // If the command is INSERT then WITH CHECK should be the only expression
  // provided.
  if (polcmd === ACL_INSERT_CHR && stmt.qual !== null) {
    throw ereport(21, $c, 631, 'CreatePolicy')(errcode(16801924), errmsg("only WITH CHECK expression allowed for INSERT"));
  }
  // Collect role ids
  role_oids = policy_role_list_to_array(stmt.roles, nitems);
  role_ids = construct_array_builtin(role_oids, nitems[0], OIDOID);
  // Parse the supplied clause
  qual_pstate = make_parsestate(null);
  with_check_pstate = make_parsestate(null);
  const values = newArray<Datum>(8, 0);
  // zero-clear
  fillAs(values, "datum", 0, 64);
  const isnull = newArray(8, false);
  fillAs(isnull, "bool", 0, 8);
  // Get id of table.  Also handles permissions checks.
  table_id = RangeVarGetRelidExtended(stmt.table, AccessExclusiveLock, 0, RangeVarCallbackForPolicy, stmt);
  // Open target_table to build quals. No additional lock is necessary.
  target_table = relation_open(table_id, NoLock);
  // Add for the regular security quals
  nsitem = addRangeTableEntryForRelation(qual_pstate, target_table, AccessShareLock, null, false, false);
  addNSItemToQuery(qual_pstate, nsitem, false, true, true);
  // Add for the with-check quals
  nsitem = addRangeTableEntryForRelation(with_check_pstate, target_table, AccessShareLock, null, false, false);
  addNSItemToQuery(with_check_pstate, nsitem, false, true, true);
  qual = transformWhereClause(qual_pstate, stmt.qual, EXPR_KIND_POLICY, $("POLICY"));
  with_check_qual = transformWhereClause(with_check_pstate, stmt.with_check, EXPR_KIND_POLICY, $("POLICY"));
  // Fix up collation information
  assign_expr_collations(qual_pstate, qual);
  assign_expr_collations(with_check_pstate, with_check_qual);
  // Open pg_policy catalog
  pg_policy_rel = table_open(PolicyRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 2);
  // Set key - policy's relation id.
  ScanKeyInit(skey[0], Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(table_id));
  // Set key - policy's name.
  ScanKeyInit(skey[1], Anum_pg_policy_polname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.policy_name));
  sscan = systable_beginscan(pg_policy_rel, PolicyPolrelidPolnameIndexId, true, null, 2, firstOf(skey));
  policy_tuple = systable_getnext(sscan);
  // Complain if the policy name already exists for the table
  if (policy_tuple !== null) {
    throw ereport(21, $c, 705, 'CreatePolicy')(errcode(290948), errmsg("policy \"%s\" for table \"%s\" already exists", stmt.policy_name, target_table.rd_rel.relname.data));
  }
  policy_id = GetNewOidWithIndex(pg_policy_rel, PolicyOidIndexId, Anum_pg_policy_oid);
  values[Anum_pg_policy_oid - 1] = ObjectIdGetDatum(policy_id);
  values[Anum_pg_policy_polrelid - 1] = ObjectIdGetDatum(table_id);
  values[Anum_pg_policy_polname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(stmt.policy_name));
  values[Anum_pg_policy_polcmd - 1] = CharGetDatum(polcmd);
  values[Anum_pg_policy_polpermissive - 1] = BoolGetDatum(stmt.permissive);
  values[Anum_pg_policy_polroles - 1] = role_ids ?? 0;
  // Add qual if present.
  if (qual) {
    values[Anum_pg_policy_polqual - 1] = cstring_to_text(nodeToString(qual)) ?? 0;
  } else {
    isnull[Anum_pg_policy_polqual - 1] = true;
  }
  // Add WITH CHECK qual if present
  if (with_check_qual) {
    values[Anum_pg_policy_polwithcheck - 1] = cstring_to_text(nodeToString(with_check_qual)) ?? 0;
  } else {
    isnull[Anum_pg_policy_polwithcheck - 1] = true;
  }
  policy_tuple = heap_form_tuple(pg_policy_rel.rd_att, values, isnull);
  CatalogTupleInsert(pg_policy_rel, policy_tuple);
  const target = new ObjectAddress();
  // Record Dependencies
  target.classId = RelationRelationId;
  target.objectId = table_id;
  target.objectSubId = 0;
  const myself = new ObjectAddress();
  myself.classId = PolicyRelationId;
  myself.objectId = policy_id;
  myself.objectSubId = 0;
  recordDependencyOn(myself, target, DEPENDENCY_AUTO);
  CheckUsageOnTypesInExpr(qual, qual_pstate.p_rtable, GetUserId());
  recordDependencyOnExpr(myself, qual, qual_pstate.p_rtable, DEPENDENCY_NORMAL);
  CheckUsageOnTypesInExpr(with_check_qual, with_check_pstate.p_rtable, GetUserId());
  recordDependencyOnExpr(myself, with_check_qual, with_check_pstate.p_rtable, DEPENDENCY_NORMAL);
  // Register role dependencies
  target.classId = AuthIdRelationId;
  target.objectSubId = 0;
  for (i = 0; i < nitems[0]; i++) {
    target.objectId = DatumGetObjectId(role_oids[i]);
    // no dependency if public
    if (target.objectId !== ACL_ID_PUBLIC) {
      recordSharedDependencyOn(myself, target, SHARED_DEPENDENCY_POLICY);
    }
  }
  if (object_access_hook) {
    RunObjectPostCreateHook(3256, policy_id, 0, false);
  }
  // Invalidate Relation Cache
  CacheInvalidateRelcache(target_table);
  // Clean up.
  heap_freetuple(policy_tuple);
  free_parsestate(qual_pstate);
  free_parsestate(with_check_pstate);
  systable_endscan(sscan);
  relation_close(target_table, NoLock);
  table_close(pg_policy_rel, RowExclusiveLock);
  return myself;
}

/**
 * AlterPolicy -
 *  handles the execution of the ALTER POLICY command.
 *
 * stmt - the AlterPolicyStmt that describes the policy and how to alter it.
 */
export function AlterPolicy(stmt: AlterPolicyStmt): ObjectAddress {
  let pg_policy_rel: RelationData = null;
  let policy_id: Oid = 0;
  let target_table: RelationData = null;
  let table_id: Oid = 0;
  let role_oids: Arr<Datum> = null;
  const nitems = [0];
  let role_ids: ArrayType = null;
  let qual_parse_rtable: List = null;
  let with_check_parse_rtable: List = null;
  let qual: Node = null;
  let with_check_qual: Node = null;
  let sscan: SysScanDescData = null;
  let policy_tuple: HeapTupleData = null;
  let new_tuple: HeapTupleData = null;
  let polcmd_datum: Datum = 0;
  let polcmd: number = 0;
  const polcmd_isnull = [false];
  let i: number = 0;
  // Parse role_ids
  if (stmt.roles !== null) {
    role_oids = policy_role_list_to_array(stmt.roles, nitems);
    role_ids = construct_array_builtin(role_oids, nitems[0], OIDOID);
  }
  // Get id of table.  Also handles permissions checks.
  table_id = RangeVarGetRelidExtended(stmt.table, AccessExclusiveLock, 0, RangeVarCallbackForPolicy, stmt);
  target_table = relation_open(table_id, NoLock);
  // Parse the using policy clause
  if (stmt.qual) {
    let nsitem: ParseNamespaceItem = null;
    const qual_pstate: ParseState = make_parsestate(null);
    nsitem = addRangeTableEntryForRelation(qual_pstate, target_table, AccessShareLock, null, false, false);
    addNSItemToQuery(qual_pstate, nsitem, false, true, true);
    qual = transformWhereClause(qual_pstate, stmt.qual, EXPR_KIND_POLICY, $("POLICY"));
    // Fix up collation information
    assign_expr_collations(qual_pstate, qual);
    qual_parse_rtable = qual_pstate.p_rtable;
    free_parsestate(qual_pstate);
  }
  // Parse the with-check policy clause
  if (stmt.with_check) {
    let nsitem: ParseNamespaceItem = null;
    const with_check_pstate: ParseState = make_parsestate(null);
    nsitem = addRangeTableEntryForRelation(with_check_pstate, target_table, AccessShareLock, null, false, false);
    addNSItemToQuery(with_check_pstate, nsitem, false, true, true);
    with_check_qual = transformWhereClause(with_check_pstate, stmt.with_check, EXPR_KIND_POLICY, $("POLICY"));
    // Fix up collation information
    assign_expr_collations(with_check_pstate, with_check_qual);
    with_check_parse_rtable = with_check_pstate.p_rtable;
    free_parsestate(with_check_pstate);
  }
  const values = newArray<Datum>(8, 0);
  // zero-clear
  fillAs(values, "datum", 0, 64);
  const replaces = newArray(8, false);
  fillAs(replaces, "bool", 0, 8);
  const isnull = newArray(8, false);
  fillAs(isnull, "bool", 0, 8);
  // Find policy to update.
  pg_policy_rel = table_open(PolicyRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 2);
  // Set key - policy's relation id.
  ScanKeyInit(skey[0], Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(table_id));
  // Set key - policy's name.
  ScanKeyInit(skey[1], Anum_pg_policy_polname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.policy_name));
  sscan = systable_beginscan(pg_policy_rel, PolicyPolrelidPolnameIndexId, true, null, 2, firstOf(skey));
  policy_tuple = systable_getnext(sscan);
  // Check that the policy is found, raise an error if not.
  if (policy_tuple === null) {
    throw ereport(21, $c, 909, 'AlterPolicy')(errcode(67137668), errmsg("policy \"%s\" for table \"%s\" does not exist", stmt.policy_name, target_table.rd_rel.relname.data));
  }
  // Get policy command
  polcmd_datum = heap_getattr(policy_tuple, Anum_pg_policy_polcmd, pg_policy_rel.rd_att, polcmd_isnull);
  polcmd = DatumGetChar(polcmd_datum);
  // If the command is SELECT or DELETE then WITH CHECK should be NULL.
  if ((polcmd === ACL_SELECT_CHR || polcmd === ACL_DELETE_CHR) && stmt.with_check !== null) {
    throw ereport(21, $c, 927, 'AlterPolicy')(errcode(16801924), errmsg("only USING expression allowed for SELECT, DELETE"));
  }
  // If the command is INSERT then WITH CHECK should be the only expression
  // provided.
  if (polcmd === ACL_INSERT_CHR && stmt.qual !== null) {
    throw ereport(21, $c, 937, 'AlterPolicy')(errcode(16801924), errmsg("only WITH CHECK expression allowed for INSERT"));
  }
  policy_id = FormData_pg_policy.of(GETSTRUCT(policy_tuple)).oid;
  if (role_ids !== null) {
    replaces[Anum_pg_policy_polroles - 1] = true;
    values[Anum_pg_policy_polroles - 1] = role_ids ?? 0;
  } else {
    let roles: Arr<Oid> = null;
    let roles_datum: Datum = 0;
    const attr_isnull = [false];
    let policy_roles: ArrayType = null;
    // We need to pull the set of roles this policy applies to from what's
    // in the catalog, so that we can recreate the dependencies correctly
    // for the policy.
    roles_datum = heap_getattr(policy_tuple, Anum_pg_policy_polroles, pg_policy_rel.rd_att, attr_isnull);
    policy_roles = ArrayType.of(pg_detoast_datum_copy(DatumGetPointer(roles_datum)));
    roles = arrAt(policy_roles.$add(policy_roles.dataoffset !== 0 ? policy_roles.dataoffset : alignDown(ArrayType.$size + 8 * policy_roles.ndim + 7, 8)), "u32");
    nitems[0] = readI32(policy_roles.$add(ArrayType.$size));
    role_oids = newArray<Datum>(nitems[0], 0);
    for (i = 0; i < nitems[0]; i++) {
      role_oids[i] = ObjectIdGetDatum(roles[i]);
    }
  }
  if (qual !== null) {
    replaces[Anum_pg_policy_polqual - 1] = true;
    values[Anum_pg_policy_polqual - 1] = cstring_to_text(nodeToString(qual)) ?? 0;
  } else {
    let value_datum: Datum = 0;
    const attr_isnull = [false];
    // We need to pull the USING expression and build the range table for
    // the policy from what's in the catalog, so that we can recreate the
    // dependencies correctly for the policy.
    // Check if the policy has a USING expr
    value_datum = heap_getattr(policy_tuple, Anum_pg_policy_polqual, pg_policy_rel.rd_att, attr_isnull);
    if (!attr_isnull[0]) {
      let qual_value: Ptr = null;
      let qual_pstate: ParseState = null;
      // parsestate is built just to build the range table
      qual_pstate = make_parsestate(null);
      qual_value = text_to_cstring(DatumGetPointer(value_datum));
      qual = stringToNode(qual_value);
      // Add this rel to the parsestate's rangetable, for dependencies
      addRangeTableEntryForRelation(qual_pstate, target_table, AccessShareLock, null, false, false);
      qual_parse_rtable = qual_pstate.p_rtable;
      free_parsestate(qual_pstate);
    }
  }
  if (with_check_qual !== null) {
    replaces[Anum_pg_policy_polwithcheck - 1] = true;
    values[Anum_pg_policy_polwithcheck - 1] = cstring_to_text(nodeToString(with_check_qual)) ?? 0;
  } else {
    let value_datum: Datum = 0;
    const attr_isnull = [false];
    // We need to pull the WITH CHECK expression and build the range table
    // for the policy from what's in the catalog, so that we can recreate
    // the dependencies correctly for the policy.
    // Check if the policy has a WITH CHECK expr
    value_datum = heap_getattr(policy_tuple, Anum_pg_policy_polwithcheck, pg_policy_rel.rd_att, attr_isnull);
    if (!attr_isnull[0]) {
      let with_check_value: Ptr = null;
      let with_check_pstate: ParseState = null;
      // parsestate is built just to build the range table
      with_check_pstate = make_parsestate(null);
      with_check_value = text_to_cstring(DatumGetPointer(value_datum));
      with_check_qual = stringToNode(with_check_value);
      // Add this rel to the parsestate's rangetable, for dependencies
      addRangeTableEntryForRelation(with_check_pstate, target_table, AccessShareLock, null, false, false);
      with_check_parse_rtable = with_check_pstate.p_rtable;
      free_parsestate(with_check_pstate);
    }
  }
  new_tuple = heap_modify_tuple(policy_tuple, pg_policy_rel.rd_att, values, isnull, replaces);
  CatalogTupleUpdate(pg_policy_rel, new_tuple.t_self, new_tuple);
  // Update Dependencies.
  deleteDependencyRecordsFor(PolicyRelationId, policy_id, false);
  const target = new ObjectAddress();
  // Record Dependencies
  target.classId = RelationRelationId;
  target.objectId = table_id;
  target.objectSubId = 0;
  const myself = new ObjectAddress();
  myself.classId = PolicyRelationId;
  myself.objectId = policy_id;
  myself.objectSubId = 0;
  recordDependencyOn(myself, target, DEPENDENCY_AUTO);
  if (stmt.qual) {
    CheckUsageOnTypesInExpr(qual, qual_parse_rtable, GetUserId());
  }
  recordDependencyOnExpr(myself, qual, qual_parse_rtable, DEPENDENCY_NORMAL);
  if (stmt.with_check) {
    CheckUsageOnTypesInExpr(with_check_qual, with_check_parse_rtable, GetUserId());
  }
  recordDependencyOnExpr(myself, with_check_qual, with_check_parse_rtable, DEPENDENCY_NORMAL);
  // Register role dependencies
  deleteSharedDependencyRecordsFor(PolicyRelationId, policy_id, 0);
  target.classId = AuthIdRelationId;
  target.objectSubId = 0;
  for (i = 0; i < nitems[0]; i++) {
    target.objectId = DatumGetObjectId(role_oids[i]);
    // no dependency if public
    if (target.objectId !== ACL_ID_PUBLIC) {
      recordSharedDependencyOn(myself, target, SHARED_DEPENDENCY_POLICY);
    }
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(3256, policy_id, 0, 0, false);
  }
  heap_freetuple(new_tuple);
  // Invalidate Relation Cache
  CacheInvalidateRelcache(target_table);
  // Clean up.
  systable_endscan(sscan);
  relation_close(target_table, NoLock);
  table_close(pg_policy_rel, RowExclusiveLock);
  return myself;
}

/**
 * rename_policy -
 *  change the name of a policy on a relation
 */
export function rename_policy(stmt: RenameStmt): ObjectAddress {
  let pg_policy_rel: RelationData = null;
  let target_table: RelationData = null;
  let table_id: Oid = 0;
  let opoloid: Oid = 0;
  let sscan: SysScanDescData = null;
  let policy_tuple: HeapTupleData = null;
  // Get id of table.  Also handles permissions checks.
  table_id = RangeVarGetRelidExtended(stmt.relation, AccessExclusiveLock, 0, RangeVarCallbackForPolicy, stmt);
  target_table = relation_open(table_id, NoLock);
  pg_policy_rel = table_open(PolicyRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 2);
  // First pass -- check for conflict
  // Add key - policy's relation id.
  ScanKeyInit(skey[0], Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(table_id));
  // Add key - policy's name.
  ScanKeyInit(skey[1], Anum_pg_policy_polname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.newname));
  sscan = systable_beginscan(pg_policy_rel, PolicyPolrelidPolnameIndexId, true, null, 2, firstOf(skey));
  if (systable_getnext(sscan) !== null) {
    throw ereport(21, $c, 1165, 'rename_policy')(errcode(290948), errmsg("policy \"%s\" for table \"%s\" already exists", stmt.newname, target_table.rd_rel.relname.data));
  }
  systable_endscan(sscan);
  // Second pass -- find existing policy and update
  // Add key - policy's relation id.
  ScanKeyInit(skey[0], Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(table_id));
  // Add key - policy's name.
  ScanKeyInit(skey[1], Anum_pg_policy_polname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.subname));
  sscan = systable_beginscan(pg_policy_rel, PolicyPolrelidPolnameIndexId, true, null, 2, firstOf(skey));
  policy_tuple = systable_getnext(sscan);
  // Complain if we did not find the policy
  if (policy_tuple === null) {
    throw ereport(21, $c, 1193, 'rename_policy')(errcode(67137668), errmsg("policy \"%s\" for table \"%s\" does not exist", stmt.subname, target_table.rd_rel.relname.data));
  }
  opoloid = FormData_pg_policy.of(GETSTRUCT(policy_tuple)).oid;
  policy_tuple = heap_copytuple(policy_tuple);
  namestrcpy(FormData_pg_policy.of(GETSTRUCT(policy_tuple)).polname, stmt.newname);
  CatalogTupleUpdate(pg_policy_rel, policy_tuple.t_self, policy_tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(3256, opoloid, 0, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 3256;
  address.objectId = opoloid;
  address.objectSubId = 0;
  // Invalidate relation's relcache entry so that other backends (and this
  // one too!) are sent SI message to make them rebuild relcache entries.
  // (Ideally this should happen automatically...)
  CacheInvalidateRelcache(target_table);
  // Clean up.
  systable_endscan(sscan);
  table_close(pg_policy_rel, RowExclusiveLock);
  relation_close(target_table, NoLock);
  return address;
}

/**
 * get_relation_policy_oid - Look up a policy by name to find its OID
 *
 * If missing_ok is false, throw an error if policy not found.  If
 * true, just return InvalidOid.
 */
export function get_relation_policy_oid(relid: Oid, policy_name: Ptr, missing_ok: boolean): Oid {
  let pg_policy_rel: RelationData = null;
  let sscan: SysScanDescData = null;
  let policy_tuple: HeapTupleData = null;
  let policy_oid: Oid = 0;
  pg_policy_rel = table_open(PolicyRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 2);
  // Add key - policy's relation id.
  ScanKeyInit(skey[0], Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  // Add key - policy's name.
  ScanKeyInit(skey[1], Anum_pg_policy_polname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(policy_name));
  sscan = systable_beginscan(pg_policy_rel, PolicyPolrelidPolnameIndexId, true, null, 2, firstOf(skey));
  policy_tuple = systable_getnext(sscan);
  if (policy_tuple === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 1264, 'get_relation_policy_oid')(errcode(67137668), errmsg("policy \"%s\" for table \"%s\" does not exist", policy_name, get_rel_name(relid)));
    }
    policy_oid = InvalidOid;
  } else {
    policy_oid = FormData_pg_policy.of(GETSTRUCT(policy_tuple)).oid;
  }
  // Clean up.
  systable_endscan(sscan);
  table_close(pg_policy_rel, AccessShareLock);
  return policy_oid;
}

/** relation_has_policies - Determine if relation has any policies */
export function relation_has_policies(rel: RelationData): boolean {
  let catalog: RelationData = null;
  let sscan: SysScanDescData = null;
  let policy_tuple: HeapTupleData = null;
  let ret: boolean = false;
  catalog = table_open(PolicyRelationId, AccessShareLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_policy_polrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  sscan = systable_beginscan(catalog, PolicyPolrelidPolnameIndexId, true, null, 1, skey);
  policy_tuple = systable_getnext(sscan);
  if (policy_tuple !== null) {
    ret = true;
  }
  systable_endscan(sscan);
  table_close(catalog, AccessShareLock);
  return ret;
}
