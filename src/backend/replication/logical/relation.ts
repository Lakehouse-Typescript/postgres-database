// relation.c
//    PostgreSQL logical replication relation mapping cache
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/replication/logical/relation.c
//
// NOTES
//   Routines in this file mainly have to do with mapping the properties
//   of local replication target relations to the properties of their
//   remote counterpart.
import { free_attrmap, make_attrmap } from '../../access/common/attmap.ts';
import { heap_attisnull } from '../../access/common/heaptuple.ts';
import { GetIndexAmRoutineByAmId, IndexAmTranslateCompareType } from '../../access/index/amapi.ts';
import { index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open, try_table_open } from '../../access/table/table.ts';
import { RangeVarGetRelidExtended } from '../../catalog/namespace.ts';
import { GetSubscriptionRelState } from '../../catalog/pg_subscription.ts';
import { CheckSubscriptionTargetRel } from '../../executor/execReplication.ts';
import { bms_add_member, bms_add_range, bms_copy, bms_del_member, bms_free, bms_is_member, bms_next_member, bms_num_members } from '../../nodes/bitmapset.ts';
import { makeRangeVar } from '../../nodes/makefuncs.ts';
import { MySubscription } from './worker.ts';
import { CacheRegisterRelcacheCallback } from '../../utils/cache/inval.ts';
import { get_opclass_family } from '../../utils/cache/lsyscache.ts';
import { RelationGetIndexAttrBitmap, RelationGetIndexList, RelationGetPrimaryKeyIndex, RelationGetReplicaIndex } from '../../utils/cache/relcache.ts';
import { SysCacheGetAttrNotNull } from '../../utils/cache/syscache.ts';
import { lookup_type_cache } from '../../utils/cache/typcache.ts';
import { errcode, errmsg, errmsg_plural } from '../../utils/error/elog.ts';
import { CacheMemoryContext, pstrdup } from '../../utils/mmgr/mcxt.ts';
import { appendStringInfo, initStringInfo } from '../../../common/stringinfo.ts';
import { COMPARE_EQ } from '../../../include/access/cmptype.ts';
import { InvalidStrategy } from '../../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { oidvector } from '../../../include/c.ts';
import { RVR_MISSING_OK } from '../../../include/catalog/namespace.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, REPLICA_IDENTITY_FULL } from '../../../include/catalog/pg_class_d.ts';
import { Anum_pg_index_indclass, Anum_pg_index_indpred } from '../../../include/catalog/pg_index_d.ts';
import { SUBREL_STATE_READY } from '../../../include/catalog/pg_subscription_rel_d.ts';
import { INDEXRELID } from '../../../include/catalog/syscache_ids.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LogicalRepRelMapEntry } from '../../../include/replication/logicalrelation.ts';
import { AccessShareLock, NoLock } from '../../../include/storage/lockdefs.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { INDEX_ATTR_BITMAP_IDENTITY_KEY, INDEX_ATTR_BITMAP_PRIMARY_KEY } from '../../../include/utils/relcache.ts';
import { TYPECACHE_EQ_OPR_FINFO } from '../../../include/utils/typcache.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, copyNumbers, elemAt, newArray, numbers, scalarBox, sizeof, toInt16, toInt8, typed } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search, hash_seq_term } from '../../../runtime/hash.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../../runtime/memory.ts';
import type { AttrMap } from '../../../include/access/attmap.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LogicalRepRelId, LogicalRepRelation } from '../../../include/replication/logicalproto.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/**
 * Partition map (LogicalRepPartMap)
 *
 * When a partitioned table is used as replication target, replicated
 * operations are actually performed on its leaf partitions, which requires
 * the partitions to also be mapped to the remote relation.  Parent's entry
 * (LogicalRepRelMapEntry) cannot be used as-is for all partitions, because
 * individual partitions may have different attribute numbers, which means
 * attribute mappings to remote relation's attributes must be maintained
 * separately for each partition.
 */
export class LogicalRepPartMapEntry extends Struct {
  /** LogicalRepPartMap's key */
  partoid: Oid = 0;
  relmapentry: LogicalRepRelMapEntry = new LogicalRepRelMapEntry();
  $copy(s: any): void { this.partoid = s.partoid; this.relmapentry.$set(s.relmapentry); }
  $clear(): void { this.partoid = 0; this.relmapentry.$zero(); }
  static at(p: LogicalRepPartMapEntry, i: number): LogicalRepPartMapEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["partoid", 0, "u32", 0], ["relmapentry", 8, "obj", 0, () => LogicalRepRelMapEntry]];
}

/** For error reports. */
const $c = 'relation.c';

export let LogicalRepRelMapContext: MemoryContextData = null;
export function set_LogicalRepRelMapContext(v: MemoryContextData): MemoryContextData { return (LogicalRepRelMapContext = v); }

export let LogicalRepRelMap: HTAB = null;
export function set_LogicalRepRelMap(v: HTAB): HTAB { return (LogicalRepRelMap = v); }

// Partition map (LogicalRepPartMap)
//
// When a partitioned table is used as replication target, replicated
// operations are actually performed on its leaf partitions, which requires
// the partitions to also be mapped to the remote relation.  Parent's entry
// (LogicalRepRelMapEntry) cannot be used as-is for all partitions, because
// individual partitions may have different attribute numbers, which means
// attribute mappings to remote relation's attributes must be maintained
// separately for each partition.
export let LogicalRepPartMapContext: MemoryContextData = null;
export function set_LogicalRepPartMapContext(v: MemoryContextData): MemoryContextData { return (LogicalRepPartMapContext = v); }

export let LogicalRepPartMap: HTAB = null;
export function set_LogicalRepPartMap(v: HTAB): HTAB { return (LogicalRepPartMap = v); }

// LogicalRepPartMap's key

/** Relcache invalidation callback for our relation map cache. */
export function logicalrep_relmap_invalidate_cb(arg: Datum, reloid: Oid): void {
  let entry: LogicalRepRelMapEntry = null;
  // Just to be sure.
  if (LogicalRepRelMap === null) {
    return;
  }
  if (reloid !== InvalidOid) {
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, LogicalRepRelMap);
    // TODO, use inverse lookup hashtable?
    while ((entry = hash_seq_search(status)) !== null) {
      if (entry.localreloid === reloid) {
        entry.localrelvalid = false;
        hash_seq_term(status);
        break;
      }
    }
  } else {
    // invalidate all cache entries
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, LogicalRepRelMap);
    while ((entry = hash_seq_search(status)) !== null) {
      entry.localrelvalid = false;
    }
  }
}

/** Initialize the relation map cache. */
export function logicalrep_relmap_init(): void {
  if (LogicalRepRelMapContext === null) {
    LogicalRepRelMapContext = AllocSetContextCreateInternal(CacheMemoryContext, $("LogicalRepRelMapContext"), 0, 8192, 8388608);
  }
  const ctl = new HASHCTL();
  // Initialize the relation hash table.
  ctl.keysize = 4;
  ctl.entrysize = sizeof(LogicalRepRelMapEntry), ctl.$entry = LogicalRepRelMapEntry;
  ctl.hcxt = LogicalRepRelMapContext;
  LogicalRepRelMap = hash_create($("logicalrep relation map cache"), 128n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // Watch for invalidation events.
  CacheRegisterRelcacheCallback(logicalrep_relmap_invalidate_cb, 0);
}

/** Free the entry of a relation map cache. */
export function logicalrep_relmap_free_entry(entry: LogicalRepRelMapEntry): void {
  let remoterel: LogicalRepRelation = null;
  remoterel = entry;
  pfree(remoterel.nspname);
  pfree(remoterel.relname);
  if (remoterel.natts > 0) {
    let i: number = 0;
    for (i = 0; i < remoterel.natts; i++) {
      pfree(remoterel.attnames[i]);
    }
    pfree(remoterel.attnames);
    pfree(typed(remoterel.atttyps, "u32"));
  }
  bms_free(remoterel.attkeys);
  if (entry.attrmap) {
    free_attrmap(entry.attrmap);
  }
}

/**
 * Add new entry or update existing entry in the relation map cache.
 *
 * Called when new relation mapping is sent by the publisher to update
 * our expected view of incoming data from said publisher.
 */
export function logicalrep_relmap_update(remoterel: LogicalRepRelation): void {
  let oldctx: MemoryContextData = null;
  let entry: LogicalRepRelMapEntry = null;
  const found = [false];
  let i: number = 0;
  if (LogicalRepRelMap === null) {
    logicalrep_relmap_init();
  }
  // HASH_ENTER returns the existing entry if present or creates a new one.
  entry = hash_search(LogicalRepRelMap, typed(remoterel.remoteid$, "u32"), HASH_ENTER, found);
  if (found[0]) {
    logicalrep_relmap_free_entry(entry);
  }
  entry.$zero();
  // Make cached copy of the data
  oldctx = MemoryContextSwitchTo(LogicalRepRelMapContext);
  entry.remoteid = remoterel.remoteid;
  entry.nspname = pstrdup(remoterel.nspname);
  entry.relname = pstrdup(remoterel.relname);
  entry.natts = remoterel.natts;
  entry.attnames = newArray(remoterel.natts, null);
  entry.atttyps = numbers(Uint32Array, remoterel.natts);
  for (i = 0; i < remoterel.natts; i++) {
    entry.attnames[i] = pstrdup(remoterel.attnames[i]);
    entry.atttyps[i] = remoterel.atttyps[i];
  }
  entry.replident = remoterel.replident;
  // XXX The walsender currently does not transmit the relkind of the remote
  // relation when replicating changes. Since we support replicating only
  // table changes at present, we default to initializing relkind as
  // RELKIND_RELATION. This is needed in CheckSubscriptionTargetRel() to
  // check if the publisher and subscriber relation kinds are compatible.
  entry.relkind = toInt8(remoterel.relkind === 0 ? RELKIND_RELATION : remoterel.relkind);
  entry.attkeys = bms_copy(remoterel.attkeys);
  MemoryContextSwitchTo(oldctx);
}

/**
 * Find attribute index in TupleDesc struct by attribute name.
 *
 * Returns -1 if not found.
 */
export function logicalrep_rel_att_by_name(remoterel: LogicalRepRelation, attname: Ptr): number {
  let i: number = 0;
  for (i = 0; i < remoterel.natts; i++) {
    if (strcmp(remoterel.attnames[i], attname) === 0) {
      return i;
    }
  }
  return -1;
}

/**
 * Returns a comma-separated string of attribute names based on the provided
 * relation and bitmap indicating which attributes to include.
 */
export function logicalrep_get_attrs_str(remoterel: LogicalRepRelation, atts: Bitmapset): Ptr {
  let first: boolean = true;
  let i: number = -1;
  const attsbuf = new StringInfoData();
  initStringInfo(attsbuf);
  while ((i = bms_next_member(atts, i)) >= 0) {
    if (first) {
      appendStringInfo(attsbuf, "\"%s\"", remoterel.attnames[i]);
    } else {
      appendStringInfo(attsbuf, ", \"%s\"", remoterel.attnames[i]);
    }
    first = false;
  }
  return attsbuf.data;
}

/**
 * If attempting to replicate missing or generated columns, report an error.
 * Prioritize 'missing' errors if both occur though the prioritization is
 * arbitrary.
 */
export function logicalrep_report_missing_or_gen_attrs(remoterel: LogicalRepRelation, missingatts: Bitmapset, generatedatts: Bitmapset): void {
  if (missingatts !== null) {
    throw ereport(21, $c, 272, 'logicalrep_report_missing_or_gen_attrs')(errcode(325), errmsg_plural($("logical replication target relation \"%s.%s\" is missing replicated column: %s"), $("logical replication target relation \"%s.%s\" is missing replicated columns: %s"), bms_num_members(missingatts), remoterel.nspname, remoterel.relname, logicalrep_get_attrs_str(remoterel, missingatts)));
  }
  if (generatedatts !== null) {
    throw ereport(21, $c, 283, 'logicalrep_report_missing_or_gen_attrs')(errcode(325), errmsg_plural($("logical replication target relation \"%s.%s\" has incompatible generated column: %s"), $("logical replication target relation \"%s.%s\" has incompatible generated columns: %s"), bms_num_members(generatedatts), remoterel.nspname, remoterel.relname, logicalrep_get_attrs_str(remoterel, generatedatts)));
  }
}

/**
 * Check if replica identity matches and mark the updatable flag.
 *
 * We allow for stricter replica identity (fewer columns) on subscriber as
 * that will not stop us from finding unique tuple. IE, if publisher has
 * identity (id,timestamp) and subscriber just (id) this will not be a
 * problem, but in the opposite scenario it will.
 *
 * We just mark the relation entry as not updatable here if the local
 * replica identity is found to be insufficient for applying
 * updates/deletes (inserts don't care!) and leave it to
 * check_relation_updatable() to throw the actual error if needed.
 */
export function logicalrep_rel_mark_updatable(entry: LogicalRepRelMapEntry): void {
  let idkey: Bitmapset = null;
  const remoterel: LogicalRepRelation = entry;
  let i: number = 0;
  entry.updatable = true;
  idkey = RelationGetIndexAttrBitmap(entry.localrel, INDEX_ATTR_BITMAP_IDENTITY_KEY);
  // fallback to PK if no replica identity
  if (idkey === null) {
    idkey = RelationGetIndexAttrBitmap(entry.localrel, INDEX_ATTR_BITMAP_PRIMARY_KEY);
    // If no replica identity index and no PK, the published table must
    // have replica identity FULL.
    if (idkey === null && remoterel.replident !== REPLICA_IDENTITY_FULL) {
      entry.updatable = false;
    }
  }
  i = -1;
  while ((i = bms_next_member(idkey, i)) >= 0) {
    let attnum: number = i + FirstLowInvalidHeapAttributeNumber;
    if (!(attnum > 0)) {
      throw ereport(21, $c, 338, 'logicalrep_rel_mark_updatable')(errcode(325), errmsg("logical replication target relation \"%s.%s\" uses system columns in REPLICA IDENTITY index", remoterel.nspname, remoterel.relname));
    }
    attnum = attnum - 1;
    if (entry.attrmap.attnums[attnum] < 0 || !bms_is_member(entry.attrmap.attnums[attnum], remoterel.attkeys)) {
      entry.updatable = false;
      break;
    }
  }
}

/**
 * Open the local relation associated with the remote one.
 *
 * Rebuilds the Relcache mapping if it was invalidated by local DDL.
 */
export function logicalrep_rel_open(remoteid_in: LogicalRepRelId, lockmode: LOCKMODE): LogicalRepRelMapEntry {
  const remoteid = scalarBox("u32", remoteid_in);
  let entry: LogicalRepRelMapEntry = null;
  const found = [false];
  let remoterel: LogicalRepRelation = null;
  if (LogicalRepRelMap === null) {
    logicalrep_relmap_init();
  }
  // Search for existing entry.
  entry = hash_search(LogicalRepRelMap, typed(remoteid, "u32"), HASH_FIND, found);
  if (!found[0]) {
    throw elog(21, $c, 375, 'logicalrep_rel_open')("no relation map entry for remote relation ID %u", remoteid[0]);
  }
  remoterel = entry;
  // Ensure we don't leak a relcache refcount.
  if (entry.localrel) {
    throw elog(21, $c, 382, 'logicalrep_rel_open')("remote relation ID %u is already open", remoteid[0]);
  }
  // When opening and locking a relation, pending invalidation messages are
  // processed which can invalidate the relation.  Hence, if the entry is
  // currently considered valid, try to open the local relation by OID and
  // see if invalidation ensues.
  if (entry.localrelvalid) {
    entry.localrel = try_table_open(entry.localreloid, lockmode);
    if (entry.localrel === null) {
      // Table was renamed or dropped.
      entry.localrelvalid = false;
    } else if (!entry.localrelvalid) {
      // Note we release the no-longer-useful lock here.
      table_close(entry.localrel, lockmode);
      entry.localrel = null;
    }
  }
  // If the entry has been marked invalid since we last had lock on it,
  // re-open the local relation by name and rebuild all derived data.
  if (!entry.localrelvalid) {
    let relid: Oid = 0;
    let desc: TupleDescData = null;
    let oldctx: MemoryContextData = null;
    let i: number = 0;
    let missingatts: Bitmapset = null;
    let generatedattrs: Bitmapset = null;
    // Release the no-longer-useful attrmap, if any.
    if (entry.attrmap) {
      free_attrmap(entry.attrmap);
      entry.attrmap = null;
    }
    // Try to find and lock the relation by name.
    relid = RangeVarGetRelidExtended(makeRangeVar(remoterel.nspname, remoterel.relname, -1), lockmode, RVR_MISSING_OK, null, null);
    if (relid === 0) {
      throw ereport(21, $c, 431, 'logicalrep_rel_open')(errcode(325), errmsg("logical replication target relation \"%s.%s\" does not exist", remoterel.nspname, remoterel.relname));
    }
    entry.localrel = table_open(relid, NoLock);
    entry.localreloid = relid;
    // Check that the relation can be replicated into.
    CheckSubscriptionTargetRel(entry.localreloid, remoterel.relkind, remoterel.nspname, remoterel.relname);
    // Build the mapping of local attribute numbers to remote attribute
    // numbers and validate that we don't miss any replicated columns as
    // that would result in potentially unwanted data loss.
    desc = entry.localrel.rd_att;
    oldctx = MemoryContextSwitchTo(LogicalRepRelMapContext);
    entry.attrmap = make_attrmap(desc.natts);
    MemoryContextSwitchTo(oldctx);
    // check and report missing attrs, if any
    missingatts = bms_add_range(null, 0, remoterel.natts - 1);
    for (i = 0; i < desc.natts; i++) {
      let attnum: number = 0;
      const attr: FormData_pg_attribute = TupleDescAttr(desc, i);
      if (attr.attisdropped) {
        entry.attrmap.attnums[i] = -1;
        continue;
      }
      attnum = logicalrep_rel_att_by_name(remoterel, attr.attname.data);
      entry.attrmap.attnums[i] = toInt16(attnum);
      if (attnum >= 0) {
        // Remember which subscriber columns are generated.
        if (attr.attgenerated) {
          generatedattrs = bms_add_member(generatedattrs, attnum);
        }
        missingatts = bms_del_member(missingatts, attnum);
      }
    }
    logicalrep_report_missing_or_gen_attrs(remoterel, missingatts, generatedattrs);
    // be tidy
    bms_free(generatedattrs);
    bms_free(missingatts);
    // Set if the table's replica identity is enough to apply
    // update/delete.
    logicalrep_rel_mark_updatable(entry);
    // Finding a usable index is an infrequent task. It occurs when an
    // operation is first performed on the relation, or after invalidation
    // of the relation cache entry (such as ANALYZE or CREATE/DROP index
    // on the relation).
    entry.localindexoid = FindLogicalRepLocalIndex(entry.localrel, remoterel, entry.attrmap, entry.idxisreplident$);
    entry.localrelvalid = true;
  }
  if (entry.state !== SUBREL_STATE_READY) {
    entry.state = GetSubscriptionRelState(MySubscription.oid, entry.localreloid, entry.statelsn$);
  }
  return entry;
}

/** Close the previously opened logical relation. */
export function logicalrep_rel_close(rel: LogicalRepRelMapEntry, lockmode: LOCKMODE): void {
  table_close(rel.localrel, lockmode);
  rel.localrel = null;
}

// Partition cache: look up partition LogicalRepRelMapEntry's
//
// Unlike relation map cache, this is keyed by partition OID, not remote
// relation OID, because we only have to use this cache in the case where
// partitions are not directly mapped to any remote relation, such as when
// replication is occurring with one of their ancestors as target.

/** Relcache invalidation callback */
export function logicalrep_partmap_invalidate_cb(arg: Datum, reloid: Oid): void {
  let entry: LogicalRepPartMapEntry = null;
  // Just to be sure.
  if (LogicalRepPartMap === null) {
    return;
  }
  if (reloid !== InvalidOid) {
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, LogicalRepPartMap);
    // TODO, use inverse lookup hashtable?
    while ((entry = hash_seq_search(status)) !== null) {
      if (entry.relmapentry.localreloid === reloid) {
        entry.relmapentry.localrelvalid = false;
        hash_seq_term(status);
        break;
      }
    }
  } else {
    // invalidate all cache entries
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, LogicalRepPartMap);
    while ((entry = hash_seq_search(status)) !== null) {
      entry.relmapentry.localrelvalid = false;
    }
  }
}

/**
 * Reset the entries in the partition map that refer to remoterel.
 *
 * Called when new relation mapping is sent by the publisher to update our
 * expected view of incoming data from said publisher.
 *
 * Note that we don't update the remoterel information in the entry here,
 * we will update the information in logicalrep_partition_open to avoid
 * unnecessary work.
 */
export function logicalrep_partmap_reset_relmap(remoterel: LogicalRepRelation): void {
  let part_entry: LogicalRepPartMapEntry = null;
  let entry: LogicalRepRelMapEntry = null;
  if (LogicalRepPartMap === null) {
    return;
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, LogicalRepPartMap);
  while ((part_entry = hash_seq_search(status)) !== null) {
    entry = part_entry.relmapentry;
    if (entry.remoteid !== remoterel.remoteid) {
      continue;
    }
    logicalrep_relmap_free_entry(entry);
    entry.$zero();
  }
}

/** Initialize the partition map cache. */
export function logicalrep_partmap_init(): void {
  if (LogicalRepPartMapContext === null) {
    LogicalRepPartMapContext = AllocSetContextCreateInternal(CacheMemoryContext, $("LogicalRepPartMapContext"), 0, 8192, 8388608);
  }
  const ctl = new HASHCTL();
  // Initialize the relation hash table.
  ctl.keysize = 4; // partition OID
  ctl.entrysize = LogicalRepPartMapEntry.$size, ctl.$entry = LogicalRepPartMapEntry;
  ctl.hcxt = LogicalRepPartMapContext;
  LogicalRepPartMap = hash_create($("logicalrep partition map cache"), 64n, ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // Watch for invalidation events.
  CacheRegisterRelcacheCallback(logicalrep_partmap_invalidate_cb, 0);
}

/**
 * logicalrep_partition_open
 *
 * Returned entry reuses most of the values of the root table's entry, save
 * the attribute map, which can be different for the partition.  However,
 * we must physically copy all the data, in case the root table's entry
 * gets freed/rebuilt.
 *
 * Note there's no logicalrep_partition_close, because the caller closes the
 * component relation.
 */
export function logicalrep_partition_open(root: LogicalRepRelMapEntry, partrel: RelationData, map: AttrMap): LogicalRepRelMapEntry {
  let entry: LogicalRepRelMapEntry = null;
  let part_entry: LogicalRepPartMapEntry = null;
  const remoterel: LogicalRepRelation = root;
  const partOid = scalarBox("u32", partrel.rd_id);
  const attrmap: AttrMap = root.attrmap;
  const found = [false];
  let oldctx: MemoryContextData = null;
  if (LogicalRepPartMap === null) {
    logicalrep_partmap_init();
  }
  // Search for existing entry.
  part_entry = hash_search(LogicalRepPartMap, typed(partOid, "u32"), HASH_ENTER, found);
  entry = part_entry.relmapentry;
  // We must always overwrite entry->localrel with the latest partition
  // Relation pointer, because the Relation pointed to by the old value may
  // have been cleared after the caller would have closed the partition
  // relation after the last use of this entry.  Note that localrelvalid is
  // only updated by the relcache invalidation callback, so it may still be
  // true irrespective of whether the Relation pointed to by localrel has
  // been cleared or not.
  if (found[0] && entry.localrelvalid) {
    entry.localrel = partrel;
    return entry;
  }
  // Switch to longer-lived context.
  oldctx = MemoryContextSwitchTo(LogicalRepPartMapContext);
  if (!found[0]) {
    part_entry.$zero();
    part_entry.partoid = partOid[0];
  }
  // Release the no-longer-useful attrmap, if any.
  if (entry.attrmap) {
    free_attrmap(entry.attrmap);
    entry.attrmap = null;
  }
  if (entry.remoteid === 0) {
    let i: number = 0;
    // Remote relation is copied as-is from the root entry.
    entry.remoteid = remoterel.remoteid;
    entry.nspname = pstrdup(remoterel.nspname);
    entry.relname = pstrdup(remoterel.relname);
    entry.natts = remoterel.natts;
    entry.attnames = newArray(remoterel.natts, null);
    entry.atttyps = numbers(Uint32Array, remoterel.natts);
    for (i = 0; i < remoterel.natts; i++) {
      entry.attnames[i] = pstrdup(remoterel.attnames[i]);
      entry.atttyps[i] = remoterel.atttyps[i];
    }
    entry.replident = remoterel.replident;
    entry.attkeys = bms_copy(remoterel.attkeys);
  }
  entry.localrel = partrel;
  entry.localreloid = partOid[0];
  // If the partition's attributes don't match the root relation's, we'll
  // need to make a new attrmap which maps partition attribute numbers to
  // remoterel's, instead of the original which maps root relation's
  // attribute numbers to remoterel's.
  //
  // Note that 'map' which comes from the tuple routing data structure
  // contains 1-based attribute numbers (of the parent relation).  However,
  // the map in 'entry', a logical replication data structure, contains
  // 0-based attribute numbers (of the remote relation).
  if (map) {
    let attno: AttrNumber = 0;
    entry.attrmap = make_attrmap(map.maplen);
    for (attno = 0; attno < entry.attrmap.maplen; attno++) {
      const root_attno: AttrNumber = map.attnums[attno];
      // 0 means it's a dropped attribute.  See comments atop AttrMap.
      if (root_attno === 0) {
        entry.attrmap.attnums[attno] = -1;
      } else {
        entry.attrmap.attnums[attno] = attrmap.attnums[root_attno - 1];
      }
    }
  } else {
    // Lacking copy_attmap, do this the hard way.
    entry.attrmap = make_attrmap(attrmap.maplen);
    copyNumbers(entry.attrmap.attnums, 0, attrmap.attnums, 0, "i16", attrmap.maplen * 2);
  }
  // Set if the table's replica identity is enough to apply update/delete.
  logicalrep_rel_mark_updatable(entry);
  // state and statelsn are left set to 0.
  MemoryContextSwitchTo(oldctx);
  // Finding a usable index is an infrequent task. It occurs when an
  // operation is first performed on the relation, or after invalidation of
  // the relation cache entry (such as ANALYZE or CREATE/DROP index on the
  // relation).
  //
  // We also prefer to run this code on the oldctx so that we do not leak
  // anything in the LogicalRepPartMapContext (hence CacheMemoryContext).
  entry.localindexoid = FindLogicalRepLocalIndex(partrel, remoterel, entry.attrmap, entry.idxisreplident$);
  entry.localrelvalid = true;
  return entry;
}

/**
 * Returns the oid of an index that can be used by the apply worker to scan
 * the relation.
 *
 * We expect to call this function when REPLICA IDENTITY FULL is defined for
 * the remote relation.
 *
 * If no suitable index is found, returns InvalidOid.
 */
export function FindUsableIndexForReplicaIdentityFull(localrel: RelationData, attrmap: AttrMap): Oid {
  const idxlist: List = RelationGetIndexList(localrel);
  {
    let idxoid: Oid = 0;
    let idxoid__outerloop: Oid = 1;
    for (; idxoid__outerloop; idxoid__outerloop = 0) {
      for (let idxoid__state = { l: idxlist, i: 0 } as ForEachState; idxoid__state.l !== null && idxoid__state.i < idxoid__state.l.length && (idxoid = ListCell.at(idxoid__state.l.elements, idxoid__state.i).oid_value, true); idxoid__state.i++) {
        let isUsableIdx: boolean = false;
        let idxRel: RelationData = null;
        idxRel = index_open(idxoid, AccessShareLock);
        // indisvalid is checked here, not in
        // IsIndexUsableForReplicaIdentityFull(), since that function's other
        // caller (an assertion) must tolerate an index made transiently
        // invalid by a concurrent DROP INDEX CONCURRENTLY, whereas a
        // permanently invalid leftover of a failed CREATE INDEX CONCURRENTLY
        // must never be chosen here.
        isUsableIdx = idxRel.rd_index.indisvalid && IsIndexUsableForReplicaIdentityFull(idxRel, attrmap);
        index_close(idxRel, AccessShareLock);
        // Return the first eligible index found
        if (isUsableIdx) {
          return idxoid;
        }
      }
    }
  }
  return InvalidOid;
}

/**
 * Returns true if the index is usable for replica identity full.
 *
 * The index must have an equal strategy for each key column, be non-partial,
 * and the leftmost field must be a column (not an expression) that references
 * the remote relation column. These limitations help to keep the index scan
 * similar to PK/RI index scans.
 *
 * attrmap is a map of local attributes to remote ones. We can consult this
 * map to check whether the local index attribute has a corresponding remote
 * attribute.
 *
 * Note that this function does not check indisvalid. Callers that are
 * selecting an index to use for future lookups must check indisvalid
 * themselves and reject invalid indexes.
 *
 * Note that the limitations of index scans for replica identity full only
 * adheres to a subset of the limitations of PK/RI. For example, we support
 * columns that are marked as [NULL] or we are not interested in the [NOT
 * DEFERRABLE] aspect of constraints here. It works for us because we always
 * compare the tuples for non-PK/RI index scans. See
 * RelationFindReplTupleByIndex().
 *
 * XXX: To support partial indexes, the required changes are likely to be larger.
 * If none of the tuples satisfy the expression for the index scan, we fall-back
 * to sequential execution, which might not be a good idea in some cases.
 */
export function IsIndexUsableForReplicaIdentityFull(idxrel: RelationData, attrmap: AttrMap): boolean {
  let keycol: AttrNumber = 0;
  let indclass: oidvector = null;
  // The index must not be a partial index
  if (!heap_attisnull(idxrel.rd_indextuple, Anum_pg_index_indpred, null)) {
    return false;
  }
  indclass = oidvector.of(DatumGetPointer(SysCacheGetAttrNotNull(INDEXRELID, idxrel.rd_indextuple, Anum_pg_index_indclass)));
  // Ensure that the index has a valid equal strategy for each key column
  for (let i: number = 0; i < idxrel.rd_index.indnkeyatts; i++) {
    let opfamily: Oid = 0;
    opfamily = get_opclass_family(indclass.values$at(i));
    if (IndexAmTranslateCompareType(COMPARE_EQ, idxrel.rd_rel.relam, opfamily, true) === InvalidStrategy) {
      return false;
    }
  }
  // For indexes other than PK and REPLICA IDENTITY, we need to match the
  // local and remote tuples.  The equality routine tuples_equal() cannot
  // accept a data type where the type cache cannot provide an equality
  // operator.
  for (let i: number = 0; i < idxrel.rd_att.natts; i++) {
    let typentry: TypeCacheEntry = null;
    typentry = lookup_type_cache(TupleDescAttr(idxrel.rd_att, i).atttypid, TYPECACHE_EQ_OPR_FINFO);
    if (typentry.eq_opr_finfo.fn_oid === 0) {
      return false;
    }
  }
  // The leftmost index field must not be an expression
  keycol = idxrel.rd_index.indkey.values$at(0);
  if (keycol === 0) {
    return false;
  }
  // And the leftmost index field must reference the remote relation column.
  // This is because if it doesn't, the sequential scan is favorable over
  // index scan in most cases.
  if (attrmap.maplen <= keycol - 1 || attrmap.attnums[keycol - 1] < 0) {
    return false;
  }
  // The given index access method must implement "amgettuple", which will
  // be used later to fetch the tuples.  See RelationFindReplTupleByIndex().
  if (GetIndexAmRoutineByAmId(idxrel.rd_rel.relam, false).amgettuple === null) {
    return false;
  }
  return true;
}

/**
 * Return the OID of the replica identity index if one is defined;
 * the OID of the PK if one exists and is not deferrable;
 * otherwise, InvalidOid.
 */
export function GetRelationIdentityOrPK(rel: RelationData): Oid {
  let idxoid: Oid = 0;
  idxoid = RelationGetReplicaIndex(rel);
  if (idxoid === 0) {
    idxoid = RelationGetPrimaryKeyIndex(rel, false);
  }
  return idxoid;
}

/**
 * Returns the index oid if we can use an index for subscriber. Otherwise,
 * returns InvalidOid.
 *
 * '*idxisreplident' is true if the returned index is the relation's replica
 * identity or primary key, and false otherwise.
 */
export function FindLogicalRepLocalIndex(localrel: RelationData, remoterel: LogicalRepRelation, attrMap: AttrMap, idxisreplident: Arr<boolean>): Oid {
  let idxoid: Oid = 0;
  idxisreplident[0] = false;
  // We never need index oid for partitioned tables, always rely on leaf
  // partition's index.
  if (localrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    return InvalidOid;
  }
  // Simple case, we already have a primary key or a replica identity index.
  idxoid = GetRelationIdentityOrPK(localrel);
  if (idxoid !== 0) {
    idxisreplident[0] = true;
    return idxoid;
  }
  if (remoterel.replident === REPLICA_IDENTITY_FULL) {
    // We are looking for one more opportunity for using an index. If
    // there are any indexes defined on the local relation, try to pick a
    // suitable index.
    //
    // The index selection safely assumes that all the columns are going
    // to be available for the index scan given that remote relation has
    // replica identity full.
    //
    // Note that we are not using the planner to find the cheapest method
    // to scan the relation as that would require us to either use lower
    // level planner functions which would be a maintenance burden in the
    // long run or use the full-fledged planner which could cause
    // overhead.
    return FindUsableIndexForReplicaIdentityFull(localrel, attrMap);
  }
  return InvalidOid;
}
