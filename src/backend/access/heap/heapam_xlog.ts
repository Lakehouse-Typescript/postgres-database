// heapam_xlog.c
//   WAL replay logic for heap access method.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/heap/heapam_xlog.c
import { mask_page_hint_bits, mask_page_lsn_and_checksum, mask_unused_space } from '../common/bufmask.ts';
import { heap_page_prune_execute } from './pruneheap.ts';
import { heap_xlog_logical_rewrite } from './rewriteheap.ts';
import { visibilitymap_clear, visibilitymap_pin_ok, visibilitymap_set } from './visibilitymap.ts';
import { heap_xlog_deserialize_prune_and_freeze } from '../rmgrdesc/heapdesc.ts';
import { DataChecksumsEnabled, wal_log_hints } from '../transam/xlog.ts';
import { XLogRecGetBlockData, XLogRecGetBlockTag, XLogRecGetBlockTagExtended } from '../transam/xlogreader.ts';
import { CreateFakeRelcacheEntry, FreeFakeRelcacheEntry, XLogInitBufferForRedo, XLogReadBufferForRedo, XLogReadBufferForRedoExtended, standbyState } from '../transam/xlogutils.ts';
import { BufferGetBlockNumber, MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { XLogRecordPageWithFreeSpace } from '../../storage/freespace/freespace.ts';
import { ResolveRecoveryConflictWithSnapshot } from '../../storage/ipc/standby.ts';
import { PageAddItemExtended, PageGetHeapFreeSpace, PageInit } from '../../storage/page/bufpage.ts';
import { ProcessCommittedInvalidationMessages } from '../../utils/cache/inval.ts';
import { MASK_MARKER } from '../../../include/access/bufmask.ts';
import { HeapTupleFreeze } from '../../../include/access/heapam.ts';
import { heap_execute_freeze_tuple } from '../../../include/access/heapam.inline.ts';
import { HEAP_DELETE_BLKREF_HEAP, HEAP_DELETE_BLKREF_VM, HEAP_INSERT_BLKREF_HEAP, HEAP_INSERT_BLKREF_VM, HEAP_LOCK_BLKREF_HEAP, HEAP_LOCK_BLKREF_VM, HEAP_MULTI_INSERT_BLKREF_HEAP, HEAP_MULTI_INSERT_BLKREF_VM, HEAP_UPDATE_BLKREF_HEAP_NEW, HEAP_UPDATE_BLKREF_HEAP_OLD, HEAP_UPDATE_BLKREF_VM_NEW, HEAP_UPDATE_BLKREF_VM_OLD, SizeOfHeapHeader, SizeOfHeapPrune, SizeOfMultiInsertTuple, XLHL_KEYS_UPDATED, XLHL_XMAX_EXCL_LOCK, XLHL_XMAX_IS_MULTI, XLHL_XMAX_KEYSHR_LOCK, XLHL_XMAX_LOCK_ONLY, XLHP_CLEANUP_LOCK, XLHP_HAS_CONFLICT_HORIZON, XLHP_HAS_DEAD_ITEMS, XLHP_HAS_NOW_UNUSED_ITEMS, XLHP_HAS_REDIRECTIONS, XLHP_IS_CATALOG_REL, XLHP_VM_ALL_FROZEN, XLHP_VM_ALL_VISIBLE, XLH_DELETE_ALL_VISIBLE_CLEARED, XLH_DELETE_IS_PARTITION_MOVE, XLH_DELETE_IS_SUPER, XLH_INSERT_ALL_FROZEN_SET, XLH_INSERT_ALL_VISIBLE_CLEARED, XLH_LOCK_ALL_FROZEN_CLEARED, XLH_UPDATE_NEW_ALL_VISIBLE_CLEARED, XLH_UPDATE_OLD_ALL_VISIBLE_CLEARED, XLH_UPDATE_PREFIX_FROM_OLD, XLH_UPDATE_SUFFIX_FROM_OLD, XLOG_HEAP2_LOCK_UPDATED, XLOG_HEAP2_MULTI_INSERT, XLOG_HEAP2_NEW_CID, XLOG_HEAP2_PRUNE_ON_ACCESS, XLOG_HEAP2_PRUNE_VACUUM_CLEANUP, XLOG_HEAP2_PRUNE_VACUUM_SCAN, XLOG_HEAP2_REWRITE, XLOG_HEAP_CONFIRM, XLOG_HEAP_DELETE, XLOG_HEAP_HOT_UPDATE, XLOG_HEAP_INIT_PAGE, XLOG_HEAP_INPLACE, XLOG_HEAP_INSERT, XLOG_HEAP_LOCK, XLOG_HEAP_OPMASK, XLOG_HEAP_TRUNCATE, XLOG_HEAP_UPDATE, xl_heap_confirm, xl_heap_delete, xl_heap_header, xl_heap_inplace, xl_heap_insert, xl_heap_lock, xl_heap_lock_updated, xl_heap_multi_insert, xl_heap_prune, xl_heap_update, xl_multi_insert_tuple, xlhp_freeze_plan } from '../../../include/access/heapam_xlog.ts';
import { HeapTupleData } from '../../../include/access/htup.ts';
import { HEAP_KEYS_UPDATED, HEAP_MOVED, HEAP_XACT_MASK, HEAP_XMAX_BITS, HEAP_XMAX_COMMITTED, HEAP_XMAX_EXCL_LOCK, HEAP_XMAX_INVALID, HEAP_XMAX_IS_MULTI, HEAP_XMAX_KEYSHR_LOCK, HEAP_XMAX_LOCK_ONLY, HeapTupleHeaderData, SizeofHeapTupleHeader } from '../../../include/access/htup_details.ts';
import { HEAP_XMAX_IS_LOCKED_ONLY, HeapTupleHeaderClearHotUpdated, HeapTupleHeaderIsSpeculative, HeapTupleHeaderSetCmax, HeapTupleHeaderSetCmin, HeapTupleHeaderSetHotUpdated, HeapTupleHeaderSetMovedPartitions, HeapTupleHeaderSetXmax, HeapTupleHeaderSetXmin, HeapTupleHeaderXminFrozen } from '../../../include/access/htup_details.inline.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { VISIBILITYMAP_ALL_FROZEN, VISIBILITYMAP_ALL_VISIBLE, VISIBILITYMAP_VALID_BITS } from '../../../include/access/visibilitymapdefs.ts';
import { XLR_INFO_MASK } from '../../../include/access/xlogrecord.ts';
import { BLK_NEEDS_REDO, STANDBY_SNAPSHOT_PENDING } from '../../../include/access/xlogutils.ts';
import { FirstCommandId } from '../../../include/c.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { RBM_NORMAL, RBM_ZERO_ON_ERROR } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferGetPageSize, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageClearAllVisible, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageIsNew, PageSetAllVisible, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerSet, ItemPointerSetBlockNumber, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { Arr, Mem, Ptr, View, addrOf, alignDown, alignPtr, allocator, asView, memOf, memcpy, memset, offOf, peek, ptrTo, refAt, reserve, reserved, samePtr, scalarBox, setArr, setPlain, subArr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class Anon_heapam_xlog_c_409 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get hdr(): HeapTupleHeaderData { return new HeapTupleHeaderData(this.$m, this.$o); }
  set hdr(v: HeapTupleHeaderData) { this.hdr.$set(v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 8160); }
  static of(p: any): Anon_heapam_xlog_c_409 { return p === null || p.constructor === Anon_heapam_xlog_c_409 ? p : p.$m !== undefined ? new Anon_heapam_xlog_c_409(p.$m, p.$o) : asView(Anon_heapam_xlog_c_409, p); }
  static at(p: Ptr, i: number): Anon_heapam_xlog_c_409 { return new Anon_heapam_xlog_c_409(p.$m, p.$o + i * 8160); }
  static from(p: Ptr, n: number): Anon_heapam_xlog_c_409 { return new Anon_heapam_xlog_c_409(p.$m, p.$o + n); }
  static alloc(n: number = 8160): Anon_heapam_xlog_c_409 { const o = reserve(n); return new Anon_heapam_xlog_c_409(reserved, o); }
  static palloc(n: number = 8160): Anon_heapam_xlog_c_409 { const o = allocator.take(allocator.current(), n); return new Anon_heapam_xlog_c_409(reserved, o); }
  static $size = 8160;
}

export class Anon_heapam_xlog_c_533 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get hdr(): HeapTupleHeaderData { return new HeapTupleHeaderData(this.$m, this.$o); }
  set hdr(v: HeapTupleHeaderData) { this.hdr.$set(v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 8160); }
  static of(p: any): Anon_heapam_xlog_c_533 { return p === null || p.constructor === Anon_heapam_xlog_c_533 ? p : p.$m !== undefined ? new Anon_heapam_xlog_c_533(p.$m, p.$o) : asView(Anon_heapam_xlog_c_533, p); }
  static at(p: Ptr, i: number): Anon_heapam_xlog_c_533 { return new Anon_heapam_xlog_c_533(p.$m, p.$o + i * 8160); }
  static from(p: Ptr, n: number): Anon_heapam_xlog_c_533 { return new Anon_heapam_xlog_c_533(p.$m, p.$o + n); }
  static alloc(n: number = 8160): Anon_heapam_xlog_c_533 { const o = reserve(n); return new Anon_heapam_xlog_c_533(reserved, o); }
  static palloc(n: number = 8160): Anon_heapam_xlog_c_533 { const o = allocator.take(allocator.current(), n); return new Anon_heapam_xlog_c_533(reserved, o); }
  static $size = 8160;
}

export class Anon_heapam_xlog_c_777 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get hdr(): HeapTupleHeaderData { return new HeapTupleHeaderData(this.$m, this.$o); }
  set hdr(v: HeapTupleHeaderData) { this.hdr.$set(v); }
  data$at(i: number): number { return this.$m.getI8(this.$o + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o); }
  set data(v: Ptr) { setArr(this.data, v, 8160); }
  static of(p: any): Anon_heapam_xlog_c_777 { return p === null || p.constructor === Anon_heapam_xlog_c_777 ? p : p.$m !== undefined ? new Anon_heapam_xlog_c_777(p.$m, p.$o) : asView(Anon_heapam_xlog_c_777, p); }
  static at(p: Ptr, i: number): Anon_heapam_xlog_c_777 { return new Anon_heapam_xlog_c_777(p.$m, p.$o + i * 8160); }
  static from(p: Ptr, n: number): Anon_heapam_xlog_c_777 { return new Anon_heapam_xlog_c_777(p.$m, p.$o + n); }
  static alloc(n: number = 8160): Anon_heapam_xlog_c_777 { const o = reserve(n); return new Anon_heapam_xlog_c_777(reserved, o); }
  static palloc(n: number = 8160): Anon_heapam_xlog_c_777 { const o = allocator.take(allocator.current(), n); return new Anon_heapam_xlog_c_777(reserved, o); }
  static $size = 8160;
}

/** For error reports. */
const $c = 'heapam_xlog.c';

/**
 * Clear visibility map bits for a single heap block during heap redo.
 *
 * Used by records that modify one heap block and, at most, its corresponding
 * VM block (insert, delete, multi_insert, lock).  Records that can touch
 * multiple heap or VM blocks (e.g. updates) replay the VM changes inline
 * instead.
 *
 * 'record' is the WAL record being replayed
 * 'target_locator' identifies the relation whose VM is being updated
 * 'heap_blkno' is the heap block whose VM bits should be cleared
 * 'wal_vm_block_id' is the WAL block reference id of the VM page
 * 'flags' specifies which visibility map bits to clear
 */
export function heap_xlog_vm_clear(record: XLogReaderState, target_locator: RelFileLocator, heap_blkno: BlockNumber, wal_vm_block_id: number, flags: number): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const reln: RelationData = CreateFakeRelcacheEntry(setPlain(RelFileLocator.alloc(), target_locator, 12));
  const vmbuffer = [InvalidBuffer];
  // If the vmbuffer was registered, use the recovery-specific routines to
  // read it. These will either apply an FPI or indicate that we should
  // clear the requested bits ourselves.
  if (record.record.max_block_id >= wal_vm_block_id && record.record.blocks[wal_vm_block_id].in_use) {
    if (XLogReadBufferForRedo(record, wal_vm_block_id, vmbuffer) === BLK_NEEDS_REDO) {
      if (visibilitymap_clear(reln, heap_blkno, vmbuffer[0], flags)) {
        PageSetLSN(BufferGetPage(vmbuffer[0]), lsn);
      }
    }
    if (BufferIsValid(vmbuffer[0])) {
      UnlockReleaseBuffer(vmbuffer[0]);
    }
  }
  FreeFakeRelcacheEntry(reln);
}

/** Replay XLOG_HEAP2_PRUNE_* records. */
export function heap_xlog_prune_freeze(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let maindataptr$: Mem = memOf($tmp = record.record.main_data), maindataptr = offOf($tmp);
  const buffer = [0];
  const blkno = [0];
  const vmbuffer = [InvalidBuffer];
  let vmflags: number = 0;
  let freespace: number = 0;
  let do_update_fsm: boolean = false;
  const rlocator = RelFileLocator.alloc();
  XLogRecGetBlockTag(record, 0, rlocator, null, blkno);
  const xlrec = xl_heap_prune.alloc();
  memcpy(xlrec, ptrTo(maindataptr$, maindataptr), SizeOfHeapPrune);
  maindataptr += SizeOfHeapPrune;
  // We will take an ordinary exclusive lock or a cleanup lock depending on
  // whether the XLHP_CLEANUP_LOCK flag is set.  With an ordinary exclusive
  // lock, we better not be doing anything that requires moving existing
  // tuple data.
  if (xlrec.flags & XLHP_VM_ALL_VISIBLE) {
    vmflags = VISIBILITYMAP_ALL_VISIBLE;
    if (xlrec.flags & XLHP_VM_ALL_FROZEN) {
      vmflags |= VISIBILITYMAP_ALL_FROZEN;
    }
  }
  // After xl_heap_prune is the optional snapshot conflict horizon.
  //
  // In Hot Standby mode, we must ensure that there are no running queries
  // which would conflict with the changes in this record. That means we
  // can't replay this record if it removes tuples that are still visible to
  // transactions on the standby, freeze tuples with xids that are still
  // considered running on the standby, or set a page as all-visible in the
  // VM if it isn't all-visible to all transactions on the standby.
  if ((xlrec.flags & XLHP_HAS_CONFLICT_HORIZON) !== 0) {
    const snapshot_conflict_horizon = scalarBox("u32", 0);
    // memcpy() because snapshot_conflict_horizon is stored unaligned
    snapshot_conflict_horizon[0] = peek(ptrTo(maindataptr$, maindataptr), "u32");
    maindataptr += 4;
    if (standbyState >= STANDBY_SNAPSHOT_PENDING) {
      ResolveRecoveryConflictWithSnapshot(snapshot_conflict_horizon[0], (xlrec.flags & XLHP_IS_CATALOG_REL) !== 0, setPlain(RelFileLocator.alloc(), rlocator, 12));
    }
  }
  // If we have a full-page image of the heap block, restore it and we're
  // done with the heap block.
  if (XLogReadBufferForRedoExtended(record, 0, RBM_NORMAL, (xlrec.flags & XLHP_CLEANUP_LOCK) !== 0, buffer) === BLK_NEEDS_REDO) {
    const page: Ptr = BufferGetPage(buffer[0]);
    const redirected = [null] as Arr<Arr<OffsetNumber>>;
    const nowdead = [null] as Arr<Arr<OffsetNumber>>;
    const nowunused = [null] as Arr<Arr<OffsetNumber>>;
    const nredirected = [0];
    const ndead = [0];
    const nunused = [0];
    const nplans = [0];
    const datalen = [0];
    const plans = [null] as Arr<xlhp_freeze_plan>;
    const frz_offsets = [null] as Arr<Arr<OffsetNumber>>;
    const dataptr: Ptr = XLogRecGetBlockData(record, 0, datalen);
    let do_prune: boolean = false;
    heap_xlog_deserialize_prune_and_freeze(dataptr, xlrec.flags, nplans, plans, frz_offsets, nredirected, redirected, ndead, nowdead, nunused, nowunused);
    do_prune = nredirected[0] > 0 || ndead[0] > 0 || nunused[0] > 0;
    // Ensure the record does something
    // Update all line pointers per the record, and repair fragmentation
    // if needed.
    if (do_prune) {
      heap_page_prune_execute(buffer[0], (xlrec.flags & XLHP_CLEANUP_LOCK) === 0, redirected[0], nredirected[0], nowdead[0], ndead[0], nowunused[0], nunused[0]);
    }
    // Freeze tuples
    for (let p: number = 0; p < nplans[0]; p++) {
      const frz = new HeapTupleFreeze();
      // Convert freeze plan representation from WAL record into
      // per-tuple format used by heap_execute_freeze_tuple
      frz.xmax = xlhp_freeze_plan.at(plans[0], p).xmax;
      frz.t_infomask2 = xlhp_freeze_plan.at(plans[0], p).t_infomask2;
      frz.t_infomask = xlhp_freeze_plan.at(plans[0], p).t_infomask;
      frz.frzflags = xlhp_freeze_plan.at(plans[0], p).frzflags;
      frz.offset = InvalidOffsetNumber; // unused, but be tidy
      for (let i: number = 0; i < xlhp_freeze_plan.at(plans[0], p).ntuples; i++) {
        const offset: OffsetNumber = (frz_offsets[0] = subArr(frz_offsets[0], 1), subArr(frz_offsets[0], -1))[0];
        let lp: ItemIdData = null;
        let tuple: HeapTupleHeaderData = null;
        lp = PageGetItemId(page, offset);
        tuple = HeapTupleHeaderData.of(PageGetItem(page, lp));
        heap_execute_freeze_tuple(tuple, frz);
      }
    }
    // There should be no more data
    // The critical integrity requirement here is that we must never end
    // up with the visibility map bit set and the page-level
    // PD_ALL_VISIBLE bit unset.  If that were to occur, a subsequent page
    // modification would fail to clear the visibility map bit.
    if (vmflags & VISIBILITYMAP_VALID_BITS) {
      PageSetAllVisible(page);
      PageHeaderData.of(page).pd_prune_xid = 0;
    }
    MarkBufferDirty(buffer[0]);
    // See log_heap_prune_and_freeze() for commentary on when we set the
    // heap page LSN.
    if (do_prune || nplans[0] > 0 || (vmflags & VISIBILITYMAP_VALID_BITS) !== 0 && (wal_log_hints || DataChecksumsEnabled())) {
      PageSetLSN(page, lsn);
    }
    // Note: we don't worry about updating the page's prunability hints.
    // At worst this will cause an extra prune cycle to occur soon.
  }
  // If we 1) released any space or line pointers or 2) set PD_ALL_VISIBLE
  // or the VM, update the freespace map.
  //
  // Even when no actual space is freed (when only marking the page
  // all-visible or frozen), we still update the FSM. Because the FSM is
  // unlogged and maintained heuristically, it often becomes stale on
  // standbys. If such a standby is later promoted and runs VACUUM, it will
  // skip recalculating free space for pages that were marked
  // all-visible/all-frozen. FreeSpaceMapVacuum() can then propagate overly
  // optimistic free space values upward, causing future insertions to
  // select pages that turn out to be unusable. In bulk, this can lead to
  // long stalls.
  //
  // To prevent this, always update the FSM even when only marking a page
  // all-visible/all-frozen.
  //
  // Do this regardless of whether a full-page image is logged, since FSM
  // data is not part of the page itself.
  if (BufferIsValid(buffer[0])) {
    if ((xlrec.flags & (XLHP_HAS_REDIRECTIONS | XLHP_HAS_DEAD_ITEMS | XLHP_HAS_NOW_UNUSED_ITEMS)) !== 0 || (vmflags & VISIBILITYMAP_VALID_BITS) !== 0) {
      freespace = PageGetHeapFreeSpace(BufferGetPage(buffer[0]));
      do_update_fsm = true;
    }
    // We want to avoid holding an exclusive lock on the heap buffer while
    // doing IO (either of the FSM or the VM), so we'll release it now.
    UnlockReleaseBuffer(buffer[0]);
  }
  // Now read and update the VM block.
  //
  // We must redo changes to the VM even if the heap page was skipped due to
  // LSN interlock. See comment in heap_xlog_multi_insert() for more details
  // on replaying changes to the VM.
  if ((vmflags & VISIBILITYMAP_VALID_BITS) !== 0 && XLogReadBufferForRedoExtended(record, 1, RBM_ZERO_ON_ERROR, false, vmbuffer) === BLK_NEEDS_REDO) {
    const vmpage: Ptr = BufferGetPage(vmbuffer[0]);
    // initialize the page if it was read as zeros
    if (PageIsNew(vmpage)) {
      PageInit(vmpage, BLCKSZ, 0);
    }
    if (visibilitymap_set(blkno[0], vmbuffer[0], vmflags, setPlain(RelFileLocator.alloc(), rlocator, 12)) !== vmflags) {
      PageSetLSN(vmpage, lsn);
    }
  }
  if (BufferIsValid(vmbuffer[0])) {
    UnlockReleaseBuffer(vmbuffer[0]);
  }
  if (do_update_fsm) {
    XLogRecordPageWithFreeSpace(setPlain(RelFileLocator.alloc(), rlocator, 12), blkno[0], freespace);
  }
}

/**
 * Given an "infobits" field from an XLog record, set the correct bits in the
 * given infomask and infomask2 for the tuple touched by the record.
 *
 * (This is the reverse of compute_infobits).
 */
export function fix_infomask_from_infobits(infobits: number, infomask: Arr<number>, infomask2: Arr<number>): void {
  infomask[0] &= -4305;
  infomask2[0] &= ~HEAP_KEYS_UPDATED;
  if (infobits & XLHL_XMAX_IS_MULTI) {
    infomask[0] |= HEAP_XMAX_IS_MULTI;
  }
  if (infobits & XLHL_XMAX_LOCK_ONLY) {
    infomask[0] |= HEAP_XMAX_LOCK_ONLY;
  }
  if (infobits & XLHL_XMAX_EXCL_LOCK) {
    infomask[0] |= HEAP_XMAX_EXCL_LOCK;
  }
  // note HEAP_XMAX_SHR_LOCK isn't considered here
  if (infobits & XLHL_XMAX_KEYSHR_LOCK) {
    infomask[0] |= HEAP_XMAX_KEYSHR_LOCK;
  }
  if (infobits & XLHL_KEYS_UPDATED) {
    infomask2[0] |= HEAP_KEYS_UPDATED;
  }
}

/** Replay XLOG_HEAP_DELETE records. */
export function heap_xlog_delete(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_heap_delete = xl_heap_delete.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  const blkno = [0];
  const target_locator = RelFileLocator.alloc();
  XLogRecGetBlockTag(record, HEAP_DELETE_BLKREF_HEAP, target_locator, null, blkno);
  const target_tid = ItemPointerData.alloc();
  ItemPointerSetBlockNumber(target_tid, blkno[0]);
  ItemPointerSetOffsetNumber(target_tid, xlrec.offnum);
  // The visibility map may need to be fixed even if the heap page is
  // already up-to-date.
  if (xlrec.flags & XLH_DELETE_ALL_VISIBLE_CLEARED) {
    heap_xlog_vm_clear(record, setPlain(RelFileLocator.alloc(), target_locator, 12), blkno[0], HEAP_DELETE_BLKREF_VM, VISIBILITYMAP_VALID_BITS);
  }
  if (XLogReadBufferForRedo(record, HEAP_DELETE_BLKREF_HEAP, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    if (xlrec.offnum < 1 || xlrec.offnum > PageGetMaxOffsetNumber(page)) {
      throw elog(24, $c, 363, 'heap_xlog_delete')("offnum out of range");
    }
    lp = PageGetItemId(page, xlrec.offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      throw elog(24, $c, 366, 'heap_xlog_delete')("invalid lp");
    }
    htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
    htup.t_infomask &= -56529;
    htup.t_infomask2 &= ~HEAP_KEYS_UPDATED;
    HeapTupleHeaderClearHotUpdated(htup);
    fix_infomask_from_infobits(xlrec.infobits_set, refAt(htup, 20, "u16"), refAt(htup, 18, "u16"));
    if ((xlrec.flags & XLH_DELETE_IS_SUPER) === 0) {
      HeapTupleHeaderSetXmax(htup, xlrec.xmax);
    } else {
      HeapTupleHeaderSetXmin(htup, InvalidTransactionId);
    }
    HeapTupleHeaderSetCmax(htup, FirstCommandId, false);
    // Mark the page as a candidate for pruning
    if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(record.record.header.xl_xid, PageHeaderData.of(page).pd_prune_xid)) {
      PageHeaderData.of(page).pd_prune_xid = record.record.header.xl_xid;
    }
    if (xlrec.flags & XLH_DELETE_ALL_VISIBLE_CLEARED) {
      PageClearAllVisible(page);
    }
    // Make sure t_ctid is set correctly
    if (xlrec.flags & XLH_DELETE_IS_PARTITION_MOVE) {
      HeapTupleHeaderSetMovedPartitions(htup);
    } else {
      setPlain(htup.t_ctid, target_tid, 6);
    }
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** Replay XLOG_HEAP_INSERT records. */
export function heap_xlog_insert(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_heap_insert = xl_heap_insert.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let htup: HeapTupleHeaderData = null;
  let newlen: number = 0;
  let freespace: number = 0;
  const blkno = [0];
  let action: XLogRedoAction = 0;
  const target_locator = RelFileLocator.alloc();
  XLogRecGetBlockTag(record, HEAP_INSERT_BLKREF_HEAP, target_locator, null, blkno);
  const target_tid = ItemPointerData.alloc();
  ItemPointerSetBlockNumber(target_tid, blkno[0]);
  ItemPointerSetOffsetNumber(target_tid, xlrec.offnum);
  // No freezing in the heap_insert() code path
  // The visibility map may need to be fixed even if the heap page is
  // already up-to-date.
  if (xlrec.flags & XLH_INSERT_ALL_VISIBLE_CLEARED) {
    heap_xlog_vm_clear(record, setPlain(RelFileLocator.alloc(), target_locator, 12), blkno[0], HEAP_INSERT_BLKREF_VM, VISIBILITYMAP_VALID_BITS);
  }
  // If we inserted the first and only tuple on the page, re-initialize the
  // page from scratch.
  if (record.record.header.xl_info & XLOG_HEAP_INIT_PAGE) {
    buffer[0] = XLogInitBufferForRedo(record, HEAP_INSERT_BLKREF_HEAP);
    page = BufferGetPage(buffer[0]);
    PageInit(page, BufferGetPageSize(buffer[0]), 0);
    action = BLK_NEEDS_REDO;
  } else {
    action = XLogReadBufferForRedo(record, HEAP_INSERT_BLKREF_HEAP, buffer);
  }
  if (action === BLK_NEEDS_REDO) {
    const datalen = [0];
    let data$: Mem = null, data = 0;
    page = BufferGetPage(buffer[0]);
    if (PageGetMaxOffsetNumber(page) + 1 < xlrec.offnum) {
      throw elog(24, $c, 462, 'heap_xlog_insert')("invalid max offset number");
    }
    data$ = memOf($tmp = XLogRecGetBlockData(record, HEAP_INSERT_BLKREF_HEAP, datalen)), data = offOf($tmp);
    newlen = datalen[0] - SizeOfHeapHeader >>> 0;
    const xlhdr = xl_heap_header.alloc();
    memcpy(xlhdr, ptrTo(data$, data), SizeOfHeapHeader);
    data += SizeOfHeapHeader;
    const tbuf = Anon_heapam_xlog_c_409.alloc();
    htup = tbuf.hdr;
    memset(htup, 0, 23 /* t_bits */);
    // PG73FORMAT: get bitmap [+ padding] [+ oid] + data
    memcpy(htup.$add(SizeofHeapTupleHeader), ptrTo(data$, data), newlen);
    newlen = newlen + SizeofHeapTupleHeader >>> 0;
    htup.t_infomask2 = xlhdr.t_infomask2;
    htup.t_infomask = xlhdr.t_infomask;
    htup.t_hoff = xlhdr.t_hoff;
    HeapTupleHeaderSetXmin(htup, record.record.header.xl_xid);
    HeapTupleHeaderSetCmin(htup, FirstCommandId);
    setPlain(htup.t_ctid, target_tid, 6);
    if (PageAddItemExtended(page, htup, newlen, xlrec.offnum, 3) === InvalidOffsetNumber) {
      throw elog(24, $c, 486, 'heap_xlog_insert')("failed to add tuple");
    }
    freespace = PageGetHeapFreeSpace(page); // needed to update FSM below
    // Set the page prunable to trigger on-access pruning later, which may
    // set the page all-visible in the VM. See comments in heap_insert().
    if (record.record.header.xl_xid >= 3 && !HeapTupleHeaderXminFrozen(htup)) {
      if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(record.record.header.xl_xid, PageHeaderData.of(page).pd_prune_xid)) {
        PageHeaderData.of(page).pd_prune_xid = record.record.header.xl_xid;
      }
    }
    PageSetLSN(page, lsn);
    if (xlrec.flags & XLH_INSERT_ALL_VISIBLE_CLEARED) {
      PageClearAllVisible(page);
    }
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  // If the page is running low on free space, update the FSM as well.
  // Arbitrarily, our definition of "low" is less than 20%. We can't do much
  // better than that without knowing the fill-factor for the table.
  //
  // XXX: Don't do this if the page was restored from full page image. We
  // don't bother to update the FSM in that case, it doesn't need to be
  // totally accurate anyway.
  if (action === BLK_NEEDS_REDO && freespace < Math.trunc(BLCKSZ / 5)) {
    XLogRecordPageWithFreeSpace(setPlain(RelFileLocator.alloc(), target_locator, 12), blkno[0], freespace);
  }
}

/** Replay XLOG_HEAP2_MULTI_INSERT records. */
export function heap_xlog_multi_insert(record: XLogReaderState): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  let xlrec: xl_heap_multi_insert = null;
  const blkno = [0];
  const buffer = [0];
  let page: Ptr = null;
  let htup: HeapTupleHeaderData = null;
  let newlen: number = 0;
  let freespace: number = 0;
  let i: number = 0;
  const isinit: boolean = (record.record.header.xl_info & XLOG_HEAP_INIT_PAGE) !== 0;
  let action: XLogRedoAction = 0;
  const vmbuffer = [InvalidBuffer];
  // Insertion doesn't overwrite MVCC data, so no conflict processing is
  // required.
  xlrec = xl_heap_multi_insert.of(record.record.main_data);
  const rlocator = RelFileLocator.alloc();
  XLogRecGetBlockTag(record, HEAP_MULTI_INSERT_BLKREF_HEAP, rlocator, null, blkno);
  // check that the mutually exclusive flags are not both set
  // The visibility map may need to be fixed even if the heap page is
  // already up-to-date.
  //
  // Clear the VM (if needed) before clearing the heap page-level visibility
  // flag (PD_ALL_VISIBLE) to prevent the heap page from being marked
  // all-visible in the VM while its PD_ALL_VISIBLE is clear.
  if (xlrec.flags & XLH_INSERT_ALL_VISIBLE_CLEARED) {
    heap_xlog_vm_clear(record, setPlain(RelFileLocator.alloc(), rlocator, 12), blkno[0], HEAP_MULTI_INSERT_BLKREF_VM, VISIBILITYMAP_VALID_BITS);
  }
  if (isinit) {
    buffer[0] = XLogInitBufferForRedo(record, HEAP_MULTI_INSERT_BLKREF_HEAP);
    page = BufferGetPage(buffer[0]);
    PageInit(page, BufferGetPageSize(buffer[0]), 0);
    action = BLK_NEEDS_REDO;
  } else {
    action = XLogReadBufferForRedo(record, HEAP_MULTI_INSERT_BLKREF_HEAP, buffer);
  }
  if (action === BLK_NEEDS_REDO) {
    let tupdata$: Mem = null, tupdata = 0;
    let endptr: Ptr = null;
    const len = [0];
    let inserted_tuples_frozen: boolean = false;
    // Tuples are stored as block data
    tupdata$ = memOf($tmp = XLogRecGetBlockData(record, HEAP_MULTI_INSERT_BLKREF_HEAP, len)), tupdata = offOf($tmp);
    endptr = ptrTo(tupdata$, tupdata + len[0]);
    page = BufferGetPage(buffer[0]);
    const tbuf = Anon_heapam_xlog_c_533.alloc();
    for (i = 0; i < xlrec.ntuples; i++) {
      let offnum: OffsetNumber = 0;
      let xlhdr: xl_multi_insert_tuple = null;
      // If we're reinitializing the page, the tuples are stored in
      // order from FirstOffsetNumber. Otherwise there's an array of
      // offsets in the WAL record, and the tuples come after that.
      if (isinit) {
        offnum = FirstOffsetNumber + i & 0xffff;
      } else {
        offnum = xlrec.offsets$at(i);
      }
      if (PageGetMaxOffsetNumber(page) + 1 < offnum) {
        throw elog(24, $c, 611, 'heap_xlog_multi_insert')("invalid max offset number");
      }
      xlhdr = xl_multi_insert_tuple.of(alignPtr(ptrTo(tupdata$, tupdata), 2));
      tupdata$ = memOf($tmp = xlhdr.$add(SizeOfMultiInsertTuple)), tupdata = offOf($tmp);
      newlen = xlhdr.datalen;
      htup = tbuf.hdr;
      memset(htup, 0, 23 /* t_bits */);
      // PG73FORMAT: get bitmap [+ padding] [+ oid] + data
      memcpy(htup.$add(SizeofHeapTupleHeader), ptrTo(tupdata$, tupdata), newlen);
      tupdata += newlen;
      newlen = newlen + SizeofHeapTupleHeader >>> 0;
      htup.t_infomask2 = xlhdr.t_infomask2;
      htup.t_infomask = xlhdr.t_infomask;
      htup.t_hoff = xlhdr.t_hoff;
      HeapTupleHeaderSetXmin(htup, record.record.header.xl_xid);
      HeapTupleHeaderSetCmin(htup, FirstCommandId);
      ItemPointerSetBlockNumber(htup.t_ctid, blkno[0]);
      ItemPointerSetOffsetNumber(htup.t_ctid, offnum);
      // If one inserted tuple was frozen, they all were
      if (i === 0) {
        inserted_tuples_frozen = HeapTupleHeaderXminFrozen(htup);
      }
      offnum = PageAddItemExtended(page, htup, newlen, offnum, 3);
      if (offnum === InvalidOffsetNumber) {
        throw elog(24, $c, 641, 'heap_xlog_multi_insert')("failed to add tuple");
      }
    }
    if (!samePtr(ptrTo(tupdata$, tupdata), endptr)) {
      throw elog(24, $c, 644, 'heap_xlog_multi_insert')("total tuple length mismatch");
    }
    PageSetLSN(page, lsn);
    if (xlrec.flags & XLH_INSERT_ALL_VISIBLE_CLEARED) {
      PageClearAllVisible(page);
    }
    // XLH_INSERT_ALL_FROZEN_SET implies that all tuples are visible, so
    // set PD_ALL_VISIBLE and clear pd_prune_xid.
    //
    // If the page isn't being set all-frozen and we aren't inserting
    // frozen tuples, set pd_prune_xid so that the page gets on-access
    // pruned.
    //
    // Frozen tuples may be added to an already all-frozen page or to a
    // page containing non-frozen tuples, but they introduce nothing new
    // for on-access pruning, so preserve the existing hint.
    if (xlrec.flags & XLH_INSERT_ALL_FROZEN_SET) {
      PageSetAllVisible(page);
      PageHeaderData.of(page).pd_prune_xid = 0;
    } else if (!inserted_tuples_frozen) {
      if (PageHeaderData.of(page).pd_prune_xid === 0 || TransactionIdPrecedes(record.record.header.xl_xid, PageHeaderData.of(page).pd_prune_xid)) {
        PageHeaderData.of(page).pd_prune_xid = record.record.header.xl_xid;
      }
    }
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    // If we are marking the page all-frozen or the page is running low on
    // free space, update the FSM as well. Arbitrarily, our definition of
    // "low" is less than 20%. We can't do much better than that without
    // knowing the fill-factor for the table.
    //
    // XXX: Unless setting the page all-frozen, we don't do this if the
    // page was restored from full page image. We don't bother to update
    // the FSM in that case, it doesn't need to be totally accurate
    // anyway.
    //
    // If setting the page all-frozen, we update the FSM regardless since,
    // once frozen, we lose the chance to update it during vacuum after
    // promotion. See comment in heap_xlog_prune_freeze() for details.
    let update_fsm: boolean = false;
    if ((xlrec.flags & XLH_INSERT_ALL_FROZEN_SET) !== 0 || action === BLK_NEEDS_REDO) {
      freespace = PageGetHeapFreeSpace(BufferGetPage(buffer[0]));
      if ((xlrec.flags & XLH_INSERT_ALL_FROZEN_SET) !== 0 || freespace < Math.trunc(BLCKSZ / 5)) {
        update_fsm = true;
      }
    }
    UnlockReleaseBuffer(buffer[0]);
    if (update_fsm) {
      XLogRecordPageWithFreeSpace(setPlain(RelFileLocator.alloc(), rlocator, 12), blkno[0], freespace);
    }
  }
  buffer[0] = InvalidBuffer;
  // Read and update the visibility map (VM) block to set it frozen.
  //
  // We must always redo VM changes, even if the corresponding heap page
  // update was skipped due to the LSN interlock. Each VM block covers
  // multiple heap pages, so later WAL records may update other bits in the
  // same block. If this record includes an FPI (full-page image),
  // subsequent WAL records may depend on it to guard against torn pages.
  //
  // Heap page changes are replayed first to preserve the invariant:
  // PD_ALL_VISIBLE must be set on the heap page if the VM bit is set.
  //
  // Note that we released the heap page lock above. During normal
  // operation, this would be unsafe — a concurrent modification could
  // clear PD_ALL_VISIBLE while the VM bit remained set, violating the
  // invariant.
  //
  // During recovery, however, no concurrent writers exist. Therefore,
  // updating the VM without holding the heap page lock is safe enough. This
  // same approach is taken when replaying XLOG_HEAP2_PRUNE* records (see
  // heap_xlog_prune_freeze()).
  if ((xlrec.flags & XLH_INSERT_ALL_FROZEN_SET) !== 0 && XLogReadBufferForRedoExtended(record, 1, RBM_ZERO_ON_ERROR, false, vmbuffer) === BLK_NEEDS_REDO) {
    const vmpage: Ptr = BufferGetPage(vmbuffer[0]);
    const vmflags: number = VISIBILITYMAP_ALL_VISIBLE | VISIBILITYMAP_ALL_FROZEN;
    // initialize the page if it was read as zeros
    if (PageIsNew(vmpage)) {
      PageInit(vmpage, BLCKSZ, 0);
    }
    if (visibilitymap_set(blkno[0], vmbuffer[0], vmflags, setPlain(RelFileLocator.alloc(), rlocator, 12)) !== vmflags) {
      PageSetLSN(vmpage, lsn);
    }
  }
  if (BufferIsValid(vmbuffer[0])) {
    UnlockReleaseBuffer(vmbuffer[0]);
  }
}

/** Replay XLOG_HEAP_UPDATE and XLOG_HEAP_HOT_UPDATE records. */
export function heap_xlog_update(record: XLogReaderState, hot_update: boolean): void {
  let $tmp: Ptr;
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_heap_update = xl_heap_update.of(record.record.main_data);
  const oldblk = [0];
  const newblk = [0];
  const obuffer = [0];
  const nbuffer = [0];
  let opage: Ptr = null;
  let npage: Ptr = null;
  let has_vm_old: boolean = false;
  let has_vm_new: boolean = false;
  let offnum: OffsetNumber = 0;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  const prefixlen = scalarBox("u16", 0);
  const suffixlen = scalarBox("u16", 0);
  let newp$: Mem = null, newp = 0;
  let newlen: number = 0;
  let freespace: number = 0;
  let oldaction: XLogRedoAction = 0;
  let newaction: XLogRedoAction = 0;
  let reln: RelationData = null;
  const oldtup = new HeapTupleData();
  // initialize to keep the compiler quiet
  oldtup.t_data = null;
  oldtup.t_len = 0;
  const rlocator = RelFileLocator.alloc();
  XLogRecGetBlockTag(record, HEAP_UPDATE_BLKREF_HEAP_NEW, rlocator, null, newblk);
  if (XLogRecGetBlockTagExtended(record, HEAP_UPDATE_BLKREF_HEAP_OLD, null, null, oldblk, null)) {
    // HOT updates are never done across pages
  } else {
    oldblk[0] = newblk[0];
  }
  const newtid = ItemPointerData.alloc();
  ItemPointerSet(newtid, newblk[0], xlrec.new_offnum);
  // The visibility map may need to be fixed even if the heap page is
  // already up-to-date.
  has_vm_old = record.record.max_block_id >= 3 && record.record.blocks[3].in_use;
  has_vm_new = record.record.max_block_id >= 2 && record.record.blocks[2].in_use;
  if (has_vm_new || has_vm_old) {
    reln = CreateFakeRelcacheEntry(setPlain(RelFileLocator.alloc(), rlocator, 12));
  }
  if (has_vm_new) {
    const vmbuffer_new = [InvalidBuffer];
    if (XLogReadBufferForRedo(record, HEAP_UPDATE_BLKREF_VM_NEW, vmbuffer_new) === BLK_NEEDS_REDO) {
      // If both the old and new heap pages were all-visible and their
      // VM bits are on the same VM page, that single VM page is
      // registered as HEAP_UPDATE_BLKREF_VM_NEW. Clear both heap
      // blocks' VM bits from the single provided VM buffer. It's
      // possible that one of the page's VM bits were already clear, but
      // visibilitymap_clear() is harmless as long as we provide it the
      // correct bits.
      //
      // We must verify that oldblk's VM bits really are on this VM
      // page, rather than relying on the absence of a separate VM_OLD
      // block reference: VM_OLD is also omitted when oldblk is on a
      // different VM page but its bit was already clear.
      if ((xlrec.flags & XLH_UPDATE_OLD_ALL_VISIBLE_CLEARED) !== 0 && visibilitymap_pin_ok(oldblk[0], vmbuffer_new[0])) {
        if (visibilitymap_clear(reln, oldblk[0], vmbuffer_new[0], VISIBILITYMAP_VALID_BITS)) {
          PageSetLSN(BufferGetPage(vmbuffer_new[0]), lsn);
        }
      }
      // If VM_NEW is registered, we are sure newblk is on VM_NEW
      if (visibilitymap_clear(reln, newblk[0], vmbuffer_new[0], VISIBILITYMAP_VALID_BITS)) {
        PageSetLSN(BufferGetPage(vmbuffer_new[0]), lsn);
      }
    }
    if (BufferIsValid(vmbuffer_new[0])) {
      UnlockReleaseBuffer(vmbuffer_new[0]);
    }
  }
  if (has_vm_old) {
    const vmbuffer_old = [InvalidBuffer];
    if (XLogReadBufferForRedo(record, HEAP_UPDATE_BLKREF_VM_OLD, vmbuffer_old) === BLK_NEEDS_REDO) {
      if (visibilitymap_clear(reln, oldblk[0], vmbuffer_old[0], VISIBILITYMAP_VALID_BITS)) {
        PageSetLSN(BufferGetPage(vmbuffer_old[0]), lsn);
      }
    }
    if (BufferIsValid(vmbuffer_old[0])) {
      UnlockReleaseBuffer(vmbuffer_old[0]);
    }
  }
  if (reln) {
    FreeFakeRelcacheEntry(reln);
  }
  // In normal operation, it is important to lock the two pages in
  // page-number order, to avoid possible deadlocks against other update
  // operations going the other way.  However, during WAL replay there can
  // be no other update happening, so we don't need to worry about that.
  // Notice we also don't worry about this when locking VM buffers above.
  //
  // But we *do* need to worry that we don't expose an inconsistent state to
  // Hot Standby queries --- so the original page can't be unlocked before
  // we've added the new tuple to the new page.
  // Deal with old tuple version
  oldaction = XLogReadBufferForRedo(record, (oldblk[0] === newblk[0] ? HEAP_UPDATE_BLKREF_HEAP_NEW : HEAP_UPDATE_BLKREF_HEAP_OLD) & 0xff, obuffer);
  if (oldaction === BLK_NEEDS_REDO) {
    opage = BufferGetPage(obuffer[0]);
    offnum = xlrec.old_offnum;
    if (offnum < 1 || offnum > PageGetMaxOffsetNumber(opage)) {
      throw elog(24, $c, 895, 'heap_xlog_update')("offnum out of range");
    }
    lp = PageGetItemId(opage, offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      throw elog(24, $c, 898, 'heap_xlog_update')("invalid lp");
    }
    htup = HeapTupleHeaderData.of(PageGetItem(opage, lp));
    oldtup.t_data = htup;
    oldtup.t_len = lp.lp_len;
    htup.t_infomask &= -56529;
    htup.t_infomask2 &= ~HEAP_KEYS_UPDATED;
    if (hot_update) {
      HeapTupleHeaderSetHotUpdated(htup);
    } else {
      HeapTupleHeaderClearHotUpdated(htup);
    }
    fix_infomask_from_infobits(xlrec.old_infobits_set, refAt(htup, 20, "u16"), refAt(htup, 18, "u16"));
    HeapTupleHeaderSetXmax(htup, xlrec.old_xmax);
    HeapTupleHeaderSetCmax(htup, FirstCommandId, false);
    // Set forward chain link in t_ctid
    setPlain(htup.t_ctid, newtid, 6);
    // Mark the page as a candidate for pruning
    if (PageHeaderData.of(opage).pd_prune_xid === 0 || TransactionIdPrecedes(record.record.header.xl_xid, PageHeaderData.of(opage).pd_prune_xid)) {
      PageHeaderData.of(opage).pd_prune_xid = record.record.header.xl_xid;
    }
    if (xlrec.flags & XLH_UPDATE_OLD_ALL_VISIBLE_CLEARED) {
      PageClearAllVisible(opage);
    }
    PageSetLSN(opage, lsn);
    MarkBufferDirty(obuffer[0]);
  }
  // Read the page the new tuple goes into, if different from old.
  if (oldblk[0] === newblk[0]) {
    nbuffer[0] = obuffer[0];
    newaction = oldaction;
  } else if (record.record.header.xl_info & XLOG_HEAP_INIT_PAGE) {
    nbuffer[0] = XLogInitBufferForRedo(record, HEAP_UPDATE_BLKREF_HEAP_NEW);
    npage = BufferGetPage(nbuffer[0]);
    PageInit(npage, BufferGetPageSize(nbuffer[0]), 0);
    newaction = BLK_NEEDS_REDO;
  } else {
    newaction = XLogReadBufferForRedo(record, HEAP_UPDATE_BLKREF_HEAP_NEW, nbuffer);
  }
  // Deal with new tuple
  if (newaction === BLK_NEEDS_REDO) {
    let recdata$: Mem = null, recdata = 0;
    let recdata_end: Ptr = null;
    const datalen = [0];
    let tuplen: number = 0;
    recdata$ = memOf($tmp = XLogRecGetBlockData(record, HEAP_UPDATE_BLKREF_HEAP_NEW, datalen)), recdata = offOf($tmp);
    recdata_end = ptrTo(recdata$, recdata + datalen[0]);
    npage = BufferGetPage(nbuffer[0]);
    offnum = xlrec.new_offnum;
    if (PageGetMaxOffsetNumber(npage) + 1 < offnum) {
      throw elog(24, $c, 963, 'heap_xlog_update')("invalid max offset number");
    }
    if (xlrec.flags & XLH_UPDATE_PREFIX_FROM_OLD) {
      prefixlen[0] = peek(ptrTo(recdata$, recdata), "u16");
      recdata += 2;
    }
    if (xlrec.flags & XLH_UPDATE_SUFFIX_FROM_OLD) {
      suffixlen[0] = peek(ptrTo(recdata$, recdata), "u16");
      recdata += 2;
    }
    const xlhdr = xl_heap_header.alloc();
    memcpy(xlhdr, ptrTo(recdata$, recdata), SizeOfHeapHeader);
    recdata += SizeOfHeapHeader;
    tuplen = recdata_end.$o - recdata;
    const tbuf = Anon_heapam_xlog_c_777.alloc();
    htup = tbuf.hdr;
    memset(htup, 0, 23 /* t_bits */);
    // Reconstruct the new tuple using the prefix and/or suffix from the
    // old tuple, and the data stored in the WAL record.
    newp$ = memOf($tmp = htup.$add(SizeofHeapTupleHeader)), newp = offOf($tmp);
    if (prefixlen[0] > 0) {
      let len: number = 0;
      // copy bitmap [+ padding] [+ oid] from WAL record
      len = xlhdr.t_hoff - SizeofHeapTupleHeader | 0;
      memcpy(ptrTo(newp$, newp), ptrTo(recdata$, recdata), len);
      recdata += len;
      newp += len;
      // copy prefix from old tuple
      memcpy(ptrTo(newp$, newp), oldtup.t_data.$add(oldtup.t_data.t_hoff), prefixlen[0]);
      newp += prefixlen[0];
      // copy new tuple data from WAL record
      len = tuplen - (xlhdr.t_hoff - SizeofHeapTupleHeader) | 0;
      memcpy(ptrTo(newp$, newp), ptrTo(recdata$, recdata), len);
      recdata += len;
      newp += len;
    } else {
      // copy bitmap [+ padding] [+ oid] + data from record, all in one
      // go
      memcpy(ptrTo(newp$, newp), ptrTo(recdata$, recdata), tuplen);
      recdata += tuplen;
      newp += tuplen;
    }
    // copy suffix from old tuple
    if (suffixlen[0] > 0) {
      memcpy(ptrTo(newp$, newp), oldtup.t_data.$add(oldtup.t_len + -suffixlen[0]), suffixlen[0]);
    }
    newlen = SizeofHeapTupleHeader + tuplen + prefixlen[0] + suffixlen[0] >>> 0;
    htup.t_infomask2 = xlhdr.t_infomask2;
    htup.t_infomask = xlhdr.t_infomask;
    htup.t_hoff = xlhdr.t_hoff;
    HeapTupleHeaderSetXmin(htup, record.record.header.xl_xid);
    HeapTupleHeaderSetCmin(htup, FirstCommandId);
    HeapTupleHeaderSetXmax(htup, xlrec.new_xmax);
    // Make sure there is no forward chain link in t_ctid
    setPlain(htup.t_ctid, newtid, 6);
    offnum = PageAddItemExtended(npage, htup, newlen, offnum, 3);
    if (offnum === InvalidOffsetNumber) {
      throw elog(24, $c, 1041, 'heap_xlog_update')("failed to add tuple");
    }
    if (xlrec.flags & XLH_UPDATE_NEW_ALL_VISIBLE_CLEARED) {
      PageClearAllVisible(npage);
    }
    // needed to update FSM below
    freespace = PageGetHeapFreeSpace(npage);
    PageSetLSN(npage, lsn);
    // See heap_insert() for why we set pd_prune_xid on insert
    if (PageHeaderData.of(npage).pd_prune_xid === 0 || TransactionIdPrecedes(record.record.header.xl_xid, PageHeaderData.of(npage).pd_prune_xid)) {
      PageHeaderData.of(npage).pd_prune_xid = record.record.header.xl_xid;
    }
    MarkBufferDirty(nbuffer[0]);
  }
  if (BufferIsValid(nbuffer[0]) && nbuffer[0] !== obuffer[0]) {
    UnlockReleaseBuffer(nbuffer[0]);
  }
  if (BufferIsValid(obuffer[0])) {
    UnlockReleaseBuffer(obuffer[0]);
  }
  // If the new page is running low on free space, update the FSM as well.
  // Arbitrarily, our definition of "low" is less than 20%. We can't do much
  // better than that without knowing the fill-factor for the table.
  //
  // However, don't update the FSM on HOT updates, because after crash
  // recovery, either the old or the new tuple will certainly be dead and
  // prunable. After pruning, the page will have roughly as much free space
  // as it did before the update, assuming the new tuple is about the same
  // size as the old one.
  //
  // XXX: Don't do this if the page was restored from full page image. We
  // don't bother to update the FSM in that case, it doesn't need to be
  // totally accurate anyway.
  if (newaction === BLK_NEEDS_REDO && !hot_update && freespace < Math.trunc(BLCKSZ / 5)) {
    XLogRecordPageWithFreeSpace(setPlain(RelFileLocator.alloc(), rlocator, 12), newblk[0], freespace);
  }
}

/** Replay XLOG_HEAP_CONFIRM records. */
export function heap_xlog_confirm(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_heap_confirm = xl_heap_confirm.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.offnum;
    if (offnum < 1 || offnum > PageGetMaxOffsetNumber(page)) {
      throw elog(24, $c, 1099, 'heap_xlog_confirm')("offnum out of range");
    }
    lp = PageGetItemId(page, offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      throw elog(24, $c, 1102, 'heap_xlog_confirm')("invalid lp");
    }
    htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
    // Confirm tuple as actually inserted
    ItemPointerSet(htup.t_ctid, BufferGetBlockNumber(buffer[0]), offnum);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** Replay XLOG_HEAP_LOCK records. */
export function heap_xlog_lock(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_heap_lock = xl_heap_lock.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  // The visibility map may need to be fixed even if the heap page is
  // already up-to-date.
  if (xlrec.flags & XLH_LOCK_ALL_FROZEN_CLEARED) {
    const block = [0];
    const rlocator = RelFileLocator.alloc();
    XLogRecGetBlockTag(record, HEAP_LOCK_BLKREF_HEAP, rlocator, null, block);
    heap_xlog_vm_clear(record, setPlain(RelFileLocator.alloc(), rlocator, 12), block[0], HEAP_LOCK_BLKREF_VM, VISIBILITYMAP_ALL_FROZEN);
  }
  if (XLogReadBufferForRedo(record, HEAP_LOCK_BLKREF_HEAP, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.offnum;
    if (offnum < 1 || offnum > PageGetMaxOffsetNumber(page)) {
      throw elog(24, $c, 1156, 'heap_xlog_lock')("offnum out of range");
    }
    lp = PageGetItemId(page, offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      throw elog(24, $c, 1159, 'heap_xlog_lock')("invalid lp");
    }
    htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
    htup.t_infomask &= -56529;
    htup.t_infomask2 &= ~HEAP_KEYS_UPDATED;
    fix_infomask_from_infobits(xlrec.infobits_set, refAt(htup, 20, "u16"), refAt(htup, 18, "u16"));
    // Clear relevant update flags, but only if the modified infomask says
    // there's no update.
    if (HEAP_XMAX_IS_LOCKED_ONLY(htup.t_infomask)) {
      HeapTupleHeaderClearHotUpdated(htup);
      // Make sure there is no forward chain link in t_ctid
      ItemPointerSet(htup.t_ctid, BufferGetBlockNumber(buffer[0]), offnum);
    }
    HeapTupleHeaderSetXmax(htup, xlrec.xmax);
    HeapTupleHeaderSetCmax(htup, FirstCommandId, false);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** Replay XLOG_HEAP2_LOCK_UPDATED records. */
export function heap_xlog_lock_updated(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  let xlrec: xl_heap_lock_updated = null;
  const buffer = [0];
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  xlrec = xl_heap_lock_updated.of(record.record.main_data);
  // The visibility map may need to be fixed even if the heap page is
  // already up-to-date.
  if (xlrec.flags & XLH_LOCK_ALL_FROZEN_CLEARED) {
    const block = [0];
    const rlocator = RelFileLocator.alloc();
    XLogRecGetBlockTag(record, HEAP_LOCK_BLKREF_HEAP, rlocator, null, block);
    heap_xlog_vm_clear(record, setPlain(RelFileLocator.alloc(), rlocator, 12), block[0], HEAP_LOCK_BLKREF_VM, VISIBILITYMAP_ALL_FROZEN);
  }
  if (XLogReadBufferForRedo(record, HEAP_LOCK_BLKREF_HEAP, buffer) === BLK_NEEDS_REDO) {
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.offnum;
    if (offnum < 1 || offnum > PageGetMaxOffsetNumber(page)) {
      throw elog(24, $c, 1229, 'heap_xlog_lock_updated')("offnum out of range");
    }
    lp = PageGetItemId(page, offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      throw elog(24, $c, 1232, 'heap_xlog_lock_updated')("invalid lp");
    }
    htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
    htup.t_infomask &= -56529;
    htup.t_infomask2 &= ~HEAP_KEYS_UPDATED;
    fix_infomask_from_infobits(xlrec.infobits_set, refAt(htup, 20, "u16"), refAt(htup, 18, "u16"));
    HeapTupleHeaderSetXmax(htup, xlrec.xmax);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
}

/** Replay XLOG_HEAP_INPLACE records. */
export function heap_xlog_inplace(record: XLogReaderState): void {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const xlrec: xl_heap_inplace = xl_heap_inplace.of(record.record.main_data);
  const buffer = [0];
  let page: Ptr = null;
  let offnum: OffsetNumber = 0;
  let lp: ItemIdData = null;
  let htup: HeapTupleHeaderData = null;
  let oldlen: number = 0;
  const newlen = [0];
  if (XLogReadBufferForRedo(record, 0, buffer) === BLK_NEEDS_REDO) {
    const newtup: Ptr = XLogRecGetBlockData(record, 0, newlen);
    page = BufferGetPage(buffer[0]);
    offnum = xlrec.offnum;
    if (offnum < 1 || offnum > PageGetMaxOffsetNumber(page)) {
      throw elog(24, $c, 1273, 'heap_xlog_inplace')("offnum out of range");
    }
    lp = PageGetItemId(page, offnum);
    if (!((lp.lp_flags | 0) === 1)) {
      throw elog(24, $c, 1276, 'heap_xlog_inplace')("invalid lp");
    }
    htup = HeapTupleHeaderData.of(PageGetItem(page, lp));
    oldlen = (lp.lp_len | 0) - htup.t_hoff >>> 0;
    if (oldlen !== newlen[0]) {
      throw elog(24, $c, 1282, 'heap_xlog_inplace')("wrong tuple length");
    }
    memcpy(htup.$add(htup.t_hoff), newtup, newlen[0]);
    PageSetLSN(page, lsn);
    MarkBufferDirty(buffer[0]);
  }
  if (BufferIsValid(buffer[0])) {
    UnlockReleaseBuffer(buffer[0]);
  }
  ProcessCommittedInvalidationMessages(xlrec.msgs, xlrec.nmsgs, xlrec.relcacheInitFileInval, xlrec.dbId, xlrec.tsId);
}

export function heap_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // These operations don't overwrite MVCC data so no conflict processing is
  // required. The ones in heap2 rmgr do.
  switch (info & XLOG_HEAP_OPMASK) {
    case XLOG_HEAP_INSERT:
      heap_xlog_insert(record);
      break;
    case XLOG_HEAP_DELETE:
      heap_xlog_delete(record);
      break;
    case XLOG_HEAP_UPDATE:
      heap_xlog_update(record, false);
      break;
    case XLOG_HEAP_TRUNCATE:
      // TRUNCATE is a no-op because the actions are already logged as
      // SMGR WAL records.  TRUNCATE WAL record only exists for logical
      // decoding.
      break;
    case XLOG_HEAP_HOT_UPDATE:
      heap_xlog_update(record, true);
      break;
    case XLOG_HEAP_CONFIRM:
      heap_xlog_confirm(record);
      break;
    case XLOG_HEAP_LOCK:
      heap_xlog_lock(record);
      break;
    case XLOG_HEAP_INPLACE:
      heap_xlog_inplace(record);
      break;
    default:
      throw elog(24, $c, 1341, 'heap_redo')("heap_redo: unknown op code %u", info);
  }
}

export function heap2_redo(record: XLogReaderState): void {
  const info: number = (record.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  switch (info & XLOG_HEAP_OPMASK) {
    case XLOG_HEAP2_PRUNE_ON_ACCESS:
    case XLOG_HEAP2_PRUNE_VACUUM_SCAN:
    case XLOG_HEAP2_PRUNE_VACUUM_CLEANUP:
      heap_xlog_prune_freeze(record);
      break;
    case XLOG_HEAP2_MULTI_INSERT:
      heap_xlog_multi_insert(record);
      break;
    case XLOG_HEAP2_LOCK_UPDATED:
      heap_xlog_lock_updated(record);
      break;
    case XLOG_HEAP2_NEW_CID:
      // Nothing to do on a real replay, only used during logical
      // decoding.
      break;
    case XLOG_HEAP2_REWRITE:
      heap_xlog_logical_rewrite(record);
      break;
    default:
      throw elog(24, $c, 1374, 'heap2_redo')("heap2_redo: unknown op code %u", info);
  }
}

/** Mask a heap page before performing consistency checks on it. */
export function heap_mask(pagedata: Ptr, blkno: BlockNumber): void {
  const page: Ptr = pagedata;
  let off: OffsetNumber = 0;
  mask_page_lsn_and_checksum(page);
  mask_page_hint_bits(page);
  mask_unused_space(page);
  for (off = 1; off <= PageGetMaxOffsetNumber(page); off++) {
    const iid: ItemIdData = PageGetItemId(page, off);
    let page_item: Ptr = null;
    page_item = page.$add(iid.lp_off | 0);
    if ((iid.lp_flags | 0) === 1) {
      const page_htup: HeapTupleHeaderData = HeapTupleHeaderData.of(page_item);
      // If xmin of a tuple is not yet frozen, we should ignore
      // differences in hint bits, since they can be set without
      // emitting WAL.
      if (!HeapTupleHeaderXminFrozen(page_htup)) {
        page_htup.t_infomask &= ~HEAP_XACT_MASK;
      } else {
        // Still we need to mask xmax hint bits.
        page_htup.t_infomask &= ~HEAP_XMAX_INVALID;
        page_htup.t_infomask &= ~HEAP_XMAX_COMMITTED;
      }
      // During replay, we set Command Id to FirstCommandId. Hence, mask
      // it. See heap_xlog_insert() for details.
      page_htup.$m.setU32(page_htup.$o + 8 /* t_choice.t_heap.t_field3.t_cid */, MASK_MARKER);
      // For a speculative tuple, heap_insert() does not set ctid in the
      // caller-passed heap tuple itself, leaving the ctid field to
      // contain a speculative token value - a per-backend monotonically
      // increasing identifier. Besides, it does not WAL-log ctid under
      // any circumstances.
      //
      // During redo, heap_xlog_insert() sets t_ctid to current block
      // number and self offset number. It doesn't care about any
      // speculative insertions on the primary. Hence, we set t_ctid to
      // current block number and self offset number to ignore any
      // inconsistency.
      if (HeapTupleHeaderIsSpeculative(page_htup)) {
        ItemPointerSet(page_htup.t_ctid, blkno, off);
      }
      // NB: Not ignoring ctid changes due to the tuple having moved
      // (i.e. HeapTupleHeaderIndicatesMovedPartitions), because that's
      // important information that needs to be in-sync between primary
      // and standby, and thus is WAL logged.
    }
    // Ignore any padding bytes after the tuple, when the length of the
    // item is not MAXALIGNed.
    if ((iid.lp_len | 0) !== 0) {
      const len: number = iid.lp_len | 0;
      const padlen: number = alignDown(len + 7, 8) - len | 0;
      if (padlen > 0) {
        memset(page_item.$add(len), MASK_MARKER, padlen);
      }
    }
  }
}
