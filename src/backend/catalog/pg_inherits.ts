// pg_inherits.c
//   routines to support manipulation of the pg_inherits relation
//
// Note: currently, this module mostly contains inquiry functions; actual
// creation and deletion of pg_inherits entries is mostly done in tablecmds.c.
// Perhaps someday that code should be moved here, but it'd have to be
// disentangled from other stuff such as pg_depend updates.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/pg_inherits.c
import { heap_form_tuple, heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CatalogTupleDelete, CatalogTupleInsert } from './indexing.ts';
import { lappend_int, lappend_oid, list_free, list_make1_impl, list_member_oid } from '../nodes/list.ts';
import { typeOrDomainTypeRelid, typeidTypeRelid } from '../parser/parse_type.ts';
import { LockRelationOid, UnlockRelationOid } from '../storage/lmgr/lmgr.ts';
import { oid_cmp } from '../utils/adt/oid.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheExists } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { CurrentMemoryContext } from '../utils/mmgr/mcxt.ts';
import { ActiveSnapshotSet, GetActiveSnapshot, XidInMVCCSnapshot } from '../utils/time/snapmgr.ts';
import { GETSTRUCT, HeapTupleHeaderGetXmin } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TransactionIdFollows } from '../../include/access/transam.inline.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { FormData_pg_inherits } from '../../include/catalog/pg_inherits.ts';
import { Anum_pg_inherits_inhdetachpending, Anum_pg_inherits_inhparent, Anum_pg_inherits_inhrelid, Anum_pg_inherits_inhseqno, InheritsParentIndexId, InheritsRelationId, InheritsRelidSeqnoIndexId } from '../../include/catalog/pg_inherits_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { T_IntList, T_OidList } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_int_cell, list_make_oid_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER } from '../../include/utils/hsearch.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, elemAt, fillAs, firstOf, newArray, numbers, reallocArr, scalarBox, typed } from '../../runtime/c.ts';
import { BoolGetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search } from '../../runtime/hash.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_qsort } from '../../runtime/sort.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TransactionId } from '../../include/c.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';
import type { HTAB } from '../../runtime/hash.ts';

/** Entry of a hash table used in find_all_inheritors. See below. */
export class SeenRelsEntry extends Struct {
  /** relation oid */
  rel_id: Oid = 0;
  /** its position in output list(s) */
  list_index: number = 0;
  $copy(s: any): void { this.rel_id = s.rel_id; this.list_index = s.list_index; }
  $clear(): void { this.rel_id = 0; this.list_index = 0; }
  static at(p: SeenRelsEntry, i: number): SeenRelsEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["rel_id", 0, "u32", 0], ["list_index", 4, "i32", 0]];
}

/** For error reports. */
const $c = 'pg_inherits.c';

// Entry of a hash table used in find_all_inheritors. See below.

// relation oid

// its position in output list(s)

/**
 * find_inheritance_children
 *
 * Returns a list containing the OIDs of all relations which
 * inherit *directly* from the relation with OID 'parentrelId'.
 *
 * The specified lock type is acquired on each child relation (but not on the
 * given rel; caller should already have locked it).  If lockmode is NoLock
 * then no locks are acquired, but caller must beware of race conditions
 * against possible DROPs of child relations.
 *
 * Partitions marked as being detached are omitted; see
 * find_inheritance_children_extended for details.
 */
export function find_inheritance_children(parentrelId: Oid, lockmode: LOCKMODE): List {
  return find_inheritance_children_extended(parentrelId, true, lockmode, null, null);
}

/**
 * find_inheritance_children_extended
 *
 * As find_inheritance_children, with more options regarding detached
 * partitions.
 *
 * If a partition's pg_inherits row is marked "detach pending",
 * *detached_exist (if not null) is set true.
 *
 * If omit_detached is true and there is an active snapshot (not the same as
 * the catalog snapshot used to scan pg_inherits!) and a pg_inherits tuple
 * marked "detach pending" is visible to that snapshot, then that partition is
 * omitted from the output list.  This makes partitions invisible depending on
 * whether the transaction that marked those partitions as detached appears
 * committed to the active snapshot.  In addition, *detached_xmin (if not null)
 * is set to the xmin of the row of the detached partition.
 */
export function find_inheritance_children_extended(parentrelId: Oid, omit_detached: boolean, lockmode: LOCKMODE, detached_exist: Arr<boolean>, detached_xmin: Arr<TransactionId>): List {
  let list: List = null;
  let relation: RelationData = null;
  let scan: SysScanDescData = null;
  let inheritsTuple: HeapTupleData = null;
  let inhrelid: Oid = 0;
  let oidarr: Arr<Oid> = null;
  let maxoids: number = 0;
  let numoids: number = 0;
  let i: number = 0;
  // Can skip the scan if pg_class shows the relation has never had a
  // subclass.
  if (!has_subclass(parentrelId)) {
    return null;
  }
  // Scan pg_inherits and build a working array of subclass OIDs.
  maxoids = 32;
  oidarr = numbers(Uint32Array, maxoids);
  numoids = 0;
  relation = table_open(InheritsRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_inherits_inhparent, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parentrelId));
  scan = systable_beginscan(relation, InheritsParentIndexId, true, null, 1, firstOf(key));
  while ((inheritsTuple = systable_getnext(scan)) !== null) {
    // Cope with partitions concurrently being detached.  When we see a
    // partition marked "detach pending", we omit it from the returned set
    // of visible partitions if caller requested that and the tuple's xmin
    // does not appear in progress to the active snapshot.  (If there's no
    // active snapshot set, that means we're not running a user query, so
    // it's OK to always include detached partitions in that case; if the
    // xmin is still running to the active snapshot, then the partition
    // has not been detached yet and so we include it.)
    //
    // The reason for this hack is that we want to avoid seeing the
    // partition as alive in RI queries during REPEATABLE READ or
    // SERIALIZABLE transactions: such queries use a different snapshot
    // than the one used by regular (user) queries.
    if (FormData_pg_inherits.of(GETSTRUCT(inheritsTuple)).inhdetachpending) {
      if (detached_exist) {
        detached_exist[0] = true;
      }
      if (omit_detached && ActiveSnapshotSet()) {
        let xmin: TransactionId = 0;
        let snap: SnapshotData = null;
        xmin = HeapTupleHeaderGetXmin(inheritsTuple.t_data);
        snap = GetActiveSnapshot();
        if (!XidInMVCCSnapshot(xmin, snap)) {
          if (detached_xmin) {
            // Two detached partitions should not occur (see
            // checks in MarkInheritDetached), but if they do,
            // track the newer of the two.  Make sure to warn the
            // user, so that they can clean up.  Since this is
            // just a cross-check against potentially corrupt
            // catalogs, we don't make it a full-fledged error
            // message.
            if (detached_xmin[0] !== InvalidTransactionId) {
              elog(19, $c, 167, 'find_inheritance_children_extended')?.("more than one partition pending detach found for table with OID %u", parentrelId);
              if (TransactionIdFollows(xmin, detached_xmin[0])) {
                detached_xmin[0] = xmin;
              }
            } else {
              detached_xmin[0] = xmin;
            }
          }
          // Don't add the partition to the output list
          continue;
        }
      }
    }
    inhrelid = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple)).inhrelid;
    if (numoids >= maxoids) {
      maxoids = maxoids * 2;
      oidarr = reallocArr(oidarr, "u32", maxoids * 4);
    }
    oidarr[numoids++] = inhrelid;
  }
  systable_endscan(scan);
  table_close(relation, AccessShareLock);
  // If we found more than one child, sort them by OID.  This ensures
  // reasonably consistent behavior regardless of the vagaries of an
  // indexscan.  This is important since we need to be sure all backends
  // lock children in the same order to avoid needless deadlocks.
  if (numoids > 1) {
    pg_qsort(typed(oidarr, "u32"), numoids, 4, oid_cmp);
  }
  // Acquire locks and build the result list.
  for (i = 0; i < numoids; i++) {
    inhrelid = oidarr[i];
    if (lockmode !== NoLock) {
      // Get the lock to synchronize against concurrent drop
      LockRelationOid(inhrelid, lockmode);
      // Now that we have the lock, double-check to see if the relation
      // really exists or not.  If not, assume it was dropped while we
      // waited to acquire lock, and ignore it.
      if (!SearchSysCacheExists(RELOID, ObjectIdGetDatum(inhrelid), 0, 0, 0)) {
        // Release useless lock
        UnlockRelationOid(inhrelid, lockmode);
        // And ignore this relation
        continue;
      }
    }
    list = lappend_oid(list, inhrelid);
  }
  pfree(typed(oidarr, "u32"));
  return list;
}

/**
 * find_all_inheritors -
 *   Returns a list of relation OIDs including the given rel plus
 *   all relations that inherit from it, directly or indirectly.
 *   Optionally, it also returns the number of parents found for
 *   each such relation within the inheritance tree rooted at the
 *   given rel.
 *
 * The specified lock type is acquired on all child relations (but not on the
 * given rel; caller should already have locked it).  If lockmode is NoLock
 * then no locks are acquired, but caller must beware of race conditions
 * against possible DROPs of child relations.
 *
 * NB - No current callers of this routine are interested in children being
 * concurrently detached, so there's no provision to include them.
 */
export function find_all_inheritors(parentrelId: Oid, lockmode: LOCKMODE, numparents: Arr<List>): List {
  // hash table for O(1) rel_oid -> rel_numparents cell lookup
  let seen_rels: HTAB = null;
  let rels_list: List = null;
  let rel_numparents: List = null;
  let l: ListCell = null;
  const ctl = new HASHCTL();
  ctl.keysize = 4;
  ctl.entrysize = SeenRelsEntry.$size, ctl.$entry = SeenRelsEntry;
  ctl.hcxt = CurrentMemoryContext;
  seen_rels = hash_create($("find_all_inheritors temporary table"), 32n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // start small and extend
  // We build a list starting with the given rel and adding all direct and
  // indirect children.  We can use a single list as both the record of
  // already-found rels and the agenda of rels yet to be scanned for more
  // children.  This is a bit tricky but works because the foreach() macro
  // doesn't fetch the next list element until the bottom of the loop.  Note
  // that we can't keep pointers into the output lists; but an index is
  // sufficient.
  rels_list = list_make1_impl(T_OidList, list_make_oid_cell(parentrelId));
  rel_numparents = list_make1_impl(T_IntList, list_make_int_cell(0));
  for (let l__state = { l: rels_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const currentrel: Oid = l.oid_value;
    let currentchildren: List = null;
    let lc: ListCell = null;
    // Get the direct children of this rel
    currentchildren = find_inheritance_children(currentrel, lockmode);
    // Add to the queue only those children not already seen. This avoids
    // making duplicate entries in case of multiple inheritance paths from
    // the same parent.  (It'll also keep us from getting into an infinite
    // loop, though theoretically there can't be any cycles in the
    // inheritance graph anyway.)
    for (let lc__state = { l: currentchildren, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const child_oid = scalarBox("u32", lc.oid_value);
      const found = [false];
      let hash_entry: SeenRelsEntry = null;
      hash_entry = hash_search(seen_rels, typed(child_oid, "u32"), HASH_ENTER, found);
      if (found[0]) {
        // if the rel is already there, bump number-of-parents counter
        let numparents_cell: ListCell = null;
        numparents_cell = list_nth_cell(rel_numparents, hash_entry.list_index);
        numparents_cell.int_value++;
      } else {
        // if it's not there, add it. expect 1 parent, initially.
        hash_entry.list_index = list_length(rels_list);
        rels_list = lappend_oid(rels_list, child_oid[0]);
        rel_numparents = lappend_int(rel_numparents, 1);
      }
    }
  }
  if (numparents) {
    numparents[0] = rel_numparents;
  } else {
    list_free(rel_numparents);
  }
  hash_destroy(seen_rels);
  return rels_list;
}

/**
 * has_subclass - does this relation have any children?
 *
 * In the current implementation, has_subclass returns whether a
 * particular class *might* have a subclass. It will not return the
 * correct result if a class had a subclass which was later dropped.
 * This is because relhassubclass in pg_class is not updated immediately
 * when a subclass is dropped, primarily because of concurrency concerns.
 *
 * Currently has_subclass is only used as an efficiency hack to skip
 * unnecessary inheritance searches, so this is OK.  Note that ANALYZE
 * on a childless table will clean up the obsolete relhassubclass flag.
 *
 * Although this doesn't actually touch pg_inherits, it seems reasonable
 * to keep it here since it's normally used with the other routines here.
 */
export function has_subclass(relationId: Oid): boolean {
  let tuple: HeapTupleData = null;
  let result: boolean = false;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relationId));
  if (tuple === null) {
    throw elog(21, $c, 363, 'has_subclass')("cache lookup failed for relation %u", relationId);
  }
  result = FormData_pg_class.of(GETSTRUCT(tuple)).relhassubclass;
  ReleaseSysCache(tuple);
  return result;
}

/**
 * has_superclass - does this relation inherit from another?
 *
 * Unlike has_subclass, this can be relied on to give an accurate answer.
 * However, the caller must hold a lock on the given relation so that it
 * can't be concurrently added to or removed from an inheritance hierarchy.
 */
export function has_superclass(relationId: Oid): boolean {
  let catalog: RelationData = null;
  let scan: SysScanDescData = null;
  let result: boolean = false;
  catalog = table_open(InheritsRelationId, AccessShareLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relationId));
  scan = systable_beginscan(catalog, InheritsRelidSeqnoIndexId, true, null, 1, skey);
  result = systable_getnext(scan) !== null;
  systable_endscan(scan);
  table_close(catalog, AccessShareLock);
  return result;
}

/**
 * Given two type OIDs, determine whether the first is a complex type
 * (class type) that inherits from the second.
 *
 * This essentially asks whether the first type is guaranteed to be coercible
 * to the second.  Therefore, we allow the first type to be a domain over a
 * complex type that inherits from the second; that creates no difficulties.
 * But the second type cannot be a domain.
 */
export function typeInheritsFrom(subclassTypeId: Oid, superclassTypeId: Oid): boolean {
  let result: boolean = false;
  let subclassRelid: Oid = 0;
  let superclassRelid: Oid = 0;
  let inhrel: RelationData = null;
  let visited: List = null;
  let queue: List = null;
  let queue_item: ListCell = null;
  // We need to work with the associated relation OIDs
  subclassRelid = typeOrDomainTypeRelid(subclassTypeId);
  if (subclassRelid === InvalidOid) {
    return false; // not a complex type or domain over one
  }
  superclassRelid = typeidTypeRelid(superclassTypeId);
  if (superclassRelid === InvalidOid) {
    return false; // not a complex type
  }
  // No point in searching if the superclass has no subclasses
  if (!has_subclass(superclassRelid)) {
    return false;
  }
  // Begin the search at the relation itself, so add its relid to the queue.
  queue = list_make1_impl(T_OidList, list_make_oid_cell(subclassRelid));
  visited = null;
  inhrel = table_open(InheritsRelationId, AccessShareLock);
  // Use queue to do a breadth-first traversal of the inheritance graph from
  // the relid supplied up to the root.  Notice that we append to the queue
  // inside the loop --- this is okay because the foreach() macro doesn't
  // advance queue_item until the next loop iteration begins.
  for (let queue_item__state = { l: queue, i: 0 } as ForEachState; queue_item__state.l !== null && queue_item__state.i < queue_item__state.l.length ? (queue_item = ListCell.at(queue_item__state.l.elements, queue_item__state.i), 1) : (queue_item = null, 0); queue_item__state.i++) {
    const this_relid: Oid = queue_item.oid_value;
    let inhscan: SysScanDescData = null;
    let inhtup: HeapTupleData = null;
    // If we've seen this relid already, skip it.  This avoids extra work
    // in multiple-inheritance scenarios, and also protects us from an
    // infinite loop in case there is a cycle in pg_inherits (though
    // theoretically that shouldn't happen).
    if (list_member_oid(visited, this_relid)) {
      continue;
    }
    // Okay, this is a not-yet-seen relid. Add it to the list of
    // already-visited OIDs, then find all the types this relid inherits
    // from and add them to the queue.
    visited = lappend_oid(visited, this_relid);
    const skey = new ScanKeyData();
    ScanKeyInit(skey, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(this_relid));
    inhscan = systable_beginscan(inhrel, InheritsRelidSeqnoIndexId, true, null, 1, skey);
    while ((inhtup = systable_getnext(inhscan)) !== null) {
      const inh: FormData_pg_inherits = FormData_pg_inherits.of(GETSTRUCT(inhtup));
      const inhparent: Oid = inh.inhparent;
      // If this is the target superclass, we're done
      if (inhparent === superclassRelid) {
        result = true;
        break;
      }
      // Else add to queue
      queue = lappend_oid(queue, inhparent);
    }
    systable_endscan(inhscan);
    if (result) {
      break;
    }
  }
  // clean up ...
  table_close(inhrel, AccessShareLock);
  list_free(visited);
  list_free(queue);
  return result;
}

/** Create a single pg_inherits row with the given data */
export function StoreSingleInheritance(relationId: Oid, parentOid: Oid, seqNumber: number): void {
  let tuple: HeapTupleData = null;
  let inhRelation: RelationData = null;
  inhRelation = table_open(InheritsRelationId, RowExclusiveLock);
  const values = newArray<Datum>(4, 0);
  // Make the pg_inherits entry
  values[Anum_pg_inherits_inhrelid - 1] = ObjectIdGetDatum(relationId);
  values[Anum_pg_inherits_inhparent - 1] = ObjectIdGetDatum(parentOid);
  values[Anum_pg_inherits_inhseqno - 1] = Int32GetDatum(seqNumber);
  values[Anum_pg_inherits_inhdetachpending - 1] = BoolGetDatum(false);
  const nulls = newArray(4, false);
  fillAs(nulls, "bool", 0, 4);
  tuple = heap_form_tuple(inhRelation.rd_att, values, nulls);
  CatalogTupleInsert(inhRelation, tuple);
  heap_freetuple(tuple);
  table_close(inhRelation, RowExclusiveLock);
}

/**
 * DeleteInheritsTuple
 *
 * Delete pg_inherits tuples with the given inhrelid.  inhparent may be given
 * as InvalidOid, in which case all tuples matching inhrelid are deleted;
 * otherwise only delete tuples with the specified inhparent.
 *
 * expect_detach_pending is the expected state of the inhdetachpending flag.
 * If the catalog row does not match that state, an error is raised.
 *
 * childname is the partition name, if a table; pass NULL for regular
 * inheritance or when working with other relation kinds.
 *
 * Returns whether at least one row was deleted.
 */
export function DeleteInheritsTuple(inhrelid: Oid, inhparent: Oid, expect_detach_pending: boolean, childname: Ptr): boolean {
  let found: boolean = false;
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let inheritsTuple: HeapTupleData = null;
  // Find pg_inherits entries by inhrelid.
  catalogRelation = table_open(InheritsRelationId, RowExclusiveLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(inhrelid));
  scan = systable_beginscan(catalogRelation, InheritsRelidSeqnoIndexId, true, null, 1, key);
  while ((inheritsTuple = systable_getnext(scan)) !== null) {
    let parent: Oid = 0;
    // Compare inhparent if it was given, and do the actual deletion.
    parent = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple)).inhparent;
    if (inhparent === 0 || parent === inhparent) {
      let detach_pending: boolean = false;
      detach_pending = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple)).inhdetachpending;
      // Raise error depending on state.  This should only happen for
      // partitions, but we have no way to cross-check.
      if (detach_pending && !expect_detach_pending) {
        throw ereport(21, $c, 591, 'DeleteInheritsTuple')(errcode(325), errmsg("cannot detach partition \"%s\"", childname ? childname : $("unknown relation")), errdetail("The partition is being detached concurrently or has an unfinished detach."), errhint("Use ALTER TABLE ... DETACH PARTITION ... FINALIZE to complete the pending detach operation."));
      }
      if (!detach_pending && expect_detach_pending) {
        throw ereport(21, $c, 598, 'DeleteInheritsTuple')(errcode(325), errmsg("cannot complete detaching partition \"%s\"", childname ? childname : $("unknown relation")), errdetail("There's no pending concurrent detach."));
      }
      CatalogTupleDelete(catalogRelation, inheritsTuple.t_self);
      found = true;
    }
  }
  // Done
  systable_endscan(scan);
  table_close(catalogRelation, RowExclusiveLock);
  return found;
}

/**
 * Return whether the pg_inherits tuple for a partition has the "detach
 * pending" flag set.
 */
export function PartitionHasPendingDetach(partoid: Oid): boolean {
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let inheritsTuple: HeapTupleData = null;
  // We don't have a good way to verify it is in fact a partition
  // Find the pg_inherits entry by inhrelid.  (There should only be one.)
  catalogRelation = table_open(InheritsRelationId, RowExclusiveLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(partoid));
  scan = systable_beginscan(catalogRelation, InheritsRelidSeqnoIndexId, true, null, 1, key);
  while ((inheritsTuple = systable_getnext(scan)) !== null) {
    let detached: boolean = false;
    detached = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple)).inhdetachpending;
    // Done
    systable_endscan(scan);
    table_close(catalogRelation, RowExclusiveLock);
    return detached;
  }
  throw elog(21, $c, 655, 'PartitionHasPendingDetach')("relation %u is not a partition", partoid);
  return false; // keep compiler quiet
}
