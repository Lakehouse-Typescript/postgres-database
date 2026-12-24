// genam.c
//   general index access method routines
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/index/genam.c
//
// NOTES
//   many of the old access method routines have been turned into
//   macros and moved to genam.h -cim 4/30/91
import { heap_copytuple } from '../common/heaptuple.ts';
import { heap_inplace_lock, heap_inplace_unlock, heap_inplace_update_and_unlock } from '../heap/heapam.ts';
import { index_beginscan, index_close, index_endscan, index_getnext_slot, index_open, index_rescan } from './indexam.ts';
import { table_slot_create } from '../table/tableam.ts';
import { TransactionIdDidCommit } from '../transam/transam.ts';
import { CheckXidAlive, IsInParallelMode, TransactionStartedDuringRecovery, set_bsysscan } from '../transam/xact.ts';
import { pg_attribute_aclcheck, pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { ReindexIsProcessingIndex } from '../../catalog/index.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple } from '../../executor/execTuples.ts';
import { BufferGetBlockNumber } from '../../storage/buffer/bufmgr.ts';
import { TransactionIdIsInProgress } from '../../storage/ipc/procarray.ts';
import { pg_get_indexdef_columns } from '../../utils/adt/ruleutils.ts';
import { getTypeOutputInfo } from '../../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { OidOutputFunctionCall } from '../../utils/fmgr/fmgr.ts';
import { GetUserId, IgnoreSystemIndexes } from '../../utils/init/miscinit.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { check_enable_rls } from '../../utils/misc/rls.ts';
import { GetCatalogSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../../utils/time/snapmgr.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexScanDescData, SysScanDescData } from '../../../include/access/relscan.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { SO_NONE, TM_IndexDelete, TM_IndexDeleteOp, TM_IndexStatus } from '../../../include/access/tableam.ts';
import { table_beginscan_strat, table_endscan, table_index_delete_tuples, table_scan_getnextslot, table_tuple_satisfies_snapshot } from '../../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { ACL_SELECT } from '../../../include/nodes/parsenodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { BufferGetPage } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerCopy } from '../../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { RLS_ENABLED } from '../../../include/utils/rls.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, elemAt, toInt16 } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import type { BufferHeapTupleTableSlot, TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

/** For error reports. */
const $c = 'genam.c';

//   general access method routines
//
//   All indexed access methods use an identical scan structure.
//   We don't know how the various AMs do locking, however, so we don't
//   do anything about that here.
//
//   The intent is that an AM implementor will define a beginscan routine
//   that calls RelationGetIndexScan, to fill in the scan, and then does
//   whatever kind of locking he wants.
//
//   At the end of a scan, the AM's endscan routine undoes the locking,
//   but does *not* call IndexScanEnd --- the higher-level index_endscan
//   routine does that.  (We can't do it in the AM because index_endscan
//   still needs to touch the IndexScanDesc after calling the AM.)
//
//   Because of this, the AM does not have a choice whether to call
//   RelationGetIndexScan or not; its beginscan routine must return an
//   object made by RelationGetIndexScan.  This is kinda ugly but not
//   worth cleaning up now.

/**
 * RelationGetIndexScan -- Create and fill an IndexScanDesc.
 *
 *   This routine creates an index scan structure and sets up initial
 *   contents for it.
 *
 *   Parameters:
 *       indexRelation -- index relation for scan.
 *       nkeys -- count of scan keys (index qual conditions).
 *       norderbys -- count of index order-by operators.
 *
 *   Returns:
 *       An initialized IndexScanDesc.
 */
export function RelationGetIndexScan(indexRelation: RelationData, nkeys: number, norderbys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  scan = new IndexScanDescData();
  scan.heapRelation = null; // may be set later
  scan.xs_heapfetch = null;
  scan.indexRelation = indexRelation;
  scan.xs_snapshot = null; // caller must initialize this
  scan.numberOfKeys = nkeys;
  scan.numberOfOrderBys = norderbys;
  // We allocate key workspace here, but it won't get filled until amrescan.
  if (nkeys > 0) {
    scan.keyData = allocObjs(ScanKeyData, nkeys);
  } else {
    scan.keyData = null;
  }
  if (norderbys > 0) {
    scan.orderByData = allocObjs(ScanKeyData, norderbys);
  } else {
    scan.orderByData = null;
  }
  scan.xs_want_itup = false; // may be set later
  // During recovery we ignore killed tuples and don't bother to kill them
  // either. We do this because the xmin on the primary node could easily be
  // later than the xmin on the standby node, so that what the primary
  // thinks is killed is supposed to be visible on standby. So for correct
  // MVCC for queries during recovery we must ignore these hints and check
  // all tuples. Do *not* set ignore_killed_tuples to true when running in a
  // transaction that was started during recovery. xactStartedInRecovery
  // should not be altered by index AMs.
  scan.kill_prior_tuple = false;
  scan.xactStartedInRecovery = TransactionStartedDuringRecovery();
  scan.ignore_killed_tuples = !scan.xactStartedInRecovery;
  scan.opaque = null;
  scan.instrument = null;
  scan.xs_itup = null;
  scan.xs_itupdesc = null;
  scan.xs_hitup = null;
  scan.xs_hitupdesc = null;
  return scan;
}

/**
 * IndexScanEnd -- End an index scan.
 *
 *   This routine just releases the storage acquired by
 *   RelationGetIndexScan().  Any AM-level resources are
 *   assumed to already have been released by the AM's
 *   endscan routine.
 *
 * Returns:
 *   None.
 */
export function IndexScanEnd(scan: IndexScanDescData): void {
  if (scan.keyData !== null) {
    pfree(scan.keyData);
  }
  if (scan.orderByData !== null) {
    pfree(scan.orderByData);
  }
  pfree(scan);
}

/**
 * BuildIndexValueDescription
 *
 * Construct a string describing the contents of an index entry, in the
 * form "(key_name, ...)=(key_value, ...)".  This is currently used
 * for building unique-constraint, exclusion-constraint error messages, and
 * logical replication conflict error messages so only key columns of the index
 * are checked and printed.
 *
 * Note that if the user does not have permissions to view all of the
 * columns involved then a NULL is returned.  Returning a partial key seems
 * unlikely to be useful and we have no way to know which of the columns the
 * user provided (unlike in ExecBuildSlotValueDescription).
 *
 * The passed-in values/nulls arrays are the "raw" input to the index AM,
 * e.g. results of FormIndexDatum --- this is not necessarily what is stored
 * in the index, but it's what the user perceives to be stored.
 *
 * Note: if you change anything here, check whether
 * ExecBuildSlotPartitionKeyDescription() in execMain.c needs a similar
 * change.
 */
export function BuildIndexValueDescription(indexRelation: RelationData, values: Arr<Datum>, isnull: Arr<boolean>): Ptr {
  let idxrec: FormData_pg_index = null;
  let indnkeyatts: number = 0;
  let i: number = 0;
  let keyno: number = 0;
  const indexrelid: Oid = indexRelation.rd_id;
  let indrelid: Oid = 0;
  let aclresult: AclResult = 0;
  indnkeyatts = indexRelation.rd_index.indnkeyatts;
  // Check permissions- if the user does not have access to view all of the
  // key columns then return NULL to avoid leaking data.
  //
  // First check if RLS is enabled for the relation.  If so, return NULL to
  // avoid leaking data.
  //
  // Next we need to check table-level SELECT access and then, if there is
  // no access there, check column-level permissions.
  idxrec = indexRelation.rd_index;
  indrelid = idxrec.indrelid;
  // RLS check- if RLS is enabled then we don't return anything.
  if (check_enable_rls(indrelid, InvalidOid, true) === RLS_ENABLED) {
    return null;
  }
  // Table-level SELECT is enough, if the user has it
  aclresult = pg_class_aclcheck(indrelid, GetUserId(), 2n);
  if (aclresult !== ACLCHECK_OK) {
    // No table-level access, so step through the columns in the index and
    // make sure the user has SELECT rights on all of them.
    for (keyno = 0; keyno < indnkeyatts; keyno++) {
      const attnum: AttrNumber = idxrec.indkey.values$at(keyno);
      // Note that if attnum == InvalidAttrNumber, then this is an index
      // based on an expression and we return no detail rather than try
      // to figure out what column(s) the expression includes and if the
      // user has SELECT rights on them.
      if (attnum === InvalidAttrNumber || pg_attribute_aclcheck(indrelid, attnum, GetUserId(), 2n) !== ACLCHECK_OK) {
        // No access, so clean up and return
        return null;
      }
    }
  }
  const buf = new StringInfoData();
  initStringInfo(buf);
  appendStringInfo(buf, "(%s)=(", pg_get_indexdef_columns(indexrelid, true));
  for (i = 0; i < indnkeyatts; i++) {
    let val: Ptr = null;
    if (isnull[i]) {
      val = $("null");
    } else {
      const foutoid = [0];
      const typisvarlena = [false];
      // The provided data is not necessarily of the type stored in the
      // index; rather it is of the index opclass's input type. So look
      // at rd_opcintype not the index tupdesc.
      //
      // Note: this is a bit shaky for opclasses that have pseudotype
      // input types such as ANYARRAY or RECORD.  Currently, the
      // typoutput functions associated with the pseudotypes will work
      // okay, but we might have to try harder in future.
      getTypeOutputInfo(indexRelation.rd_opcintype[i], foutoid, typisvarlena);
      val = OidOutputFunctionCall(foutoid[0], values[i]);
    }
    if (i > 0) {
      appendStringInfoString(buf, $(", "));
    }
    appendStringInfoString(buf, val);
  }
  appendStringInfoChar(buf, 41 /* ')' */);
  return buf.data;
}

/**
 * Get the snapshotConflictHorizon from the table entries pointed to by the
 * index tuples being deleted using an AM-generic approach.
 *
 * This is a table_index_delete_tuples() shim used by index AMs that only need
 * to consult the tableam to get a snapshotConflictHorizon value, and only
 * expect to delete index tuples that are already known deletable (typically
 * due to having LP_DEAD bits set).  When a snapshotConflictHorizon value
 * isn't needed in index AM's deletion WAL record, it is safe for it to skip
 * calling here entirely.
 *
 * We assume that caller index AM uses the standard IndexTuple representation,
 * with table TIDs stored in the t_tid field.  We also expect (and assert)
 * that the line pointers on page for 'itemnos' offsets are already marked
 * LP_DEAD.
 */
export function index_compute_xid_horizon_for_tuples(irel: RelationData, hrel: RelationData, ibuf: Buffer, itemnos: Arr<OffsetNumber>, nitems: number): TransactionId {
  let snapshotConflictHorizon: TransactionId = InvalidTransactionId;
  const ipage: Ptr = BufferGetPage(ibuf);
  let itup: IndexTupleData = null;
  const delstate = new TM_IndexDeleteOp();
  delstate.irel = irel;
  delstate.iblknum = BufferGetBlockNumber(ibuf);
  delstate.bottomup = false;
  delstate.bottomupfreespace = 0;
  delstate.ndeltids = 0;
  delstate.deltids = allocObjs(TM_IndexDelete, nitems);
  delstate.status = allocObjs(TM_IndexStatus, nitems);
  // identify what the index tuples about to be deleted point to
  for (let i: number = 0; i < nitems; i++) {
    const offnum: OffsetNumber = itemnos[i];
    let iitemid: ItemIdData = null;
    iitemid = PageGetItemId(ipage, offnum);
    itup = IndexTupleData.of(PageGetItem(ipage, iitemid));
    ItemPointerCopy(itup, TM_IndexDelete.at(delstate.deltids, i).tid);
    TM_IndexDelete.at(delstate.deltids, i).id = toInt16(delstate.ndeltids);
    TM_IndexStatus.at(delstate.status, i).idxoffnum = offnum;
    TM_IndexStatus.at(delstate.status, i).knowndeletable = true; // LP_DEAD-marked
    TM_IndexStatus.at(delstate.status, i).promising = false; // unused
    TM_IndexStatus.at(delstate.status, i).freespace = 0; // unused
    delstate.ndeltids++;
  }
  // determine the actual xid horizon
  snapshotConflictHorizon = table_index_delete_tuples(hrel, delstate);
  // assert tableam agrees that all items are deletable
  pfree(delstate.deltids);
  pfree(delstate.status);
  return snapshotConflictHorizon;
}

//   heap-or-index-scan access to system catalogs
//
//   These functions support system catalog accesses that normally use
//   an index but need to be capable of being switched to heap scans
//   if the system indexes are unavailable.
//
//   The specified scan keys must be compatible with the named index.
//   Generally this means that they must constrain either all columns
//   of the index, or the first K columns of an N-column index.
//
//   These routines could work with non-system tables, actually,
//   but they're only useful when there is a known index to use with
//   the given scan keys; so in practice they're only good for
//   predetermined types of scans of system catalogs.

/**
 * systable_beginscan --- set up for heap-or-index scan
 *
 * rel: catalog to scan, already opened and suitably locked
 * indexId: OID of index to conditionally use
 * indexOK: if false, forces a heap scan (see notes below)
 * snapshot: time qual to use (NULL for a recent catalog snapshot)
 * nkeys, key: scan keys
 *
 * The attribute numbers in the scan key should be set for the heap case.
 * If we choose to index, we convert them to 1..n to reference the index
 * columns.  Note this means there must be one scankey qualification per
 * index column!  This is checked by the Asserts in the normal, index-using
 * case, but won't be checked if the heapscan path is taken.
 *
 * The routine checks the normal cases for whether an indexscan is safe,
 * but caller can make additional checks and pass indexOK=false if needed.
 * In standard case indexOK can simply be constant TRUE.
 */
export function systable_beginscan(heapRelation: RelationData, indexId: Oid, indexOK: boolean, snapshot: SnapshotData, nkeys: number, key: ScanKeyData): SysScanDescData {
  let sysscan: SysScanDescData = null;
  let irel: RelationData = null;
  if (indexOK && !IgnoreSystemIndexes && !ReindexIsProcessingIndex(indexId)) {
    irel = index_open(indexId, AccessShareLock);
  } else {
    irel = null;
  }
  sysscan = new SysScanDescData();
  sysscan.heap_rel = heapRelation;
  sysscan.irel = irel;
  sysscan.slot = table_slot_create(heapRelation, null);
  if (snapshot === null) {
    const relid: Oid = heapRelation.rd_id;
    snapshot = RegisterSnapshot(GetCatalogSnapshot(relid));
    sysscan.snapshot = snapshot;
  } else {
    // Caller is responsible for any snapshot.
    sysscan.snapshot = null;
  }
  // If CheckXidAlive is set then set a flag to indicate that system table
  // scan is in-progress.  See detailed comments in xact.c where these
  // variables are declared.
  if (CheckXidAlive !== 0) {
    set_bsysscan(true);
  }
  if (irel) {
    let i: number = 0;
    let idxkey: ScanKeyData = null;
    idxkey = allocObjs(ScanKeyData, nkeys);
    // Convert attribute numbers to be index column numbers.
    for (i = 0; i < nkeys; i++) {
      let j: number = 0;
      (ScanKeyData.at(idxkey, i)).$set(ScanKeyData.at(key, i));
      for (j = 0; j < irel.rd_index.indnatts; j++) {
        if (ScanKeyData.at(key, i).sk_attno === irel.rd_index.indkey.values$at(j)) {
          ScanKeyData.at(idxkey, i).sk_attno = toInt16(j + 1);
          break;
        }
      }
      if (j === irel.rd_index.indnatts) {
        throw elog(21, $c, 454, 'systable_beginscan')("column is not in index");
      }
    }
    sysscan.iscan = index_beginscan(heapRelation, irel, snapshot, null, nkeys, 0, SO_NONE);
    index_rescan(sysscan.iscan, idxkey, nkeys, null, 0);
    sysscan.scan = null;
    pfree(idxkey);
  } else {
    // We disallow synchronized scans when forced to use a heapscan on a
    // catalog.  In most cases the desired rows are near the front, so
    // that the unpredictable start point of a syncscan is a serious
    // disadvantage; and there are no compensating advantages, because
    // it's unlikely that such scans will occur in parallel.
    sysscan.scan = table_beginscan_strat(heapRelation, snapshot, nkeys, key, true, false);
    sysscan.iscan = null;
  }
  return sysscan;
}

/**
 * HandleConcurrentAbort - Handle concurrent abort of the CheckXidAlive.
 *
 * Error out, if CheckXidAlive is aborted. We can't directly use
 * TransactionIdDidAbort as after crash such transaction might not have been
 * marked as aborted.  See detailed comments in xact.c where the variable
 * is declared.
 */
export function HandleConcurrentAbort(): void {
  if (CheckXidAlive !== 0 && !TransactionIdIsInProgress(CheckXidAlive) && !TransactionIdDidCommit(CheckXidAlive)) {
    throw ereport(21, $c, 497, 'HandleConcurrentAbort')(errcode(4), errmsg("transaction aborted during system catalog scan"));
  }
}

/**
 * systable_getnext --- get next tuple in a heap-or-index scan
 *
 * Returns NULL if no more tuples available.
 *
 * Note that returned tuple is a reference to data in a disk buffer;
 * it must not be modified, and should be presumed inaccessible after
 * next getnext() or endscan() call.
 *
 * XXX: It'd probably make sense to offer a slot based interface, at least
 * optionally.
 */
export function systable_getnext(sysscan: SysScanDescData): HeapTupleData {
  let htup: HeapTupleData = null;
  if (sysscan.irel) {
    if (index_getnext_slot(sysscan.iscan, ForwardScanDirection, sysscan.slot)) {
      const shouldFree = [false];
      htup = ExecFetchSlotHeapTuple(sysscan.slot, false, shouldFree);
      // We currently don't need to support lossy index operators for
      // any system catalog scan.  It could be done here, using the scan
      // keys to drive the operator calls, if we arranged to save the
      // heap attnums during systable_beginscan(); this is practical
      // because we still wouldn't need to support indexes on
      // expressions.
      if (sysscan.iscan.xs_recheck) {
        throw elog(21, $c, 537, 'systable_getnext')("system catalog scans with lossy index conditions are not implemented");
      }
    }
  } else {
    if (table_scan_getnextslot(sysscan.scan, ForwardScanDirection, sysscan.slot)) {
      const shouldFree = [false];
      htup = ExecFetchSlotHeapTuple(sysscan.slot, false, shouldFree);
    }
  }
  // Handle the concurrent abort while fetching the catalog tuple during
  // logical streaming of a transaction.
  HandleConcurrentAbort();
  return htup;
}

/**
 * systable_recheck_tuple --- recheck visibility of most-recently-fetched tuple
 *
 * In particular, determine if this tuple would be visible to a catalog scan
 * that started now.  We don't handle the case of a non-MVCC scan snapshot,
 * because no caller needs that yet.
 *
 * This is useful to test whether an object was deleted while we waited to
 * acquire lock on it.
 *
 * Note: we don't actually *need* the tuple to be passed in, but it's a
 * good crosscheck that the caller is interested in the right tuple.
 */
export function systable_recheck_tuple(sysscan: SysScanDescData, tup: HeapTupleData): boolean {
  let freshsnap: SnapshotData = null;
  let result: boolean = false;
  freshsnap = GetCatalogSnapshot(sysscan.heap_rel.rd_id);
  freshsnap = RegisterSnapshot(freshsnap);
  result = table_tuple_satisfies_snapshot(sysscan.heap_rel, sysscan.slot, freshsnap);
  UnregisterSnapshot(freshsnap);
  // Handle the concurrent abort while fetching the catalog tuple during
  // logical streaming of a transaction.
  HandleConcurrentAbort();
  return result;
}

/**
 * systable_endscan --- close scan, release resources
 *
 * Note that it's still up to the caller to close the heap relation.
 */
export function systable_endscan(sysscan: SysScanDescData): void {
  if (sysscan.slot) {
    ExecDropSingleTupleTableSlot(sysscan.slot);
    sysscan.slot = null;
  }
  if (sysscan.irel) {
    index_endscan(sysscan.iscan);
    index_close(sysscan.irel, AccessShareLock);
  } else {
    table_endscan(sysscan.scan);
  }
  if (sysscan.snapshot) {
    UnregisterSnapshot(sysscan.snapshot);
  }
  // Reset the bsysscan flag at the end of the systable scan.  See detailed
  // comments in xact.c where these variables are declared.
  if (CheckXidAlive !== 0) {
    set_bsysscan(false);
  }
  pfree(sysscan);
}

/**
 * systable_beginscan_ordered --- set up for ordered catalog scan
 *
 * These routines have essentially the same API as systable_beginscan etc,
 * except that they guarantee to return multiple matching tuples in
 * index order.  Also, for largely historical reasons, the index to use
 * is opened and locked by the caller, not here.
 *
 * Currently we do not support non-index-based scans here.  (In principle
 * we could do a heapscan and sort, but the uses are in places that
 * probably don't need to still work with corrupted catalog indexes.)
 * For the moment, therefore, these functions are merely the thinest of
 * wrappers around index_beginscan/index_getnext_slot.  The main reason for
 * their existence is to centralize possible future support of lossy operators
 * in catalog scans.
 */
export function systable_beginscan_ordered(heapRelation: RelationData, indexRelation: RelationData, snapshot: SnapshotData, nkeys: number, key: ScanKeyData): SysScanDescData {
  let sysscan: SysScanDescData = null;
  let i: number = 0;
  let idxkey: ScanKeyData = null;
  // REINDEX can probably be a hard error here ...
  if (ReindexIsProcessingIndex(indexRelation.rd_id)) {
    throw ereport(21, $c, 662, 'systable_beginscan_ordered')(errcode(1088), errmsg("cannot access index \"%s\" while it is being reindexed", indexRelation.rd_rel.relname.data));
  }
  // ... but we only throw a warning about violating IgnoreSystemIndexes
  if (IgnoreSystemIndexes) {
    elog(19, $c, 668, 'systable_beginscan_ordered')?.("using index \"%s\" despite IgnoreSystemIndexes", indexRelation.rd_rel.relname.data);
  }
  sysscan = new SysScanDescData();
  sysscan.heap_rel = heapRelation;
  sysscan.irel = indexRelation;
  sysscan.slot = table_slot_create(heapRelation, null);
  if (snapshot === null) {
    const relid: Oid = heapRelation.rd_id;
    snapshot = RegisterSnapshot(GetCatalogSnapshot(relid));
    sysscan.snapshot = snapshot;
  } else {
    // Caller is responsible for any snapshot.
    sysscan.snapshot = null;
  }
  idxkey = allocObjs(ScanKeyData, nkeys);
  // Convert attribute numbers to be index column numbers.
  for (i = 0; i < nkeys; i++) {
    let j: number = 0;
    (ScanKeyData.at(idxkey, i)).$set(ScanKeyData.at(key, i));
    for (j = 0; j < indexRelation.rd_index.indnatts; j++) {
      if (ScanKeyData.at(key, i).sk_attno === indexRelation.rd_index.indkey.values$at(j)) {
        ScanKeyData.at(idxkey, i).sk_attno = toInt16(j + 1);
        break;
      }
    }
    if (j === indexRelation.rd_index.indnatts) {
      throw elog(21, $c, 708, 'systable_beginscan_ordered')("column is not in index");
    }
  }
  // If CheckXidAlive is set then set a flag to indicate that system table
  // scan is in-progress.  See detailed comments in xact.c where these
  // variables are declared.
  if (CheckXidAlive !== 0) {
    set_bsysscan(true);
  }
  sysscan.iscan = index_beginscan(heapRelation, indexRelation, snapshot, null, nkeys, 0, SO_NONE);
  index_rescan(sysscan.iscan, idxkey, nkeys, null, 0);
  sysscan.scan = null;
  pfree(idxkey);
  return sysscan;
}

/** systable_getnext_ordered --- get next tuple in an ordered catalog scan */
export function systable_getnext_ordered(sysscan: SysScanDescData, direction: ScanDirection): HeapTupleData {
  let htup: HeapTupleData = null;
  if (index_getnext_slot(sysscan.iscan, direction, sysscan.slot)) {
    htup = ExecFetchSlotHeapTuple(sysscan.slot, false, null);
  }
  // See notes in systable_getnext
  if (htup !== null && sysscan.iscan.xs_recheck) {
    throw elog(21, $c, 744, 'systable_getnext_ordered')("system catalog scans with lossy index conditions are not implemented");
  }
  // Handle the concurrent abort while fetching the catalog tuple during
  // logical streaming of a transaction.
  HandleConcurrentAbort();
  return htup;
}

/** systable_endscan_ordered --- close scan, release resources */
export function systable_endscan_ordered(sysscan: SysScanDescData): void {
  if (sysscan.slot) {
    ExecDropSingleTupleTableSlot(sysscan.slot);
    sysscan.slot = null;
  }
  index_endscan(sysscan.iscan);
  if (sysscan.snapshot) {
    UnregisterSnapshot(sysscan.snapshot);
  }
  // Reset the bsysscan flag at the end of the systable scan.  See detailed
  // comments in xact.c where these variables are declared.
  if (CheckXidAlive !== 0) {
    set_bsysscan(false);
  }
  pfree(sysscan);
}

/**
 * systable_inplace_update_begin --- update a row "in place" (overwrite it)
 *
 * Overwriting violates both MVCC and transactional safety, so the uses of
 * this function in Postgres are extremely limited.  This makes no effort to
 * support updating cache key columns or other indexed columns.  Nonetheless
 * we find some places to use it.  See README.tuplock section "Locking to
 * write inplace-updated tables" and later sections for expectations of
 * readers and writers of a table that gets inplace updates.  Standard flow:
 *
 * ... [any slow preparation not requiring oldtup] ...
 * systable_inplace_update_begin([...], &tup, &inplace_state);
 * if (!HeapTupleIsValid(tup))
 * elog(ERROR, [...]);
 * ... [buffer is exclusive-locked; mutate "tup"] ...
 * if (dirty)
 * systable_inplace_update_finish(inplace_state, tup);
 * else
 * systable_inplace_update_cancel(inplace_state);
 *
 * The first several params duplicate the systable_beginscan() param list.
 * "oldtupcopy" is an output parameter, assigned NULL if the key ceases to
 * find a live tuple.  (In PROC_IN_VACUUM, that is a low-probability transient
 * condition.)  If "oldtupcopy" gets non-NULL, you must pass output parameter
 * "state" to systable_inplace_update_finish() or
 * systable_inplace_update_cancel().
 */
export function systable_inplace_update_begin(relation: RelationData, indexId: Oid, indexOK: boolean, snapshot: SnapshotData, nkeys: number, key: ScanKeyData, oldtupcopy: Arr<HeapTupleData>, state_: Arr<any>): void {
  let retries: number = 0;
  let scan: SysScanDescData = null;
  let oldtup: HeapTupleData = null;
  let bslot: BufferHeapTupleTableSlot = null;
  // For now, we don't allow parallel updates.  Unlike a regular update,
  // this should never create a combo CID, so it might be possible to relax
  // this restriction, but not without more thought and testing.  It's not
  // clear that it would be useful, anyway.
  if (IsInParallelMode()) {
    throw ereport(21, $c, 830, 'systable_inplace_update_begin')(errcode(322), errmsg("cannot update tuples during a parallel operation"));
  }
  // Accept a snapshot argument, for symmetry, but this function advances
  // its snapshot as needed to reach the tail of the updated tuple chain.
  // Loop for an exclusive-locked buffer of a non-updated tuple.
  do {
    let slot: TupleTableSlot = null;
    CHECK_FOR_INTERRUPTS();
    // Processes issuing heap_update (e.g. GRANT) at maximum speed could
    // drive us to this error.  A hostile table owner has stronger ways to
    // damage their own table, so that's minor.
    if (retries++ > 10000) {
      throw elog(21, $c, 855, 'systable_inplace_update_begin')("giving up after too many tries to overwrite row");
    }
    if (testing) {
      InjectionPointRun($("inplace-before-pin"), null);
    }
    scan = systable_beginscan(relation, indexId, indexOK, snapshot, nkeys, key);
    oldtup = systable_getnext(scan);
    if (oldtup === null) {
      systable_endscan(scan);
      oldtupcopy[0] = null;
      return;
    }
    slot = scan.slot;
    bslot = slot as any as BufferHeapTupleTableSlot;
  } while (!heap_inplace_lock(scan.heap_rel, bslot.tuple, bslot.buffer, systable_endscan as any, scan));
  oldtupcopy[0] = heap_copytuple(oldtup);
  state_[0] = scan;
}

/**
 * systable_inplace_update_finish --- second phase of inplace update
 *
 * The tuple cannot change size, and therefore its header fields and null
 * bitmap (if any) don't change either.
 */
export function systable_inplace_update_finish(state_: any, tuple: HeapTupleData): void {
  const scan: SysScanDescData = state_;
  const relation: RelationData = scan.heap_rel;
  const slot: TupleTableSlot = scan.slot;
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  const oldtup: HeapTupleData = bslot.tuple;
  const buffer: Buffer = bslot.buffer;
  heap_inplace_update_and_unlock(relation, oldtup, tuple, buffer);
  systable_endscan(scan);
}

/**
 * systable_inplace_update_cancel --- abandon inplace update
 *
 * This is an alternative to making a no-op update.
 */
export function systable_inplace_update_cancel(state_: any): void {
  const scan: SysScanDescData = state_;
  const relation: RelationData = scan.heap_rel;
  const slot: TupleTableSlot = scan.slot;
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  const oldtup: HeapTupleData = bslot.tuple;
  const buffer: Buffer = bslot.buffer;
  heap_inplace_unlock(relation, oldtup, buffer);
  systable_endscan(scan);
}
