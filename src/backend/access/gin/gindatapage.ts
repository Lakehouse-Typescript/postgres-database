// gindatapage.c
//   routines for handling GIN posting tree pages.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/access/gin/gindatapage.c
import { ginFindLeafPage, ginInsertValue } from './ginbtree.ts';
import { ginCompressPostingList, ginMergeItemPointers, ginPostingListDecode, ginPostingListDecodeAllSegments, ginPostingListDecodeAllSegmentsToTbm } from './ginpostinglist.ts';
import { GinInitPage, GinNewBuffer } from './ginutil.ts';
import { ginVacuumItemPointers } from './ginvacuum.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { tbm_add_tuples } from '../../nodes/tidbitmap.ts';
import { BufferGetBlockNumber, MarkBufferDirty, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { PredicateLockPageSplit } from '../../storage/lmgr/predicate.ts';
import { PageGetExactFreeSpace, PageGetTempPage, PageRestoreTempPage } from '../../storage/page/bufpage.ts';
import { ItemPointerCompare } from '../../storage/page/itemptr.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { GPTP_INSERT, GPTP_NO_WORK, GPTP_SPLIT, GinBtreeData, GinBtreeDataLeafInsertData } from '../../../include/access/gin_private.ts';
import { ginCompareItemPointers } from '../../../include/access/gin_private.inline.ts';
import { GIN_COMPRESSED, GIN_DATA, GIN_LEAF, GinDataPageMaxDataSize, GinPageOpaqueData, GinPostingList, PostingItem } from '../../../include/access/ginblock.ts';
import { GIN_SEGMENT_ADDITEMS, GIN_SEGMENT_DELETE, GIN_SEGMENT_INSERT, GIN_SEGMENT_REPLACE, GIN_SEGMENT_UNMODIFIED, XLOG_GIN_CREATE_PTREE, XLOG_GIN_VACUUM_DATA_LEAF_PAGE, ginxlogCreatePostingTree, ginxlogInsertDataInternal, ginxlogRecompressDataLeaf } from '../../../include/access/ginxlog.ts';
import { RM_GIN_ID } from '../../../include/access/rmgr.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { dlist_head, dlist_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dlist_delete, dlist_has_next, dlist_has_prev, dlist_head_node, dlist_init, dlist_insert_after, dlist_is_empty, dlist_next_node, dlist_prev_node, dlist_push_tail, dlist_tail_node } from '../../../include/lib/ilist.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockIdGetBlockNumber, BlockIdSet } from '../../../include/storage/block.inline.ts';
import { BufferGetPage } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetPageSize, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerIsValid, ItemPointerSet, ItemPointerSetInvalid } from '../../../include/storage/itemptr.inline.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { Arr, Layout, Mem, Ptr, Struct, alignDown, containerOf, elemAt, fieldBox, memOf, memcpy, memmove, offOf, owned, poke, ptrTo, samePtr, setPlain, sizeof, toInt8 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { GinVacuumState } from './ginvacuum.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { GinStatsData } from '../../../include/access/gin.ts';
import type { GinBtreeStack, GinPlaceToPageRC } from '../../../include/access/gin_private.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const GinPostingListSegmentMaxSize = 384;
export const GinPostingListSegmentTargetSize = 256;
export const GinPostingListSegmentMinSize = 128;

/** A working struct for manipulating a posting tree leaf page. */
export class disassembledLeaf extends Struct {
  /** a list of leafSegmentInfos */
  segments: dlist_head = new dlist_head();
  /** last segment on left page */
  lastleft: dlist_node = null;
  /** total size on left page */
  lsize: number = 0;
  /** total size on right page */
  rsize: number = 0;
  /** page is in pre-9.4 format on disk */
  oldformat: boolean = false;
  /** buffer start */
  walinfo: any = null;
  /** and length */
  walinfolen: number = 0;
  $copy(s: any): void { this.segments.$set(s.segments); this.lastleft = s.lastleft; this.lsize = s.lsize; this.rsize = s.rsize; this.oldformat = s.oldformat; this.walinfo = s.walinfo; this.walinfolen = s.walinfolen; }
  $clear(): void { this.segments.$zero(); this.lastleft = null; this.lsize = 0; this.rsize = 0; this.oldformat = false; this.walinfo = null; this.walinfolen = 0; }
  static at(p: disassembledLeaf, i: number): disassembledLeaf { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["segments", 0, "obj", 0, () => dlist_head], ["lastleft", 16, "ptr", 0], ["lsize", 24, "i32", 0], ["rsize", 28, "i32", 0], ["oldformat", 32, "bool", 0], ["walinfo", 40, "ptr", 0], ["walinfolen", 48, "i32", 0]];
}

export class leafSegmentInfo extends Struct {
  /** linked list pointers */
  node: dlist_node = owned(new dlist_node(), this);
  action: number = 0;
  modifieditems: ItemPointerData = null;
  nmodifieditems$v: number = 0;
  nmodifieditems$p: Arr<number> = null;
  get nmodifieditems(): number { const p = this.nmodifieditems$p; return p === null ? this.nmodifieditems$v : p[0]; }
  set nmodifieditems(v: number) { const p = this.nmodifieditems$p; if (p === null) this.nmodifieditems$v = v; else p[0] = v; }
  get nmodifieditems$(): Arr<number> { return (this.nmodifieditems$p ??= fieldBox(this.nmodifieditems$v, "u16")); }
  seg: GinPostingList = null;
  items: ItemPointerData = null;
  /** # of items in 'items', if items != NULL */
  nitems$v: number = 0;
  nitems$p: Arr<number> = null;
  get nitems(): number { const p = this.nitems$p; return p === null ? this.nitems$v : p[0]; }
  set nitems(v: number) { const p = this.nitems$p; if (p === null) this.nitems$v = v; else p[0] = v; }
  get nitems$(): Arr<number> { return (this.nitems$p ??= fieldBox(this.nitems$v, "i32")); }
  $copy(s: any): void { this.node.$set(s.node); this.action = s.action; this.modifieditems = s.modifieditems; this.nmodifieditems = s.nmodifieditems; this.seg = s.seg; this.items = s.items; this.nitems = s.nitems; }
  $clear(): void { this.node.$zero(); this.action = 0; this.modifieditems = null; this.nmodifieditems = 0; this.seg = null; this.items = null; this.nitems = 0; }
  static at(p: leafSegmentInfo, i: number): leafSegmentInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["node", 0, "obj", 0, () => dlist_node], ["action", 16, "i8", 0], ["modifieditems", 24, "ptr", 0], ["nmodifieditems", 32, "u16", 0], ["seg", 40, "ptr", 0], ["items", 48, "ptr", 0], ["nitems", 56, "i32", 0]];
}

/** For error reports. */
const $c = 'gindatapage.c';

// Min, Max and Target size of posting lists stored on leaf pages, in bytes.
//
// The code can deal with any size, but random access is more efficient when
// a number of smaller lists are stored, rather than one big list. If a
// posting list would become larger than Max size as a result of insertions,
// it is split into two. If a posting list would be smaller than minimum
// size, it is merged with the next posting list.

// At least this many items fit in a GinPostingListSegmentMaxSize-bytes
// long segment. This is used when estimating how much space is required
// for N items, at minimum.

// A working struct for manipulating a posting tree leaf page.

// a list of leafSegmentInfos

// The following fields represent how the segments are split across pages,
// if a page split is required. Filled in by leafRepackItems.

// last segment on left page

// total size on left page

// total size on right page

// page is in pre-9.4 format on disk

// If we need WAL data representing the reconstructed leaf page, it's
// stored here by computeLeafRecompressWALData.

// buffer start

// and length

// linked list pointers

// 'action' indicates the status of this in-memory segment, compared to
// what's on disk. It is one of the GIN_SEGMENT_* action codes:
//
// UNMODIFIED  no changes
// DELETE    the segment is to be removed. 'seg' and 'items' are
//       ignored
// INSERT    this is a completely new segment
// REPLACE    this replaces an existing segment with new content
// ADDITEMS    like REPLACE, but no items have been removed, and we track
//       in detail what items have been added to this segment, in
//       'modifieditems'

// The following fields represent the items in this segment. If 'items' is
// not NULL, it contains a palloc'd array of the items in this segment. If
// 'seg' is not NULL, it contains the items in an already-compressed
// format. It can point to an on-disk page (!modified), or a palloc'd
// segment in memory. If both are set, they must represent the same items.

// # of items in 'items', if items != NULL

/**
 * Read TIDs from leaf data page to single uncompressed array. The TIDs are
 * returned in ascending order.
 *
 * advancePast is a hint, indicating that the caller is only interested in
 * TIDs > advancePast. To return all items, use ItemPointerSetMin.
 *
 * Note: This function can still return items smaller than advancePast that
 * are in the same posting list as the items of interest, so the caller must
 * still check all the returned items. But passing it allows this function to
 * skip whole posting lists.
 */
export function GinDataLeafPageGetItems(page: Ptr, nitems: Arr<number>, advancePast: ItemPointerData): ItemPointerData {
  let result: ItemPointerData = null;
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0) {
    let seg: GinPostingList = GinPostingList.from(PageGetContents(page), 8);
    let len: number = PageHeaderData.of(page).pd_lower - 24 - 8;
    const endptr: Ptr = seg.$add(len);
    let next: GinPostingList = null;
    // Skip to the segment containing advancePast+1
    if (ItemPointerIsValid(advancePast)) {
      next = GinPostingList.from(seg, 8 /* bytes */ + alignDown(seg.nbytes + 1, 2));
      while (next.$o < endptr.$o && ginCompareItemPointers(next, advancePast) <= 0) {
        seg = next;
        next = GinPostingList.from(seg, 8 /* bytes */ + alignDown(seg.nbytes + 1, 2));
      }
      len = endptr.$o - seg.$o;
    }
    if (len > 0) {
      result = ginPostingListDecodeAllSegments(seg, len | 0, nitems);
    } else {
      result = null;
      nitems[0] = 0;
    }
  } else {
    const tmp: ItemPointerData = dataLeafPageGetUncompressed(page, nitems);
    result = ItemPointerData.palloc(nitems[0] * sizeof(ItemPointerData));
    memcpy(result, tmp, nitems[0] * sizeof(ItemPointerData));
  }
  return result;
}

/** Places all TIDs from leaf data page to bitmap. */
export function GinDataLeafPageGetItemsToTbm(page: Ptr, tbm: TIDBitmap): number {
  let uncompressed: ItemPointerData = null;
  const nitems = [0];
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0) {
    const segment: GinPostingList = GinPostingList.from(PageGetContents(page), 8);
    const len: number = PageHeaderData.of(page).pd_lower - 24 - 8;
    nitems[0] = ginPostingListDecodeAllSegmentsToTbm(segment, len | 0, tbm);
  } else {
    uncompressed = dataLeafPageGetUncompressed(page, nitems);
    if (nitems[0] > 0) {
      tbm_add_tuples(tbm, uncompressed, nitems[0], false);
    }
  }
  return nitems[0];
}

/**
 * Get pointer to the uncompressed array of items on a pre-9.4 format
 * uncompressed leaf page. The number of items in the array is returned in
 * *nitems.
 */
export function dataLeafPageGetUncompressed(page: Ptr, nitems: Arr<number>): ItemPointerData {
  let items: ItemPointerData = null;
  // In the old pre-9.4 page format, the whole page content is used for
  // uncompressed items, and the number of items is stored in 'maxoff'
  items = ItemPointerData.from(PageGetContents(page), 8);
  nitems[0] = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
  return items;
}

/**
 * Check if we should follow the right link to find the item we're searching
 * for.
 *
 * Compares inserting item pointer with the right bound of the current page.
 */
export function dataIsMoveRight(btree: GinBtreeData, page: Ptr): boolean {
  const iptr: ItemPointerData = ItemPointerData.of(PageGetContents(page));
  if (GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff) {
    return false;
  }
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) !== 0) {
    return true;
  }
  return ginCompareItemPointers(btree.itemptr, iptr) > 0;
}

/**
 * Find correct PostingItem in non-leaf page. It is assumed that this is
 * the correct page, and the searched value SHOULD be on the page.
 */
export function dataLocateItem(btree: GinBtreeData, stack: GinBtreeStack): BlockNumber {
  let low: OffsetNumber = 0;
  let high: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let pitem: PostingItem = null;
  let result: number = 0;
  const page: Ptr = BufferGetPage(stack.buffer);
  if (btree.fullScan) {
    stack.off = FirstOffsetNumber;
    stack.predictNumber = Math.imul(stack.predictNumber, GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff) >>> 0;
    return btree.getLeftMostChild(btree, page);
  }
  low = FirstOffsetNumber;
  maxoff = high = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
  high++;
  while (high > low) {
    const mid: OffsetNumber = low + Math.trunc((high - low) / 2) & 0xffff;
    pitem = PostingItem.from(PageGetContents(page), 8 + ((mid - 1) * sizeof(PostingItem)));
    if (mid === maxoff) {
      // Right infinity, page already correctly chosen with a help of
      // dataIsMoveRight
      result = -1;
    } else {
      pitem = PostingItem.from(PageGetContents(page), 8 + ((mid - 1) * sizeof(PostingItem)));
      result = ginCompareItemPointers(btree.itemptr, pitem.key);
    }
    if (result === 0) {
      stack.off = mid;
      return BlockIdGetBlockNumber(pitem);
    } else if (result > 0) {
      low = mid + 1 & 0xffff;
    } else {
      high = mid;
    }
  }
  stack.off = high;
  pitem = PostingItem.from(PageGetContents(page), 8 + ((high - 1) * sizeof(PostingItem)));
  return BlockIdGetBlockNumber(pitem);
}

/** Find link to blkno on non-leaf page, returns offset of PostingItem */
export function dataFindChildPtr(btree: GinBtreeData, page: Ptr, blkno: BlockNumber, storedOff: OffsetNumber): OffsetNumber {
  let i: OffsetNumber = 0;
  let maxoff: OffsetNumber = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
  let pitem: PostingItem = null;
  // if page isn't changed, we return storedOff
  if (storedOff >= FirstOffsetNumber && storedOff <= maxoff) {
    pitem = PostingItem.from(PageGetContents(page), 8 + ((storedOff - 1) * sizeof(PostingItem)));
    if (BlockIdGetBlockNumber(pitem) === blkno) {
      return storedOff;
    }
    // we hope, that needed pointer goes to right. It's true if there
    // wasn't a deletion
    for (i = storedOff + 1 & 0xffff; i <= maxoff; i++) {
      pitem = PostingItem.from(PageGetContents(page), 8 + ((i - 1) * sizeof(PostingItem)));
      if (BlockIdGetBlockNumber(pitem) === blkno) {
        return i;
      }
    }
    maxoff = storedOff - 1 & 0xffff;
  }
  // last chance
  for (i = FirstOffsetNumber; i <= maxoff; i++) {
    pitem = PostingItem.from(PageGetContents(page), 8 + ((i - 1) * sizeof(PostingItem)));
    if (BlockIdGetBlockNumber(pitem) === blkno) {
      return i;
    }
  }
  return InvalidOffsetNumber;
}

/** Return blkno of leftmost child */
export function dataGetLeftMostPage(btree: GinBtreeData, page: Ptr): BlockNumber {
  let pitem: PostingItem = null;
  pitem = PostingItem.from(PageGetContents(page), 8);
  return BlockIdGetBlockNumber(pitem);
}

/** Add PostingItem to a non-leaf page. */
export function GinDataPageAddPostingItem(page: Ptr, data: PostingItem, offset: OffsetNumber): void {
  let maxoff: OffsetNumber = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
  let ptr: Ptr = null;
  if (offset === InvalidOffsetNumber) {
    ptr = PostingItem.from(PageGetContents(page), 8 + ((maxoff + 1 - 1) * sizeof(PostingItem)));
  } else {
    ptr = PostingItem.from(PageGetContents(page), 8 + ((offset - 1) * sizeof(PostingItem)));
    if (offset !== maxoff + 1) {
      memmove(ptr.$add(sizeof(PostingItem)), ptr, (maxoff - offset + 1) * sizeof(PostingItem));
    }
  }
  memcpy(ptr, data, sizeof(PostingItem));
  maxoff++;
  GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = maxoff;
  {
    // Also set pd_lower to the end of the posting items, to follow the
    // "standard" page layout, so that we can squeeze out the unused space
    // from full-page images.
    PageHeaderData.of(page).pd_lower = maxoff * sizeof(PostingItem) + 24 + 8 & 0xffff;
  }
}

/** Delete posting item from non-leaf page */
export function GinPageDeletePostingItem(page: Ptr, offset: OffsetNumber): void {
  let maxoff: OffsetNumber = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
  if (offset !== maxoff) {
    memmove(PostingItem.from(PageGetContents(page), 8 + ((offset - 1) * sizeof(PostingItem))), PostingItem.from(PageGetContents(page), 8 + ((offset + 1 - 1) * sizeof(PostingItem))), sizeof(PostingItem) * (maxoff - offset));
  }
  maxoff = maxoff - 1;
  GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = maxoff;
  {
    PageHeaderData.of(page).pd_lower = maxoff * sizeof(PostingItem) + 24 + 8 & 0xffff;
  }
}

/**
 * Prepare to insert data on a leaf data page.
 *
 * If it will fit, return GPTP_INSERT after doing whatever setup is needed
 * before we enter the insertion critical section.  *ptp_workspace can be
 * set to pass information along to the execPlaceToPage function.
 *
 * If it won't fit, perform a page split and return two temporary page
 * images into *newlpage and *newrpage, with result GPTP_SPLIT.
 *
 * In neither case should the given page buffer be modified here.
 */
export function dataBeginPlaceToPageLeaf(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertdata: any, ptp_workspace: Arr<any>, newlpage: Arr<Ptr>, newrpage: Arr<Ptr>): GinPlaceToPageRC {
  const items: GinBtreeDataLeafInsertData = insertdata;
  const newItems: ItemPointerData = ItemPointerData.at(items.items, items.curitem);
  let maxitems: number = (items.nitem - items.curitem) >>> 0 | 0;
  const page: Ptr = BufferGetPage(buf);
  let i: number = 0;
  let needsplit: boolean = false;
  let append: boolean = false;
  let segsize: number = 0;
  let freespace: number = 0;
  let leaf: disassembledLeaf = null;
  let lastleftinfo: leafSegmentInfo = null;
  let rbound = ItemPointerData.alloc();
  setPlain(rbound, ItemPointerData.of(PageGetContents(page)), 6);
  // Count how many of the new items belong to this page.
  if (!(GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink === 0xffffffff)) {
    for (i = 0; i < maxitems; i++) {
      if (ginCompareItemPointers(ItemPointerData.at(newItems, i), rbound) > 0) {
        // This needs to go to some other location in the tree. (The
        // caller should've chosen the insert location so that at
        // least the first item goes here.)
        break;
      }
    }
    maxitems = i;
  }
  // Disassemble the data on the page
  leaf = disassembleLeaf(page);
  let maxOldItem = ItemPointerData.alloc();
  // Are we appending to the end of the page? IOW, are all the new items
  // larger than any of the existing items.
  if (!dlist_is_empty(leaf.segments)) {
    lastleftinfo = containerOf(dlist_tail_node(leaf.segments), leafSegmentInfo, 0);
    if (lastleftinfo.items === null) {
      lastleftinfo.items = ginPostingListDecode(lastleftinfo.seg, lastleftinfo.nitems$);
    }
    setPlain(maxOldItem, ItemPointerData.at(lastleftinfo.items, lastleftinfo.nitems - 1), 6);
    if (ginCompareItemPointers(newItems, maxOldItem) >= 0) {
      append = true;
    } else {
      append = false;
    }
  } else {
    ItemPointerSet(maxOldItem, 0, 0);
    append = true;
  }
  // If we're appending to the end of the page, we will append as many items
  // as we can fit (after splitting), and stop when the pages becomes full.
  // Otherwise we have to limit the number of new items to insert, because
  // once we start packing we can't just stop when we run out of space,
  // because we must make sure that all the old items still fit.
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0) {
    freespace = PageGetExactFreeSpace(page);
  } else {
    freespace = 0;
  }
  if (append) {
    // Even when appending, trying to append more items than will fit is
    // not completely free, because we will merge the new items and old
    // items into an array below. In the best case, every new item fits in
    // a single byte, and we can use all the free space on the old page as
    // well as the new page. For simplicity, ignore segment overhead etc.
    maxitems = (maxitems < freespace + 8152 ? maxitems : freespace + 8152) | 0;
  } else {
    // Calculate a conservative estimate of how many new items we can fit
    // on the two pages after splitting.
    //
    // We can use any remaining free space on the old page to store full
    // segments, as well as the new page. Each full-sized segment can hold
    // at least MinTuplesPerSegment items
    let nnewsegments: number = 0;
    nnewsegments = Math.trunc(freespace / GinPostingListSegmentMaxSize) | 0;
    nnewsegments = nnewsegments + Math.trunc(GinDataPageMaxDataSize / GinPostingListSegmentMaxSize) | 0;
    maxitems = maxitems < nnewsegments * 63 ? maxitems : nnewsegments * 63;
  }
  // Add the new items to the segment list
  if (!addItemsToLeaf(leaf, newItems, maxitems)) {
    // all items were duplicates, we have nothing to do
    items.curitem = (items.curitem + (maxitems >>> 0)) >>> 0;
    return GPTP_NO_WORK;
  }
  const remaining = ItemPointerData.alloc();
  // Pack the items back to compressed segments, ready for writing to disk.
  needsplit = leafRepackItems(leaf, remaining);
  // Did all the new items fit?
  //
  // If we're appending, it's OK if they didn't. But as a sanity check,
  // verify that all the old items fit.
  if (ItemPointerIsValid(remaining)) {
    if (!append || ItemPointerCompare(maxOldItem, remaining) >= 0) {
      throw elog(21, $c, 580, 'dataBeginPlaceToPageLeaf')("could not split GIN page; all old items didn't fit");
    }
    // Count how many of the new items did fit.
    for (i = 0; i < maxitems; i++) {
      if (ginCompareItemPointers(ItemPointerData.at(newItems, i), remaining) >= 0) {
        break;
      }
    }
    if (i === 0) {
      throw elog(21, $c, 589, 'dataBeginPlaceToPageLeaf')("could not split GIN page; no new items fit");
    }
    maxitems = i;
  }
  if (!needsplit) {
    // Great, all the items fit on a single page.  If needed, prepare data
    // for a WAL record describing the changes we'll make.
    if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
      computeLeafRecompressWALData(leaf);
    }
    // We're ready to enter the critical section, but
    // dataExecPlaceToPageLeaf will need access to the "leaf" data.
    ptp_workspace[0] = leaf;
    if (append) {
      elog(13, $c, 609, 'dataBeginPlaceToPageLeaf')?.("appended %d new items to block %u; %d bytes (%d to go)", maxitems, BufferGetBlockNumber(buf), leaf.lsize, (((items.nitem - items.curitem) >>> 0) - (maxitems >>> 0)) >>> 0);
    } else {
      elog(13, $c, 613, 'dataBeginPlaceToPageLeaf')?.("inserted %d new items to block %u; %d bytes (%d to go)", maxitems, BufferGetBlockNumber(buf), leaf.lsize, (((items.nitem - items.curitem) >>> 0) - (maxitems >>> 0)) >>> 0);
    }
  } else {
    // Have to split.
    //
    // leafRepackItems already divided the segments between the left and
    // the right page. It filled the left page as full as possible, and
    // put the rest to the right page. When building a new index, that's
    // good, because the table is scanned from beginning to end and there
    // won't be any more insertions to the left page during the build.
    // This packs the index as tight as possible. But otherwise, split
    // 50/50, by moving segments from the left page to the right page
    // until they're balanced.
    //
    // As a further heuristic, when appending items to the end of the
    // page, try to make the left page 75% full, on the assumption that
    // subsequent insertions will probably also go to the end. This packs
    // the index somewhat tighter when appending to a table, which is very
    // common.
    if (!btree.isBuild) {
      while (dlist_has_prev(leaf.segments, leaf.lastleft)) {
        lastleftinfo = containerOf(leaf.lastleft, leafSegmentInfo, 0);
        // ignore deleted segments
        if (lastleftinfo.action !== GIN_SEGMENT_DELETE) {
          segsize = 8 /* bytes */ + alignDown(lastleftinfo.seg.nbytes + 1, 2) | 0;
          // Note that we check that the right page doesn't become
          // more full than the left page even when appending. It's
          // possible that we added enough items to make both pages
          // more than 75% full.
          if (leaf.lsize - segsize - (leaf.rsize + segsize) < 0) {
            break;
          }
          if (append) {
            if (leaf.lsize - segsize < 6144) {
              break;
            }
          }
          leaf.lsize -= segsize;
          leaf.rsize += segsize;
        }
        leaf.lastleft = dlist_prev_node(leaf.segments, leaf.lastleft);
      }
    }
    // Fetch the max item in the left page's last segment; it becomes the
    // right bound of the page.
    lastleftinfo = containerOf(leaf.lastleft, leafSegmentInfo, 0);
    if (lastleftinfo.items === null) {
      lastleftinfo.items = ginPostingListDecode(lastleftinfo.seg, lastleftinfo.nitems$);
    }
    let lbound = ItemPointerData.alloc();
    setPlain(lbound, ItemPointerData.at(lastleftinfo.items, lastleftinfo.nitems - 1), 6);
    // Now allocate a couple of temporary page images, and fill them.
    newlpage[0] = palloc(BLCKSZ);
    newrpage[0] = palloc(BLCKSZ);
    dataPlaceToPageLeafSplit(leaf, setPlain(ItemPointerData.alloc(), lbound, 6), setPlain(ItemPointerData.alloc(), rbound, 6), newlpage[0], newrpage[0]);
    if (append) {
      elog(13, $c, 695, 'dataBeginPlaceToPageLeaf')?.("appended %d items to block %u; split %d/%d (%d to go)", maxitems, BufferGetBlockNumber(buf), leaf.lsize, leaf.rsize, (((items.nitem - items.curitem) >>> 0) - (maxitems >>> 0)) >>> 0);
    } else {
      elog(13, $c, 699, 'dataBeginPlaceToPageLeaf')?.("inserted %d items to block %u; split %d/%d (%d to go)", maxitems, BufferGetBlockNumber(buf), leaf.lsize, leaf.rsize, (((items.nitem - items.curitem) >>> 0) - (maxitems >>> 0)) >>> 0);
    }
  }
  items.curitem = (items.curitem + (maxitems >>> 0)) >>> 0;
  return (needsplit ? GPTP_SPLIT : GPTP_INSERT) >>> 0;
}

/**
 * Perform data insertion after beginPlaceToPage has decided it will fit.
 *
 * This is invoked within a critical section, and XLOG record creation (if
 * needed) is already started.  The target buffer is registered in slot 0.
 */
export function dataExecPlaceToPageLeaf(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertdata: any, ptp_workspace: any): void {
  const leaf: disassembledLeaf = ptp_workspace;
  // Apply changes to page
  dataPlaceToPageLeafRecompress(buf, leaf);
  MarkBufferDirty(buf);
  // If needed, register WAL data built by computeLeafRecompressWALData
  if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
    XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
    XLogRegisterBufData(0, leaf.walinfo, leaf.walinfolen >>> 0);
  }
}

/** Vacuum a posting tree leaf page. */
export function ginVacuumPostingTreeLeaf(indexrel: RelationData, buffer: Buffer, gvs: GinVacuumState): void {
  const page: Ptr = BufferGetPage(buffer);
  let leaf: disassembledLeaf = null;
  let removedsomething: boolean = false;
  leaf = disassembleLeaf(page);
  const iter = new dlist_iter();
  // Vacuum each segment.
  for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const seginfo: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
    let oldsegsize: number = 0;
    let cleaned: ItemPointerData = null;
    const ncleaned = [0];
    if (seginfo.items === null) {
      seginfo.items = ginPostingListDecode(seginfo.seg, seginfo.nitems$);
    }
    if (seginfo.seg) {
      oldsegsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
    } else {
      oldsegsize = GinDataPageMaxDataSize;
    }
    cleaned = ginVacuumItemPointers(gvs, seginfo.items, seginfo.nitems, ncleaned);
    pfree(seginfo.items);
    seginfo.items = null;
    seginfo.nitems = 0;
    if (cleaned) {
      if (ncleaned[0] > 0) {
        const npacked = [0];
        seginfo.seg = ginCompressPostingList(cleaned, ncleaned[0], oldsegsize, npacked);
        // Removing an item never increases the size of the segment
        if (npacked[0] !== ncleaned[0]) {
          throw elog(21, $c, 782, 'ginVacuumPostingTreeLeaf')("could not fit vacuumed posting list");
        }
        seginfo.action = GIN_SEGMENT_REPLACE;
      } else {
        seginfo.seg = null;
        seginfo.items = null;
        seginfo.action = GIN_SEGMENT_DELETE;
      }
      seginfo.nitems = ncleaned[0];
      removedsomething = true;
    }
  }
  // If we removed any items, reconstruct the page from the pieces.
  //
  // We don't try to re-encode the segments here, even though some of them
  // might be really small now that we've removed some items from them. It
  // seems like a waste of effort, as there isn't really any benefit from
  // larger segments per se; larger segments only help to pack more items in
  // the same space. We might as well delay doing that until the next
  // insertion, which will need to re-encode at least part of the page
  // anyway.
  //
  // Also note if the page was in uncompressed, pre-9.4 format before, it is
  // now represented as one huge segment that contains all the items. It
  // might make sense to split that, to speed up random access, but we don't
  // bother. You'll have to REINDEX anyway if you want the full gain of the
  // new tighter index format.
  if (removedsomething) {
    let modified: boolean = false;
    // Make sure we have a palloc'd copy of all segments, after the first
    // segment that is modified. (dataPlaceToPageLeafRecompress requires
    // this).
    modified = false;
    for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
      const seginfo: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
      if (seginfo.action !== GIN_SEGMENT_UNMODIFIED) {
        modified = true;
      }
      if (modified && seginfo.action !== GIN_SEGMENT_DELETE) {
        const segsize: number = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
        const tmp: GinPostingList = GinPostingList.palloc(segsize);
        memcpy(tmp, seginfo.seg, segsize);
        seginfo.seg = tmp;
      }
    }
    if (indexrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || indexrel.rd_createSubid === 0 && indexrel.rd_firstRelfilelocatorSubid === 0)) {
      computeLeafRecompressWALData(leaf);
    }
    // Apply changes to page
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    dataPlaceToPageLeafRecompress(buffer, leaf);
    MarkBufferDirty(buffer);
    if (indexrel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || indexrel.rd_createSubid === 0 && indexrel.rd_firstRelfilelocatorSubid === 0)) {
      let recptr: XLogRecPtr = 0;
      XLogBeginInsert();
      XLogRegisterBuffer(0, buffer, REGBUF_STANDARD);
      XLogRegisterBufData(0, leaf.walinfo, leaf.walinfolen >>> 0);
      recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_VACUUM_DATA_LEAF_PAGE);
      PageSetLSN(page, recptr);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  }
}

/**
 * Construct a ginxlogRecompressDataLeaf record representing the changes
 * in *leaf.  (Because this requires a palloc, we have to do it before
 * we enter the critical section that actually updates the page.)
 */
export function computeLeafRecompressWALData(leaf: disassembledLeaf): void {
  let nmodified: number = 0;
  let walbufbegin: Ptr = null;
  let walbufend$: Mem = null, walbufend = 0;
  let segno: number = 0;
  let recompress_xlog: ginxlogRecompressDataLeaf = null;
  const iter = new dlist_iter();
  // Count the modified segments
  for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const seginfo: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
    if (seginfo.action !== GIN_SEGMENT_UNMODIFIED) {
      nmodified++;
    }
  }
  walbufbegin = palloc(ginxlogRecompressDataLeaf.$size + BLCKSZ + nmodified * 2);
  // max size needed to hold the segment data
  // (segno + action) per action
  walbufend$ = memOf(walbufbegin), walbufend = offOf(walbufbegin);
  recompress_xlog = ginxlogRecompressDataLeaf.of(ptrTo(walbufend$, walbufend));
  walbufend += ginxlogRecompressDataLeaf.$size;
  recompress_xlog.nactions = nmodified & 0xffff;
  segno = 0;
  for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const seginfo: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
    let segsize: number = 0;
    let datalen: number = 0;
    let action: number = seginfo.action & 0xff;
    if (action === GIN_SEGMENT_UNMODIFIED) {
      segno++;
      continue;
    }
    if (action !== GIN_SEGMENT_DELETE) {
      segsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
    }
    // If storing the uncompressed list of added item pointers would take
    // more space than storing the compressed segment as is, do that
    // instead.
    if (action === GIN_SEGMENT_ADDITEMS && seginfo.nmodifieditems * sizeof(ItemPointerData) > segsize) {
      action = GIN_SEGMENT_REPLACE;
    }
    walbufend$.u8[walbufend++] = segno & 0xff;
    walbufend$.i8[walbufend++] = toInt8(action);
    switch (action) {
      case GIN_SEGMENT_DELETE:
        datalen = 0;
        break;
      case GIN_SEGMENT_ADDITEMS:
        datalen = seginfo.nmodifieditems * sizeof(ItemPointerData) | 0;
        poke(ptrTo(walbufend$, walbufend), "u16", seginfo.nmodifieditems);
        memcpy(ptrTo(walbufend$, walbufend + 2), seginfo.modifieditems, datalen);
        datalen = datalen + 2 | 0;
        break;
      case GIN_SEGMENT_INSERT:
      case GIN_SEGMENT_REPLACE:
        datalen = alignDown(segsize + 1, 2) | 0;
        memcpy(ptrTo(walbufend$, walbufend), seginfo.seg, segsize);
        break;
      default:
        throw elog(21, $c, 955, 'computeLeafRecompressWALData')("unexpected GIN leaf action %d", action);
    }
    walbufend += datalen;
    if (action !== GIN_SEGMENT_INSERT) {
      segno++;
    }
  }
  // Pass back the constructed info via *leaf
  leaf.walinfo = walbufbegin;
  leaf.walinfolen = walbufend - walbufbegin.$o | 0;
}

/**
 * Assemble a disassembled posting tree leaf page back to a buffer.
 *
 * This just updates the target buffer; WAL stuff is caller's responsibility.
 *
 * NOTE: The segment pointers must not point directly to the same buffer,
 * except for segments that have not been modified and whose preceding
 * segments have not been modified either.
 */
export function dataPlaceToPageLeafRecompress(buf: Buffer, leaf: disassembledLeaf): void {
  let $tmp: Ptr;
  const page: Ptr = BufferGetPage(buf);
  let ptr$: Mem = null, ptr = 0;
  let newsize: number = 0;
  let modified: boolean = false;
  let segsize: number = 0;
  // If the page was in pre-9.4 format before, convert the header, and force
  // all segments to be copied to the page whether they were modified or
  // not.
  if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0)) {
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags |= 128;
    GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff = InvalidOffsetNumber;
    modified = true;
  }
  ptr$ = memOf($tmp = GinPostingList.from(PageGetContents(page), 8)), ptr = offOf($tmp);
  newsize = 0;
  const iter = new dlist_iter();
  for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const seginfo: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
    if (seginfo.action !== GIN_SEGMENT_UNMODIFIED) {
      modified = true;
    }
    if (seginfo.action !== GIN_SEGMENT_DELETE) {
      segsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
      if (modified) {
        memcpy(ptrTo(ptr$, ptr), seginfo.seg, segsize);
      }
      ptr += segsize;
      newsize += segsize;
    }
  }
  {
    PageHeaderData.of(page).pd_lower = newsize + 24 + 8 & 0xffff;
  }
}

/**
 * Like dataPlaceToPageLeafRecompress, but writes the disassembled leaf
 * segments to two pages instead of one.
 *
 * This is different from the non-split cases in that this does not modify
 * the original page directly, but writes to temporary in-memory copies of
 * the new left and right pages.
 */
export function dataPlaceToPageLeafSplit(leaf: disassembledLeaf, lbound: ItemPointerData, rbound: ItemPointerData, lpage: Ptr, rpage: Ptr): void {
  let $tmp: Ptr;
  let ptr$: Mem = null, ptr = 0;
  let segsize: number = 0;
  let lsize: number = 0;
  let rsize: number = 0;
  let node: dlist_node = null;
  let firstright: dlist_node = null;
  let seginfo: leafSegmentInfo = null;
  // Initialize temporary pages to hold the new left and right pages
  GinInitPage(lpage, GIN_DATA | GIN_LEAF | GIN_COMPRESSED, BLCKSZ);
  GinInitPage(rpage, GIN_DATA | GIN_LEAF | GIN_COMPRESSED, BLCKSZ);
  // Copy the segments that go to the left page.
  //
  // XXX: We should skip copying the unmodified part of the left page, like
  // we do when recompressing.
  lsize = 0;
  ptr$ = memOf($tmp = GinPostingList.from(PageGetContents(lpage), 8)), ptr = offOf($tmp);
  firstright = dlist_next_node(leaf.segments, leaf.lastleft);
  for (node = dlist_head_node(leaf.segments); !samePtr(node, firstright); node = dlist_next_node(leaf.segments, node)) {
    seginfo = containerOf(node, leafSegmentInfo, 0);
    if (seginfo.action !== GIN_SEGMENT_DELETE) {
      segsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
      memcpy(ptrTo(ptr$, ptr), seginfo.seg, segsize);
      ptr += segsize;
      lsize += segsize;
    }
  }
  {
    PageHeaderData.of(lpage).pd_lower = lsize + 24 + 8 & 0xffff;
  }
  setPlain(ItemPointerData.of(PageGetContents(lpage)), lbound, 6);
  // Copy the segments that go to the right page
  ptr$ = memOf($tmp = GinPostingList.from(PageGetContents(rpage), 8)), ptr = offOf($tmp);
  rsize = 0;
  for (node = firstright; ; node = dlist_next_node(leaf.segments, node)) {
    seginfo = containerOf(node, leafSegmentInfo, 0);
    if (seginfo.action !== GIN_SEGMENT_DELETE) {
      segsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
      memcpy(ptrTo(ptr$, ptr), seginfo.seg, segsize);
      ptr += segsize;
      rsize += segsize;
    }
    if (!dlist_has_next(leaf.segments, node)) {
      break;
    }
  }
  {
    PageHeaderData.of(rpage).pd_lower = rsize + 24 + 8 & 0xffff;
  }
  setPlain(ItemPointerData.of(PageGetContents(rpage)), rbound, 6);
}

/**
 * Prepare to insert data on an internal data page.
 *
 * If it will fit, return GPTP_INSERT after doing whatever setup is needed
 * before we enter the insertion critical section.  *ptp_workspace can be
 * set to pass information along to the execPlaceToPage function.
 *
 * If it won't fit, perform a page split and return two temporary page
 * images into *newlpage and *newrpage, with result GPTP_SPLIT.
 *
 * In neither case should the given page buffer be modified here.
 *
 * Note: on insertion to an internal node, in addition to inserting the given
 * item, the downlink of the existing item at stack->off will be updated to
 * point to updateblkno.
 */
export function dataBeginPlaceToPageInternal(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertdata: any, updateblkno: BlockNumber, ptp_workspace: Arr<any>, newlpage: Arr<Ptr>, newrpage: Arr<Ptr>): GinPlaceToPageRC {
  const page: Ptr = BufferGetPage(buf);
  // If it doesn't fit, deal with split case
  if (8152 - GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff * sizeof(PostingItem) < sizeof(PostingItem)) {
    dataSplitPageInternal(btree, buf, stack, insertdata, updateblkno, newlpage, newrpage);
    return GPTP_SPLIT;
  }
  // Else, we're ready to proceed with insertion
  return GPTP_INSERT;
}

/**
 * Perform data insertion after beginPlaceToPage has decided it will fit.
 *
 * This is invoked within a critical section, and XLOG record creation (if
 * needed) is already started.  The target buffer is registered in slot 0.
 */
let dataExecPlaceToPageInternal$data: ginxlogInsertDataInternal = ginxlogInsertDataInternal.alloc();

export function dataExecPlaceToPageInternal(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertdata: any, updateblkno: BlockNumber, ptp_workspace: any): void {
  const page: Ptr = BufferGetPage(buf);
  const off: OffsetNumber = stack.off;
  let pitem: PostingItem = null;
  // Update existing downlink to point to next page (on internal page)
  pitem = PostingItem.from(PageGetContents(page), 8 + ((off - 1) * sizeof(PostingItem)));
  BlockIdSet(pitem, updateblkno);
  // Add new item
  pitem = PostingItem.of(insertdata);
  GinDataPageAddPostingItem(page, pitem, off);
  MarkBufferDirty(buf);
  if (btree.index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || btree.index.rd_createSubid === 0 && btree.index.rd_firstRelfilelocatorSubid === 0) && !btree.isBuild) {
    // This must be static, because it has to survive until XLogInsert,
    // and we can't palloc here.  Ugly, but the XLogInsert infrastructure
    // isn't reentrant anyway.
    dataExecPlaceToPageInternal$data.offset = off;
    setPlain(dataExecPlaceToPageInternal$data.newitem, pitem, 10);
    XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
    XLogRegisterBufData(0, dataExecPlaceToPageInternal$data, ginxlogInsertDataInternal.$size);
  }
}

/**
 * Prepare to insert data on a posting-tree data page.
 *
 * If it will fit, return GPTP_INSERT after doing whatever setup is needed
 * before we enter the insertion critical section.  *ptp_workspace can be
 * set to pass information along to the execPlaceToPage function.
 *
 * If it won't fit, perform a page split and return two temporary page
 * images into *newlpage and *newrpage, with result GPTP_SPLIT.
 *
 * In neither case should the given page buffer be modified here.
 *
 * Note: on insertion to an internal node, in addition to inserting the given
 * item, the downlink of the existing item at stack->off will be updated to
 * point to updateblkno.
 *
 * Calls relevant function for internal or leaf page because they are handled
 * very differently.
 */
export function dataBeginPlaceToPage(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertdata: any, updateblkno: BlockNumber, ptp_workspace: Arr<any>, newlpage: Arr<Ptr>, newrpage: Arr<Ptr>): GinPlaceToPageRC {
  const page: Ptr = BufferGetPage(buf);
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
    return dataBeginPlaceToPageLeaf(btree, buf, stack, insertdata, ptp_workspace, newlpage, newrpage);
  } else {
    return dataBeginPlaceToPageInternal(btree, buf, stack, insertdata, updateblkno, ptp_workspace, newlpage, newrpage);
  }
}

/**
 * Perform data insertion after beginPlaceToPage has decided it will fit.
 *
 * This is invoked within a critical section, and XLOG record creation (if
 * needed) is already started.  The target buffer is registered in slot 0.
 *
 * Calls relevant function for internal or leaf page because they are handled
 * very differently.
 */
export function dataExecPlaceToPage(btree: GinBtreeData, buf: Buffer, stack: GinBtreeStack, insertdata: any, updateblkno: BlockNumber, ptp_workspace: any): void {
  const page: Ptr = BufferGetPage(buf);
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
    dataExecPlaceToPageLeaf(btree, buf, stack, insertdata, ptp_workspace);
  } else {
    dataExecPlaceToPageInternal(btree, buf, stack, insertdata, updateblkno, ptp_workspace);
  }
}

/**
 * Split internal page and insert new data.
 *
 * Returns new temp pages to *newlpage and *newrpage.
 * The original buffer is left untouched.
 */
export function dataSplitPageInternal(btree: GinBtreeData, origbuf: Buffer, stack: GinBtreeStack, insertdata: any, updateblkno: BlockNumber, newlpage: Arr<Ptr>, newrpage: Arr<Ptr>): void {
  const oldpage: Ptr = BufferGetPage(origbuf);
  const off: OffsetNumber = stack.off;
  let nitems: number = GinPageOpaqueData.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special))).maxoff;
  let nleftitems: number = 0;
  let nrightitems: number = 0;
  const pageSize: number = PageGetPageSize(oldpage);
  const oldbound = setPlain(ItemPointerData.alloc(), ItemPointerData.of(PageGetContents(oldpage)), 6);
  let bound: ItemPointerData = null;
  let lpage: Ptr = null;
  let rpage: Ptr = null;
  let separator: OffsetNumber = 0;
  lpage = PageGetTempPage(oldpage);
  rpage = PageGetTempPage(oldpage);
  GinInitPage(lpage, GinPageOpaqueData.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special))).flags, pageSize);
  GinInitPage(rpage, GinPageOpaqueData.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special))).flags, pageSize);
  const allitems = PostingItem.array(820);
  // First construct a new list of PostingItems, which includes all the old
  // items, and the new item.
  memcpy(allitems, PostingItem.from(PageGetContents(oldpage), 8), (off - 1) * sizeof(PostingItem));
  setPlain(PostingItem.at(allitems, off - 1), PostingItem.of(insertdata), 10);
  memcpy(PostingItem.at(allitems, off), PostingItem.from(PageGetContents(oldpage), 8 + ((off - 1) * sizeof(PostingItem))), (nitems - (off - 1)) * sizeof(PostingItem));
  nitems++;
  // Update existing downlink to point to next page
  BlockIdSet(PostingItem.at(allitems, off), updateblkno);
  // When creating a new index, fit as many tuples as possible on the left
  // page, on the assumption that the table is scanned from beginning to
  // end. This packs the index as tight as possible.
  if (btree.isBuild && GinPageOpaqueData.of((PageValidateSpecialPointer(oldpage), oldpage.$add(PageHeaderData.of(oldpage).pd_special))).rightlink === 0xffffffff) {
    separator = Math.trunc((8152 - GinPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special))).maxoff * sizeof(PostingItem)) / sizeof(PostingItem)) & 0xffff;
  } else {
    separator = Math.trunc(nitems / 2) & 0xffff;
  }
  nleftitems = separator;
  nrightitems = nitems - separator;
  memcpy(PostingItem.from(PageGetContents(lpage), 8), allitems, nleftitems * sizeof(PostingItem));
  GinPageOpaqueData.of((PageValidateSpecialPointer(lpage), lpage.$add(PageHeaderData.of(lpage).pd_special))).maxoff = nleftitems & 0xffff;
  memcpy(PostingItem.from(PageGetContents(rpage), 8), PostingItem.at(allitems, separator), nrightitems * sizeof(PostingItem));
  GinPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special))).maxoff = nrightitems & 0xffff;
  {
    // Also set pd_lower for both pages, like GinDataPageAddPostingItem does.
    PageHeaderData.of(lpage).pd_lower = nleftitems * sizeof(PostingItem) + 24 + 8 & 0xffff;
  }
  {
    PageHeaderData.of(rpage).pd_lower = nrightitems * sizeof(PostingItem) + 24 + 8 & 0xffff;
  }
  // set up right bound for left page
  bound = ItemPointerData.of(PageGetContents(lpage));
  setPlain(bound, PostingItem.from(PageGetContents(lpage), 8 + ((nleftitems - 1) * sizeof(PostingItem))).key, 6);
  // set up right bound for right page
  setPlain(ItemPointerData.of(PageGetContents(rpage)), oldbound, 6);
  // return temp pages to caller
  newlpage[0] = lpage;
  newrpage[0] = rpage;
}

/** Construct insertion payload for inserting the downlink for given buffer. */
export function dataPrepareDownlink(btree: GinBtreeData, lbuf: Buffer): any {
  const pitem: PostingItem = PostingItem.palloc();
  const lpage: Ptr = BufferGetPage(lbuf);
  BlockIdSet(pitem, BufferGetBlockNumber(lbuf));
  setPlain(pitem.key, ItemPointerData.of(PageGetContents(lpage)), 6);
  return pitem;
}

/**
 * Fills new root by right bound values from child.
 * Also called from ginxlog, should not use btree
 */
export function ginDataFillRoot(btree: GinBtreeData, root: Ptr, lblkno: BlockNumber, lpage: Ptr, rblkno: BlockNumber, rpage: Ptr): void {
  const li = PostingItem.alloc();
  setPlain(li.key, ItemPointerData.of(PageGetContents(lpage)), 6);
  BlockIdSet(li, lblkno);
  GinDataPageAddPostingItem(root, li, InvalidOffsetNumber);
  const ri = PostingItem.alloc();
  setPlain(ri.key, ItemPointerData.of(PageGetContents(rpage)), 6);
  BlockIdSet(ri, rblkno);
  GinDataPageAddPostingItem(root, ri, InvalidOffsetNumber);
}

// Functions to work with disassembled leaf pages

/** Disassemble page into a disassembledLeaf struct. */
export function disassembleLeaf(page: Ptr): disassembledLeaf {
  let leaf: disassembledLeaf = null;
  let seg: GinPostingList = null;
  let segbegin: Ptr = null;
  let segend: Ptr = null;
  leaf = new disassembledLeaf();
  dlist_init(leaf.segments);
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 128) !== 0) {
    // Create a leafSegmentInfo entry for each segment.
    seg = GinPostingList.from(PageGetContents(page), 8);
    segbegin = seg;
    segend = segbegin.$add(PageHeaderData.of(page).pd_lower - 24 - 8);
    while (seg.$o < segend.$o) {
      const seginfo: leafSegmentInfo = new leafSegmentInfo();
      seginfo.action = GIN_SEGMENT_UNMODIFIED;
      seginfo.seg = seg;
      seginfo.items = null;
      seginfo.nitems = 0;
      dlist_push_tail(leaf.segments, seginfo.node);
      seg = GinPostingList.from(seg, 8 /* bytes */ + alignDown(seg.nbytes + 1, 2));
    }
    leaf.oldformat = false;
  } else {
    // A pre-9.4 format uncompressed page is represented by a single
    // segment, with an array of items.  The corner case is uncompressed
    // page containing no items, which is represented as no segments.
    let uncompressed: ItemPointerData = null;
    const nuncompressed = [0];
    let seginfo: leafSegmentInfo = null;
    uncompressed = dataLeafPageGetUncompressed(page, nuncompressed);
    if (nuncompressed[0] > 0) {
      seginfo = new leafSegmentInfo();
      seginfo.action = GIN_SEGMENT_REPLACE;
      seginfo.seg = null;
      seginfo.items = ItemPointerData.palloc(nuncompressed[0] * sizeof(ItemPointerData));
      memcpy(seginfo.items, uncompressed, nuncompressed[0] * sizeof(ItemPointerData));
      seginfo.nitems = nuncompressed[0];
      dlist_push_tail(leaf.segments, seginfo.node);
    }
    leaf.oldformat = true;
  }
  return leaf;
}

/**
 * Distribute newItems to the segments.
 *
 * Any segments that acquire new items are decoded, and the new items are
 * merged with the old items.
 *
 * Returns true if any new items were added. False means they were all
 * duplicates of existing items on the page.
 */
export function addItemsToLeaf(leaf: disassembledLeaf, newItems: ItemPointerData, nNewItems: number): boolean {
  let nextnew: ItemPointerData = newItems;
  let newleft: number = nNewItems;
  let modified: boolean = false;
  let newseg: leafSegmentInfo = null;
  // If the page is completely empty, just construct one new segment to hold
  // all the new items.
  if (dlist_is_empty(leaf.segments)) {
    newseg = new leafSegmentInfo();
    newseg.seg = null;
    newseg.items = newItems;
    newseg.nitems = nNewItems;
    newseg.action = GIN_SEGMENT_INSERT;
    dlist_push_tail(leaf.segments, newseg.node);
    return true;
  }
  const iter = new dlist_iter();
  for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const cur: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
    let nthis: number = 0;
    let tmpitems: ItemPointerData = null;
    const ntmpitems = [0];
    // How many of the new items fall into this segment?
    if (!dlist_has_next(leaf.segments, iter.cur)) {
      nthis = newleft;
    } else {
      let next: leafSegmentInfo = null;
      next = containerOf(dlist_next_node(leaf.segments, iter.cur), leafSegmentInfo, 0);
      let next_first = ItemPointerData.alloc();
      if (next.items) {
        setPlain(next_first, next.items, 6);
      } else {
        setPlain(next_first, next.seg, 6);
      }
      nthis = 0;
      while (nthis < newleft && ginCompareItemPointers(ItemPointerData.at(nextnew, nthis), next_first) < 0) {
        nthis++;
      }
    }
    if (nthis === 0) {
      continue;
    }
    // Merge the new items with the existing items.
    if (cur.items === null) {
      cur.items = ginPostingListDecode(cur.seg, cur.nitems$);
    }
    // Fast path for the important special case that we're appending to
    // the end of the page: don't let the last segment on the page grow
    // larger than the target, create a new segment before that happens.
    if (!dlist_has_next(leaf.segments, iter.cur) && ginCompareItemPointers(ItemPointerData.at(cur.items, cur.nitems - 1), nextnew) < 0 && cur.seg !== null && 8 /* bytes */ + alignDown(cur.seg.nbytes + 1, 2) >= GinPostingListSegmentTargetSize) {
      newseg = new leafSegmentInfo();
      newseg.seg = null;
      newseg.items = nextnew;
      newseg.nitems = nthis;
      newseg.action = GIN_SEGMENT_INSERT;
      dlist_push_tail(leaf.segments, newseg.node);
      modified = true;
      break;
    }
    tmpitems = ginMergeItemPointers(cur.items, cur.nitems >>> 0, nextnew, nthis >>> 0, ntmpitems);
    if (ntmpitems[0] !== cur.nitems) {
      // If there are no duplicates, track the added items so that we
      // can emit a compact ADDITEMS WAL record later on. (it doesn't
      // seem worth re-checking which items were duplicates, if there
      // were any)
      if (ntmpitems[0] === nthis + cur.nitems && cur.action === GIN_SEGMENT_UNMODIFIED) {
        cur.action = GIN_SEGMENT_ADDITEMS;
        cur.modifieditems = nextnew;
        cur.nmodifieditems = nthis & 0xffff;
      } else {
        cur.action = GIN_SEGMENT_REPLACE;
      }
      cur.items = tmpitems;
      cur.nitems = ntmpitems[0];
      cur.seg = null;
      modified = true;
    }
    nextnew = ItemPointerData.at(nextnew, nthis);
    newleft -= nthis;
    if (newleft === 0) {
      break;
    }
  }
  return modified;
}

/**
 * Recompresses all segments that have been modified.
 *
 * If not all the items fit on two pages (ie. after split), we store as
 * many items as fit, and set *remaining to the first item that didn't fit.
 * If all items fit, *remaining is set to invalid.
 *
 * Returns true if the page has to be split.
 */
export function leafRepackItems(leaf: disassembledLeaf, remaining: ItemPointerData): boolean {
  let pgused: number = 0;
  let needsplit: boolean = false;
  let segsize: number = 0;
  let nextseg: leafSegmentInfo = null;
  const npacked = [0];
  let modified: boolean = false;
  let cur_node: dlist_node = null;
  let next_node: dlist_node = null;
  ItemPointerSetInvalid(remaining);
  // cannot use dlist_foreach_modify here because we insert adjacent items
  // while iterating.
  for (cur_node = dlist_head_node(leaf.segments); cur_node !== null; cur_node = next_node) {
    const seginfo: leafSegmentInfo = containerOf(cur_node, leafSegmentInfo, 0);
    if (dlist_has_next(leaf.segments, cur_node)) {
      next_node = dlist_next_node(leaf.segments, cur_node);
    } else {
      next_node = null;
    }
    // Compress the posting list, if necessary
    if (seginfo.action !== GIN_SEGMENT_DELETE) {
      if (seginfo.seg === null) {
        if (seginfo.nitems > GinPostingListSegmentMaxSize) {
          npacked[0] = 0; // no chance that it would fit.
        } else {
          seginfo.seg = ginCompressPostingList(seginfo.items, seginfo.nitems, GinPostingListSegmentMaxSize, npacked);
        }
        if (npacked[0] !== seginfo.nitems) {
          // Too large. Compress again to the target size, and
          // create a new segment to represent the remaining items.
          // The new segment is inserted after this one, so it will
          // be processed in the next iteration of this loop.
          if (seginfo.seg) {
            pfree(seginfo.seg);
          }
          seginfo.seg = ginCompressPostingList(seginfo.items, seginfo.nitems, GinPostingListSegmentTargetSize, npacked);
          if (seginfo.action !== GIN_SEGMENT_INSERT) {
            seginfo.action = GIN_SEGMENT_REPLACE;
          }
          nextseg = new leafSegmentInfo();
          nextseg.action = GIN_SEGMENT_INSERT;
          nextseg.seg = null;
          nextseg.items = ItemPointerData.at(seginfo.items, npacked[0]);
          nextseg.nitems = seginfo.nitems - npacked[0];
          next_node = nextseg.node;
          dlist_insert_after(cur_node, next_node);
        }
      }
      // If the segment is very small, merge it with the next segment.
      if (8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) < GinPostingListSegmentMinSize && next_node !== null) {
        const nmerged = [0];
        nextseg = containerOf(next_node, leafSegmentInfo, 0);
        if (seginfo.items === null) {
          seginfo.items = ginPostingListDecode(seginfo.seg, seginfo.nitems$);
        }
        if (nextseg.items === null) {
          nextseg.items = ginPostingListDecode(nextseg.seg, nextseg.nitems$);
        }
        nextseg.items = ginMergeItemPointers(seginfo.items, seginfo.nitems >>> 0, nextseg.items, nextseg.nitems >>> 0, nmerged);
        nextseg.nitems = nmerged[0];
        nextseg.seg = null;
        nextseg.action = GIN_SEGMENT_REPLACE;
        nextseg.modifieditems = null;
        nextseg.nmodifieditems = 0;
        if (seginfo.action === GIN_SEGMENT_INSERT) {
          dlist_delete(cur_node);
          continue;
        } else {
          seginfo.action = GIN_SEGMENT_DELETE;
          seginfo.seg = null;
        }
      }
      seginfo.items = null;
      seginfo.nitems = 0;
    }
    if (seginfo.action === GIN_SEGMENT_DELETE) {
      continue;
    }
    // OK, we now have a compressed version of this segment ready for
    // copying to the page. Did we exceed the size that fits on one page?
    segsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
    if (pgused + segsize > GinDataPageMaxDataSize) {
      if (!needsplit) {
        // switch to right page
        leaf.lastleft = dlist_prev_node(leaf.segments, cur_node);
        needsplit = true;
        leaf.lsize = pgused;
        pgused = 0;
      } else {
        // Filled both pages. The last segment we constructed did not
        // fit.
        setPlain(remaining, seginfo.seg, 6);
        // remove all segments that did not fit from the list.
        while (dlist_has_next(leaf.segments, cur_node)) {
          dlist_delete(dlist_next_node(leaf.segments, cur_node));
        }
        dlist_delete(cur_node);
        break;
      }
    }
    pgused += segsize;
  }
  if (!needsplit) {
    leaf.lsize = pgused;
    leaf.rsize = 0;
  } else {
    leaf.rsize = pgused;
  }
  // Make a palloc'd copy of every segment after the first modified one,
  // because as we start copying items to the original page, we might
  // overwrite an existing segment.
  modified = false;
  const iter = new dlist_iter();
  for (iter.end = leaf.segments, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const seginfo: leafSegmentInfo = containerOf(iter.cur, leafSegmentInfo, 0);
    if (!modified && seginfo.action !== GIN_SEGMENT_UNMODIFIED) {
      modified = true;
    } else if (modified && seginfo.action === GIN_SEGMENT_UNMODIFIED) {
      let tmp: GinPostingList = null;
      segsize = 8 /* bytes */ + alignDown(seginfo.seg.nbytes + 1, 2) | 0;
      tmp = GinPostingList.palloc(segsize);
      memcpy(tmp, seginfo.seg, segsize);
      seginfo.seg = tmp;
    }
  }
  return needsplit;
}

// Functions that are exported to the rest of the GIN code

/**
 * Creates new posting tree containing the given TIDs. Returns the page
 * number of the root of the new posting tree.
 *
 * items[] must be in sorted order with no duplicates.
 */
export function createPostingTree(index: RelationData, items: ItemPointerData, nitems: number, buildStats: GinStatsData, entrybuffer: Buffer): BlockNumber {
  let $tmp: Ptr;
  let blkno: BlockNumber = 0;
  let buffer: Buffer = 0;
  let tmppage: Ptr = null;
  let page: Ptr = null;
  let ptr$: Mem = null, ptr = 0;
  let nrootitems: number = 0;
  let rootsize: number = 0;
  const is_build: boolean = buildStats !== null;
  // Construct the new root page in memory first.
  tmppage = palloc(BLCKSZ);
  GinInitPage(tmppage, GIN_DATA | GIN_LEAF | GIN_COMPRESSED, BLCKSZ);
  GinPageOpaqueData.of((PageValidateSpecialPointer(tmppage), tmppage.$add(PageHeaderData.of(tmppage).pd_special))).rightlink = InvalidBlockNumber;
  // Write as many of the items to the root page as fit. In segments of max
  // GinPostingListSegmentMaxSize bytes each.
  nrootitems = 0;
  rootsize = 0;
  ptr$ = memOf($tmp = GinPostingList.from(PageGetContents(tmppage), 8)), ptr = offOf($tmp);
  while (nrootitems >>> 0 < nitems) {
    let segment: GinPostingList = null;
    const npacked = [0];
    let segsize: number = 0;
    segment = ginCompressPostingList(ItemPointerData.at(items, nrootitems), (nitems - (nrootitems >>> 0)) >>> 0 | 0, GinPostingListSegmentMaxSize, npacked);
    segsize = 8 /* bytes */ + alignDown(segment.nbytes + 1, 2) | 0;
    if (rootsize + segsize > GinDataPageMaxDataSize) {
      break;
    }
    memcpy(ptrTo(ptr$, ptr), segment, segsize);
    ptr += segsize;
    rootsize += segsize;
    nrootitems += npacked[0];
    pfree(segment);
  }
  {
    PageHeaderData.of(tmppage).pd_lower = rootsize + 24 + 8 & 0xffff;
  }
  // All set. Get a new physical page, and copy the in-memory page to it.
  buffer = GinNewBuffer(index);
  page = BufferGetPage(buffer);
  blkno = BufferGetBlockNumber(buffer);
  // Copy any predicate locks from the entry tree leaf (containing posting
  // list) to the posting tree.
  PredicateLockPageSplit(index, BufferGetBlockNumber(entrybuffer), blkno);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  PageRestoreTempPage(tmppage, page);
  MarkBufferDirty(buffer);
  if (index.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || index.rd_createSubid === 0 && index.rd_firstRelfilelocatorSubid === 0) && !is_build) {
    let recptr: XLogRecPtr = 0;
    const data = ginxlogCreatePostingTree.alloc();
    data.size = rootsize >>> 0;
    XLogBeginInsert();
    XLogRegisterData(data, ginxlogCreatePostingTree.$size);
    XLogRegisterData(GinPostingList.from(PageGetContents(page), 8), rootsize >>> 0);
    XLogRegisterBuffer(0, buffer, REGBUF_WILL_INIT);
    recptr = XLogInsert(RM_GIN_ID, XLOG_GIN_CREATE_PTREE);
    PageSetLSN(page, recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  UnlockReleaseBuffer(buffer);
  // During index build, count the newly-added data page
  if (buildStats) {
    buildStats.nDataPages = (buildStats.nDataPages + 1) >>> 0;
  }
  elog(13, $c, 1865, 'createPostingTree')?.("created GIN posting tree with %d items", nrootitems);
  // Add any remaining TIDs to the newly-created posting tree.
  if (nitems > nrootitems >>> 0) {
    ginInsertItemPointers(index, blkno, ItemPointerData.at(items, nrootitems), (nitems - (nrootitems >>> 0)) >>> 0, buildStats);
  }
  return blkno;
}

export function ginPrepareDataScan(btree: GinBtreeData, index: RelationData, rootBlkno: BlockNumber): void {
  btree.$zero();
  btree.index = index;
  btree.rootBlkno = rootBlkno;
  btree.findChildPage = dataLocateItem;
  btree.getLeftMostChild = dataGetLeftMostPage;
  btree.isMoveRight = dataIsMoveRight;
  btree.findItem = null;
  btree.findChildPtr = dataFindChildPtr;
  btree.beginPlaceToPage = dataBeginPlaceToPage;
  btree.execPlaceToPage = dataExecPlaceToPage;
  btree.fillRoot = ginDataFillRoot;
  btree.prepareDownlink = dataPrepareDownlink;
  btree.isData = true;
  btree.fullScan = false;
  btree.isBuild = false;
}

/** Inserts array of item pointers, may execute several tree scan (very rare) */
export function ginInsertItemPointers(index: RelationData, rootBlkno: BlockNumber, items: ItemPointerData, nitem: number, buildStats: GinStatsData): void {
  let stack: GinBtreeStack = null;
  const btree = new GinBtreeData();
  ginPrepareDataScan(btree, index, rootBlkno);
  btree.isBuild = buildStats !== null;
  const insertdata = new GinBtreeDataLeafInsertData();
  insertdata.items = items;
  insertdata.nitem = nitem;
  insertdata.curitem = 0;
  while (insertdata.curitem < insertdata.nitem) {
    // search for the leaf page where the first item should go to
    setPlain(btree.itemptr, ItemPointerData.at(insertdata.items, insertdata.curitem), 6);
    stack = ginFindLeafPage(btree, false, true);
    ginInsertValue(btree, stack, insertdata, buildStats);
  }
}

/** Starts a new scan on a posting tree. */
export function ginScanBeginPostingTree(btree: GinBtreeData, index: RelationData, rootBlkno: BlockNumber): GinBtreeStack {
  let stack: GinBtreeStack = null;
  ginPrepareDataScan(btree, index, rootBlkno);
  btree.fullScan = true;
  stack = ginFindLeafPage(btree, true, false);
  return stack;
}
