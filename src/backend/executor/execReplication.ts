// execReplication.c
//   miscellaneous executor routines for logical replication
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/execReplication.c
import { ScanKeyInit } from '../access/common/scankey.ts';
import { HeapTupleSatisfiesVacuum } from '../access/heap/heapam_visibility.ts';
import { IndexAmTranslateCompareType } from '../access/index/amapi.ts';
import { index_beginscan, index_close, index_endscan, index_getnext_slot, index_open, index_rescan } from '../access/index/indexam.ts';
import { simple_table_tuple_delete, simple_table_tuple_insert, simple_table_tuple_update, table_slot_create } from '../access/table/tableam.ts';
import { TransactionIdGetCommitTsData } from '../access/transam/commit_ts.ts';
import { GetCurrentCommandId } from '../access/transam/xact.ts';
import { IsCatalogRelationOid } from '../catalog/catalog.ts';
import { BuildSpeculativeIndexInfo } from '../catalog/index.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { ExecARDeleteTriggers, ExecARInsertTriggers, ExecARUpdateTriggers, ExecBRDeleteTriggers, ExecBRInsertTriggers, ExecBRUpdateTriggers } from '../commands/trigger.ts';
import { ExecCheckIndexConstraints, ExecInsertIndexTuples } from './execIndexing.ts';
import { ExecConstraints, ExecPartitionCheck } from './execMain.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple } from './execTuples.ts';
import { ExecComputeStoredGenerated } from './nodeModifyTable.ts';
import { bms_add_member, bms_is_member } from '../nodes/bitmapset.ts';
import { lappend, list_free, list_make1_impl, list_member_oid } from '../nodes/list.ts';
import { GetTupleTransactionInfo, ReportApplyConflict } from '../replication/logical/conflict.ts';
import { XactLockTableWait } from '../storage/lmgr/lmgr.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { TimestampDifferenceExceeds } from '../utils/adt/timestamp.ts';
import { get_opclass_family, get_opclass_input_type, get_opcode, get_opfamily_member, get_rel_persistence, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { RelationBuildPublicationDesc, RelationGetReplicaIndex } from '../utils/cache/relcache.ts';
import { SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { lookup_type_cache } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { FunctionCall2Coll } from '../utils/fmgr/fmgr.ts';
import { GetActiveSnapshot, GetLatestSnapshot, PopActiveSnapshot, PushActiveSnapshot, SnapshotAnyData } from '../utils/time/snapmgr.ts';
import { COMPARE_EQ } from '../../include/access/cmptype.ts';
import { HEAPTUPLE_RECENTLY_DEAD } from '../../include/access/heapam.ts';
import { HeapTupleHeaderGetUpdateXid } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { SK_ISNULL, SK_SEARCHNULL, ScanKeyData } from '../../include/access/skey.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { SO_NONE, TM_Deleted, TM_FailureData, TM_Invisible, TM_Ok, TM_Updated, TU_None, TU_Summarizing } from '../../include/access/tableam.ts';
import { table_beginscan, table_endscan, table_rescan, table_scan_getnextslot, table_tuple_lock } from '../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { oidvector } from '../../include/c.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELPERSISTENCE_TEMP, REPLICA_IDENTITY_FULL } from '../../include/catalog/pg_class_d.ts';
import { Anum_pg_index_indclass } from '../../include/catalog/pg_index_d.ts';
import { PublicationDesc } from '../../include/catalog/pg_publication.ts';
import { INDEXRELID } from '../../include/catalog/syscache_ids.ts';
import { EIIT_IS_UPDATE, EIIT_NO_DUPE_ERROR, EIIT_ONLY_SUMMARIZING } from '../../include/executor/executor.ts';
import { ExecCopySlot, ExecMaterializeSlot, slot_getallattrs, slot_getattr } from '../../include/executor/tuptable.inline.ts';
import { LockTupleShare, LockWaitBlock } from '../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_UPDATE, T_OidList } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_oid_cell } from '../../include/nodes/pg_list.inline.ts';
import { CT_INSERT_EXISTS, CT_MULTIPLE_UNIQUE_CONFLICTS, CT_UPDATE_EXISTS, ConflictTupleInfo } from '../../include/replication/conflict.ts';
import { InvalidReplOriginId } from '../../include/replication/origin.ts';
import { BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK } from '../../include/storage/bufmgr.ts';
import { LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerIndicatesMovedPartitions } from '../../include/storage/itemptr.inline.ts';
import { XLTW_None } from '../../include/storage/lmgr.ts';
import { NoLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { SNAPSHOT_DIRTY, SnapshotData } from '../../include/utils/snapshot.ts';
import { TYPECACHE_EQ_OPR_FINFO } from '../../include/utils/typcache.ts';
import { $, Arr, Datum, Ptr, allocArray, firstOf, newArray, toInt16 } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetPointer } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { IndexScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { StrategyNumber } from '../../include/access/stratnum.ts';
import type { TM_Result, TU_UpdateIndexes } from '../../include/access/tableam.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { ReplOriginId } from '../../include/access/xlogdefs.ts';
import type { RegProcedure, TransactionId, int2vector } from '../../include/c.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { BufferHeapTupleTableSlot, TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EPQState, EState, IndexInfo, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { LockTupleMode } from '../../include/nodes/lockoptions.ts';
import type { CmdType } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ConflictType } from '../../include/replication/conflict.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { TypeCacheEntry } from '../../include/utils/typcache.ts';

/** For error reports. */
const $c = 'execReplication.c';

/**
 * Setup a ScanKey for a search in the relation 'rel' for a tuple 'key' that
 * is setup to match 'rel' (*NOT* idxrel!).
 *
 * Returns how many columns to use for the index scan.
 *
 * This is not a generic routine, idxrel must be PK, RI, or an index that can be
 * used for a REPLICA IDENTITY FULL table. See FindUsableIndexForReplicaIdentityFull()
 * for details.
 *
 * By definition, replication identity of a rel meets all limitations associated
 * with that. Note that any other index could also meet these limitations.
 */
export function build_replindex_scan_key(skey: ScanKeyData, rel: RelationData, idxrel: RelationData, searchslot: TupleTableSlot): number {
  let index_attoff: number = 0;
  let skey_attoff: number = 0;
  let indclassDatum: Datum = 0;
  let opclass: oidvector = null;
  const indkey: int2vector = idxrel.rd_index.indkey;
  indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, idxrel.rd_indextuple, Anum_pg_index_indclass);
  opclass = oidvector.of(DatumGetPointer(indclassDatum));
  // Build scankey for every non-expression attribute in the index.
  for (index_attoff = 0; index_attoff < idxrel.rd_index.indnkeyatts; index_attoff++) {
    let operator: Oid = 0;
    let optype: Oid = 0;
    let opfamily: Oid = 0;
    let regop: RegProcedure = 0;
    const table_attno: number = indkey.values$at(index_attoff);
    let eq_strategy: StrategyNumber = 0;
    if (table_attno === 0) {
      // XXX: Currently, we don't support expressions in the scan key,
      // see code below.
      continue;
    }
    // Load the operator info.  We need this to get the equality operator
    // function for the scan key.
    optype = get_opclass_input_type(opclass.values$at(index_attoff));
    opfamily = get_opclass_family(opclass.values$at(index_attoff));
    eq_strategy = IndexAmTranslateCompareType(COMPARE_EQ, idxrel.rd_rel.relam, opfamily, false);
    operator = get_opfamily_member(opfamily, optype, optype, toInt16(eq_strategy));
    if (operator === 0) {
      throw elog(21, $c, 106, 'build_replindex_scan_key')("missing operator %d(%u,%u) in opfamily %u", eq_strategy, optype, optype, opfamily);
    }
    regop = get_opcode(operator);
    // Initialize the scankey.
    ScanKeyInit(ScanKeyData.at(skey, skey_attoff), toInt16(index_attoff + 1), eq_strategy, regop, searchslot.tts_values[table_attno - 1]);
    ScanKeyData.at(skey, skey_attoff).sk_collation = idxrel.rd_indcollation[index_attoff];
    // Check for null value.
    if (searchslot.tts_isnull[table_attno - 1]) {
      ScanKeyData.at(skey, skey_attoff).sk_flags |= SK_ISNULL | SK_SEARCHNULL;
    }
    skey_attoff++;
  }
  // There must always be at least one attribute for the index scan.
  return skey_attoff;
}

/**
 * Helper function to check if it is necessary to re-fetch and lock the tuple
 * due to concurrent modifications. This function should be called after
 * invoking table_tuple_lock.
 */
export function should_refetch_tuple(res: TM_Result, tmfd: TM_FailureData): boolean {
  let refetch: boolean = false;
  switch (res) {
    case TM_Ok:
      break;
    case TM_Updated:
      // XXX: Improve handling here
      if (ItemPointerIndicatesMovedPartitions(tmfd.ctid)) {
        ereport(15, $c, 151, 'should_refetch_tuple')?.(errcode(16777220), errmsg("tuple to be locked was already moved to another partition due to concurrent update, retrying"));
      } else {
        ereport(15, $c, 155, 'should_refetch_tuple')?.(errcode(16777220), errmsg("concurrent update, retrying"));
      }
      refetch = true;
      break;
    case TM_Deleted:
      // XXX: Improve handling here
      ereport(15, $c, 162, 'should_refetch_tuple')?.(errcode(16777220), errmsg("concurrent delete, retrying"));
      refetch = true;
      break;
    case TM_Invisible:
      throw elog(21, $c, 168, 'should_refetch_tuple')("attempted to lock invisible tuple");
      break;
    default:
      throw elog(21, $c, 171, 'should_refetch_tuple')("unexpected table_tuple_lock status: %u", res);
      break;
  }
  return refetch;
}

/**
 * Search the relation 'rel' for tuple using the index.
 *
 * If a matching tuple is found, lock it with lockmode, fill the slot with its
 * contents, and return true.  Return false otherwise.
 *
 * 'skipduplicates' specifies whether the first matching tuple can be used
 * without comparing it against 'searchslot', unless the index scan sets
 * xs_recheck (as with a lossy GiST index for WITHOUT OVERLAPS), in which case
 * only the index key columns are compared, using the index's own equality
 * semantics. If false, all matching tuples are compared against 'searchslot',
 * which must contain a complete row.
 */
export function RelationFindReplTupleByIndex(rel: RelationData, idxoid: Oid, skipduplicates: boolean, lockmode: LockTupleMode, searchslot: TupleTableSlot, outslot: TupleTableSlot): boolean {
  let skey: ScanKeyData[];
  let skey_attoff: number = 0;
  let scan: IndexScanDescData = null;
  let snap: SnapshotData;
  let xwait: TransactionId = 0;
  let idxrel: RelationData = null;
  let found: boolean = false;
  let eq: Arr<TypeCacheEntry> = null;
  skey = allocArray(ScanKeyData, 32);
  snap = new SnapshotData();
  eq = null;
  // Open the index.
  idxrel = index_open(idxoid, RowExclusiveLock);
  snap.snapshot_type = SNAPSHOT_DIRTY;
  // Build scan key.
  skey_attoff = build_replindex_scan_key(firstOf(skey), rel, idxrel, searchslot);
  // Start an index scan.
  scan = index_beginscan(rel, idxrel, snap, null, skey_attoff, 0, SO_NONE);
  retry$again: for (;;) {
    found = false;
    index_rescan(scan, firstOf(skey), skey_attoff, null, 0);
    // Try to find the tuple
    while (index_getnext_slot(scan, ForwardScanDirection, outslot)) {
      // Avoid expensive equality check if the index is primary key or
      // replica identity index, unless the index scan indicates that a
      // recheck is needed.
      if (!skipduplicates) {
        if (eq === null) {
          eq = newArray(outslot.tts_tupleDescriptor.natts, null);
        }
        if (!tuples_equal(outslot, searchslot, eq, null)) {
          continue;
        }
      } else if (scan.xs_recheck && !repl_index_key_equal(idxrel, outslot, searchslot, firstOf(skey))) {
        continue;
      }
      ExecMaterializeSlot(outslot);
      xwait = snap.xmin !== 0 ? snap.xmin : snap.xmax;
      // If the tuple is locked, wait for locking transaction to finish and
      // retry.
      if (xwait !== 0) {
        XactLockTableWait(xwait, null, null, XLTW_None);
        continue retry$again;
      }
      // Found our tuple and it's not locked
      found = true;
      break;
    }
    // Found tuple, try to lock it in the lockmode.
    if (found) {
      let res: TM_Result = 0;
      PushActiveSnapshot(GetLatestSnapshot());
      const tmfd = new TM_FailureData();
      res = table_tuple_lock(rel, outslot.tts_tid, GetActiveSnapshot(), outslot, GetCurrentCommandId(false), lockmode, LockWaitBlock, 0, tmfd);
      // don't follow updates
      PopActiveSnapshot();
      if (should_refetch_tuple(res, tmfd)) {
        continue retry$again;
      }
    }
    index_endscan(scan);
    // Don't release lock until commit.
    index_close(idxrel, NoLock);
    return found;
  }
}

/**
 * Compare the tuples in the slots by checking if they have equal values.
 *
 * If 'columns' is not null, only the columns specified within it will be
 * considered for the equality check, ignoring all other columns.
 */
export function tuples_equal(slot1: TupleTableSlot, slot2: TupleTableSlot, eq: Arr<TypeCacheEntry>, columns: Bitmapset): boolean {
  let attrnum: number = 0;
  slot_getallattrs(slot1);
  slot_getallattrs(slot2);
  // Check equality of the attributes.
  for (attrnum = 0; attrnum < slot1.tts_tupleDescriptor.natts; attrnum++) {
    let att: FormData_pg_attribute = null;
    let typentry: TypeCacheEntry = null;
    att = TupleDescAttr(slot1.tts_tupleDescriptor, attrnum);
    // Ignore dropped and generated columns as the publisher doesn't send
    // those
    if (att.attisdropped || att.attgenerated !== 0) {
      continue;
    }
    // Ignore columns that are not listed for checking.
    if (columns !== null && !bms_is_member(att.attnum - FirstLowInvalidHeapAttributeNumber, columns)) {
      continue;
    }
    // If one value is NULL and other is not, then they are certainly not
    // equal
    if (slot1.tts_isnull[attrnum] !== slot2.tts_isnull[attrnum]) {
      return false;
    }
    // If both are NULL, they can be considered equal.
    if (slot1.tts_isnull[attrnum] || slot2.tts_isnull[attrnum]) {
      continue;
    }
    typentry = eq[attrnum];
    if (typentry === null) {
      typentry = lookup_type_cache(att.atttypid, TYPECACHE_EQ_OPR_FINFO);
      if (typentry.eq_opr_finfo.fn_oid === 0) {
        throw ereport(21, $c, 354, 'tuples_equal')(errcode(52461700), errmsg("could not identify an equality operator for type %s", format_type_be(att.atttypid)));
      }
      eq[attrnum] = typentry;
    }
    if (!DatumGetBool(FunctionCall2Coll(typentry.eq_opr_finfo, att.attcollation, slot1.tts_values[attrnum], slot2.tts_values[attrnum]))) {
      return false;
    }
  }
  return true;
}

/**
 * Compare the key columns of index 'idxrel' between the two slots, using the
 * equality operators and collations of the scan key 'skey' built by
 * build_replindex_scan_key().
 */
export function repl_index_key_equal(idxrel: RelationData, slot1: TupleTableSlot, slot2: TupleTableSlot, skey: ScanKeyData): boolean {
  for (let i: number = 0; i < idxrel.rd_index.indnkeyatts; i++) {
    const keycol: AttrNumber = idxrel.rd_index.indkey.values$at(i);
    let value1: Datum = 0;
    let value2: Datum = 0;
    const isnull1 = [false];
    const isnull2 = [false];
    value1 = slot_getattr(slot1, keycol, isnull1);
    value2 = slot_getattr(slot2, keycol, isnull2);
    // If one value is NULL and other is not, then they are certainly not
    // equal
    if (isnull1[0] !== isnull2[0]) {
      return false;
    }
    // If both are NULL, they can be considered equal.
    if (isnull1[0] || isnull2[0]) {
      continue;
    }
    if (!DatumGetBool(FunctionCall2Coll(ScanKeyData.at(skey, i).sk_func, ScanKeyData.at(skey, i).sk_collation, value1, value2))) {
      return false;
    }
  }
  return true;
}

/**
 * Search the relation 'rel' for tuple using the sequential scan.
 *
 * If a matching tuple is found, lock it with lockmode, fill the slot with its
 * contents, and return true.  Return false otherwise.
 *
 * Note that this stops on the first matching tuple.
 *
 * This can obviously be quite slow on tables that have more than few rows.
 */
export function RelationFindReplTupleSeq(rel: RelationData, lockmode: LockTupleMode, searchslot: TupleTableSlot, outslot: TupleTableSlot): boolean {
  let scanslot: TupleTableSlot = null;
  let scan: TableScanDescData = null;
  let snap: SnapshotData;
  let eq: Arr<TypeCacheEntry> = null;
  let xwait: TransactionId = 0;
  let found: boolean = false;
  let desc: TupleDescData = null;
  snap = new SnapshotData();
  desc = rel.rd_att;
  eq = newArray(outslot.tts_tupleDescriptor.natts, null);
  // Start a heap scan.
  snap.snapshot_type = SNAPSHOT_DIRTY;
  scan = table_beginscan(rel, snap, 0, null, SO_NONE);
  scanslot = table_slot_create(rel, null);
  retry$again: for (;;) {
    found = false;
    table_rescan(scan, null);
    // Try to find the tuple
    while (table_scan_getnextslot(scan, ForwardScanDirection, scanslot)) {
      if (!tuples_equal(scanslot, searchslot, eq, null)) {
        continue;
      }
      found = true;
      ExecCopySlot(outslot, scanslot);
      xwait = snap.xmin !== 0 ? snap.xmin : snap.xmax;
      // If the tuple is locked, wait for locking transaction to finish and
      // retry.
      if (xwait !== 0) {
        XactLockTableWait(xwait, null, null, XLTW_None);
        continue retry$again;
      }
      // Found our tuple and it's not locked
      break;
    }
    // Found tuple, try to lock it in the lockmode.
    if (found) {
      let res: TM_Result = 0;
      PushActiveSnapshot(GetLatestSnapshot());
      const tmfd = new TM_FailureData();
      res = table_tuple_lock(rel, outslot.tts_tid, GetActiveSnapshot(), outslot, GetCurrentCommandId(false), lockmode, LockWaitBlock, 0, tmfd);
      // don't follow updates
      PopActiveSnapshot();
      if (should_refetch_tuple(res, tmfd)) {
        continue retry$again;
      }
    }
    table_endscan(scan);
    ExecDropSingleTupleTableSlot(scanslot);
    return found;
  }
}

/** Build additional index information necessary for conflict detection. */
export function BuildConflictIndexInfo(resultRelInfo: ResultRelInfo, conflictindex: Oid): void {
  for (let i: number = 0; i < resultRelInfo.ri_NumIndices; i++) {
    const indexRelation: RelationData = resultRelInfo.ri_IndexRelationDescs[i];
    const indexRelationInfo: IndexInfo = resultRelInfo.ri_IndexRelationInfo[i];
    if (conflictindex !== indexRelation.rd_id) {
      continue;
    }
    // This Assert will fail if BuildSpeculativeIndexInfo() is called
    // twice for the given index.
    BuildSpeculativeIndexInfo(indexRelation, indexRelationInfo);
  }
}

/**
 * If the tuple is recently dead and was deleted by a transaction with a newer
 * commit timestamp than previously recorded, update the associated transaction
 * ID, commit time, and origin. This helps ensure that conflict detection uses
 * the most recent and relevant deletion metadata.
 */
export function update_most_recent_deletion_info(scanslot: TupleTableSlot, oldestxmin: TransactionId, delete_xid: Arr<TransactionId>, delete_time: Arr<TimestampTz>, delete_origin: Arr<ReplOriginId>): void {
  let hslot: BufferHeapTupleTableSlot = null;
  let tuple: HeapTupleData = null;
  let buf: Buffer = 0;
  let recently_dead: boolean = false;
  let xmax: TransactionId = 0;
  const localts = [0n];
  const localorigin = [0];
  hslot = scanslot as any as BufferHeapTupleTableSlot;
  tuple = ExecFetchSlotHeapTuple(scanslot, false, null);
  buf = hslot.buffer;
  LockBuffer(buf, BUFFER_LOCK_SHARE);
  // We do not consider HEAPTUPLE_DEAD status because it indicates either
  // tuples whose inserting transaction was aborted (meaning there is no
  // commit timestamp or origin), or tuples deleted by a transaction older
  // than oldestxmin, making it safe to ignore them during conflict
  // detection (See comments atop worker.c for details).
  if (HeapTupleSatisfiesVacuum(tuple, oldestxmin, buf) === HEAPTUPLE_RECENTLY_DEAD) {
    recently_dead = true;
  }
  LockBuffer(buf, BUFFER_LOCK_UNLOCK);
  if (!recently_dead) {
    return;
  }
  xmax = HeapTupleHeaderGetUpdateXid(tuple.t_data);
  if (xmax === 0) {
    return;
  }
  // Select the dead tuple with the most recent commit timestamp
  if (TransactionIdGetCommitTsData(xmax, localts, localorigin) && TimestampDifferenceExceeds(delete_time[0], localts[0], 0)) {
    delete_xid[0] = xmax;
    delete_time[0] = localts[0];
    delete_origin[0] = localorigin[0];
  }
}

/**
 * Searches the relation 'rel' for the most recently deleted tuple that matches
 * the values in 'searchslot' and is not yet removable by VACUUM. The function
 * returns the transaction ID, origin, and commit timestamp of the transaction
 * that deleted this tuple.
 *
 * If 'identidxoid' is valid, it is the replica identity or primary key
 * index, and only its key columns are compared. Otherwise, all columns are
 * compared.
 *
 * 'oldestxmin' acts as a cutoff transaction ID. Tuples deleted by transactions
 * with IDs >= 'oldestxmin' are considered recently dead and are eligible for
 * conflict detection.
 *
 * Instead of stopping at the first match, we scan all matching dead tuples to
 * identify most recent deletion. This is crucial because only the latest
 * deletion is relevant for resolving conflicts.
 *
 * For example, consider a scenario on the subscriber where a row is deleted,
 * re-inserted, and then deleted again only on the subscriber:
 *
 *   - (pk, 1) - deleted at 9:00,
 *   - (pk, 1) - deleted at 9:02,
 *
 * Now, a remote update arrives: (pk, 1) -> (pk, 2), timestamped at 9:01.
 *
 * If we mistakenly return the older deletion (9:00), the system may wrongly
 * apply the remote update using a last-update-wins strategy. Instead, we must
 * recognize the more recent deletion at 9:02 and skip the update. See
 * comments atop worker.c for details. Note, as of now, conflict resolution
 * is not implemented. Consequently, the system may incorrectly report the
 * older tuple as the conflicted one, leading to misleading results.
 *
 * The commit timestamp of the deleting transaction is used to determine which
 * tuple was deleted most recently.
 */
export function RelationFindDeletedTupleInfoSeq(rel: RelationData, identidxoid: Oid, searchslot: TupleTableSlot, oldestxmin: TransactionId, delete_xid: Arr<TransactionId>, delete_origin: Arr<ReplOriginId>, delete_time: Arr<TimestampTz>): boolean {
  let scanslot: TupleTableSlot = null;
  let scan: TableScanDescData = null;
  let eq: Arr<TypeCacheEntry> = null;
  let indexbitmap: Bitmapset = null;
  const desc: TupleDescData = rel.rd_att;
  delete_xid[0] = InvalidTransactionId;
  delete_origin[0] = InvalidReplOriginId;
  delete_time[0] = 0n;
  // If the caller's replica identity key or primary key is unusable for
  // locating deleted tuples (see IsIndexUsableForFindingDeletedTuple), a
  // full table scan becomes necessary. In such cases, comparing the entire
  // tuple is not required, since the remote tuple might not include all
  // column values. Instead, the indexed columns alone are sufficient to
  // identify the target tuple (see logicalrep_rel_mark_updatable).
  if (identidxoid !== 0) {
    // The index must have been locked already
    const idxrel: RelationData = index_open(identidxoid, NoLock);
    // The index may no longer be the replica identity if DROP INDEX
    // CONCURRENTLY or REINDEX CONCURRENTLY ran meanwhile, but it stays
    // unique and non-partial, which is all we rely on. See
    // FindReplTupleInLocalRel().
    for (let i: number = 0; i < idxrel.rd_index.indnkeyatts; i++) {
      indexbitmap = bms_add_member(indexbitmap, idxrel.rd_index.indkey.values$at(i) - FirstLowInvalidHeapAttributeNumber);
    }
    index_close(idxrel, NoLock);
  }
  eq = newArray(searchslot.tts_tupleDescriptor.natts, null);
  // Start a heap scan using SnapshotAny to identify dead tuples that are
  // not visible under a standard MVCC snapshot. Tuples from transactions
  // not yet committed or those just committed prior to the scan are
  // excluded in update_most_recent_deletion_info().
  scan = table_beginscan(rel, SnapshotAnyData, 0, null, SO_NONE);
  scanslot = table_slot_create(rel, null);
  table_rescan(scan, null);
  // Try to find the tuple
  while (table_scan_getnextslot(scan, ForwardScanDirection, scanslot)) {
    if (!tuples_equal(scanslot, searchslot, eq, indexbitmap)) {
      continue;
    }
    update_most_recent_deletion_info(scanslot, oldestxmin, delete_xid, delete_time, delete_origin);
  }
  table_endscan(scan);
  ExecDropSingleTupleTableSlot(scanslot);
  return delete_time[0] !== 0n;
}

/**
 * Similar to RelationFindDeletedTupleInfoSeq() but using index scan to locate
 * the deleted tuple.
 *
 * 'skipduplicates' works as in RelationFindReplTupleByIndex().
 */
export function RelationFindDeletedTupleInfoByIndex(rel: RelationData, idxoid: Oid, skipduplicates: boolean, searchslot: TupleTableSlot, oldestxmin: TransactionId, delete_xid: Arr<TransactionId>, delete_origin: Arr<ReplOriginId>, delete_time: Arr<TimestampTz>): boolean {
  let idxrel: RelationData = null;
  let skey_attoff: number = 0;
  let scan: IndexScanDescData = null;
  let scanslot: TupleTableSlot = null;
  let eq: Arr<TypeCacheEntry> = null;
  const desc: TupleDescData = rel.rd_att;
  delete_xid[0] = InvalidTransactionId;
  delete_time[0] = 0n;
  delete_origin[0] = InvalidReplOriginId;
  scanslot = table_slot_create(rel, null);
  idxrel = index_open(idxoid, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 32);
  // Build scan key.
  skey_attoff = build_replindex_scan_key(firstOf(skey), rel, idxrel, searchslot);
  // Start an index scan using SnapshotAny to identify dead tuples that are
  // not visible under a standard MVCC snapshot. Tuples from transactions
  // not yet committed or those just committed prior to the scan are
  // excluded in update_most_recent_deletion_info().
  scan = index_beginscan(rel, idxrel, SnapshotAnyData, null, skey_attoff, 0, SO_NONE);
  index_rescan(scan, firstOf(skey), skey_attoff, null, 0);
  // Try to find the tuple
  while (index_getnext_slot(scan, ForwardScanDirection, scanslot)) {
    // Avoid expensive equality check if the index is primary key or
    // replica identity index, unless the index scan indicates that a
    // recheck is needed.
    if (!skipduplicates) {
      if (eq === null) {
        eq = newArray(scanslot.tts_tupleDescriptor.natts, null);
      }
      if (!tuples_equal(scanslot, searchslot, eq, null)) {
        continue;
      }
    } else if (scan.xs_recheck && !repl_index_key_equal(idxrel, scanslot, searchslot, firstOf(skey))) {
      continue;
    }
    update_most_recent_deletion_info(scanslot, oldestxmin, delete_xid, delete_time, delete_origin);
  }
  index_endscan(scan);
  index_close(idxrel, NoLock);
  ExecDropSingleTupleTableSlot(scanslot);
  return delete_time[0] !== 0n;
}

/**
 * Find the tuple that violates the passed unique index (conflictindex).
 *
 * If the conflicting tuple is found return true, otherwise false.
 *
 * We lock the tuple to avoid getting it deleted before the caller can fetch
 * the required information. Note that if the tuple is deleted before a lock
 * is acquired, we will retry to find the conflicting tuple again.
 */
export function FindConflictTuple(resultRelInfo: ResultRelInfo, estate: EState, conflictindex: Oid, slot: TupleTableSlot, conflictslot: Arr<TupleTableSlot>): boolean {
  let rel: RelationData = null;
  let conflictTid: ItemPointerData;
  let tmfd: TM_FailureData;
  let res: TM_Result = 0;
  rel = resultRelInfo.ri_RelationDesc;
  conflictTid = ItemPointerData.alloc();
  tmfd = new TM_FailureData();
  conflictslot[0] = null;
  // Build additional information required to check constraints violations.
  // See check_exclusion_or_unique_constraint().
  BuildConflictIndexInfo(resultRelInfo, conflictindex);
  retry$again: for (;;) {
    if (ExecCheckIndexConstraints(resultRelInfo, slot, estate, conflictTid, slot.tts_tid, list_make1_impl(T_OidList, list_make_oid_cell(conflictindex)))) {
      if (conflictslot[0]) {
        ExecDropSingleTupleTableSlot(conflictslot[0]);
      }
      conflictslot[0] = null;
      return false;
    }
    conflictslot[0] = table_slot_create(rel, null);
    PushActiveSnapshot(GetLatestSnapshot());
    res = table_tuple_lock(rel, conflictTid, GetActiveSnapshot(), conflictslot[0], GetCurrentCommandId(false), LockTupleShare, LockWaitBlock, 0, tmfd);
    // don't follow updates
    PopActiveSnapshot();
    if (should_refetch_tuple(res, tmfd)) {
      continue retry$again;
    }
    return true;
  }
}

/**
 * Check all the unique indexes in 'recheckIndexes' for conflict with the
 * tuple in 'remoteslot' and report if found.
 */
export function CheckAndReportConflict(resultRelInfo: ResultRelInfo, estate: EState, type: ConflictType, recheckIndexes: List, searchslot: TupleTableSlot, remoteslot: TupleTableSlot): void {
  let conflicttuples: List = null;
  const conflictslot = [null] as Arr<TupleTableSlot>;
  // Check all the unique indexes for conflicts
  {
    let uniqueidx: Oid = 0;
    let uniqueidx__outerloop: Oid = 1;
    for (; uniqueidx__outerloop; uniqueidx__outerloop = 0) {
      for (let uniqueidx__state = { l: resultRelInfo.ri_onConflictArbiterIndexes, i: 0 } as ForEachState; uniqueidx__state.l !== null && uniqueidx__state.i < uniqueidx__state.l.length && (uniqueidx = ListCell.at(uniqueidx__state.l.elements, uniqueidx__state.i).oid_value, true); uniqueidx__state.i++) {
        if (list_member_oid(recheckIndexes, uniqueidx) && FindConflictTuple(resultRelInfo, estate, uniqueidx, remoteslot, conflictslot)) {
          const conflicttuple: ConflictTupleInfo = new ConflictTupleInfo();
          conflicttuple.slot = conflictslot[0];
          conflicttuple.indexoid = uniqueidx;
          GetTupleTransactionInfo(conflictslot[0], conflicttuple.xmin$, conflicttuple.origin$, conflicttuple.ts$);
          conflicttuples = lappend(conflicttuples, conflicttuple);
        }
      }
    }
  }
  // Report the conflict, if found
  if (conflicttuples) {
    ReportApplyConflict(estate, resultRelInfo, ERROR, list_length(conflicttuples) > 1 ? CT_MULTIPLE_UNIQUE_CONFLICTS : type, searchslot, remoteslot, conflicttuples);
  }
}

/**
 * Insert tuple represented in the slot to the relation, update the indexes,
 * and execute any constraints and per-row triggers.
 *
 * Caller is responsible for opening the indexes.
 */
export function ExecSimpleRelationInsert(resultRelInfo: ResultRelInfo, estate: EState, slot: TupleTableSlot): void {
  let skip_tuple: boolean = false;
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  // For now we support only tables.
  CheckCmdReplicaIdentity(rel, CMD_INSERT);
  // BEFORE ROW INSERT Triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_insert_before_row) {
    if (!ExecBRInsertTriggers(estate, resultRelInfo, slot)) {
      skip_tuple = true; // "do nothing"
    }
  }
  if (!skip_tuple) {
    let recheckIndexes: List = null;
    let conflictindexes: List = null;
    const conflict = [false];
    // Compute stored generated columns
    if (rel.rd_att.constr !== null && rel.rd_att.constr.has_generated_stored) {
      ExecComputeStoredGenerated(resultRelInfo, estate, slot, CMD_INSERT);
    }
    // Check the constraints of the tuple
    if (rel.rd_att.constr) {
      ExecConstraints(resultRelInfo, slot, estate);
    }
    if (rel.rd_rel.relispartition) {
      ExecPartitionCheck(resultRelInfo, slot, estate, true);
    }
    // OK, store the tuple and create index entries for it
    simple_table_tuple_insert(resultRelInfo.ri_RelationDesc, slot);
    conflictindexes = resultRelInfo.ri_onConflictArbiterIndexes;
    if (resultRelInfo.ri_NumIndices > 0) {
      let flags: number = 0;
      if (conflictindexes !== null) {
        flags = EIIT_NO_DUPE_ERROR;
      } else {
        flags = 0;
      }
      recheckIndexes = ExecInsertIndexTuples(resultRelInfo, estate, flags, slot, conflictindexes, conflict);
    }
    // Checks the conflict indexes to fetch the conflicting local row and
    // reports the conflict. We perform this check here, instead of
    // performing an additional index scan before the actual insertion and
    // reporting the conflict if any conflicting rows are found. This is
    // to avoid the overhead of executing the extra scan for each INSERT
    // operation, even when no conflict arises, which could introduce
    // significant overhead to replication, particularly in cases where
    // conflicts are rare.
    //
    // XXX OTOH, this could lead to clean-up effort for dead tuples added
    // in heap and index in case of conflicts. But as conflicts shouldn't
    // be a frequent thing so we preferred to save the performance
    // overhead of extra scan before each insertion.
    if (conflict[0]) {
      CheckAndReportConflict(resultRelInfo, estate, CT_INSERT_EXISTS, recheckIndexes, null, slot);
    }
    // AFTER ROW INSERT Triggers
    ExecARInsertTriggers(estate, resultRelInfo, slot, recheckIndexes, null);
    // XXX we should in theory pass a TransitionCaptureState object to the
    // above to capture transition tuples, but after statement triggers
    // don't actually get fired by replication yet anyway
    list_free(recheckIndexes);
  }
}

/**
 * Find the searchslot tuple and update it with data in the slot,
 * update the indexes, and execute any constraints and per-row triggers.
 *
 * Caller is responsible for opening the indexes.
 */
export function ExecSimpleRelationUpdate(resultRelInfo: ResultRelInfo, estate: EState, epqstate: EPQState, searchslot: TupleTableSlot, slot: TupleTableSlot): void {
  let skip_tuple: boolean = false;
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  const tid: ItemPointerData = searchslot.tts_tid;
  // Relations that must not be a logical replication target are rejected
  // before we get here; see CheckSubscriptionTargetRel().
  CheckCmdReplicaIdentity(rel, CMD_UPDATE);
  // BEFORE ROW UPDATE Triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_update_before_row) {
    if (!ExecBRUpdateTriggers(estate, epqstate, resultRelInfo, tid, null, slot, null, null, false)) {
      skip_tuple = true; // "do nothing"
    }
  }
  if (!skip_tuple) {
    let recheckIndexes: List = null;
    const update_indexes = [0];
    let conflictindexes: List = null;
    const conflict = [false];
    // Compute stored generated columns
    if (rel.rd_att.constr !== null && rel.rd_att.constr.has_generated_stored) {
      ExecComputeStoredGenerated(resultRelInfo, estate, slot, CMD_UPDATE);
    }
    // Check the constraints of the tuple
    if (rel.rd_att.constr) {
      ExecConstraints(resultRelInfo, slot, estate);
    }
    if (rel.rd_rel.relispartition) {
      ExecPartitionCheck(resultRelInfo, slot, estate, true);
    }
    simple_table_tuple_update(rel, tid, slot, estate.es_snapshot, update_indexes);
    conflictindexes = resultRelInfo.ri_onConflictArbiterIndexes;
    if (resultRelInfo.ri_NumIndices > 0 && update_indexes[0] !== TU_None) {
      let flags: number = EIIT_IS_UPDATE;
      if (conflictindexes !== null) {
        flags = (flags | EIIT_NO_DUPE_ERROR) >>> 0;
      }
      if (update_indexes[0] === TU_Summarizing) {
        flags = (flags | EIIT_ONLY_SUMMARIZING) >>> 0;
      }
      recheckIndexes = ExecInsertIndexTuples(resultRelInfo, estate, flags, slot, conflictindexes, conflict);
    }
    // Refer to the comments above the call to CheckAndReportConflict() in
    // ExecSimpleRelationInsert to understand why this check is done at
    // this point.
    if (conflict[0]) {
      CheckAndReportConflict(resultRelInfo, estate, CT_UPDATE_EXISTS, recheckIndexes, searchslot, slot);
    }
    // AFTER ROW UPDATE Triggers
    ExecARUpdateTriggers(estate, resultRelInfo, null, null, tid, null, slot, recheckIndexes, null, false);
    list_free(recheckIndexes);
  }
}

/**
 * Find the searchslot tuple and delete it, and execute any constraints
 * and per-row triggers.
 *
 * Caller is responsible for opening the indexes.
 */
export function ExecSimpleRelationDelete(resultRelInfo: ResultRelInfo, estate: EState, epqstate: EPQState, searchslot: TupleTableSlot): void {
  let skip_tuple: boolean = false;
  const rel: RelationData = resultRelInfo.ri_RelationDesc;
  const tid: ItemPointerData = searchslot.tts_tid;
  CheckCmdReplicaIdentity(rel, CMD_DELETE);
  // BEFORE ROW DELETE Triggers
  if (resultRelInfo.ri_TrigDesc !== null && resultRelInfo.ri_TrigDesc.trig_delete_before_row) {
    skip_tuple = !ExecBRDeleteTriggers(estate, epqstate, resultRelInfo, tid, null, null, null, null, false);
  }
  if (!skip_tuple) {
    // OK, delete the tuple
    simple_table_tuple_delete(rel, tid, estate.es_snapshot);
    // AFTER ROW DELETE Triggers
    ExecARDeleteTriggers(estate, resultRelInfo, tid, null, null, false);
  }
}

/** Check if command can be executed with current replica identity. */
export function CheckCmdReplicaIdentity(rel: RelationData, cmd: CmdType): void {
  // Skip checking the replica identity for partitioned tables, because the
  // operations are actually performed on the leaf partitions.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    return;
  }
  // We only need to do checks for UPDATE and DELETE.
  if (cmd !== CMD_UPDATE && cmd !== CMD_DELETE) {
    return;
  }
  const pubdesc = new PublicationDesc();
  // It is only safe to execute UPDATE/DELETE if the relation does not
  // publish UPDATEs or DELETEs, or all the following conditions are
  // satisfied:
  //
  // 1. All columns, referenced in the row filters from publications which
  // the relation is in, are valid - i.e. when all referenced columns are
  // part of REPLICA IDENTITY.
  //
  // 2. All columns, referenced in the column lists are valid - i.e. when
  // all columns referenced in the REPLICA IDENTITY are covered by the
  // column list.
  //
  // 3. All generated columns in REPLICA IDENTITY of the relation, are valid
  // - i.e. when all these generated columns are published.
  //
  // XXX We could optimize it by first checking whether any of the
  // publications have a row filter or column list for this relation, or if
  // the relation contains a generated column. If none of these exist and
  // the relation has replica identity then we can avoid building the
  // descriptor but as this happens only one time it doesn't seem worth the
  // additional complexity.
  RelationBuildPublicationDesc(rel, pubdesc);
  if (cmd === CMD_UPDATE && !pubdesc.rf_valid_for_update) {
    throw ereport(21, $c, 1149, 'CheckCmdReplicaIdentity')(errcode(393348), errmsg("cannot update table \"%s\"", rel.rd_rel.relname.data), errdetail("Column used in the publication WHERE expression is not part of the replica identity."));
  } else if (cmd === CMD_UPDATE && !pubdesc.cols_valid_for_update) {
    throw ereport(21, $c, 1155, 'CheckCmdReplicaIdentity')(errcode(393348), errmsg("cannot update table \"%s\"", rel.rd_rel.relname.data), errdetail("Column list used by the publication does not cover the replica identity."));
  } else if (cmd === CMD_UPDATE && !pubdesc.gencols_valid_for_update) {
    throw ereport(21, $c, 1161, 'CheckCmdReplicaIdentity')(errcode(393348), errmsg("cannot update table \"%s\"", rel.rd_rel.relname.data), errdetail("Replica identity must not contain unpublished generated columns."));
  } else if (cmd === CMD_DELETE && !pubdesc.rf_valid_for_delete) {
    throw ereport(21, $c, 1167, 'CheckCmdReplicaIdentity')(errcode(393348), errmsg("cannot delete from table \"%s\"", rel.rd_rel.relname.data), errdetail("Column used in the publication WHERE expression is not part of the replica identity."));
  } else if (cmd === CMD_DELETE && !pubdesc.cols_valid_for_delete) {
    throw ereport(21, $c, 1173, 'CheckCmdReplicaIdentity')(errcode(393348), errmsg("cannot delete from table \"%s\"", rel.rd_rel.relname.data), errdetail("Column list used by the publication does not cover the replica identity."));
  } else if (cmd === CMD_DELETE && !pubdesc.gencols_valid_for_delete) {
    throw ereport(21, $c, 1179, 'CheckCmdReplicaIdentity')(errcode(393348), errmsg("cannot delete from table \"%s\"", rel.rd_rel.relname.data), errdetail("Replica identity must not contain unpublished generated columns."));
  }
  // If relation has replica identity we are always good.
  if (RelationGetReplicaIndex(rel) !== 0) {
    return;
  }
  // REPLICA IDENTITY FULL is also good for UPDATE/DELETE.
  if (rel.rd_rel.relreplident === REPLICA_IDENTITY_FULL) {
    return;
  }
  // This is UPDATE/DELETE and there is no replica identity.
  //
  // Check if the table publishes UPDATES or DELETES.
  if (cmd === CMD_UPDATE && pubdesc.pubupdate) {
    throw ereport(21, $c, 1199, 'CheckCmdReplicaIdentity')(errcode(325), errmsg("cannot update table \"%s\" because it does not have a replica identity and publishes updates", rel.rd_rel.relname.data), errhint("To enable updating the table, set REPLICA IDENTITY using ALTER TABLE."));
  } else if (cmd === CMD_DELETE && pubdesc.pubdelete) {
    throw ereport(21, $c, 1205, 'CheckCmdReplicaIdentity')(errcode(325), errmsg("cannot delete from table \"%s\" because it does not have a replica identity and publishes deletes", rel.rd_rel.relname.data), errhint("To enable deleting from the table, set REPLICA IDENTITY using ALTER TABLE."));
  }
}

/**
 * Check that the local relation can be used as a logical replication target,
 * and that its relkind aligns with the relkind of the relation on the
 * publisher.
 *
 * The nspname and relname are only needed for error reporting.
 */
export function CheckSubscriptionTargetRel(relid: Oid, remoterelkind: number, nspname: Ptr, relname: Ptr): void {
  const localrelkind: number = get_rel_relkind(relid);
  if (localrelkind !== RELKIND_RELATION && localrelkind !== RELKIND_PARTITIONED_TABLE && localrelkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 1229, 'CheckSubscriptionTargetRel')(errcode(151027844), errmsg("cannot use relation \"%s.%s\" as logical replication target", nspname, relname), errdetail_relkind_not_supported(localrelkind));
  }
  // Some relations must never be written by an apply worker.  System
  // catalogs hold data that the server maintains for itself, and a
  // temporary relation belongs to the session that created it.  A
  // PostgreSQL publisher refuses to publish any of them, but the target
  // relation is named by the publisher, which doesn't have to be a
  // PostgreSQL server, so we can't rely on that.
  if (IsCatalogRelationOid(relid)) {
    throw ereport(21, $c, 1244, 'CheckSubscriptionTargetRel')(errcode(151027844), errmsg("cannot use relation \"%s.%s\" as logical replication target", nspname, relname), errdetail("This operation is not supported for system tables."));
  }
  // Reject temporary relations.  Accessing a temporary relation of another
  // session is rejected when its buffers are read, but that is much later
  // than here, after we have already looked at its metadata.
  if (get_rel_persistence(relid) === RELPERSISTENCE_TEMP) {
    throw ereport(21, $c, 1256, 'CheckSubscriptionTargetRel')(errcode(151027844), errmsg("cannot use relation \"%s.%s\" as logical replication target", nspname, relname), errdetail("This operation is not supported for temporary tables."));
  }
  // Allow RELKIND_RELATION and RELKIND_PARTITIONED_TABLE to be treated
  // interchangeably, but ensure that sequences (RELKIND_SEQUENCE) match
  // exactly on both publisher and subscriber.
  if (localrelkind === RELKIND_SEQUENCE && remoterelkind !== RELKIND_SEQUENCE || localrelkind !== RELKIND_SEQUENCE && remoterelkind === RELKIND_SEQUENCE) {
    throw ereport(21, $c, 1269, 'CheckSubscriptionTargetRel')(errcode(325), errmsg("relation \"%s.%s\" type mismatch: source \"%s\", target \"%s\"", nspname, relname, remoterelkind === 83 /* 'S' */ ? $("sequence") : $("table"), localrelkind === 83 /* 'S' */ ? $("sequence") : $("table")));
  }
  // translator: 3rd and 4th %s are "sequence" or "table"
}
