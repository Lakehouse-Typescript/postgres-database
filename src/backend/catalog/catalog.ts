// catalog.c
//   routines concerned with catalog naming conventions and other
//   bits of hard-wired knowledge
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/catalog.c
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { index_close, index_open } from '../access/index/indexam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { GetNewObjectId, StopGeneratingPinnedObjectIds } from '../access/transam/varsup.ts';
import { isTempToastNamespace } from './namespace.ts';
import { ReleaseSysCache, SearchSysCacheAttName } from '../utils/cache/syscache.ts';
import { errcode, errdetail_plural, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { MyDatabaseId, MyDatabaseTableSpace, MyProcNumber, ParallelLeaderProcNumber } from '../utils/init/globals.ts';
import { Mode } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { SnapshotAnyData } from '../utils/time/snapmgr.ts';
import { GetRelationPath } from '../../common/relpath.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FirstUnpinnedObjectId } from '../../include/access/transam.ts';
import { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { AuthMemGrantorIndexId, AuthMemMemRoleIndexId, AuthMemOidIndexId, AuthMemRelationId, AuthMemRoleMemIndexId } from '../../include/catalog/pg_auth_members_d.ts';
import { AuthIdOidIndexId, AuthIdRelationId, AuthIdRolnameIndexId } from '../../include/catalog/pg_authid_d.ts';
import { Anum_pg_class_oid, ClassOidIndexId, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { DatabaseNameIndexId, DatabaseOidIndexId, DatabaseRelationId, PgDatabaseToastIndex, PgDatabaseToastTable } from '../../include/catalog/pg_database_d.ts';
import { DbRoleSettingDatidRolidIndexId, DbRoleSettingRelationId, PgDbRoleSettingToastIndex, PgDbRoleSettingToastTable } from '../../include/catalog/pg_db_role_setting_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { NamespaceRelationId, PG_CATALOG_NAMESPACE, PG_PUBLIC_NAMESPACE, PG_TOAST_NAMESPACE } from '../../include/catalog/pg_namespace_d.ts';
import { ParameterAclOidIndexId, ParameterAclParnameIndexId, ParameterAclRelationId, PgParameterAclToastIndex, PgParameterAclToastTable } from '../../include/catalog/pg_parameter_acl_d.ts';
import { ReplicationOriginIdentIndex, ReplicationOriginNameIndex, ReplicationOriginRelationId } from '../../include/catalog/pg_replication_origin_d.ts';
import { SecLabelObjectIndexId } from '../../include/catalog/pg_seclabel_d.ts';
import { SharedDependDependerIndexId, SharedDependReferenceIndexId, SharedDependRelationId } from '../../include/catalog/pg_shdepend_d.ts';
import { PgShdescriptionToastIndex, PgShdescriptionToastTable, SharedDescriptionObjIndexId, SharedDescriptionRelationId } from '../../include/catalog/pg_shdescription_d.ts';
import { PgShseclabelToastIndex, PgShseclabelToastTable, SharedSecLabelObjectIndexId, SharedSecLabelRelationId } from '../../include/catalog/pg_shseclabel_d.ts';
import { PgSubscriptionToastIndex, PgSubscriptionToastTable, SubscriptionNameIndexId, SubscriptionObjectIndexId, SubscriptionRelationId } from '../../include/catalog/pg_subscription_d.ts';
import { GLOBALTABLESPACE_OID, PgTablespaceToastIndex, PgTablespaceToastTable, TableSpaceRelationId, TablespaceNameIndexId, TablespaceOidIndexId } from '../../include/catalog/pg_tablespace_d.ts';
import { OIDOID } from '../../include/catalog/pg_type_d.ts';
import { InvalidRelFileNumber, MAIN_FORKNUM, RelPathStr } from '../../include/common/relpath.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { RelFileLocatorBackend } from '../../include/storage/relfilelocator.ts';
import { F_OK } from '../../include/system.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { $, Datum, Ptr, setPlain } from '../../runtime/c.ts';
import { DatumGetName, DatumGetObjectId, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { access } from '../../runtime/io.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { NameData } from '../../include/c.ts';
import type { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import type { RelFileNumber } from '../../include/common/relpath.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { RelationData } from '../../include/utils/rel.ts';

export const GETNEWOID_LOG_THRESHOLD = 1000000;
export const GETNEWOID_LOG_MAX_INTERVAL = 128000000;

/** For error reports. */
const $c = 'catalog.c';

// Parameters to determine when to emit a log message in
// GetNewOidWithIndex()

/**
 * IsSystemRelation
 *   True iff the relation is either a system catalog or a toast table.
 *   See IsCatalogRelation for the exact definition of a system catalog.
 *
 *   We treat toast tables of user relations as "system relations" for
 *   protection purposes, e.g. you can't change their schemas without
 *   special permissions.  Therefore, most uses of this function are
 *   checking whether allow_system_table_mods restrictions apply.
 *   For other purposes, consider whether you shouldn't be using
 *   IsCatalogRelation instead.
 *
 *   This function does not perform any catalog accesses.
 *   Some callers rely on that!
 */
export function IsSystemRelation(relation: RelationData): boolean {
  return IsSystemClass(relation.rd_id, relation.rd_rel);
}

/**
 * IsSystemClass
 *   Like the above, but takes a Form_pg_class as argument.
 *   Used when we do not want to open the relation and have to
 *   search pg_class directly.
 */
export function IsSystemClass(relid: Oid, reltuple: FormData_pg_class): boolean {
  // IsCatalogRelationOid is a bit faster, so test that first
  return IsCatalogRelationOid(relid) || IsToastClass(reltuple);
}

/**
 * IsCatalogRelation
 *   True iff the relation is a system catalog.
 *
 *   By a system catalog, we mean one that is created during the bootstrap
 *   phase of initdb.  That includes not just the catalogs per se, but
 *   also their indexes, and TOAST tables and indexes if any.
 *
 *   This function does not perform any catalog accesses.
 *   Some callers rely on that!
 */
export function IsCatalogRelation(relation: RelationData): boolean {
  return IsCatalogRelationOid(relation.rd_id);
}

/**
 * IsCatalogRelationOid
 *   True iff the relation identified by this OID is a system catalog.
 *
 *   By a system catalog, we mean one that is created during the bootstrap
 *   phase of initdb.  That includes not just the catalogs per se, but
 *   also their indexes, and TOAST tables and indexes if any.
 *
 *   This function does not perform any catalog accesses.
 *   Some callers rely on that!
 */
export function IsCatalogRelationOid(relid: Oid): boolean {
  // We consider a relation to be a system catalog if it has a pinned OID.
  // This includes all the defined catalogs, their indexes, and their TOAST
  // tables and indexes.
  //
  // This rule excludes the relations in information_schema, which are not
  // integral to the system and can be treated the same as user relations.
  // (Since it's valid to drop and recreate information_schema, any rule
  // that did not act this way would be wrong.)
  //
  // This test is reliable since an OID wraparound will skip this range of
  // OIDs; see GetNewObjectId().
  return relid < FirstUnpinnedObjectId;
}

/**
 * IsCatalogTextUniqueIndexOid
 *   True iff the relation identified by this OID is a catalog UNIQUE index
 *   having a column of type "text".
 *
 *   The relcache must not use these indexes.  Inserting into any UNIQUE
 *   index compares index keys while holding BUFFER_LOCK_EXCLUSIVE.
 *   bttextcmp() can search the COLLOID catcache.  Depending on concurrent
 *   invalidation traffic, catcache can reach relcache builds.  A backend
 *   would self-deadlock on LWLocks if the relcache build read the
 *   exclusive-locked buffer.
 *
 *   To avoid being itself the cause of self-deadlock, this doesn't read
 *   catalogs.  Instead, it uses a hard-coded list with a supporting
 *   regression test.
 */
export function IsCatalogTextUniqueIndexOid(relid: Oid): boolean {
  switch (relid) {
    case ParameterAclParnameIndexId:
    case ReplicationOriginNameIndex:
    case SecLabelObjectIndexId:
    case SharedSecLabelObjectIndexId:
      return true;
  }
  return false;
}

/**
 * IsInplaceUpdateRelation
 *   True iff core code performs inplace updates on the relation.
 *
 *   This is used for assertions and for making the executor follow the
 *   locking protocol described at README.tuplock section "Locking to write
 *   inplace-updated tables".  Extensions may inplace-update other heap
 *   tables, but concurrent SQL UPDATE on the same table may overwrite
 *   those modifications.
 *
 *   The executor can assume these are not partitions or partitioned and
 *   have no triggers.
 */
export function IsInplaceUpdateRelation(relation: RelationData): boolean {
  return IsInplaceUpdateOid(relation.rd_id);
}

/**
 * IsInplaceUpdateOid
 *   Like the above, but takes an OID as argument.
 */
export function IsInplaceUpdateOid(relid: Oid): boolean {
  return relid === RelationRelationId || relid === DatabaseRelationId;
}

/**
 * HasVersionedAttributes
 *   Return whether the relation has versioned attributes.
 */
export function HasVersionedAttributes(relation: RelationData): boolean {
  // If the relation does not have a rowtype, its attributes obviously are
  // not versioned, since attribute versioning exists to protect against
  // deforming composite datums incompatible with the current type
  // definition.
  if (!(relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 118 /* 'v' */ || relation.rd_rel.relkind === 109 /* 'm' */ || relation.rd_rel.relkind === 99 /* 'c' */ || relation.rd_rel.relkind === 102 /* 'f' */ || relation.rd_rel.relkind === 112 /* 'p' */)) {
    return false;
  }
  // Bootstrapped relations are not versioned, for two reasons:
  //
  // First, they can't ever change, i.e. we never need to detect mismatches.
  //
  // Second, to determine an attribute's version, we might need to do
  // syscache lookups, which could lead to recursion dangers (this is not
  // the case right now, but might again be at a later point). As there's no
  // reason to version, it's not worth analyzing further.
  if (relation.rd_id < FirstUnpinnedObjectId) {
    return false;
  }
  return true;
}

/**
 * IsToastRelation
 *   True iff relation is a TOAST support relation (or index).
 *
 *   Does not perform any catalog accesses.
 */
export function IsToastRelation(relation: RelationData): boolean {
  // What we actually check is whether the relation belongs to a pg_toast
  // namespace.  This should be equivalent because of restrictions that are
  // enforced elsewhere against creating user relations in, or moving
  // relations into/out of, a pg_toast namespace.  Notice also that this
  // will not say "true" for toast tables belonging to other sessions' temp
  // tables; we expect that other mechanisms will prevent access to those.
  return IsToastNamespace(relation.rd_rel.relnamespace);
}

/**
 * IsToastClass
 *   Like the above, but takes a Form_pg_class as argument.
 *   Used when we do not want to open the relation and have to
 *   search pg_class directly.
 */
export function IsToastClass(reltuple: FormData_pg_class): boolean {
  const relnamespace: Oid = reltuple.relnamespace;
  return IsToastNamespace(relnamespace);
}

/**
 * IsCatalogNamespace
 *   True iff namespace is pg_catalog.
 *
 *   Does not perform any catalog accesses.
 *
 * NOTE: the reason this isn't a macro is to avoid having to include
 * catalog/pg_namespace.h in a lot of places.
 */
export function IsCatalogNamespace(namespaceId: Oid): boolean {
  return namespaceId === PG_CATALOG_NAMESPACE;
}

/**
 * IsToastNamespace
 *   True iff namespace is pg_toast or my temporary-toast-table namespace.
 *
 *   Does not perform any catalog accesses.
 *
 * Note: this will return false for temporary-toast-table namespaces belonging
 * to other backends.  Those are treated the same as other backends' regular
 * temp table namespaces, and access is prevented where appropriate.
 * If you need to check for those, you may be able to use isAnyTempNamespace,
 * but beware that that does involve a catalog access.
 */
export function IsToastNamespace(namespaceId: Oid): boolean {
  return namespaceId === PG_TOAST_NAMESPACE || isTempToastNamespace(namespaceId);
}

/**
 * IsReservedName
 *   True iff name starts with the pg_ prefix.
 *
 *   For some classes of objects, the prefix pg_ is reserved for
 *   system objects only.  As of 8.0, this was only true for
 *   schema and tablespace names.  With 9.6, this is also true
 *   for roles.
 */
export function IsReservedName(name: Ptr): boolean {
  // ugly coding for speed
  return name.$m.i8[name.$o] === 112 /* 'p' */ && name.$m.i8[name.$o + 1] === 103 /* 'g' */ && name.$m.i8[name.$o + 2] === 95 /* '_' */;
}

/**
 * IsSharedRelation
 *   Given the OID of a relation, determine whether it's supposed to be
 *   shared across an entire database cluster.
 *
 * In older releases, this had to be hard-wired so that we could compute the
 * locktag for a relation and lock it before examining its catalog entry.
 * Since we now have MVCC catalog access, the race conditions that made that
 * a hard requirement are gone, so we could look at relaxing this restriction.
 * However, if we scanned the pg_class entry to find relisshared, and only
 * then locked the relation, pg_class could get updated in the meantime,
 * forcing us to scan the relation again, which would definitely be complex
 * and might have undesirable performance consequences.  Fortunately, the set
 * of shared relations is fairly static, so a hand-maintained list of their
 * OIDs isn't completely impractical.
 */
export function IsSharedRelation(relationId: Oid): boolean {
  // These are the shared catalogs (look for BKI_SHARED_RELATION)
  if (relationId === AuthIdRelationId || relationId === AuthMemRelationId || relationId === DatabaseRelationId || relationId === DbRoleSettingRelationId || relationId === ParameterAclRelationId || relationId === ReplicationOriginRelationId || relationId === SharedDependRelationId || relationId === SharedDescriptionRelationId || relationId === SharedSecLabelRelationId || relationId === SubscriptionRelationId || relationId === TableSpaceRelationId) {
    return true;
  }
  // These are their indexes
  if (relationId === AuthIdOidIndexId || relationId === AuthIdRolnameIndexId || relationId === AuthMemMemRoleIndexId || relationId === AuthMemRoleMemIndexId || relationId === AuthMemOidIndexId || relationId === AuthMemGrantorIndexId || relationId === DatabaseNameIndexId || relationId === DatabaseOidIndexId || relationId === DbRoleSettingDatidRolidIndexId || relationId === ParameterAclOidIndexId || relationId === ParameterAclParnameIndexId || relationId === ReplicationOriginIdentIndex || relationId === ReplicationOriginNameIndex || relationId === SharedDependDependerIndexId || relationId === SharedDependReferenceIndexId || relationId === SharedDescriptionObjIndexId || relationId === SharedSecLabelObjectIndexId || relationId === SubscriptionNameIndexId || relationId === SubscriptionObjectIndexId || relationId === TablespaceNameIndexId || relationId === TablespaceOidIndexId) {
    return true;
  }
  // These are their toast tables and toast indexes
  if (relationId === PgDatabaseToastTable || relationId === PgDatabaseToastIndex || relationId === PgDbRoleSettingToastTable || relationId === PgDbRoleSettingToastIndex || relationId === PgParameterAclToastTable || relationId === PgParameterAclToastIndex || relationId === PgShdescriptionToastTable || relationId === PgShdescriptionToastIndex || relationId === PgShseclabelToastTable || relationId === PgShseclabelToastIndex || relationId === PgSubscriptionToastTable || relationId === PgSubscriptionToastIndex || relationId === PgTablespaceToastTable || relationId === PgTablespaceToastIndex) {
    return true;
  }
  return false;
}

/**
 * IsPinnedObject
 *   Given the class + OID identity of a database object, report whether
 *   it is "pinned", that is not droppable because the system requires it.
 *
 * We used to represent this explicitly in pg_depend, but that proved to be
 * an undesirable amount of overhead, so now we rely on an OID range test.
 */
export function IsPinnedObject(classId: Oid, objectId: Oid): boolean {
  // Objects with OIDs above FirstUnpinnedObjectId are never pinned.  Since
  // the OID generator skips this range when wrapping around, this check
  // guarantees that user-defined objects are never considered pinned.
  if (objectId >= FirstUnpinnedObjectId) {
    return false;
  }
  // Large objects are never pinned.  We need this special case because
  // their OIDs can be user-assigned.
  if (classId === LargeObjectRelationId) {
    return false;
  }
  // There are a few objects defined in the catalog .dat files that, as a
  // matter of policy, we prefer not to treat as pinned.  We used to handle
  // that by excluding them from pg_depend, but it's just as easy to
  // hard-wire their OIDs here.  (If the user does indeed drop and recreate
  // them, they'll have new but certainly-unpinned OIDs, so no problem.)
  //
  // Checking both classId and objectId is overkill, since OIDs below
  // FirstGenbkiObjectId should be globally unique, but do it anyway for
  // robustness.
  // the public namespace is not pinned
  if (classId === NamespaceRelationId && objectId === PG_PUBLIC_NAMESPACE) {
    return false;
  }
  // Databases are never pinned.  It might seem that it'd be prudent to pin
  // at least template0; but we do this intentionally so that template0 and
  // template1 can be rebuilt from each other, thus letting them serve as
  // mutual backups (as long as you've not modified template1, anyway).
  if (classId === DatabaseRelationId) {
    return false;
  }
  // All other initdb-created objects are pinned.  This is overkill (the
  // system doesn't really depend on having every last weird datatype, for
  // instance) but generating only the minimum required set of dependencies
  // seems hard, and enforcing an accurate list would be much more expensive
  // than the simple range test used here.
  return true;
}

/**
 * GetNewOidWithIndex
 *   Generate a new OID that is unique within the system relation.
 *
 * Since the OID is not immediately inserted into the table, there is a
 * race condition here; but a problem could occur only if someone else
 * managed to cycle through 2^32 OIDs and generate the same OID before we
 * finish inserting our row.  This seems unlikely to be a problem.  Note
 * that if we had to *commit* the row to end the race condition, the risk
 * would be rather higher; therefore we use SnapshotAny in the test, so that
 * we will see uncommitted rows.  (We used to use SnapshotDirty, but that has
 * the disadvantage that it ignores recently-deleted rows, creating a risk
 * of transient conflicts for as long as our own MVCC snapshots think a
 * recently-deleted row is live.  The risk is far higher when selecting TOAST
 * OIDs, because SnapshotToast considers dead rows as active indefinitely.)
 *
 * Note that we are effectively assuming that the table has a relatively small
 * number of entries (much less than 2^32) and there aren't very long runs of
 * consecutive existing OIDs.  This is a mostly reasonable assumption for
 * system catalogs.
 *
 * Caller must have a suitable lock on the relation.
 */
export function GetNewOidWithIndex(relation: RelationData, indexId: Oid, oidcolumn: AttrNumber): Oid {
  let newOid: Oid = 0;
  let scan: SysScanDescData = null;
  let collides: boolean = false;
  let retries: bigint = 0n;
  let retries_before_log: bigint = 1000000n;
  // Only system relations are supported
  // In bootstrap mode, we don't have any indexes to use
  if (Mode === BootstrapProcessing) {
    return GetNewObjectId();
  }
  // We should never be asked to generate a new pg_type OID during
  // pg_upgrade; doing so would risk collisions with the OIDs it wants to
  // assign.  Hitting this assert means there's some path where we failed to
  // ensure that a type OID is determined by commands in the dump script.
  const key = new ScanKeyData();
  // Generate new OIDs until we find one not in the table
  do {
    CHECK_FOR_INTERRUPTS();
    newOid = GetNewObjectId();
    ScanKeyInit(key, oidcolumn, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(newOid));
    // see notes above about using SnapshotAny
    scan = systable_beginscan(relation, indexId, true, SnapshotAnyData, 1, key);
    collides = systable_getnext(scan) !== null;
    systable_endscan(scan);
    // Log that we iterate more than GETNEWOID_LOG_THRESHOLD but have not
    // yet found OID unused in the relation. Then repeat logging with
    // exponentially increasing intervals until we iterate more than
    // GETNEWOID_LOG_MAX_INTERVAL. Finally repeat logging every
    // GETNEWOID_LOG_MAX_INTERVAL unless an unused OID is found. This
    // logic is necessary not to fill up the server log with the similar
    // messages.
    if (retries >= retries_before_log) {
      ereport(15, $c, 544, 'GetNewOidWithIndex')?.(errmsg("still searching for an unused OID in relation \"%s\"", relation.rd_rel.relname.data), errdetail_plural($("OID candidates have been checked %lu time, but no unused OID has been found yet."), $("OID candidates have been checked %lu times, but no unused OID has been found yet."), Number(retries), retries));
      // Double the number of retries to do before logging next until it
      // reaches GETNEWOID_LOG_MAX_INTERVAL.
      if (BigInt.asUintN(64, retries_before_log * 2n) <= 128000000n) {
        retries_before_log = BigInt.asUintN(64, retries_before_log * 2n);
      } else {
        retries_before_log = BigInt.asUintN(64, retries_before_log + 128000000n);
      }
    }
    retries++;
  } while (collides);
  // If at least one log message is emitted, also log the completion of OID
  // assignment.
  if (retries > 1000000n) {
    ereport(15, $c, 571, 'GetNewOidWithIndex')?.(errmsg_plural($("new OID has been assigned in relation \"%s\" after %lu retry"), $("new OID has been assigned in relation \"%s\" after %lu retries"), Number(retries), relation.rd_rel.relname.data, retries));
  }
  return newOid;
}

/**
 * GetNewRelFileNumber
 *   Generate a new relfilenumber that is unique within the
 *   database of the given tablespace.
 *
 * If the relfilenumber will also be used as the relation's OID, pass the
 * opened pg_class catalog, and this routine will guarantee that the result
 * is also an unused OID within pg_class.  If the result is to be used only
 * as a relfilenumber for an existing relation, pass NULL for pg_class.
 *
 * As with GetNewOidWithIndex(), there is some theoretical risk of a race
 * condition, but it doesn't seem worth worrying about.
 *
 * Note: we don't support using this in bootstrap mode.  All relations
 * created by bootstrap have preassigned OIDs, so there's no need.
 */
export function GetNewRelFileNumber(reltablespace: Oid, pg_class: RelationData, relpersistence: number): RelFileNumber {
  let collides: boolean = false;
  let procNumber: ProcNumber = 0;
  // If we ever get here during pg_upgrade, there's something wrong; all
  // relfilenumber assignments during a binary-upgrade run should be
  // determined by commands in the dump script.
  switch (relpersistence) {
    case RELPERSISTENCE_TEMP:
      procNumber = ParallelLeaderProcNumber === -1 ? MyProcNumber : ParallelLeaderProcNumber;
      break;
    case RELPERSISTENCE_UNLOGGED:
    case RELPERSISTENCE_PERMANENT:
      procNumber = -1;
      break;
    default:
      throw elog(21, $c, 622, 'GetNewRelFileNumber')("invalid relpersistence: %c", relpersistence);
      return InvalidRelFileNumber; // placate compiler
  }
  const rlocator = RelFileLocatorBackend.alloc();
  // This logic should match RelationInitPhysicalAddr
  rlocator.$m.setU32(rlocator.$o /* locator.spcOid */, reltablespace ? reltablespace : MyDatabaseTableSpace);
  rlocator.$m.setU32(rlocator.$o + 4 /* locator.dbOid */, rlocator.$m.getU32(rlocator.$o /* locator.spcOid */) === GLOBALTABLESPACE_OID ? InvalidOid : MyDatabaseId);
  // The relpath will vary based on the backend number, so we must
  // initialize that properly here to make sure that any collisions based on
  // filename are properly detected.
  rlocator.backend = procNumber;
  let rpath = RelPathStr.alloc();
  do {
    CHECK_FOR_INTERRUPTS();
    // Generate the OID
    if (pg_class) {
      rlocator.$m.setU32(rlocator.$o + 8 /* locator.relNumber */, GetNewOidWithIndex(pg_class, ClassOidIndexId, Anum_pg_class_oid));
    } else {
      rlocator.$m.setU32(rlocator.$o + 8 /* locator.relNumber */, GetNewObjectId());
    }
    // Check for existing file of same name
    setPlain(rpath, GetRelationPath(rlocator.$m.getU32(rlocator.$o + 4 /* locator.dbOid */), rlocator.$m.getU32(rlocator.$o /* locator.spcOid */), rlocator.$m.getU32(rlocator.$o + 8 /* locator.relNumber */), rlocator.backend, MAIN_FORKNUM), 72);
    if (access(rpath.str, F_OK) === 0) {
      // definite collision
      collides = true;
    } else {
      // Here we have a little bit of a dilemma: if errno is something
      // other than ENOENT, should we declare a collision and loop? In
      // practice it seems best to go ahead regardless of the errno.  If
      // there is a colliding file we will get an smgr failure when we
      // attempt to create the new relation file.
      collides = false;
    }
  } while (collides);
  return rlocator.$m.getU32(rlocator.$o + 8 /* locator.relNumber */);
}

/**
 * SQL callable interface for GetNewOidWithIndex().  Outside of initdb's
 * direct insertions into catalog tables, and recovering from corruption, this
 * should rarely be needed.
 *
 * Function is intentionally not documented in the user facing docs.
 */
export function pg_nextoid(fcinfo: FunctionCallInfoBaseData): Datum {
  const reloid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const attname: NameData = DatumGetName(fcinfo.args[1].value);
  const idxoid: Oid = DatumGetObjectId(fcinfo.args[2].value);
  let rel: RelationData = null;
  let idx: RelationData = null;
  let atttuple: HeapTupleData = null;
  let attform: FormData_pg_attribute = null;
  let attno: AttrNumber = 0;
  let newoid: Oid = 0;
  // As this function is not intended to be used during normal running, and
  // only supports system catalogs (which require superuser permissions to
  // modify), just checking for superuser ought to not obstruct valid
  // usecases.
  if (!superuser()) {
    throw ereport(21, $c, 701, 'pg_nextoid')(errcode(16797828), errmsg("must be superuser to call %s()", "pg_nextoid"));
  }
  rel = table_open(reloid, RowExclusiveLock);
  idx = index_open(idxoid, RowExclusiveLock);
  if (!IsSystemRelation(rel)) {
    throw ereport(21, $c, 710, 'pg_nextoid')(errcode(50856066), errmsg("pg_nextoid() can only be used on system catalogs"));
  }
  if (idx.rd_index.indrelid !== rel.rd_id) {
    throw ereport(21, $c, 715, 'pg_nextoid')(errcode(50856066), errmsg("index \"%s\" does not belong to table \"%s\"", idx.rd_rel.relname.data, rel.rd_rel.relname.data));
  }
  atttuple = SearchSysCacheAttName(reloid, attname.data);
  if (atttuple === null) {
    throw ereport(21, $c, 723, 'pg_nextoid')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", attname.data, rel.rd_rel.relname.data));
  }
  attform = FormData_pg_attribute.of(GETSTRUCT(atttuple));
  attno = attform.attnum;
  if (attform.atttypid !== OIDOID) {
    throw ereport(21, $c, 732, 'pg_nextoid')(errcode(50856066), errmsg("column \"%s\" is not of type oid", attname.data));
  }
  if (idx.rd_index.indnkeyatts !== 1 || idx.rd_index.indkey.values$at(0) !== attno) {
    throw ereport(21, $c, 739, 'pg_nextoid')(errcode(50856066), errmsg("index \"%s\" is not the index for column \"%s\"", idx.rd_rel.relname.data, attname.data));
  }
  newoid = GetNewOidWithIndex(rel, idxoid, attno);
  ReleaseSysCache(atttuple);
  table_close(rel, RowExclusiveLock);
  index_close(idx, RowExclusiveLock);
  return ObjectIdGetDatum(newoid);
}

/**
 * SQL callable interface for StopGeneratingPinnedObjectIds().
 *
 * This is only to be used by initdb, so it's intentionally not documented in
 * the user facing docs.
 */
export function pg_stop_making_pinned_objects(fcinfo: FunctionCallInfoBaseData): Datum {
  // Belt-and-suspenders check, since StopGeneratingPinnedObjectIds will
  // fail anyway in non-single-user mode.
  if (!superuser()) {
    throw ereport(21, $c, 768, 'pg_stop_making_pinned_objects')(errcode(16797828), errmsg("must be superuser to call %s()", "pg_stop_making_pinned_objects"));
  }
  StopGeneratingPinnedObjectIds();
  return 0;
}
