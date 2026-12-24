// heapam_indexscan.c
//   heap table plain index scan and index-only scan code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/heap/heapam_indexscan.c
import { HeapCheckForSerializableConflictOut } from './heapam.ts';
import { HeapTupleIsSurelyDead, HeapTupleSatisfiesVisibility } from './heapam_visibility.ts';
import { heap_page_prune_opt } from './pruneheap.ts';
import { ExecStoreBufferHeapTuple } from '../../executor/execTuples.ts';
import { ReadBuffer, ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { GlobalVisTestFor } from '../../storage/ipc/procarray.ts';
import { PredicateLockTID } from '../../storage/lmgr/predicate.ts';
import { IndexFetchHeapData } from '../../../include/access/heapam.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { HeapTupleHeaderGetUpdateXid, HeapTupleHeaderGetXmin, HeapTupleIsHeapOnly, HeapTupleIsHotUpdated } from '../../../include/access/htup_details.inline.ts';
import { SO_HINT_REL_READ_ONLY } from '../../../include/access/tableam.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerSet, ItemPointerSetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { SNAPSHOT_HISTORIC_MVCC, SNAPSHOT_MVCC } from '../../../include/utils/snapshot.ts';
import { Arr, Ptr, setPlain, sizeof } from '../../../runtime/c.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { GlobalVisState } from '../../storage/ipc/procarray.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { IndexFetchTableData } from '../../../include/access/relscan.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { BufferHeapTupleTableSlot, TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

/** Index Scan Callbacks for heap AM */
export function heapam_index_fetch_begin(rel: RelationData, flags: number): IndexFetchTableData {
  const hscan: IndexFetchHeapData = new IndexFetchHeapData();
  hscan.rel = rel;
  hscan.flags = flags;
  hscan.xs_cbuf = InvalidBuffer;
  hscan.xs_blk = InvalidBlockNumber;
  hscan.xs_vmbuffer = InvalidBuffer;
  return hscan;
}

export function heapam_index_fetch_reset(scan: IndexFetchTableData): void {
  // Resets are a no-op.
  //
  // Deliberately avoid dropping pins now held in xs_cbuf and xs_vmbuffer.
  // This saves cycles during certain tight nested loop joins (it can avoid
  // repeated pinning and unpinning of the same buffer across rescans).
}

export function heapam_index_fetch_end(scan: IndexFetchTableData): void {
  const hscan: IndexFetchHeapData = scan as any as IndexFetchHeapData;
  // drop pin if there's a pinned heap page
  if (BufferIsValid(hscan.xs_cbuf)) {
    ReleaseBuffer(hscan.xs_cbuf);
  }
  // drop pin if there's a pinned visibility map page
  if (BufferIsValid(hscan.xs_vmbuffer)) {
    ReleaseBuffer(hscan.xs_vmbuffer);
  }
  pfree(hscan);
}

/**
 * heap_hot_search_buffer  - search HOT chain for tuple satisfying snapshot
 *
 * On entry, *tid is the TID of a tuple (either a simple tuple, or the root
 * of a HOT chain), and buffer is the buffer holding this tuple.  We search
 * for the first chain member satisfying the given snapshot.  If one is
 * found, we update *tid to reference that tuple's offset number, and
 * return true.  If no match, return false without modifying *tid.
 *
 * heapTuple is a caller-supplied buffer.  When a match is found, we return
 * the tuple here, in addition to updating *tid.  If no match is found, the
 * contents of this buffer on return are undefined.
 *
 * If all_dead is not NULL, we check non-visible tuples to see if they are
 * globally dead; *all_dead is set true if all members of the HOT chain
 * are vacuumable, false if not.
 *
 * Unlike heap_fetch, the caller must already have pin and (at least) share
 * lock on the buffer; it is still pinned/locked at exit.
 */
export function heap_hot_search_buffer(tid: ItemPointerData, relation: RelationData, buffer: Buffer, snapshot: SnapshotData, heapTuple: HeapTupleData, all_dead: Arr<boolean>, first_call: boolean): boolean {
  const page: Ptr = BufferGetPage(buffer);
  let prev_xmax: TransactionId = InvalidTransactionId;
  let blkno: BlockNumber = 0;
  let offnum: OffsetNumber = 0;
  let at_chain_start: boolean = false;
  let valid: boolean = false;
  let skip: boolean = false;
  let vistest: GlobalVisState = null;
  // If this is not the first call, previous call returned a (live!) tuple
  if (all_dead) {
    all_dead[0] = first_call;
  }
  blkno = ItemPointerGetBlockNumber(tid);
  offnum = ItemPointerGetOffsetNumber(tid);
  at_chain_start = first_call;
  skip = !first_call;
  // XXX: we should assert that a snapshot is pushed or registered
  // Scan through possible multiple members of HOT-chain
  for (;;) {
    let lp: ItemIdData = null;
    // check for bogus TID
    if (offnum < FirstOffsetNumber || offnum > PageGetMaxOffsetNumber(page)) {
      break;
    }
    lp = PageGetItemId(page, offnum);
    // check for unused, dead, or redirected items
    if (!((lp.lp_flags | 0) === 1)) {
      // We should only see a redirect at start of chain
      if ((lp.lp_flags | 0) === 2 && at_chain_start) {
        // Follow the redirect
        offnum = lp.lp_off & 0xffff;
        at_chain_start = false;
        continue;
      }
      // else must be end of chain
      break;
    }
    // Update heapTuple to point to the element of the HOT chain we're
    // currently investigating. Having t_self set correctly is important
    // because the SSI checks and the *Satisfies routine for historical
    // MVCC snapshots need the correct tid to decide about the visibility.
    heapTuple.t_data = HeapTupleHeaderData.of(PageGetItem(page, lp));
    heapTuple.t_len = lp.lp_len;
    heapTuple.t_tableOid = relation.rd_id;
    ItemPointerSet(heapTuple.t_self, blkno, offnum);
    // Shouldn't see a HEAP_ONLY tuple at chain start.
    if (at_chain_start && HeapTupleIsHeapOnly(heapTuple)) {
      break;
    }
    // The xmin should match the previous xmax value, else chain is
    // broken.
    if (prev_xmax !== 0 && prev_xmax !== HeapTupleHeaderGetXmin(heapTuple.t_data)) {
      break;
    }
    // When first_call is true (and thus, skip is initially false) we'll
    // return the first tuple we find.  But on later passes, heapTuple
    // will initially be pointing to the tuple we returned last time.
    // Returning it again would be incorrect (and would loop forever), so
    // we skip it and return the next match we find.
    if (!skip) {
      // If it's visible per the snapshot, we must return it
      valid = HeapTupleSatisfiesVisibility(heapTuple, snapshot, buffer);
      HeapCheckForSerializableConflictOut(valid, relation, heapTuple, buffer, snapshot);
      if (valid) {
        ItemPointerSetOffsetNumber(tid, offnum);
        PredicateLockTID(relation, heapTuple.t_self, snapshot, HeapTupleHeaderGetXmin(heapTuple.t_data));
        if (all_dead) {
          all_dead[0] = false;
        }
        return true;
      }
    }
    skip = false;
    // If we can't see it, maybe no one else can either.  At caller
    // request, check whether all chain members are dead to all
    // transactions.
    //
    // Note: if you change the criterion here for what is "dead", fix the
    // planner's get_actual_variable_range() function to match.
    if (all_dead !== null && all_dead[0]) {
      if (vistest === null) {
        vistest = GlobalVisTestFor(relation);
      }
      if (!HeapTupleIsSurelyDead(heapTuple, vistest)) {
        all_dead[0] = false;
      }
    }
    // Check to see if HOT chain continues past this tuple; if so fetch
    // the next offnum and loop around.
    if (HeapTupleIsHotUpdated(heapTuple)) {
      offnum = ItemPointerGetOffsetNumber(heapTuple.t_data.t_ctid);
      at_chain_start = false;
      prev_xmax = HeapTupleHeaderGetUpdateXid(heapTuple.t_data);
    } else {
      break;
    }
    // end of chain
  }
  return false;
}

export function heapam_index_fetch_tuple(scan: IndexFetchTableData, tid: ItemPointerData, snapshot: SnapshotData, slot: TupleTableSlot, heap_continue: Arr<boolean>, all_dead: Arr<boolean>): boolean {
  const hscan: IndexFetchHeapData = scan as any as IndexFetchHeapData;
  const bslot: BufferHeapTupleTableSlot = slot as any as BufferHeapTupleTableSlot;
  let got_heap_tuple: boolean = false;
  // We can skip the buffer-switching logic if we're on the same page.
  if (hscan.xs_blk !== ItemPointerGetBlockNumber(tid)) {
    // Remember this buffer's block number for next time
    hscan.xs_blk = ItemPointerGetBlockNumber(tid);
    if (BufferIsValid(hscan.xs_cbuf)) {
      ReleaseBuffer(hscan.xs_cbuf);
    }
    hscan.xs_cbuf = ReadBuffer(hscan.rel, hscan.xs_blk);
    // Prune page when it is pinned for the first time
    heap_page_prune_opt(hscan.rel, hscan.xs_cbuf, hscan.xs_vmbuffer$, (hscan.flags & SO_HINT_REL_READ_ONLY) !== 0);
  }
  // Obtain share-lock on the buffer so we can examine visibility
  LockBuffer(hscan.xs_cbuf, BUFFER_LOCK_SHARE);
  got_heap_tuple = heap_hot_search_buffer(tid, hscan.rel, hscan.xs_cbuf, snapshot, bslot.tupdata, all_dead, !heap_continue[0]);
  setPlain(bslot.tupdata.t_self, tid, 6);
  LockBuffer(hscan.xs_cbuf, BUFFER_LOCK_UNLOCK);
  if (got_heap_tuple) {
    // Only in a non-MVCC snapshot can more than one member of the HOT
    // chain be visible.
    heap_continue[0] = !(snapshot.snapshot_type === SNAPSHOT_MVCC || snapshot.snapshot_type === SNAPSHOT_HISTORIC_MVCC);
    slot.tts_tableOid = scan.rel.rd_id;
    ExecStoreBufferHeapTuple(bslot.tupdata, slot, hscan.xs_cbuf);
  } else {
    // We've reached the end of the HOT chain.
    heap_continue[0] = false;
  }
  return got_heap_tuple;
}
