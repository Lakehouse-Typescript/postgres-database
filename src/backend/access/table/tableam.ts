// tableam.c
//   Table access method routines too big to be inline functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/table/tableam.c
//
// NOTES
//   Note that most functions in here are documented in tableam.h, rather than
//   here. That's because there's a lot of inline functions in tableam.h and
//   it'd be harder to understand if one constantly had to switch between files.
import { ss_get_location, ss_report_location } from '../common/syncscan.ts';
import { GetCurrentCommandId } from '../transam/xact.ts';
import { ExecDropSingleTupleTableSlot, MakeSingleTupleTableSlot, TTSOpsHeapTuple, TTSOpsVirtual } from '../../executor/execTuples.ts';
import { lappend } from '../../nodes/list.ts';
import { clamp_row_est } from '../../optimizer/path/costsize.ts';
import { get_rel_data_width } from '../../optimizer/util/plancat.ts';
import { RelationGetNumberOfBlocksInFork } from '../../storage/buffer/bufmgr.ts';
import { smgrnblocks } from '../../storage/smgr/smgr.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { NBuffers } from '../../utils/init/globals.ts';
import { add_size } from '../../utils/mmgr/mcxt.ts';
import { EstimateSnapshotSpace, GetCatalogSnapshot, RegisterSnapshot, RestoreSnapshot, SerializeSnapshot, SnapshotAnyData } from '../../utils/time/snapmgr.ts';
import { ParallelBlockTableScanDescData, ParallelBlockTableScanWorkerData } from '../../../include/access/relscan.ts';
import { SO_ALLOW_PAGEMODE, SO_ALLOW_STRAT, SO_ALLOW_SYNC, SO_NONE, SO_TEMP_SNAPSHOT, SO_TYPE_SEQSCAN, SO_TYPE_TIDRANGESCAN, TM_Deleted, TM_FailureData, TM_Ok, TM_SelfModified, TM_Updated } from '../../../include/access/tableam.ts';
import { table_beginscan_common, table_index_fetch_begin, table_index_fetch_end, table_index_fetch_tuple, table_tuple_delete, table_tuple_insert, table_tuple_update } from '../../../include/access/tableam.inline.ts';
import { RELKIND_FOREIGN_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { InvalidForkNumber, MAIN_FORKNUM, MAX_FORKNUM } from '../../../include/common/relpath.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { pg_nextpower2_32 } from '../../../include/port/pg_bitutils.inline.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck } from '../../../include/storage/itemptr.inline.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { SNAPSHOT_MVCC } from '../../../include/utils/snapshot.ts';
import { pg_atomic_fetch_add_u64, pg_atomic_init_u64, pg_atomic_write_u64 } from '../../../runtime/atomics.ts';
import { $, Arr, Ptr, refAt, setPlain, sizeof } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { rint } from '../../../runtime/libc.ts';
import { SpinLockInit, spinOff, spinOn } from '../../../runtime/process.ts';
import { giveSlot, takeSlot } from '../../../runtime/slots.ts';
import type { IndexFetchTableData, ParallelTableScanDescData, TableScanDescData } from '../../../include/access/relscan.ts';
import type { ScanKeyData } from '../../../include/access/skey.ts';
import type { TM_Result, TU_UpdateIndexes, TableAmRoutine } from '../../../include/access/tableam.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { TupleTableSlot, TupleTableSlotOps } from '../../../include/executor/tuptable.ts';
import type { LockTupleMode } from '../../../include/nodes/lockoptions.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export const PARALLEL_SEQSCAN_RAMPDOWN_CHUNKS = 64;

/** For error reports. */
const $c = 'tableam.c';

// Constants to control the behavior of block allocation to parallel workers
// during a parallel seqscan.  Technically these values do not need to be
// powers of 2, but having them as powers of 2 makes the math more optimal
// and makes the ramp-down stepping more even.
// The number of I/O chunks we try to break a parallel seqscan down into
// Ramp down size of allocations when we've only this number of chunks left
// Cap the size of parallel I/O chunks to this number of blocks
// GUC variables
export let default_table_access_method: Ptr = $("heap");
export function set_default_table_access_method(v: Ptr): Ptr { return (default_table_access_method = v); }

export let synchronize_seqscans: boolean = true;
export function set_synchronize_seqscans(v: boolean): boolean { return (synchronize_seqscans = v); }

/** Slot functions. */
export function table_slot_callbacks(relation: RelationData): TupleTableSlotOps {
  let tts_cb: TupleTableSlotOps = null;
  if (relation.rd_tableam) {
    tts_cb = relation.rd_tableam.slot_callbacks(relation);
  } else if (relation.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    // Historically FDWs expect to store heap tuples in slots. Continue
    // handing them one, to make it less painful to adapt FDWs to new
    // versions. The cost of a heap slot over a virtual slot is pretty
    // small.
    tts_cb = TTSOpsHeapTuple;
  } else {
    // These need to be supported, as some parts of the code (like COPY)
    // need to create slots for such relations too. It seems better to
    // centralize the knowledge that a heap slot is the right thing in
    // that case here.
    tts_cb = TTSOpsVirtual;
  }
  return tts_cb;
}

export function table_slot_create(relation: RelationData, reglist: Arr<List>): TupleTableSlot {
  let tts_cb: TupleTableSlotOps = null;
  let slot: TupleTableSlot = null;
  tts_cb = table_slot_callbacks(relation);
  slot = MakeSingleTupleTableSlot(relation.rd_att, tts_cb);
  if (reglist) {
    reglist[0] = lappend(reglist[0], slot);
  }
  return slot;
}

/** Table scan functions. */
export function table_beginscan_catalog(relation: RelationData, nkeys: number, key: ScanKeyData): TableScanDescData {
  const flags: number = SO_TYPE_SEQSCAN | SO_ALLOW_STRAT | SO_ALLOW_SYNC | SO_ALLOW_PAGEMODE | SO_TEMP_SNAPSHOT;
  const relid: Oid = relation.rd_id;
  const snapshot: SnapshotData = RegisterSnapshot(GetCatalogSnapshot(relid));
  return table_beginscan_common(relation, snapshot, nkeys, key, null, flags, SO_NONE);
}

/** Parallel table scan related functions. */
export function table_parallelscan_estimate(rel: RelationData, snapshot: SnapshotData): number {
  let sz: number = 0;
  if (snapshot.snapshot_type === SNAPSHOT_MVCC) {
    sz = add_size(sz, EstimateSnapshotSpace(snapshot));
  } else {
  }
  sz = add_size(sz, rel.rd_tableam.parallelscan_estimate(rel));
  return sz;
}

export function table_parallelscan_initialize(rel: RelationData, pscan: ParallelTableScanDescData, snapshot: SnapshotData): void {
  const snapshot_off: number = rel.rd_tableam.parallelscan_initialize(rel, pscan);
  pscan.phs_snapshot_off = snapshot_off;
  if (snapshot.snapshot_type === SNAPSHOT_MVCC) {
    SerializeSnapshot(snapshot, pscan.$add(pscan.phs_snapshot_off));
    pscan.phs_snapshot_any = false;
  } else {
    pscan.phs_snapshot_any = true;
  }
}

export function table_beginscan_parallel(relation: RelationData, pscan: ParallelTableScanDescData, flags: number): TableScanDescData {
  let snapshot: SnapshotData = null;
  let internal_flags: number = SO_TYPE_SEQSCAN | SO_ALLOW_STRAT | SO_ALLOW_SYNC | SO_ALLOW_PAGEMODE;
  if (!pscan.phs_snapshot_any) {
    // Snapshot was serialized -- restore it
    snapshot = RestoreSnapshot(pscan.$add(pscan.phs_snapshot_off));
    RegisterSnapshot(snapshot);
    internal_flags = (internal_flags | SO_TEMP_SNAPSHOT) >>> 0;
  } else {
    // SnapshotAny passed by caller (not serialized)
    snapshot = SnapshotAnyData;
  }
  return table_beginscan_common(relation, snapshot, 0, null, pscan, internal_flags, flags);
}

export function table_beginscan_parallel_tidrange(relation: RelationData, pscan: ParallelTableScanDescData, flags: number): TableScanDescData {
  let snapshot: SnapshotData = null;
  let sscan: TableScanDescData = null;
  let internal_flags: number = SO_TYPE_TIDRANGESCAN | SO_ALLOW_PAGEMODE;
  // disable syncscan in parallel tid range scan.
  pscan.phs_syncscan = false;
  if (!pscan.phs_snapshot_any) {
    // Snapshot was serialized -- restore it
    snapshot = RestoreSnapshot(pscan.$add(pscan.phs_snapshot_off));
    RegisterSnapshot(snapshot);
    internal_flags = (internal_flags | SO_TEMP_SNAPSHOT) >>> 0;
  } else {
    // SnapshotAny passed by caller (not serialized)
    snapshot = SnapshotAnyData;
  }
  sscan = table_beginscan_common(relation, snapshot, 0, null, pscan, internal_flags, flags);
  return sscan;
}

// Index scan related functions.

/**
 * To perform that check simply start an index scan, create the necessary
 * slot, do the heap lookup, and shut everything down again. This could be
 * optimized, but is unlikely to matter from a performance POV. If there
 * frequently are live index pointers also matching a unique index key, the
 * CPU overhead of this routine is unlikely to matter.
 *
 * Note that *tid may be modified when we return true if the AM supports
 * storing multiple row versions reachable via a single index entry (like
 * heap's HOT).
 */
export function table_index_fetch_tuple_check(rel: RelationData, tid: ItemPointerData, snapshot: SnapshotData, all_dead: Arr<boolean>): boolean {
  const slot = takeSlot(rel), call_again = [false], scan = table_index_fetch_begin(rel, SO_NONE);
  const found = table_index_fetch_tuple(scan, tid, snapshot, slot, call_again, all_dead);
  table_index_fetch_end(scan);
  giveSlot(rel, slot);
  return found;
}

/** Functions for non-modifying operations on individual tuples */
export function table_tuple_get_latest_tid(scan: TableScanDescData, tid: ItemPointerData): void {
  const rel: RelationData = scan.rs_rd;
  const tableam: TableAmRoutine = rel.rd_tableam;
  // Since this can be called with user-supplied TID, don't trust the input
  // too much.
  if (!tableam.tuple_tid_valid(scan, tid)) {
    throw ereport(21, $c, 279, 'table_tuple_get_latest_tid')(errcode(50856066), errmsg("tid (%u, %u) is not valid for relation \"%s\"", ItemPointerGetBlockNumberNoCheck(tid), ItemPointerGetOffsetNumberNoCheck(tid), rel.rd_rel.relname.data));
  }
  tableam.tuple_get_latest_tid(scan, tid);
}

// Functions to make modifications a bit simpler.

/**
 * simple_table_tuple_insert - insert a tuple
 *
 * Currently, this routine differs from table_tuple_insert only in supplying a
 * default command ID and not allowing access to the speedup options.
 */
export function simple_table_tuple_insert(rel: RelationData, slot: TupleTableSlot): void {
  table_tuple_insert(rel, slot, GetCurrentCommandId(true), 0, null);
}

/**
 * simple_table_tuple_delete - delete a tuple
 *
 * This routine may be used to delete a tuple when concurrent updates of
 * the target tuple are not expected (for example, because we have a lock
 * on the relation associated with the tuple).  Any failure is reported
 * via ereport().
 */
export function simple_table_tuple_delete(rel: RelationData, tid: ItemPointerData, snapshot: SnapshotData): void {
  let result: TM_Result = 0;
  const tmfd = new TM_FailureData();
  result = table_tuple_delete(rel, tid, GetCurrentCommandId(true), 0, snapshot, null, true, tmfd);
  // wait for commit
  switch (result) {
    case TM_SelfModified:
      // Tuple was already updated in current command?
      throw elog(21, $c, 331, 'simple_table_tuple_delete')("tuple already updated by self");
      break;
    case TM_Ok:
      // done successfully
      break;
    case TM_Updated:
      throw elog(21, $c, 339, 'simple_table_tuple_delete')("tuple concurrently updated");
      break;
    case TM_Deleted:
      throw elog(21, $c, 343, 'simple_table_tuple_delete')("tuple concurrently deleted");
      break;
    default:
      throw elog(21, $c, 347, 'simple_table_tuple_delete')("unrecognized table_tuple_delete status: %u", result);
      break;
  }
}

/**
 * simple_table_tuple_update - replace a tuple
 *
 * This routine may be used to update a tuple when concurrent updates of
 * the target tuple are not expected (for example, because we have a lock
 * on the relation associated with the tuple).  Any failure is reported
 * via ereport().
 */
export function simple_table_tuple_update(rel: RelationData, otid: ItemPointerData, slot: TupleTableSlot, snapshot: SnapshotData, update_indexes: Arr<TU_UpdateIndexes>): void {
  let result: TM_Result = 0;
  const lockmode = [0];
  const tmfd = new TM_FailureData();
  result = table_tuple_update(rel, otid, slot, GetCurrentCommandId(true), 0, snapshot, null, true, tmfd, lockmode, update_indexes);
  // wait for commit
  switch (result) {
    case TM_SelfModified:
      // Tuple was already updated in current command?
      throw elog(21, $c, 380, 'simple_table_tuple_update')("tuple already updated by self");
      break;
    case TM_Ok:
      // done successfully
      break;
    case TM_Updated:
      throw elog(21, $c, 388, 'simple_table_tuple_update')("tuple concurrently updated");
      break;
    case TM_Deleted:
      throw elog(21, $c, 392, 'simple_table_tuple_update')("tuple concurrently deleted");
      break;
    default:
      throw elog(21, $c, 396, 'simple_table_tuple_update')("unrecognized table_tuple_update status: %u", result);
      break;
  }
}

/** Helper functions to implement parallel scans for block oriented AMs. */
export function table_block_parallelscan_estimate(rel: RelationData): number {
  return sizeof(ParallelBlockTableScanDescData);
}

export function table_block_parallelscan_initialize(rel: RelationData, pscan: ParallelTableScanDescData): number {
  const bpscan: ParallelBlockTableScanDescData = ParallelBlockTableScanDescData.of(pscan);
  setPlain(bpscan, rel.rd_locator, 12);
  bpscan.phs_nblocks = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
  // compare phs_syncscan initialization to similar logic in initscan
  bpscan.$m.setBool(bpscan.$o + 12 /* base.phs_syncscan */, synchronize_seqscans && rel.rd_rel.relpersistence !== 116 /* 't' */ && bpscan.phs_nblocks > Math.trunc(NBuffers / 4) >>> 0);
  SpinLockInit(refAt(bpscan, 28, "i32"));
  bpscan.phs_startblock = InvalidBlockNumber;
  bpscan.phs_numblock = InvalidBlockNumber;
  pg_atomic_init_u64(bpscan.phs_nallocated, 0n);
  return sizeof(ParallelBlockTableScanDescData);
}

export function table_block_parallelscan_reinitialize(rel: RelationData, pscan: ParallelTableScanDescData): void {
  const bpscan: ParallelBlockTableScanDescData = ParallelBlockTableScanDescData.of(pscan);
  // Reset the start block and block limit too.  These are set by the first
  // participant to call table_block_parallelscan_startblock_init(), and a
  // rescan may want to scan a different range of blocks, e.g. a TID Range
  // Scan with different TID bounds.
  spinOn(bpscan.$m, bpscan.$o + 28);
  bpscan.phs_startblock = InvalidBlockNumber;
  bpscan.phs_numblock = InvalidBlockNumber;
  spinOff(bpscan.$m, bpscan.$o + 28);
  pg_atomic_write_u64(bpscan.phs_nallocated, 0n);
}

/**
 * find and set the scan's startblock
 *
 * Determine where the parallel seq scan should start.  This function may be
 * called many times, once by each parallel worker.  We must be careful only
 * to set the phs_startblock and phs_numblock fields once.
 *
 * Callers may optionally specify a non-InvalidBlockNumber value for
 * 'startblock' to force the scan to start at the given page.  Likewise,
 * 'numblocks' can be specified as a non-InvalidBlockNumber to limit the
 * number of blocks to scan to that many blocks.
 */
export function table_block_parallelscan_startblock_init(rel: RelationData, pbscanwork: ParallelBlockTableScanWorkerData, pbscan: ParallelBlockTableScanDescData, startblock: BlockNumber, numblocks: BlockNumber): void {
  let sync_startpage: BlockNumber = 0;
  let scan_nblocks: BlockNumber = 0;
  sync_startpage = InvalidBlockNumber;
  // Reset the state we use for controlling allocation size.
  pbscanwork.$zero();
  retry$again: for (;;) {
    // Grab the spinlock.
    spinOn(pbscan.$m, pbscan.$o + 28);
    // When the caller specified a limit on the number of blocks to scan, set
    // that in the ParallelBlockTableScanDesc, if it's not been done by
    // another worker already.
    if (numblocks !== InvalidBlockNumber && pbscan.phs_numblock === InvalidBlockNumber) {
      pbscan.phs_numblock = numblocks;
    }
    // If the scan's phs_startblock has not yet been initialized, we must do
    // so now.  If a startblock was specified, start there, otherwise if this
    // is not a synchronized scan, we just start at block 0, but if it is a
    // synchronized scan, we must get the starting position from the
    // synchronized scan machinery.  We can't hold the spinlock while doing
    // that, though, so release the spinlock, get the information we need, and
    // retry.  If nobody else has initialized the scan in the meantime, we'll
    // fill in the value we fetched on the second time through.
    if (pbscan.phs_startblock === InvalidBlockNumber) {
      if (startblock !== InvalidBlockNumber) {
        pbscan.phs_startblock = startblock;
      } else if (!pbscan.$m.getBool(pbscan.$o + 12 /* base.phs_syncscan */)) {
        pbscan.phs_startblock = 0;
      } else if (sync_startpage !== InvalidBlockNumber) {
        pbscan.phs_startblock = sync_startpage;
      } else {
        spinOff(pbscan.$m, pbscan.$o + 28);
        sync_startpage = ss_get_location(rel, pbscan.phs_nblocks);
        continue retry$again;
      }
    }
    spinOff(pbscan.$m, pbscan.$o + 28);
    // Figure out how many blocks we're going to scan; either all of them, or
    // just phs_numblock's worth, if a limit has been imposed.
    if (pbscan.phs_numblock === InvalidBlockNumber) {
      scan_nblocks = pbscan.phs_nblocks;
    } else {
      scan_nblocks = pbscan.phs_numblock;
    }
    // We determine the chunk size based on scan_nblocks.  First we split
    // scan_nblocks into PARALLEL_SEQSCAN_NCHUNKS chunks then we calculate the
    // next highest power of 2 number of the result.  This means we split the
    // blocks we're scanning into somewhere between PARALLEL_SEQSCAN_NCHUNKS
    // and PARALLEL_SEQSCAN_NCHUNKS / 2 chunks.
    pbscanwork.phsw_chunk_size = pg_nextpower2_32((scan_nblocks / 2048) >>> 0 > 1 ? (scan_nblocks / 2048) >>> 0 : 1);
    // Ensure we don't go over the maximum chunk size with larger tables. This
    // means we may get much more than PARALLEL_SEQSCAN_NCHUNKS for larger
    // tables.  Too large a chunk size has been shown to be detrimental to
    // sequential scan performance.
    pbscanwork.phsw_chunk_size = pbscanwork.phsw_chunk_size < 8192 ? pbscanwork.phsw_chunk_size : 8192;
    break;
  }
}

/**
 * get the next page to scan
 *
 * Get the next page to scan.  Even if there are no pages left to scan,
 * another backend could have grabbed a page to scan and not yet finished
 * looking at it, so it doesn't follow that the scan is done when the first
 * backend gets an InvalidBlockNumber return.
 */
export function table_block_parallelscan_nextpage(rel: RelationData, pbscanwork: ParallelBlockTableScanWorkerData, pbscan: ParallelBlockTableScanDescData): BlockNumber {
  let scan_nblocks: BlockNumber = 0;
  let page: BlockNumber = 0;
  let nallocated: bigint = 0n;
  // The logic below allocates block numbers out to parallel workers in a
  // way that each worker will receive a set of consecutive block numbers to
  // scan.  Earlier versions of this would allocate the next highest block
  // number to the next worker to call this function.  This would generally
  // result in workers never receiving consecutive block numbers.  Some
  // operating systems would not detect the sequential I/O pattern due to
  // each backend being a different process which could result in poor
  // performance due to inefficient or no readahead.  To work around this
  // issue, we now allocate a range of block numbers for each worker and
  // when they come back for another block, we give them the next one in
  // that range until the range is complete.  When the worker completes the
  // range of blocks we then allocate another range for it and return the
  // first block number from that range.
  //
  // Here we name these ranges of blocks "chunks".  The initial size of
  // these chunks is determined in table_block_parallelscan_startblock_init
  // based on the number of blocks to scan.  Towards the end of the scan, we
  // start making reductions in the size of the chunks in order to attempt
  // to divide the remaining work over all the workers as evenly as
  // possible.
  //
  // Here pbscanwork is local worker memory.  phsw_chunk_remaining tracks
  // the number of blocks remaining in the chunk.  When that reaches 0 then
  // we must allocate a new chunk for the worker.
  //
  // phs_nallocated tracks how many blocks have been allocated to workers
  // already.  When phs_nallocated >= rs_nblocks, all blocks have been
  // allocated.
  //
  // Because we use an atomic fetch-and-add to fetch the current value, the
  // phs_nallocated counter will exceed rs_nblocks, because workers will
  // still increment the value, when they try to allocate the next block but
  // all blocks have been allocated already. The counter must be 64 bits
  // wide because of that, to avoid wrapping around when scan_nblocks is
  // close to 2^32.
  //
  // The actual block to return is calculated by adding the counter to the
  // starting block number, modulo phs_nblocks.
  // First, figure out how many blocks we're planning on scanning
  if (pbscan.phs_numblock === InvalidBlockNumber) {
    scan_nblocks = pbscan.phs_nblocks;
  } else {
    scan_nblocks = pbscan.phs_numblock;
  }
  // Now check if we have any remaining blocks in a previous chunk for this
  // worker.  We must consume all of the blocks from that before we allocate
  // a new chunk to the worker.
  if (pbscanwork.phsw_chunk_remaining > 0) {
    // Give them the next block in the range and update the remaining
    // number of blocks.
    nallocated = ++pbscanwork.phsw_nallocated;
    pbscanwork.phsw_chunk_remaining = (pbscanwork.phsw_chunk_remaining - 1) >>> 0;
  } else {
    // When we've only got PARALLEL_SEQSCAN_RAMPDOWN_CHUNKS chunks
    // remaining in the scan, we half the chunk size.  Since we reduce the
    // chunk size here, we'll hit this again after doing
    // PARALLEL_SEQSCAN_RAMPDOWN_CHUNKS at the new size.  After a few
    // iterations of this, we'll end up doing the last few blocks with the
    // chunk size set to 1.
    if (pbscanwork.phsw_chunk_size > 1 && pbscanwork.phsw_nallocated > BigInt((scan_nblocks - (Math.imul(pbscanwork.phsw_chunk_size, PARALLEL_SEQSCAN_RAMPDOWN_CHUNKS) >>> 0)) >>> 0)) {
      pbscanwork.phsw_chunk_size = pbscanwork.phsw_chunk_size >>> 1;
    }
    nallocated = pbscanwork.phsw_nallocated = pg_atomic_fetch_add_u64(pbscan.phs_nallocated, BigInt(pbscanwork.phsw_chunk_size));
    // Set the remaining number of blocks in this chunk so that subsequent
    // calls from this worker continue on with this chunk until it's done.
    pbscanwork.phsw_chunk_remaining = (pbscanwork.phsw_chunk_size - 1) >>> 0;
  }
  // Check if we've run out of blocks to scan
  if (nallocated >= BigInt(scan_nblocks)) {
    page = InvalidBlockNumber; // all blocks have been allocated
  } else {
    page = Number(BigInt.asUintN(32, BigInt.asUintN(64, nallocated + BigInt(pbscan.phs_startblock)) % BigInt(pbscan.phs_nblocks)));
  }
  // Report scan location.  Normally, we report the current page number.
  // When we reach the end of the scan, though, we report the starting page,
  // not the ending page, just so the starting positions for later scans
  // doesn't slew backwards.  We only report the position at the end of the
  // scan once, though: subsequent callers will report nothing.
  if (pbscan.$m.getBool(pbscan.$o + 12 /* base.phs_syncscan */)) {
    if (page !== InvalidBlockNumber) {
      ss_report_location(rel, page);
    } else if (nallocated === BigInt(pbscan.phs_nblocks)) {
      ss_report_location(rel, pbscan.phs_startblock);
    }
  }
  return page;
}

// Helper functions to implement relation sizing for block oriented AMs.

/**
 * table_block_relation_size
 *
 * If a table AM uses the various relation forks as the sole place where data
 * is stored, and if it uses them in the expected manner (e.g. the actual data
 * is in the main fork rather than some other), it can use this implementation
 * of the relation_size callback rather than implementing its own.
 */
export function table_block_relation_size(rel: RelationData, forkNumber: ForkNumber): bigint {
  let nblocks: bigint = 0n;
  // InvalidForkNumber indicates returning the size for all forks
  if ((forkNumber | 0) === InvalidForkNumber) {
    for (let i: number = 0; i < MAX_FORKNUM; i++) {
      nblocks = BigInt.asUintN(64, nblocks + BigInt(smgrnblocks(RelationGetSmgr(rel), i >>> 0)));
    }
  } else {
    nblocks = BigInt(smgrnblocks(RelationGetSmgr(rel), forkNumber));
  }
  return BigInt.asUintN(64, nblocks * 8192n);
}

/**
 * table_block_relation_estimate_size
 *
 * This function can't be directly used as the implementation of the
 * relation_estimate_size callback, because it has a few additional parameters.
 * Instead, it is intended to be used as a helper function; the caller can
 * pass through the arguments to its relation_estimate_size function plus the
 * additional values required here.
 *
 * overhead_bytes_per_tuple should contain the approximate number of bytes
 * of storage required to store a tuple above and beyond what is required for
 * the tuple data proper. Typically, this would include things like the
 * size of the tuple header and item pointer. This is only used for query
 * planning, so a table AM where the value is not constant could choose to
 * pass a "best guess".
 *
 * usable_bytes_per_page should contain the approximate number of bytes per
 * page usable for tuple data, excluding the page header and any anticipated
 * special space.
 */
export function table_block_relation_estimate_size(rel: RelationData, attr_widths: Arr<number>, pages: Arr<BlockNumber>, tuples: Arr<number>, allvisfrac: Arr<number>, overhead_bytes_per_tuple: number, usable_bytes_per_page: number): void {
  let curpages: BlockNumber = 0;
  let relpages: BlockNumber = 0;
  let reltuples: number = 0;
  let relallvisible: BlockNumber = 0;
  let density: number = 0;
  // it should have storage, so we can call the smgr
  curpages = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
  // coerce values in pg_class to more desirable types
  relpages = rel.rd_rel.relpages >>> 0;
  reltuples = rel.rd_rel.reltuples;
  relallvisible = rel.rd_rel.relallvisible >>> 0;
  // HACK: if the relation has never yet been vacuumed, use a minimum size
  // estimate of 10 pages.  The idea here is to avoid assuming a
  // newly-created table is really small, even if it currently is, because
  // that may not be true once some data gets loaded into it.  Once a vacuum
  // or analyze cycle has been done on it, it's more reasonable to believe
  // the size is somewhat stable.
  //
  // (Note that this is only an issue if the plan gets cached and used again
  // after the table has been filled.  What we're trying to avoid is using a
  // nestloop-type plan on a table that has grown substantially since the
  // plan was made.  Normally, autovacuum/autoanalyze will occur once enough
  // inserts have happened and cause cached-plan invalidation; but that
  // doesn't happen instantaneously, and it won't happen at all for cases
  // such as temporary tables.)
  //
  // We test "never vacuumed" by seeing whether reltuples < 0.
  //
  // If the table has inheritance children, we don't apply this heuristic.
  // Totally empty parent tables are quite common, so we should be willing
  // to believe that they are empty.
  if (curpages < 10 && reltuples < 0 && !rel.rd_rel.relhassubclass) {
    curpages = 10;
  }
  // report estimated # pages
  pages[0] = curpages;
  // quick exit if rel is clearly empty
  if (curpages === 0) {
    tuples[0] = 0;
    allvisfrac[0] = 0;
    return;
  }
  // estimate number of tuples from previous tuple density
  if (reltuples >= 0 && relpages > 0) {
    density = reltuples / relpages;
  } else {
    // When we have no data because the relation was never yet vacuumed,
    // estimate tuple width from attribute datatypes.  We assume here that
    // the pages are completely full, which is OK for tables but is
    // probably an overestimate for indexes.  Fortunately
    // get_relation_info() can clamp the overestimate to the parent
    // table's size.
    //
    // Note: this code intentionally disregards alignment considerations,
    // because (a) that would be gilding the lily considering how crude
    // the estimate is, (b) it creates platform dependencies in the
    // default plans which are kind of a headache for regression testing,
    // and (c) different table AMs might use different padding schemes.
    let tuple_width: number = 0;
    let fillfactor: number = 0;
    // Without reltuples/relpages, we also need to consider fillfactor.
    // The other branch considers it implicitly by calculating density
    // from actual relpages/reltuples statistics.
    fillfactor = rel.rd_options ? StdRdOptions.of(rel.rd_options).fillfactor : 100;
    tuple_width = get_rel_data_width(rel, attr_widths);
    tuple_width = tuple_width + overhead_bytes_per_tuple | 0;
    // note: integer division is intentional here
    density = Math.trunc(Math.trunc(usable_bytes_per_page * fillfactor / 100) / tuple_width);
    // There's at least one row on the page, even with low fillfactor.
    density = clamp_row_est(density);
  }
  tuples[0] = rint(density * curpages);
  // We use relallvisible as-is, rather than scaling it up like we do for
  // the pages and tuples counts, on the theory that any pages added since
  // the last VACUUM are most likely not marked all-visible.  But costsize.c
  // wants it converted to a fraction.
  if (relallvisible === 0 || curpages <= 0) {
    allvisfrac[0] = 0;
  } else if (relallvisible >= curpages) {
    allvisfrac[0] = 1;
  } else {
    allvisfrac[0] = relallvisible / curpages;
  }
}
