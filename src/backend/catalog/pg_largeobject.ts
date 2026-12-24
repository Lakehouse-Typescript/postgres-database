// pg_largeobject.c
//   routines to support manipulation of the pg_largeobject relation
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_largeobject.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { get_user_default_acl, recordDependencyOnNewAcl } from './aclchk.ts';
import { GetNewOidWithIndex } from './catalog.ts';
import { CatalogTupleDelete, CatalogTupleInsert } from './indexing.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { Anum_pg_largeobject_loid, LargeObjectLOidPNIndexId, LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { Anum_pg_largeobject_metadata_lomacl, Anum_pg_largeobject_metadata_lomowner, Anum_pg_largeobject_metadata_oid, LargeObjectMetadataOidIndexId, LargeObjectMetadataRelationId } from '../../include/catalog/pg_largeobject_metadata_d.ts';
import { OBJECT_LARGEOBJECT } from '../../include/nodes/parsenodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { Arr, Datum, allocArray, fillAs, firstOf, newArray } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ArrayType } from '../../include/utils/array.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/** For error reports. */
const $c = 'pg_largeobject.c';

/**
 * Create a large object having the given LO identifier.
 *
 * We create a new large object by inserting an entry into
 * pg_largeobject_metadata without any data pages, so that the object
 * will appear to exist with size 0.
 */
export function LargeObjectCreate(loid: Oid): Oid {
  let pg_lo_meta: RelationData = null;
  let ntup: HeapTupleData = null;
  let loid_new: Oid = 0;
  let ownerId: Oid = 0;
  let lomacl: ArrayType = null;
  pg_lo_meta = table_open(LargeObjectMetadataRelationId, RowExclusiveLock);
  const values = newArray<Datum>(3, 0);
  // Insert metadata of the largeobject
  fillAs(values, "datum", 0, 24);
  const nulls = newArray(3, false);
  fillAs(nulls, "bool", 0, 3);
  if (loid !== 0) {
    loid_new = loid;
  } else {
    loid_new = GetNewOidWithIndex(pg_lo_meta, LargeObjectMetadataOidIndexId, Anum_pg_largeobject_metadata_oid);
  }
  ownerId = GetUserId();
  lomacl = get_user_default_acl(OBJECT_LARGEOBJECT, ownerId, InvalidOid);
  values[Anum_pg_largeobject_metadata_oid - 1] = ObjectIdGetDatum(loid_new);
  values[Anum_pg_largeobject_metadata_lomowner - 1] = ObjectIdGetDatum(ownerId);
  if (lomacl !== null) {
    values[Anum_pg_largeobject_metadata_lomacl - 1] = lomacl ?? 0;
  } else {
    nulls[Anum_pg_largeobject_metadata_lomacl - 1] = true;
  }
  ntup = heap_form_tuple(pg_lo_meta.rd_att, values, nulls);
  CatalogTupleInsert(pg_lo_meta, ntup);
  heap_freetuple(ntup);
  table_close(pg_lo_meta, RowExclusiveLock);
  // dependencies on roles mentioned in default ACL
  recordDependencyOnNewAcl(LargeObjectRelationId, loid_new, 0, ownerId, lomacl);
  return loid_new;
}

/**
 * Drop a large object having the given LO identifier.  Both the data pages
 * and metadata must be dropped.
 */
export function LargeObjectDrop(loid: Oid): void {
  let pg_lo_meta: RelationData = null;
  let pg_largeobject: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  pg_lo_meta = table_open(LargeObjectMetadataRelationId, RowExclusiveLock);
  pg_largeobject = table_open(LargeObjectRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 1);
  // Delete an entry from pg_largeobject_metadata
  ScanKeyInit(skey[0], Anum_pg_largeobject_metadata_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(loid));
  scan = systable_beginscan(pg_lo_meta, LargeObjectMetadataOidIndexId, true, null, 1, firstOf(skey));
  tuple = systable_getnext(scan);
  if (tuple === null) {
    throw ereport(21, $c, 125, 'LargeObjectDrop')(errcode(67137668), errmsg("large object %u does not exist", loid));
  }
  CatalogTupleDelete(pg_lo_meta, tuple.t_self);
  systable_endscan(scan);
  // Delete all the associated entries from pg_largeobject
  ScanKeyInit(skey[0], Anum_pg_largeobject_loid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(loid));
  scan = systable_beginscan(pg_largeobject, LargeObjectLOidPNIndexId, true, null, 1, firstOf(skey));
  while ((tuple = systable_getnext(scan)) !== null) {
    CatalogTupleDelete(pg_largeobject, tuple.t_self);
  }
  systable_endscan(scan);
  table_close(pg_largeobject, RowExclusiveLock);
  table_close(pg_lo_meta, RowExclusiveLock);
}

/**
 * LargeObjectExists
 *
 * We don't use the system cache for large object metadata, for fear of
 * using too much local memory.
 *
 * This function always scans the system catalog using an up-to-date snapshot,
 * so it should not be used when a large object is opened in read-only mode
 * (because large objects opened in read only mode are supposed to be viewed
 * relative to the caller's snapshot, whereas in read-write mode they are
 * relative to a current snapshot).
 */
export function LargeObjectExists(loid: Oid): boolean {
  return LargeObjectExistsWithSnapshot(loid, null);
}

/** Same as LargeObjectExists(), except snapshot to read with can be specified. */
export function LargeObjectExistsWithSnapshot(loid: Oid, snapshot: SnapshotData): boolean {
  let pg_lo_meta: RelationData = null;
  let sd: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let retval: boolean = false;
  const skey = allocArray(ScanKeyData, 1);
  ScanKeyInit(skey[0], Anum_pg_largeobject_metadata_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(loid));
  pg_lo_meta = table_open(LargeObjectMetadataRelationId, AccessShareLock);
  sd = systable_beginscan(pg_lo_meta, LargeObjectMetadataOidIndexId, true, snapshot, 1, firstOf(skey));
  tuple = systable_getnext(sd);
  if (tuple !== null) {
    retval = true;
  }
  systable_endscan(sd);
  table_close(pg_lo_meta, AccessShareLock);
  return retval;
}
