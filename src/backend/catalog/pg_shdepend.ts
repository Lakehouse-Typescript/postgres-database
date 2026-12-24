// pg_shdepend.c
//   routines to support manipulation of the pg_shdepend relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_shdepend.c
import { heap_copytuple, heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext, systable_recheck_tuple } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { RemoveRoleFromInitPriv, RemoveRoleFromObjectACL, ReplaceRoleInInitPriv } from './aclchk.ts';
import { IsPinnedObject, IsSharedRelation } from './catalog.ts';
import { AcquireDeletionLock, ReleaseDeletionLock, add_exact_object_address, free_object_addresses, new_object_addresses, performMultipleDeletions, sort_object_addresses } from './dependency.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate, CatalogTuplesMultiInsertWithInfo } from './indexing.ts';
import { getObjectDescription } from './objectaddress.ts';
import { AlterObjectOwner_internal } from '../commands/alter.ts';
import { have_createdb_privilege } from '../commands/dbcommands.ts';
import { AlterEventTriggerOwner_oid } from '../commands/event_trigger.ts';
import { AlterForeignDataWrapperOwner_oid, AlterForeignServerOwner_oid } from '../commands/foreigncmds.ts';
import { RemoveRoleFromObjectPolicy } from '../commands/policy.ts';
import { AlterPublicationOwner_oid } from '../commands/publicationcmds.ts';
import { AlterSchemaOwner_oid } from '../commands/schemacmds.ts';
import { AlterSubscriptionOwner_oid } from '../commands/subscriptioncmds.ts';
import { ATExecChangeOwner } from '../commands/tablecmds.ts';
import { get_tablespace_name } from '../commands/tablespace.ts';
import { AlterTypeOwner_oid } from '../commands/typecmds.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, TTSOpsHeapTuple } from '../executor/execTuples.ts';
import { lappend, list_free_deep } from '../nodes/list.ts';
import { LockSharedObject, UnlockSharedObject } from '../storage/lmgr/lmgr.ts';
import { get_database_name } from '../utils/cache/lsyscache.ts';
import { SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { MyDatabaseId } from '../utils/init/globals.ts';
import { Mode } from '../utils/init/miscinit.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../utils/mmgr/mcxt.ts';
import { appendStringInfo, appendStringInfoChar, initStringInfo } from '../../common/stringinfo.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { SHARED_DEPENDENCY_ACL, SHARED_DEPENDENCY_INITACL, SHARED_DEPENDENCY_INVALID, SHARED_DEPENDENCY_OWNER, SHARED_DEPENDENCY_POLICY, SHARED_DEPENDENCY_TABLESPACE } from '../../include/catalog/dependency.ts';
import { MAX_CATALOG_MULTI_INSERT_BYTES } from '../../include/catalog/indexing.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AuthMemRelationId } from '../../include/catalog/pg_auth_members_d.ts';
import { AuthIdRelationId } from '../../include/catalog/pg_authid_d.ts';
import { RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { CollationRelationId } from '../../include/catalog/pg_collation_d.ts';
import { ConversionRelationId } from '../../include/catalog/pg_conversion_d.ts';
import { DatabaseRelationId } from '../../include/catalog/pg_database_d.ts';
import { DefaultAclRelationId } from '../../include/catalog/pg_default_acl_d.ts';
import { EventTriggerRelationId } from '../../include/catalog/pg_event_trigger_d.ts';
import { ExtensionRelationId } from '../../include/catalog/pg_extension_d.ts';
import { ForeignDataWrapperRelationId } from '../../include/catalog/pg_foreign_data_wrapper_d.ts';
import { ForeignServerRelationId } from '../../include/catalog/pg_foreign_server_d.ts';
import { LanguageRelationId } from '../../include/catalog/pg_language_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { OperatorClassRelationId } from '../../include/catalog/pg_opclass_d.ts';
import { OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { OperatorFamilyRelationId } from '../../include/catalog/pg_opfamily_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { PublicationRelationId } from '../../include/catalog/pg_publication_d.ts';
import { FormData_pg_shdepend } from '../../include/catalog/pg_shdepend.ts';
import { Anum_pg_shdepend_classid, Anum_pg_shdepend_dbid, Anum_pg_shdepend_deptype, Anum_pg_shdepend_objid, Anum_pg_shdepend_objsubid, Anum_pg_shdepend_refclassid, Anum_pg_shdepend_refobjid, SharedDependDependerIndexId, SharedDependReferenceIndexId, SharedDependRelationId } from '../../include/catalog/pg_shdepend_d.ts';
import { StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { DEFAULTTABLESPACE_OID, TableSpaceRelationId } from '../../include/catalog/pg_tablespace_d.ts';
import { TSConfigRelationId } from '../../include/catalog/pg_ts_config_d.ts';
import { TSDictionaryRelationId } from '../../include/catalog/pg_ts_dict_d.ts';
import { TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { UserMappingRelationId } from '../../include/catalog/pg_user_mapping_d.ts';
import { AUTHOID } from '../../include/catalog/syscache_ids.ts';
import { ExecClearTuple } from '../../include/executor/tuptable.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, AccessShareLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, allocObjs, assignAs, bare, elemAt, fillAs, firstOf, newArray, reallocOf, sizeof, toInt8, typed } from '../../runtime/c.ts';
import { CharGetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { SharedDependencyType } from '../../include/catalog/dependency.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { DropBehavior } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const MAX_REPORTED_DEPS = 100;
export const LOCAL_OBJECT: number = 0;
export const SHARED_OBJECT: number = 1;
export const REMOTE_OBJECT: number = 2;

export type SharedDependencyObjectType = number;

export class ShDependObjectInfo extends bare(ObjectAddress) {
  deptype: number = 0;
  objtype: number = 0;
  constructor() { super(); this.classId = 0; this.objectId = 0; this.objectSubId = 0; }
  $copy(s: any): void { super.$copy(s); this.deptype = s.deptype; this.objtype = s.objtype; }
  $clear(): void { super.$clear(); this.deptype = 0; this.objtype = 0; }
  static at(p: ShDependObjectInfo, i: number): ShDependObjectInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["deptype", 12, "i8", 0], ["objtype", 16, "e32", 0]];
}

/** A struct to keep track of dependencies found in other databases. */
export class remoteDep extends Struct {
  dbOid: Oid = 0;
  count: number = 0;
  $copy(s: any): void { this.dbOid = s.dbOid; this.count = s.count; }
  $clear(): void { this.dbOid = 0; this.count = 0; }
  static at(p: remoteDep, i: number): remoteDep { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["dbOid", 0, "u32", 0], ["count", 4, "i32", 0]];
}

/** For error reports. */
const $c = 'pg_shdepend.c';

/**
 * recordSharedDependencyOn
 *
 * Record a dependency between 2 objects via their respective ObjectAddresses.
 * The first argument is the dependent object, the second the one it
 * references (which must be a shared object).
 *
 * This locks the referenced object and makes sure it still exists.
 * Then it creates an entry in pg_shdepend.  The lock is kept until
 * the end of the transaction.
 *
 * Dependencies on pinned objects are not recorded.
 */
export function recordSharedDependencyOn(depender: ObjectAddress, referenced: ObjectAddress, deptype: SharedDependencyType): void {
  let sdepRel: RelationData = null;
  // Objects in pg_shdepend can't have SubIds.
  // During bootstrap, do nothing since pg_shdepend may not exist yet.
  // initdb will fill in appropriate pg_shdepend entries after bootstrap.
  if (Mode === BootstrapProcessing) {
    return;
  }
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  // If the referenced object is pinned, do nothing.
  if (!IsPinnedObject(referenced.classId, referenced.objectId)) {
    shdepAddDependency(sdepRel, depender.classId, depender.objectId, depender.objectSubId, referenced.classId, referenced.objectId, deptype);
  }
  table_close(sdepRel, RowExclusiveLock);
}

/**
 * recordDependencyOnOwner
 *
 * A convenient wrapper of recordSharedDependencyOn -- register the specified
 * user as owner of the given object.
 *
 * Note: it's the caller's responsibility to ensure that there isn't an owner
 * entry for the object already.
 */
export function recordDependencyOnOwner(classId: Oid, objectId: Oid, owner: Oid): void {
  const myself = new ObjectAddress();
  myself.classId = classId;
  myself.objectId = objectId;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = AuthIdRelationId;
  referenced.objectId = owner;
  referenced.objectSubId = 0;
  recordSharedDependencyOn(myself, referenced, SHARED_DEPENDENCY_OWNER);
}

/**
 * shdepChangeDep
 *
 * Update shared dependency records to account for an updated referenced
 * object.  This is an internal workhorse for operations such as changing
 * an object's owner.
 *
 * There must be no more than one existing entry for the given dependent
 * object and dependency type!  So in practice this can only be used for
 * updating SHARED_DEPENDENCY_OWNER and SHARED_DEPENDENCY_TABLESPACE
 * entries, which should have that property.
 *
 * If there is no previous entry, we assume it was referencing a PINned
 * object, so we create a new entry.  If the new referenced object is
 * PINned, we don't create an entry (and drop the old one, if any).
 * (For tablespaces, we don't record dependencies in certain cases, so
 * there are other possible reasons for entries to be missing.)
 *
 * sdepRel must be the pg_shdepend relation, already opened and suitably
 * locked.
 */
export function shdepChangeDep(sdepRel: RelationData, classid: Oid, objid: Oid, objsubid: number, refclassid: Oid, refobjid: Oid, deptype: SharedDependencyType): void {
  const dbid: Oid = classIdGetDbId(classid);
  let oldtup: HeapTupleData = null;
  let scantup: HeapTupleData = null;
  let scan: SysScanDescData = null;
  // Make sure the new referenced object doesn't go away while we record the
  // dependency.
  shdepLockAndCheckObject(refclassid, refobjid);
  const key = allocArray(ScanKeyData, 4);
  // Look for a previous entry
  ScanKeyInit(key[0], Anum_pg_shdepend_dbid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(dbid));
  ScanKeyInit(key[1], Anum_pg_shdepend_classid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classid));
  ScanKeyInit(key[2], Anum_pg_shdepend_objid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objid));
  ScanKeyInit(key[3], Anum_pg_shdepend_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(objsubid));
  scan = systable_beginscan(sdepRel, SharedDependDependerIndexId, true, null, 4, firstOf(key));
  while ((scantup = systable_getnext(scan)) !== null) {
    // Ignore if not of the target dependency type
    if (FormData_pg_shdepend.of(GETSTRUCT(scantup)).deptype >>> 0 !== deptype) {
      continue;
    }
    // Caller screwed up if multiple matches
    if (oldtup) {
      throw elog(21, $c, 255, 'shdepChangeDep')("multiple pg_shdepend entries for object %u/%u/%d deptype %c", classid, objid, objsubid, deptype);
    }
    oldtup = heap_copytuple(scantup);
  }
  systable_endscan(scan);
  if (IsPinnedObject(refclassid, refobjid)) {
    // No new entry needed, so just delete existing entry if any
    if (oldtup) {
      CatalogTupleDelete(sdepRel, oldtup.t_self);
    }
  } else if (oldtup) {
    // Need to update existing entry
    const shForm: FormData_pg_shdepend = FormData_pg_shdepend.of(GETSTRUCT(oldtup));
    // Since oldtup is a copy, we can just modify it in-memory
    shForm.refclassid = refclassid;
    shForm.refobjid = refobjid;
    CatalogTupleUpdate(sdepRel, oldtup.t_self, oldtup);
  } else {
    // Need to insert new entry
    const nulls = newArray(7, false);
    fillAs(nulls, "bool", 0, 7);
    const values = newArray<Datum>(7, 0);
    values[Anum_pg_shdepend_dbid - 1] = ObjectIdGetDatum(dbid);
    values[Anum_pg_shdepend_classid - 1] = ObjectIdGetDatum(classid);
    values[Anum_pg_shdepend_objid - 1] = ObjectIdGetDatum(objid);
    values[Anum_pg_shdepend_objsubid - 1] = Int32GetDatum(objsubid);
    values[Anum_pg_shdepend_refclassid - 1] = ObjectIdGetDatum(refclassid);
    values[Anum_pg_shdepend_refobjid - 1] = ObjectIdGetDatum(refobjid);
    values[Anum_pg_shdepend_deptype - 1] = CharGetDatum(toInt8(deptype));
    // we are reusing oldtup just to avoid declaring a new variable, but
    // it's certainly a new tuple
    oldtup = heap_form_tuple(sdepRel.rd_att, values, nulls);
    CatalogTupleInsert(sdepRel, oldtup);
  }
  if (oldtup) {
    heap_freetuple(oldtup);
  }
}

/**
 * changeDependencyOnOwner
 *
 * Update the shared dependencies to account for the new owner.
 *
 * Note: we don't need an objsubid argument because only whole objects
 * have owners.
 */
export function changeDependencyOnOwner(classId: Oid, objectId: Oid, newOwnerId: Oid): void {
  let sdepRel: RelationData = null;
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  // Adjust the SHARED_DEPENDENCY_OWNER entry
  shdepChangeDep(sdepRel, classId, objectId, 0, AuthIdRelationId, newOwnerId, SHARED_DEPENDENCY_OWNER);
  // There should never be a SHARED_DEPENDENCY_ACL entry for the owner,
  // so get rid of it if there is one.  This can happen if the new owner
  // was previously granted some rights to the object.
  //
  // This step is analogous to aclnewowner's removal of duplicate entries
  // in the ACL.  We have to do it to handle this scenario:
  //   A grants some rights on an object to B
  //   ALTER OWNER changes the object's owner to B
  //   ALTER OWNER changes the object's owner to C
  // The third step would remove all mention of B from the object's ACL,
  // but we'd still have a SHARED_DEPENDENCY_ACL for B if we did not do
  // things this way.
  //
  // The rule against having a SHARED_DEPENDENCY_ACL entry for the owner
  // allows us to fix things up in just this one place, without having
  // to make the various ALTER OWNER routines each know about it.
  shdepDropDependency(sdepRel, classId, objectId, 0, true, AuthIdRelationId, newOwnerId, SHARED_DEPENDENCY_ACL);
  // However, nothing need be done about SHARED_DEPENDENCY_INITACL entries,
  // since those exist whether or not the role is the object's owner, and
  // ALTER OWNER does not modify the underlying pg_init_privs entry.
  table_close(sdepRel, RowExclusiveLock);
}

/**
 * recordDependencyOnTablespace
 *
 * A convenient wrapper of recordSharedDependencyOn -- register the specified
 * tablespace as default for the given object.
 *
 * Note: it's the caller's responsibility to ensure that there isn't a
 * tablespace entry for the object already.
 */
export function recordDependencyOnTablespace(classId: Oid, objectId: Oid, tablespace: Oid): void {
  const myself = new ObjectAddress();
  myself.classId = classId;
  myself.objectId = objectId;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = 1213;
  referenced.objectId = tablespace;
  referenced.objectSubId = 0;
  recordSharedDependencyOn(myself, referenced, SHARED_DEPENDENCY_TABLESPACE);
}

/**
 * changeDependencyOnTablespace
 *
 * Update the shared dependencies to account for the new tablespace.
 *
 * Note: we don't need an objsubid argument because only whole objects
 * have tablespaces.
 */
export function changeDependencyOnTablespace(classId: Oid, objectId: Oid, newTablespaceId: Oid): void {
  let sdepRel: RelationData = null;
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  if (newTablespaceId !== DEFAULTTABLESPACE_OID && newTablespaceId !== InvalidOid) {
    shdepChangeDep(sdepRel, classId, objectId, 0, TableSpaceRelationId, newTablespaceId, SHARED_DEPENDENCY_TABLESPACE);
  } else {
    shdepDropDependency(sdepRel, classId, objectId, 0, true, InvalidOid, InvalidOid, SHARED_DEPENDENCY_INVALID);
  }
  table_close(sdepRel, RowExclusiveLock);
}

/**
 * getOidListDiff
 *   Helper for updateAclDependencies.
 *
 * Takes two Oid arrays and removes elements that are common to both arrays,
 * leaving just those that are in one input but not the other.
 * We assume both arrays have been sorted and de-duped.
 */
export function getOidListDiff(list1: Arr<Oid>, nlist1: Arr<number>, list2: Arr<Oid>, nlist2: Arr<number>): void {
  let in1: number = 0;
  let in2: number = 0;
  let out1: number = 0;
  let out2: number = 0;
  in1 = in2 = out1 = out2 = 0;
  while (in1 < nlist1[0] && in2 < nlist2[0]) {
    if (list1[in1] === list2[in2]) {
      // skip over duplicates
      in1++;
      in2++;
    } else if (list1[in1] < list2[in2]) {
      // list1[in1] is not in list2
      list1[out1++] = list1[in1++];
    } else {
      // list2[in2] is not in list1
      list2[out2++] = list2[in2++];
    }
  }
  // any remaining list1 entries are not in list2
  while (in1 < nlist1[0]) {
    list1[out1++] = list1[in1++];
  }
  // any remaining list2 entries are not in list1
  while (in2 < nlist2[0]) {
    list2[out2++] = list2[in2++];
  }
  nlist1[0] = out1;
  nlist2[0] = out2;
}

/**
 * updateAclDependencies
 *   Update the pg_shdepend info for an object's ACL during GRANT/REVOKE.
 *
 * classId, objectId, objsubId: identify the object whose ACL this is
 * ownerId: role owning the object
 * noldmembers, oldmembers: array of roleids appearing in old ACL
 * nnewmembers, newmembers: array of roleids appearing in new ACL
 *
 * We calculate the differences between the new and old lists of roles,
 * and then insert or delete from pg_shdepend as appropriate.
 *
 * Note that we can't just insert all referenced roles blindly during GRANT,
 * because we would end up with duplicate registered dependencies.  We could
 * check for existence of the tuples before inserting, but that seems to be
 * more expensive than what we are doing here.  Likewise we can't just delete
 * blindly during REVOKE, because the user may still have other privileges.
 * It is also possible that REVOKE actually adds dependencies, due to
 * instantiation of a formerly implicit default ACL (although at present,
 * all such dependencies should be for the owning role, which we ignore here).
 *
 * NOTE: Both input arrays must be sorted and de-duped.  (Typically they
 * are extracted from an ACL array by aclmembers(), which takes care of
 * both requirements.)  The arrays are pfreed before return.
 */
export function updateAclDependencies(classId: Oid, objectId: Oid, objsubId: number, ownerId: Oid, noldmembers: number, oldmembers: Arr<Oid>, nnewmembers: number, newmembers: Arr<Oid>): void {
  updateAclDependenciesWorker(classId, objectId, objsubId, ownerId, SHARED_DEPENDENCY_ACL, noldmembers, oldmembers, nnewmembers, newmembers);
}

/**
 * updateInitAclDependencies
 *   Update the pg_shdepend info for a pg_init_privs entry.
 *
 * Exactly like updateAclDependencies, except we are considering a
 * pg_init_privs ACL for the specified object.  Since recording of
 * pg_init_privs role dependencies is the same for owners and non-owners,
 * we do not need an ownerId argument.
 */
export function updateInitAclDependencies(classId: Oid, objectId: Oid, objsubId: number, noldmembers: number, oldmembers: Arr<Oid>, nnewmembers: number, newmembers: Arr<Oid>): void {
  updateAclDependenciesWorker(classId, objectId, objsubId, InvalidOid, SHARED_DEPENDENCY_INITACL, noldmembers, oldmembers, nnewmembers, newmembers);
  // ownerId will not be consulted
}

/** Common code for the above two functions */
export function updateAclDependenciesWorker(classId: Oid, objectId: Oid, objsubId: number, ownerId: Oid, deptype: SharedDependencyType, noldmembers_in: number, oldmembers: Arr<Oid>, nnewmembers_in: number, newmembers: Arr<Oid>): void {
  const noldmembers = [noldmembers_in];
  const nnewmembers = [nnewmembers_in];
  let sdepRel: RelationData = null;
  let i: number = 0;
  // Remove entries that are common to both lists; those represent existing
  // dependencies we don't need to change.
  //
  // OK to overwrite the inputs since we'll pfree them anyway.
  getOidListDiff(oldmembers, noldmembers, newmembers, nnewmembers);
  if (noldmembers[0] > 0 || nnewmembers[0] > 0) {
    sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
    // Add new dependencies that weren't already present
    for (i = 0; i < nnewmembers[0]; i++) {
      const roleid: Oid = newmembers[i];
      // For SHARED_DEPENDENCY_ACL entries, skip the owner: she has an
      // OWNER shdep entry instead.  (This is not just a space
      // optimization; it makes ALTER OWNER easier.  See notes in
      // changeDependencyOnOwner.)  But for INITACL entries, we record
      // the owner too.
      if (deptype === SHARED_DEPENDENCY_ACL && roleid === ownerId) {
        continue;
      }
      // Skip pinned roles; they don't need dependency entries
      if (IsPinnedObject(AuthIdRelationId, roleid)) {
        continue;
      }
      shdepAddDependency(sdepRel, classId, objectId, objsubId, AuthIdRelationId, roleid, deptype);
    }
    // Drop no-longer-used old dependencies
    for (i = 0; i < noldmembers[0]; i++) {
      const roleid: Oid = oldmembers[i];
      // Skip the owner for ACL entries, same as above
      if (deptype === SHARED_DEPENDENCY_ACL && roleid === ownerId) {
        continue;
      }
      // Skip pinned roles
      if (IsPinnedObject(AuthIdRelationId, roleid)) {
        continue;
      }
      shdepDropDependency(sdepRel, classId, objectId, objsubId, false, AuthIdRelationId, roleid, deptype);
      // exact match on objsubId
    }
    table_close(sdepRel, RowExclusiveLock);
  }
  if (oldmembers) {
    pfree(typed(oldmembers, "u32"));
  }
  if (newmembers) {
    pfree(typed(newmembers, "u32"));
  }
}

// A struct to keep track of dependencies found in other databases.

/** qsort comparator for ShDependObjectInfo items */
export function shared_dependency_comparator(a: any, b: any): number {
  const obja: ShDependObjectInfo = a;
  const objb: ShDependObjectInfo = b;
  // Primary sort key is OID ascending.
  if (obja.objectId < objb.objectId) {
    return -1;
  }
  if (obja.objectId > objb.objectId) {
    return 1;
  }
  // Next sort on catalog ID, in case identical OIDs appear in different
  // catalogs.  Sort direction is pretty arbitrary here.
  if (obja.classId < objb.classId) {
    return -1;
  }
  if (obja.classId > objb.classId) {
    return 1;
  }
  // Sort on object subId.
  //
  // We sort the subId as an unsigned int so that 0 (the whole object) will
  // come first.
  if (obja.objectSubId >>> 0 < objb.objectSubId >>> 0) {
    return -1;
  }
  if (obja.objectSubId >>> 0 > objb.objectSubId >>> 0) {
    return 1;
  }
  // Last, sort on deptype, in case the same object has multiple dependency
  // types.  (Note that there's no need to consider objtype, as that's
  // determined by the catalog OID.)
  if (obja.deptype < objb.deptype) {
    return -1;
  }
  if (obja.deptype > objb.deptype) {
    return 1;
  }
  return 0;
}

/**
 * checkSharedDependencies
 *
 * Check whether there are shared dependency entries for a given shared
 * object; return true if so.
 *
 * In addition, return a string containing a newline-separated list of object
 * descriptions that depend on the shared object, or NULL if none is found.
 * We actually return two such strings; the "detail" result is suitable for
 * returning to the client as an errdetail() string, and is limited in size.
 * The "detail_log" string is potentially much longer, and should be emitted
 * to the server log only.
 *
 * We can find three different kinds of dependencies: dependencies on objects
 * of the current database; dependencies on shared objects; and dependencies
 * on objects local to other databases.  We can (and do) provide descriptions
 * of the two former kinds of objects, but we can't do that for "remote"
 * objects, so we just provide a count of them.
 */
export function checkSharedDependencies(classId: Oid, objectId: Oid, detail_msg: Arr<Ptr>, detail_log_msg: Arr<Ptr>): boolean {
  let sdepRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let numReportedDeps: number = 0;
  let numNotReportedDeps: number = 0;
  let numNotReportedDbs: number = 0;
  let remDeps: List = null;
  let cell: ListCell = null;
  let objects: ShDependObjectInfo = null;
  let numobjects: number = 0;
  let allocedobjects: number = 0;
  const object = new ObjectAddress();
  // This case can be dispatched quickly
  if (IsPinnedObject(classId, objectId)) {
    object.classId = classId;
    object.objectId = objectId;
    object.objectSubId = 0;
    throw ereport(21, $c, 703, 'checkSharedDependencies')(errcode(16909442), errmsg("cannot drop %s because it is required by the database system", getObjectDescription(object, false)));
  }
  // We limit the number of dependencies reported to the client to
  // MAX_REPORTED_DEPS, since client software may not deal well with
  // enormous error strings.  The server log always gets a full report.
  //
  // For stability of regression test results, we sort local and shared
  // objects by OID before reporting them.  We don't worry about the order
  // in which other databases are reported, though.
  allocedobjects = 128; // arbitrary initial array size
  objects = allocObjs(ShDependObjectInfo, allocedobjects);
  numobjects = 0;
  const descs = new StringInfoData();
  initStringInfo(descs);
  const alldescs = new StringInfoData();
  initStringInfo(alldescs);
  sdepRel = table_open(SharedDependRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_shdepend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classId));
  ScanKeyInit(key[1], Anum_pg_shdepend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objectId));
  scan = systable_beginscan(sdepRel, SharedDependReferenceIndexId, true, null, 2, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    const sdepForm: FormData_pg_shdepend = FormData_pg_shdepend.of(GETSTRUCT(tup));
    object.classId = sdepForm.classid;
    object.objectId = sdepForm.objid;
    object.objectSubId = sdepForm.objsubid;
    // If it's a dependency local to this database or it's a shared
    // object, add it to the objects array.
    //
    // If it's a remote dependency, keep track of it so we can report the
    // number of them later.
    if (sdepForm.dbid === MyDatabaseId || sdepForm.dbid === InvalidOid) {
      if (numobjects >= allocedobjects) {
        allocedobjects = allocedobjects * 2;
        objects = reallocOf(objects, ShDependObjectInfo, allocedobjects * sizeof(ShDependObjectInfo));
      }
      assignAs(ObjectAddress, ShDependObjectInfo.at(objects, numobjects), object);
      ShDependObjectInfo.at(objects, numobjects).deptype = sdepForm.deptype;
      ShDependObjectInfo.at(objects, numobjects).objtype = (sdepForm.dbid === MyDatabaseId ? LOCAL_OBJECT : SHARED_OBJECT) >>> 0;
      numobjects++;
    } else {
      // It's not local nor shared, so it must be remote.
      let dep: remoteDep = null;
      let stored: boolean = false;
      // XXX this info is kept on a simple List.  Maybe it's not good
      // for performance, but using a hash table seems needlessly
      // complex.  The expected number of databases is not high anyway,
      // I suppose.
      for (let cell__state = { l: remDeps, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        dep = cell.ptr_value;
        if (dep.dbOid === sdepForm.dbid) {
          dep.count++;
          stored = true;
          break;
        }
      }
      if (!stored) {
        dep = new remoteDep();
        dep.dbOid = sdepForm.dbid;
        dep.count = 1;
        remDeps = lappend(remDeps, dep);
      }
    }
  }
  systable_endscan(scan);
  table_close(sdepRel, AccessShareLock);
  // Sort and report local and shared objects.
  if (numobjects > 1) {
    pg_qsort(objects, numobjects, sizeof(ShDependObjectInfo), shared_dependency_comparator);
  }
  for (let i: number = 0; i < numobjects; i++) {
    if (numReportedDeps < MAX_REPORTED_DEPS) {
      numReportedDeps++;
      storeObjectDescription(descs, ShDependObjectInfo.at(objects, i).objtype, ShDependObjectInfo.at(objects, i), ShDependObjectInfo.at(objects, i).deptype >>> 0, 0);
    } else {
      numNotReportedDeps++;
    }
    storeObjectDescription(alldescs, ShDependObjectInfo.at(objects, i).objtype, ShDependObjectInfo.at(objects, i), ShDependObjectInfo.at(objects, i).deptype >>> 0, 0);
  }
  // Summarize dependencies in remote databases.
  for (let cell__state = { l: remDeps, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const dep: remoteDep = cell.ptr_value;
    object.classId = DatabaseRelationId;
    object.objectId = dep.dbOid;
    object.objectSubId = 0;
    if (numReportedDeps < MAX_REPORTED_DEPS) {
      numReportedDeps++;
      storeObjectDescription(descs, REMOTE_OBJECT, object, SHARED_DEPENDENCY_INVALID, dep.count);
    } else {
      numNotReportedDbs++;
    }
    storeObjectDescription(alldescs, REMOTE_OBJECT, object, SHARED_DEPENDENCY_INVALID, dep.count);
  }
  pfree(objects);
  list_free_deep(remDeps);
  if (descs.len === 0) {
    pfree(descs.data);
    pfree(alldescs.data);
    detail_msg[0] = detail_log_msg[0] = null;
    return false;
  }
  if (numNotReportedDeps > 0) {
    appendStringInfo(descs, numNotReportedDeps === 1 ? "\nand %d other object (see server log for list)" : "\nand %d other objects (see server log for list)", numNotReportedDeps);
  }
  if (numNotReportedDbs > 0) {
    appendStringInfo(descs, numNotReportedDbs === 1 ? "\nand objects in %d other database (see server log for list)" : "\nand objects in %d other databases (see server log for list)", numNotReportedDbs);
  }
  detail_msg[0] = descs.data;
  detail_log_msg[0] = alldescs.data;
  return true;
}

/**
 * copyTemplateDependencies
 *
 * Routine to create the initial shared dependencies of a new database.
 * We simply copy the dependencies from the template database.
 */
export function copyTemplateDependencies(templateDbId: Oid, newDbId: Oid): void {
  let sdepRel: RelationData = null;
  let sdepDesc: TupleDescData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let indstate: ResultRelInfo = null;
  let slot: Arr<TupleTableSlot> = null;
  let max_slots: number = 0;
  let slot_init_count: number = 0;
  let slot_stored_count: number = 0;
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  sdepDesc = sdepRel.rd_att;
  // Allocate the slots to use, but delay costly initialization until we
  // know that they will be used.
  max_slots = Math.trunc(MAX_CATALOG_MULTI_INSERT_BYTES / FormData_pg_shdepend.$size);
  slot = newArray(max_slots, null);
  indstate = CatalogOpenIndexes(sdepRel);
  const key = allocArray(ScanKeyData, 1);
  // Scan all entries with dbid = templateDbId
  ScanKeyInit(key[0], Anum_pg_shdepend_dbid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(templateDbId));
  scan = systable_beginscan(sdepRel, SharedDependDependerIndexId, true, null, 1, firstOf(key));
  // number of slots currently storing tuples
  slot_stored_count = 0;
  // number of slots currently initialized
  slot_init_count = 0;
  // Copy the entries of the original database, changing the database Id to
  // that of the new database.  Note that because we are not copying rows
  // with dbId == 0 (ie, rows describing dependent shared objects) we won't
  // copy the ownership dependency of the template database itself; this is
  // what we want.
  while ((tup = systable_getnext(scan)) !== null) {
    let shdep: FormData_pg_shdepend = null;
    if (slot_init_count < max_slots) {
      slot[slot_stored_count] = MakeSingleTupleTableSlot(sdepDesc, TTSOpsHeapTuple);
      slot_init_count++;
    }
    ExecClearTuple(slot[slot_stored_count]);
    fillAs(slot[slot_stored_count].tts_isnull, "bool", 0, slot[slot_stored_count].tts_tupleDescriptor.natts * 1);
    shdep = FormData_pg_shdepend.of(GETSTRUCT(tup));
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_dbid - 1] = ObjectIdGetDatum(newDbId);
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_classid - 1] = ObjectIdGetDatum(shdep.classid);
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_objid - 1] = ObjectIdGetDatum(shdep.objid);
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_objsubid - 1] = Int32GetDatum(shdep.objsubid);
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_refclassid - 1] = ObjectIdGetDatum(shdep.refclassid);
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_refobjid - 1] = ObjectIdGetDatum(shdep.refobjid);
    slot[slot_stored_count].tts_values[Anum_pg_shdepend_deptype - 1] = CharGetDatum(shdep.deptype);
    ExecStoreVirtualTuple(slot[slot_stored_count]);
    slot_stored_count++;
    // If slots are full, insert a batch of tuples
    if (slot_stored_count === max_slots) {
      CatalogTuplesMultiInsertWithInfo(sdepRel, slot, slot_stored_count, indstate);
      slot_stored_count = 0;
    }
  }
  // Insert any tuples left in the buffer
  if (slot_stored_count > 0) {
    CatalogTuplesMultiInsertWithInfo(sdepRel, slot, slot_stored_count, indstate);
  }
  systable_endscan(scan);
  CatalogCloseIndexes(indstate);
  table_close(sdepRel, RowExclusiveLock);
  // Drop only the number of slots used
  for (let i: number = 0; i < slot_init_count; i++) {
    ExecDropSingleTupleTableSlot(slot[i]);
  }
  pfree(slot);
}

/**
 * dropDatabaseDependencies
 *
 * Delete pg_shdepend entries corresponding to a database that's being
 * dropped.
 */
export function dropDatabaseDependencies(databaseId: Oid): void {
  let sdepRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  // First, delete all the entries that have the database Oid in the dbid
  // field.
  ScanKeyInit(key[0], Anum_pg_shdepend_dbid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(databaseId));
  // We leave the other index fields unspecified
  scan = systable_beginscan(sdepRel, SharedDependDependerIndexId, true, null, 1, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(sdepRel, tup.t_self);
  }
  systable_endscan(scan);
  // Now delete all entries corresponding to the database itself
  shdepDropDependency(sdepRel, DatabaseRelationId, databaseId, 0, true, InvalidOid, InvalidOid, SHARED_DEPENDENCY_INVALID);
  table_close(sdepRel, RowExclusiveLock);
}

/**
 * deleteSharedDependencyRecordsFor
 *
 * Delete all pg_shdepend entries corresponding to an object that's being
 * dropped or modified.  The object is assumed to be either a shared object
 * or local to the current database (the classId tells us which).
 *
 * If objectSubId is zero, we are deleting a whole object, so get rid of
 * pg_shdepend entries for subobjects as well.
 */
export function deleteSharedDependencyRecordsFor(classId: Oid, objectId: Oid, objectSubId: number): void {
  let sdepRel: RelationData = null;
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  shdepDropDependency(sdepRel, classId, objectId, objectSubId, objectSubId === 0, InvalidOid, InvalidOid, SHARED_DEPENDENCY_INVALID);
  table_close(sdepRel, RowExclusiveLock);
}

/**
 * shdepAddDependency
 *   Internal workhorse for inserting into pg_shdepend
 *
 * sdepRel must be the pg_shdepend relation, already opened and suitably
 * locked.
 */
export function shdepAddDependency(sdepRel: RelationData, classId: Oid, objectId: Oid, objsubId: number, refclassId: Oid, refobjId: Oid, deptype: SharedDependencyType): void {
  let tup: HeapTupleData = null;
  // Make sure the object doesn't go away while we record the dependency on
  // it.  DROP routines should lock the object exclusively before they check
  // shared dependencies.
  shdepLockAndCheckObject(refclassId, refobjId);
  const nulls = newArray(7, false);
  fillAs(nulls, "bool", 0, 7);
  const values = newArray<Datum>(7, 0);
  // Form the new tuple and record the dependency.
  values[Anum_pg_shdepend_dbid - 1] = ObjectIdGetDatum(classIdGetDbId(classId));
  values[Anum_pg_shdepend_classid - 1] = ObjectIdGetDatum(classId);
  values[Anum_pg_shdepend_objid - 1] = ObjectIdGetDatum(objectId);
  values[Anum_pg_shdepend_objsubid - 1] = Int32GetDatum(objsubId);
  values[Anum_pg_shdepend_refclassid - 1] = ObjectIdGetDatum(refclassId);
  values[Anum_pg_shdepend_refobjid - 1] = ObjectIdGetDatum(refobjId);
  values[Anum_pg_shdepend_deptype - 1] = CharGetDatum(toInt8(deptype));
  tup = heap_form_tuple(sdepRel.rd_att, values, nulls);
  CatalogTupleInsert(sdepRel, tup);
  // clean up
  heap_freetuple(tup);
}

/**
 * shdepDropDependency
 *   Internal workhorse for deleting entries from pg_shdepend.
 *
 * We drop entries having the following properties:
 * dependent object is the one identified by classId/objectId/objsubId
 * if refclassId isn't InvalidOid, it must match the entry's refclassid
 * if refobjId isn't InvalidOid, it must match the entry's refobjid
 * if deptype isn't SHARED_DEPENDENCY_INVALID, it must match entry's deptype
 *
 * If drop_subobjects is true, we ignore objsubId and consider all entries
 * matching classId/objectId.
 *
 * sdepRel must be the pg_shdepend relation, already opened and suitably
 * locked.
 */
export function shdepDropDependency(sdepRel: RelationData, classId: Oid, objectId: Oid, objsubId: number, drop_subobjects: boolean, refclassId: Oid, refobjId: Oid, deptype: SharedDependencyType): void {
  let nkeys: number = 0;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  const key = allocArray(ScanKeyData, 4);
  // Scan for entries matching the dependent object
  ScanKeyInit(key[0], Anum_pg_shdepend_dbid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classIdGetDbId(classId)));
  ScanKeyInit(key[1], Anum_pg_shdepend_classid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(classId));
  ScanKeyInit(key[2], Anum_pg_shdepend_objid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(objectId));
  if (drop_subobjects) {
    nkeys = 3;
  } else {
    ScanKeyInit(key[3], Anum_pg_shdepend_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(objsubId));
    nkeys = 4;
  }
  scan = systable_beginscan(sdepRel, SharedDependDependerIndexId, true, null, nkeys, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    const shdepForm: FormData_pg_shdepend = FormData_pg_shdepend.of(GETSTRUCT(tup));
    // Filter entries according to additional parameters
    if (refclassId !== 0 && shdepForm.refclassid !== refclassId) {
      continue;
    }
    if (refobjId !== 0 && shdepForm.refobjid !== refobjId) {
      continue;
    }
    if (deptype !== SHARED_DEPENDENCY_INVALID && shdepForm.deptype >>> 0 !== deptype) {
      continue;
    }
    // OK, delete it
    CatalogTupleDelete(sdepRel, tup.t_self);
  }
  systable_endscan(scan);
}

/**
 * classIdGetDbId
 *
 * Get the database Id that should be used in pg_shdepend, given the OID
 * of the catalog containing the object.  For shared objects, it's 0
 * (InvalidOid); for all other objects, it's the current database Id.
 */
export function classIdGetDbId(classId: Oid): Oid {
  let dbId: Oid = 0;
  if (IsSharedRelation(classId)) {
    dbId = InvalidOid;
  } else {
    dbId = MyDatabaseId;
  }
  return dbId;
}

/**
 * shdepLockAndCheckObject
 *
 * Acquire an AccessShareLock on a shared object and verify that it still
 * exists.  This is used when recording a dependency or performing another
 * operation that must protect the object against a concurrent DROP.
 */
export function shdepLockAndCheckObject(classId: Oid, objectId: Oid): void {
  // AccessShareLock is sufficient to prevent a concurrent DROP.
  LockSharedObject(classId, objectId, 0, AccessShareLock);
  switch (classId) {
    case AuthIdRelationId:
      if (!SearchSysCacheExists(AUTHOID, ObjectIdGetDatum(objectId), 0, 0, 0)) {
        throw ereport(21, $c, 1221, 'shdepLockAndCheckObject')(errcode(67137668), errmsg("role %u was concurrently dropped", objectId));
      }
      break;
    case TableSpaceRelationId:
      {
        // For lack of a syscache on pg_tablespace, do this:
        const tablespace: Ptr = get_tablespace_name(objectId);
        if (tablespace === null) {
          throw ereport(21, $c, 1233, 'shdepLockAndCheckObject')(errcode(67137668), errmsg("tablespace %u was concurrently dropped", objectId));
        }
        pfree(tablespace);
        break;
      }
    case DatabaseRelationId:
      {
        // For lack of a syscache on pg_database, do this:
        const database: Ptr = get_database_name(objectId);
        if (database === null) {
          throw ereport(21, $c, 1247, 'shdepLockAndCheckObject')(errcode(67137668), errmsg("database %u was concurrently dropped", objectId));
        }
        pfree(database);
        break;
      }
    default:
      throw elog(21, $c, 1257, 'shdepLockAndCheckObject')("unrecognized shared classId: %u", classId);
  }
}

/**
 * storeObjectDescription
 *   Append the description of a dependent object to "descs"
 *
 * While searching for dependencies of a shared object, we stash the
 * descriptions of dependent objects we find in a single string, which we
 * later pass to ereport() in the DETAIL field when somebody attempts to
 * drop a referenced shared object.
 *
 * When type is LOCAL_OBJECT or SHARED_OBJECT, we expect object to be the
 * dependent object, deptype is the dependency type, and count is not used.
 * When type is REMOTE_OBJECT, we expect object to be the database object,
 * and count to be nonzero; deptype is not used in this case.
 */
export function storeObjectDescription(descs: StringInfoData, type: number, object: ObjectAddress, deptype: SharedDependencyType, count: number): void {
  const objdesc: Ptr = getObjectDescription(object, false);
  // An object being dropped concurrently doesn't need to be reported.
  if (objdesc === null) {
    return;
  }
  // separate entries with a newline
  if (descs.len !== 0) {
    appendStringInfoChar(descs, 10 /* \xa */);
  }
  switch (type) {
    case LOCAL_OBJECT:
    case SHARED_OBJECT:
      if (deptype === SHARED_DEPENDENCY_OWNER) {
        appendStringInfo(descs, "owner of %s", objdesc);
      } else if (deptype === SHARED_DEPENDENCY_ACL) {
        appendStringInfo(descs, "privileges for %s", objdesc);
      } else if (deptype === SHARED_DEPENDENCY_INITACL) {
        appendStringInfo(descs, "initial privileges for %s", objdesc);
      } else if (deptype === SHARED_DEPENDENCY_POLICY) {
        appendStringInfo(descs, "target of %s", objdesc);
      } else if (deptype === SHARED_DEPENDENCY_TABLESPACE) {
        appendStringInfo(descs, "tablespace for %s", objdesc);
      } else {
        throw elog(21, $c, 1310, 'storeObjectDescription')("unrecognized dependency type: %d", deptype | 0);
      }
      break;
    case REMOTE_OBJECT:
      // translator: %s will always be "database %s"
      appendStringInfo(descs, count === 1 ? "%d object in %s" : "%d objects in %s", count, objdesc);
      break;
    default:
      throw elog(21, $c, 1323, 'storeObjectDescription')("unrecognized object type: %d", type);
  }
  pfree(objdesc);
}

/**
 * shdepDropOwned
 *
 * Drop the objects owned by any one of the given RoleIds.  If a role has
 * access to an object, the grant will be removed as well (but the object
 * will not, of course).
 *
 * We can revoke grants immediately while doing the scan, but drops are
 * saved up and done all at once with performMultipleDeletions.  This
 * is necessary so that we don't get failures from trying to delete
 * interdependent objects in the wrong order.
 */
export function shdepDropOwned(roleids: List, behavior: DropBehavior): void {
  let sdepRel: RelationData = null;
  let cell: ListCell = null;
  let deleteobjs: ObjectAddresses = null;
  deleteobjs = new_object_addresses();
  // We don't need this strong a lock here, but we'll call routines that
  // acquire RowExclusiveLock.  Better get that right now to avoid potential
  // deadlock failures.
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  // For each role, find the dependent objects and drop them using the
  // regular (non-shared) dependency management.
  for (let cell__state = { l: roleids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const roleid: Oid = cell.oid_value;
    let scan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    // Doesn't work for pinned objects
    if (IsPinnedObject(AuthIdRelationId, roleid)) {
      const obj = new ObjectAddress();
      obj.classId = AuthIdRelationId;
      obj.objectId = roleid;
      obj.objectSubId = 0;
      throw ereport(21, $c, 1378, 'shdepDropOwned')(errcode(16909442), errmsg("cannot drop objects owned by %s because they are required by the database system", getObjectDescription(obj, false)));
    }
    const key = allocArray(ScanKeyData, 2);
    ScanKeyInit(key[0], Anum_pg_shdepend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(AuthIdRelationId));
    ScanKeyInit(key[1], Anum_pg_shdepend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
    scan = systable_beginscan(sdepRel, SharedDependReferenceIndexId, true, null, 2, firstOf(key));
    while ((tuple = systable_getnext(scan)) !== null) {
      const sdepForm: FormData_pg_shdepend = FormData_pg_shdepend.of(GETSTRUCT(tuple));
      // We only operate on shared objects and objects in the current
      // database
      if (sdepForm.dbid !== MyDatabaseId && sdepForm.dbid !== InvalidOid) {
        continue;
      }
      const obj = new ObjectAddress();
      switch (sdepForm.deptype) {
        // Shouldn't happen
        case SHARED_DEPENDENCY_INVALID:
          throw elog(21, $c, 1414, 'shdepDropOwned')("unexpected dependency type");
          break;
        case SHARED_DEPENDENCY_POLICY:
          // Try to remove role from policy; if that would leave the
          // policy with no roles, remove the policy.
          if (!RemoveRoleFromObjectPolicy(roleid, sdepForm.classid, sdepForm.objid)) {
            obj.classId = sdepForm.classid;
            obj.objectId = sdepForm.objid;
            obj.objectSubId = sdepForm.objsubid;
            // Acquire lock on object, then verify this dependency
            // is still relevant.  If not, the object might have
            // been dropped or the policy modified.  Ignore the
            // object in that case.
            AcquireDeletionLock(obj, 0);
            if (!systable_recheck_tuple(scan, tuple)) {
              ReleaseDeletionLock(obj);
              break;
            }
            add_exact_object_address(obj, deleteobjs);
          }
          break;
        case SHARED_DEPENDENCY_ACL:
          // Dependencies on role grants are recorded using
          // SHARED_DEPENDENCY_ACL, but unlike a regular ACL list
          // which stores all permissions for a particular object in
          // a single ACL array, there's a separate catalog row for
          // each grant - so removing the grant just means removing
          // the entire row.
          if (sdepForm.classid !== AuthMemRelationId) {
            // Lock tablespaces before updating their catalog
            // tuple.
            if (sdepForm.classid === TableSpaceRelationId) {
              LockSharedObject(sdepForm.classid, sdepForm.objid, 0, AccessShareLock);
              if (!systable_recheck_tuple(scan, tuple)) {
                UnlockSharedObject(sdepForm.classid, sdepForm.objid, 0, AccessShareLock);
                break;
              }
            }
            RemoveRoleFromObjectACL(roleid, sdepForm.classid, sdepForm.objid);
            break;
          }
        case SHARED_DEPENDENCY_OWNER:
          // Save it for deletion below, if it's a local object or a
          // role grant. Other shared objects, such as databases,
          // should not be removed here.
          if (sdepForm.dbid === MyDatabaseId || sdepForm.classid === AuthMemRelationId) {
            obj.classId = sdepForm.classid;
            obj.objectId = sdepForm.objid;
            obj.objectSubId = sdepForm.objsubid;
            // as above
            AcquireDeletionLock(obj, 0);
            if (!systable_recheck_tuple(scan, tuple)) {
              ReleaseDeletionLock(obj);
              break;
            }
            add_exact_object_address(obj, deleteobjs);
          }
          break;
        case SHARED_DEPENDENCY_INITACL:
          // Any mentions of the role that remain in pg_init_privs
          // entries are just dropped.  This is the same policy as
          // we apply to regular ACLs.
          // Shouldn't see a role grant here
          RemoveRoleFromInitPriv(roleid, sdepForm.classid, sdepForm.objid, sdepForm.objsubid);
          break;
      }
    }
    systable_endscan(scan);
  }
  // For stability of deletion-report ordering, sort the objects into
  // approximate reverse creation order before deletion.  (This might also
  // make the deletion go a bit faster, since there's less chance of having
  // to rearrange the objects due to dependencies.)
  sort_object_addresses(deleteobjs);
  // the dependency mechanism does the actual work
  performMultipleDeletions(deleteobjs, behavior, 0);
  table_close(sdepRel, RowExclusiveLock);
  free_object_addresses(deleteobjs);
}

/**
 * shdepReassignOwned
 *
 * Change the owner of objects owned by any of the roles in roleids to
 * newrole.  Grants are not touched.
 *
 * This must check the same GetUserId() privileges as individual ALTER
 * ... OWNER TO commands.
 *
 * This should also check the same newrole privileges as ALTER ... OWNER TO
 * commands.  XXX Today, unlike ALTER TABLE and ALTER TYPE, this doesn't
 * require newrole to have CREATE privilege on the containing schema.
 * Long-term, remove the newrole privilege checks from ALTER ... OWNER TO or
 * cover them here.  The newrole checks are intended to enforce that altering
 * the owner doesn't do anything you couldn't do by dropping and recreating
 * the object.  Failing to achieve that goal is a bug but not a vulnerability.
 *
 * There's also an ambiguity in the "same newrole privileges" goal.  When
 * running more than one ALTER ... OWNER TO, order of commands can affect
 * success of privilege checks.  For example, ALTER SCHEMA ... OWNER TO can
 * change the success or failure of privilege checks in future ALTER FUNCTION
 * ... OWNER.  ALTER DATABASE ... OWNER TO can change future ALTER PUBLICATION
 * ... OWNER.  This operation runs ownership changes in an unspecified order,
 * currently tied to catalog tuple physical order.
 */
export function shdepReassignOwned(roleids: List, newrole: Oid): void {
  let sdepRel: RelationData = null;
  let cell: ListCell = null;
  // We don't need this strong a lock here, but we'll call routines that
  // acquire RowExclusiveLock.  Better get that right now to avoid potential
  // deadlock problems.
  sdepRel = table_open(SharedDependRelationId, RowExclusiveLock);
  for (let cell__state = { l: roleids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    let scan: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    const roleid: Oid = cell.oid_value;
    // Refuse to work on pinned roles
    if (IsPinnedObject(AuthIdRelationId, roleid)) {
      const obj = new ObjectAddress();
      obj.classId = AuthIdRelationId;
      obj.objectId = roleid;
      obj.objectSubId = 0;
      throw ereport(21, $c, 1595, 'shdepReassignOwned')(errcode(16909442), errmsg("cannot reassign ownership of objects owned by %s because they are required by the database system", getObjectDescription(obj, false)));
      // There's no need to tell the whole truth, which is that we
      // didn't track these dependencies at all ...
    }
    const key = allocArray(ScanKeyData, 2);
    ScanKeyInit(key[0], Anum_pg_shdepend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(AuthIdRelationId));
    ScanKeyInit(key[1], Anum_pg_shdepend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(roleid));
    scan = systable_beginscan(sdepRel, SharedDependReferenceIndexId, true, null, 2, firstOf(key));
    while ((tuple = systable_getnext(scan)) !== null) {
      const sdepForm: FormData_pg_shdepend = FormData_pg_shdepend.of(GETSTRUCT(tuple));
      let cxt: MemoryContextData = null;
      let oldcxt: MemoryContextData = null;
      // We only operate on shared objects and objects in the current
      // database
      if (sdepForm.dbid !== MyDatabaseId && sdepForm.dbid !== InvalidOid) {
        continue;
      }
      // The various DDL routines called here tend to leak memory in
      // CurrentMemoryContext.  That's not a problem when they're only
      // called once per command; but in this usage where we might be
      // touching many objects, it can amount to a serious memory leak.
      // Fix that by running each call in a short-lived context.
      cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("shdepReassignOwned"), 0, 8192, 8388608);
      oldcxt = MemoryContextSwitchTo(cxt);
      // Perform the appropriate processing
      switch (sdepForm.deptype) {
        case SHARED_DEPENDENCY_OWNER:
          // Lock tablespaces before updating their catalog tuple.
          if (sdepForm.classid === TableSpaceRelationId) {
            LockSharedObject(sdepForm.classid, sdepForm.objid, 0, AccessShareLock);
            if (!systable_recheck_tuple(scan, tuple)) {
              UnlockSharedObject(sdepForm.classid, sdepForm.objid, 0, AccessShareLock);
              break;
            }
          }
          shdepReassignOwned_Owner(sdepForm, roleid, newrole);
          break;
        case SHARED_DEPENDENCY_INITACL:
          shdepReassignOwned_InitAcl(sdepForm, roleid, newrole);
          break;
        case SHARED_DEPENDENCY_ACL:
        case SHARED_DEPENDENCY_POLICY:
        case SHARED_DEPENDENCY_TABLESPACE:
          // Nothing to do for these entry types
          break;
        default:
          throw elog(21, $c, 1673, 'shdepReassignOwned')("unrecognized dependency type: %d", sdepForm.deptype);
          break;
      }
      // Clean up
      MemoryContextSwitchTo(oldcxt);
      MemoryContextDelete(cxt);
      // Make sure the next iteration will see my changes
      CommandCounterIncrement();
    }
    systable_endscan(scan);
  }
  table_close(sdepRel, RowExclusiveLock);
}

/**
 * shdepReassignOwned_Owner
 *
 * shdepReassignOwned's processing of SHARED_DEPENDENCY_OWNER entries
 */
export function shdepReassignOwned_Owner(sdepForm: FormData_pg_shdepend, oldrole: Oid, newrole: Oid): void {
  // mirror AlterDatabaseOwner() privilege check
  if (sdepForm.classid === DatabaseRelationId && oldrole !== newrole && !have_createdb_privilege()) {
    throw ereport(21, $c, 1703, 'shdepReassignOwned_Owner')(errcode(16797828), errmsg("permission denied to change owner of database"));
  }
  // Issue the appropriate ALTER OWNER call
  switch (sdepForm.classid) {
    case TypeRelationId:
      AlterTypeOwner_oid(sdepForm.objid, newrole, true);
      break;
    case NamespaceRelationId:
      AlterSchemaOwner_oid(sdepForm.objid, newrole);
      break;
    case RelationRelationId:
      // Pass recursing = true so that we don't fail on indexes, owned
      // sequences, etc when we happen to visit them before their parent
      // table.
      ATExecChangeOwner(sdepForm.objid, newrole, true, AccessExclusiveLock);
      break;
    case DefaultAclRelationId:
      // Ignore default ACLs; they should be handled by DROP OWNED, not
      // REASSIGN OWNED.
      break;
    case UserMappingRelationId:
      // ditto
      break;
    case ForeignServerRelationId:
      AlterForeignServerOwner_oid(sdepForm.objid, newrole);
      break;
    case ForeignDataWrapperRelationId:
      AlterForeignDataWrapperOwner_oid(sdepForm.objid, newrole);
      break;
    case EventTriggerRelationId:
      AlterEventTriggerOwner_oid(sdepForm.objid, newrole);
      break;
    case PublicationRelationId:
      AlterPublicationOwner_oid(sdepForm.objid, newrole);
      break;
    case SubscriptionRelationId:
      AlterSubscriptionOwner_oid(sdepForm.objid, newrole);
      break;
    // Generic alter owner cases
    case CollationRelationId:
    case ConversionRelationId:
    case OperatorRelationId:
    case ProcedureRelationId:
    case LanguageRelationId:
    case LargeObjectRelationId:
    case OperatorFamilyRelationId:
    case OperatorClassRelationId:
    case ExtensionRelationId:
    case StatisticExtRelationId:
    case TableSpaceRelationId:
    case DatabaseRelationId:
    case TSConfigRelationId:
    case TSDictionaryRelationId:
      AlterObjectOwner_internal(sdepForm.classid, sdepForm.objid, newrole);
      break;
    default:
      throw elog(21, $c, 1781, 'shdepReassignOwned_Owner')("unexpected classid %u", sdepForm.classid);
      break;
  }
}

/**
 * shdepReassignOwned_InitAcl
 *
 * shdepReassignOwned's processing of SHARED_DEPENDENCY_INITACL entries
 */
export function shdepReassignOwned_InitAcl(sdepForm: FormData_pg_shdepend, oldrole: Oid, newrole: Oid): void {
  // Currently, REASSIGN OWNED replaces mentions of oldrole with newrole in
  // pg_init_privs entries, just as it does in the object's regular ACL.
  // This is less than ideal, since pg_init_privs ought to retain a
  // historical record of the situation at the end of CREATE EXTENSION.
  // However, there are two big stumbling blocks to doing something
  // different:
  //
  // 1. If we don't replace the references, what is to happen if the old
  // role gets dropped?  (DROP OWNED's current answer is to just delete the
  // pg_init_privs entry, which is surely ahistorical.)
  //
  // 2. It's unlikely that pg_dump will cope nicely with pg_init_privs
  // entries that are based on a different owner than the object now has ---
  // the more so given that pg_init_privs doesn't record the original owner
  // explicitly.  (This problem actually exists anyway given that a bare
  // ALTER OWNER won't update pg_init_privs, but we don't need REASSIGN
  // OWNED making it worse.)
  ReplaceRoleInInitPriv(oldrole, newrole, sdepForm.classid, sdepForm.objid, sdepForm.objsubid);
}
