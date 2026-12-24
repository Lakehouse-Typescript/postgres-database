// freepage.c
//   Management of free memory pages.
//
// The intention of this code is to provide infrastructure for memory
// allocators written specifically for PostgreSQL.  At least in the case
// of dynamic shared memory, we can't simply use malloc() or even
// relatively thin wrappers like palloc() which sit on top of it, because
// no allocator built into the operating system will deal with relative
// pointers.  In the future, we may find other cases in which greater
// control over our own memory management seems desirable.
//
// A FreePageManager keeps track of which 4kB pages of memory are currently
// unused from the point of view of some higher-level memory allocator.
// Unlike a user-facing allocator such as palloc(), a FreePageManager can
// only allocate and free in units of whole pages, and freeing an
// allocation can only be done given knowledge of its length in pages.
//
// Since a free page manager has only a fixed amount of dedicated memory,
// and since there is no underlying allocator, it uses the free pages
// it is given to manage to store its bookkeeping data.  It keeps multiple
// freelists of runs of pages, sorted by the size of the run; the head of
// each freelist is stored in the FreePageManager itself, and the first
// page of each run contains a relative pointer to the next run. See
// FreePageManagerGetInternal for more details on how the freelists are
// managed.
//
// To avoid memory fragmentation, it's important to consolidate adjacent
// spans of pages whenever possible; otherwise, large allocation requests
// might not be satisfied even when sufficient contiguous space is
// available.  Therefore, in addition to the freelists, we maintain an
// in-memory btree of free page ranges ordered by page number.  If a
// range being freed precedes or follows a range that is already free,
// the existing range is extended; if it exactly bridges the gap between
// free ranges, then the two existing ranges are consolidated with the
// newly-freed range to form one great big range of free pages.
//
// When there is only one range of free pages, the btree is trivial and
// is stored within the FreePageManager proper; otherwise, pages are
// allocated from the area under management as needed.  Even in cases
// where memory fragmentation is very severe, only a tiny fraction of
// the pages under management are consumed by this btree.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/utils/mmgr/freepage.c
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { FPM_NUM_FREELISTS, FPM_PAGE_SIZE, FreePageBtree, FreePageBtreeInternalKey, FreePageBtreeLeafKey, FreePageBtreeSearchResult, FreePageSpanLeader, RelptrFreePageSpanLeader } from '../../../include/utils/freepage.ts';
import { relptr_store_eval } from '../../../include/utils/relptr.inline.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, memcpy, memmove, samePtr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { FreePageManager } from '../../../include/utils/freepage.ts';

export const FPM_ITEMS_PER_LEAF_PAGE = 254;
export const FPM_ITEMS_PER_INTERNAL_PAGE = 254;
export const FREE_PAGE_SPAN_LEADER_MAGIC = -364896016;
export const FREE_PAGE_INTERNAL_MAGIC = 430584521;

/** For error reports. */
const $c = 'freepage.c';

// Magic numbers to identify various page types

// Doubly linked list of spans of free pages; stored in first page of span.

// always FREE_PAGE_SPAN_LEADER_MAGIC

// number of pages in span

// Common header for btree leaf and internal pages.

// FREE_PAGE_LEAF_MAGIC or
// FREE_PAGE_INTERNAL_MAGIC

// number of items used

// uplink

// Internal key; points to next level of btree.

// low bound for keys on child page

// downlink

// Leaf key; no payload data.

// first page in span

// number of pages in span

// Work out how many keys will fit on a page.

// A btree page of either sort

// Results of a btree search

// Helper functions

/**
 * Initialize a new, empty free page manager.
 *
 * 'fpm' should reference caller-provided memory large enough to contain a
 * FreePageManager.  We'll initialize it here.
 *
 * 'base' is the address to which all pointers are relative.  When managing
 * a dynamic shared memory segment, it should normally be the base of the
 * segment.  When managing backend-private memory, it can be either NULL or,
 * if managing a single contiguous extent of memory, the start of that extent.
 */
export function FreePageManagerInitialize(fpm: FreePageManager, base: Ptr): void {
  let f: number = 0;
  fpm.$m.setUn64(fpm.$o /* self.relptr_off */, relptr_store_eval(base, fpm));
  fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, relptr_store_eval(base, null));
  fpm.$m.setUn64(fpm.$o + 16 /* btree_recycle.relptr_off */, relptr_store_eval(base, null));
  fpm.btree_depth = 0;
  fpm.btree_recycle_count = 0;
  fpm.singleton_first_page = 0;
  fpm.singleton_npages = 0;
  fpm.contiguous_pages = 0;
  fpm.contiguous_pages_dirty = true;
  for (f = 0; f < FPM_NUM_FREELISTS; f++) {
    RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off = relptr_store_eval(base, null);
  }
}

/**
 * Allocate a run of pages of the given length from the free page manager.
 * The return value indicates whether we were able to satisfy the request;
 * if true, the first page of the allocation is stored in *first_page.
 */
export function FreePageManagerGet(fpm: FreePageManager, npages: number, first_page: Arr<number>): boolean {
  let result: boolean = false;
  let contiguous_pages: number = 0;
  result = FreePageManagerGetInternal(fpm, npages, first_page);
  // It's a bit counterintuitive, but allocating pages can actually create
  // opportunities for cleanup that create larger ranges.  We might pull a
  // key out of the btree that enables the item at the head of the btree
  // recycle list to be inserted; and then if there are more items behind it
  // one of those might cause two currently-separated ranges to merge,
  // creating a single range of contiguous pages larger than any that
  // existed previously.  It might be worth trying to improve the cleanup
  // algorithm to avoid such corner cases, but for now we just notice the
  // condition and do the appropriate reporting.
  contiguous_pages = FreePageBtreeCleanup(fpm);
  if (fpm.contiguous_pages < contiguous_pages) {
    fpm.contiguous_pages = contiguous_pages;
  }
  // FreePageManagerGetInternal may have set contiguous_pages_dirty.
  // Recompute contiguous_pages if so.
  FreePageManagerUpdateLargest(fpm);
  return result;
}

/**
 * Compute the size of the largest run of pages that the user could
 * successfully get.
 */
export function FreePageManagerLargestContiguous(fpm: FreePageManager): number {
  let base: Ptr = null;
  let largest: number = 0;
  base = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  largest = 0;
  if (!(RelptrFreePageSpanLeader.at(fpm.freelist, 128).relptr_off === 0)) {
    let candidate: FreePageSpanLeader = null;
    candidate = FreePageSpanLeader.of(RelptrFreePageSpanLeader.at(fpm.freelist, 128).relptr_off === 0 ? null : base.$add(RelptrFreePageSpanLeader.at(fpm.freelist, 128).relptr_off + -1));
    do {
      if (candidate.npages > largest) {
        largest = candidate.npages;
      }
      candidate = FreePageSpanLeader.of(candidate.$m.getUn64(candidate.$o + 24 /* next.relptr_off */) === 0 ? null : base.$add(candidate.$m.getUn64(candidate.$o + 24 /* next.relptr_off */) + -1));
    } while (candidate !== null);
  } else {
    let f: number = FPM_NUM_FREELISTS - 1;
    do {
      --f;
      if (!(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0)) {
        largest = f + 1;
        break;
      }
    } while (f > 0);
  }
  return largest;
}

/**
 * Recompute the size of the largest run of pages that the user could
 * successfully get, if it has been marked dirty.
 */
export function FreePageManagerUpdateLargest(fpm: FreePageManager): void {
  if (!fpm.contiguous_pages_dirty) {
    return;
  }
  fpm.contiguous_pages = FreePageManagerLargestContiguous(fpm);
  fpm.contiguous_pages_dirty = false;
}

/** Transfer a run of pages to the free page manager. */
export function FreePageManagerPut(fpm: FreePageManager, first_page: number, npages: number): void {
  let contiguous_pages: number = 0;
  // Record the new pages.
  contiguous_pages = FreePageManagerPutInternal(fpm, first_page, npages, false);
  // If the new range we inserted into the page manager was contiguous with
  // an existing range, it may have opened up cleanup opportunities.
  if (contiguous_pages > npages) {
    let cleanup_contiguous_pages: number = 0;
    cleanup_contiguous_pages = FreePageBtreeCleanup(fpm);
    if (cleanup_contiguous_pages > contiguous_pages) {
      contiguous_pages = cleanup_contiguous_pages;
    }
  }
  // See if we now have a new largest chunk.
  if (fpm.contiguous_pages < contiguous_pages) {
    fpm.contiguous_pages = contiguous_pages;
  }
  // The earlier call to FreePageManagerPutInternal may have set
  // contiguous_pages_dirty if it needed to allocate internal pages, so
  // recompute contiguous_pages if necessary.
  FreePageManagerUpdateLargest(fpm);
}

/** Produce a debugging dump of the state of a free page manager. */
export function FreePageManagerDump(fpm: FreePageManager): Ptr {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let recycle: FreePageSpanLeader = null;
  let dumped_any_freelist: boolean = false;
  let f: number = 0;
  const buf = new StringInfoData();
  // Initialize output buffer.
  initStringInfo(buf);
  // Dump general stuff.
  appendStringInfo(buf, "metadata: self %zu max contiguous pages = %zu\n", fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1, fpm.contiguous_pages);
  // Dump btree.
  if (fpm.btree_depth > 0) {
    let root: FreePageBtree = null;
    appendStringInfo(buf, "btree depth %u:\n", fpm.btree_depth);
    root = FreePageBtree.of(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) + -1));
    FreePageManagerDumpBtree(fpm, root, null, 0, buf);
  } else if (fpm.singleton_npages > 0) {
    appendStringInfo(buf, "singleton: %zu(%zu)\n", fpm.singleton_first_page, fpm.singleton_npages);
  }
  // Dump btree recycle list.
  recycle = FreePageSpanLeader.of(fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) + -1));
  if (recycle !== null) {
    appendStringInfoString(buf, $("btree recycle:"));
    FreePageManagerDumpSpans(fpm, recycle, 1, buf);
  }
  // Dump free lists.
  for (f = 0; f < FPM_NUM_FREELISTS; ++f) {
    let span: FreePageSpanLeader = null;
    if (RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0) {
      continue;
    }
    if (!dumped_any_freelist) {
      appendStringInfoString(buf, $("freelists:\n"));
      dumped_any_freelist = true;
    }
    appendStringInfo(buf, "  %zu:", f + 1);
    span = FreePageSpanLeader.of(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0 ? null : base.$add(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off + -1));
    FreePageManagerDumpSpans(fpm, span, f + 1, buf);
  }
  // And return result to caller.
  return buf.data;
}

/**
 * The first_page value stored at index zero in any non-root page must match
 * the first_page value stored in its parent at the index which points to that
 * page.  So when the value stored at index zero in a btree page changes, we've
 * got to walk up the tree adjusting ancestor keys until we reach an ancestor
 * where that key isn't index zero.  This function should be called after
 * updating the first key on the target page; it will propagate the change
 * upward as far as needed.
 *
 * We assume here that the first key on the page has not changed enough to
 * require changes in the ordering of keys on its ancestor pages.  Thus,
 * if we search the parent page for the first key greater than or equal to
 * the first key on the current page, the downlink to this page will be either
 * the exact index returned by the search (if the first key decreased)
 * or one less (if the first key increased).
 */
export function FreePageBtreeAdjustAncestorKeys(fpm: FreePageManager, btp: FreePageBtree): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let first_page: number = 0;
  let parent: FreePageBtree = null;
  let child: FreePageBtree = null;
  // This might be either a leaf or an internal page.
  if (btp.$m.getI32(btp.$o /* hdr.magic */) >>> 0 === 2565531432) {
    first_page = btp.u.leaf_key.first_page;
  } else {
    first_page = btp.u.internal_key.first_page;
  }
  child = btp;
  // Loop until we find an ancestor that does not require adjustment.
  for (;;) {
    let s: number = 0;
    parent = FreePageBtree.of(child.$m.getUn64(child.$o + 16 /* hdr.parent.relptr_off */) === 0 ? null : base.$add(child.$m.getUn64(child.$o + 16 /* hdr.parent.relptr_off */) + -1));
    if (parent === null) {
      break;
    }
    s = FreePageBtreeSearchInternal(parent, first_page);
    // Key is either at index s or index s-1; figure out which.
    if (s >= parent.$m.getUn64(parent.$o + 8 /* hdr.nused */)) {
      --s;
    } else {
      let check: FreePageBtree = null;
      check = FreePageBtree.of(FreePageBtreeInternalKey.at(parent.u.internal_key, s).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(parent.u.internal_key, s).child.relptr_off + -1));
      if (!samePtr(check, child)) {
        --s;
      }
    }
    // Update the parent key.
    FreePageBtreeInternalKey.at(parent.u.internal_key, s).first_page = first_page;
    // If this is the first key in the parent, go up another level; else
    // done.
    if (s > 0) {
      break;
    }
    child = parent;
  }
}

/**
 * Attempt to reclaim space from the free-page btree.  The return value is
 * the largest range of contiguous pages created by the cleanup operation.
 */
export function FreePageBtreeCleanup(fpm: FreePageManager): number {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let max_contiguous_pages: number = 0;
  // Attempt to shrink the depth of the btree.
  while (fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) !== 0) {
    const root: FreePageBtree = FreePageBtree.of(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) + -1));
    // If the root contains only one key, reduce depth by one.
    if (root.$m.getUn64(root.$o + 8 /* hdr.nused */) === 1) {
      // Shrink depth of tree by one.
      fpm.btree_depth = (fpm.btree_depth - 1) >>> 0;
      if (root.$m.getI32(root.$o /* hdr.magic */) >>> 0 === 2565531432) {
        // If root is a leaf, convert only entry to singleton range.
        fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, relptr_store_eval(base, null));
        fpm.singleton_first_page = root.u.leaf_key.first_page;
        fpm.singleton_npages = root.u.leaf_key.npages;
      } else {
        let newroot: FreePageBtree = null;
        // If root is an internal page, make only child the root.
        fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, root.u.internal_key.child.relptr_off);
        newroot = FreePageBtree.of(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) + -1));
        newroot.$m.setUn64(newroot.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, null));
      }
      FreePageBtreeRecycle(fpm, Math.trunc((root.$o - base.$o) / 4096));
    } else if (root.$m.getUn64(root.$o + 8 /* hdr.nused */) === 2 && root.$m.getI32(root.$o /* hdr.magic */) >>> 0 === 2565531432) {
      let end_of_first: number = 0;
      let start_of_second: number = 0;
      end_of_first = root.u.leaf_key.first_page + root.u.leaf_key.npages;
      start_of_second = FreePageBtreeLeafKey.at(root.u.leaf_key, 1).first_page;
      if (end_of_first + 1 === start_of_second) {
        const root_page: number = Math.trunc((root.$o - base.$o) / 4096);
        if (end_of_first === root_page) {
          FreePagePopSpanLeader(fpm, root.u.leaf_key.first_page);
          FreePagePopSpanLeader(fpm, FreePageBtreeLeafKey.at(root.u.leaf_key, 1).first_page);
          fpm.singleton_first_page = root.u.leaf_key.first_page;
          fpm.singleton_npages = root.u.leaf_key.npages + FreePageBtreeLeafKey.at(root.u.leaf_key, 1).npages + 1;
          fpm.btree_depth = 0;
          fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, relptr_store_eval(base, null));
          FreePagePushSpanLeader(fpm, fpm.singleton_first_page, fpm.singleton_npages);
          max_contiguous_pages = fpm.singleton_npages;
        }
      }
      // Whether it worked or not, it's time to stop.
      break;
    } else {
      // Nothing more to do.  Stop.
      break;
    }
  }
  // Attempt to free recycled btree pages.  We skip this if releasing the
  // recycled page would require a btree page split, because the page we're
  // trying to recycle would be consumed by the split, which would be
  // counterproductive.
  //
  // We also currently only ever attempt to recycle the first page on the
  // list; that could be made more aggressive, but it's not clear that the
  // complexity would be worthwhile.
  while (fpm.btree_recycle_count > 0) {
    let btp: FreePageBtree = null;
    let first_page: number = 0;
    let contiguous_pages: number = 0;
    btp = FreePageBtreeGetRecycled(fpm);
    first_page = Math.trunc((btp.$o - base.$o) / 4096);
    contiguous_pages = FreePageManagerPutInternal(fpm, first_page, 1, true);
    if (contiguous_pages === 0) {
      FreePageBtreeRecycle(fpm, first_page);
      break;
    } else {
      if (contiguous_pages > max_contiguous_pages) {
        max_contiguous_pages = contiguous_pages;
      }
    }
  }
  return max_contiguous_pages;
}

/**
 * Consider consolidating the given page with its left or right sibling,
 * if it's fairly empty.
 */
export function FreePageBtreeConsolidate(fpm: FreePageManager, btp: FreePageBtree): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let np: FreePageBtree = null;
  let max: number = 0;
  // We only try to consolidate pages that are less than a third full. We
  // could be more aggressive about this, but that might risk performing
  // consolidation only to end up splitting again shortly thereafter.  Since
  // the btree should be very small compared to the space under management,
  // our goal isn't so much to ensure that it always occupies the absolutely
  // smallest possible number of pages as to reclaim pages before things get
  // too egregiously out of hand.
  if (btp.$m.getI32(btp.$o /* hdr.magic */) >>> 0 === 2565531432) {
    max = FPM_ITEMS_PER_LEAF_PAGE;
  } else {
    max = FPM_ITEMS_PER_INTERNAL_PAGE;
  }
  if (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) >= Math.trunc(max / 3)) {
    return;
  }
  // If we can fit our right sibling's keys onto this page, consolidate.
  np = FreePageBtreeFindRightSibling(base, btp);
  if (np !== null && btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) + np.$m.getUn64(np.$o + 8 /* hdr.nused */) <= max) {
    if (btp.$m.getI32(btp.$o /* hdr.magic */) >>> 0 === 2565531432) {
      memcpy(FreePageBtreeLeafKey.at(btp.u.leaf_key, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */)), np.u.leaf_key, FreePageBtreeLeafKey.$size * np.$m.getUn64(np.$o + 8 /* hdr.nused */));
      btp.$m.setUn64(btp.$o + 8 /* hdr.nused */, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) + np.$m.getUn64(np.$o + 8 /* hdr.nused */));
    } else {
      memcpy(FreePageBtreeInternalKey.at(btp.u.internal_key, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */)), np.u.internal_key, FreePageBtreeInternalKey.$size * np.$m.getUn64(np.$o + 8 /* hdr.nused */));
      btp.$m.setUn64(btp.$o + 8 /* hdr.nused */, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) + np.$m.getUn64(np.$o + 8 /* hdr.nused */));
      FreePageBtreeUpdateParentPointers(base, btp);
    }
    FreePageBtreeRemovePage(fpm, np);
    return;
  }
  // If we can fit our keys onto our left sibling's page, consolidate. In
  // this case, we move our keys onto the other page rather than vice versa,
  // to avoid having to adjust ancestor keys.
  np = FreePageBtreeFindLeftSibling(base, btp);
  if (np !== null && btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) + np.$m.getUn64(np.$o + 8 /* hdr.nused */) <= max) {
    if (btp.$m.getI32(btp.$o /* hdr.magic */) >>> 0 === 2565531432) {
      memcpy(FreePageBtreeLeafKey.at(np.u.leaf_key, np.$m.getUn64(np.$o + 8 /* hdr.nused */)), btp.u.leaf_key, FreePageBtreeLeafKey.$size * btp.$m.getUn64(btp.$o + 8 /* hdr.nused */));
      np.$m.setUn64(np.$o + 8 /* hdr.nused */, np.$m.getUn64(np.$o + 8 /* hdr.nused */) + btp.$m.getUn64(btp.$o + 8 /* hdr.nused */));
    } else {
      memcpy(FreePageBtreeInternalKey.at(np.u.internal_key, np.$m.getUn64(np.$o + 8 /* hdr.nused */)), btp.u.internal_key, FreePageBtreeInternalKey.$size * btp.$m.getUn64(btp.$o + 8 /* hdr.nused */));
      np.$m.setUn64(np.$o + 8 /* hdr.nused */, np.$m.getUn64(np.$o + 8 /* hdr.nused */) + btp.$m.getUn64(btp.$o + 8 /* hdr.nused */));
      FreePageBtreeUpdateParentPointers(base, np);
    }
    FreePageBtreeRemovePage(fpm, btp);
    return;
  }
}

/**
 * Find the passed page's left sibling; that is, the page at the same level
 * of the tree whose keyspace immediately precedes ours.
 */
export function FreePageBtreeFindLeftSibling(base: Ptr, btp: FreePageBtree): FreePageBtree {
  let p: FreePageBtree = btp;
  let levels: number = 0;
  // Move up until we can move left.
  for (;;) {
    let first_page: number = 0;
    let index: number = 0;
    first_page = FreePageBtreeFirstKey(p);
    p = FreePageBtree.of(p.$m.getUn64(p.$o + 16 /* hdr.parent.relptr_off */) === 0 ? null : base.$add(p.$m.getUn64(p.$o + 16 /* hdr.parent.relptr_off */) + -1));
    if (p === null) {
      return null; // we were passed the rightmost page
    }
    index = FreePageBtreeSearchInternal(p, first_page);
    if (index > 0) {
      p = FreePageBtree.of(FreePageBtreeInternalKey.at(p.u.internal_key, index - 1).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(p.u.internal_key, index - 1).child.relptr_off + -1));
      break;
    }
    ++levels;
  }
  // Descend left.
  while (levels > 0) {
    p = FreePageBtree.of(FreePageBtreeInternalKey.at(p.u.internal_key, p.$m.getUn64(p.$o + 8 /* hdr.nused */) - 1).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(p.u.internal_key, p.$m.getUn64(p.$o + 8 /* hdr.nused */) - 1).child.relptr_off + -1));
    --levels;
  }
  return p;
}

/**
 * Find the passed page's right sibling; that is, the page at the same level
 * of the tree whose keyspace immediately follows ours.
 */
export function FreePageBtreeFindRightSibling(base: Ptr, btp: FreePageBtree): FreePageBtree {
  let p: FreePageBtree = btp;
  let levels: number = 0;
  // Move up until we can move right.
  for (;;) {
    let first_page: number = 0;
    let index: number = 0;
    first_page = FreePageBtreeFirstKey(p);
    p = FreePageBtree.of(p.$m.getUn64(p.$o + 16 /* hdr.parent.relptr_off */) === 0 ? null : base.$add(p.$m.getUn64(p.$o + 16 /* hdr.parent.relptr_off */) + -1));
    if (p === null) {
      return null; // we were passed the rightmost page
    }
    index = FreePageBtreeSearchInternal(p, first_page);
    if (index < p.$m.getUn64(p.$o + 8 /* hdr.nused */) - 1) {
      p = FreePageBtree.of(FreePageBtreeInternalKey.at(p.u.internal_key, index + 1).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(p.u.internal_key, index + 1).child.relptr_off + -1));
      break;
    }
    ++levels;
  }
  // Descend left.
  while (levels > 0) {
    p = FreePageBtree.of(p.u.internal_key.child.relptr_off === 0 ? null : base.$add(p.u.internal_key.child.relptr_off + -1));
    --levels;
  }
  return p;
}

/** Get the first key on a btree page. */
export function FreePageBtreeFirstKey(btp: FreePageBtree): number {
  if (btp.$m.getI32(btp.$o /* hdr.magic */) >>> 0 === 2565531432) {
    return btp.u.leaf_key.first_page;
  } else {
    return btp.u.internal_key.first_page;
  }
}

/** Get a page from the btree recycle list for use as a btree page. */
export function FreePageBtreeGetRecycled(fpm: FreePageManager): FreePageBtree {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  const victim: FreePageSpanLeader = FreePageSpanLeader.of(fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) + -1));
  let newhead: FreePageSpanLeader = null;
  newhead = FreePageSpanLeader.of(victim.$m.getUn64(victim.$o + 24 /* next.relptr_off */) === 0 ? null : base.$add(victim.$m.getUn64(victim.$o + 24 /* next.relptr_off */) + -1));
  if (newhead !== null) {
    newhead.$m.setUn64(newhead.$o + 16 /* prev.relptr_off */, victim.$m.getUn64(victim.$o + 16 /* prev.relptr_off */));
  }
  fpm.$m.setUn64(fpm.$o + 16 /* btree_recycle.relptr_off */, relptr_store_eval(base, newhead));
  fpm.btree_recycle_count = (fpm.btree_recycle_count - 1) >>> 0;
  return FreePageBtree.of(victim);
}

/** Insert an item into an internal page (there must be room). */
export function FreePageBtreeInsertInternal(base: Ptr, btp: FreePageBtree, index: number, first_page: number, child: FreePageBtree): void {
  memmove(FreePageBtreeInternalKey.at(btp.u.internal_key, index + 1), FreePageBtreeInternalKey.at(btp.u.internal_key, index), FreePageBtreeInternalKey.$size * (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) - index));
  FreePageBtreeInternalKey.at(btp.u.internal_key, index).first_page = first_page;
  FreePageBtreeInternalKey.at(btp.u.internal_key, index).child.relptr_off = relptr_store_eval(base, child);
  btp.$m.setUn64(btp.$o + 8 /* hdr.nused */, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) + 1);
}

/** Insert an item into a leaf page (there must be room). */
export function FreePageBtreeInsertLeaf(btp: FreePageBtree, index: number, first_page: number, npages: number): void {
  memmove(FreePageBtreeLeafKey.at(btp.u.leaf_key, index + 1), FreePageBtreeLeafKey.at(btp.u.leaf_key, index), FreePageBtreeLeafKey.$size * (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) - index));
  FreePageBtreeLeafKey.at(btp.u.leaf_key, index).first_page = first_page;
  FreePageBtreeLeafKey.at(btp.u.leaf_key, index).npages = npages;
  btp.$m.setUn64(btp.$o + 8 /* hdr.nused */, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) + 1);
}

/** Put a page on the btree recycle list. */
export function FreePageBtreeRecycle(fpm: FreePageManager, pageno: number): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  const head: FreePageSpanLeader = FreePageSpanLeader.of(fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) + -1));
  let span: FreePageSpanLeader = null;
  span = FreePageSpanLeader.from(base, 4096 * pageno);
  span.magic = FREE_PAGE_SPAN_LEADER_MAGIC;
  span.npages = 1;
  span.$m.setUn64(span.$o + 24 /* next.relptr_off */, relptr_store_eval(base, head));
  span.$m.setUn64(span.$o + 16 /* prev.relptr_off */, relptr_store_eval(base, null));
  if (head !== null) {
    head.$m.setUn64(head.$o + 16 /* prev.relptr_off */, relptr_store_eval(base, span));
  }
  fpm.$m.setUn64(fpm.$o + 16 /* btree_recycle.relptr_off */, relptr_store_eval(base, span));
  fpm.btree_recycle_count = (fpm.btree_recycle_count + 1) >>> 0;
}

/** Remove an item from the btree at the given position on the given page. */
export function FreePageBtreeRemove(fpm: FreePageManager, btp: FreePageBtree, index: number): void {
  // When last item is removed, extirpate entire page from btree.
  if (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) === 1) {
    FreePageBtreeRemovePage(fpm, btp);
    return;
  }
  // Physically remove the key from the page.
  btp.$m.setUn64(btp.$o + 8 /* hdr.nused */, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) - 1);
  if (index < btp.$m.getUn64(btp.$o + 8 /* hdr.nused */)) {
    memmove(FreePageBtreeLeafKey.at(btp.u.leaf_key, index), FreePageBtreeLeafKey.at(btp.u.leaf_key, index + 1), FreePageBtreeLeafKey.$size * (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) - index));
  }
  // If we just removed the first key, adjust ancestor keys.
  if (index === 0) {
    FreePageBtreeAdjustAncestorKeys(fpm, btp);
  }
  // Consider whether to consolidate this page with a sibling.
  FreePageBtreeConsolidate(fpm, btp);
}

/**
 * Remove a page from the btree.  Caller is responsible for having relocated
 * any keys from this page that are still wanted.  The page is placed on the
 * recycled list.
 */
export function FreePageBtreeRemovePage(fpm: FreePageManager, btp: FreePageBtree): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let parent: FreePageBtree = null;
  let index: number = 0;
  let first_page: number = 0;
  for (;;) {
    // Find parent page.
    parent = FreePageBtree.of(btp.$m.getUn64(btp.$o + 16 /* hdr.parent.relptr_off */) === 0 ? null : base.$add(btp.$m.getUn64(btp.$o + 16 /* hdr.parent.relptr_off */) + -1));
    if (parent === null) {
      // We are removing the root page.
      fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, relptr_store_eval(base, null));
      fpm.btree_depth = 0;
      return;
    }
    // If the parent contains only one item, we need to remove it as well.
    if (parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) > 1) {
      break;
    }
    FreePageBtreeRecycle(fpm, Math.trunc((btp.$o - base.$o) / 4096));
    btp = parent;
  }
  // Find and remove the downlink.
  first_page = FreePageBtreeFirstKey(btp);
  if (parent.$m.getI32(parent.$o /* hdr.magic */) >>> 0 === 2565531432) {
    index = FreePageBtreeSearchLeaf(parent, first_page);
    if (index < parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) - 1) {
      memmove(FreePageBtreeLeafKey.at(parent.u.leaf_key, index), FreePageBtreeLeafKey.at(parent.u.leaf_key, index + 1), FreePageBtreeLeafKey.$size * (parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) - index - 1));
    }
  } else {
    index = FreePageBtreeSearchInternal(parent, first_page);
    if (index < parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) - 1) {
      memmove(FreePageBtreeInternalKey.at(parent.u.internal_key, index), FreePageBtreeInternalKey.at(parent.u.internal_key, index + 1), FreePageBtreeInternalKey.$size * (parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) - index - 1));
    }
  }
  parent.$m.setUn64(parent.$o + 8 /* hdr.nused */, parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) - 1);
  // Recycle the page.
  FreePageBtreeRecycle(fpm, Math.trunc((btp.$o - base.$o) / 4096));
  // Adjust ancestor keys if needed.
  if (index === 0) {
    FreePageBtreeAdjustAncestorKeys(fpm, parent);
  }
  // Consider whether to consolidate the parent with a sibling.
  FreePageBtreeConsolidate(fpm, parent);
}

/**
 * Search the btree for an entry for the given first page and initialize
 * *result with the results of the search.  result->page and result->index
 * indicate either the position of an exact match or the position at which
 * the new key should be inserted.  result->found is true for an exact match,
 * otherwise false.  result->split_pages will contain the number of additional
 * btree pages that will be needed when performing a split to insert a key.
 * Except as described above, the contents of fields in the result object are
 * undefined on return.
 */
export function FreePageBtreeSearch(fpm: FreePageManager, first_page: number, result: FreePageBtreeSearchResult): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let btp: FreePageBtree = FreePageBtree.of(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) === 0 ? null : base.$add(fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) + -1));
  let index: number = 0;
  result.split_pages = 1;
  // If the btree is empty, there's nothing to find.
  if (btp === null) {
    result.page = null;
    result.found = false;
    return;
  }
  // Descend until we hit a leaf.
  while (btp.$m.getI32(btp.$o /* hdr.magic */) === FREE_PAGE_INTERNAL_MAGIC) {
    let child: FreePageBtree = null;
    let found_exact: boolean = false;
    index = FreePageBtreeSearchInternal(btp, first_page);
    found_exact = index < btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) && FreePageBtreeInternalKey.at(btp.u.internal_key, index).first_page === first_page;
    // If we found an exact match we descend directly.  Otherwise, we
    // descend into the child to the left if possible so that we can find
    // the insertion point at that child's high end.
    if (!found_exact && index > 0) {
      --index;
    }
    // Track required split depth for leaf insert.
    if (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) >= FPM_ITEMS_PER_INTERNAL_PAGE) {
      result.split_pages = (result.split_pages + 1) >>> 0;
    } else {
      result.split_pages = 0;
    }
    // Descend to appropriate child page.
    child = FreePageBtree.of(FreePageBtreeInternalKey.at(btp.u.internal_key, index).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(btp.u.internal_key, index).child.relptr_off + -1));
    btp = child;
  }
  // Track required split depth for leaf insert.
  if (btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) >= FPM_ITEMS_PER_LEAF_PAGE) {
    result.split_pages = (result.split_pages + 1) >>> 0;
  } else {
    result.split_pages = 0;
  }
  // Search leaf page.
  index = FreePageBtreeSearchLeaf(btp, first_page);
  // Assemble results.
  result.page = btp;
  result.index = index;
  result.found = index < btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) && first_page === FreePageBtreeLeafKey.at(btp.u.leaf_key, index).first_page;
}

/**
 * Search an internal page for the first key greater than or equal to a given
 * page number.  Returns the index of that key, or one greater than the number
 * of keys on the page if none.
 */
export function FreePageBtreeSearchInternal(btp: FreePageBtree, first_page: number): number {
  let low: number = 0;
  let high: number = btp.$m.getUn64(btp.$o + 8 /* hdr.nused */);
  while (low < high) {
    const mid: number = Math.trunc((low + high) / 2);
    const val: number = FreePageBtreeInternalKey.at(btp.u.internal_key, mid).first_page;
    if (first_page === val) {
      return mid;
    } else if (first_page < val) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

/**
 * Search a leaf page for the first key greater than or equal to a given
 * page number.  Returns the index of that key, or one greater than the number
 * of keys on the page if none.
 */
export function FreePageBtreeSearchLeaf(btp: FreePageBtree, first_page: number): number {
  let low: number = 0;
  let high: number = btp.$m.getUn64(btp.$o + 8 /* hdr.nused */);
  while (low < high) {
    const mid: number = Math.trunc((low + high) / 2);
    const val: number = FreePageBtreeLeafKey.at(btp.u.leaf_key, mid).first_page;
    if (first_page === val) {
      return mid;
    } else if (first_page < val) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

/**
 * Allocate a new btree page and move half the keys from the provided page
 * to the new page.  Caller is responsible for making sure that there's a
 * page available from fpm->btree_recycle.  Returns a pointer to the new page,
 * to which caller must add a downlink.
 */
export function FreePageBtreeSplitPage(fpm: FreePageManager, btp: FreePageBtree): FreePageBtree {
  let newsibling: FreePageBtree = null;
  newsibling = FreePageBtreeGetRecycled(fpm);
  newsibling.$m.setI32(newsibling.$o /* hdr.magic */, btp.$m.getI32(btp.$o /* hdr.magic */));
  newsibling.$m.setUn64(newsibling.$o + 8 /* hdr.nused */, Math.trunc(btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) / 2));
  newsibling.$m.setUn64(newsibling.$o + 16 /* hdr.parent.relptr_off */, btp.$m.getUn64(btp.$o + 16 /* hdr.parent.relptr_off */));
  btp.$m.setUn64(btp.$o + 8 /* hdr.nused */, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */) - newsibling.$m.getUn64(newsibling.$o + 8 /* hdr.nused */));
  if (btp.$m.getI32(btp.$o /* hdr.magic */) >>> 0 === 2565531432) {
    memcpy(newsibling.u.leaf_key, FreePageBtreeLeafKey.at(btp.u.leaf_key, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */)), FreePageBtreeLeafKey.$size * newsibling.$m.getUn64(newsibling.$o + 8 /* hdr.nused */));
  } else {
    memcpy(newsibling.u.internal_key, FreePageBtreeInternalKey.at(btp.u.internal_key, btp.$m.getUn64(btp.$o + 8 /* hdr.nused */)), FreePageBtreeInternalKey.$size * newsibling.$m.getUn64(newsibling.$o + 8 /* hdr.nused */));
    FreePageBtreeUpdateParentPointers(fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1)), newsibling);
  }
  return newsibling;
}

/**
 * When internal pages are split or merged, the parent pointers of their
 * children must be updated.
 */
export function FreePageBtreeUpdateParentPointers(base: Ptr, btp: FreePageBtree): void {
  let i: number = 0;
  for (i = 0; i < btp.$m.getUn64(btp.$o + 8 /* hdr.nused */); ++i) {
    let child: FreePageBtree = null;
    child = FreePageBtree.of(FreePageBtreeInternalKey.at(btp.u.internal_key, i).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(btp.u.internal_key, i).child.relptr_off + -1));
    child.$m.setUn64(child.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, btp));
  }
}

/** Debugging dump of btree data. */
export function FreePageManagerDumpBtree(fpm: FreePageManager, btp: FreePageBtree, parent: FreePageBtree, level: number, buf: StringInfoData): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  const pageno: number = Math.trunc((btp.$o - base.$o) / 4096);
  let index: number = 0;
  let check_parent: FreePageBtree = null;
  check_stack_depth();
  check_parent = FreePageBtree.of(btp.$m.getUn64(btp.$o + 16 /* hdr.parent.relptr_off */) === 0 ? null : base.$add(btp.$m.getUn64(btp.$o + 16 /* hdr.parent.relptr_off */) + -1));
  appendStringInfo(buf, "  %zu@%d %c", pageno, level, btp.$m.getI32(btp.$o /* hdr.magic */) === FREE_PAGE_INTERNAL_MAGIC ? 105 /* 'i' */ : 108 /* 'l' */);
  if (!samePtr(parent, check_parent)) {
    appendStringInfo(buf, " [actual parent %zu, expected %zu]", Math.trunc((check_parent.$o - base.$o) / 4096), Math.trunc((parent.$o - base.$o) / 4096));
  }
  appendStringInfoChar(buf, 58 /* ':' */);
  for (index = 0; index < btp.$m.getUn64(btp.$o + 8 /* hdr.nused */); ++index) {
    if (btp.$m.getI32(btp.$o /* hdr.magic */) === FREE_PAGE_INTERNAL_MAGIC) {
      appendStringInfo(buf, " %zu->%zu", FreePageBtreeInternalKey.at(btp.u.internal_key, index).first_page, Math.trunc((FreePageBtreeInternalKey.at(btp.u.internal_key, index).child.relptr_off - 1) / FPM_PAGE_SIZE));
    } else {
      appendStringInfo(buf, " %zu(%zu)", FreePageBtreeLeafKey.at(btp.u.leaf_key, index).first_page, FreePageBtreeLeafKey.at(btp.u.leaf_key, index).npages);
    }
  }
  appendStringInfoChar(buf, 10 /* \xa */);
  if (btp.$m.getI32(btp.$o /* hdr.magic */) === FREE_PAGE_INTERNAL_MAGIC) {
    for (index = 0; index < btp.$m.getUn64(btp.$o + 8 /* hdr.nused */); ++index) {
      let child: FreePageBtree = null;
      child = FreePageBtree.of(FreePageBtreeInternalKey.at(btp.u.internal_key, index).child.relptr_off === 0 ? null : base.$add(FreePageBtreeInternalKey.at(btp.u.internal_key, index).child.relptr_off + -1));
      FreePageManagerDumpBtree(fpm, child, btp, level + 1, buf);
    }
  }
}

/** Debugging dump of free-span data. */
export function FreePageManagerDumpSpans(fpm: FreePageManager, span: FreePageSpanLeader, expected_pages: number, buf: StringInfoData): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  while (span !== null) {
    if (span.npages !== expected_pages) {
      appendStringInfo(buf, " %zu(%zu)", Math.trunc((span.$o - base.$o) / 4096), span.npages);
    } else {
      appendStringInfo(buf, " %zu", Math.trunc((span.$o - base.$o) / 4096));
    }
    span = FreePageSpanLeader.of(span.$m.getUn64(span.$o + 24 /* next.relptr_off */) === 0 ? null : base.$add(span.$m.getUn64(span.$o + 24 /* next.relptr_off */) + -1));
  }
  appendStringInfoChar(buf, 10 /* \xa */);
}

/**
 * This function allocates a run of pages of the given length from the free
 * page manager.
 */
export function FreePageManagerGetInternal(fpm: FreePageManager, npages: number, first_page: Arr<number>): boolean {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let victim: FreePageSpanLeader = null;
  let prev: FreePageSpanLeader = null;
  let next: FreePageSpanLeader = null;
  let victim_page: number = 0; // placate compiler
  let f: number = 0;
  // Search for a free span.
  //
  // Right now, we use a simple best-fit policy here, but it's possible for
  // this to result in memory fragmentation if we're repeatedly asked to
  // allocate chunks just a little smaller than what we have available.
  // Hopefully, this is unlikely, because we expect most requests to be
  // single pages or superblock-sized chunks -- but no policy can be optimal
  // under all circumstances unless it has knowledge of future allocation
  // patterns.
  for (f = (npages < 129 ? npages : 129) - 1; f < FPM_NUM_FREELISTS; ++f) {
    // Skip empty freelists.
    if (RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0) {
      continue;
    }
    // All of the freelists except the last one contain only items of a
    // single size, so we just take the first one.  But the final free
    // list contains everything too big for any of the other lists, so we
    // need to search the list.
    if (f < FPM_NUM_FREELISTS - 1) {
      victim = FreePageSpanLeader.of(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0 ? null : base.$add(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off + -1));
    } else {
      let candidate: FreePageSpanLeader = null;
      candidate = FreePageSpanLeader.of(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0 ? null : base.$add(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off + -1));
      do {
        if (candidate.npages >= npages && (victim === null || victim.npages > candidate.npages)) {
          victim = candidate;
          if (victim.npages === npages) {
            break;
          }
        }
        candidate = FreePageSpanLeader.of(candidate.$m.getUn64(candidate.$o + 24 /* next.relptr_off */) === 0 ? null : base.$add(candidate.$m.getUn64(candidate.$o + 24 /* next.relptr_off */) + -1));
      } while (candidate !== null);
    }
    break;
  }
  // If we didn't find an allocatable span, return failure.
  if (victim === null) {
    return false;
  }
  // Remove span from free list.
  prev = FreePageSpanLeader.of(victim.$m.getUn64(victim.$o + 16 /* prev.relptr_off */) === 0 ? null : base.$add(victim.$m.getUn64(victim.$o + 16 /* prev.relptr_off */) + -1));
  next = FreePageSpanLeader.of(victim.$m.getUn64(victim.$o + 24 /* next.relptr_off */) === 0 ? null : base.$add(victim.$m.getUn64(victim.$o + 24 /* next.relptr_off */) + -1));
  if (prev !== null) {
    prev.$m.setUn64(prev.$o + 24 /* next.relptr_off */, victim.$m.getUn64(victim.$o + 24 /* next.relptr_off */));
  } else {
    RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off = victim.$m.getUn64(victim.$o + 24 /* next.relptr_off */);
  }
  if (next !== null) {
    next.$m.setUn64(next.$o + 16 /* prev.relptr_off */, victim.$m.getUn64(victim.$o + 16 /* prev.relptr_off */));
  }
  victim_page = Math.trunc((victim.$o - base.$o) / 4096);
  // Decide whether we might be invalidating contiguous_pages.
  if (f === FPM_NUM_FREELISTS - 1 && victim.npages === fpm.contiguous_pages) {
    // The victim span came from the oversized freelist, and had the same
    // size as the longest span.  There may or may not be another one of
    // the same size, so contiguous_pages must be recomputed just to be
    // safe.
    fpm.contiguous_pages_dirty = true;
  } else if (f + 1 === fpm.contiguous_pages && RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0) {
    // The victim span came from a fixed sized freelist, and it was the
    // list for spans of the same size as the current longest span, and
    // the list is now empty after removing the victim.  So
    // contiguous_pages must be recomputed without a doubt.
    fpm.contiguous_pages_dirty = true;
  }
  // If we haven't initialized the btree yet, the victim must be the single
  // span stored within the FreePageManager itself.  Otherwise, we need to
  // update the btree.
  if (fpm.$m.getUn64(fpm.$o + 8 /* btree_root.relptr_off */) === 0) {
    fpm.singleton_first_page += npages;
    fpm.singleton_npages -= npages;
    if (fpm.singleton_npages > 0) {
      FreePagePushSpanLeader(fpm, fpm.singleton_first_page, fpm.singleton_npages);
    }
  } else {
    const result = FreePageBtreeSearchResult.alloc();
    // If the span we found is exactly the right size, remove it from the
    // btree completely.  Otherwise, adjust the btree entry to reflect the
    // still-unallocated portion of the span, and put that portion on the
    // appropriate free list.
    FreePageBtreeSearch(fpm, victim_page, result);
    if (victim.npages === npages) {
      FreePageBtreeRemove(fpm, result.page, result.index);
    } else {
      let key: FreePageBtreeLeafKey = null;
      // Adjust btree to reflect remaining pages.
      key = FreePageBtreeLeafKey.at(result.page.u.leaf_key, result.index);
      key.first_page += npages;
      key.npages -= npages;
      if (result.index === 0) {
        FreePageBtreeAdjustAncestorKeys(fpm, result.page);
      }
      // Put the unallocated pages back on the appropriate free list.
      FreePagePushSpanLeader(fpm, victim_page + npages, victim.npages - npages);
    }
  }
  // Return results to caller.
  first_page[0] = Math.trunc((victim.$o - base.$o) / 4096);
  return true;
}

/**
 * Put a range of pages into the btree and freelists, consolidating it with
 * existing free spans just before and/or after it.  If 'soft' is true,
 * only perform the insertion if it can be done without allocating new btree
 * pages; if false, do it always.  Returns 0 if the soft flag caused the
 * insertion to be skipped, or otherwise the size of the contiguous span
 * created by the insertion.  This may be larger than npages if we're able
 * to consolidate with an adjacent range.
 */
export function FreePageManagerPutInternal(fpm: FreePageManager, first_page: number, npages: number, soft: boolean): number {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let prevkey: FreePageBtreeLeafKey = null;
  let nextkey: FreePageBtreeLeafKey = null;
  let np: FreePageBtree = null;
  let nindex: number = 0;
  // We can store a single free span without initializing the btree.
  if (fpm.btree_depth === 0) {
    if (fpm.singleton_npages === 0) {
      // Don't have a span yet; store this one.
      fpm.singleton_first_page = first_page;
      fpm.singleton_npages = npages;
      FreePagePushSpanLeader(fpm, first_page, npages);
      return fpm.singleton_npages;
    } else if (fpm.singleton_first_page + fpm.singleton_npages === first_page) {
      // New span immediately follows sole existing span.
      fpm.singleton_npages += npages;
      FreePagePopSpanLeader(fpm, fpm.singleton_first_page);
      FreePagePushSpanLeader(fpm, fpm.singleton_first_page, fpm.singleton_npages);
      return fpm.singleton_npages;
    } else if (first_page + npages === fpm.singleton_first_page) {
      // New span immediately precedes sole existing span.
      FreePagePopSpanLeader(fpm, fpm.singleton_first_page);
      fpm.singleton_first_page = first_page;
      fpm.singleton_npages += npages;
      FreePagePushSpanLeader(fpm, fpm.singleton_first_page, fpm.singleton_npages);
      return fpm.singleton_npages;
    } else {
      // Not contiguous; we need to initialize the btree.
      const root_page = [0];
      let root: FreePageBtree = null;
      if (fpm.$m.getUn64(fpm.$o + 16 /* btree_recycle.relptr_off */) !== 0) {
        root = FreePageBtreeGetRecycled(fpm);
      } else if (soft) {
        return 0; // Should not allocate if soft.
      } else if (FreePageManagerGetInternal(fpm, 1, root_page)) {
        root = FreePageBtree.from(base, 4096 * root_page[0]);
      } else {
        // We'd better be able to get a page from the existing range.
        throw elog(22, $c, 1534, 'FreePageManagerPutInternal')("free page manager btree is corrupt");
      }
      // Create the btree and move the preexisting range into it.
      root.$m.setI32(root.$o /* hdr.magic */, -1729435864);
      root.$m.setUn64(root.$o + 8 /* hdr.nused */, 1);
      root.$m.setUn64(root.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, null));
      root.u.leaf_key.first_page = fpm.singleton_first_page;
      root.u.leaf_key.npages = fpm.singleton_npages;
      fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, relptr_store_eval(base, root));
      fpm.singleton_first_page = 0;
      fpm.singleton_npages = 0;
      fpm.btree_depth = 1;
      // Corner case: it may be that the btree root took the very last
      // free page.  In that case, the sole btree entry covers a zero
      // page run, which is invalid.  Overwrite it with the entry we're
      // trying to insert and get out.
      if (root.u.leaf_key.npages === 0) {
        root.u.leaf_key.first_page = first_page;
        root.u.leaf_key.npages = npages;
        FreePagePushSpanLeader(fpm, first_page, npages);
        return npages;
      }
      // Fall through to insert the new key.
    }
  }
  const result = FreePageBtreeSearchResult.alloc();
  // Search the btree.
  FreePageBtreeSearch(fpm, first_page, result);
  if (result.index > 0) {
    prevkey = FreePageBtreeLeafKey.at(result.page.u.leaf_key, result.index - 1);
  }
  if (result.index < result.page.nused) {
    np = result.page;
    nindex = result.index;
    nextkey = FreePageBtreeLeafKey.at(result.page.u.leaf_key, result.index);
  } else {
    np = FreePageBtreeFindRightSibling(base, result.page);
    nindex = 0;
    if (np !== null) {
      nextkey = np.u.leaf_key;
    }
  }
  // Consolidate with the previous entry if possible.
  if (prevkey !== null && prevkey.first_page + prevkey.npages >= first_page) {
    let remove_next: boolean = false;
    let result: number = 0;
    prevkey.npages = first_page - prevkey.first_page + npages;
    // Check whether we can *also* consolidate with the following entry.
    if (nextkey !== null && prevkey.first_page + prevkey.npages >= nextkey.first_page) {
      prevkey.npages = nextkey.first_page - prevkey.first_page + nextkey.npages;
      FreePagePopSpanLeader(fpm, nextkey.first_page);
      remove_next = true;
    }
    // Put the span on the correct freelist and save size.
    FreePagePopSpanLeader(fpm, prevkey.first_page);
    FreePagePushSpanLeader(fpm, prevkey.first_page, prevkey.npages);
    result = prevkey.npages;
    // If we consolidated with both the preceding and following entries,
    // we must remove the following entry.  We do this last, because
    // removing an element from the btree may invalidate pointers we hold
    // into the current data structure.
    //
    // NB: The btree is technically in an invalid state a this point
    // because we've already updated prevkey to cover the same key space
    // as nextkey.  FreePageBtreeRemove() shouldn't notice that, though.
    if (remove_next) {
      FreePageBtreeRemove(fpm, np, nindex);
    }
    return result;
  }
  // Consolidate with the next entry if possible.
  if (nextkey !== null && first_page + npages >= nextkey.first_page) {
    let newpages: number = 0;
    // Compute new size for span.
    newpages = nextkey.first_page - first_page + nextkey.npages;
    // Put span on correct free list.
    FreePagePopSpanLeader(fpm, nextkey.first_page);
    FreePagePushSpanLeader(fpm, first_page, newpages);
    // Update key in place.
    nextkey.first_page = first_page;
    nextkey.npages = newpages;
    // If reducing first key on page, ancestors might need adjustment.
    if (nindex === 0) {
      FreePageBtreeAdjustAncestorKeys(fpm, np);
    }
    return nextkey.npages;
  }
  // Split leaf page and as many of its ancestors as necessary.
  if (result.split_pages > 0) {
    // NB: We could consider various coping strategies here to avoid a
    // split; most obviously, if np != result.page, we could target that
    // page instead.   More complicated shuffling strategies could be
    // possible as well; basically, unless every single leaf page is 100%
    // full, we can jam this key in there if we try hard enough.  It's
    // unlikely that trying that hard is worthwhile, but it's possible we
    // might need to make more than no effort.  For now, we just do the
    // easy thing, which is nothing.
    // If this is a soft insert, it's time to give up.
    if (soft) {
      return 0;
    }
    // Check whether we need to allocate more btree pages to split.
    if (result.split_pages > fpm.btree_recycle_count) {
      let pages_needed: number = 0;
      const recycle_page = [0];
      let i: number = 0;
      // Allocate the required number of pages and split each one in
      // turn.  This should never fail, because if we've got enough
      // spans of free pages kicking around that we need additional
      // storage space just to remember them all, then we should
      // certainly have enough to expand the btree, which should only
      // ever use a tiny number of pages compared to the number under
      // management.  If it does, something's badly screwed up.
      pages_needed = (result.split_pages - fpm.btree_recycle_count) >>> 0;
      for (i = 0; i < pages_needed; ++i) {
        if (!FreePageManagerGetInternal(fpm, 1, recycle_page)) {
          throw elog(22, $c, 1689, 'FreePageManagerPutInternal')("free page manager btree is corrupt");
        }
        FreePageBtreeRecycle(fpm, recycle_page[0]);
      }
      // The act of allocating pages to recycle may have invalidated the
      // results of our previous btree research, so repeat it. (We could
      // recheck whether any of our split-avoidance strategies that were
      // not viable before now are, but it hardly seems worthwhile, so
      // we don't bother. Consolidation can't be possible now if it
      // wasn't previously.)
      FreePageBtreeSearch(fpm, first_page, result);
      // The act of allocating pages for use in constructing our btree
      // should never cause any page to become more full, so the new
      // split depth should be no greater than the old one, and perhaps
      // less if we fortuitously allocated a chunk that freed up a slot
      // on the page we need to update.
    }
    // If we still need to perform a split, do it.
    if (result.split_pages > 0) {
      let split_target: FreePageBtree = result.page;
      let child: FreePageBtree = null;
      let key: number = first_page;
      for (;;) {
        let newsibling: FreePageBtree = null;
        let parent: FreePageBtree = null;
        // Identify parent page, which must receive downlink.
        parent = FreePageBtree.of(split_target.$m.getUn64(split_target.$o + 16 /* hdr.parent.relptr_off */) === 0 ? null : base.$add(split_target.$m.getUn64(split_target.$o + 16 /* hdr.parent.relptr_off */) + -1));
        // Split the page - downlink not added yet.
        newsibling = FreePageBtreeSplitPage(fpm, split_target);
        // At this point in the loop, we're always carrying a pending
        // insertion.  On the first pass, it's the actual key we're
        // trying to insert; on subsequent passes, it's the downlink
        // that needs to be added as a result of the split performed
        // during the previous loop iteration.  Since we've just split
        // the page, there's definitely room on one of the two
        // resulting pages.
        if (child === null) {
          let index: number = 0;
          let insert_into: FreePageBtree = null;
          insert_into = key < newsibling.u.leaf_key.first_page ? split_target : newsibling;
          index = FreePageBtreeSearchLeaf(insert_into, key);
          FreePageBtreeInsertLeaf(insert_into, index, key, npages);
          if (index === 0 && samePtr(insert_into, split_target)) {
            FreePageBtreeAdjustAncestorKeys(fpm, split_target);
          }
        } else {
          let index: number = 0;
          let insert_into: FreePageBtree = null;
          insert_into = key < newsibling.u.internal_key.first_page ? split_target : newsibling;
          index = FreePageBtreeSearchInternal(insert_into, key);
          FreePageBtreeInsertInternal(base, insert_into, index, key, child);
          child.$m.setUn64(child.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, insert_into));
          if (index === 0 && samePtr(insert_into, split_target)) {
            FreePageBtreeAdjustAncestorKeys(fpm, split_target);
          }
        }
        // If the page we just split has no parent, split the root.
        if (parent === null) {
          let newroot: FreePageBtree = null;
          newroot = FreePageBtreeGetRecycled(fpm);
          newroot.$m.setI32(newroot.$o /* hdr.magic */, FREE_PAGE_INTERNAL_MAGIC);
          newroot.$m.setUn64(newroot.$o + 8 /* hdr.nused */, 2);
          newroot.$m.setUn64(newroot.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, null));
          newroot.u.internal_key.first_page = FreePageBtreeFirstKey(split_target);
          newroot.u.internal_key.child.relptr_off = relptr_store_eval(base, split_target);
          split_target.$m.setUn64(split_target.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, newroot));
          FreePageBtreeInternalKey.at(newroot.u.internal_key, 1).first_page = FreePageBtreeFirstKey(newsibling);
          FreePageBtreeInternalKey.at(newroot.u.internal_key, 1).child.relptr_off = relptr_store_eval(base, newsibling);
          newsibling.$m.setUn64(newsibling.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, newroot));
          fpm.$m.setUn64(fpm.$o + 8 /* btree_root.relptr_off */, relptr_store_eval(base, newroot));
          fpm.btree_depth = (fpm.btree_depth + 1) >>> 0;
          break;
        }
        // If the parent page isn't full, insert the downlink.
        key = newsibling.u.internal_key.first_page;
        if (parent.$m.getUn64(parent.$o + 8 /* hdr.nused */) < FPM_ITEMS_PER_INTERNAL_PAGE) {
          let index: number = 0;
          index = FreePageBtreeSearchInternal(parent, key);
          FreePageBtreeInsertInternal(base, parent, index, key, newsibling);
          newsibling.$m.setUn64(newsibling.$o + 16 /* hdr.parent.relptr_off */, relptr_store_eval(base, parent));
          if (index === 0) {
            FreePageBtreeAdjustAncestorKeys(fpm, parent);
          }
          break;
        }
        // The parent also needs to be split, so loop around.
        child = newsibling;
        split_target = parent;
      }
      // The loop above did the insert, so just need to update the free
      // list, and we're done.
      FreePagePushSpanLeader(fpm, first_page, npages);
      return npages;
    }
  }
  // Physically add the key to the page.
  FreePageBtreeInsertLeaf(result.page, result.index, first_page, npages);
  // If new first key on page, ancestors might need adjustment.
  if (result.index === 0) {
    FreePageBtreeAdjustAncestorKeys(fpm, result.page);
  }
  // Put it on the free list.
  FreePagePushSpanLeader(fpm, first_page, npages);
  return npages;
}

/**
 * Remove a FreePageSpanLeader from the linked-list that contains it, either
 * because we're changing the size of the span, or because we're allocating it.
 */
export function FreePagePopSpanLeader(fpm: FreePageManager, pageno: number): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  let span: FreePageSpanLeader = null;
  let next: FreePageSpanLeader = null;
  let prev: FreePageSpanLeader = null;
  span = FreePageSpanLeader.from(base, 4096 * pageno);
  next = FreePageSpanLeader.of(span.$m.getUn64(span.$o + 24 /* next.relptr_off */) === 0 ? null : base.$add(span.$m.getUn64(span.$o + 24 /* next.relptr_off */) + -1));
  prev = FreePageSpanLeader.of(span.$m.getUn64(span.$o + 16 /* prev.relptr_off */) === 0 ? null : base.$add(span.$m.getUn64(span.$o + 16 /* prev.relptr_off */) + -1));
  if (next !== null) {
    next.$m.setUn64(next.$o + 16 /* prev.relptr_off */, span.$m.getUn64(span.$o + 16 /* prev.relptr_off */));
  }
  if (prev !== null) {
    prev.$m.setUn64(prev.$o + 24 /* next.relptr_off */, span.$m.getUn64(span.$o + 24 /* next.relptr_off */));
  } else {
    const f: number = (span.npages < 129 ? span.npages : 129) - 1;
    RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off = span.$m.getUn64(span.$o + 24 /* next.relptr_off */);
  }
}

/** Initialize a new FreePageSpanLeader and put it on the appropriate free list. */
export function FreePagePushSpanLeader(fpm: FreePageManager, first_page: number, npages: number): void {
  const base: Ptr = fpm.$add(-(fpm.$m.getUn64(fpm.$o /* self.relptr_off */) - 1));
  const f: number = (npages < 129 ? npages : 129) - 1;
  const head: FreePageSpanLeader = FreePageSpanLeader.of(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off === 0 ? null : base.$add(RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off + -1));
  let span: FreePageSpanLeader = null;
  span = FreePageSpanLeader.from(base, 4096 * first_page);
  span.magic = FREE_PAGE_SPAN_LEADER_MAGIC;
  span.npages = npages;
  span.$m.setUn64(span.$o + 24 /* next.relptr_off */, relptr_store_eval(base, head));
  span.$m.setUn64(span.$o + 16 /* prev.relptr_off */, relptr_store_eval(base, null));
  if (head !== null) {
    head.$m.setUn64(head.$o + 16 /* prev.relptr_off */, relptr_store_eval(base, span));
  }
  RelptrFreePageSpanLeader.at(fpm.freelist, f).relptr_off = relptr_store_eval(base, span);
}
