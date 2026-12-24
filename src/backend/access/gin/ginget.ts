// ginget.c
//   fetch tuples from a GIN scan.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/ginget.c
import { freeGinBtreeStack, ginFindLeafPage, ginStepRight } from './ginbtree.ts';
import { GinDataLeafPageGetItems, GinDataLeafPageGetItemsToTbm, ginScanBeginPostingTree } from './gindatapage.ts';
import { ginPrepareEntryScan, ginReadTuple } from './ginentrypage.ts';
import { ginFreeScanKeys, ginNewScanKey } from './ginscan.ts';
import { gintuple_get_attrnum, gintuple_get_key } from './ginutil.ts';
import { tbm_add_page, tbm_add_tuples, tbm_begin_private_iterate, tbm_create, tbm_end_private_iterate, tbm_extract_page_tuple, tbm_free, tbm_is_empty, tbm_private_iterate } from '../../nodes/tidbitmap.ts';
import { BufferGetBlockNumber, IncrBufferRefCount, ReadBuffer, ReleaseBuffer, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PredicateLockPage } from '../../storage/lmgr/predicate.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { datumCopy } from '../../utils/adt/datum.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall4Coll } from '../../utils/fmgr/fmgr.ts';
import { work_mem } from '../../utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextReset } from '../../utils/mmgr/mcxt.ts';
import { pg_global_prng_state, pg_prng_double } from '../../../common/pg_prng.ts';
import { GIN_FALSE, GIN_MAYBE, GIN_SEARCH_MODE_ALL, GIN_TRUE } from '../../../include/access/gin.ts';
import { GIN_SHARE, GIN_UNLOCK, GinBtreeData, GinScanKeyData } from '../../../include/access/gin_private.ts';
import { ginCompareEntries, ginCompareItemPointers } from '../../../include/access/gin_private.inline.ts';
import { GIN_CAT_EMPTY_QUERY, GIN_CAT_NORM_KEY, GIN_CAT_NULL_ITEM, GIN_DELETED, GIN_METAPAGE_BLKNO, GinMetaPageData, GinPageOpaqueData } from '../../../include/access/ginblock.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { TBM_MAX_TUPLES_PER_PAGE } from '../../../include/nodes/tidbitmap.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumberNoCheck, ItemPointerSet, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { Arr, Datum, Layout, Ptr, Struct, asArr, byteBox, elemAt, fillAs, memset, newArray, newBytes, numbers, setPlain, subArr, typed } from '../../../runtime/c.ts';
import { DatumGetInt32, DatumGetPointer, UInt16GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { qsort_arg } from '../../../runtime/sort.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { GinTernaryValue } from '../../../include/access/gin.ts';
import type { GinBtreeStack, GinScanEntryData, GinScanOpaqueData, GinState } from '../../../include/access/gin_private.ts';
import type { GinNullCategory } from '../../../include/access/ginblock.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { CompactAttribute } from '../../../include/access/tupdesc.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';

export class pendingPosition extends Struct {
  pendingBuffer: Buffer = 0;
  firstOffset: OffsetNumber = 0;
  lastOffset: OffsetNumber = 0;
  item: ItemPointerData = ItemPointerData.alloc();
  hasMatchKey: Arr<boolean> = null;
  $copy(s: any): void { this.pendingBuffer = s.pendingBuffer; this.firstOffset = s.firstOffset; this.lastOffset = s.lastOffset; this.item.$set(s.item); this.hasMatchKey = s.hasMatchKey; }
  $clear(): void { this.pendingBuffer = 0; this.firstOffset = 0; this.lastOffset = 0; memset(this.item, 0, ItemPointerData.$size); this.hasMatchKey = null; }
  static at(p: pendingPosition, i: number): pendingPosition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["pendingBuffer", 0, "i32", 0], ["firstOffset", 4, "u16", 0], ["lastOffset", 6, "u16", 0], ["item", 8, "mem", 0, () => ItemPointerData], ["hasMatchKey", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'ginget.c';

// GUC parameter
export let GinFuzzySearchLimit: number = 0;
export function set_GinFuzzySearchLimit(v: number): number { return (GinFuzzySearchLimit = v); }

/** Goes to the next page if current offset is outside of bounds */
export function moveRightIfItNeeded(btree: GinBtreeData, stack: GinBtreeStack, snapshot: SnapshotData): boolean {
  const page: Ptr = BufferGetPage(stack.buffer);
  if (stack.off > PageGetMaxOffsetNumber(page)) {
    // We scanned the whole page, so we should take right page
    if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
      return false; // no more pages
    }
    stack.buffer = ginStepRight(stack.buffer, btree.index, GIN_SHARE);
    stack.blkno = BufferGetBlockNumber(stack.buffer);
    stack.off = FirstOffsetNumber;
    PredicateLockPage(btree.index, stack.blkno, snapshot);
  }
  return true;
}

/**
 * Scan all pages of a posting tree and save all its heap ItemPointers
 * in scanEntry->matchBitmap
 */
export function scanPostingTree(index: RelationData, scanEntry: GinScanEntryData, rootPostingTree: BlockNumber): void {
  let stack: GinBtreeStack = null;
  let buffer: Buffer = 0;
  let page: Ptr = null;
  const btree = new GinBtreeData();
  // Descend to the leftmost leaf page
  stack = ginScanBeginPostingTree(btree, index, rootPostingTree);
  buffer = stack.buffer;
  IncrBufferRefCount(buffer); // prevent unpin in freeGinBtreeStack
  freeGinBtreeStack(stack);
  // Loop iterates through all leaf pages of posting tree
  for (;;) {
    page = BufferGetPage(buffer);
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & GIN_DELETED) === 0) {
      const n: number = GinDataLeafPageGetItemsToTbm(page, scanEntry.matchBitmap);
      scanEntry.predictNumberResult = (scanEntry.predictNumberResult + (n >>> 0)) >>> 0;
    }
    if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
      break;
    }
    // no more pages
    buffer = ginStepRight(buffer, index, GIN_SHARE);
  }
  UnlockReleaseBuffer(buffer);
}

/**
 * Collects TIDs into scanEntry->matchBitmap for all heap tuples that
 * match the search entry.  This supports three different match modes:
 *
 * 1. Partial-match support: scan from current point until the
 *   comparePartialFn says we're done.
 * 2. SEARCH_MODE_ALL: scan from current point (which should be first
 *   key for the current attnum) until we hit null items or end of attnum
 * 3. SEARCH_MODE_EVERYTHING: scan from current point (which should be first
 *   key for the current attnum) until we hit end of attnum
 *
 * Returns true if done, false if it's necessary to restart scan from scratch
 */
export function collectMatchBitmap(btree: GinBtreeData, stack: GinBtreeStack, scanEntry: GinScanEntryData, snapshot: SnapshotData): boolean {
  let attnum: OffsetNumber = 0;
  let attr: CompactAttribute = null;
  // Initialize empty bitmap result
  scanEntry.matchBitmap = tbm_create(work_mem * 1024, null);
  // Null query cannot partial-match anything
  if (scanEntry.isPartialMatch && scanEntry.queryCategory !== GIN_CAT_NORM_KEY) {
    return true;
  }
  // Locate tupdesc entry for key column (for attbyval/attlen data)
  attnum = scanEntry.attnum;
  attr = TupleDescCompactAttr(btree.ginstate.origTupdesc, attnum - 1);
  // Predicate lock entry leaf page, following pages will be locked by
  // moveRightIfItNeeded()
  PredicateLockPage(btree.index, BufferGetBlockNumber(stack.buffer), snapshot);
  for (;;) {
    let page: Ptr = null;
    let itup: IndexTupleData = null;
    let idatum: Datum = 0;
    const icategory = byteBox(0);
    // stack->off points to the interested entry, buffer is already locked
    if (moveRightIfItNeeded(btree, stack, snapshot) === false) {
      return true;
    }
    page = BufferGetPage(stack.buffer);
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, stack.off)));
    // If tuple stores another attribute then stop scan
    if (gintuple_get_attrnum(btree.ginstate, itup) !== attnum) {
      return true;
    }
    // Safe to fetch attribute value
    idatum = gintuple_get_key(btree.ginstate, itup, icategory);
    // Check for appropriate scan stop conditions
    if (scanEntry.isPartialMatch) {
      let cmp: number = 0;
      // In partial match, stop scan at any null (including
      // placeholders); partial matches never match nulls
      if (icategory.$m.i8[icategory.$o] !== GIN_CAT_NORM_KEY) {
        return true;
      }
      // Check of partial match.
      // case cmp == 0 => match
      // case cmp > 0 => not match and finish scan
      // case cmp < 0 => not match and continue scan
      cmp = DatumGetInt32(FunctionCall4Coll(btree.ginstate.comparePartialFn[attnum - 1], btree.ginstate.supportCollation[attnum - 1], scanEntry.queryKey, idatum, UInt16GetDatum(scanEntry.strategy), scanEntry.extra_data ?? 0));
      if (cmp > 0) {
        return true;
      } else if (cmp < 0) {
        stack.off++;
        continue;
      }
    } else if (scanEntry.searchMode === GIN_SEARCH_MODE_ALL) {
      // In ALL mode, we are not interested in null items, so we can
      // stop if we get to a null-item placeholder (which will be the
      // last entry for a given attnum).  We do want to include NULL_KEY
      // and EMPTY_ITEM entries, though.
      if (icategory.$m.i8[icategory.$o] === GIN_CAT_NULL_ITEM) {
        return true;
      }
    }
    // OK, we want to return the TIDs listed in this entry.
    if (ItemPointerGetOffsetNumberNoCheck(itup) === 0xffff) {
      const rootPostingTree: BlockNumber = ItemPointerGetBlockNumberNoCheck(itup);
      // We should unlock current page (but not unpin) during tree scan
      // to prevent deadlock with vacuum processes.
      //
      // We save current entry value (idatum) to be able to re-find our
      // tuple after re-locking
      if (icategory.$m.i8[icategory.$o] === GIN_CAT_NORM_KEY) {
        idatum = datumCopy(idatum, attr.attbyval, attr.attlen);
      }
      LockBuffer(stack.buffer, GIN_UNLOCK);
      // Acquire predicate lock on the posting tree.  We already hold a
      // lock on the entry page, but insertions to the posting tree
      // don't check for conflicts on that level.
      PredicateLockPage(btree.index, rootPostingTree, snapshot);
      // Collect all the TIDs in this entry's posting tree
      scanPostingTree(btree.index, scanEntry, rootPostingTree);
      // We lock again the entry page and while it was unlocked insert
      // might have occurred, so we need to re-find our position.
      LockBuffer(stack.buffer, GIN_SHARE);
      page = BufferGetPage(stack.buffer);
      if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
        // Root page becomes non-leaf while we unlock it. We will
        // start again, this situation doesn't occur often - root can
        // became a non-leaf only once per life of index.
        return false;
      }
      // Search forward to re-find idatum
      for (;;) {
        if (moveRightIfItNeeded(btree, stack, snapshot) === false) {
          throw ereport(21, $c, 269, 'collectMatchBitmap')(errcode(2600), errmsg("failed to re-find tuple within index \"%s\"", btree.index.rd_rel.relname.data));
        }
        page = BufferGetPage(stack.buffer);
        itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, stack.off)));
        if (gintuple_get_attrnum(btree.ginstate, itup) === attnum) {
          let newDatum: Datum = 0;
          const newCategory = byteBox(0);
          newDatum = gintuple_get_key(btree.ginstate, itup, newCategory);
          if (ginCompareEntries(btree.ginstate, attnum, newDatum, newCategory.$m.i8[newCategory.$o], idatum, icategory.$m.i8[icategory.$o]) === 0) {
            break;
          }
          // Found!
        }
        stack.off++;
      }
      if (icategory.$m.i8[icategory.$o] === GIN_CAT_NORM_KEY && !attr.attbyval) {
        pfree(DatumGetPointer(idatum));
      }
    } else {
      let ipd: ItemPointerData = null;
      const nipd = [0];
      ipd = ginReadTuple(btree.ginstate, scanEntry.attnum, itup, nipd);
      tbm_add_tuples(scanEntry.matchBitmap, ipd, nipd[0], false);
      scanEntry.predictNumberResult = (scanEntry.predictNumberResult + ItemPointerGetOffsetNumberNoCheck(itup)) >>> 0;
      pfree(ipd);
    }
    // Done with this entry, go to the next
    stack.off++;
  }
}

/** Start* functions setup beginning state of searches: finds correct buffer and pins it. */
export function startScanEntry(ginstate: GinState, entry: GinScanEntryData, snapshot: SnapshotData): void {
  let btreeEntry: GinBtreeData;
  let stackEntry: GinBtreeStack = null;
  let page: Ptr = null;
  let needUnlock: boolean = false;
  btreeEntry = new GinBtreeData();
  restartScanEntry$again: for (;;) {
    entry.buffer = InvalidBuffer;
    ItemPointerSet(entry.curItem, 0, 0);
    entry.offset = InvalidOffsetNumber;
    if (entry.list) {
      pfree(entry.list);
    }
    entry.list = null;
    entry.nlist = 0;
    entry.matchBitmap = null;
    entry.matchNtuples = -1;
    entry.matchResult.blockno = InvalidBlockNumber;
    entry.reduceResult = false;
    entry.predictNumberResult = 0;
    // we should find entry, and begin scan of posting tree or just store
    // posting list in memory
    ginPrepareEntryScan(btreeEntry, entry.attnum, entry.queryKey, entry.queryCategory, ginstate);
    stackEntry = ginFindLeafPage(btreeEntry, true, false);
    page = BufferGetPage(stackEntry.buffer);
    // ginFindLeafPage() will have already checked snapshot age.
    needUnlock = true;
    entry.isFinished = true;
    if (entry.isPartialMatch || entry.queryCategory === GIN_CAT_EMPTY_QUERY) {
      // btreeEntry.findItem locates the first item >= given search key.
      // (For GIN_CAT_EMPTY_QUERY, it will find the leftmost index item
      // because of the way the GIN_CAT_EMPTY_QUERY category code is
      // assigned.)  We scan forward from there and collect all TIDs needed
      // for the entry type.
      btreeEntry.findItem(btreeEntry, stackEntry);
      if (collectMatchBitmap(btreeEntry, stackEntry, entry, snapshot) === false) {
        // GIN tree was seriously restructured, so we will cleanup all
        // found data and rescan. See comments near 'return false' in
        // collectMatchBitmap()
        if (entry.matchBitmap) {
          if (entry.matchIterator) {
            tbm_end_private_iterate(entry.matchIterator);
          }
          entry.matchIterator = null;
          tbm_free(entry.matchBitmap);
          entry.matchBitmap = null;
        }
        LockBuffer(stackEntry.buffer, GIN_UNLOCK);
        freeGinBtreeStack(stackEntry);
        continue restartScanEntry$again;
      }
      if (entry.matchBitmap !== null && !tbm_is_empty(entry.matchBitmap)) {
        entry.matchIterator = tbm_begin_private_iterate(entry.matchBitmap);
        entry.isFinished = false;
      }
    } else if (btreeEntry.findItem(btreeEntry, stackEntry)) {
      const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, stackEntry.off)));
      if (ItemPointerGetOffsetNumberNoCheck(itup) === 0xffff) {
        const rootPostingTree: BlockNumber = ItemPointerGetBlockNumberNoCheck(itup);
        let stack: GinBtreeStack = null;
        let entrypage: Ptr = null;
        // This is an equality scan, so lock the root of the posting tree.
        // It represents a lock on the exact key value, and covers all the
        // items in the posting tree.
        PredicateLockPage(ginstate.index, rootPostingTree, snapshot);
        // We should unlock entry page before touching posting tree to
        // prevent deadlocks with vacuum processes. Because entry is never
        // deleted from page and posting tree is never reduced to the
        // posting list, we can unlock page after getting BlockNumber of
        // root of posting tree.
        LockBuffer(stackEntry.buffer, GIN_UNLOCK);
        needUnlock = false;
        stack = ginScanBeginPostingTree(entry.btree, ginstate.index, rootPostingTree);
        entry.buffer = stack.buffer;
        // We keep buffer pinned because we need to prevent deletion of
        // page during scan. See GIN's vacuum implementation. RefCount is
        // increased to keep buffer pinned after freeGinBtreeStack() call.
        IncrBufferRefCount(entry.buffer);
        entrypage = BufferGetPage(entry.buffer);
        const minItem = ItemPointerData.alloc();
        // Load the first page into memory.
        ItemPointerSet(minItem, 0, 0);
        entry.list = GinDataLeafPageGetItems(entrypage, entry.nlist$, setPlain(ItemPointerData.alloc(), minItem, 6));
        entry.predictNumberResult = Math.imul(stack.predictNumber, entry.nlist >>> 0) >>> 0;
        LockBuffer(entry.buffer, GIN_UNLOCK);
        freeGinBtreeStack(stack);
        entry.isFinished = false;
      } else {
        // Lock the entry leaf page.  This is more coarse-grained than
        // necessary, because it will conflict with any insertions that
        // land on the same leaf page, not only the exact key we searched
        // for.  But locking an individual tuple would require updating
        // that lock whenever it moves because of insertions or vacuums,
        // which seems too complicated.
        PredicateLockPage(ginstate.index, BufferGetBlockNumber(stackEntry.buffer), snapshot);
        if (ItemPointerGetOffsetNumberNoCheck(itup) > 0) {
          entry.list = ginReadTuple(ginstate, entry.attnum, itup, entry.nlist$);
          entry.predictNumberResult = entry.nlist >>> 0;
          entry.isFinished = false;
        }
      }
    } else {
      // No entry found.  Predicate lock the leaf page, to lock the place
      // where the entry would've been, had there been one.
      PredicateLockPage(ginstate.index, BufferGetBlockNumber(stackEntry.buffer), snapshot);
    }
    if (needUnlock) {
      LockBuffer(stackEntry.buffer, GIN_UNLOCK);
    }
    freeGinBtreeStack(stackEntry);
    break;
  }
}

/**
 * Comparison function for scan entry indexes. Sorts by predictNumberResult,
 * least frequent items first.
 */
export function entryIndexByFrequencyCmp(a1: any, a2: any, arg: any): number {
  const key: GinScanKeyData = arg;
  const i1: number = asArr(a1, "i32")[0];
  const i2: number = asArr(a2, "i32")[0];
  const n1: number = key.scanEntry[i1].predictNumberResult;
  const n2: number = key.scanEntry[i2].predictNumberResult;
  if (n1 < n2) {
    return -1;
  } else if (n1 === n2) {
    return 0;
  } else {
    return 1;
  }
}

export function startScanKey(ginstate: GinState, so: GinScanOpaqueData, key: GinScanKeyData): void {
  const oldCtx: MemoryContextData = CurrentMemoryContext;
  let i: number = 0;
  let j: number = 0;
  let entryIndexes: Arr<number> = null;
  ItemPointerSet(key.curItem, 0, 0);
  key.curItemMatches = false;
  key.recheckCurItem = false;
  key.isFinished = false;
  // Divide the entries into two distinct sets: required and additional.
  // Additional entries are not enough for a match alone, without any items
  // from the required set, but are needed by the consistent function to
  // decide if an item matches. When scanning, we can skip over items from
  // additional entries that have no corresponding matches in any of the
  // required entries. That speeds up queries like "frequent & rare"
  // considerably, if the frequent term can be put in the additional set.
  //
  // There can be many legal ways to divide them entries into these two
  // sets. A conservative division is to just put everything in the required
  // set, but the more you can put in the additional set, the more you can
  // skip during the scan. To maximize skipping, we try to put as many
  // frequent items as possible into additional, and less frequent ones into
  // required. To do that, sort the entries by frequency
  // (predictNumberResult), and put entries into the required set in that
  // order, until the consistent function says that none of the remaining
  // entries can form a match, without any items from the required set. The
  // rest go to the additional set.
  //
  // Exclude-only scan keys are known to have no required entries.
  if (key.excludeOnly) {
    MemoryContextSwitchTo(so.keyCtx);
    key.nrequired = 0;
    key.nadditional = key.nentries | 0;
    key.additionalEntries = newArray(key.nadditional, null);
    for (i = 0; i < key.nadditional; i++) {
      key.additionalEntries[i] = key.scanEntry[i];
    }
  } else if (key.nentries > 1) {
    MemoryContextSwitchTo(so.tempCtx);
    entryIndexes = numbers(Int32Array, key.nentries);
    for (i = 0; i >>> 0 < key.nentries; i++) {
      entryIndexes[i] = i;
    }
    qsort_arg(typed(entryIndexes, "i32"), key.nentries, 4, entryIndexByFrequencyCmp, key);
    for (i = 1; i >>> 0 < key.nentries; i++) {
      key.entryRes.$put(entryIndexes[i], GIN_MAYBE);
    }
    for (i = 0; i >>> 0 < (key.nentries - 1) >>> 0; i++) {
      // Pass all entries <= i as FALSE, and the rest as MAYBE
      key.entryRes.$put(entryIndexes[i], GIN_FALSE);
      if (key.triConsistentFn(key) === GIN_FALSE) {
        break;
      }
      // Make this loop interruptible in case there are many keys
      CHECK_FOR_INTERRUPTS();
    }
    // i is now the last required entry.
    MemoryContextSwitchTo(so.keyCtx);
    key.nrequired = i + 1;
    key.nadditional = (key.nentries - (key.nrequired >>> 0)) >>> 0 | 0;
    key.requiredEntries = newArray(key.nrequired, null);
    key.additionalEntries = newArray(key.nadditional, null);
    j = 0;
    for (i = 0; i < key.nrequired; i++) {
      key.requiredEntries[i] = key.scanEntry[entryIndexes[j++]];
    }
    for (i = 0; i < key.nadditional; i++) {
      key.additionalEntries[i] = key.scanEntry[entryIndexes[j++]];
    }
    // clean up after consistentFn calls (also frees entryIndexes)
    MemoryContextReset(so.tempCtx);
  } else {
    MemoryContextSwitchTo(so.keyCtx);
    key.nrequired = 1;
    key.nadditional = 0;
    key.requiredEntries = newArray(1, null);
    key.requiredEntries[0] = key.scanEntry[0];
  }
  MemoryContextSwitchTo(oldCtx);
}

export function startScan(scan: IndexScanDescData): void {
  const so: GinScanOpaqueData = scan.opaque;
  const ginstate: GinState = so.ginstate;
  let i: number = 0;
  for (i = 0; i < so.totalentries; i++) {
    startScanEntry(ginstate, so.entries[i], scan.xs_snapshot);
  }
  if (GinFuzzySearchLimit > 0) {
    // If all of keys more than threshold we will try to reduce result, we
    // hope (and only hope, for intersection operation of array our
    // supposition isn't true), that total result will not more than
    // minimal predictNumberResult.
    let reduce: boolean = true;
    for (i = 0; i < so.totalentries; i++) {
      if (so.entries[i].predictNumberResult <= Math.imul(so.totalentries, GinFuzzySearchLimit >>> 0) >>> 0) {
        reduce = false;
        break;
      }
    }
    if (reduce) {
      for (i = 0; i < so.totalentries; i++) {
        so.entries[i].predictNumberResult = (so.entries[i].predictNumberResult / so.totalentries) >>> 0;
        so.entries[i].reduceResult = true;
      }
    }
  }
  // Now that we have the estimates for the entry frequencies, finish
  // initializing the scan keys.
  for (i = 0; i < so.nkeys; i++) {
    startScanKey(ginstate, so, GinScanKeyData.at(so.keys, i));
  }
}

/**
 * Load the next batch of item pointers from a posting tree.
 *
 * Note that we copy the page into GinScanEntry->list array and unlock it, but
 * keep it pinned to prevent interference with vacuum.
 */
export function entryLoadMoreItems(ginstate: GinState, entry: GinScanEntryData, advancePast: ItemPointerData): void {
  let page: Ptr = null;
  let i: number = 0;
  let stepright: boolean = false;
  if (!BufferIsValid(entry.buffer)) {
    entry.isFinished = true;
    return;
  }
  // We have two strategies for finding the correct page: step right from
  // the current page, or descend the tree again from the root. If
  // advancePast equals the current item, the next matching item should be
  // on the next page, so we step right. Otherwise, descend from root.
  if (ginCompareItemPointers(entry.curItem, advancePast) === 0) {
    stepright = true;
    LockBuffer(entry.buffer, GIN_SHARE);
  } else {
    let stack: GinBtreeStack = null;
    ReleaseBuffer(entry.buffer);
    // Set the search key, and find the correct leaf page.
    if (ItemPointerGetOffsetNumberNoCheck(advancePast) === 0xffff && ItemPointerGetBlockNumberNoCheck(advancePast) !== 0xffffffff) {
      ItemPointerSet(entry.btree.itemptr, (ItemPointerGetBlockNumberNoCheck(advancePast) + 1) >>> 0, FirstOffsetNumber);
    } else {
      ItemPointerSet(entry.btree.itemptr, ItemPointerGetBlockNumberNoCheck(advancePast), 1 + ItemPointerGetOffsetNumberNoCheck(advancePast) & 0xffff);
    }
    entry.btree.fullScan = false;
    stack = ginFindLeafPage(entry.btree, true, false);
    // we don't need the stack, just the buffer.
    entry.buffer = stack.buffer;
    IncrBufferRefCount(entry.buffer);
    freeGinBtreeStack(stack);
    stepright = false;
  }
  elog(13, $c, 712, 'entryLoadMoreItems')?.("entryLoadMoreItems, %u/%u, skip: %d", ItemPointerGetBlockNumberNoCheck(advancePast), ItemPointerGetOffsetNumberNoCheck(advancePast), !stepright);
  page = BufferGetPage(entry.buffer);
  for (;;) {
    entry.offset = InvalidOffsetNumber;
    if (entry.list) {
      pfree(entry.list);
      entry.list = null;
      entry.nlist = 0;
    }
    if (stepright) {
      // We've processed all the entries on this page. If it was the
      // last page in the tree, we're done.
      if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
        UnlockReleaseBuffer(entry.buffer);
        entry.buffer = InvalidBuffer;
        entry.isFinished = true;
        return;
      }
      // Step to next page, following the right link. then find the
      // first ItemPointer greater than advancePast.
      entry.buffer = ginStepRight(entry.buffer, ginstate.index, GIN_SHARE);
      page = BufferGetPage(entry.buffer);
    }
    stepright = true;
    if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & GIN_DELETED) {
      continue;
    }
    // page was deleted by concurrent vacuum
    // The first item > advancePast might not be on this page, but
    // somewhere to the right, if the page was split, or a non-match from
    // another key in the query allowed us to skip some items from this
    // entry. Keep following the right-links until we re-find the correct
    // page.
    if (!(GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) && ginCompareItemPointers(advancePast, ItemPointerData.of(PageGetContents(page))) >= 0) {
      // the item we're looking is > the right bound of the page, so it
      // can't be on this page.
      continue;
    }
    entry.list = GinDataLeafPageGetItems(page, entry.nlist$, setPlain(ItemPointerData.alloc(), advancePast, 6));
    for (i = 0; i < entry.nlist; i++) {
      if (ginCompareItemPointers(advancePast, ItemPointerData.at(entry.list, i)) < 0) {
        entry.offset = i & 0xffff;
        if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
          // after processing the copied items, we're done.
          UnlockReleaseBuffer(entry.buffer);
          entry.buffer = InvalidBuffer;
        } else {
          LockBuffer(entry.buffer, GIN_UNLOCK);
        }
        return;
      }
    }
  }
}

/**
 * Sets entry->curItem to next heap item pointer > advancePast, for one entry
 * of one scan key, or sets entry->isFinished to true if there are no more.
 *
 * Item pointers are returned in ascending order.
 *
 * Note: this can return a "lossy page" item pointer, indicating that the
 * entry potentially matches all items on that heap page.  However, it is
 * not allowed to return both a lossy page pointer and exact (regular)
 * item pointers for the same page.  (Doing so would break the key-combination
 * logic in keyGetItem and scanGetItem; see comment in scanGetItem.)  In the
 * current implementation this is guaranteed by the behavior of tidbitmaps.
 */
export function entryGetItem(ginstate: GinState, entry: GinScanEntryData, advancePast: ItemPointerData): void {
  if (entry.matchBitmap) {
    // A bitmap result
    const advancePastBlk: BlockNumber = ItemPointerGetBlockNumberNoCheck(advancePast);
    const advancePastOff: OffsetNumber = ItemPointerGetOffsetNumberNoCheck(advancePast);
    for (;;) {
      // If we've exhausted all items on this block, move to next block
      // in the bitmap. tbm_private_iterate() sets matchResult.blockno
      // to InvalidBlockNumber when the bitmap is exhausted.
      while (!BlockNumberIsValid(entry.matchResult.blockno) || !entry.matchResult.lossy && entry.offset >= entry.matchNtuples || entry.matchResult.blockno < advancePastBlk || ItemPointerGetOffsetNumberNoCheck(advancePast) === 0xffff && ItemPointerGetBlockNumberNoCheck(advancePast) !== 0xffffffff && entry.matchResult.blockno === advancePastBlk) {
        if (!tbm_private_iterate(entry.matchIterator, entry.matchResult)) {
          ItemPointerSetInvalid(entry.curItem);
          tbm_end_private_iterate(entry.matchIterator);
          entry.matchIterator = null;
          entry.isFinished = true;
          break;
        }
        // Exact pages need their tuple offsets extracted.
        if (!entry.matchResult.lossy) {
          entry.matchNtuples = tbm_extract_page_tuple(entry.matchResult, entry.matchOffsets, TBM_MAX_TUPLES_PER_PAGE);
        }
        // Reset counter to the beginning of entry->matchResult. Note:
        // entry->offset is still greater than matchResult.ntuples if
        // matchResult is lossy.  So, on next call we will get next
        // result from TIDBitmap.
        entry.offset = 0;
      }
      if (entry.isFinished) {
        break;
      }
      // We're now on the first page after advancePast which has any
      // items on it. If it's a lossy result, return that.
      if (entry.matchResult.lossy) {
        ItemPointerSet(entry.curItem, entry.matchResult.blockno, 0xffff);
        // We might as well fall out of the loop; we could not
        // estimate number of results on this page to support correct
        // reducing of result even if it's enabled.
        break;
      }
      // Not a lossy page. If tuple offsets were extracted,
      // entry->matchNtuples must be > -1
      // Skip over any offsets <= advancePast, and return that.
      if (entry.matchResult.blockno === advancePastBlk) {
        // First, do a quick check against the last offset on the
        // page. If that's > advancePast, so are all the other
        // offsets, so just go back to the top to get the next page.
        if (entry.matchOffsets[entry.matchNtuples - 1] <= advancePastOff) {
          entry.offset = entry.matchNtuples & 0xffff;
          continue;
        }
        // Otherwise scan to find the first item > advancePast
        while (entry.matchOffsets[entry.offset] <= advancePastOff) {
          entry.offset++;
        }
      }
      ItemPointerSet(entry.curItem, entry.matchResult.blockno, entry.matchOffsets[entry.offset]);
      entry.offset++;
      // Done unless we need to reduce the result
      if (!entry.reduceResult || !(pg_prng_double(pg_global_prng_state) > GinFuzzySearchLimit / entry.predictNumberResult)) {
        break;
      }
    }
  } else if (!BufferIsValid(entry.buffer)) {
    // A posting list from an entry tuple, or the last page of a posting
    // tree.
    for (;;) {
      if (entry.offset >= entry.nlist) {
        ItemPointerSetInvalid(entry.curItem);
        entry.isFinished = true;
        break;
      }
      setPlain(entry.curItem, ItemPointerData.at(entry.list, entry.offset++), 6);
      // If we're not past advancePast, keep scanning
      if (ginCompareItemPointers(entry.curItem, advancePast) <= 0) {
        continue;
      }
      // Done unless we need to reduce the result
      if (!entry.reduceResult || !(pg_prng_double(pg_global_prng_state) > GinFuzzySearchLimit / entry.predictNumberResult)) {
        break;
      }
    }
  } else {
    // A posting tree
    for (;;) {
      // If we've processed the current batch, load more items
      while (entry.offset >= entry.nlist) {
        entryLoadMoreItems(ginstate, entry, setPlain(ItemPointerData.alloc(), advancePast, 6));
        if (entry.isFinished) {
          ItemPointerSetInvalid(entry.curItem);
          return;
        }
      }
      setPlain(entry.curItem, ItemPointerData.at(entry.list, entry.offset++), 6);
      // If we're not past advancePast, keep scanning
      if (ginCompareItemPointers(entry.curItem, advancePast) <= 0) {
        continue;
      }
      // Done unless we need to reduce the result
      if (!entry.reduceResult || !(pg_prng_double(pg_global_prng_state) > GinFuzzySearchLimit / entry.predictNumberResult)) {
        break;
      }
      // Advance advancePast (so that entryLoadMoreItems will load the
      // right data), and keep scanning
      setPlain(advancePast, entry.curItem, 6);
    }
  }
}

/**
 * Identify the "current" item among the input entry streams for this scan key
 * that is greater than advancePast, and test whether it passes the scan key
 * qual condition.
 *
 * The current item is the smallest curItem among the inputs.  key->curItem
 * is set to that value.  key->curItemMatches is set to indicate whether that
 * TID passes the consistentFn test.  If so, key->recheckCurItem is set true
 * iff recheck is needed for this item pointer (including the case where the
 * item pointer is a lossy page pointer).
 *
 * If all entry streams are exhausted, sets key->isFinished to true.
 *
 * Item pointers must be returned in ascending order.
 *
 * Note: this can return a "lossy page" item pointer, indicating that the
 * key potentially matches all items on that heap page.  However, it is
 * not allowed to return both a lossy page pointer and exact (regular)
 * item pointers for the same page.  (Doing so would break the key-combination
 * logic in scanGetItem.)
 */
export function keyGetItem(ginstate: GinState, tempCtx: MemoryContextData, key: GinScanKeyData, advancePast: ItemPointerData): void {
  let i: number = 0;
  let haveLossyEntry: boolean = false;
  let entry: GinScanEntryData = null;
  let res: GinTernaryValue = 0;
  let oldCtx: MemoryContextData = null;
  let allFinished: boolean = false;
  // We might have already tested this item; if so, no need to repeat work.
  // (Note: the ">" case can happen, if advancePast is exact but we
  // previously had to set curItem to a lossy-page pointer.)
  if (ginCompareItemPointers(key.curItem, advancePast) > 0) {
    return;
  }
  let minItem = ItemPointerData.alloc();
  // Find the minimum item > advancePast among the active entry streams.
  //
  // Note: a lossy-page entry is encoded by a ItemPointer with max value for
  // offset (0xffff), so that it will sort after any exact entries for the
  // same page.  So we'll prefer to return exact pointers not lossy
  // pointers, which is good.
  ItemPointerSet(minItem, 0xffffffff, 0xffff);
  allFinished = true;
  for (i = 0; i < key.nrequired >>> 0; i++) {
    entry = key.requiredEntries[i];
    if (entry.isFinished) {
      continue;
    }
    // Advance this stream if necessary.
    //
    // In particular, since entry->curItem was initialized with
    // ItemPointerSetMin, this ensures we fetch the first item for each
    // entry on the first call.
    if (ginCompareItemPointers(entry.curItem, advancePast) <= 0) {
      entryGetItem(ginstate, entry, setPlain(ItemPointerData.alloc(), advancePast, 6));
      if (entry.isFinished) {
        continue;
      }
    }
    allFinished = false;
    if (ginCompareItemPointers(entry.curItem, minItem) < 0) {
      setPlain(minItem, entry.curItem, 6);
    }
  }
  if (allFinished && !key.excludeOnly) {
    // all entries are finished
    key.isFinished = true;
    return;
  }
  if (!key.excludeOnly) {
    // For a normal scan key, we now know there are no matches < minItem.
    //
    // If minItem is lossy, it means that there were no exact items on the
    // page among requiredEntries, because lossy pointers sort after exact
    // items. However, there might be exact items for the same page among
    // additionalEntries, so we mustn't advance past them.
    if (ItemPointerGetOffsetNumberNoCheck(minItem) === 0xffff && ItemPointerGetBlockNumberNoCheck(minItem) !== 0xffffffff) {
      if (ItemPointerGetBlockNumberNoCheck(advancePast) < ItemPointerGetBlockNumberNoCheck(minItem)) {
        ItemPointerSet(advancePast, ItemPointerGetBlockNumberNoCheck(minItem), InvalidOffsetNumber);
      }
    } else {
      ItemPointerSet(advancePast, ItemPointerGetBlockNumberNoCheck(minItem), -1 + ItemPointerGetOffsetNumberNoCheck(minItem) & 0xffff);
    }
  } else {
    // excludeOnly scan keys don't have any entries that are necessarily
    // present in matching items.  So, we consider the item just after
    // advancePast.
    ItemPointerSet(minItem, ItemPointerGetBlockNumberNoCheck(advancePast), 1 + ItemPointerGetOffsetNumberNoCheck(advancePast) & 0xffff);
  }
  // We might not have loaded all the entry streams for this TID yet. We
  // could call the consistent function, passing MAYBE for those entries, to
  // see if it can decide if this TID matches based on the information we
  // have. But if the consistent-function is expensive, and cannot in fact
  // decide with partial information, that could be a big loss. So, load all
  // the additional entries, before calling the consistent function.
  for (i = 0; i < key.nadditional >>> 0; i++) {
    entry = key.additionalEntries[i];
    if (entry.isFinished) {
      continue;
    }
    if (ginCompareItemPointers(entry.curItem, advancePast) <= 0) {
      entryGetItem(ginstate, entry, setPlain(ItemPointerData.alloc(), advancePast, 6));
      if (entry.isFinished) {
        continue;
      }
    }
    // Normally, none of the items in additionalEntries can have a curItem
    // larger than minItem. But if minItem is a lossy page, then there
    // might be exact items on the same page among additionalEntries.
    if (ginCompareItemPointers(entry.curItem, minItem) < 0) {
      setPlain(minItem, entry.curItem, 6);
    }
  }
  // Ok, we've advanced all the entries up to minItem now. Set key->curItem,
  // and perform consistentFn test.
  //
  // Lossy-page entries pose a problem, since we don't know the correct
  // entryRes state to pass to the consistentFn, and we also don't know what
  // its combining logic will be (could be AND, OR, or even NOT). If the
  // logic is OR then the consistentFn might succeed for all items in the
  // lossy page even when none of the other entries match.
  //
  // Our strategy is to call the tri-state consistent function, with the
  // lossy-page entries set to MAYBE, and all the other entries FALSE. If it
  // returns FALSE, none of the lossy items alone are enough for a match, so
  // we don't need to return a lossy-page pointer. Otherwise, return a
  // lossy-page pointer to indicate that the whole heap page must be
  // checked.  (On subsequent calls, we'll do nothing until minItem is past
  // the page altogether, thus ensuring that we never return both regular
  // and lossy pointers for the same page.)
  //
  // An exception is that it doesn't matter what we pass for lossy pointers
  // in "hidden" entries, because the consistentFn's result can't depend on
  // them. We could pass them as MAYBE as well, but if we're using the
  // "shim" implementation of a tri-state consistent function (see
  // ginlogic.c), it's better to pass as few MAYBEs as possible. So pass
  // them as true.
  //
  // Note that only lossy-page entries pointing to the current item's page
  // should trigger this processing; we might have future lossy pages in the
  // entry array, but they aren't relevant yet.
  setPlain(key.curItem, minItem, 6);
  const curPageLossy = ItemPointerData.alloc();
  ItemPointerSet(curPageLossy, ItemPointerGetBlockNumberNoCheck(key.curItem), 0xffff);
  haveLossyEntry = false;
  for (i = 0; i < key.nentries; i++) {
    entry = key.scanEntry[i];
    if (entry.isFinished === false && ginCompareItemPointers(entry.curItem, curPageLossy) === 0) {
      if (i < key.nuserentries) {
        key.entryRes.$put(i, GIN_MAYBE);
      } else {
        key.entryRes.$put(i, GIN_TRUE);
      }
      haveLossyEntry = true;
    } else {
      key.entryRes.$put(i, GIN_FALSE);
    }
  }
  // prepare for calling consistentFn in temp context
  oldCtx = MemoryContextSwitchTo(tempCtx);
  if (haveLossyEntry) {
    // Have lossy-page entries, so see if whole page matches
    res = key.triConsistentFn(key);
    if (res === GIN_TRUE || res === GIN_MAYBE) {
      // Yes, so clean up ...
      MemoryContextSwitchTo(oldCtx);
      MemoryContextReset(tempCtx);
      // and return lossy pointer for whole page
      setPlain(key.curItem, curPageLossy, 6);
      key.curItemMatches = true;
      key.recheckCurItem = true;
      return;
    }
  }
  // At this point we know that we don't need to return a lossy whole-page
  // pointer, but we might have matches for individual exact item pointers,
  // possibly in combination with a lossy pointer. Pass lossy pointers as
  // MAYBE to the ternary consistent function, to let it decide if this
  // tuple satisfies the overall key, even though we don't know if the lossy
  // entries match.
  //
  // Prepare entryRes array to be passed to consistentFn.
  for (i = 0; i < key.nentries; i++) {
    entry = key.scanEntry[i];
    if (entry.isFinished) {
      key.entryRes.$put(i, GIN_FALSE);
    } else if (ginCompareItemPointers(entry.curItem, curPageLossy) === 0) {
      key.entryRes.$put(i, GIN_MAYBE);
    } else if (ginCompareItemPointers(entry.curItem, minItem) === 0) {
      key.entryRes.$put(i, GIN_TRUE);
    } else {
      key.entryRes.$put(i, GIN_FALSE);
    }
  }
  res = key.triConsistentFn(key);
  switch (res) {
    case GIN_TRUE:
      key.curItemMatches = true;
      // triConsistentFn set recheckCurItem
      break;
    case GIN_FALSE:
      key.curItemMatches = false;
      break;
    case GIN_MAYBE:
      key.curItemMatches = true;
      key.recheckCurItem = true;
      break;
    default:
      // the 'default' case shouldn't happen, but if the consistent
      // function returns something bogus, this is the safe result
      key.curItemMatches = true;
      key.recheckCurItem = true;
      break;
  }
  // We have a tuple, and we know if it matches or not. If it's a non-match,
  // we could continue to find the next matching tuple, but let's break out
  // and give scanGetItem a chance to advance the other keys. They might be
  // able to skip past to a much higher TID, allowing us to save work.
  // clean up after consistentFn calls
  MemoryContextSwitchTo(oldCtx);
  MemoryContextReset(tempCtx);
}

/**
 * Get next heap item pointer (after advancePast) from scan.
 * Returns true if anything found.
 * On success, *item and *recheck are set.
 *
 * Note: this is very nearly the same logic as in keyGetItem(), except
 * that we know the keys are to be combined with AND logic, whereas in
 * keyGetItem() the combination logic is known only to the consistentFn.
 */
export function scanGetItem(scan: IndexScanDescData, advancePast: ItemPointerData, item: ItemPointerData, recheck: Arr<boolean>): boolean {
  const so: GinScanOpaqueData = scan.opaque;
  let i: number = 0;
  let match: boolean = false;
  // Advance the scan keys in lock-step, until we find an item that matches
  // all the keys. If any key reports isFinished, meaning its subset of the
  // entries is exhausted, we can stop.  Otherwise, set *item to the next
  // matching item.
  //
  // This logic works only if a keyGetItem stream can never contain both
  // exact and lossy pointers for the same page.  Else we could have a
  // case like
  //
  //   stream 1    stream 2
  //   ...             ...
  //   42/6      42/7
  //   50/1      42/0xffff
  //   ...             ...
  //
  // We would conclude that 42/6 is not a match and advance stream 1,
  // thus never detecting the match to the lossy pointer in stream 2.
  // (keyGetItem has a similar problem versus entryGetItem.)
  do {
    CHECK_FOR_INTERRUPTS();
    ItemPointerSet(item, 0, 0);
    match = true;
    for (i = 0; i < so.nkeys && match; i++) {
      const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
      // If we're considering a lossy page, skip excludeOnly keys. They
      // can't exclude the whole page anyway.
      if (ItemPointerGetOffsetNumberNoCheck(item) === 0xffff && ItemPointerGetBlockNumberNoCheck(item) !== 0xffffffff && key.excludeOnly) {
        // ginNewScanKey() should never mark the first key as
        // excludeOnly.
        continue;
      }
      // Fetch the next item for this key that is > advancePast.
      keyGetItem(so.ginstate, so.tempCtx, key, setPlain(ItemPointerData.alloc(), advancePast, 6));
      if (key.isFinished) {
        return false;
      }
      // If it's not a match, we can immediately conclude that nothing
      // <= this item matches, without checking the rest of the keys.
      if (!key.curItemMatches) {
        setPlain(advancePast, key.curItem, 6);
        match = false;
        break;
      }
      // It's a match. We can conclude that nothing < matches, so the
      // other key streams can skip to this item.
      //
      // Beware of lossy pointers, though; from a lossy pointer, we can
      // only conclude that nothing smaller than this *block* matches.
      if (ItemPointerGetOffsetNumberNoCheck(key.curItem) === 0xffff && ItemPointerGetBlockNumberNoCheck(key.curItem) !== 0xffffffff) {
        if (ItemPointerGetBlockNumberNoCheck(advancePast) < ItemPointerGetBlockNumberNoCheck(key.curItem)) {
          ItemPointerSet(advancePast, ItemPointerGetBlockNumberNoCheck(key.curItem), InvalidOffsetNumber);
        }
      } else {
        ItemPointerSet(advancePast, ItemPointerGetBlockNumberNoCheck(key.curItem), -1 + ItemPointerGetOffsetNumberNoCheck(key.curItem) & 0xffff);
      }
      // If this is the first key, remember this location as a potential
      // match, and proceed to check the rest of the keys.
      //
      // Otherwise, check if this is the same item that we checked the
      // previous keys for (or a lossy pointer for the same page). If
      // not, loop back to check the previous keys for this item (we
      // will check this key again too, but keyGetItem returns quickly
      // for that)
      if (i === 0) {
        setPlain(item, key.curItem, 6);
      } else {
        if (ItemPointerGetOffsetNumberNoCheck(key.curItem) === 0xffff && ItemPointerGetBlockNumberNoCheck(key.curItem) !== 0xffffffff || ItemPointerGetOffsetNumberNoCheck(item) === 0xffff && ItemPointerGetBlockNumberNoCheck(item) !== 0xffffffff) {
          match = ItemPointerGetBlockNumberNoCheck(key.curItem) === ItemPointerGetBlockNumberNoCheck(item);
        } else {
          match = ginCompareItemPointers(key.curItem, item) === 0;
        }
      }
    }
  } while (!match);
  // Now *item contains the first ItemPointer after previous result that
  // satisfied all the keys for that exact TID, or a lossy reference to the
  // same page.
  //
  // We must return recheck = true if any of the keys are marked recheck.
  recheck[0] = false;
  for (i = 0; i < so.nkeys; i++) {
    const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
    if (key.recheckCurItem) {
      recheck[0] = true;
      break;
    }
  }
  return true;
}

// Functions for scanning the pending list

/**
 * Get ItemPointer of next heap row to be checked from pending list.
 * Returns false if there are no more. On pages with several heap rows
 * it returns each row separately, on page with part of heap row returns
 * per page data.  pos->firstOffset and pos->lastOffset are set to identify
 * the range of pending-list tuples belonging to this heap row.
 *
 * The pendingBuffer is presumed pinned and share-locked on entry, and is
 * pinned and share-locked on success exit.  On failure exit it's released.
 */
export function scanGetCandidate(scan: IndexScanDescData, pos: pendingPosition): boolean {
  let maxoff: OffsetNumber = 0;
  let page: Ptr = null;
  let itup: IndexTupleData = null;
  ItemPointerSetInvalid(pos.item);
  for (;;) {
    page = BufferGetPage(pos.pendingBuffer);
    maxoff = PageGetMaxOffsetNumber(page);
    if (pos.firstOffset > maxoff) {
      const blkno: BlockNumber = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      if (blkno === InvalidBlockNumber) {
        UnlockReleaseBuffer(pos.pendingBuffer);
        pos.pendingBuffer = InvalidBuffer;
        return false;
      } else {
        // Here we must prevent deletion of next page by insertcleanup
        // process, which may be trying to obtain exclusive lock on
        // current page.  So, we lock next page before releasing the
        // current one
        const tmpbuf: Buffer = ReadBuffer(scan.indexRelation, blkno);
        LockBuffer(tmpbuf, GIN_SHARE);
        UnlockReleaseBuffer(pos.pendingBuffer);
        pos.pendingBuffer = tmpbuf;
        pos.firstOffset = FirstOffsetNumber;
      }
    } else {
      itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, pos.firstOffset)));
      setPlain(pos.item, itup, 6);
      if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 32) !== 0) {
        // find itempointer to the next row
        for (pos.lastOffset = pos.firstOffset + 1 & 0xffff; pos.lastOffset <= maxoff; pos.lastOffset++) {
          itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, pos.lastOffset)));
          if (!ItemPointerEquals(pos.item, itup)) {
            break;
          }
        }
      } else {
        // All itempointers are the same on this page
        pos.lastOffset = maxoff + 1 & 0xffff;
      }
      // Now pos->firstOffset points to the first tuple of current heap
      // row, pos->lastOffset points to the first tuple of next heap row
      // (or to the end of page)
      break;
    }
  }
  return true;
}

/**
 * Scan pending-list page from current tuple (off) up till the first of:
 * - match is found (then returns true)
 * - no later match is possible
 * - tuple's attribute number is not equal to entry's attrnum
 * - reach end of page
 *
 * datum[]/category[]/datumExtracted[] arrays are used to cache the results
 * of gintuple_get_key() on the current page.
 */
export function matchPartialInPendingList(ginstate: GinState, page: Ptr, off: OffsetNumber, maxoff: OffsetNumber, entry: GinScanEntryData, datum: Arr<Datum>, category: Ptr, datumExtracted: Arr<boolean>): boolean {
  let itup: IndexTupleData = null;
  let cmp: number = 0;
  // Partial match to a null is not possible
  if (entry.queryCategory !== GIN_CAT_NORM_KEY) {
    return false;
  }
  while (off < maxoff) {
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, off)));
    if (gintuple_get_attrnum(ginstate, itup) !== entry.attnum) {
      return false;
    }
    if (datumExtracted[off - 1] === false) {
      datum[off - 1] = gintuple_get_key(ginstate, itup, category.$add(off - 1));
      datumExtracted[off - 1] = true;
    }
    // Once we hit nulls, no further match is possible
    if (category.$m.i8[category.$o + (off - 1)] !== GIN_CAT_NORM_KEY) {
      return false;
    }
    // Check partial match.
    // case cmp == 0 => match
    // case cmp > 0 => not match and end scan (no later match possible)
    // case cmp < 0 => not match and continue scan
    cmp = DatumGetInt32(FunctionCall4Coll(ginstate.comparePartialFn[entry.attnum - 1], ginstate.supportCollation[entry.attnum - 1], entry.queryKey, datum[off - 1], UInt16GetDatum(entry.strategy), entry.extra_data ?? 0));
    if (cmp === 0) {
      return true;
    } else if (cmp > 0) {
      return false;
    }
    off++;
  }
  return false;
}

/**
 * Set up the entryRes array for each key by looking at
 * every entry for current heap row in pending list.
 *
 * Returns true if each scan key has at least one entryRes match.
 * This corresponds to the situations where the normal index search will
 * try to apply the key's consistentFn.  (A tuple not meeting that requirement
 * cannot be returned by the normal search since no entry stream will
 * source its TID.)
 *
 * The pendingBuffer is presumed pinned and share-locked on entry.
 */
export function collectMatchesForHeapRow(scan: IndexScanDescData, pos: pendingPosition): boolean {
  const so: GinScanOpaqueData = scan.opaque;
  let attrnum: OffsetNumber = 0;
  let page: Ptr = null;
  let itup: IndexTupleData = null;
  let i: number = 0;
  let j: number = 0;
  // Reset all entryRes and hasMatchKey flags
  for (i = 0; i >>> 0 < so.nkeys; i++) {
    const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
    memset(key.entryRes, GIN_FALSE, key.nentries);
  }
  fillAs(pos.hasMatchKey, "bool", 0, so.nkeys);
  // Outer loop iterates over multiple pending-list pages when a single heap
  // row has entries spanning those pages.
  for (;;) {
    const datumExtracted = newArray(1024, false);
    fillAs(subArr(subArr(datumExtracted, pos.firstOffset), -1), "bool", 0, 1 * (pos.lastOffset - pos.firstOffset));
    page = BufferGetPage(pos.pendingBuffer);
    const category = newBytes(1024);
    const datum = newArray<Datum>(1024, 0);
    for (i = 0; i >>> 0 < so.nkeys; i++) {
      const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
      for (j = 0; j >>> 0 < key.nentries; j++) {
        const entry: GinScanEntryData = key.scanEntry[j];
        let StopLow: OffsetNumber = pos.firstOffset;
        let StopHigh: OffsetNumber = pos.lastOffset;
        let StopMiddle: OffsetNumber = 0;
        // If already matched on earlier page, do no extra work
        if (key.entryRes.$i8(j)) {
          continue;
        }
        // Interesting tuples are from pos->firstOffset to
        // pos->lastOffset and they are ordered by (attnum, Datum) as
        // it's done in entry tree.  So we can use binary search to
        // avoid linear scanning.
        while (StopLow < StopHigh) {
          let res: number = 0;
          StopMiddle = StopLow + (StopHigh - StopLow >> 1) & 0xffff;
          itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, StopMiddle)));
          attrnum = gintuple_get_attrnum(so.ginstate, itup);
          if (key.attnum < attrnum) {
            StopHigh = StopMiddle;
            continue;
          }
          if (key.attnum > attrnum) {
            StopLow = StopMiddle + 1 & 0xffff;
            continue;
          }
          if (datumExtracted[StopMiddle - 1] === false) {
            datum[StopMiddle - 1] = gintuple_get_key(so.ginstate, itup, category.$add(StopMiddle - 1));
            datumExtracted[StopMiddle - 1] = true;
          }
          if (entry.queryCategory === GIN_CAT_EMPTY_QUERY) {
            // special behavior depending on searchMode
            if (entry.searchMode === GIN_SEARCH_MODE_ALL) {
              // match anything except NULL_ITEM
              if (category.$m.i8[category.$o + (StopMiddle - 1)] === GIN_CAT_NULL_ITEM) {
                res = -1;
              } else {
                res = 0;
              }
            } else {
              // match everything
              res = 0;
            }
          } else {
            res = ginCompareEntries(so.ginstate, entry.attnum, entry.queryKey, entry.queryCategory, datum[StopMiddle - 1], category.$m.i8[category.$o + (StopMiddle - 1)]);
          }
          if (res === 0) {
            // Found exact match (there can be only one, except in
            // EMPTY_QUERY mode).
            //
            // If doing partial match, scan forward from here to
            // end of page to check for matches.
            //
            // See comment above about tuple's ordering.
            if (entry.isPartialMatch) {
              key.entryRes.$put(j, +matchPartialInPendingList(so.ginstate, page, StopMiddle, pos.lastOffset, entry, datum, category, datumExtracted));
            } else {
              key.entryRes.$put(j, 1);
            }
            // done with binary search
            break;
          } else if (res < 0) {
            StopHigh = StopMiddle;
          } else {
            StopLow = StopMiddle + 1 & 0xffff;
          }
        }
        if (StopLow >= StopHigh && entry.isPartialMatch) {
          // No exact match on this page.  If doing partial match,
          // scan from the first tuple greater than target value to
          // end of page.  Note that since we don't remember whether
          // the comparePartialFn told us to stop early on a
          // previous page, we will uselessly apply comparePartialFn
          // to the first tuple on each subsequent page.
          key.entryRes.$put(j, +matchPartialInPendingList(so.ginstate, page, StopHigh, pos.lastOffset, entry, datum, category, datumExtracted));
        }
        pos.hasMatchKey[i] = (+pos.hasMatchKey[i] | key.entryRes.$i8(j)) !== 0;
      }
    }
    // Advance firstOffset over the scanned tuples
    pos.firstOffset = pos.lastOffset;
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 32) !== 0) {
      // We have examined all pending entries for the current heap row.
      // Break out of loop over pages.
      break;
    } else {
      // Advance to next page of pending entries for the current heap
      // row.  Complain if there isn't one.
      const item = setPlain(ItemPointerData.alloc(), pos.item, 6);
      if (scanGetCandidate(scan, pos) === false || !ItemPointerEquals(pos.item, item)) {
        throw elog(21, $c, 1814, 'collectMatchesForHeapRow')("could not find additional pending pages for same heap tuple");
      }
    }
  }
  // All scan keys except excludeOnly require at least one entry to match.
  // excludeOnly keys are an exception, because their implied
  // GIN_CAT_EMPTY_QUERY scanEntry always matches.  So return "true" if all
  // non-excludeOnly scan keys have at least one match.
  for (i = 0; i >>> 0 < so.nkeys; i++) {
    if (pos.hasMatchKey[i] === false && !GinScanKeyData.at(so.keys, i).excludeOnly) {
      return false;
    }
  }
  return true;
}

/** Collect all matched rows from pending list into bitmap. */
export function scanPendingInsert(scan: IndexScanDescData, tbm: TIDBitmap, ntids: Arr<bigint>): void {
  const so: GinScanOpaqueData = scan.opaque;
  let oldCtx: MemoryContextData = null;
  let recheck: boolean = false;
  let match: boolean = false;
  let i: number = 0;
  const metabuffer: Buffer = ReadBuffer(scan.indexRelation, GIN_METAPAGE_BLKNO);
  let page: Ptr = null;
  let blkno: BlockNumber = 0;
  ntids[0] = 0n;
  // Acquire predicate lock on the metapage, to conflict with any fastupdate
  // insertions.
  PredicateLockPage(scan.indexRelation, GIN_METAPAGE_BLKNO, scan.xs_snapshot);
  LockBuffer(metabuffer, GIN_SHARE);
  page = BufferGetPage(metabuffer);
  blkno = GinMetaPageData.of(PageGetContents(page)).head;
  // fetch head of list before unlocking metapage. head page must be pinned
  // to prevent deletion by vacuum process
  if (blkno === InvalidBlockNumber) {
    // No pending list, so proceed with normal scan
    UnlockReleaseBuffer(metabuffer);
    return;
  }
  const pos = new pendingPosition();
  pos.pendingBuffer = ReadBuffer(scan.indexRelation, blkno);
  LockBuffer(pos.pendingBuffer, GIN_SHARE);
  pos.firstOffset = FirstOffsetNumber;
  UnlockReleaseBuffer(metabuffer);
  pos.hasMatchKey = newArray(so.nkeys, false);
  // loop for each heap row. scanGetCandidate returns full row or row's
  // tuples from first page.
  while (scanGetCandidate(scan, pos)) {
    // Check entries in tuple and set up entryRes array.
    //
    // If pending tuples belonging to the current heap row are spread
    // across several pages, collectMatchesForHeapRow will read all of
    // those pages.
    if (!collectMatchesForHeapRow(scan, pos)) {
      continue;
    }
    // Matching of entries of one row is finished, so check row using
    // consistent functions.
    oldCtx = MemoryContextSwitchTo(so.tempCtx);
    recheck = false;
    match = true;
    for (i = 0; i >>> 0 < so.nkeys; i++) {
      const key: GinScanKeyData = GinScanKeyData.at(so.keys, i);
      if (!key.boolConsistentFn(key)) {
        match = false;
        break;
      }
      recheck = (+recheck | +key.recheckCurItem) !== 0;
    }
    MemoryContextSwitchTo(oldCtx);
    MemoryContextReset(so.tempCtx);
    if (match) {
      tbm_add_tuples(tbm, pos.item, 1, recheck);
      ntids[0]++;
    }
  }
  pfree(typed(pos.hasMatchKey, "bool"));
}

export function gingetbitmap(scan: IndexScanDescData, tbm: TIDBitmap): bigint {
  const so: GinScanOpaqueData = scan.opaque;
  const ntids = [0n];
  const recheck = [false];
  // Set up the scan keys, and check for unsatisfiable query.
  ginFreeScanKeys(so);
  // there should be no keys yet, but just to be
  // sure
  ginNewScanKey(scan);
  if (scan.opaque.isVoidRes) {
    return 0n;
  }
  ntids[0] = 0n;
  // First, scan the pending list and collect any matching entries into the
  // bitmap.  After we scan a pending item, some other backend could post it
  // into the main index, and so we might visit it a second time during the
  // main scan.  This is okay because we'll just re-set the same bit in the
  // bitmap.  (The possibility of duplicate visits is a major reason why GIN
  // can't support the amgettuple API, however.) Note that it would not do
  // to scan the main index before the pending list, since concurrent
  // cleanup could then make us miss entries entirely.
  scanPendingInsert(scan, tbm, ntids);
  // Now scan the main index.
  startScan(scan);
  const iptr = ItemPointerData.alloc();
  ItemPointerSet(iptr, 0, 0);
  for (;;) {
    if (!scanGetItem(scan, setPlain(ItemPointerData.alloc(), iptr, 6), iptr, recheck)) {
      break;
    }
    if (ItemPointerGetOffsetNumberNoCheck(iptr) === 0xffff && ItemPointerGetBlockNumberNoCheck(iptr) !== 0xffffffff) {
      tbm_add_page(tbm, ItemPointerGetBlockNumber(iptr));
    } else {
      tbm_add_tuples(tbm, iptr, 1, recheck[0]);
    }
    ntids[0]++;
  }
  return ntids[0];
}
