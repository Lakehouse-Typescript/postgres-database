// toasting.c
//   This file contains routines to support creation of toast tables
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/catalog/toasting.c
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, TupleDescInitEntry, populate_compact_attribute } from '../access/common/tupdesc.ts';
import { systable_inplace_update_begin, systable_inplace_update_finish } from '../access/index/genam.ts';
import { table_close, table_open, table_openrv } from '../access/table/table.ts';
import { CommandCounterIncrement } from '../access/transam/xact.ts';
import { IsCatalogRelation } from './catalog.ts';
import { binary_upgrade_next_toast_pg_class_oid, heap_create_with_catalog } from './heap.ts';
import { index_create } from './index.ts';
import { CatalogTupleUpdate } from './indexing.ts';
import { GetTempToastNamespace, isTempOrTempToastNamespace } from './namespace.ts';
import { recordDependencyOn } from './pg_depend.ts';
import { list_make2_impl } from '../nodes/list.ts';
import { makeRangeVar } from '../nodes/makefuncs.ts';
import { SearchSysCacheCopy } from '../utils/cache/syscache.ts';
import { IsBinaryUpgrade } from '../utils/init/globals.ts';
import { Mode } from '../utils/init/miscinit.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_relation_needs_toast_table, table_relation_toast_am } from '../../include/access/tableam.inline.ts';
import { InvalidCompressionMethod } from '../../include/access/toast_compression.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { DEPENDENCY_INTERNAL } from '../../include/catalog/dependency.ts';
import { INDEX_CREATE_IS_PRIMARY, INDEX_CREATE_SUPPRESS_PROGRESS } from '../../include/catalog/index.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { BTREE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_oid, ClassOidIndexId, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_TOASTVALUE, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { PG_TOAST_NAMESPACE } from '../../include/catalog/pg_namespace_d.ts';
import { INT4_BTREE_OPS_OID, OID_BTREE_OPS_OID } from '../../include/catalog/pg_opclass_d.ts';
import { BYTEAOID, INT4OID, OIDOID, TYPSTORAGE_PLAIN } from '../../include/catalog/pg_type_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { BootstrapProcessing } from '../../include/miscadmin.ts';
import { IndexInfo } from '../../include/nodes/execnodes.ts';
import { T_IndexInfo, T_List } from '../../include/nodes/nodes.ts';
import { list_make_ptr_cell } from '../../include/nodes/pg_list.inline.ts';
import { ONCOMMIT_NOOP } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock, ShareLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { $, Arr, Datum, Ptr, allocArray, firstOf, makeNode, newBytes } from '../../runtime/c.ts';
import { ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'toasting.c';

/**
 * CreateToastTable variants
 *   If the table needs a toast table, and doesn't already have one,
 *   then create a toast table for it.
 *
 * reloptions for the toast table can be passed, too.  Pass (Datum) 0
 * for default reloptions.
 *
 * We expect the caller to have verified that the relation is a table and have
 * already done any necessary permission checks.  Callers expect this function
 * to end with CommandCounterIncrement if it makes any changes.
 */
export function AlterTableCreateToastTable(relOid: Oid, reloptions: Datum, lockmode: LOCKMODE): void {
  CheckAndCreateToastTable(relOid, reloptions, lockmode, true, InvalidOid);
}

export function NewHeapCreateToastTable(relOid: Oid, reloptions: Datum, lockmode: LOCKMODE, OIDOldToast: Oid): void {
  CheckAndCreateToastTable(relOid, reloptions, lockmode, false, OIDOldToast);
}

export function NewRelationCreateToastTable(relOid: Oid, reloptions: Datum): void {
  CheckAndCreateToastTable(relOid, reloptions, AccessExclusiveLock, false, InvalidOid);
}

export function CheckAndCreateToastTable(relOid: Oid, reloptions: Datum, lockmode: LOCKMODE, check: boolean, OIDOldToast: Oid): void {
  let rel: RelationData = null;
  rel = table_open(relOid, lockmode);
  // create_toast_table does all the work
  create_toast_table(rel, InvalidOid, InvalidOid, reloptions, lockmode, check, OIDOldToast);
  table_close(rel, NoLock);
}

/**
 * Create a toast table during bootstrap
 *
 * Here we need to prespecify the OIDs of the toast table and its index
 */
export function BootstrapToastTable(relName: Ptr, toastOid: Oid, toastIndexOid: Oid): void {
  let rel: RelationData = null;
  rel = table_openrv(makeRangeVar(null, relName, -1), AccessExclusiveLock);
  if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_MATVIEW) {
    throw elog(21, $c, 107, 'BootstrapToastTable')("\"%s\" is not a table or materialized view", relName);
  }
  // create_toast_table does all the work
  if (!create_toast_table(rel, toastOid, toastIndexOid, 0, AccessExclusiveLock, false, InvalidOid)) {
    throw elog(21, $c, 113, 'BootstrapToastTable')("\"%s\" does not require a toast table", relName);
  }
  table_close(rel, NoLock);
}

/**
 * create_toast_table --- internal workhorse
 *
 * rel is already opened and locked
 * toastOid and toastIndexOid are normally InvalidOid, but during
 * bootstrap they can be nonzero to specify hand-assigned OIDs
 */
export function create_toast_table(rel: RelationData, toastOid: Oid, toastIndexOid: Oid, reloptions: Datum, lockmode: LOCKMODE, check: boolean, OIDOldToast: Oid): boolean {
  const relOid: Oid = rel.rd_id;
  const reltup = [null] as Arr<HeapTupleData>;
  let tupdesc: TupleDescData = null;
  let shared_relation: boolean = false;
  let mapped_relation: boolean = false;
  let toast_rel: RelationData = null;
  let class_rel: RelationData = null;
  let toast_relid: Oid = 0;
  let namespaceid: Oid = 0;
  let indexInfo: IndexInfo = null;
  // Is it already toasted?
  if (rel.rd_rel.reltoastrelid !== InvalidOid) {
    return false;
  }
  // Check to see whether the table actually needs a TOAST table.
  if (!IsBinaryUpgrade) {
    // Normal mode, normal check
    if (!needs_toast_table(rel)) {
      return false;
    }
  } else {
    // In binary-upgrade mode, create a TOAST table if and only if
    // pg_upgrade told us to (ie, a TOAST table OID has been provided).
    //
    // This indicates that the old cluster had a TOAST table for the
    // current table.  We must create a TOAST table to receive the old
    // TOAST file, even if the table seems not to need one.
    //
    // Contrariwise, if the old cluster did not have a TOAST table, we
    // should be able to get along without one even if the new version's
    // needs_toast_table rules suggest we should have one.  There is a lot
    // of daylight between where we will create a TOAST table and where
    // one is really necessary to avoid failures, so small cross-version
    // differences in the when-to-create heuristic shouldn't be a problem.
    // If we tried to create a TOAST table anyway, we would have the
    // problem that it might take up an OID that will conflict with some
    // old-cluster table we haven't seen yet.
    if (binary_upgrade_next_toast_pg_class_oid === 0) {
      return false;
    }
  }
  // If requested check lockmode is sufficient. This is a cross check in
  // case of errors or conflicting decisions in earlier code.
  if (check && lockmode !== AccessExclusiveLock) {
    throw elog(21, $c, 194, 'create_toast_table')("AccessExclusiveLock required to add toast table.");
  }
  const toast_relname = newBytes(64);
  // Create the toast table and its index
  pg_snprintf(toast_relname, 64, "pg_toast_%u", relOid);
  const toast_idxname = newBytes(64);
  pg_snprintf(toast_idxname, 64, "pg_toast_%u_index", relOid);
  // this is pretty painful...  need a tuple descriptor
  tupdesc = CreateTemplateTupleDesc(3);
  TupleDescInitEntry(tupdesc, 1, $("chunk_id"), OIDOID, -1, 0);
  TupleDescInitEntry(tupdesc, 2, $("chunk_seq"), INT4OID, -1, 0);
  TupleDescInitEntry(tupdesc, 3, $("chunk_data"), BYTEAOID, -1, 0);
  // Ensure that the toast table doesn't itself get toasted, or we'll be
  // toast :-(.  This is essential for chunk_data because type bytea is
  // toastable; hit the other two just to be sure.
  TupleDescAttr(tupdesc, 0).attstorage = TYPSTORAGE_PLAIN;
  TupleDescAttr(tupdesc, 1).attstorage = TYPSTORAGE_PLAIN;
  TupleDescAttr(tupdesc, 2).attstorage = TYPSTORAGE_PLAIN;
  // Toast field should not be compressed
  TupleDescAttr(tupdesc, 0).attcompression = InvalidCompressionMethod;
  TupleDescAttr(tupdesc, 1).attcompression = InvalidCompressionMethod;
  TupleDescAttr(tupdesc, 2).attcompression = InvalidCompressionMethod;
  populate_compact_attribute(tupdesc, 0);
  populate_compact_attribute(tupdesc, 1);
  populate_compact_attribute(tupdesc, 2);
  TupleDescFinalize(tupdesc);
  // Toast tables for regular relations go in pg_toast; those for temp
  // relations go into the per-backend temp-toast-table namespace.
  if (isTempOrTempToastNamespace(rel.rd_rel.relnamespace)) {
    namespaceid = GetTempToastNamespace();
  } else {
    namespaceid = PG_TOAST_NAMESPACE;
  }
  // Toast table is shared if and only if its parent is.
  shared_relation = rel.rd_rel.relisshared;
  // It's mapped if and only if its parent is, too
  mapped_relation = (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */) && rel.rd_rel.relfilenode === 0;
  toast_relid = heap_create_with_catalog(toast_relname, namespaceid, rel.rd_rel.reltablespace, toastOid, InvalidOid, InvalidOid, rel.rd_rel.relowner, table_relation_toast_am(rel), tupdesc, null, RELKIND_TOASTVALUE, rel.rd_rel.relpersistence, shared_relation, mapped_relation, ONCOMMIT_NOOP, reloptions, false, true, true, OIDOldToast, null);
  // make the toast relation visible, else table_open will fail
  CommandCounterIncrement();
  // ShareLock is not really needed here, but take it anyway
  toast_rel = table_open(toast_relid, ShareLock);
  // Create unique index on chunk_id, chunk_seq.
  //
  // NOTE: the normal TOAST access routines could actually function with a
  // single-column index on chunk_id only. However, the slice access
  // routines use both columns for faster access to an individual chunk. In
  // addition, we want it to be unique as a check against the possibility of
  // duplicate TOAST chunk OIDs. The index might also be a little more
  // efficient this way, since btree isn't all that happy with large numbers
  // of equal keys.
  indexInfo = makeNode(IndexInfo, T_IndexInfo);
  indexInfo.ii_NumIndexAttrs = 2;
  indexInfo.ii_NumIndexKeyAttrs = 2;
  indexInfo.ii_IndexAttrNumbers[0] = 1;
  indexInfo.ii_IndexAttrNumbers[1] = 2;
  indexInfo.ii_Expressions = null;
  indexInfo.ii_ExpressionsState = null;
  indexInfo.ii_Predicate = null;
  indexInfo.ii_PredicateState = null;
  indexInfo.ii_ExclusionOps = null;
  indexInfo.ii_ExclusionProcs = null;
  indexInfo.ii_ExclusionStrats = null;
  indexInfo.ii_Unique = true;
  indexInfo.ii_NullsNotDistinct = false;
  indexInfo.ii_ReadyForInserts = true;
  indexInfo.ii_CheckedUnchanged = false;
  indexInfo.ii_IndexUnchanged = false;
  indexInfo.ii_Concurrent = false;
  indexInfo.ii_BrokenHotChain = false;
  indexInfo.ii_ParallelWorkers = 0;
  indexInfo.ii_Am = BTREE_AM_OID;
  indexInfo.ii_AmCache = null;
  indexInfo.ii_Context = CurrentMemoryContext;
  const collationIds = new Uint32Array(2);
  collationIds[0] = InvalidOid;
  collationIds[1] = InvalidOid;
  const opclassIds = new Uint32Array(2);
  opclassIds[0] = OID_BTREE_OPS_OID;
  opclassIds[1] = INT4_BTREE_OPS_OID;
  const coloptions = new Int16Array(2);
  coloptions[0] = 0;
  coloptions[1] = 0;
  // Don't let index creation overwrite progress information for the command
  // that caused the TOAST table to be created.
  index_create(toast_rel, toast_idxname, toastIndexOid, InvalidOid, InvalidOid, InvalidOid, indexInfo, list_make2_impl(T_List, list_make_ptr_cell($("chunk_id")), list_make_ptr_cell($("chunk_seq"))), BTREE_AM_OID, rel.rd_rel.reltablespace, collationIds, opclassIds, null, coloptions, null, 0, INDEX_CREATE_IS_PRIMARY | INDEX_CREATE_SUPPRESS_PROGRESS, 0, true, true, null);
  table_close(toast_rel, NoLock);
  // Store the toast table's OID in the parent relation's pg_class row
  class_rel = table_open(RelationRelationId, RowExclusiveLock);
  if (Mode !== BootstrapProcessing) {
    // normal case, use a transactional update
    reltup[0] = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relOid), 0, 0, 0);
    if (reltup[0] === null) {
      throw elog(21, $c, 354, 'create_toast_table')("cache lookup failed for relation %u", relOid);
    }
    FormData_pg_class.of(GETSTRUCT(reltup[0])).reltoastrelid = toast_relid;
    CatalogTupleUpdate(class_rel, reltup[0].t_self, reltup[0]);
  } else {
    // While bootstrapping, we cannot UPDATE, so overwrite in-place
    const state_ = [null] as Arr<any>;
    const key = allocArray(ScanKeyData, 1);
    ScanKeyInit(key[0], Anum_pg_class_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relOid));
    systable_inplace_update_begin(class_rel, ClassOidIndexId, true, null, 1, firstOf(key), reltup, state_);
    if (reltup[0] === null) {
      throw elog(21, $c, 374, 'create_toast_table')("cache lookup failed for relation %u", relOid);
    }
    FormData_pg_class.of(GETSTRUCT(reltup[0])).reltoastrelid = toast_relid;
    systable_inplace_update_finish(state_[0], reltup[0]);
  }
  heap_freetuple(reltup[0]);
  table_close(class_rel, RowExclusiveLock);
  // Register dependency from the toast table to the main, so that the toast
  // table will be deleted if the main is.  Skip this in bootstrap mode.
  if (Mode !== BootstrapProcessing) {
    const baseobject = new ObjectAddress();
    baseobject.classId = RelationRelationId;
    baseobject.objectId = relOid;
    baseobject.objectSubId = 0;
    const toastobject = new ObjectAddress();
    toastobject.classId = RelationRelationId;
    toastobject.objectId = toast_relid;
    toastobject.objectSubId = 0;
    recordDependencyOn(toastobject, baseobject, DEPENDENCY_INTERNAL);
  }
  // Make changes visible
  CommandCounterIncrement();
  return true;
}

/** Check to see whether the table needs a TOAST table. */
export function needs_toast_table(rel: RelationData): boolean {
  // No need to create a TOAST table for partitioned tables.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    return false;
  }
  // We cannot allow toasting a shared relation after initdb (because
  // there's no way to mark it toasted in other databases' pg_class).
  if (rel.rd_rel.relisshared && Mode !== BootstrapProcessing) {
    return false;
  }
  // Ignore attempts to create toast tables on catalog tables after initdb.
  // Which catalogs get toast tables is explicitly chosen in catalog/pg_*.h.
  // (We could get here via some ALTER TABLE command if the catalog doesn't
  // have a toast table.)
  if (IsCatalogRelation(rel) && Mode !== BootstrapProcessing) {
    return false;
  }
  // Otherwise, let the AM decide.
  return table_relation_needs_toast_table(rel);
}
