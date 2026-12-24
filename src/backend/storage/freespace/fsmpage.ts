// fsmpage.c
//   routines to search and manipulate one FSM page.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/freespace/fsmpage.c
//
// NOTES:
//
// The public functions in this file form an API that hides the internal
// structure of a FSM page. This allows freespace.c to treat each FSM page
// as a black box with SlotsPerPage "slots". fsm_set_avail() and
// fsm_get_avail() let you get/set the value of a slot, and
// fsm_search_avail() lets you search for a slot with value >= X.
import { BufferBeginSetHintBits, BufferFinishSetHintBits, BufferGetTag, MarkBufferDirtyHint } from '../buffer/bufmgr.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetContents } from '../../../include/storage/bufpage.inline.ts';
import { FSMPageData, LeafNodesPerPage, NodesPerPage, NonLeafNodesPerPage } from '../../../include/storage/fsm_internals.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { Mem, Ptr, memOf, offOf, ptrTo } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';

/** For error reports. */
const $c = 'fsmpage.c';

// Macros to navigate the tree within a page. Root has index zero.

/** Find right neighbor of x, wrapping around within the level */
export function rightneighbor(x: number): number {
  // Move right. This might wrap around, stepping to the leftmost node at
  // the next level.
  x++;
  // Check if we stepped to the leftmost node at next level, and correct if
  // so. The leftmost nodes at each level are numbered x = 2^level - 1, so
  // check if (x + 1) is a power of two, using a standard
  // twos-complement-arithmetic trick.
  if ((x + 1 & x) === 0) {
    x = Math.trunc((x - 1) / 2);
  }
  return x;
}

/**
 * Sets the value of a slot on page. Returns true if the page was modified.
 *
 * The caller must hold an exclusive lock on the page.
 */
export function fsm_set_avail(page: Ptr, slot: number, value: number): boolean {
  let nodeno: number = NonLeafNodesPerPage + slot;
  const fsmpage: FSMPageData = FSMPageData.of(PageGetContents(page));
  let oldvalue: number = 0;
  oldvalue = fsmpage.fp_nodes$at(nodeno);
  // If the value hasn't changed, we don't need to do anything
  if (oldvalue === value && value <= fsmpage.fp_nodes$at(0)) {
    return false;
  }
  fsmpage.fp_nodes$put(nodeno, value);
  // Propagate up, until we hit the root or a node that doesn't need to be
  // updated.
  do {
    let newvalue: number = 0;
    let lchild: number = 0;
    let rchild: number = 0;
    nodeno = Math.trunc((nodeno - 1) / 2);
    lchild = 2 * nodeno + 1;
    rchild = lchild + 1;
    newvalue = fsmpage.fp_nodes$at(lchild);
    if (rchild < NodesPerPage) {
      newvalue = (newvalue > fsmpage.fp_nodes$at(rchild) ? newvalue : fsmpage.fp_nodes$at(rchild)) & 0xff;
    }
    oldvalue = fsmpage.fp_nodes$at(nodeno);
    if (oldvalue === newvalue) {
      break;
    }
    fsmpage.fp_nodes$put(nodeno, newvalue);
  } while (nodeno > 0);
  // sanity check: if the new value is (still) higher than the value at the
  // top, the tree is corrupt.  If so, rebuild.
  if (value > fsmpage.fp_nodes$at(0)) {
    fsm_rebuild_page(page);
  }
  return true;
}

/**
 * Returns the value of given slot on page.
 *
 * Since this is just a read-only access of a single byte, the page doesn't
 * need to be locked.
 */
export function fsm_get_avail(page: Ptr, slot: number): number {
  const fsmpage: FSMPageData = FSMPageData.of(PageGetContents(page));
  return fsmpage.fp_nodes$at(NonLeafNodesPerPage + slot);
}

/**
 * Returns the value at the root of a page.
 *
 * Since this is just a read-only access of a single byte, the page doesn't
 * need to be locked.
 */
export function fsm_get_max_avail(page: Ptr): number {
  const fsmpage: FSMPageData = FSMPageData.of(PageGetContents(page));
  return fsmpage.fp_nodes$at(0);
}

/**
 * Searches for a slot with category at least minvalue.
 * Returns slot number, or -1 if none found.
 *
 * The caller must hold at least a shared lock on the page, and this
 * function can unlock and lock the page again in exclusive mode if it
 * needs to be updated. exclusive_lock_held should be set to true if the
 * caller is already holding an exclusive lock, to avoid extra work.
 *
 * If advancenext is false, fp_next_slot is set to point to the returned
 * slot, and if it's true, to the slot after the returned slot.
 */
export function fsm_search_avail(buf: Buffer, minvalue: number, advancenext: boolean, exclusive_lock_held: boolean): number {
  let page: Ptr = null;
  let fsmpage: FSMPageData = null;
  let nodeno: number = 0;
  let target: number = 0;
  let slot: number = 0;
  page = BufferGetPage(buf);
  fsmpage = FSMPageData.of(PageGetContents(page));
  restart$again: for (;;) {
    // Check the root first, and exit quickly if there's no leaf with enough
    // free space
    if (fsmpage.fp_nodes$at(0) < minvalue) {
      return -1;
    }
    // Start search using fp_next_slot.  It's just a hint, so check that it's
    // sane.  (This also handles wrapping around when the prior call returned
    // the last slot on the page.)
    target = fsmpage.fp_next_slot;
    if (target < 0 || target >= LeafNodesPerPage) {
      target = 0;
    }
    target += NonLeafNodesPerPage;
    // Start the search from the target slot.  At every step, move one
    // node to the right, then climb up to the parent.  Stop when we reach
    // a node with enough free space (as we must, since the root has enough
    // space).
    //
    // The idea is to gradually expand our "search triangle", that is, all
    // nodes covered by the current node, and to be sure we search to the
    // right from the start point.  At the first step, only the target slot
    // is examined.  When we move up from a left child to its parent, we are
    // adding the right-hand subtree of that parent to the search triangle.
    // When we move right then up from a right child, we are dropping the
    // current search triangle (which we know doesn't contain any suitable
    // page) and instead looking at the next-larger-size triangle to its
    // right.  So we never look left from our original start point, and at
    // each step the size of the search triangle doubles, ensuring it takes
    // only log2(N) work to search N pages.
    //
    // The "move right" operation will wrap around if it hits the right edge
    // of the tree, so the behavior is still good if we start near the right.
    // Note also that the move-and-climb behavior ensures that we can't end
    // up on one of the missing nodes at the right of the leaf level.
    //
    // For example, consider this tree:
    //
    //      7
    //    7     6
    //  5   7   6   5
    // 4 5 5 7 2 6 5 2
    //       T
    //
    // Assume that the target node is the node indicated by the letter T,
    // and we're searching for a node with value of 6 or higher. The search
    // begins at T. At the first iteration, we move to the right, then to the
    // parent, arriving at the rightmost 5. At the second iteration, we move
    // to the right, wrapping around, then climb up, arriving at the 7 on the
    // third level.  7 satisfies our search, so we descend down to the bottom,
    // following the path of sevens.  This is in fact the first suitable page
    // to the right of (allowing for wraparound) our start point.
    nodeno = target;
    while (nodeno > 0) {
      if (fsmpage.fp_nodes$at(nodeno) >= minvalue) {
        break;
      }
      // Move to the right, wrapping around on same level if necessary, then
      // climb up.
      nodeno = Math.trunc((rightneighbor(nodeno) - 1) / 2);
    }
    // We're now at a node with enough free space, somewhere in the middle of
    // the tree. Descend to the bottom, following a path with enough free
    // space, preferring to move left if there's a choice.
    while (nodeno < NonLeafNodesPerPage) {
      let childnodeno: number = 2 * nodeno + 1;
      if (childnodeno < NodesPerPage && fsmpage.fp_nodes$at(childnodeno) >= minvalue) {
        nodeno = childnodeno;
        continue;
      }
      childnodeno++; // point to right child
      if (childnodeno < NodesPerPage && fsmpage.fp_nodes$at(childnodeno) >= minvalue) {
        nodeno = childnodeno;
      } else {
        // Oops. The parent node promised that either left or right child
        // has enough space, but neither actually did. This can happen in
        // case of a "torn page", IOW if we crashed earlier while writing
        // the page to disk, and only part of the page made it to disk.
        //
        // Fix the corruption and restart.
        const forknum = [0];
        const blknum = [0];
        const rlocator = RelFileLocator.alloc();
        BufferGetTag(buf, rlocator, forknum, blknum);
        elog(14, $c, 276, 'fsm_search_avail')?.("fixing corrupt FSM block %u, relation %u/%u/%u", blknum[0], rlocator.spcOid, rlocator.dbOid, rlocator.relNumber);
        // make sure we hold an exclusive lock
        if (!exclusive_lock_held) {
          LockBuffer(buf, BUFFER_LOCK_UNLOCK);
          LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
          exclusive_lock_held = true;
        }
        fsm_rebuild_page(page);
        MarkBufferDirtyHint(buf, false);
        continue restart$again;
      }
    }
    // We're now at the bottom level, at a node with enough space.
    slot = nodeno - NonLeafNodesPerPage & 0xffff;
    // Update the next-target pointer. Note that we do this even if we're only
    // holding a shared lock, on the grounds that it's better to use a shared
    // lock and get a garbled next pointer every now and then, than take the
    // concurrency hit of an exclusive lock.
    //
    // Without an exclusive lock, we need to use the hint bit infrastructure
    // to be allowed to modify the page.
    //
    // Wrap-around is handled at the beginning of this function.
    if (exclusive_lock_held || BufferBeginSetHintBits(buf)) {
      fsmpage.fp_next_slot = slot + (advancenext ? 1 : 0);
      if (!exclusive_lock_held) {
        BufferFinishSetHintBits(buf, false, false);
      }
    }
    return slot;
  }
}

/**
 * Sets the available space to zero for all slots numbered >= nslots.
 * Returns true if the page was modified.
 */
export function fsm_truncate_avail(page: Ptr, nslots: number): boolean {
  let $tmp: Ptr;
  const fsmpage: FSMPageData = FSMPageData.of(PageGetContents(page));
  let ptr$: Mem = null, ptr = 0;
  let changed: boolean = false;
  // Clear all truncated leaf nodes
  ptr$ = memOf($tmp = fsmpage.fp_nodes.$add(NonLeafNodesPerPage + nslots)), ptr = offOf($tmp);
  for (; ptr < fsmpage.fp_nodes.$add(NodesPerPage).$o; ptrTo(ptr$, ptr++)) {
    if (ptr$.u8[ptr] !== 0) {
      changed = true;
    }
    ptr$.u8[ptr] = 0;
  }
  // Fix upper nodes.
  if (changed) {
    fsm_rebuild_page(page);
  }
  return changed;
}

/**
 * Reconstructs the upper levels of a page. Returns true if the page
 * was modified.
 */
export function fsm_rebuild_page(page: Ptr): boolean {
  const fsmpage: FSMPageData = FSMPageData.of(PageGetContents(page));
  let changed: boolean = false;
  let nodeno: number = 0;
  // Start from the lowest non-leaf level, at last node, working our way
  // backwards, through all non-leaf nodes at all levels, up to the root.
  for (nodeno = NonLeafNodesPerPage - 1; nodeno >= 0; nodeno--) {
    const lchild: number = 2 * nodeno + 1;
    const rchild: number = lchild + 1;
    let newvalue: number = 0;
    // The first few nodes we examine might have zero or one child.
    if (lchild < NodesPerPage) {
      newvalue = fsmpage.fp_nodes$at(lchild);
    }
    if (rchild < NodesPerPage) {
      newvalue = (newvalue > fsmpage.fp_nodes$at(rchild) ? newvalue : fsmpage.fp_nodes$at(rchild)) & 0xff;
    }
    if (fsmpage.fp_nodes$at(nodeno) !== newvalue) {
      fsmpage.fp_nodes$put(nodeno, newvalue);
      changed = true;
    }
  }
  return changed;
}
