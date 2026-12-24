// nbtsplitloc.c
//   Choose split point code for Postgres btree implementation.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtsplitloc.c
import { _bt_keep_natts_fast } from './nbtutils.ts';
import { PageGetExactFreeSpace } from '../../storage/page/bufpage.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { BTOptions, BTPageOpaqueData, BTREE_NONLEAF_FILLFACTOR, BTREE_SINGLEVAL_FILLFACTOR, P_FIRSTKEY, P_HIKEY } from '../../../include/access/nbtree.ts';
import { BTreeTupleGetPostingOffset, BTreeTupleIsPosting } from '../../../include/access/nbtree.inline.ts';
import { pg_cmp_s16 } from '../../../include/common/int.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetPageSize, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { INT_MAX, SIZE_MAX } from '../../../include/system.ts';
import { Arr, Layout, Ptr, Struct, alignDown, allocObjs, elemAt, sizeof, toInt16 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const LEAF_SPLIT_DISTANCE = 0.05;
export const INTERNAL_SPLIT_DISTANCE = 0.075;
export const SPLIT_DEFAULT: number = 0;
export const SPLIT_MANY_DUPLICATES: number = 1;
export const SPLIT_SINGLE_VALUE: number = 2;

export type FindSplitStrat = number;

export class SplitPoint extends Struct {
  /** current leftfree/rightfree delta */
  curdelta: number = 0;
  /** space left on left page post-split */
  leftfree: number = 0;
  /** space left on right page post-split */
  rightfree: number = 0;
  /** first origpage item on rightpage */
  firstrightoff: OffsetNumber = 0;
  /** new item goes on left, or right? */
  newitemonleft: boolean = false;
  $copy(s: any): void { this.curdelta = s.curdelta; this.leftfree = s.leftfree; this.rightfree = s.rightfree; this.firstrightoff = s.firstrightoff; this.newitemonleft = s.newitemonleft; }
  $clear(): void { this.curdelta = 0; this.leftfree = 0; this.rightfree = 0; this.firstrightoff = 0; this.newitemonleft = false; }
  static at(p: SplitPoint, i: number): SplitPoint { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 10;
  static $layout: Layout = [["curdelta", 0, "i16", 0], ["leftfree", 2, "i16", 0], ["rightfree", 4, "i16", 0], ["firstrightoff", 6, "u16", 0], ["newitemonleft", 8, "bool", 0]];
}

export class FindSplitData extends Struct {
  /** index relation */
  rel: RelationData = null;
  /** page undergoing split */
  origpage: Ptr = null;
  /** new item (cause of page split) */
  newitem: IndexTupleData = null;
  /** size of newitem (includes line pointer) */
  newitemsz: number = 0;
  /** T if splitting a leaf page */
  is_leaf: boolean = false;
  /** T if splitting rightmost page on level */
  is_rightmost: boolean = false;
  /** where the new item is to be inserted */
  newitemoff: OffsetNumber = 0;
  /** space available for items on left page */
  leftspace: number = 0;
  /** space available for items on right page */
  rightspace: number = 0;
  /** space taken by old items */
  olddataitemstotal: number = 0;
  /** smallest firstright size */
  minfirstrightsz: number = 0;
  /** maximum number of splits */
  maxsplits: number = 0;
  /** current number of splits */
  nsplits: number = 0;
  /** all candidate split points for page */
  splits: SplitPoint = null;
  /** current range of acceptable split points */
  interval: number = 0;
  $copy(s: any): void { this.rel = s.rel; this.origpage = s.origpage; this.newitem = s.newitem; this.newitemsz = s.newitemsz; this.is_leaf = s.is_leaf; this.is_rightmost = s.is_rightmost; this.newitemoff = s.newitemoff; this.leftspace = s.leftspace; this.rightspace = s.rightspace; this.olddataitemstotal = s.olddataitemstotal; this.minfirstrightsz = s.minfirstrightsz; this.maxsplits = s.maxsplits; this.nsplits = s.nsplits; this.splits = s.splits; this.interval = s.interval; }
  $clear(): void { this.rel = null; this.origpage = null; this.newitem = null; this.newitemsz = 0; this.is_leaf = false; this.is_rightmost = false; this.newitemoff = 0; this.leftspace = 0; this.rightspace = 0; this.olddataitemstotal = 0; this.minfirstrightsz = 0; this.maxsplits = 0; this.nsplits = 0; this.splits = null; this.interval = 0; }
  static at(p: FindSplitData, i: number): FindSplitData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["origpage", 8, "ptr", 0], ["newitem", 16, "ptr", 0], ["newitemsz", 24, "un64", 0], ["is_leaf", 32, "bool", 0], ["is_rightmost", 33, "bool", 0], ["newitemoff", 34, "u16", 0], ["leftspace", 36, "i32", 0], ["rightspace", 40, "i32", 0], ["olddataitemstotal", 44, "i32", 0], ["minfirstrightsz", 48, "un64", 0], ["maxsplits", 56, "i32", 0], ["nsplits", 60, "i32", 0], ["splits", 64, "ptr", 0], ["interval", 72, "i32", 0]];
}

/** For error reports. */
const $c = 'nbtsplitloc.c';

// strategy for searching through materialized list of split points

// give some weight to truncation

// find minimally distinguishing point

// leave left page almost full

// details of free space left by split

// current leftfree/rightfree delta

// space left on left page post-split

// space left on right page post-split

// split point identifying fields (returned by _bt_findsplitloc)

// first origpage item on rightpage

// new item goes on left, or right?

// context data for _bt_recsplitloc

// index relation

// page undergoing split

// new item (cause of page split)

// size of newitem (includes line pointer)

// T if splitting a leaf page

// T if splitting rightmost page on level

// where the new item is to be inserted

// space available for items on left page

// space available for items on right page

// space taken by old items

// smallest firstright size

// candidate split point data

// maximum number of splits

// current number of splits

// all candidate split points for page

// current range of acceptable split points

/**
 * _bt_findsplitloc() -- find an appropriate place to split a page.
 *
 * The main goal here is to equalize the free space that will be on each
 * split page, *after accounting for the inserted tuple*.  (If we fail to
 * account for it, we might find ourselves with too little room on the page
 * that it needs to go into!)
 *
 * If the page is the rightmost page on its level, we instead try to arrange
 * to leave the left split page fillfactor% full.  In this way, when we are
 * inserting successively increasing keys (consider sequences, timestamps,
 * etc) we will end up with a tree whose pages are about fillfactor% full,
 * instead of the 50% full result that we'd get without this special case.
 * This is the same as nbtsort.c produces for a newly-created tree.  Note
 * that leaf and nonleaf pages use different fillfactors.  Note also that
 * there are a number of further special cases where fillfactor is not
 * applied in the standard way.
 *
 * We are passed the intended insert position of the new tuple, expressed as
 * the offsetnumber of the tuple it must go in front of (this could be
 * maxoff+1 if the tuple is to go at the end).  The new tuple itself is also
 * passed, since it's needed to give some weight to how effective suffix
 * truncation will be.  The implementation picks the split point that
 * maximizes the effectiveness of suffix truncation from a small list of
 * alternative candidate split points that leave each side of the split with
 * about the same share of free space.  Suffix truncation is secondary to
 * equalizing free space, except in cases with large numbers of duplicates.
 * Note that it is always assumed that caller goes on to perform truncation,
 * even with pg_upgrade'd indexes where that isn't actually the case
 * (!heapkeyspace indexes).  See nbtree/README for more information about
 * suffix truncation.
 *
 * We return the index of the first existing tuple that should go on the
 * righthand page (which is called firstrightoff), plus a boolean
 * indicating whether the new tuple goes on the left or right page.  You
 * can think of the returned state as a point _between_ two adjacent data
 * items (lastleft and firstright data items) on an imaginary version of
 * origpage that already includes newitem.  The bool is necessary to
 * disambiguate the case where firstrightoff == newitemoff (i.e. it is
 * sometimes needed to determine if the firstright tuple for the split is
 * newitem rather than the tuple from origpage at offset firstrightoff).
 */
export function _bt_findsplitloc(rel: RelationData, origpage: Ptr, newitemoff: OffsetNumber, newitemsz: number, newitem: IndexTupleData, newitemonleft: Arr<boolean>): OffsetNumber {
  let opaque: BTPageOpaqueData = null;
  let leftspace: number = 0;
  let rightspace: number = 0;
  let olddataitemstotal: number = 0;
  let olddataitemstoleft: number = 0;
  let perfectpenalty: number = 0;
  let leaffillfactor: number = 0;
  const strategy = [0];
  let itemid: ItemIdData = null;
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let firstrightoff: OffsetNumber = 0;
  let fillfactormult: number = 0;
  const usemult = [false];
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(origpage), origpage.$add(PageHeaderData.of(origpage).pd_special)));
  maxoff = PageGetMaxOffsetNumber(origpage);
  // Total free space available on a btree page, after fixed overhead
  leftspace = rightspace = PageGetPageSize(origpage) - SizeOfPageHeaderData - 16 | 0;
  // The right page will have the same high key as the old page
  if (opaque.btpo_next !== 0) {
    itemid = PageGetItemId(origpage, P_HIKEY);
    rightspace -= alignDown(itemid.lp_len + 7, 8) + ItemIdData.$size | 0;
  }
  // Count up total space in data items before actually scanning 'em
  olddataitemstotal = rightspace - (PageGetExactFreeSpace(origpage) | 0);
  leaffillfactor = rel.rd_options ? BTOptions.of(rel.rd_options).fillfactor : 90;
  // Passed-in newitemsz is MAXALIGNED but does not include line pointer
  newitemsz += 4;
  const state_ = new FindSplitData();
  state_.rel = rel;
  state_.origpage = origpage;
  state_.newitem = newitem;
  state_.newitemsz = newitemsz;
  state_.is_leaf = (opaque.btpo_flags & 1) !== 0;
  state_.is_rightmost = opaque.btpo_next === 0;
  state_.leftspace = leftspace;
  state_.rightspace = rightspace;
  state_.olddataitemstotal = olddataitemstotal;
  state_.minfirstrightsz = SIZE_MAX;
  state_.newitemoff = newitemoff;
  // newitem cannot be a posting list item
  // nsplits should never exceed maxoff because there will be at most as
  // many candidate split points as there are points _between_ tuples, once
  // you imagine that the new item is already on the original page (the
  // final number of splits may be slightly lower because not all points
  // between tuples will be legal).
  state_.maxsplits = maxoff;
  state_.splits = allocObjs(SplitPoint, state_.maxsplits);
  state_.nsplits = 0;
  // Scan through the data items and calculate space usage for a split at
  // each possible position
  olddataitemstoleft = 0;
  for (offnum = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    let itemsz: number = 0;
    itemid = PageGetItemId(origpage, offnum);
    itemsz = alignDown(itemid.lp_len + 7, 8) + ItemIdData.$size;
    // When item offset number is not newitemoff, neither side of the
    // split can be newitem.  Record a split after the previous data item
    // from original page, but before the current data item from original
    // page. (_bt_recsplitloc() will reject the split when there are no
    // previous items, which we rely on.)
    if (offnum < newitemoff) {
      _bt_recsplitloc(state_, offnum, false, olddataitemstoleft, itemsz);
    } else if (offnum > newitemoff) {
      _bt_recsplitloc(state_, offnum, true, olddataitemstoleft, itemsz);
    } else {
      // Record a split after all "offnum < newitemoff" original page
      // data items, but before newitem
      _bt_recsplitloc(state_, offnum, false, olddataitemstoleft, itemsz);
      // Record a split after newitem, but before data item from
      // original page at offset newitemoff/current offset
      _bt_recsplitloc(state_, offnum, true, olddataitemstoleft, itemsz);
    }
    olddataitemstoleft = olddataitemstoleft + itemsz | 0;
  }
  // Record a split after all original page data items, but before newitem.
  // (Though only when it's possible that newitem will end up alone on new
  // right page.)
  if (newitemoff > maxoff) {
    _bt_recsplitloc(state_, newitemoff, false, olddataitemstotal, 0);
  }
  // I believe it is not possible to fail to find a feasible split, but just
  // in case ...
  if (state_.nsplits === 0) {
    throw elog(21, $c, 261, '_bt_findsplitloc')("could not find a feasible split point for index \"%s\"", rel.rd_rel.relname.data);
  }
  // Start search for a split point among list of legal split points.  Give
  // primary consideration to equalizing available free space in each half
  // of the split initially (start with default strategy), while applying
  // rightmost and split-after-new-item optimizations where appropriate.
  // Either of the two other fallback strategies may be required for cases
  // with a large number of duplicates around the original/space-optimal
  // split point.
  //
  // Default strategy gives some weight to suffix truncation in deciding a
  // split point on leaf pages.  It attempts to select a split point where a
  // distinguishing attribute appears earlier in the new high key for the
  // left side of the split, in order to maximize the number of trailing
  // attributes that can be truncated away.  Only candidate split points
  // that imply an acceptable balance of free space on each side are
  // considered.  See _bt_defaultinterval().
  if (!state_.is_leaf) {
    // fillfactormult only used on rightmost page
    usemult[0] = state_.is_rightmost;
    fillfactormult = BTREE_NONLEAF_FILLFACTOR / 100;
  } else if (state_.is_rightmost) {
    // Rightmost leaf page --  fillfactormult always used
    usemult[0] = true;
    fillfactormult = leaffillfactor / 100;
  } else if (_bt_afternewitemoff(state_, maxoff, leaffillfactor, usemult)) {
    // New item inserted at rightmost point among a localized grouping on
    // a leaf page -- apply "split after new item" optimization, either by
    // applying leaf fillfactor multiplier, or by choosing the exact split
    // point that leaves newitem as lastleft. (usemult is set for us.)
    if (usemult[0]) {
      // fillfactormult should be set based on leaf fillfactor
      fillfactormult = leaffillfactor / 100;
    } else {
      // find precise split point after newitemoff
      for (let i: number = 0; i < state_.nsplits; i++) {
        const split: SplitPoint = SplitPoint.at(state_.splits, i);
        if (split.newitemonleft && newitemoff === split.firstrightoff) {
          pfree(state_.splits);
          newitemonleft[0] = true;
          return newitemoff;
        }
      }
      // Cannot legally split after newitemoff; proceed with split
      // without using fillfactor multiplier.  This is defensive, and
      // should never be needed in practice.
      fillfactormult = 0.5;
    }
  } else {
    // Other leaf page.  50:50 page split.
    usemult[0] = false;
    // fillfactormult not used, but be tidy
    fillfactormult = 0.5;
  }
  let leftpage = new SplitPoint();
  // Save leftmost and rightmost splits for page before original ordinal
  // sort order is lost by delta/fillfactormult sort
  leftpage.$set(state_.splits);
  let rightpage = new SplitPoint();
  rightpage.$set(SplitPoint.at(state_.splits, state_.nsplits - 1));
  // Give split points a fillfactormult-wise delta, and sort on deltas
  _bt_deltasortsplits(state_, fillfactormult, usemult[0]);
  // Determine split interval for default strategy
  state_.interval = _bt_defaultinterval(state_);
  // Determine if default strategy/split interval will produce a
  // sufficiently distinguishing split, or if we should change strategies.
  // Alternative strategies change the range of split points that are
  // considered acceptable (split interval), and possibly change
  // fillfactormult, in order to deal with pages with a large number of
  // duplicates gracefully.
  //
  // Pass low and high splits for the entire page (actually, they're for an
  // imaginary version of the page that includes newitem).  These are used
  // when the initial split interval encloses split points that are full of
  // duplicates, and we need to consider if it's even possible to avoid
  // appending a heap TID.
  perfectpenalty = _bt_strategy(state_, leftpage, rightpage, strategy);
  if (strategy[0] === SPLIT_DEFAULT) {
    // Default strategy worked out (always works out with internal page).
    // Original split interval still stands.
  // Many duplicates strategy is used when a heap TID would otherwise be
  // appended, but the page isn't completely full of logical duplicates.
  //
  // The split interval is widened to include all legal candidate split
  // points.  There might be a few as two distinct values in the whole-page
  // split interval, though it's also possible that most of the values on
  // the page are unique.  The final split point will either be to the
  // immediate left or to the immediate right of the group of duplicate
  // tuples that enclose the first/delta-optimal split point (perfect
  // penalty was set so that the lowest delta split point that avoids
  // appending a heap TID will be chosen).  Maximizing the number of
  // attributes that can be truncated away is not a goal of the many
  // duplicates strategy.
  //
  // Single value strategy is used when it is impossible to avoid appending
  // a heap TID.  It arranges to leave the left page very full.  This
  // maximizes space utilization in cases where tuples with the same
  // attribute values span many pages.  Newly inserted duplicates will tend
  // to have higher heap TID values, so we'll end up splitting to the right
  // consistently.  (Single value strategy is harmless though not
  // particularly useful with !heapkeyspace indexes.)
  } else if (strategy[0] === SPLIT_MANY_DUPLICATES) {
    // Shouldn't try to truncate away extra user attributes
    // No need to resort splits -- no change in fillfactormult/deltas
    state_.interval = state_.nsplits;
  } else if (strategy[0] === SPLIT_SINGLE_VALUE) {
    // Split near the end of the page
    usemult[0] = true;
    fillfactormult = BTREE_SINGLEVAL_FILLFACTOR / 100;
    // Resort split points with new delta
    _bt_deltasortsplits(state_, fillfactormult, usemult[0]);
    // Appending a heap TID is unavoidable, so interval of 1 is fine
    state_.interval = 1;
  }
  // Search among acceptable split points (using final split interval) for
  // the entry that has the lowest penalty, and is therefore expected to
  // maximize fan-out.  Sets *newitemonleft for us.
  firstrightoff = _bt_bestsplitloc(state_, perfectpenalty, newitemonleft, strategy[0]);
  pfree(state_.splits);
  return firstrightoff;
}

/**
 * Subroutine to record a particular point between two tuples (possibly the
 * new item) on page (ie, combination of firstrightoff and newitemonleft
 * settings) in *state for later analysis.  This is also a convenient point to
 * check if the split is legal (if it isn't, it won't be recorded).
 *
 * firstrightoff is the offset of the first item on the original page that
 * goes to the right page, and firstrightofforigpagetuplesz is the size of
 * that tuple.  firstrightoff can be > max offset, which means that all the
 * old items go to the left page and only the new item goes to the right page.
 * We don't actually use firstrightofforigpagetuplesz in that case (actually,
 * we don't use it for _any_ split where the firstright tuple happens to be
 * newitem).
 *
 * olddataitemstoleft is the total size of all old items to the left of the
 * split point that is recorded here when legal.  Should not include
 * newitemsz, since that is handled here.
 */
export function _bt_recsplitloc(state_: FindSplitData, firstrightoff: OffsetNumber, newitemonleft: boolean, olddataitemstoleft: number, firstrightofforigpagetuplesz: number): void {
  let leftfree: number = 0;
  let rightfree: number = 0;
  let firstrightsz: number = 0;
  let postingsz: number = 0;
  let newitemisfirstright: boolean = false;
  // Is the new item going to be split point's firstright tuple?
  newitemisfirstright = firstrightoff === state_.newitemoff && !newitemonleft;
  if (newitemisfirstright) {
    firstrightsz = state_.newitemsz;
  } else {
    firstrightsz = firstrightofforigpagetuplesz;
    // Calculate suffix truncation space saving when firstright tuple is a
    // posting list tuple, though only when the tuple is over 64 bytes
    // including line pointer overhead (arbitrary).  This avoids accessing
    // the tuple in cases where its posting list must be very small (if
    // tuple has one at all).
    //
    // Note: We don't do this in the case where firstright tuple is
    // newitem, since newitem cannot have a posting list.
    if (state_.is_leaf && firstrightsz > 64) {
      let itemid: ItemIdData = null;
      let newhighkey: IndexTupleData = null;
      itemid = PageGetItemId(state_.origpage, firstrightoff);
      newhighkey = IndexTupleData.of(PageGetItem(state_.origpage, itemid));
      if (BTreeTupleIsPosting(newhighkey)) {
        postingsz = IndexTupleSize(newhighkey) - BTreeTupleGetPostingOffset(newhighkey);
      }
    }
  }
  // Account for all the old tuples
  leftfree = toInt16(state_.leftspace - olddataitemstoleft);
  rightfree = toInt16(state_.rightspace - (state_.olddataitemstotal - olddataitemstoleft));
  // The first item on the right page becomes the high key of the left page;
  // therefore it counts against left space as well as right space (we
  // cannot assume that suffix truncation will make it any smaller).  When
  // index has included attributes, then those attributes of left page high
  // key will be truncated leaving that page with slightly more free space.
  // However, that shouldn't affect our ability to find valid split
  // location, since we err in the direction of being pessimistic about free
  // space on the left half.  Besides, even when suffix truncation of
  // non-TID attributes occurs, the new high key often won't even be a
  // single MAXALIGN() quantum smaller than the firstright tuple it's based
  // on.
  //
  // If we are on the leaf level, assume that suffix truncation cannot avoid
  // adding a heap TID to the left half's new high key when splitting at the
  // leaf level.  In practice the new high key will often be smaller and
  // will rarely be larger, but conservatively assume the worst case.  We do
  // go to the trouble of subtracting away posting list overhead, though
  // only when it looks like it will make an appreciable difference.
  // (Posting lists are the only case where truncation will typically make
  // the final high key far smaller than firstright, so being a bit more
  // precise there noticeably improves the balance of free space.)
  if (state_.is_leaf) {
    leftfree = toInt16(leftfree - toInt16(firstrightsz + 8 - postingsz));
  } else {
    leftfree = toInt16(leftfree - toInt16(firstrightsz));
  }
  // account for the new item
  if (newitemonleft) {
    leftfree = toInt16(leftfree - toInt16(state_.newitemsz));
  } else {
    rightfree = toInt16(rightfree - toInt16(state_.newitemsz));
  }
  // If we are not on the leaf level, we will be able to discard the key
  // data from the first item that winds up on the right page.
  if (!state_.is_leaf) {
    rightfree = toInt16(rightfree + (toInt16(firstrightsz) - 12));
  }
  // Record split if legal
  if (leftfree >= 0 && rightfree >= 0) {
    // Determine smallest firstright tuple size among legal splits
    state_.minfirstrightsz = state_.minfirstrightsz < firstrightsz ? state_.minfirstrightsz : firstrightsz;
    SplitPoint.at(state_.splits, state_.nsplits).curdelta = 0;
    SplitPoint.at(state_.splits, state_.nsplits).leftfree = leftfree;
    SplitPoint.at(state_.splits, state_.nsplits).rightfree = rightfree;
    SplitPoint.at(state_.splits, state_.nsplits).firstrightoff = firstrightoff;
    SplitPoint.at(state_.splits, state_.nsplits).newitemonleft = newitemonleft;
    state_.nsplits++;
  }
}

/**
 * Subroutine to assign space deltas to materialized array of candidate split
 * points based on current fillfactor, and to sort array using that fillfactor
 */
export function _bt_deltasortsplits(state_: FindSplitData, fillfactormult: number, usemult: boolean): void {
  for (let i: number = 0; i < state_.nsplits; i++) {
    const split: SplitPoint = SplitPoint.at(state_.splits, i);
    let delta: number = 0;
    if (usemult) {
      delta = toInt16(Math.trunc(fillfactormult * split.leftfree - (1 - fillfactormult) * split.rightfree));
    } else {
      delta = toInt16(split.leftfree - split.rightfree);
    }
    if (delta < 0) {
      delta = toInt16(-delta);
    }
    // Save delta
    split.curdelta = delta;
  }
  pg_qsort(state_.splits, state_.nsplits, SplitPoint.$size, _bt_splitcmp);
}

/** qsort-style comparator used by _bt_deltasortsplits() */
export function _bt_splitcmp(arg1: any, arg2: any): number {
  const split1: SplitPoint = arg1;
  const split2: SplitPoint = arg2;
  return pg_cmp_s16(split1.curdelta, split2.curdelta);
}

/**
 * Subroutine to determine whether or not a non-rightmost leaf page should be
 * split immediately after the would-be original page offset for the
 * new/incoming tuple (or should have leaf fillfactor applied when new item is
 * to the right on original page).  This is appropriate when there is a
 * pattern of localized monotonically increasing insertions into a composite
 * index, where leading attribute values form local groupings, and we
 * anticipate further insertions of the same/current grouping (new item's
 * grouping) in the near future.  This can be thought of as a variation on
 * applying leaf fillfactor during rightmost leaf page splits, since cases
 * that benefit will converge on packing leaf pages leaffillfactor% full over
 * time.
 *
 * We may leave extra free space remaining on the rightmost page of a "most
 * significant column" grouping of tuples if that grouping never ends up
 * having future insertions that use the free space.  That effect is
 * self-limiting; a future grouping that becomes the "nearest on the right"
 * grouping of the affected grouping usually puts the extra free space to good
 * use.
 *
 * Caller uses optimization when routine returns true, though the exact action
 * taken by caller varies.  Caller uses original leaf page fillfactor in
 * standard way rather than using the new item offset directly when *usemult
 * was also set to true here.  Otherwise, caller applies optimization by
 * locating the legal split point that makes the new tuple the lastleft tuple
 * for the split.
 */
export function _bt_afternewitemoff(state_: FindSplitData, maxoff: OffsetNumber, leaffillfactor: number, usemult: Arr<boolean>): boolean {
  let nkeyatts: number = 0;
  let itemid: ItemIdData = null;
  let tup: IndexTupleData = null;
  let keepnatts: number = 0;
  nkeyatts = state_.rel.rd_index.indnkeyatts;
  // Single key indexes not considered here
  if (nkeyatts === 1) {
    return false;
  }
  // Ascending insertion pattern never inferred when new item is first
  if (state_.newitemoff === P_FIRSTKEY) {
    return false;
  }
  // Only apply optimization on pages with equisized tuples, since ordinal
  // keys are likely to be fixed-width.  Testing if the new tuple is
  // variable width directly might also work, but that fails to apply the
  // optimization to indexes with a numeric_ops attribute.
  //
  // Conclude that page has equisized tuples when the new item is the same
  // width as the smallest item observed during pass over page, and other
  // non-pivot tuples must be the same width as well.  (Note that the
  // possibly-truncated existing high key isn't counted in
  // olddataitemstotal, and must be subtracted from maxoff.)
  if (state_.newitemsz !== state_.minfirstrightsz) {
    return false;
  }
  if (state_.newitemsz * (maxoff - 1) !== state_.olddataitemstotal) {
    return false;
  }
  // Avoid applying optimization when tuples are wider than a tuple
  // consisting of two non-NULL int8/int64 attributes (or four non-NULL
  // int4/int32 attributes)
  if (state_.newitemsz > 28) {
    return false;
  }
  // At least the first attribute's value must be equal to the corresponding
  // value in previous tuple to apply optimization.  New item cannot be a
  // duplicate, either.
  //
  // Handle case where new item is to the right of all items on the existing
  // page.  This is suggestive of monotonically increasing insertions in
  // itself, so the "heap TID adjacency" test is not applied here.
  if (state_.newitemoff > maxoff) {
    itemid = PageGetItemId(state_.origpage, maxoff);
    tup = IndexTupleData.of(PageGetItem(state_.origpage, itemid));
    keepnatts = _bt_keep_natts_fast(state_.rel, tup, state_.newitem);
    if (keepnatts > 1 && keepnatts <= nkeyatts) {
      usemult[0] = true;
      return true;
    }
    return false;
  }
  // "Low cardinality leading column, high cardinality suffix column"
  // indexes with a random insertion pattern (e.g., an index with a boolean
  // column, such as an index on '(book_is_in_print, book_isbn)') present us
  // with a risk of consistently misapplying the optimization.  We're
  // willing to accept very occasional misapplication of the optimization,
  // provided the cases where we get it wrong are rare and self-limiting.
  //
  // Heap TID adjacency strongly suggests that the item just to the left was
  // inserted very recently, which limits overapplication of the
  // optimization.  Besides, all inappropriate cases triggered here will
  // still split in the middle of the page on average.
  itemid = PageGetItemId(state_.origpage, -1 + state_.newitemoff & 0xffff);
  tup = IndexTupleData.of(PageGetItem(state_.origpage, itemid));
  // Do cheaper test first
  if (BTreeTupleIsPosting(tup) || !_bt_adjacenthtid(tup, state_.newitem)) {
    return false;
  }
  // Check same conditions as rightmost item case, too
  keepnatts = _bt_keep_natts_fast(state_.rel, tup, state_.newitem);
  if (keepnatts > 1 && keepnatts <= nkeyatts) {
    const interp: number = state_.newitemoff / (maxoff + 1);
    const leaffillfactormult: number = leaffillfactor / 100;
    // Don't allow caller to split after a new item when it will result in
    // a split point to the right of the point that a leaf fillfactor
    // split would use -- have caller apply leaf fillfactor instead
    usemult[0] = interp > leaffillfactormult;
    return true;
  }
  return false;
}

/**
 * Subroutine for determining if two heap TIDS are "adjacent".
 *
 * Adjacent means that the high TID is very likely to have been inserted into
 * heap relation immediately after the low TID, probably during the current
 * transaction.
 */
export function _bt_adjacenthtid(lowhtid: ItemPointerData, highhtid: ItemPointerData): boolean {
  let lowblk: BlockNumber = 0;
  let highblk: BlockNumber = 0;
  lowblk = ItemPointerGetBlockNumber(lowhtid);
  highblk = ItemPointerGetBlockNumber(highhtid);
  // Make optimistic assumption of adjacency when heap blocks match
  if (lowblk === highblk) {
    return true;
  }
  // When heap block one up, second offset should be FirstOffsetNumber
  if ((lowblk + 1) >>> 0 === highblk && ItemPointerGetOffsetNumber(highhtid) === FirstOffsetNumber) {
    return true;
  }
  return false;
}

/**
 * Subroutine to find the "best" split point among candidate split points.
 * The best split point is the split point with the lowest penalty among split
 * points that fall within current/final split interval.  Penalty is an
 * abstract score, with a definition that varies depending on whether we're
 * splitting a leaf page or an internal page.  See _bt_split_penalty() for
 * details.
 *
 * "perfectpenalty" is assumed to be the lowest possible penalty among
 * candidate split points.  This allows us to return early without wasting
 * cycles on calculating the first differing attribute for all candidate
 * splits when that clearly cannot improve our choice (or when we only want a
 * minimally distinguishing split point, and don't want to make the split any
 * more unbalanced than is necessary).
 *
 * We return the index of the first existing tuple that should go on the right
 * page, plus a boolean indicating if new item is on left of split point.
 */
export function _bt_bestsplitloc(state_: FindSplitData, perfectpenalty: number, newitemonleft: Arr<boolean>, strategy: number): OffsetNumber {
  let bestpenalty: number = 0;
  let lowsplit: number = 0;
  const highsplit: number = state_.interval < state_.nsplits ? state_.interval : state_.nsplits;
  let final: SplitPoint = null;
  bestpenalty = INT_MAX;
  lowsplit = 0;
  for (let i: number = lowsplit; i < highsplit; i++) {
    let penalty: number = 0;
    penalty = _bt_split_penalty(state_, SplitPoint.at(state_.splits, i));
    if (penalty < bestpenalty) {
      bestpenalty = penalty;
      lowsplit = i;
    }
    if (penalty <= perfectpenalty) {
      break;
    }
  }
  final = SplitPoint.at(state_.splits, lowsplit);
  // There is a risk that the "many duplicates" strategy will repeatedly do
  // the wrong thing when there are monotonically decreasing insertions to
  // the right of a large group of duplicates.   Repeated splits could leave
  // a succession of right half pages with free space that can never be
  // used.  This must be avoided.
  //
  // Consider the example of the leftmost page in a single integer attribute
  // NULLS FIRST index which is almost filled with NULLs.  Monotonically
  // decreasing integer insertions might cause the same leftmost page to
  // split repeatedly at the same point.  Each split derives its new high
  // key from the lowest current value to the immediate right of the large
  // group of NULLs, which will always be higher than all future integer
  // insertions, directing all future integer insertions to the same
  // leftmost page.
  if (strategy === SPLIT_MANY_DUPLICATES && !state_.is_rightmost && !final.newitemonleft && final.firstrightoff >= state_.newitemoff && final.firstrightoff < state_.newitemoff + 9) {
    // Avoid the problem by performing a 50:50 split when the new item is
    // just to the right of the would-be "many duplicates" split point.
    // (Note that the test used for an insert that is "just to the right"
    // of the split point is conservative.)
    final = state_.splits;
  }
  newitemonleft[0] = final.newitemonleft;
  return final.firstrightoff;
}

/**
 * Return a split interval to use for the default strategy.  This is a limit
 * on the number of candidate split points to give further consideration to.
 * Only a fraction of all candidate splits points (those located at the start
 * of the now-sorted splits array) fall within the split interval.  Split
 * interval is applied within _bt_bestsplitloc().
 *
 * Split interval represents an acceptable range of split points -- those that
 * have leftfree and rightfree values that are acceptably balanced.  The final
 * split point chosen is the split point with the lowest "penalty" among split
 * points in this split interval (unless we change our entire strategy, in
 * which case the interval also changes -- see _bt_strategy()).
 *
 * The "Prefix B-Trees" paper calls split interval sigma l for leaf splits,
 * and sigma b for internal ("branch") splits.  It's hard to provide a
 * theoretical justification for the size of the split interval, though it's
 * clear that a small split interval can make tuples on level L+1 much smaller
 * on average, without noticeably affecting space utilization on level L.
 * (Note that the way that we calculate split interval might need to change if
 * suffix truncation is taught to truncate tuples "within" the last
 * attribute/datum for data types like text, which is more or less how it is
 * assumed to work in the paper.)
 */
export function _bt_defaultinterval(state_: FindSplitData): number {
  let spaceoptimal: SplitPoint = null;
  let tolerance: number = 0;
  let lowleftfree: number = 0;
  let lowrightfree: number = 0;
  let highleftfree: number = 0;
  let highrightfree: number = 0;
  // Determine leftfree and rightfree values that are higher and lower than
  // we're willing to tolerate.  Note that the final split interval will be
  // about 10% of nsplits in the common case where all non-pivot tuples
  // (data items) from a leaf page are uniformly sized.  We're a bit more
  // aggressive when splitting internal pages.
  if (state_.is_leaf) {
    tolerance = toInt16(Math.trunc(state_.olddataitemstotal * LEAF_SPLIT_DISTANCE));
  } else {
    tolerance = toInt16(Math.trunc(state_.olddataitemstotal * INTERNAL_SPLIT_DISTANCE));
  }
  // First candidate split point is the most evenly balanced
  spaceoptimal = state_.splits;
  lowleftfree = toInt16(spaceoptimal.leftfree - tolerance);
  lowrightfree = toInt16(spaceoptimal.rightfree - tolerance);
  highleftfree = toInt16(spaceoptimal.leftfree + tolerance);
  highrightfree = toInt16(spaceoptimal.rightfree + tolerance);
  // Iterate through split points, starting from the split immediately after
  // 'spaceoptimal'.  Find the first split point that divides free space so
  // unevenly that including it in the split interval would be unacceptable.
  for (let i: number = 1; i < state_.nsplits; i++) {
    const split: SplitPoint = SplitPoint.at(state_.splits, i);
    // Cannot use curdelta here, since its value is often weighted
    if (split.leftfree < lowleftfree || split.rightfree < lowrightfree || split.leftfree > highleftfree || split.rightfree > highrightfree) {
      return i;
    }
  }
  return state_.nsplits;
}

/**
 * Subroutine to decide whether split should use default strategy/initial
 * split interval, or whether it should finish splitting the page using
 * alternative strategies (this is only possible with leaf pages).
 *
 * Caller uses alternative strategy (or sticks with default strategy) based
 * on how *strategy is set here.  Return value is "perfect penalty", which is
 * passed to _bt_bestsplitloc() as a final constraint on how far caller is
 * willing to go to avoid appending a heap TID when using the many duplicates
 * strategy (it also saves _bt_bestsplitloc() useless cycles).
 */
export function _bt_strategy(state_: FindSplitData, leftpage: SplitPoint, rightpage: SplitPoint, strategy: Arr<number>): number {
  let leftmost: IndexTupleData = null;
  let rightmost: IndexTupleData = null;
  const leftinterval = [null] as Arr<SplitPoint>;
  const rightinterval = [null] as Arr<SplitPoint>;
  let perfectpenalty: number = 0;
  const indnkeyatts: number = state_.rel.rd_index.indnkeyatts;
  // Assume that alternative strategy won't be used for now
  strategy[0] = SPLIT_DEFAULT;
  // Use smallest observed firstright item size for entire page (actually,
  // entire imaginary version of page that includes newitem) as perfect
  // penalty on internal pages.  This can save cycles in the common case
  // where most or all splits (not just splits within interval) have
  // firstright tuples that are the same size.
  if (!state_.is_leaf) {
    return state_.minfirstrightsz | 0;
  }
  // Use leftmost and rightmost tuples from leftmost and rightmost splits in
  // current split interval
  _bt_interval_edges(state_, leftinterval, rightinterval);
  leftmost = _bt_split_lastleft(state_, leftinterval[0]);
  rightmost = _bt_split_firstright(state_, rightinterval[0]);
  // If initial split interval can produce a split point that will at least
  // avoid appending a heap TID in new high key, we're done.  Finish split
  // with default strategy and initial split interval.
  perfectpenalty = _bt_keep_natts_fast(state_.rel, leftmost, rightmost);
  if (perfectpenalty <= indnkeyatts) {
    return perfectpenalty;
  }
  // Work out how caller should finish split when even their "perfect"
  // penalty for initial/default split interval indicates that the interval
  // does not contain even a single split that avoids appending a heap TID.
  //
  // Use the leftmost split's lastleft tuple and the rightmost split's
  // firstright tuple to assess every possible split.
  leftmost = _bt_split_lastleft(state_, leftpage);
  rightmost = _bt_split_firstright(state_, rightpage);
  // If page (including new item) has many duplicates but is not entirely
  // full of duplicates, a many duplicates strategy split will be performed.
  // If page is entirely full of duplicates, a single value strategy split
  // will be performed.
  perfectpenalty = _bt_keep_natts_fast(state_.rel, leftmost, rightmost);
  if (perfectpenalty <= indnkeyatts) {
    strategy[0] = SPLIT_MANY_DUPLICATES;
    // Many duplicates strategy should split at either side the group of
    // duplicates that enclose the delta-optimal split point.  Return
    // indnkeyatts rather than the true perfect penalty to make that
    // happen.  (If perfectpenalty was returned here then low cardinality
    // composite indexes could have continual unbalanced splits.)
    //
    // Note that caller won't go through with a many duplicates split in
    // rare cases where it looks like there are ever-decreasing insertions
    // to the immediate right of the split point.  This must happen just
    // before a final decision is made, within _bt_bestsplitloc().
    return indnkeyatts;
  // Single value strategy is only appropriate with ever-increasing heap
  // TIDs; otherwise, original default strategy split should proceed to
  // avoid pathological performance.  Use page high key to infer if this is
  // the rightmost page among pages that store the same duplicate value.
  // This should not prevent insertions of heap TIDs that are slightly out
  // of order from using single value strategy, since that's expected with
  // concurrent inserters of the same duplicate value.
  } else if (state_.is_rightmost) {
    strategy[0] = SPLIT_SINGLE_VALUE;
  } else {
    let itemid: ItemIdData = null;
    let hikey: IndexTupleData = null;
    itemid = PageGetItemId(state_.origpage, P_HIKEY);
    hikey = IndexTupleData.of(PageGetItem(state_.origpage, itemid));
    perfectpenalty = _bt_keep_natts_fast(state_.rel, hikey, state_.newitem);
    if (perfectpenalty <= indnkeyatts) {
      strategy[0] = SPLIT_SINGLE_VALUE;
    }
    // Have caller finish split using default strategy, since page
    // does not appear to be the rightmost page for duplicates of the
    // value the page is filled with
  }
  return perfectpenalty;
}

/**
 * Subroutine to locate leftmost and rightmost splits for current/default
 * split interval.  Note that it will be the same split iff there is only one
 * split in interval.
 */
export function _bt_interval_edges(state_: FindSplitData, leftinterval: Arr<SplitPoint>, rightinterval: Arr<SplitPoint>): void {
  const highsplit: number = state_.interval < state_.nsplits ? state_.interval : state_.nsplits;
  let deltaoptimal: SplitPoint = null;
  deltaoptimal = state_.splits;
  leftinterval[0] = null;
  rightinterval[0] = null;
  // Delta is an absolute distance to optimal split point, so both the
  // leftmost and rightmost split point will usually be at the end of the
  // array
  for (let i: number = highsplit - 1; i >= 0; i--) {
    const distant: SplitPoint = SplitPoint.at(state_.splits, i);
    if (distant.firstrightoff < deltaoptimal.firstrightoff) {
      if (leftinterval[0] === null) {
        leftinterval[0] = distant;
      }
    } else if (distant.firstrightoff > deltaoptimal.firstrightoff) {
      if (rightinterval[0] === null) {
        rightinterval[0] = distant;
      }
    } else if (!distant.newitemonleft && deltaoptimal.newitemonleft) {
      // "incoming tuple will become firstright" (distant) is to the
      // left of "incoming tuple will become lastleft" (delta-optimal)
      if (leftinterval[0] === null) {
        leftinterval[0] = distant;
      }
    } else if (distant.newitemonleft && !deltaoptimal.newitemonleft) {
      // "incoming tuple will become lastleft" (distant) is to the right
      // of "incoming tuple will become firstright" (delta-optimal)
      if (rightinterval[0] === null) {
        rightinterval[0] = distant;
      }
    } else {
      // There was only one or two splits in initial split interval
      if (leftinterval[0] === null) {
        leftinterval[0] = distant;
      }
      if (rightinterval[0] === null) {
        rightinterval[0] = distant;
      }
    }
    if (leftinterval[0] !== null && rightinterval[0] !== null) {
      return;
    }
  }
}

/**
 * Subroutine to find penalty for caller's candidate split point.
 *
 * On leaf pages, penalty is the attribute number that distinguishes each side
 * of a split.  It's the last attribute that needs to be included in new high
 * key for left page.  It can be greater than the number of key attributes in
 * cases where a heap TID will need to be appended during truncation.
 *
 * On internal pages, penalty is simply the size of the firstright tuple for
 * the split (including line pointer overhead).  This tuple will become the
 * new high key for the left page.
 */
export function _bt_split_penalty(state_: FindSplitData, split: SplitPoint): number {
  let lastleft: IndexTupleData = null;
  let firstright: IndexTupleData = null;
  if (!state_.is_leaf) {
    let itemid: ItemIdData = null;
    if (!split.newitemonleft && split.firstrightoff === state_.newitemoff) {
      return state_.newitemsz | 0;
    }
    itemid = PageGetItemId(state_.origpage, split.firstrightoff);
    return alignDown(itemid.lp_len + 7, 8) + ItemIdData.$size | 0;
  }
  lastleft = _bt_split_lastleft(state_, split);
  firstright = _bt_split_firstright(state_, split);
  return _bt_keep_natts_fast(state_.rel, lastleft, firstright);
}

/** Subroutine to get a lastleft IndexTuple for a split point */
export function _bt_split_lastleft(state_: FindSplitData, split: SplitPoint): IndexTupleData {
  let itemid: ItemIdData = null;
  if (split.newitemonleft && split.firstrightoff === state_.newitemoff) {
    return state_.newitem;
  }
  itemid = PageGetItemId(state_.origpage, -1 + split.firstrightoff & 0xffff);
  return IndexTupleData.of(PageGetItem(state_.origpage, itemid));
}

/** Subroutine to get a firstright IndexTuple for a split point */
export function _bt_split_firstright(state_: FindSplitData, split: SplitPoint): IndexTupleData {
  let itemid: ItemIdData = null;
  if (!split.newitemonleft && split.firstrightoff === state_.newitemoff) {
    return state_.newitem;
  }
  itemid = PageGetItemId(state_.origpage, split.firstrightoff);
  return IndexTupleData.of(PageGetItem(state_.origpage, itemid));
}
