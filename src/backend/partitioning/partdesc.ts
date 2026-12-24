// partdesc.c
//   Support routines for manipulating partition descriptors
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/partitioning/partdesc.c
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { get_default_partition_oid } from '../catalog/partition.ts';
import { find_inheritance_children_extended } from '../catalog/pg_inherits.ts';
import { stringToNode } from '../nodes/read.ts';
import { partition_bounds_copy, partition_bounds_create } from './partbounds.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { AcceptInvalidationMessages } from '../utils/cache/inval.ts';
import { get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { RelationGetPartitionKey } from '../utils/cache/partcache.ts';
import { RelationDecrementReferenceCount, RelationIncrementReferenceCount } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr } from '../utils/cache/syscache.ts';
import { CacheMemoryContext, CurTransactionContext, MemoryContextSetIdentifier, MemoryContextSetParent, MemoryContextStrdup } from '../utils/mmgr/mcxt.ts';
import { ActiveSnapshotSet, GetActiveSnapshot, XidInMVCCSnapshot } from '../utils/time/snapmgr.ts';
import { heap_getattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { Anum_pg_class_oid, Anum_pg_class_relpartbound, ClassOidIndexId, RELKIND_PARTITIONED_TABLE, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { T_PartitionBoundSpec } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length } from '../../include/nodes/pg_list.inline.ts';
import { PartitionDescData } from '../../include/partitioning/partdesc.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, NoLock } from '../../include/storage/lockdefs.ts';
import { F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Struct, allocArray, elemAt, firstOf, newArray, numbers, scalarBox, typed } from '../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TransactionId } from '../../include/c.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { PartitionBoundSpec } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { PartitionBoundInfoData } from '../../include/partitioning/partbounds.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PartitionKeyData } from '../../include/utils/partcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';
import type { HTAB } from '../../runtime/hash.ts';

export class PartitionDirectoryData extends Struct {
  pdir_mcxt: MemoryContextData = null;
  pdir_hash: HTAB = null;
  omit_detached: boolean = false;
  $copy(s: any): void { this.pdir_mcxt = s.pdir_mcxt; this.pdir_hash = s.pdir_hash; this.omit_detached = s.omit_detached; }
  $clear(): void { this.pdir_mcxt = null; this.pdir_hash = null; this.omit_detached = false; }
  static at(p: PartitionDirectoryData, i: number): PartitionDirectoryData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["pdir_mcxt", 0, "ptr", 0], ["pdir_hash", 8, "ptr", 0], ["omit_detached", 16, "bool", 0]];
}

export class PartitionDirectoryEntry extends Struct {
  reloid: Oid = 0;
  rel: RelationData = null;
  pd: PartitionDescData = null;
  $copy(s: any): void { this.reloid = s.reloid; this.rel = s.rel; this.pd = s.pd; }
  $clear(): void { this.reloid = 0; this.rel = null; this.pd = null; }
  static at(p: PartitionDirectoryEntry, i: number): PartitionDirectoryEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["reloid", 0, "u32", 0], ["rel", 8, "ptr", 0], ["pd", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'partdesc.c';

/**
 * RelationGetPartitionDesc -- get partition descriptor, if relation is partitioned
 *
 * We keep two partdescs in relcache: rd_partdesc includes all partitions
 * (even those being concurrently marked detached), while rd_partdesc_nodetached
 * omits (some of) those.  We store the pg_inherits.xmin value for the latter,
 * to determine whether it can be validly reused in each case, since that
 * depends on the active snapshot.
 *
 * Note: we arrange for partition descriptors to not get freed until the
 * relcache entry's refcount goes to zero (see hacks in RelationClose,
 * RelationClearRelation, and RelationBuildPartitionDesc).  Therefore, even
 * though we hand back a direct pointer into the relcache entry, it's safe
 * for callers to continue to use that pointer as long as (a) they hold the
 * relation open, and (b) they hold a relation lock strong enough to ensure
 * that the data doesn't become stale.
 */
export function RelationGetPartitionDesc(rel: RelationData, omit_detached: boolean): PartitionDescData {
  // If relcache has a partition descriptor, use that.  However, we can only
  // do so when we are asked to include all partitions including detached;
  // and also when we know that there are no detached partitions.
  //
  // If there is no active snapshot, detached partitions aren't omitted
  // either, so we can use the cached descriptor too in that case.
  if (rel.rd_partdesc !== null && (!rel.rd_partdesc.detached_exist || !omit_detached || !ActiveSnapshotSet())) {
    return rel.rd_partdesc;
  }
  // If we're asked to omit detached partitions, we may be able to use a
  // cached descriptor too.  We determine that based on the pg_inherits.xmin
  // that was saved alongside that descriptor: if the xmin that was not in
  // progress for that active snapshot is also not in progress for the
  // current active snapshot, then we can use it.  Otherwise build one from
  // scratch.
  if (omit_detached && rel.rd_partdesc_nodetached !== null && ActiveSnapshotSet()) {
    let activesnap: SnapshotData = null;
    activesnap = GetActiveSnapshot();
    if (!XidInMVCCSnapshot(rel.rd_partdesc_nodetached_xmin, activesnap)) {
      return rel.rd_partdesc_nodetached;
    }
  }
  return RelationBuildPartitionDesc(rel, omit_detached);
}

/**
 * RelationBuildPartitionDesc
 *   Form rel's partition descriptor, and store in relcache entry
 *
 * Partition descriptor is a complex structure; to avoid complicated logic to
 * free individual elements whenever the relcache entry is flushed, we give it
 * its own memory context, a child of CacheMemoryContext, which can easily be
 * deleted on its own.  To avoid leaking memory in that context in case of an
 * error partway through this function, the context is initially created as a
 * child of CurTransactionContext and only re-parented to CacheMemoryContext
 * at the end, when no further errors are possible.  Also, we don't make this
 * context the current context except in very brief code sections, out of fear
 * that some of our callees allocate memory on their own which would be leaked
 * permanently.
 *
 * As a special case, partition descriptors that are requested to omit
 * partitions being detached (and which contain such partitions) are transient
 * and are not associated with the relcache entry.  Such descriptors only last
 * through the requesting Portal, so we use the corresponding memory context
 * for them.
 */
export function RelationBuildPartitionDesc(rel: RelationData, omit_detached: boolean): PartitionDescData {
  let partdesc: PartitionDescData = null;
  let boundinfo: PartitionBoundInfoData = null;
  let inhoids: List = null;
  let boundspecs: Arr<PartitionBoundSpec> = null;
  let oids: Arr<Oid> = null;
  let is_leaf: Arr<boolean> = null;
  let detached_exist = [false];
  let is_omit: boolean = false;
  let detached_xmin = [0];
  let cell: ListCell = null;
  let i: number = 0;
  let nparts: number = 0;
  let retried: boolean = false;
  let key: PartitionKeyData = null;
  let new_pdcxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let mapping = [null] as Arr<Arr<number>>;
  boundinfo = null;
  boundspecs = null;
  oids = null;
  is_leaf = null;
  retried = false;
  key = RelationGetPartitionKey(rel);
  retry$again: for (;;) {
    // Get partition oids from pg_inherits.  This uses a single snapshot to
    // fetch the list of children, so while more children may be getting added
    // or removed concurrently, whatever this function returns will be
    // accurate as of some well-defined point in time.
    detached_exist[0] = false;
    detached_xmin[0] = InvalidTransactionId;
    inhoids = find_inheritance_children_extended(rel.rd_id, omit_detached, NoLock, detached_exist, detached_xmin);
    nparts = list_length(inhoids);
    // Allocate working arrays for OIDs, leaf flags, and boundspecs.
    if (nparts > 0) {
      oids = numbers(Uint32Array, nparts);
      is_leaf = newArray(nparts, false);
      boundspecs = newArray(nparts, null);
    }
    // Collect bound spec nodes for each partition.
    i = 0;
    for (let cell__state = { l: inhoids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const inhrelid: Oid = cell.oid_value;
      let tuple: HeapTupleData = null;
      let boundspec: PartitionBoundSpec = null;
      // Try fetching the tuple from the catcache, for speed.
      tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(inhrelid));
      if (tuple !== null) {
        let datum: Datum = 0;
        const isnull = [false];
        datum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_relpartbound, isnull);
        if (!isnull[0]) {
          boundspec = stringToNode(text_to_cstring(DatumGetPointer(datum)));
        }
        ReleaseSysCache(tuple);
      }
      // Two problems are possible here.  First, a concurrent ATTACH
      // PARTITION might be in the process of adding a new partition, but
      // the syscache doesn't have it, or its copy of it does not yet have
      // its relpartbound set.  We cannot just AcceptInvalidationMessages(),
      // because the other process might have already removed itself from
      // the ProcArray but not yet added its invalidation messages to the
      // shared queue.  We solve this problem by reading pg_class directly
      // for the desired tuple.
      //
      // If the partition recently detached is also dropped, we get no tuple
      // from the scan.  In that case, we also retry, and next time through
      // here, we don't see that partition anymore.
      //
      // The other problem is that DETACH CONCURRENTLY is in the process of
      // removing a partition, which happens in two steps: first it marks it
      // as "detach pending", commits, then unsets relpartbound.  If
      // find_inheritance_children_extended included that partition but we
      // below we see that DETACH CONCURRENTLY has reset relpartbound for
      // it, we'd see an inconsistent view.  (The inconsistency is seen
      // because table_open below reads invalidation messages.)  We protect
      // against this by retrying find_inheritance_children_extended().
      if (boundspec === null) {
        let pg_class: RelationData = null;
        let scan: SysScanDescData = null;
        pg_class = table_open(RelationRelationId, AccessShareLock);
        const key = allocArray(ScanKeyData, 1);
        ScanKeyInit(key[0], Anum_pg_class_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(inhrelid));
        scan = systable_beginscan(pg_class, ClassOidIndexId, true, null, 1, firstOf(key));
        // We could get one tuple from the scan (the normal case), or zero
        // tuples if the table has been dropped meanwhile.
        tuple = systable_getnext(scan);
        if (tuple !== null) {
          let datum: Datum = 0;
          const isnull = [false];
          datum = heap_getattr(tuple, Anum_pg_class_relpartbound, pg_class.rd_att, isnull);
          if (!isnull[0]) {
            boundspec = stringToNode(text_to_cstring(DatumGetPointer(datum)));
          }
        }
        systable_endscan(scan);
        table_close(pg_class, AccessShareLock);
        // If we still don't get a relpartbound value (either because
        // boundspec is null or because there was no tuple), then it must
        // be because of DETACH CONCURRENTLY.  Restart from the top, as
        // explained above.  We only do this once, for two reasons: first,
        // only one DETACH CONCURRENTLY session could affect us at a time,
        // since each of them would have to wait for the snapshot under
        // which this is running; and second, to avoid possible infinite
        // loops in case of catalog corruption.
        //
        // Note that the current memory context is short-lived enough, so
        // we needn't worry about memory leaks here.
        if (boundspec === null && !retried) {
          AcceptInvalidationMessages();
          retried = true;
          continue retry$again;
        }
      }
      // Sanity checks.
      if (boundspec === null) {
        throw elog(21, $c, 280, 'RelationBuildPartitionDesc')("missing relpartbound for relation %u", inhrelid);
      }
      if ((boundspec as any as Node).type !== T_PartitionBoundSpec) {
        throw elog(21, $c, 282, 'RelationBuildPartitionDesc')("invalid relpartbound for relation %u", inhrelid);
      }
      // If the PartitionBoundSpec says this is the default partition, its
      // OID should match pg_partitioned_table.partdefid; if not, the
      // catalog is corrupt.
      if (boundspec.is_default) {
        let partdefid: Oid = 0;
        partdefid = get_default_partition_oid(rel.rd_id);
        if (partdefid !== inhrelid) {
          throw elog(21, $c, 295, 'RelationBuildPartitionDesc')("expected partdefid %u, but got %u", inhrelid, partdefid);
        }
      }
      // Save results.
      oids[i] = inhrelid;
      is_leaf[i] = get_rel_relkind(inhrelid) !== RELKIND_PARTITIONED_TABLE;
      boundspecs[i] = boundspec;
      ++i;
    }
    // Create PartitionBoundInfo and mapping, working in the caller's context.
    // This could fail, but we haven't done any damage if so.
    if (nparts > 0) {
      boundinfo = partition_bounds_create(boundspecs, nparts, key, mapping);
    }
    // Now build the actual relcache partition descriptor, copying all the
    // data into a new, small context.  As per above comment, we don't make
    // this a long-lived context until it's finished.
    new_pdcxt = AllocSetContextCreateInternal(CurTransactionContext, $("partition descriptor"), 0, 1024, 8192);
    MemoryContextSetIdentifier(new_pdcxt, MemoryContextStrdup(new_pdcxt, rel.rd_rel.relname.data));
    partdesc = new PartitionDescData();
    partdesc.nparts = nparts;
    partdesc.detached_exist = detached_exist[0];
    // If there are no partitions, the rest of the partdesc can stay zero
    if (nparts > 0) {
      oldcxt = MemoryContextSwitchTo(new_pdcxt);
      partdesc.boundinfo = partition_bounds_copy(boundinfo, key);
      // Initialize caching fields for speeding up ExecFindPartition
      partdesc.last_found_datum_index = -1;
      partdesc.last_found_part_index = -1;
      partdesc.last_found_count = 0;
      partdesc.oids = numbers(Uint32Array, nparts);
      partdesc.is_leaf = newArray(nparts, false);
      // Assign OIDs from the original array into mapped indexes of the
      // result array.  The order of OIDs in the former is defined by the
      // catalog scan that retrieved them, whereas that in the latter is
      // defined by canonicalized representation of the partition bounds.
      // Also save leaf-ness of each partition.
      for (i = 0; i < nparts; i++) {
        const index: number = mapping[0][i];
        partdesc.oids[index] = oids[i];
        partdesc.is_leaf[index] = is_leaf[i];
      }
      MemoryContextSwitchTo(oldcxt);
    }
    // Are we working with the partdesc that omits the detached partition, or
    // the one that includes it?
    //
    // Note that if a partition was found by the catalog's scan to have been
    // detached, but the pg_inherit tuple saying so was not visible to the
    // active snapshot (find_inheritance_children_extended will not have set
    // detached_xmin in that case), we consider there to be no "omittable"
    // detached partitions.
    is_omit = omit_detached && detached_exist[0] && ActiveSnapshotSet() && detached_xmin[0] !== 0;
    // We have a fully valid partdesc.  Reparent it so that it has the right
    // lifespan.
    MemoryContextSetParent(new_pdcxt, CacheMemoryContext);
    // Store it into relcache.
    //
    // But first, a kluge: if there's an old context for this type of
    // descriptor, it contains an old partition descriptor that may still be
    // referenced somewhere.  Preserve it, while not leaking it, by
    // reattaching it as a child context of the new one.  Eventually it will
    // get dropped by either RelationClose or RelationClearRelation. (We keep
    // the regular partdesc in rd_pdcxt, and the partdesc-excluding-
    // detached-partitions in rd_pddcxt.)
    if (is_omit) {
      if (rel.rd_pddcxt !== null) {
        MemoryContextSetParent(rel.rd_pddcxt, new_pdcxt);
      }
      rel.rd_pddcxt = new_pdcxt;
      rel.rd_partdesc_nodetached = partdesc;
      // For partdescs built excluding detached partitions, which we save
      // separately, we also record the pg_inherits.xmin of the detached
      // partition that was omitted; this informs a future potential user of
      // such a cached partdesc to only use it after cross-checking that the
      // xmin is indeed visible to the snapshot it is going to be working
      // with.
      rel.rd_partdesc_nodetached_xmin = detached_xmin[0];
    } else {
      if (rel.rd_pdcxt !== null) {
        MemoryContextSetParent(rel.rd_pdcxt, new_pdcxt);
      }
      rel.rd_pdcxt = new_pdcxt;
      rel.rd_partdesc = partdesc;
    }
    return partdesc;
  }
}

/**
 * CreatePartitionDirectory
 *   Create a new partition directory object.
 */
export function CreatePartitionDirectory(mcxt: MemoryContextData, omit_detached: boolean): PartitionDirectoryData {
  const oldcontext: MemoryContextData = MemoryContextSwitchTo(mcxt);
  let pdir: PartitionDirectoryData = null;
  pdir = new PartitionDirectoryData();
  pdir.pdir_mcxt = mcxt;
  const ctl = new HASHCTL();
  ctl.keysize = 4;
  ctl.entrysize = PartitionDirectoryEntry.$size, ctl.$entry = PartitionDirectoryEntry;
  ctl.hcxt = mcxt;
  pdir.pdir_hash = hash_create($("partition directory"), 256n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  pdir.omit_detached = omit_detached;
  MemoryContextSwitchTo(oldcontext);
  return pdir;
}

/**
 * PartitionDirectoryLookup
 *   Look up the partition descriptor for a relation in the directory.
 *
 * The purpose of this function is to ensure that we get the same
 * PartitionDesc for each relation every time we look it up.  In the
 * face of concurrent DDL, different PartitionDescs may be constructed with
 * different views of the catalog state, but any single particular OID
 * will always get the same PartitionDesc for as long as the same
 * PartitionDirectory is used.
 */
export function PartitionDirectoryLookup(pdir: PartitionDirectoryData, rel: RelationData): PartitionDescData {
  let pde: PartitionDirectoryEntry = null;
  const relid = scalarBox("u32", rel.rd_id);
  const found = [false];
  pde = hash_search(pdir.pdir_hash, typed(relid, "u32"), HASH_ENTER, found);
  if (!found[0]) {
    // We must keep a reference count on the relation so that the
    // PartitionDesc to which we are pointing can't get destroyed.
    RelationIncrementReferenceCount(rel);
    pde.rel = rel;
    pde.pd = RelationGetPartitionDesc(rel, pdir.omit_detached);
  }
  return pde.pd;
}

/**
 * DestroyPartitionDirectory
 *   Destroy a partition directory.
 *
 * Release the reference counts we're holding.
 */
export function DestroyPartitionDirectory(pdir: PartitionDirectoryData): void {
  let pde: PartitionDirectoryEntry = null;
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, pdir.pdir_hash);
  while ((pde = hash_seq_search(status)) !== null) {
    RelationDecrementReferenceCount(pde.rel);
  }
}

/**
 * get_default_oid_from_partdesc
 *
 * Given a partition descriptor, return the OID of the default partition, if
 * one exists; else, return InvalidOid.
 */
export function get_default_oid_from_partdesc(partdesc: PartitionDescData): Oid {
  if (partdesc !== null && partdesc.boundinfo !== null && partdesc.boundinfo.default_index !== -1) {
    return partdesc.oids[partdesc.boundinfo.default_index];
  }
  return InvalidOid;
}
