// pruneheap.c
//   heap page pruning and HOT-chain management code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/heap/pruneheap.c
import { HeapTupleHeaderAdvanceConflictHorizon, heap_freeze_prepared_tuples, heap_pre_freeze_checks, heap_prepare_freeze_tuple } from './heapam.ts';
import { HeapTupleSatisfiesVacuumHorizon } from './heapam_visibility.ts';
import { visibilitymap_clear, visibilitymap_get_status, visibilitymap_pin, visibilitymap_set } from './visibilitymap.ts';
import { DataChecksumsEnabled, RecoveryInProgress, wal_level, wal_log_hints } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogCheckBufferNeedsBackup, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { IsCatalogRelation } from '../../catalog/catalog.ts';
import { pgWalUsage } from '../../executor/instrument.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { BufferGetBlockNumber, BufferIsDirty, ConditionalLockBufferForCleanup, MarkBufferDirty, MarkBufferDirtyHint } from '../../storage/buffer/bufmgr.ts';
import { RecordPageWithFreeSpace } from '../../storage/freespace/freespace.ts';
import { GlobalVisTestFor, GlobalVisTestIsRemovableXid, GlobalVisTestXidConsideredRunning } from '../../storage/ipc/procarray.ts';
import { PageGetHeapFreeSpace, PageRepairFragmentation, PageTruncateLinePointerArray } from '../../storage/page/bufpage.ts';
import { pgstat_update_heap_dead_tuples } from '../../utils/activity/pgstat_relation.ts';
import { errcode, errcontext_msg, errmsg } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { HEAPTUPLE_DEAD, HEAPTUPLE_DELETE_IN_PROGRESS, HEAPTUPLE_INSERT_IN_PROGRESS, HEAPTUPLE_LIVE, HEAPTUPLE_RECENTLY_DEAD, HEAP_PAGE_PRUNE_ALLOW_FAST_PATH, HEAP_PAGE_PRUNE_FREEZE, HEAP_PAGE_PRUNE_MARK_UNUSED_NOW, HEAP_PAGE_PRUNE_SET_VM, HeapPageFreeze, HeapTupleFreeze, PRUNE_ON_ACCESS, PRUNE_VACUUM_CLEANUP, PRUNE_VACUUM_SCAN, PruneFreezeParams, PruneFreezeResult } from '../../../include/access/heapam.ts';
import { SizeOfHeapPrune, XLHP_CLEANUP_LOCK, XLHP_HAS_CONFLICT_HORIZON, XLHP_HAS_DEAD_ITEMS, XLHP_HAS_FREEZE_PLANS, XLHP_HAS_NOW_UNUSED_ITEMS, XLHP_HAS_REDIRECTIONS, XLHP_IS_CATALOG_REL, XLHP_VM_ALL_FROZEN, XLHP_VM_ALL_VISIBLE, XLOG_HEAP2_PRUNE_ON_ACCESS, XLOG_HEAP2_PRUNE_VACUUM_CLEANUP, XLOG_HEAP2_PRUNE_VACUUM_SCAN, xl_heap_prune, xlhp_freeze_plan, xlhp_freeze_plans, xlhp_prune_items } from '../../../include/access/heapam_xlog.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { HeapTupleHeaderGetUpdateXid, HeapTupleHeaderGetXmin, HeapTupleHeaderIsHeapOnly, HeapTupleHeaderIsHotUpdated, HeapTupleHeaderXminCommitted } from '../../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../../include/access/multixact.ts';
import { RM_HEAP2_ID } from '../../../include/access/rmgr.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdFollows, TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE, VISIBILITYMAP_VALID_BITS } from '../../../include/access/visibilitymapdefs.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_FORCE_IMAGE, REGBUF_NO_IMAGE, REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageClearAllVisible, PageClearFull, PageGetItem, PageGetItemId, PageGetLSN, PageGetMaxOffsetNumber, PageGetPruneXid, PageIsAllVisible, PageIsEmpty, PageIsFull, PageSetAllVisible, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerGetOffsetNumber, ItemPointerSet } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { Arr, Layout, Ptr, Struct, allocArray, elemAt, fieldBox, fillAs, firstOf, newArray, newBytes, numbers, scalarBox, setArr, setPlain, toInt8, typed, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { GlobalVisState } from '../../storage/ipc/procarray.ts';
import type { HTSV_Result, PruneReason } from '../../../include/access/heapam.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { MultiXactId, TransactionId } from '../../../include/c.ts';
import type { VacuumCutoffs } from '../../../include/commands/vacuum.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/**
 * Type of visibility map corruption detected on a heap page and its
 * associated VM page. Passed to heap_page_fix_vm_corruption() so the caller
 * can specify what it found rather than having the function rederive the
 * corruption from page state.
 */

export const VM_CORRUPT_MISSING_PAGE_HINT: number = 0;
export const VM_CORRUPT_LPDEAD: number = 1;
export const VM_CORRUPT_TUPLE_VISIBILITY: number = 2;

export type VMCorruptionType = number;

/** Working data for heap_page_prune_and_freeze() and subroutines */
export class PruneState extends Struct {
  vistest: GlobalVisState = null;
  mark_unused_now: boolean = false;
  attempt_freeze: boolean = false;
  attempt_set_vm: boolean = false;
  cutoffs: VacuumCutoffs = null;
  relation: RelationData = null;
  block: BlockNumber = 0;
  buffer: Buffer = 0;
  page: Ptr = null;
  /** new prune hint value */
  new_prune_xid: TransactionId = 0;
  latest_xid_removed$v: TransactionId = 0;
  latest_xid_removed$p: Arr<TransactionId> = null;
  get latest_xid_removed(): TransactionId { const p = this.latest_xid_removed$p; return p === null ? this.latest_xid_removed$v : p[0]; }
  set latest_xid_removed(v: TransactionId) { const p = this.latest_xid_removed$p; if (p === null) this.latest_xid_removed$v = v; else p[0] = v; }
  get latest_xid_removed$(): Arr<TransactionId> { return (this.latest_xid_removed$p ??= fieldBox(this.latest_xid_removed$v, "u32")); }
  /** numbers of entries in arrays below */
  nredirected: number = 0;
  ndead: number = 0;
  nunused: number = 0;
  nfrozen: number = 0;
  redirected: Arr<OffsetNumber> = numbers(Uint16Array, 582);
  nowdead: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  nowunused: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  frozen: HeapTupleFreeze[] = allocArray(HeapTupleFreeze, 291);
  set_all_visible: boolean = false;
  set_all_frozen: boolean = false;
  nroot_items: number = 0;
  root_items: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  nheaponly_items: number = 0;
  heaponly_items: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  processed: Arr<boolean> = newArray(292, false);
  htsv: Ptr = newBytes(292);
  pagefrz: HeapPageFreeze = new HeapPageFreeze();
  vmbuffer$v: Buffer = 0;
  vmbuffer$p: Arr<Buffer> = null;
  get vmbuffer(): Buffer { const p = this.vmbuffer$p; return p === null ? this.vmbuffer$v : p[0]; }
  set vmbuffer(v: Buffer) { const p = this.vmbuffer$p; if (p === null) this.vmbuffer$v = v; else p[0] = v; }
  get vmbuffer$(): Arr<Buffer> { return (this.vmbuffer$p ??= fieldBox(this.vmbuffer$v, "i32")); }
  old_vmbits: number = 0;
  new_vmbits: number = 0;
  newest_live_xid: TransactionId = 0;
  /** Number of tuples deleted from the page */
  ndeleted: number = 0;
  live_tuples: number = 0;
  recently_dead_tuples: number = 0;
  hastup: boolean = false;
  /** number of items in the array */
  lpdead_items: number = 0;
  /** points directly to presult->deadoffsets */
  deadoffsets: Arr<OffsetNumber> = null;
  $copy(s: any): void { this.vistest = s.vistest; this.mark_unused_now = s.mark_unused_now; this.attempt_freeze = s.attempt_freeze; this.attempt_set_vm = s.attempt_set_vm; this.cutoffs = s.cutoffs; this.relation = s.relation; this.block = s.block; this.buffer = s.buffer; this.page = s.page; this.new_prune_xid = s.new_prune_xid; this.latest_xid_removed = s.latest_xid_removed; this.nredirected = s.nredirected; this.ndead = s.ndead; this.nunused = s.nunused; this.nfrozen = s.nfrozen; setArr(this.redirected, s.redirected, 582); setArr(this.nowdead, s.nowdead, 291); setArr(this.nowunused, s.nowunused, 291); setArr(this.frozen, s.frozen, 291); this.set_all_visible = s.set_all_visible; this.set_all_frozen = s.set_all_frozen; this.nroot_items = s.nroot_items; setArr(this.root_items, s.root_items, 291); this.nheaponly_items = s.nheaponly_items; setArr(this.heaponly_items, s.heaponly_items, 291); setArr(this.processed, s.processed, 292); setArr(this.htsv, s.htsv, 292); this.pagefrz.$set(s.pagefrz); this.vmbuffer = s.vmbuffer; this.old_vmbits = s.old_vmbits; this.new_vmbits = s.new_vmbits; this.newest_live_xid = s.newest_live_xid; this.ndeleted = s.ndeleted; this.live_tuples = s.live_tuples; this.recently_dead_tuples = s.recently_dead_tuples; this.hastup = s.hastup; this.lpdead_items = s.lpdead_items; this.deadoffsets = s.deadoffsets; }
  $clear(): void { this.vistest = null; this.mark_unused_now = false; this.attempt_freeze = false; this.attempt_set_vm = false; this.cutoffs = null; this.relation = null; this.block = 0; this.buffer = 0; this.page = null; this.new_prune_xid = 0; this.latest_xid_removed = 0; this.nredirected = 0; this.ndead = 0; this.nunused = 0; this.nfrozen = 0; zeroArr(this.redirected, "u16", 582, null); zeroArr(this.nowdead, "u16", 291, null); zeroArr(this.nowunused, "u16", 291, null); zeroArr(this.frozen, "obj", 291, null); this.set_all_visible = false; this.set_all_frozen = false; this.nroot_items = 0; zeroArr(this.root_items, "u16", 291, null); this.nheaponly_items = 0; zeroArr(this.heaponly_items, "u16", 291, null); zeroArr(this.processed, "bool", 292, null); zeroArr(this.htsv, "mem", 292, null); this.pagefrz.$zero(); this.vmbuffer = 0; this.old_vmbits = 0; this.new_vmbits = 0; this.newest_live_xid = 0; this.ndeleted = 0; this.live_tuples = 0; this.recently_dead_tuples = 0; this.hastup = false; this.lpdead_items = 0; this.deadoffsets = null; }
  static at(p: PruneState, i: number): PruneState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 7720;
  static $layout: Layout = [["vistest", 0, "ptr", 0], ["mark_unused_now", 8, "bool", 0], ["attempt_freeze", 9, "bool", 0], ["attempt_set_vm", 10, "bool", 0], ["cutoffs", 16, "ptr", 0], ["relation", 24, "ptr", 0], ["block", 32, "u32", 0], ["buffer", 36, "i32", 0], ["page", 40, "ptr", 0], ["new_prune_xid", 48, "u32", 0], ["latest_xid_removed", 52, "u32", 0], ["nredirected", 56, "i32", 0], ["ndead", 60, "i32", 0], ["nunused", 64, "i32", 0], ["nfrozen", 68, "i32", 0], ["redirected", 72, "u16[]", 582], ["nowdead", 1236, "u16[]", 291], ["nowunused", 1818, "u16[]", 291], ["frozen", 2400, "obj[]", 291, () => HeapTupleFreeze], ["set_all_visible", 5892, "bool", 0], ["set_all_frozen", 5893, "bool", 0], ["nroot_items", 5896, "i32", 0], ["root_items", 5900, "u16[]", 291], ["nheaponly_items", 6484, "i32", 0], ["heaponly_items", 6488, "u16[]", 291], ["processed", 7070, "bool[]", 292], ["htsv", 7362, "mem[]", 292], ["pagefrz", 7656, "obj", 0, () => HeapPageFreeze], ["vmbuffer", 7680, "i32", 0], ["old_vmbits", 7684, "u8", 0], ["new_vmbits", 7685, "u8", 0], ["newest_live_xid", 7688, "u32", 0], ["ndeleted", 7692, "i32", 0], ["live_tuples", 7696, "i32", 0], ["recently_dead_tuples", 7700, "i32", 0], ["hastup", 7704, "bool", 0], ["lpdead_items", 7708, "i32", 0], ["deadoffsets", 7712, "ptr", 0]];
}

/** For error reports. */
const $c = 'pruneheap.c';

// Working data for heap_page_prune_and_freeze() and subroutines

// Arguments passed to heap_page_prune_and_freeze()

// tuple visibility test, initialized for the relation

// whether or not dead items can be set LP_UNUSED during pruning

// whether to attempt freezing tuples

// whether to attempt setting the VM

// Keep the buffer, block, and page handy so that helpers needing to
// access them don't need to make repeated calls to BufferGetBlockNumber()
// and BufferGetPage().

// Fields describing what to do to the page

// new prune hint value

// numbers of entries in arrays below

// arrays that accumulate indexes of items to be changed

// set_all_visible and set_all_frozen indicate if the all-visible and
// all-frozen bits in the visibility map can be set for this page after
// pruning. They are only tracked when the caller requests VM updates
// (attempt_set_vm); otherwise they remain false throughout.
//
// NOTE: set_all_visible and set_all_frozen initially don't include
// LP_DEAD items. That's convenient for heap_page_prune_and_freeze() to
// use them to decide whether to opportunistically freeze the page or not.
// The set_all_visible and set_all_frozen values ultimately used to set
// the VM are adjusted to include LP_DEAD items after we determine whether
// or not to opportunistically freeze.

// Working state for HOT chain processing

// 'root_items' contains offsets of all LP_REDIRECT line pointers and
// normal non-HOT tuples.  They can be stand-alone items or the first item
// in a HOT chain.  'heaponly_items' contains heap-only tuples which can
// only be removed as part of a HOT chain.

// processed[offnum] is true if item at offnum has been processed.
//
// This needs to be MaxHeapTuplesPerPage + 1 long as FirstOffsetNumber is
// 1. Otherwise every access would need to subtract 1.

// Tuple visibility is only computed once for each tuple, for correctness
// and efficiency reasons; see comment in heap_page_prune_and_freeze() for
// details.  This is of type int8[], instead of HTSV_Result[], so we can
// use -1 to indicate no visibility has been computed, e.g. for LP_DEAD
// items.
//
// This needs to be MaxHeapTuplesPerPage + 1 long as FirstOffsetNumber is
// 1. Otherwise every access would need to subtract 1.

// Working state for freezing

// Working state for visibility map processing

// Caller must provide a pinned vmbuffer corresponding to the heap block
// passed to heap_page_prune_and_freeze(). We will fix any corruption
// found in the VM and set the VM if the page is all-visible/all-frozen.

// The state of the VM bits at the beginning of pruning and the state they
// will be in at the end.

// The newest xmin of live tuples on the page

// Information about what was done
//
// These fields are not used by pruning itself for the most part, but are
// used to collect information about what was pruned and what state the
// page is in after pruning, for the benefit of the caller.  They are
// copied to the caller's PruneFreezeResult at the end.

// Number of tuples deleted from the page

// Number of live and recently dead tuples, after pruning

// Whether or not the page makes rel truncation unsafe

// LP_DEAD items on the page after pruning.  Includes existing LP_DEAD
// items

// number of items in the array

// points directly to presult->deadoffsets

// Type of visibility map corruption detected on a heap page and its
// associated VM page. Passed to heap_page_fix_vm_corruption() so the caller
// can specify what it found rather than having the function rederive the
// corruption from page state.

// VM bits are set but the heap page-level PD_ALL_VISIBLE flag is not

// LP_DEAD line pointers found on a page marked all-visible

// Tuple not visible to all transactions on a page marked all-visible

// Local functions

/**
 * Optionally prune and repair fragmentation in the specified page.
 *
 * This is an opportunistic function.  It will perform housekeeping
 * only if the page heuristically looks like a candidate for pruning and we
 * can acquire buffer cleanup lock without blocking.
 *
 * Note: this is called quite often.  It's important that it fall out quickly
 * if there's not any use in pruning.
 *
 * Caller must have pin on the buffer, and must *not* have a lock on it.
 *
 * This function may pin *vmbuffer. It's passed by reference so the caller can
 * reuse the pin across calls, avoiding repeated pin/unpin cycles. If we find
 * VM corruption during pruning, we will fix it. Caller is responsible for
 * unpinning *vmbuffer.
 *
 * rel_read_only is true if we determined at plan time that the query does not
 * modify the relation. It is counterproductive to set the VM if the query
 * will immediately clear it.
 *
 * As noted in ScanRelIsReadOnly(), INSERT ... SELECT from the same table will
 * report the scan relation as read-only. This is usually harmless in
 * practice. It is useful to set scanned pages all-visible that won't be
 * inserted into. Pages it does insert to will rarely meet the criteria for
 * pruning, and those that do are likely to contain in-progress inserts which
 * make the page not fully all-visible.
 */
export function heap_page_prune_opt(relation: RelationData, buffer: Buffer, vmbuffer: Arr<Buffer>, rel_read_only: boolean): void {
  const page: Ptr = BufferGetPage(buffer);
  let prune_xid: TransactionId = 0;
  let vistest: GlobalVisState = null;
  let minfree: number = 0;
  // We can't write WAL in recovery mode, so there's no point trying to
  // clean the page. The primary will likely issue a cleaning WAL record
  // soon anyway, so this is no particular loss.
  if (RecoveryInProgress()) {
    return;
  }
  // First check whether there's any chance there's something to prune,
  // determining the appropriate horizon is a waste if there's no prune_xid
  // (i.e. no updates/deletes left potentially dead tuples around and no
  // inserts inserted new tuples that may be visible to all).
  prune_xid = PageGetPruneXid(page);
  if (prune_xid === 0) {
    return;
  }
  // Check whether prune_xid indicates that there may be dead rows that can
  // be cleaned up.
  vistest = GlobalVisTestFor(relation);
  if (!GlobalVisTestIsRemovableXid(vistest, prune_xid, true)) {
    return;
  }
  // We prune when a previous UPDATE failed to find enough space on the page
  // for a new tuple version, or when free space falls below the relation's
  // fill-factor target (but not less than 10%).
  //
  // Checking free space here is questionable since we aren't holding any
  // lock on the buffer; in the worst case we could get a bogus answer. It's
  // unlikely to be *seriously* wrong, though, since reading either pd_lower
  // or pd_upper is probably atomic.  Avoiding taking a lock seems more
  // important than sometimes getting a wrong answer in what is after all
  // just a heuristic estimate.
  minfree = Math.trunc(8192 * (100 - (relation.rd_options ? StdRdOptions.of(relation.rd_options).fillfactor : 100)) / 100);
  minfree = minfree > 819 ? minfree : 819;
  if (PageIsFull(page) || PageGetHeapFreeSpace(page) < minfree) {
    let record_free_space: boolean = false;
    let freespace: number = 0;
    // Pin the VM page before taking the heap cleanup lock. This may
    // occasionally lead to an unnecessary pin when the buffer is
    // contended, but the same VM page covers many heap pages, so there is
    // a good chance for the work to be reusable.
    visibilitymap_pin(relation, BufferGetBlockNumber(buffer), vmbuffer);
    // OK, try to get exclusive buffer lock
    if (!ConditionalLockBufferForCleanup(buffer)) {
      return;
    }
    // Now that we have buffer lock, get accurate information about the
    // page's free space, and recheck the heuristic about whether to
    // prune.
    if (PageIsFull(page) || PageGetHeapFreeSpace(page) < minfree) {
      const dummy_off_loc = [0];
      const params = new PruneFreezeParams();
      params.relation = relation;
      params.buffer = buffer;
      params.vmbuffer = vmbuffer[0];
      params.reason = PRUNE_ON_ACCESS;
      params.vistest = vistest;
      params.cutoffs = null;
      // We don't pass the HEAP_PAGE_PRUNE_MARK_UNUSED_NOW option
      // regardless of whether or not the relation has indexes, since we
      // cannot safely determine that during on-access pruning with the
      // current implementation.
      params.options = HEAP_PAGE_PRUNE_ALLOW_FAST_PATH;
      if (rel_read_only) {
        params.options |= HEAP_PAGE_PRUNE_SET_VM;
      }
      const presult = new PruneFreezeResult();
      heap_page_prune_and_freeze(params, presult, dummy_off_loc, null, null);
      // Report the number of tuples reclaimed to pgstats.  This is
      // presult.ndeleted minus the number of newly-LP_DEAD-set items.
      //
      // We derive the number of dead tuples like this to avoid totally
      // forgetting about items that were set to LP_DEAD, since they
      // still need to be cleaned up by VACUUM.  We only want to count
      // heap-only tuples that just became LP_UNUSED in our report,
      // which don't.
      //
      // VACUUM doesn't have to compensate in the same way when it
      // tracks ndeleted, since it will set the same LP_DEAD items to
      // LP_UNUSED separately.
      if (presult.ndeleted > presult.nnewlpdead) {
        pgstat_update_heap_dead_tuples(relation, presult.ndeleted - presult.nnewlpdead);
      }
      // If this prune newly set the page all-visible, VACUUM may later
      // skip the page and not update the free space map (FSM) for it.
      // Keep the FSM from going stale by recording it now. We do not
      // want to update the freespace map otherwise, to reserve
      // freespace on this page for HOT updates.
      if (presult.newly_all_visible) {
        record_free_space = true;
        freespace = PageGetHeapFreeSpace(page);
      }
    }
    // And release buffer lock
    LockBuffer(buffer, BUFFER_LOCK_UNLOCK);
    // RecordPageWithFreeSpace() only dirties the FSM when the recorded
    // free-space category actually changes. Note that vacuum will still
    // do FreeSpaceMapVacuum() for ranges of pages that are skipped, so we
    // don't have to worry about that here.
    if (record_free_space) {
      RecordPageWithFreeSpace(relation, BufferGetBlockNumber(buffer), freespace);
    }
  }
}

/**
 * Helper for heap_page_prune_and_freeze() to initialize the PruneState using
 * the provided parameters.
 *
 * params, new_relfrozen_xid, new_relmin_mxid, and presult are input
 * parameters and are not modified by this function. Only prstate is modified.
 */
export function prune_freeze_setup(params: PruneFreezeParams, new_relfrozen_xid: Arr<TransactionId>, new_relmin_mxid: Arr<MultiXactId>, presult: PruneFreezeResult, prstate: PruneState): void {
  // Copy parameters to prstate
  prstate.vistest = params.vistest;
  prstate.mark_unused_now = (params.options & HEAP_PAGE_PRUNE_MARK_UNUSED_NOW) !== 0;
  // cutoffs must be provided if we will attempt freezing
  prstate.attempt_freeze = (params.options & HEAP_PAGE_PRUNE_FREEZE) !== 0;
  prstate.attempt_set_vm = (params.options & HEAP_PAGE_PRUNE_SET_VM) !== 0;
  prstate.cutoffs = params.cutoffs;
  prstate.relation = params.relation;
  prstate.block = BufferGetBlockNumber(params.buffer);
  prstate.buffer = params.buffer;
  prstate.page = BufferGetPage(params.buffer);
  // The caller must have pinned the VM page covering this heap block. If it
  // doesn't have the correct page pinned, visibilitymap_get_status() will
  // silently release the caller's pin and take its own, leaving the caller
  // holding a stale buffer and leaking ours.
  prstate.vmbuffer = params.vmbuffer;
  prstate.new_vmbits = 0;
  prstate.old_vmbits = visibilitymap_get_status(prstate.relation, prstate.block, prstate.vmbuffer$);
  // Our strategy is to scan the page and make lists of items to change,
  // then apply the changes within a critical section.  This keeps as much
  // logic as possible out of the critical section, and also ensures that
  // WAL replay will work the same as the normal case.
  //
  // First, initialize the new pd_prune_xid value to zero (indicating no
  // prunable tuples).  If we find any tuples which may soon become
  // prunable, we will save the lowest relevant XID in new_prune_xid. Also
  // initialize the rest of our working state.
  prstate.new_prune_xid = InvalidTransactionId;
  prstate.latest_xid_removed = InvalidTransactionId;
  prstate.nredirected = prstate.ndead = prstate.nunused = 0;
  prstate.nfrozen = 0;
  prstate.nroot_items = 0;
  prstate.nheaponly_items = 0;
  // initialize page freezing working state
  prstate.pagefrz.freeze_required = false;
  prstate.pagefrz.FreezePageConflictXid = InvalidTransactionId;
  if (prstate.attempt_freeze) {
    prstate.pagefrz.FreezePageRelfrozenXid = new_relfrozen_xid[0];
    prstate.pagefrz.NoFreezePageRelfrozenXid = new_relfrozen_xid[0];
    prstate.pagefrz.FreezePageRelminMxid = new_relmin_mxid[0];
    prstate.pagefrz.NoFreezePageRelminMxid = new_relmin_mxid[0];
  } else {
    prstate.pagefrz.FreezePageRelminMxid = InvalidMultiXactId;
    prstate.pagefrz.NoFreezePageRelminMxid = InvalidMultiXactId;
    prstate.pagefrz.FreezePageRelfrozenXid = InvalidTransactionId;
    prstate.pagefrz.NoFreezePageRelfrozenXid = InvalidTransactionId;
  }
  prstate.ndeleted = 0;
  prstate.live_tuples = 0;
  prstate.recently_dead_tuples = 0;
  prstate.hastup = false;
  prstate.lpdead_items = 0;
  // deadoffsets are filled in during pruning but are only used to populate
  // PruneFreezeResult->deadoffsets. To avoid needing two copies of the
  // array, just save a pointer to the result offsets array in the
  // PruneState.
  prstate.deadoffsets = presult.deadoffsets;
  // We track whether the page will be all-visible/all-frozen at the end of
  // pruning and freezing. While examining tuple visibility, we'll set
  // set_all_visible to false if there are tuples on the page not visible to
  // all running and future transactions. If setting the VM is enabled for
  // this scan, we will do so if the page ends up being all-visible.
  //
  // We also keep track of the newest live XID, which is used to calculate
  // the snapshot conflict horizon for a WAL record setting the VM.
  prstate.set_all_visible = prstate.attempt_set_vm;
  prstate.newest_live_xid = InvalidTransactionId;
  // Currently, only VACUUM performs freezing, but other callers may in the
  // future. We must initialize set_all_frozen based on whether or not the
  // caller passed HEAP_PAGE_PRUNE_FREEZE, because if they did not, we won't
  // call heap_prepare_freeze_tuple() for each tuple, and set_all_frozen
  // will never be cleared for tuples that need freezing. This would lead to
  // incorrectly setting the visibility map all-frozen for this page. We
  // can't set the page all-frozen in the VM if the caller didn't pass
  // HEAP_PAGE_PRUNE_SET_VM.
  //
  // When freezing is not required (no XIDs/MXIDs older than the freeze
  // cutoff), we may still choose to "opportunistically" freeze if doing so
  // would make the page all-frozen.
  //
  // We will not be able to freeze the whole page at the end of vacuum if
  // there are tuples present that are not visible to everyone or if there
  // are dead tuples which will not be removable. However, dead tuples that
  // will be removed by the end of vacuum should not prevent this
  // opportunistic freezing.
  //
  // Therefore, we do not clear set_all_visible and set_all_frozen when we
  // encounter LP_DEAD items. Instead, we correct them after deciding
  // whether to freeze, but before updating the VM, to avoid setting the VM
  // bits incorrectly.
  prstate.set_all_frozen = prstate.attempt_freeze && prstate.attempt_set_vm;
}

/**
 * Helper for heap_page_prune_and_freeze(). Iterates over every tuple on the
 * page, examines its visibility information, and determines the appropriate
 * action for each tuple. All tuples are processed and classified during this
 * phase, but no modifications are made to the page until the later execution
 * stage.
 *
 * *off_loc is used for error callback and cleared before returning.
 */
export function prune_freeze_plan(prstate: PruneState, off_loc: Arr<OffsetNumber>): void {
  const page: Ptr = prstate.page;
  const blockno: BlockNumber = prstate.block;
  const maxoff: OffsetNumber = PageGetMaxOffsetNumber(prstate.page);
  let offnum: OffsetNumber = 0;
  const tup = new HeapTupleData();
  tup.t_tableOid = prstate.relation.rd_id;
  // Determine HTSV for all tuples, and queue them up for processing as HOT
  // chain roots or as heap-only items.
  //
  // Determining HTSV only once for each tuple is required for correctness,
  // to deal with cases where running HTSV twice could result in different
  // results.  For example, RECENTLY_DEAD can turn to DEAD if another
  // checked item causes GlobalVisTestIsRemovableFullXid() to update the
  // horizon, or INSERT_IN_PROGRESS can change to DEAD if the inserting
  // transaction aborts.
  //
  // It's also good for performance. Most commonly tuples within a page are
  // stored at decreasing offsets (while the items are stored at increasing
  // offsets). When processing all tuples on a page this leads to reading
  // memory at decreasing offsets within a page, with a variable stride.
  // That's hard for CPU prefetchers to deal with. Processing the items in
  // reverse order (and thus the tuples in increasing order) increases
  // prefetching efficiency significantly / decreases the number of cache
  // misses.
  for (offnum = maxoff; offnum >= FirstOffsetNumber; offnum = -1 + offnum & 0xffff) {
    const itemid: ItemIdData = PageGetItemId(page, offnum);
    let htup: HeapTupleHeaderData = null;
    // Set the offset number so that we can display it along with any
    // error that occurred while processing this tuple.
    off_loc[0] = offnum;
    prstate.processed[offnum] = false;
    prstate.htsv.$put(offnum, -1);
    // Nothing to do if slot doesn't contain a tuple
    if (!((itemid.lp_flags | 0) !== 0)) {
      heap_prune_record_unchanged_lp_unused(prstate, offnum);
      continue;
    }
    if ((itemid.lp_flags | 0) === 3) {
      // If the caller set mark_unused_now true, we can set dead line
      // pointers LP_UNUSED now.
      if (prstate.mark_unused_now) {
        heap_prune_record_unused(prstate, offnum, false);
      } else {
        heap_prune_record_unchanged_lp_dead(prstate, offnum);
      }
      continue;
    }
    if ((itemid.lp_flags | 0) === 2) {
      // This is the start of a HOT chain
      prstate.root_items[prstate.nroot_items++] = offnum;
      continue;
    }
    // Get the tuple's visibility status and queue it up for processing.
    htup = HeapTupleHeaderData.of(PageGetItem(page, itemid));
    tup.t_data = htup;
    tup.t_len = itemid.lp_len;
    ItemPointerSet(tup.t_self, blockno, offnum);
    prstate.htsv.$put(offnum, toInt8(heap_prune_satisfies_vacuum(prstate, tup)));
    if (!HeapTupleHeaderIsHeapOnly(htup)) {
      prstate.root_items[prstate.nroot_items++] = offnum;
    } else {
      prstate.heaponly_items[prstate.nheaponly_items++] = offnum;
    }
  }
  // Process HOT chains.
  //
  // We added the items to the array starting from 'maxoff', so by
  // processing the array in reverse order, we process the items in
  // ascending offset number order.  The order doesn't matter for
  // correctness, but some quick micro-benchmarking suggests that this is
  // faster.  (Earlier PostgreSQL versions, which scanned all the items on
  // the page instead of using the root_items array, also did it in
  // ascending offset number order.)
  for (let i: number = prstate.nroot_items - 1; i >= 0; i--) {
    offnum = prstate.root_items[i];
    // Ignore items already processed as part of an earlier chain
    if (prstate.processed[offnum]) {
      continue;
    }
    // see preceding loop
    off_loc[0] = offnum;
    // Process this item or chain of items
    heap_prune_chain(maxoff, offnum, prstate);
  }
  // Process any heap-only tuples that were not already processed as part of
  // a HOT chain.
  for (let i: number = prstate.nheaponly_items - 1; i >= 0; i--) {
    offnum = prstate.heaponly_items[i];
    if (prstate.processed[offnum]) {
      continue;
    }
    // see preceding loop
    off_loc[0] = offnum;
    // If the tuple is DEAD and doesn't chain to anything else, mark it
    // unused.  (If it does chain, we can only remove it as part of
    // pruning its chain.)
    //
    // We need this primarily to handle aborted HOT updates, that is,
    // XMIN_INVALID heap-only tuples.  Those might not be linked to by any
    // chain, since the parent tuple might be re-updated before any
    // pruning occurs.  So we have to be able to reap them separately from
    // chain-pruning.  (Note that HeapTupleHeaderIsHotUpdated will never
    // return true for an XMIN_INVALID tuple, so this code will work even
    // when there were sequential updates within the aborted transaction.)
    if (prstate.htsv.$i8(offnum) === HEAPTUPLE_DEAD) {
      const itemid: ItemIdData = PageGetItemId(page, offnum);
      const htup: HeapTupleHeaderData = HeapTupleHeaderData.of(PageGetItem(page, itemid));
      if (!HeapTupleHeaderIsHotUpdated(htup)) {
        HeapTupleHeaderAdvanceConflictHorizon(htup, prstate.latest_xid_removed$);
        heap_prune_record_unused(prstate, offnum, true);
      } else {
        // This tuple should've been processed and removed as part of
        // a HOT chain, so something's wrong.  To preserve evidence,
        // we don't dare to remove it.  We cannot leave behind a DEAD
        // tuple either, because that will cause VACUUM to error out.
        // Throwing an error with a distinct error message seems like
        // the least bad option.
        throw elog(21, $c, 727, 'prune_freeze_plan')("dead heap-only tuple (%u, %d) is not linked to from any HOT chain", blockno, offnum);
      }
    } else {
      heap_prune_record_unchanged_lp_normal(prstate, offnum);
    }
  }
  // We should now have processed every tuple exactly once
  // Clear the offset information once we have processed the given page.
  off_loc[0] = InvalidOffsetNumber;
}

/**
 * Decide whether to proceed with freezing according to the freeze plans
 * prepared for the current heap buffer. If freezing is chosen, this function
 * performs several pre-freeze checks.
 *
 * The values of do_prune, do_hint_prune, and did_tuple_hint_fpi must be
 * determined before calling this function.
 *
 * prstate is both an input and output parameter.
 *
 * Returns true if we should apply the freeze plans and freeze tuples on the
 * page, and false otherwise.
 */
export function heap_page_will_freeze(did_tuple_hint_fpi: boolean, do_prune: boolean, do_hint_prune: boolean, prstate: PruneState): boolean {
  let do_freeze: boolean = false;
  // If the caller specified we should not attempt to freeze any tuples,
  // validate that everything is in the right state and return.
  if (!prstate.attempt_freeze) {
    return false;
  }
  if (prstate.pagefrz.freeze_required) {
    // heap_prepare_freeze_tuple indicated that at least one XID/MXID from
    // before FreezeLimit/MultiXactCutoff is present.  Must freeze to
    // advance relfrozenxid/relminmxid.
    do_freeze = true;
  } else {
    // Opportunistically freeze the page if we are generating an FPI
    // anyway and if doing so means that we can set the page all-frozen
    // afterwards (might not happen until VACUUM's final heap pass).
    //
    // XXX: Previously, we knew if pruning emitted an FPI by checking
    // pgWalUsage.wal_fpi before and after pruning.  Once the freeze and
    // prune records were combined, this heuristic couldn't be used
    // anymore.  The opportunistic freeze heuristic must be improved;
    // however, for now, try to approximate the old logic.
    if (prstate.set_all_frozen && prstate.nfrozen > 0) {
      // Freezing would make the page all-frozen.  Have already emitted
      // an FPI or will do so anyway?
      if (prstate.relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || prstate.relation.rd_createSubid === 0 && prstate.relation.rd_firstRelfilelocatorSubid === 0)) {
        if (did_tuple_hint_fpi) {
          do_freeze = true;
        } else if (do_prune) {
          if (XLogCheckBufferNeedsBackup(prstate.buffer)) {
            do_freeze = true;
          }
        } else if (do_hint_prune) {
          if ((wal_log_hints || DataChecksumsEnabled()) && XLogCheckBufferNeedsBackup(prstate.buffer)) {
            do_freeze = true;
          }
        }
      }
    }
  }
  if (do_freeze) {
    // Validate the tuples we will be freezing before entering the
    // critical section.
    heap_pre_freeze_checks(prstate.buffer, firstOf(prstate.frozen), prstate.nfrozen);
  } else if (prstate.nfrozen > 0) {
    // The page contained some tuples that were not already frozen, and we
    // chose not to freeze them now.  The page won't be all-frozen then.
    prstate.set_all_frozen = false;
    prstate.nfrozen = 0; // avoid miscounts in instrumentation
  }
  // We have no freeze plans to execute.  The page might already be
  // all-frozen (perhaps only following pruning), though.  Such pages
  // can be marked all-frozen in the VM by our caller, even though none
  // of its tuples were newly frozen here.
  return do_freeze;
}

/**
 * Emit a warning about and fix visibility map corruption on the given page.
 *
 * The caller specifies the type of corruption it has already detected via
 * corruption_type, so that we can emit the appropriate warning. All cases
 * result in the VM bits being cleared; corruption types where PD_ALL_VISIBLE
 * is incorrectly set also clear PD_ALL_VISIBLE.
 *
 * Must be called while holding an exclusive lock on the heap buffer. Dead
 * items and not all-visible tuples must have been discovered under that same
 * lock. Although we do not hold a lock on the VM buffer, it is pinned, and
 * the heap buffer is exclusively locked, ensuring that no other backend can
 * update the VM bits corresponding to this heap page.
 *
 * This function makes changes to the VM and, potentially, the heap page, but
 * it does not need to be done in a critical section.
 */
export function heap_page_fix_vm_corruption(prstate: PruneState, offnum: OffsetNumber, corruption_type: number): void {
  const relname: Ptr = prstate.relation.rd_rel.relname.data;
  let do_clear_vm: boolean = false;
  let do_clear_heap: boolean = false;
  switch (corruption_type) {
    case VM_CORRUPT_LPDEAD:
      ereport(19, $c, 895, 'heap_page_fix_vm_corruption')?.(errcode(16779816), errmsg("dead line pointer found on page marked all-visible"), errcontext_msg("relation \"%s\", page %u, tuple %u", relname, prstate.block, offnum));
      do_clear_vm = true;
      do_clear_heap = true;
      break;
    case VM_CORRUPT_TUPLE_VISIBILITY:
      // A HEAPTUPLE_LIVE tuple on an all-visible page can appear to not
      // be visible to everyone when
      // GetOldestNonRemovableTransactionId() returns a conservative
      // value that's older than the real safe xmin. That is not
      // corruption -- the PD_ALL_VISIBLE flag is still correct.
      //
      // However, dead tuple versions, in-progress inserts, and
      // in-progress deletes should never appear on a page marked
      // all-visible. That indicates real corruption. PD_ALL_VISIBLE
      // should have been cleared by the DML operation that deleted or
      // inserted the tuple.
      ereport(19, $c, 919, 'heap_page_fix_vm_corruption')?.(errcode(16779816), errmsg("tuple not visible to all transactions found on page marked all-visible"), errcontext_msg("relation \"%s\", page %u, tuple %u", relname, prstate.block, offnum));
      do_clear_vm = true;
      do_clear_heap = true;
      break;
    case VM_CORRUPT_MISSING_PAGE_HINT:
      // As of PostgreSQL 9.2, the visibility map bit should never be
      // set if the page-level bit is clear. However, for vacuum, it's
      // possible that the bit got cleared after
      // heap_vac_scan_next_block() was called, so we must recheck now
      // that we have the buffer lock before concluding that the VM is
      // corrupt.
      ereport(19, $c, 940, 'heap_page_fix_vm_corruption')?.(errcode(16779816), errmsg("page is not marked all-visible but visibility map bit is set"), errcontext_msg("relation \"%s\", page %u", relname, prstate.block));
      do_clear_vm = true;
      break;
  }
  // Avoid marking the buffer dirty if PD_ALL_VISIBLE is already clear
  if (do_clear_heap) {
    PageClearAllVisible(prstate.page);
    MarkBufferDirtyHint(prstate.buffer, true);
  }
  if (do_clear_vm) {
    LockBuffer(prstate.vmbuffer, BUFFER_LOCK_EXCLUSIVE);
    // This VM clear is not WAL-logged, so its return value is not needed.
    visibilitymap_clear(prstate.relation, prstate.block, prstate.vmbuffer, VISIBILITYMAP_VALID_BITS);
    LockBuffer(prstate.vmbuffer, BUFFER_LOCK_UNLOCK);
    prstate.old_vmbits = 0;
  }
}

/**
 * Decide whether to set the visibility map bits (all-visible and all-frozen)
 * for the current page using information from the PruneState and VM.
 *
 * This function does not actually set the VM bits or page-level visibility
 * hint, PD_ALL_VISIBLE.
 *
 * This should be called only after do_freeze has been decided (and do_prune
 * has been set), as these factor into our heuristic-based decision.
 *
 * Returns true if one or both VM bits should be set and false otherwise.
 */
export function heap_page_will_set_vm(prstate: PruneState, reason: PruneReason, do_prune: boolean, do_freeze: boolean): boolean {
  if (!prstate.attempt_set_vm) {
    return false;
  }
  if (!prstate.set_all_visible) {
    return false;
  }
  // If this is an on-access call and we're not actually pruning or
  // freezing, consider whether setting the VM would cost us an additional
  // heap page FPI. If the relation isn't WAL-logged, or if hint bits are
  // not WAL-logged, setting the VM won't include a heap page FPI (the
  // latter passes REGBUF_NO_IMAGE for the heap page), apart from a page
  // that has never been WAL-logged, which we don't bother about here.
  if (reason === PRUNE_ON_ACCESS && !do_prune && !do_freeze && (prstate.relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || prstate.relation.rd_createSubid === 0 && prstate.relation.rd_firstRelfilelocatorSubid === 0)) && (wal_log_hints || DataChecksumsEnabled())) {
    // Because the page is known to be all-visible, we will clear
    // pd_prune_xid regardless of whether we actually set the page
    // all-visible in the VM. That clear is a hint update which is not
    // WAL-logged, other than an FPI for torn-page protection, so in some
    // cases we want to avoid setting the VM if doing so would cost us a
    // heap page FPI that clearing pd_prune_xid wouldn't have.
    //
    // Since hint bits are WAL-logged, if the buffer is clean, clearing
    // pd_prune_xid will already emit a heap page FPI if one is needed, so
    // there's no reason to avoid setting the VM.
    //
    // However, if the heap buffer is already dirty, clearing pd_prune_xid
    // will never emit an FPI. So avoid setting the VM if the page hasn't
    // been WAL-logged since the current checkpoint began, as the record
    // setting the VM would then include a heap page FPI.
    if (BufferIsDirty(prstate.buffer) && XLogCheckBufferNeedsBackup(prstate.buffer)) {
      prstate.set_all_visible = prstate.set_all_frozen = false;
      return false;
    }
  }
  prstate.new_vmbits = VISIBILITYMAP_ALL_VISIBLE;
  if (prstate.set_all_frozen) {
    prstate.new_vmbits |= VISIBILITYMAP_ALL_FROZEN;
  }
  if (prstate.new_vmbits === prstate.old_vmbits) {
    prstate.new_vmbits = 0;
    return false;
  }
  return true;
}

/**
 * If the page is already all-frozen, or already all-visible and freezing
 * won't be attempted, there is no remaining work and we can use the fast path
 * to avoid the expensive overhead of heap_page_prune_and_freeze().
 *
 * This can happen when the page has a stale prune hint, or if VACUUM is
 * scanning an already all-frozen page due to SKIP_PAGES_THRESHOLD.
 *
 * The caller must already have examined the visibility map and saved the
 * status of the page's VM bits in prstate->old_vmbits. Caller must hold a
 * content lock on the heap page since it will examine line pointers.
 *
 * Before calling prune_freeze_fast_path(), the caller should first
 * check for and fix any discrepancy between the page-level visibility hint
 * and the visibility map. Otherwise, the fast path will always prevent us
 * from getting them in sync. Note that if there are tuples on the page that
 * are not visible to all but the VM is incorrectly marked
 * all-visible/all-frozen, we will not get the chance to fix that corruption
 * when using the fast path.
 */
export function prune_freeze_fast_path(prstate: PruneState, presult: PruneFreezeResult): void {
  const maxoff: OffsetNumber = PageGetMaxOffsetNumber(prstate.page);
  const page: Ptr = prstate.page;
  // We'll fill in presult for the caller
  presult.$zero();
  // Clear any stale prune hint
  if (PageGetPruneXid(page) !== 0) {
    PageHeaderData.of(page).pd_prune_xid = 0;
    MarkBufferDirtyHint(prstate.buffer, true);
  }
  if (PageIsEmpty(page)) {
    return;
  }
  // Since the page is all-visible, a count of the normal ItemIds on the
  // page should be sufficient for vacuum's live tuple count.
  for (let off: OffsetNumber = FirstOffsetNumber; off <= maxoff; off = 1 + off & 0xffff) {
    const lp: ItemIdData = PageGetItemId(page, off);
    if (!((lp.lp_flags | 0) !== 0)) {
      continue;
    }
    presult.hastup = true;
    if ((lp.lp_flags | 0) === 1) {
      prstate.live_tuples++;
    }
  }
  presult.live_tuples = prstate.live_tuples;
}

/**
 * Prune and repair fragmentation and potentially freeze tuples on the
 * specified page. If the page's visibility status has changed, update it in
 * the VM.
 *
 * Caller must have pin and buffer cleanup lock on the page.  Note that we
 * don't update the FSM information for page on caller's behalf.  Caller might
 * also need to account for a reduction in the length of the line pointer
 * array following array truncation by us.
 *
 * params contains the input parameters used to control freezing and pruning
 * behavior. See the definition of PruneFreezeParams for more on what each
 * parameter does.
 *
 * If the HEAP_PAGE_PRUNE_FREEZE option is set in params, we will freeze
 * tuples if it's required in order to advance relfrozenxid / relminmxid, or
 * if it's considered advantageous for overall system performance to do so
 * now.  The 'params.cutoffs', 'presult', 'new_relfrozen_xid' and
 * 'new_relmin_mxid' arguments are required when freezing.
 *
 * A vmbuffer corresponding to the heap page is also passed and if the page is
 * found to be all-visible/all-frozen, we will set it in the VM.
 *
 * presult contains output parameters needed by callers, such as the number of
 * tuples removed and the offsets of dead items on the page after pruning.
 * heap_page_prune_and_freeze() is responsible for initializing it.  Required
 * by all callers.
 *
 * off_loc is the offset location required by the caller to use in error
 * callback.
 *
 * new_relfrozen_xid and new_relmin_mxid must be provided by the caller if the
 * HEAP_PAGE_PRUNE_FREEZE option is set in params.  On entry, they contain the
 * oldest XID and multi-XID seen on the relation so far.  They will be updated
 * with the oldest values present on the page after pruning.  After processing
 * the whole relation, VACUUM can use these values as the new
 * relfrozenxid/relminmxid for the relation.
 */
let heap_page_prune_and_freeze$prstate: PruneState = null;

export function heap_page_prune_and_freeze(params: PruneFreezeParams, presult: PruneFreezeResult, off_loc: Arr<OffsetNumber>, new_relfrozen_xid: Arr<TransactionId>, new_relmin_mxid: Arr<MultiXactId>): void {
  const prstate = heap_page_prune_and_freeze$prstate ??= new PruneState();
  let do_freeze: boolean = false;
  let do_prune: boolean = false;
  let do_hint_prune: boolean = false;
  let do_set_vm: boolean = false;
  let did_tuple_hint_fpi: boolean = false;
  const fpi_before: bigint = BigInt(pgWalUsage.wal_fpi);
  let conflict_xid: TransactionId = 0;
  // Initialize prstate
  prune_freeze_setup(params, new_relfrozen_xid, new_relmin_mxid, presult, prstate);
  // If the VM is set but PD_ALL_VISIBLE is clear, fix that corruption
  // before pruning and freezing so that the page and VM start out in a
  // consistent state.
  if ((prstate.old_vmbits & VISIBILITYMAP_VALID_BITS) !== 0 && !PageIsAllVisible(prstate.page)) {
    heap_page_fix_vm_corruption(prstate, InvalidOffsetNumber, VM_CORRUPT_MISSING_PAGE_HINT);
  }
  // If the page is already all-frozen, or already all-visible when freezing
  // is not being attempted, take the fast path, skipping pruning and
  // freezing code entirely. This must be done after fixing any discrepancy
  // between the page-level visibility hint and the VM, since that may have
  // cleared old_vmbits.
  if ((params.options & HEAP_PAGE_PRUNE_ALLOW_FAST_PATH) !== 0 && ((prstate.old_vmbits & VISIBILITYMAP_ALL_FROZEN) !== 0 || (prstate.old_vmbits & VISIBILITYMAP_ALL_VISIBLE) !== 0 && !prstate.attempt_freeze)) {
    prune_freeze_fast_path(prstate, presult);
    return;
  }
  // Examine all line pointers and tuple visibility information to determine
  // which line pointers should change state and which tuples may be frozen.
  // Prepare queue of state changes to later be executed in a critical
  // section.
  prune_freeze_plan(prstate, off_loc);
  // After processing all the live tuples on the page, if the newest xmin
  // amongst them may be considered running by any snapshot, the page cannot
  // be all-visible. This should be done before determining whether or not
  // to opportunistically freeze.
  if (prstate.set_all_visible && prstate.newest_live_xid >= 3 && GlobalVisTestXidConsideredRunning(prstate.vistest, prstate.newest_live_xid, true)) {
    prstate.set_all_visible = prstate.set_all_frozen = false;
  }
  // If checksums are enabled, calling heap_prune_satisfies_vacuum() while
  // checking tuple visibility information in prune_freeze_plan() may have
  // caused an FPI to be emitted.
  did_tuple_hint_fpi = fpi_before !== BigInt(pgWalUsage.wal_fpi);
  do_prune = prstate.nredirected > 0 || prstate.ndead > 0 || prstate.nunused > 0;
  // Even if we don't prune anything, if we found a new value for the
  // pd_prune_xid field or the page was marked full, we will update the hint
  // bit.
  do_hint_prune = PageGetPruneXid(prstate.page) !== prstate.new_prune_xid || PageIsFull(prstate.page);
  // Decide if we want to go ahead with freezing according to the freeze
  // plans we prepared, or not.
  do_freeze = heap_page_will_freeze(did_tuple_hint_fpi, do_prune, do_hint_prune, prstate);
  // While scanning the line pointers, we did not clear
  // set_all_visible/set_all_frozen when encountering LP_DEAD items because
  // we wanted the decision whether or not to freeze the page to be
  // unaffected by the short-term presence of LP_DEAD items.  These LP_DEAD
  // items are effectively assumed to be LP_UNUSED items in the making.  It
  // doesn't matter which vacuum heap pass (initial pass or final pass) ends
  // up setting the page all-frozen, as long as the ongoing VACUUM does it.
  //
  // Now that we finished determining whether or not to freeze the page,
  // update set_all_visible and set_all_frozen so that they reflect the true
  // state of the page for setting PD_ALL_VISIBLE and VM bits.
  if (prstate.lpdead_items > 0) {
    prstate.set_all_visible = prstate.set_all_frozen = false;
  }
  do_set_vm = heap_page_will_set_vm(prstate, params.reason, do_prune, do_freeze);
  // new_vmbits should be 0 regardless of whether or not the page is
  // all-visible if we do not intend to set the VM.
  // The snapshot conflict horizon for the whole record is the most
  // conservative (newest) horizon required by any change in the record.
  conflict_xid = InvalidTransactionId;
  if (do_set_vm) {
    conflict_xid = prstate.newest_live_xid;
  }
  if (do_freeze && TransactionIdFollows(prstate.pagefrz.FreezePageConflictXid, conflict_xid)) {
    conflict_xid = prstate.pagefrz.FreezePageConflictXid;
  }
  if (do_prune && TransactionIdFollows(prstate.latest_xid_removed, conflict_xid)) {
    conflict_xid = prstate.latest_xid_removed;
  }
  // Lock vmbuffer before entering a critical section
  if (do_set_vm) {
    LockBuffer(prstate.vmbuffer, BUFFER_LOCK_EXCLUSIVE);
  }
  // Any error while applying the changes is critical
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  if (do_hint_prune) {
    // Update the page's pd_prune_xid field to either zero, or the lowest
    // XID of any soon-prunable tuple.
    PageHeaderData.of(prstate.page).pd_prune_xid = prstate.new_prune_xid;
    // Also clear the "page is full" flag, since there's no point in
    // repeating the prune/defrag process until something else happens to
    // the page.
    PageClearFull(prstate.page);
    // If that's all we had to do to the page, this is a non-WAL-logged
    // hint. If we are going to freeze or prune the page or set
    // PD_ALL_VISIBLE, we will mark the buffer dirty below.
    //
    // Setting PD_ALL_VISIBLE is fully WAL-logged because it is forbidden
    // for the VM to be set and PD_ALL_VISIBLE to be clear.
    if (!do_freeze && !do_prune && !do_set_vm) {
      MarkBufferDirtyHint(prstate.buffer, true);
    }
  }
  if (do_prune || do_freeze || do_set_vm) {
    // Apply the planned item changes and repair page fragmentation.
    if (do_prune) {
      heap_page_prune_execute(prstate.buffer, false, prstate.redirected, prstate.nredirected, prstate.nowdead, prstate.ndead, prstate.nowunused, prstate.nunused);
    }
    if (do_freeze) {
      heap_freeze_prepared_tuples(prstate.buffer, firstOf(prstate.frozen), prstate.nfrozen);
    }
    // Set the visibility map and page visibility hint
    if (do_set_vm) {
      // While it is valid for PD_ALL_VISIBLE to be set when the
      // corresponding VM bit is clear, we strongly prefer to keep them
      // in sync.
      //
      // The heap buffer must be marked dirty before adding it to the
      // WAL chain when setting the VM. We don't worry about
      // unnecessarily dirtying the heap buffer if PD_ALL_VISIBLE is
      // already set, though. It is extremely rare to have a clean heap
      // buffer with PD_ALL_VISIBLE already set and the VM bits clear,
      // so there is no point in optimizing it.
      PageSetAllVisible(prstate.page);
      PageHeaderData.of(prstate.page).pd_prune_xid = 0;
      visibilitymap_set(prstate.block, prstate.vmbuffer, prstate.new_vmbits, setPlain(RelFileLocator.alloc(), prstate.relation.rd_locator, 12));
    }
    MarkBufferDirty(prstate.buffer);
    // Emit a WAL XLOG_HEAP2_PRUNE* record showing what we did
    if (prstate.relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || prstate.relation.rd_createSubid === 0 && prstate.relation.rd_firstRelfilelocatorSubid === 0)) {
      log_heap_prune_and_freeze(prstate.relation, prstate.buffer, do_set_vm ? prstate.vmbuffer : InvalidBuffer, (do_set_vm ? prstate.new_vmbits : 0) & 0xff, conflict_xid, do_prune, params.reason, firstOf(prstate.frozen), prstate.nfrozen, prstate.redirected, prstate.nredirected, prstate.nowdead, prstate.ndead, prstate.nowunused, prstate.nunused);
      // cleanup lock
    }
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  if (do_set_vm) {
    LockBuffer(prstate.vmbuffer, BUFFER_LOCK_UNLOCK);
  }
  // During its second pass over the heap, VACUUM calls
  // heap_page_would_be_all_visible() to determine whether a page is
  // all-visible and all-frozen. The logic here is similar. After completing
  // pruning and freezing, use an assertion to verify that our results
  // remain consistent with heap_page_would_be_all_visible(). It's also a
  // valuable cross-check of the page state after pruning and freezing.
  // Copy information back for caller
  presult.ndeleted = prstate.ndeleted;
  presult.nnewlpdead = prstate.ndead;
  presult.nfrozen = prstate.nfrozen;
  presult.live_tuples = prstate.live_tuples;
  presult.recently_dead_tuples = prstate.recently_dead_tuples;
  presult.hastup = prstate.hastup;
  presult.lpdead_items = prstate.lpdead_items;
  // the presult->deadoffsets array was already filled in
  presult.newly_all_visible = false;
  presult.newly_all_frozen = false;
  presult.newly_all_visible_frozen = false;
  if (do_set_vm) {
    if ((prstate.old_vmbits & VISIBILITYMAP_ALL_VISIBLE) === 0) {
      presult.newly_all_visible = true;
      if (prstate.set_all_frozen) {
        presult.newly_all_visible_frozen = true;
      }
    } else if ((prstate.old_vmbits & VISIBILITYMAP_ALL_FROZEN) === 0 && prstate.set_all_frozen) {
      presult.newly_all_frozen = true;
    }
  }
  if (prstate.attempt_freeze) {
    if (presult.nfrozen > 0) {
      new_relfrozen_xid[0] = prstate.pagefrz.FreezePageRelfrozenXid;
      new_relmin_mxid[0] = prstate.pagefrz.FreezePageRelminMxid;
    } else {
      new_relfrozen_xid[0] = prstate.pagefrz.NoFreezePageRelfrozenXid;
      new_relmin_mxid[0] = prstate.pagefrz.NoFreezePageRelminMxid;
    }
  }
}

/** Perform visibility checks for heap pruning. */
export function heap_prune_satisfies_vacuum(prstate: PruneState, tup: HeapTupleData): HTSV_Result {
  let res: HTSV_Result = 0;
  const dead_after = [0];
  res = HeapTupleSatisfiesVacuumHorizon(tup, prstate.buffer, dead_after);
  if (res !== HEAPTUPLE_RECENTLY_DEAD) {
    return res;
  }
  // For VACUUM, we must be sure to prune tuples with xmax older than
  // OldestXmin -- a visibility cutoff determined at the beginning of
  // vacuuming the relation. OldestXmin is used for freezing determination
  // and we cannot freeze dead tuples' xmaxes.
  if (prstate.cutoffs !== null && prstate.cutoffs.OldestXmin !== 0 && ((dead_after[0] - prstate.cutoffs.OldestXmin) >>> 0 | 0) < 0) {
    return HEAPTUPLE_DEAD;
  }
  // Determine whether or not the tuple is considered dead when compared
  // with the provided GlobalVisState. On-access pruning does not provide
  // VacuumCutoffs. And for vacuum, even if the tuple's xmax is not older
  // than OldestXmin, GlobalVisTestIsRemovableXid() could find the row dead
  // if the GlobalVisState has been updated since the beginning of vacuuming
  // the relation.
  if (GlobalVisTestIsRemovableXid(prstate.vistest, dead_after[0], true)) {
    return HEAPTUPLE_DEAD;
  }
  return res;
}

/**
 * Pruning calculates tuple visibility once and saves the results in an array
 * of int8.  See PruneState.htsv for details.  This helper function is meant
 * to guard against examining visibility status array members which have not
 * yet been computed.
 */
export function htsv_get_valid_status(status: number): HTSV_Result {
  return status >>> 0;
}

/**
 * Prune specified line pointer or a HOT chain originating at line pointer.
 *
 * Tuple visibility information is provided in prstate->htsv.
 *
 * If the item is an index-referenced tuple (i.e. not a heap-only tuple),
 * the HOT chain is pruned by removing all DEAD tuples at the start of the HOT
 * chain.  We also prune any RECENTLY_DEAD tuples preceding a DEAD tuple.
 * This is OK because a RECENTLY_DEAD tuple preceding a DEAD tuple is really
 * DEAD, our visibility test is just too coarse to detect it.
 *
 * Pruning must never leave behind a DEAD tuple that still has tuple storage.
 * VACUUM isn't prepared to deal with that case.
 *
 * The root line pointer is redirected to the tuple immediately after the
 * latest DEAD tuple.  If all tuples in the chain are DEAD, the root line
 * pointer is marked LP_DEAD.  (This includes the case of a DEAD simple
 * tuple, which we treat as a chain of length 1.)
 *
 * We don't actually change the page here. We just add entries to the arrays in
 * prstate showing the changes to be made.  Items to be redirected are added
 * to the redirected[] array (two entries per redirection); items to be set to
 * LP_DEAD state are added to nowdead[]; and items to be set to LP_UNUSED
 * state are added to nowunused[].  We perform bookkeeping of live tuples,
 * visibility etc. based on what the page will look like after the changes
 * applied.  All that bookkeeping is performed in the heap_prune_record_*()
 * subroutines.  The division of labor is that heap_prune_chain() decides the
 * fate of each tuple, ie. whether it's going to be removed, redirected or
 * left unchanged, and the heap_prune_record_*() subroutines update PruneState
 * based on that outcome.
 */
let heap_prune_chain$chainitems: Arr<OffsetNumber> = null;

export function heap_prune_chain(maxoff: OffsetNumber, rootoffnum: OffsetNumber, prstate: PruneState): void {
  let priorXmax: TransactionId = 0;
  let rootlp: ItemIdData = null;
  let offnum: OffsetNumber = 0;
  let chainitems: Arr<OffsetNumber>;
  let page: Ptr = null;
  let ndeadchain: number = 0;
  let nchain: number = 0;
  process_chain: {
    priorXmax = InvalidTransactionId;
    chainitems = heap_prune_chain$chainitems ??= numbers(Uint16Array, 291);
    page = prstate.page;
    // After traversing the HOT chain, ndeadchain is the index in chainitems
    // of the first live successor after the last dead item.
    ndeadchain = 0;
    nchain = 0;
    rootlp = PageGetItemId(page, rootoffnum);
    // Start from the root tuple
    offnum = rootoffnum;
    // while not end of the chain
    for (;;) {
      let htup: HeapTupleHeaderData = null;
      let lp: ItemIdData = null;
      // Sanity check (pure paranoia)
      if (offnum < FirstOffsetNumber) {
        break;
      }
      // An offset past the end of page's line pointer array is possible
      // when the array was truncated (original item must have been unused)
      if (offnum > maxoff) {
        break;
      }
      // If item is already processed, stop --- it must not be same chain
      if (prstate.processed[offnum]) {
        break;
      }
      lp = PageGetItemId(page, offnum);
      // Unused item obviously isn't part of the chain. Likewise, a dead
      // line pointer can't be part of the chain.  Both of those cases were
      // already marked as processed.
      // If we are looking at the redirected root line pointer, jump to the
      // first normal tuple in the chain.  If we find a redirect somewhere
      // else, stop --- it must not be same chain.
      if ((lp.lp_flags | 0) === 2) {
        if (nchain > 0) {
          break;
        }
        // not at start of chain
        chainitems[nchain++] = offnum;
        offnum = rootlp.lp_off & 0xffff;
        continue;
      }
      htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
      // Check the tuple XMIN against prior XMAX, if any
      if (priorXmax !== 0 && HeapTupleHeaderGetXmin(htup) !== priorXmax) {
        break;
      }
      // OK, this tuple is indeed a member of the chain.
      chainitems[nchain++] = offnum;
      switch (htsv_get_valid_status(prstate.htsv.$i8(offnum))) {
        case HEAPTUPLE_DEAD:
          // Remember the last DEAD tuple seen
          ndeadchain = nchain;
          HeapTupleHeaderAdvanceConflictHorizon(htup, prstate.latest_xid_removed$);
          // Advance to next chain member
          break;
        case HEAPTUPLE_RECENTLY_DEAD:
          // We don't need to advance the conflict horizon for
          // RECENTLY_DEAD tuples, even if we are removing them.  This
          // is because we only remove RECENTLY_DEAD tuples if they
          // precede a DEAD tuple, and the DEAD tuple must have been
          // inserted by a newer transaction than the RECENTLY_DEAD
          // tuple by virtue of being later in the chain.  We will have
          // advanced the conflict horizon for the DEAD tuple.
          // Advance past RECENTLY_DEAD tuples just in case there's a
          // DEAD one after them.  We have to make sure that we don't
          // miss any DEAD tuples, since DEAD tuples that still have
          // tuple storage after pruning will confuse VACUUM.
          break;
        case HEAPTUPLE_DELETE_IN_PROGRESS:
        case HEAPTUPLE_LIVE:
        case HEAPTUPLE_INSERT_IN_PROGRESS:
          break process_chain;
        default:
          throw elog(21, $c, 1660, 'heap_prune_chain')("unexpected HeapTupleSatisfiesVacuum result");
          break process_chain;
      }
      // If the tuple is not HOT-updated, then we are at the end of this
      // HOT-update chain.
      if (!HeapTupleHeaderIsHotUpdated(htup)) {
        break process_chain;
      }
      // HOT implies it can't have moved to different partition
      // Advance to next chain member.
      offnum = ItemPointerGetOffsetNumber(htup.t_ctid);
      priorXmax = HeapTupleHeaderGetUpdateXid(htup);
    }
    if ((rootlp.lp_flags | 0) === 2 && nchain < 2) {
      // We found a redirect item that doesn't point to a valid follow-on
      // item.  This can happen if the loop in heap_page_prune_and_freeze()
      // caused us to visit the dead successor of a redirect item before
      // visiting the redirect item.  We can clean up by setting the
      // redirect item to LP_DEAD state or LP_UNUSED if the caller
      // indicated.
      heap_prune_record_dead_or_unused(prstate, rootoffnum, false);
      return;
    }
  }
  if (ndeadchain === 0) {
    // No DEAD tuple was found, so the chain is entirely composed of
    // normal, unchanged tuples.  Leave it alone.
    let i: number = 0;
    if ((rootlp.lp_flags | 0) === 2) {
      heap_prune_record_unchanged_lp_redirect(prstate, rootoffnum);
      i++;
    }
    for (; i < nchain; i++) {
      heap_prune_record_unchanged_lp_normal(prstate, chainitems[i]);
    }
  } else if (ndeadchain === nchain) {
    // The entire chain is dead.  Mark the root line pointer LP_DEAD, and
    // fully remove the other tuples in the chain.
    heap_prune_record_dead_or_unused(prstate, rootoffnum, (rootlp.lp_flags | 0) === 1);
    for (let i: number = 1; i < nchain; i++) {
      heap_prune_record_unused(prstate, chainitems[i], true);
    }
  } else {
    // We found a DEAD tuple in the chain.  Redirect the root line pointer
    // to the first non-DEAD tuple, and mark as unused each intermediate
    // item that we are able to remove from the chain.
    heap_prune_record_redirect(prstate, rootoffnum, chainitems[ndeadchain], (rootlp.lp_flags | 0) === 1);
    for (let i: number = 1; i < ndeadchain; i++) {
      heap_prune_record_unused(prstate, chainitems[i], true);
    }
    // the rest of tuples in the chain are normal, unchanged tuples
    for (let i: number = ndeadchain; i < nchain; i++) {
      heap_prune_record_unchanged_lp_normal(prstate, chainitems[i]);
    }
  }
}

/** Record lowest soon-prunable XID */
export function heap_prune_record_prunable(prstate: PruneState, xid: TransactionId, offnum: OffsetNumber): void {
  // This should exactly match the PageSetPrunable macro.  We can't store
  // directly into the page header yet, so we update working state.
  if (prstate.new_prune_xid === 0 || TransactionIdPrecedes(xid, prstate.new_prune_xid)) {
    prstate.new_prune_xid = xid;
  }
  // It's incorrect for a page to be marked all-visible if it contains
  // prunable items.
  if (PageIsAllVisible(prstate.page)) {
    heap_page_fix_vm_corruption(prstate, offnum, VM_CORRUPT_TUPLE_VISIBILITY);
  }
}

/** Record line pointer to be redirected */
export function heap_prune_record_redirect(prstate: PruneState, offnum: OffsetNumber, rdoffnum: OffsetNumber, was_normal: boolean): void {
  prstate.processed[offnum] = true;
  // Do not mark the redirect target here.  It needs to be counted
  // separately as an unchanged tuple.
  prstate.redirected[prstate.nredirected * 2] = offnum;
  prstate.redirected[prstate.nredirected * 2 + 1] = rdoffnum;
  prstate.nredirected++;
  // If the root entry had been a normal tuple, we are deleting it, so count
  // it in the result.  But changing a redirect (even to DEAD state) doesn't
  // count.
  if (was_normal) {
    prstate.ndeleted++;
  }
  prstate.hastup = true;
}

/** Record line pointer to be marked dead */
export function heap_prune_record_dead(prstate: PruneState, offnum: OffsetNumber, was_normal: boolean): void {
  prstate.processed[offnum] = true;
  prstate.nowdead[prstate.ndead] = offnum;
  prstate.ndead++;
  // Deliberately delay unsetting set_all_visible and set_all_frozen until
  // later during pruning. Removable dead tuples shouldn't preclude freezing
  // the page.
  // Record the dead offset for vacuum
  prstate.deadoffsets[prstate.lpdead_items++] = offnum;
  // If the root entry had been a normal tuple, we are deleting it, so count
  // it in the result.  But changing a redirect (even to DEAD state) doesn't
  // count.
  if (was_normal) {
    prstate.ndeleted++;
  }
}

/**
 * Depending on whether or not the caller set mark_unused_now to true, record that a
 * line pointer should be marked LP_DEAD or LP_UNUSED. There are other cases in
 * which we will mark line pointers LP_UNUSED, but we will not mark line
 * pointers LP_DEAD if mark_unused_now is true.
 */
export function heap_prune_record_dead_or_unused(prstate: PruneState, offnum: OffsetNumber, was_normal: boolean): void {
  // If the caller set mark_unused_now to true, we can remove dead tuples
  // during pruning instead of marking their line pointers dead. Set this
  // tuple's line pointer LP_UNUSED. We hint that this option is less
  // likely.
  if (prstate.mark_unused_now) {
    heap_prune_record_unused(prstate, offnum, was_normal);
  } else {
    heap_prune_record_dead(prstate, offnum, was_normal);
  }
  // It's incorrect for the page to be set all-visible if it contains dead
  // items. Fix that on the heap page and check the VM for corruption as
  // well. Do that here rather than in heap_prune_record_dead() so we also
  // cover tuples that are directly marked LP_UNUSED via mark_unused_now.
  if (PageIsAllVisible(prstate.page)) {
    heap_page_fix_vm_corruption(prstate, offnum, VM_CORRUPT_LPDEAD);
  }
}

/** Record line pointer to be marked unused */
export function heap_prune_record_unused(prstate: PruneState, offnum: OffsetNumber, was_normal: boolean): void {
  prstate.processed[offnum] = true;
  prstate.nowunused[prstate.nunused] = offnum;
  prstate.nunused++;
  // If the root entry had been a normal tuple, we are deleting it, so count
  // it in the result.  But changing a redirect (even to DEAD state) doesn't
  // count.
  if (was_normal) {
    prstate.ndeleted++;
  }
}

/** Record an unused line pointer that is left unchanged. */
export function heap_prune_record_unchanged_lp_unused(prstate: PruneState, offnum: OffsetNumber): void {
  prstate.processed[offnum] = true;
}

/**
 * Record line pointer that is left unchanged.  We consider freezing it, and
 * update bookkeeping of tuple counts and page visibility.
 */
export function heap_prune_record_unchanged_lp_normal(prstate: PruneState, offnum: OffsetNumber): void {
  let htup: HeapTupleHeaderData = null;
  let xmin: TransactionId = 0;
  const page: Ptr = prstate.page;
  prstate.processed[offnum] = true;
  prstate.hastup = true; // the page is not empty
  // The criteria for counting a tuple as live in this block need to match
  // what analyze.c's acquire_sample_rows() does, otherwise VACUUM and
  // ANALYZE may produce wildly different reltuples values, e.g. when there
  // are many recently-dead tuples.
  //
  // The logic here is a bit simpler than acquire_sample_rows(), as VACUUM
  // can't run inside a transaction block, which makes some cases impossible
  // (e.g. in-progress insert from the same transaction).
  //
  // HEAPTUPLE_DEAD are handled by the other heap_prune_record_*()
  // subroutines.  They don't count dead items like acquire_sample_rows()
  // does, because we assume that all dead items will become LP_UNUSED
  // before VACUUM finishes.  This difference is only superficial.  VACUUM
  // effectively agrees with ANALYZE about DEAD items, in the end.  VACUUM
  // won't remember LP_DEAD items, but only because they're not supposed to
  // be left behind when it is done. (Cases where we bypass index vacuuming
  // will violate this optimistic assumption, but the overall impact of that
  // should be negligible.)
  htup = HeapTupleHeaderData.of(PageGetItem(page, PageGetItemId(page, offnum)));
  switch (prstate.htsv.$i8(offnum)) {
    case HEAPTUPLE_LIVE:
      // Count it as live.  Not only is this natural, but it's also what
      // acquire_sample_rows() does.
      prstate.live_tuples++;
      // Is the tuple definitely visible to all transactions?
      //
      // NB: Like with per-tuple hint bits, we can't set the
      // PD_ALL_VISIBLE flag if the inserter committed asynchronously.
      // See SetHintBits for more info.  Check that the tuple is hinted
      // xmin-committed because of that.
      if (!HeapTupleHeaderXminCommitted(htup)) {
        prstate.set_all_visible = false;
        prstate.set_all_frozen = false;
        break;
      }
      // The inserter definitely committed. But we don't know if it is
      // old enough that everyone sees it as committed. Later, after
      // processing all the tuples on the page, we'll check if there is
      // any snapshot that still considers the newest xid on the page to
      // be running. If so, we don't consider the page all-visible.
      xmin = HeapTupleHeaderGetXmin(htup);
      // Track newest xmin on page.
      if (TransactionIdFollows(xmin, prstate.newest_live_xid) && xmin >= 3) {
        prstate.newest_live_xid = xmin;
      }
      break;
    case HEAPTUPLE_RECENTLY_DEAD:
      prstate.recently_dead_tuples++;
      prstate.set_all_visible = false;
      prstate.set_all_frozen = false;
      // This tuple will soon become DEAD.  Update the hint field so
      // that the page is reconsidered for pruning in future.
      heap_prune_record_prunable(prstate, HeapTupleHeaderGetUpdateXid(htup), offnum);
      break;
    case HEAPTUPLE_INSERT_IN_PROGRESS:
      // We do not count these rows as live, because we expect the
      // inserting transaction to update the counters at commit, and we
      // assume that will happen only after we report our results.  This
      // assumption is a bit shaky, but it is what acquire_sample_rows()
      // does, so be consistent.
      prstate.set_all_visible = false;
      prstate.set_all_frozen = false;
      // Though there is nothing "prunable" on the page, we maintain
      // pd_prune_xid for inserts so that we have the opportunity to
      // mark them all-visible during the next round of pruning.
      heap_prune_record_prunable(prstate, HeapTupleHeaderGetXmin(htup), offnum);
      break;
    case HEAPTUPLE_DELETE_IN_PROGRESS:
      // This an expected case during concurrent vacuum.  Count such
      // rows as live.  As above, we assume the deleting transaction
      // will commit and update the counters after we report.
      prstate.live_tuples++;
      prstate.set_all_visible = false;
      prstate.set_all_frozen = false;
      // This tuple may soon become DEAD.  Update the hint field so that
      // the page is reconsidered for pruning in future.
      heap_prune_record_prunable(prstate, HeapTupleHeaderGetUpdateXid(htup), offnum);
      break;
    default:
      // DEAD tuples should've been passed to heap_prune_record_dead()
      // or heap_prune_record_unused() instead.
      throw elog(21, $c, 2028, 'heap_prune_record_unchanged_lp_normal')("unexpected HeapTupleSatisfiesVacuum result %d", prstate.htsv.$i8(offnum));
      break;
  }
  // Consider freezing any normal tuples which will not be removed
  if (prstate.attempt_freeze) {
    const totally_frozen = [false];
    if (heap_prepare_freeze_tuple(htup, prstate.cutoffs, prstate.pagefrz, prstate.frozen[prstate.nfrozen], totally_frozen)) {
      // Save prepared freeze plan for later
      prstate.frozen[prstate.nfrozen++].offset = offnum;
    }
    // If any tuple isn't either totally frozen already or eligible to
    // become totally frozen (according to its freeze plan), then the page
    // definitely cannot be set all-frozen in the visibility map later on.
    if (!totally_frozen[0]) {
      prstate.set_all_frozen = false;
    }
  }
}

/** Record line pointer that was already LP_DEAD and is left unchanged. */
export function heap_prune_record_unchanged_lp_dead(prstate: PruneState, offnum: OffsetNumber): void {
  prstate.processed[offnum] = true;
  // Deliberately don't set hastup for LP_DEAD items.  We make the soft
  // assumption that any LP_DEAD items encountered here will become
  // LP_UNUSED later on, before count_nondeletable_pages is reached.  If we
  // don't make this assumption then rel truncation will only happen every
  // other VACUUM, at most.  Besides, VACUUM must treat
  // hastup/nonempty_pages as provisional no matter how LP_DEAD items are
  // handled (handled here, or handled later on).
  //
  // Similarly, don't unset set_all_visible and set_all_frozen until later,
  // at the end of heap_page_prune_and_freeze().  This will allow us to
  // attempt to freeze the page after pruning.  As long as we unset it
  // before updating the visibility map, this will be correct.
  // Record the dead offset for vacuum
  prstate.deadoffsets[prstate.lpdead_items++] = offnum;
  // It's incorrect for a page to be marked all-visible if it contains dead
  // items.
  if (PageIsAllVisible(prstate.page)) {
    heap_page_fix_vm_corruption(prstate, offnum, VM_CORRUPT_LPDEAD);
  }
}

/** Record LP_REDIRECT that is left unchanged. */
export function heap_prune_record_unchanged_lp_redirect(prstate: PruneState, offnum: OffsetNumber): void {
  // A redirect line pointer doesn't count as a live tuple.
  //
  // If we leave a redirect line pointer in place, there will be another
  // tuple on the page that it points to.  We will do the bookkeeping for
  // that separately.  So we have nothing to do here, except remember that
  // we processed this item.
  prstate.processed[offnum] = true;
}

/**
 * Perform the actual page changes needed by heap_page_prune_and_freeze().
 *
 * If 'lp_truncate_only' is set, we are merely marking LP_DEAD line pointers
 * as unused, not redirecting or removing anything else.  The
 * PageRepairFragmentation() call is skipped in that case.
 *
 * If 'lp_truncate_only' is not set, the caller must hold a cleanup lock on
 * the buffer.  If it is set, an ordinary exclusive lock suffices.
 */
export function heap_page_prune_execute(buffer: Buffer, lp_truncate_only: boolean, redirected: Arr<OffsetNumber>, nredirected: number, nowdead: Arr<OffsetNumber>, ndead: number, nowunused: Arr<OffsetNumber>, nunused: number): void {
  const page: Ptr = BufferGetPage(buffer);
  let offnum$: Arr<OffsetNumber> = null, offnum = 0;
  const htup: HeapTupleHeaderData = null;
  // Shouldn't be called unless there's something to do
  // If 'lp_truncate_only', we can only remove already-dead line pointers
  // Update all redirected line pointers
  offnum$ = redirected, offnum = 0;
  for (let i: number = 0; i < nredirected; i++) {
    const fromoff: OffsetNumber = offnum$[offnum++];
    const tooff: OffsetNumber = offnum$[offnum++];
    const fromlp: ItemIdData = PageGetItemId(page, fromoff);
    const tolp: ItemIdData = null;
    fromlp.lp_flags = 2, fromlp.lp_off = tooff, fromlp.lp_len = 0;
  }
  // Update all now-dead line pointers
  offnum$ = nowdead, offnum = 0;
  for (let i: number = 0; i < ndead; i++) {
    const off: OffsetNumber = offnum$[offnum++];
    const lp: ItemIdData = PageGetItemId(page, off);
    lp.lp_flags = 3, lp.lp_off = 0, lp.lp_len = 0;
  }
  // Update all now-unused line pointers
  offnum$ = nowunused, offnum = 0;
  for (let i: number = 0; i < nunused; i++) {
    const off: OffsetNumber = offnum$[offnum++];
    const lp: ItemIdData = PageGetItemId(page, off);
    lp.lp_flags = 0, lp.lp_off = 0, lp.lp_len = 0;
  }
  if (lp_truncate_only) {
    PageTruncateLinePointerArray(page);
  } else {
    // Finally, repair any fragmentation, and update the page's hint bit
    // about whether it has free pointers.
    PageRepairFragmentation(page);
    // Now that the page has been modified, assert that redirect items
    // still point to valid targets.
    page_verify_redirects(page);
  }
}

/**
 * If built with assertions, verify that all LP_REDIRECT items point to a
 * valid item.
 *
 * One way that bugs related to HOT pruning show is redirect items pointing to
 * removed tuples. It's not trivial to reliably check that marking an item
 * unused will not orphan a redirect item during heap_prune_chain() /
 * heap_page_prune_execute(), so we additionally check the whole page after
 * pruning. Without this check such bugs would typically only cause asserts
 * later, potentially well after the corruption has been introduced.
 *
 * Also check comments in heap_page_prune_execute()'s redirection loop.
 */
export function page_verify_redirects(page: Ptr): void {

}

/**
 * For all items in this page, find their respective root line pointers.
 * If item k is part of a HOT-chain with root at item j, then we set
 * root_offsets[k - 1] = j.
 *
 * The passed-in root_offsets array must have MaxHeapTuplesPerPage entries.
 * Unused entries are filled with InvalidOffsetNumber (zero).
 *
 * The function must be called with at least share lock on the buffer, to
 * prevent concurrent prune operations.
 *
 * Note: The information collected here is valid only as long as the caller
 * holds a pin on the buffer. Once pin is released, a tuple might be pruned
 * and reused by a completely unrelated tuple.
 */
export function heap_get_root_tuples(page: Ptr, root_offsets: Arr<OffsetNumber>): void {
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  fillAs(root_offsets, "u16", 0, 582);
  maxoff = PageGetMaxOffsetNumber(page);
  for (offnum = FirstOffsetNumber; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    let lp: ItemIdData = PageGetItemId(page, offnum);
    let htup: HeapTupleHeaderData = null;
    let nextoffnum: OffsetNumber = 0;
    let priorXmax: TransactionId = 0;
    // skip unused and dead items
    if (!((lp.lp_flags | 0) !== 0) || (lp.lp_flags | 0) === 3) {
      continue;
    }
    if ((lp.lp_flags | 0) === 1) {
      htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
      // Check if this tuple is part of a HOT-chain rooted at some other
      // tuple. If so, skip it for now; we'll process it when we find
      // its root.
      if (HeapTupleHeaderIsHeapOnly(htup)) {
        continue;
      }
      // This is either a plain tuple or the root of a HOT-chain.
      // Remember it in the mapping.
      root_offsets[offnum - 1] = offnum;
      // If it's not the start of a HOT-chain, we're done with it
      if (!HeapTupleHeaderIsHotUpdated(htup)) {
        continue;
      }
      // Set up to scan the HOT-chain
      nextoffnum = ItemPointerGetOffsetNumber(htup.t_ctid);
      priorXmax = HeapTupleHeaderGetUpdateXid(htup);
    } else {
      // Must be a redirect item. We do not set its root_offsets entry
      // Set up to scan the HOT-chain
      nextoffnum = lp.lp_off & 0xffff;
      priorXmax = InvalidTransactionId;
    }
    // Now follow the HOT-chain and collect other tuples in the chain.
    //
    // Note: Even though this is a nested loop, the complexity of the
    // function is O(N) because a tuple in the page should be visited not
    // more than twice, once in the outer loop and once in HOT-chain
    // chases.
    for (;;) {
      // Sanity check (pure paranoia)
      if (nextoffnum < FirstOffsetNumber) {
        break;
      }
      // An offset past the end of page's line pointer array is possible
      // when the array was truncated
      if (nextoffnum > maxoff) {
        break;
      }
      lp = PageGetItemId(page, nextoffnum);
      // Check for broken chains
      if (!((lp.lp_flags | 0) === 1)) {
        break;
      }
      htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
      if (priorXmax !== 0 && priorXmax !== HeapTupleHeaderGetXmin(htup)) {
        break;
      }
      // Remember the root line pointer for this item
      root_offsets[nextoffnum - 1] = offnum;
      // Advance to next chain member, if any
      if (!HeapTupleHeaderIsHotUpdated(htup)) {
        break;
      }
      // HOT implies it can't have moved to different partition
      nextoffnum = ItemPointerGetOffsetNumber(htup.t_ctid);
      priorXmax = HeapTupleHeaderGetUpdateXid(htup);
    }
  }
}

/**
 * Compare fields that describe actions required to freeze tuple with caller's
 * open plan.  If everything matches then the frz tuple plan is equivalent to
 * caller's plan.
 */
export function heap_log_freeze_eq(plan: xlhp_freeze_plan, frz: HeapTupleFreeze): boolean {
  if (plan.xmax === frz.xmax && plan.t_infomask2 === frz.t_infomask2 && plan.t_infomask === frz.t_infomask && plan.frzflags === frz.frzflags) {
    return true;
  }
  // Caller must call heap_log_freeze_new_plan again for frz
  return false;
}

/** Comparator used to deduplicate the freeze plans used in WAL records. */
export function heap_log_freeze_cmp(arg1: any, arg2: any): number {
  const frz1: HeapTupleFreeze = arg1;
  const frz2: HeapTupleFreeze = arg2;
  if (frz1.xmax < frz2.xmax) {
    return -1;
  } else if (frz1.xmax > frz2.xmax) {
    return 1;
  }
  if (frz1.t_infomask2 < frz2.t_infomask2) {
    return -1;
  } else if (frz1.t_infomask2 > frz2.t_infomask2) {
    return 1;
  }
  if (frz1.t_infomask < frz2.t_infomask) {
    return -1;
  } else if (frz1.t_infomask > frz2.t_infomask) {
    return 1;
  }
  if (frz1.frzflags < frz2.frzflags) {
    return -1;
  } else if (frz1.frzflags > frz2.frzflags) {
    return 1;
  }
  // heap_log_freeze_eq would consider these tuple-wise plans to be equal.
  // (So the tuples will share a single canonical freeze plan.)
  //
  // We tiebreak on page offset number to keep each freeze plan's page
  // offset number array individually sorted. (Unnecessary, but be tidy.)
  if (frz1.offset < frz2.offset) {
    return -1;
  } else if (frz1.offset > frz2.offset) {
    return 1;
  }
  return 0;
}

/**
 * Start new plan initialized using tuple-level actions.  At least one tuple
 * will have steps required to freeze described by caller's plan during REDO.
 */
export function heap_log_freeze_new_plan(plan: xlhp_freeze_plan, frz: HeapTupleFreeze): void {
  plan.xmax = frz.xmax;
  plan.t_infomask2 = frz.t_infomask2;
  plan.t_infomask = frz.t_infomask;
  plan.frzflags = frz.frzflags;
  plan.ntuples = 1; // for now
}

/**
 * Deduplicate tuple-based freeze plans so that each distinct set of
 * processing steps is only stored once in the WAL record.
 * Called during original execution of freezing (for logged relations).
 *
 * Return value is number of plans set in *plans_out for caller.  Also writes
 * an array of offset numbers into *offsets_out output argument for caller
 * (actually there is one array per freeze plan, but that's not of immediate
 * concern to our caller).
 */
export function heap_log_freeze_plan(tuples: HeapTupleFreeze, ntuples: number, plans_out: xlhp_freeze_plan, offsets_out: Arr<OffsetNumber>): number {
  let nplans: number = 0;
  // Sort tuple-based freeze plans in the order required to deduplicate
  pg_qsort(tuples, ntuples, HeapTupleFreeze.$size, heap_log_freeze_cmp);
  for (let i: number = 0; i < ntuples; i++) {
    const frz: HeapTupleFreeze = HeapTupleFreeze.at(tuples, i);
    if (i === 0) {
      // New canonical freeze plan starting with first tup
      heap_log_freeze_new_plan(plans_out, frz);
      nplans++;
    } else if (heap_log_freeze_eq(plans_out, frz)) {
      // tup matches open canonical plan -- include tup in it
      plans_out.ntuples = plans_out.ntuples + 1;
    } else {
      // Tup doesn't match current plan -- done with it now
      plans_out = xlhp_freeze_plan.at(plans_out, 1);
      // New canonical freeze plan starting with this tup
      heap_log_freeze_new_plan(plans_out, frz);
      nplans++;
    }
    // Save page offset number in dedicated buffer in passing.
    //
    // REDO routine relies on the record's offset numbers array grouping
    // offset numbers by freeze plan.  The sort order within each grouping
    // is ascending offset number order, just to keep things tidy.
    offsets_out[i] = frz.offset;
  }
  return nplans;
}

/**
 * Write an XLOG_HEAP2_PRUNE* WAL record
 *
 * This is used for several different page maintenance operations:
 *
 * - Page pruning, in VACUUM's 1st pass or on access: Some items are
 *   redirected, some marked dead, and some removed altogether.
 *
 * - Freezing: Items are marked as 'frozen'.
 *
 * - Vacuum, 2nd pass: Items that are already LP_DEAD are marked as unused.
 *
 * They have enough commonalities that we use a single WAL record for them
 * all.
 *
 * If replaying the record requires a cleanup lock, pass cleanup_lock = true.
 * Replaying 'redirected' or 'dead' items always requires a cleanup lock, but
 * replaying 'unused' items depends on whether they were all previously marked
 * as dead.
 *
 * If the VM is being updated, vmflags will contain the bits to set. In this
 * case, vmbuffer should already have been updated and marked dirty and should
 * still be pinned and locked.
 *
 * Note: This function scribbles on the 'frozen' array.
 *
 * Note: This is called in a critical section, so careful what you do here.
 */
export function log_heap_prune_and_freeze(relation: RelationData, buffer: Buffer, vmbuffer: Buffer, vmflags: number, conflict_xid_in: TransactionId, cleanup_lock: boolean, reason: PruneReason, frozen: HeapTupleFreeze, nfrozen: number, redirected: Arr<OffsetNumber>, nredirected: number, dead: Arr<OffsetNumber>, ndead: number, unused: Arr<OffsetNumber>, nunused: number): void {
  const conflict_xid = scalarBox("u32", conflict_xid_in);
  let recptr: XLogRecPtr = 0;
  let info: number = 0;
  let regbuf_flags_heap: number = 0;
  const heap_page: Ptr = BufferGetPage(buffer);
  // The following local variables hold data registered in the WAL record:
  const do_prune: boolean = nredirected > 0 || ndead > 0 || nunused > 0;
  const do_set_vm: boolean = (vmflags & VISIBILITYMAP_VALID_BITS) !== 0;
  let heap_fpi_allowed: boolean = true;
  const xlrec = xl_heap_prune.alloc();
  xlrec.flags = 0;
  regbuf_flags_heap = REGBUF_STANDARD;
  // We can avoid an FPI of the heap page if the only modification we are
  // making to it is to set PD_ALL_VISIBLE and checksums/wal_log_hints are
  // disabled.
  //
  // However, if the page has never been WAL-logged (LSN is invalid), we
  // must force an FPI regardless.  This can happen when another backend
  // extends the heap, initializes the page, and then fails before WAL-
  // logging it.  Since heap extension is not WAL-logged, recovery might try
  // to replay our record and find that the page isn't initialized, which
  // would cause a PANIC.
  if (PageGetLSN(heap_page) === 0) {
    regbuf_flags_heap |= REGBUF_FORCE_IMAGE;
  } else if (!do_prune && nfrozen === 0 && (!do_set_vm || !(wal_log_hints || DataChecksumsEnabled()))) {
    regbuf_flags_heap |= REGBUF_NO_IMAGE;
    heap_fpi_allowed = false;
  }
  // Prepare data for the buffer.  The arrays are not actually in the
  // buffer, but we pretend that they are.  When XLogInsert stores a full
  // page image, the arrays can be omitted.
  XLogBeginInsert();
  XLogRegisterBuffer(0, buffer, regbuf_flags_heap);
  if (do_set_vm) {
    XLogRegisterBuffer(1, vmbuffer, 0);
  }
  const frz_offsets = numbers(Uint16Array, 291);
  if (nfrozen > 0) {
    let nplans: number = 0;
    xlrec.flags |= XLHP_HAS_FREEZE_PLANS;
    const plans = xlhp_freeze_plan.array(291);
    // Prepare deduplicated representation for use in the WAL record. This
    // destructively sorts frozen tuples array in-place.
    nplans = heap_log_freeze_plan(frozen, nfrozen, plans, frz_offsets);
    const freeze_plans = xlhp_freeze_plans.alloc();
    freeze_plans.nplans = nplans & 0xffff;
    XLogRegisterBufData(0, freeze_plans, 4 /* plans */);
    XLogRegisterBufData(0, plans, xlhp_freeze_plan.$size * nplans >>> 0);
  }
  if (nredirected > 0) {
    xlrec.flags |= XLHP_HAS_REDIRECTIONS;
    const redirect_items = xlhp_prune_items.alloc();
    redirect_items.ntargets = nredirected & 0xffff;
    XLogRegisterBufData(0, redirect_items, 2 /* data */);
    XLogRegisterBufData(0, typed(redirected, "u16"), 4 * nredirected >>> 0);
  }
  if (ndead > 0) {
    xlrec.flags |= XLHP_HAS_DEAD_ITEMS;
    const dead_items = xlhp_prune_items.alloc();
    dead_items.ntargets = ndead & 0xffff;
    XLogRegisterBufData(0, dead_items, 2 /* data */);
    XLogRegisterBufData(0, typed(dead, "u16"), 2 * ndead >>> 0);
  }
  if (nunused > 0) {
    xlrec.flags |= XLHP_HAS_NOW_UNUSED_ITEMS;
    const unused_items = xlhp_prune_items.alloc();
    unused_items.ntargets = nunused & 0xffff;
    XLogRegisterBufData(0, unused_items, 2 /* data */);
    XLogRegisterBufData(0, typed(unused, "u16"), 2 * nunused >>> 0);
  }
  if (nfrozen > 0) {
    XLogRegisterBufData(0, typed(frz_offsets, "u16"), 2 * nfrozen >>> 0);
  }
  // Prepare the main xl_heap_prune record.  We already set the XLHP_HAS_*
  // flag above.
  if (vmflags & VISIBILITYMAP_ALL_VISIBLE) {
    xlrec.flags |= XLHP_VM_ALL_VISIBLE;
    if (vmflags & VISIBILITYMAP_ALL_FROZEN) {
      xlrec.flags |= XLHP_VM_ALL_FROZEN;
    }
  }
  if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0)) {
    xlrec.flags |= XLHP_IS_CATALOG_REL;
  }
  if (conflict_xid[0] !== 0) {
    xlrec.flags |= XLHP_HAS_CONFLICT_HORIZON;
  }
  if (cleanup_lock) {
    xlrec.flags |= XLHP_CLEANUP_LOCK;
  } else {
    // also, any items in 'unused' must've been LP_DEAD previously
  }
  XLogRegisterData(xlrec, SizeOfHeapPrune);
  if (conflict_xid[0] !== 0) {
    XLogRegisterData(typed(conflict_xid, "u32"), 4);
  }
  switch (reason) {
    case PRUNE_ON_ACCESS:
      info = XLOG_HEAP2_PRUNE_ON_ACCESS;
      break;
    case PRUNE_VACUUM_SCAN:
      info = XLOG_HEAP2_PRUNE_VACUUM_SCAN;
      break;
    case PRUNE_VACUUM_CLEANUP:
      info = XLOG_HEAP2_PRUNE_VACUUM_CLEANUP;
      break;
    default:
      throw elog(21, $c, 2772, 'log_heap_prune_and_freeze')("unrecognized prune reason: %d", reason | 0);
      break;
  }
  recptr = XLogInsert(RM_HEAP2_ID, info);
  if (do_set_vm) {
    PageSetLSN(BufferGetPage(vmbuffer), recptr);
  }
  // If we explicitly skip an FPI, we must not stamp the heap page with this
  // record's LSN. Recovery skips records <= the stamped LSN, so this could
  // lead to skipping an earlier FPI needed to repair a torn page.
  if (heap_fpi_allowed) {
    PageSetLSN(heap_page, recptr);
  }
}
