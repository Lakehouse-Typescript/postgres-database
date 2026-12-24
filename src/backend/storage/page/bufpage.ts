// bufpage.c
//   POSTGRES standard buffer page code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/page/bufpage.c
import { DataChecksumsEnabled } from '../../access/transam/xlog.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { MaxHeapTuplesPerPage } from '../../../include/access/htup_details.ts';
import { PGAlignedBlock } from '../../../include/c.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { PAI_IS_HEAP, PAI_OVERWRITE, PD_VALID_FLAG_BITS, PG_PAGE_LAYOUT_VERSION, PIV_IGNORE_CHECKSUM_FAILURE, PIV_LOG_LOG, PIV_LOG_WARNING, PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageClearHasFreeLinePointers, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetPageSize, PageGetSpecialSize, PageHasFreeLinePointers, PageIsEmpty, PageIsNew, PageSetHasFreeLinePointers, PageSetPageSizeAndVersion, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { pg_memory_is_all_zeros } from '../../../include/utils/memutils.inline.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, alignDown, allocator, arrAt, asView, copyAs, elemAt, memcpy, memmove, memset, reserve, reserved, setPlain, toInt16, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import { pg_checksum_page } from '../../../runtime/sys.ts';
import type { Offset } from '../../../include/c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';

/** Tuple defrag support for PageRepairFragmentation and PageIndexMultiDelete */
export class itemIdCompactData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** linp array index */
  get offsetindex(): number { return this.$m.getU16(this.$o); }
  set offsetindex(v: number) { this.$m.setU16(this.$o, v); }
  /** page offset of item data */
  get itemoff(): number { return this.$m.getI16(this.$o + 2); }
  set itemoff(v: number) { this.$m.setI16(this.$o + 2, v); }
  /** MAXALIGN(item data len) */
  get alignedlen(): number { return this.$m.getU16(this.$o + 4); }
  set alignedlen(v: number) { this.$m.setU16(this.$o + 4, v); }
  static of(p: any): itemIdCompactData { return p === null || p.constructor === itemIdCompactData ? p : p.$m !== undefined ? new itemIdCompactData(p.$m, p.$o) : asView(itemIdCompactData, p); }
  static at(p: Ptr, i: number): itemIdCompactData { return new itemIdCompactData(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): itemIdCompactData { return new itemIdCompactData(p.$m, p.$o + n); }
  static alloc(n: number = 6): itemIdCompactData { const o = reserve(n); return new itemIdCompactData(reserved, o); }
  static palloc(n: number = 6): itemIdCompactData { const o = allocator.take(allocator.current(), n); return new itemIdCompactData(reserved, o); }
  static $size = 6;
}

/** For error reports. */
const $c = 'bufpage.c';

// GUC variable
export let ignore_checksum_failure: boolean = false;
export function set_ignore_checksum_failure(v: boolean): boolean { return (ignore_checksum_failure = v); }

// Page support functions

/**
 * PageInit
 *   Initializes the contents of a page.
 *   Note that we don't calculate an initial checksum here; that's not done
 *   until it's time to write.
 */
export function PageInit(page: Ptr, pageSize: number, specialSize: number): void {
  const p: PageHeaderData = PageHeaderData.of(page);
  specialSize = alignDown(specialSize + 7, 8);
  // Make sure all fields of page are zero, as well as unused space
  memset(p, 0, pageSize);
  p.pd_flags = 0;
  p.pd_lower = SizeOfPageHeaderData;
  p.pd_upper = pageSize - specialSize & 0xffff;
  p.pd_special = pageSize - specialSize & 0xffff;
  PageSetPageSizeAndVersion(page, pageSize, PG_PAGE_LAYOUT_VERSION);
  // p->pd_prune_xid = InvalidTransactionId;    done by above MemSet
}

/**
 * PageIsVerified
 *   Check that the page header and checksum (if any) appear valid.
 *
 * This is called when a page has just been read in from disk.  The idea is
 * to cheaply detect trashed pages before we go nuts following bogus line
 * pointers, testing invalid transaction identifiers, etc.
 *
 * It turns out to be necessary to allow zeroed pages here too.  Even though
 * this routine is *not* called when deliberately adding a page to a relation,
 * there are scenarios in which a zeroed page might be found in a table.
 * (Example: a backend extends a relation, then crashes before it can write
 * any WAL entry about the new page.  The kernel will already have the
 * zeroed page in the file, and it will stay that way after restart.)  So we
 * allow zeroed pages here, and are careful that the page access macros
 * treat such a page as empty and without free space.  Eventually, VACUUM
 * will clean up such a page and make it usable.
 *
 * If flag PIV_LOG_WARNING/PIV_LOG_LOG is set, a WARNING/LOG message is logged
 * in the event of a checksum failure.
 *
 * If flag PIV_IGNORE_CHECKSUM_FAILURE is set, checksum failures will cause a
 * message about the failure to be emitted, but will not cause
 * PageIsVerified() to return false.
 *
 * To allow the caller to report statistics about checksum failures,
 * *checksum_failure_p can be passed in. Note that there may be checksum
 * failures even if this function returns true, due to
 * PIV_IGNORE_CHECKSUM_FAILURE.
 */
export function PageIsVerified(page: Ptr, blkno: BlockNumber, flags: number, checksum_failure_p: Arr<boolean>): boolean {
  const p: PageHeaderData = PageHeaderData.of(page);
  let pagebytes: Arr<number> = null;
  let checksum_failure: boolean = false;
  let header_sane: boolean = false;
  let checksum: number = 0;
  if (checksum_failure_p) {
    checksum_failure_p[0] = false;
  }
  // Don't verify page data unless the page passes basic non-zero test
  if (!PageIsNew(page)) {
    if (DataChecksumsEnabled()) {
      checksum = pg_checksum_page(page, blkno);
      if (checksum !== p.pd_checksum) {
        checksum_failure = true;
        if (checksum_failure_p) {
          checksum_failure_p[0] = true;
        }
      }
    }
    // The following checks don't prove the header is correct, only that
    // it looks sane enough to allow into the buffer pool. Later usage of
    // the block can still reveal problems, which is why we offer the
    // checksum option.
    if ((p.pd_flags & ~PD_VALID_FLAG_BITS) === 0 && p.pd_lower <= p.pd_upper && p.pd_upper <= p.pd_special && p.pd_special <= BLCKSZ && p.pd_special === alignDown(p.pd_special + 7, 8)) {
      header_sane = true;
    }
    if (header_sane && !checksum_failure) {
      return true;
    }
  }
  // Check all-zeroes case
  pagebytes = arrAt(page, "un64");
  if (pg_memory_is_all_zeros(typed(pagebytes, "un64"), BLCKSZ)) {
    return true;
  }
  // Throw a WARNING/LOG, as instructed by PIV_LOG_*, if the checksum fails,
  // but only after we've checked for the all-zeroes case.
  if (checksum_failure) {
    if ((flags & (PIV_LOG_WARNING | PIV_LOG_LOG)) !== 0) {
      ereport(flags & 1 ? 19 : 15, $c, 152, 'PageIsVerified')?.(errcode(16779816), flags & 8 ? errmsg("page verification failed, calculated checksum %u but expected %u, buffer will be zeroed", checksum, p.pd_checksum) : errmsg("page verification failed, calculated checksum %u but expected %u", checksum, p.pd_checksum));
    }
    if (header_sane && (flags & PIV_IGNORE_CHECKSUM_FAILURE) !== 0) {
      return true;
    }
  }
  return false;
}

/**
 * PageAddItemExtended
 *
 * Add an item to a page.  Return value is the offset at which it was
 * inserted, or InvalidOffsetNumber if the item is not inserted for any
 * reason.  A WARNING is issued indicating the reason for the refusal.
 *
 * offsetNumber must be either InvalidOffsetNumber to specify finding a
 * free line pointer, or a value between FirstOffsetNumber and one past
 * the last existing item, to specify using that particular line pointer.
 *
 * If offsetNumber is valid and flag PAI_OVERWRITE is set, we just store
 * the item at the specified offsetNumber, which must be either a
 * currently-unused line pointer, or one past the last existing item.
 *
 * If offsetNumber is valid and flag PAI_OVERWRITE is not set, insert
 * the item at the specified offsetNumber, moving existing items later
 * in the array to make room.
 *
 * If offsetNumber is not valid, then assign a slot by finding the first
 * one that is both unused and deallocated.
 *
 * If flag PAI_IS_HEAP is set, we enforce that there can't be more than
 * MaxHeapTuplesPerPage line pointers on the page.
 *
 * !!! EREPORT(ERROR) IS DISALLOWED HERE !!!
 */
export function PageAddItemExtended(page: Ptr, item: any, size: number, offsetNumber: OffsetNumber, flags: number): OffsetNumber {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let alignedSize: number = 0;
  let lower: number = 0;
  let upper: number = 0;
  let itemId: ItemIdData = null;
  let limit: OffsetNumber = 0;
  let needshuffle: boolean = false;
  // Be wary about corrupted page pointers
  if (phdr.pd_lower < SizeOfPageHeaderData || phdr.pd_lower > phdr.pd_upper || phdr.pd_upper > phdr.pd_special || phdr.pd_special > BLCKSZ) {
    throw ereport(24, $c, 217, 'PageAddItemExtended')(errcode(16779816), errmsg("corrupted page pointers: lower = %u, upper = %u, special = %u", phdr.pd_lower, phdr.pd_upper, phdr.pd_special));
  }
  // Select offsetNumber to place the new item at
  limit = 1 + PageGetMaxOffsetNumber(page) & 0xffff;
  // was offsetNumber passed in?
  if (offsetNumber !== 0 && offsetNumber <= 2048) {
    // yes, check it
    if ((flags & PAI_OVERWRITE) !== 0) {
      if (offsetNumber < limit) {
        itemId = PageGetItemId(page, offsetNumber);
        if ((itemId.lp_flags | 0) !== 0 || (itemId.lp_len | 0) !== 0) {
          elog(19, $c, 238, 'PageAddItemExtended')?.("will not overwrite a used ItemId");
          return InvalidOffsetNumber;
        }
      }
    } else {
      if (offsetNumber < limit) {
        needshuffle = true; // need to move existing linp's
      }
    }
  } else {
    // offsetNumber was not passed in, so find a free slot
    // if no free slot, we'll put it at limit (1st open slot)
    if (PageHasFreeLinePointers(page)) {
      // Scan line pointer array to locate a "recyclable" (unused)
      // ItemId.
      //
      // Always use earlier items first.  PageTruncateLinePointerArray
      // can only truncate unused items when they appear as a contiguous
      // group at the end of the line pointer array.
      for (offsetNumber = FirstOffsetNumber; offsetNumber < limit; offsetNumber++) {
        // limit is maxoff+1
        itemId = PageGetItemId(page, offsetNumber);
        // We check for no storage as well, just to be paranoid;
        // unused items should never have storage.  Assert() that the
        // invariant is respected too.
        if (!((itemId.lp_flags | 0) !== 0) && !((itemId.lp_len | 0) !== 0)) {
          break;
        }
      }
      if (offsetNumber >= limit) {
        // the hint is wrong, so reset it
        PageClearHasFreeLinePointers(page);
      }
    } else {
      // don't bother searching if hint says there's no free slot
      offsetNumber = limit;
    }
  }
  // Reject placing items beyond the first unused line pointer
  if (offsetNumber > limit) {
    elog(19, $c, 295, 'PageAddItemExtended')?.("specified item offset is too large");
    return InvalidOffsetNumber;
  }
  // Reject placing items beyond heap boundary, if heap
  if ((flags & PAI_IS_HEAP) !== 0 && offsetNumber > MaxHeapTuplesPerPage) {
    elog(19, $c, 302, 'PageAddItemExtended')?.("can't put more than MaxHeapTuplesPerPage items in a heap page");
    return InvalidOffsetNumber;
  }
  // Compute new lower and upper pointers for page, see if it'll fit.
  //
  // Note: do arithmetic as signed ints, to avoid mistakes if, say,
  // alignedSize > pd_upper.
  if (offsetNumber === limit || needshuffle) {
    lower = phdr.pd_lower + ItemIdData.$size | 0;
  } else {
    lower = phdr.pd_lower;
  }
  alignedSize = alignDown(size + 7, 8);
  upper = phdr.pd_upper - (alignedSize | 0);
  if (lower > upper) {
    return InvalidOffsetNumber;
  }
  // OK to insert the item.  First, shuffle the existing pointers if needed.
  itemId = PageGetItemId(page, offsetNumber);
  if (needshuffle) {
    memmove(ItemIdData.at(itemId, 1), itemId, (limit - offsetNumber) * ItemIdData.$size);
  }
  // set the line pointer
  itemId.lp_flags = 1, itemId.lp_off = upper >>> 0, itemId.lp_len = size >>> 0;
  // Items normally contain no uninitialized bytes.  Core bufpage consumers
  // conform, but this is not a necessary coding rule; a new index AM could
  // opt to depart from it.  However, data type input functions and other
  // C-language functions that synthesize datums should initialize all
  // bytes; datumIsEqual() relies on this.  Testing here, along with the
  // similar check in printtup(), helps to catch such mistakes.
  //
  // Values of the "name" type retrieved via index-only scans may contain
  // uninitialized bytes; see comment in btrescan().  Valgrind will report
  // this as an error, but it is safe to ignore.
  // copy the item's data onto the page
  copyAs(page.$add(upper), "mem", item, "any", size);
  // adjust page header
  phdr.pd_lower = lower & 0xffff;
  phdr.pd_upper = upper & 0xffff;
  return offsetNumber;
}

/**
 * PageGetTempPage
 *   Get a temporary page in local memory for special processing.
 *   The returned page is not initialized at all; caller must do that.
 */
export function PageGetTempPage(page: Ptr): Ptr {
  let pageSize: number = 0;
  let temp: Ptr = null;
  pageSize = PageGetPageSize(page);
  temp = palloc(pageSize);
  return temp;
}

/**
 * PageGetTempPageCopy
 *   Get a temporary page in local memory for special processing.
 *   The page is initialized by copying the contents of the given page.
 */
export function PageGetTempPageCopy(page: Ptr): Ptr {
  let pageSize: number = 0;
  let temp: Ptr = null;
  pageSize = PageGetPageSize(page);
  temp = palloc(pageSize);
  memcpy(temp, page, pageSize);
  return temp;
}

/**
 * PageGetTempPageCopySpecial
 *   Get a temporary page in local memory for special processing.
 *   The page is PageInit'd with the same special-space size as the
 *   given page, and the special space is copied from the given page.
 */
export function PageGetTempPageCopySpecial(page: Ptr): Ptr {
  let pageSize: number = 0;
  let temp: Ptr = null;
  pageSize = PageGetPageSize(page);
  temp = palloc(pageSize);
  PageInit(temp, pageSize, PageGetSpecialSize(page));
  memcpy((PageValidateSpecialPointer(temp), temp.$add(PageHeaderData.of(temp).pd_special)), (PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)), PageGetSpecialSize(page));
  return temp;
}

/**
 * PageRestoreTempPage
 *   Copy temporary page back to permanent page after special processing
 *   and release the temporary page.
 */
export function PageRestoreTempPage(tempPage: Ptr, oldPage: Ptr): void {
  let pageSize: number = 0;
  pageSize = PageGetPageSize(tempPage);
  memcpy(oldPage, tempPage, pageSize);
  pfree(tempPage);
}

// Tuple defrag support for PageRepairFragmentation and PageIndexMultiDelete

// linp array index

// page offset of item data

// MAXALIGN(item data len)

/**
 * After removing or marking some line pointers unused, move the tuples to
 * remove the gaps caused by the removed items and reorder them back into
 * reverse line pointer order in the page.
 *
 * This function can often be fairly hot, so it pays to take some measures to
 * make it as optimal as possible.
 *
 * Callers may pass 'presorted' as true if the 'itemidbase' array is sorted in
 * descending order of itemoff.  When this is true we can just memmove()
 * tuples towards the end of the page.  This is quite a common case as it's
 * the order that tuples are initially inserted into pages.  When we call this
 * function to defragment the tuples in the page then any new line pointers
 * added to the page will keep that presorted order, so hitting this case is
 * still very common for tables that are commonly updated.
 *
 * When the 'itemidbase' array is not presorted then we're unable to just
 * memmove() tuples around freely.  Doing so could cause us to overwrite the
 * memory belonging to a tuple we've not moved yet.  In this case, we copy all
 * the tuples that need to be moved into a temporary buffer.  We can then
 * simply memcpy() out of that temp buffer back into the page at the correct
 * location.  Tuples are copied back into the page in the same order as the
 * 'itemidbase' array, so we end up reordering the tuples back into reverse
 * line pointer order.  This will increase the chances of hitting the
 * presorted case the next time around.
 *
 * Callers must ensure that nitems is > 0
 */
export function compactify_tuples(itemidbase: itemIdCompactData, nitems: number, page: Ptr, presorted: boolean): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let upper: Offset = 0;
  let copy_tail: Offset = 0;
  let copy_head: Offset = 0;
  let itemidptr: itemIdCompactData = null;
  let i: number = 0;
  // Code within will not work correctly if nitems == 0
  if (presorted) {
    // USE_ASSERT_CHECKING
    // 'itemidbase' is already in the optimal order, i.e, lower item
    // pointers have a higher offset.  This allows us to memmove() the
    // tuples up to the end of the page without having to worry about
    // overwriting other tuples that have not been moved yet.
    //
    // There's a good chance that there are tuples already right at the
    // end of the page that we can simply skip over because they're
    // already in the correct location within the page.  We'll do that
    // first...
    upper = phdr.pd_special;
    i = 0;
    do {
      itemidptr = itemIdCompactData.at(itemidbase, i);
      if (upper !== itemidptr.itemoff + itemidptr.alignedlen) {
        break;
      }
      upper -= itemidptr.alignedlen;
      i++;
    } while (i < nitems);
    // Now that we've found the first tuple that needs to be moved, we can
    // do the tuple compactification.  We try and make the least number of
    // memmove() calls and only call memmove() when there's a gap.  When
    // we see a gap we just move all tuples after the gap up until the
    // point of the last move operation.
    copy_tail = copy_head = itemidptr.itemoff + itemidptr.alignedlen;
    for (; i < nitems; i++) {
      let lp: ItemIdData = null;
      itemidptr = itemIdCompactData.at(itemidbase, i);
      lp = PageGetItemId(page, itemidptr.offsetindex + 1 & 0xffff);
      if (copy_head !== itemidptr.itemoff + itemidptr.alignedlen) {
        memmove(page.$add(upper), page.$add(copy_head), copy_tail - copy_head);
        // We've now moved all tuples already seen, but not the
        // current tuple, so we set the copy_tail to the end of this
        // tuple so it can be moved in another iteration of the loop.
        copy_tail = itemidptr.itemoff + itemidptr.alignedlen;
      }
      // shift the target offset down by the length of this tuple
      upper -= itemidptr.alignedlen;
      // point the copy_head to the start of this tuple
      copy_head = itemidptr.itemoff;
      // update the line pointer to reference the new offset
      lp.lp_off = upper >>> 0;
    }
    // move the remaining tuples.
    memmove(page.$add(upper), page.$add(copy_head), copy_tail - copy_head);
  } else {
    const scratch = PGAlignedBlock.alloc();
    const scratchptr: Ptr = scratch.data;
    // Non-presorted case:  The tuples in the itemidbase array may be in
    // any order.  So, in order to move these to the end of the page we
    // must make a temp copy of each tuple that needs to be moved before
    // we copy them back into the page at the new offset.
    //
    // If a large percentage of tuples have been pruned (>75%) then we'll
    // copy these into the temp buffer tuple-by-tuple, otherwise, we'll
    // just do a single memcpy() for all tuples that need to be moved.
    // When so many tuples have been removed there's likely to be a lot of
    // gaps and it's unlikely that many non-movable tuples remain at the
    // end of the page.
    if (nitems < Math.trunc(PageGetMaxOffsetNumber(page) / 4)) {
      i = 0;
      do {
        itemidptr = itemIdCompactData.at(itemidbase, i);
        memcpy(scratchptr.$add(itemidptr.itemoff), page.$add(itemidptr.itemoff), itemidptr.alignedlen);
        i++;
      } while (i < nitems);
      // Set things up for the compactification code below
      i = 0;
      itemidptr = itemidbase;
      upper = phdr.pd_special;
    } else {
      upper = phdr.pd_special;
      // Many tuples are likely to already be in the correct location.
      // There's no need to copy these into the temp buffer.  Instead
      // we'll just skip forward in the itemidbase array to the position
      // that we do need to move tuples from so that the code below just
      // leaves these ones alone.
      i = 0;
      do {
        itemidptr = itemIdCompactData.at(itemidbase, i);
        if (upper !== itemidptr.itemoff + itemidptr.alignedlen) {
          break;
        }
        upper -= itemidptr.alignedlen;
        i++;
      } while (i < nitems);
      // Copy all tuples that need to be moved into the temp buffer
      memcpy(scratchptr.$add(phdr.pd_upper), page.$add(phdr.pd_upper), upper - phdr.pd_upper);
    }
    // Do the tuple compactification.  itemidptr is already pointing to
    // the first tuple that we're going to move.  Here we collapse the
    // memcpy calls for adjacent tuples into a single call.  This is done
    // by delaying the memcpy call until we find a gap that needs to be
    // closed.
    copy_tail = copy_head = itemidptr.itemoff + itemidptr.alignedlen;
    for (; i < nitems; i++) {
      let lp: ItemIdData = null;
      itemidptr = itemIdCompactData.at(itemidbase, i);
      lp = PageGetItemId(page, itemidptr.offsetindex + 1 & 0xffff);
      // copy pending tuples when we detect a gap
      if (copy_head !== itemidptr.itemoff + itemidptr.alignedlen) {
        memcpy(page.$add(upper), scratchptr.$add(copy_head), copy_tail - copy_head);
        // We've now copied all tuples already seen, but not the
        // current tuple, so we set the copy_tail to the end of this
        // tuple.
        copy_tail = itemidptr.itemoff + itemidptr.alignedlen;
      }
      // shift the target offset down by the length of this tuple
      upper -= itemidptr.alignedlen;
      // point the copy_head to the start of this tuple
      copy_head = itemidptr.itemoff;
      // update the line pointer to reference the new offset
      lp.lp_off = upper >>> 0;
    }
    // Copy the remaining chunk
    memcpy(page.$add(upper), scratchptr.$add(copy_head), copy_tail - copy_head);
  }
  phdr.pd_upper = upper & 0xffff;
}

/**
 * PageRepairFragmentation
 *
 * Frees fragmented space on a heap page following pruning.
 *
 * This routine is usable for heap pages only, but see PageIndexMultiDelete.
 *
 * This routine removes unused line pointers from the end of the line pointer
 * array.  This is possible when dead heap-only tuples get removed by pruning,
 * especially when there were HOT chains with several tuples each beforehand.
 *
 * Caller had better have a full cleanup lock on page's buffer.  As a side
 * effect the page's PD_HAS_FREE_LINES hint bit will be set or unset as
 * needed.  Caller might also need to account for a reduction in the length of
 * the line pointer array following array truncation.
 */
export function PageRepairFragmentation(page: Ptr): void {
  const pd_lower: Offset = PageHeaderData.of(page).pd_lower;
  const pd_upper: Offset = PageHeaderData.of(page).pd_upper;
  const pd_special: Offset = PageHeaderData.of(page).pd_special;
  let last_offset: Offset = 0;
  let itemidptr: itemIdCompactData = null;
  let lp: ItemIdData = null;
  let nline: number = 0;
  let nstorage: number = 0;
  let nunused: number = 0;
  let finalusedlp: OffsetNumber = InvalidOffsetNumber;
  let i: number = 0;
  let totallen: number = 0;
  let presorted: boolean = true; // For now
  // It's worth the trouble to be more paranoid here than in most places,
  // because we are about to reshuffle data in (what is usually) a shared
  // disk buffer.  If we aren't careful then corrupted pointers, lengths,
  // etc could cause us to clobber adjacent disk buffers, spreading the data
  // loss further.  So, check everything.
  if (pd_lower < SizeOfPageHeaderData || pd_lower > pd_upper || pd_upper > pd_special || pd_special > BLCKSZ || pd_special !== alignDown(pd_special + 7, 8)) {
    throw ereport(21, $c, 730, 'PageRepairFragmentation')(errcode(16779816), errmsg("corrupted page pointers: lower = %u, upper = %u, special = %u", pd_lower, pd_upper, pd_special));
  }
  // Run through the line pointer array and collect data about live items.
  nline = PageGetMaxOffsetNumber(page);
  const itemidbase = itemIdCompactData.array(291);
  itemidptr = itemidbase;
  nunused = (totallen = 0) | 0;
  last_offset = pd_special;
  for (i = FirstOffsetNumber; i <= nline; i++) {
    lp = PageGetItemId(page, i & 0xffff);
    if ((lp.lp_flags | 0) !== 0) {
      if ((lp.lp_len | 0) !== 0) {
        itemidptr.offsetindex = i - 1 & 0xffff;
        itemidptr.itemoff = toInt16(lp.lp_off);
        if (last_offset > itemidptr.itemoff) {
          last_offset = itemidptr.itemoff;
        } else {
          presorted = false;
        }
        if (itemidptr.itemoff < pd_upper || itemidptr.itemoff >= pd_special) {
          throw ereport(21, $c, 759, 'PageRepairFragmentation')(errcode(16779816), errmsg("corrupted line pointer: %u", itemidptr.itemoff));
        }
        itemidptr.alignedlen = alignDown(lp.lp_len + 7, 8) & 0xffff;
        totallen += itemidptr.alignedlen;
        itemidptr = itemIdCompactData.at(itemidptr, 1);
      }
      finalusedlp = i & 0xffff; // Could be the final non-LP_UNUSED item
    } else {
      // Unused entries should have lp_len = 0, but make sure
      lp.lp_flags = 0, lp.lp_off = 0, lp.lp_len = 0;
      nunused++;
    }
  }
  nstorage = (itemidptr.$o - itemidbase.$o) / 6 | 0;
  if (nstorage === 0) {
    // Page is completely empty, so just reset it quickly
    PageHeaderData.of(page).pd_upper = pd_special & 0xffff;
  } else {
    // Need to compact the page the hard way
    if (totallen > pd_special - pd_lower) {
      throw ereport(21, $c, 789, 'PageRepairFragmentation')(errcode(16779816), errmsg("corrupted item lengths: total %zu, available space %u", totallen, pd_special - pd_lower));
    }
    compactify_tuples(itemidbase, nstorage, page, presorted);
  }
  if (finalusedlp !== nline) {
    // The last line pointer is not the last used line pointer
    const nunusedend: number = nline - finalusedlp;
    // remove trailing unused line pointers from the count
    nunused -= nunusedend;
    // truncate the line pointer array
    PageHeaderData.of(page).pd_lower = PageHeaderData.of(page).pd_lower - ItemIdData.$size * nunusedend & 0xffff;
  }
  // Set hint bit for PageAddItemExtended
  if (nunused > 0) {
    PageSetHasFreeLinePointers(page);
  } else {
    PageClearHasFreeLinePointers(page);
  }
}

/**
 * PageTruncateLinePointerArray
 *
 * Removes unused line pointers at the end of the line pointer array.
 *
 * This routine is usable for heap pages only.  It is called by VACUUM during
 * its second pass over the heap.  We expect at least one LP_UNUSED line
 * pointer on the page (if VACUUM didn't have an LP_DEAD item on the page that
 * it just set to LP_UNUSED then it should not call here).
 *
 * We avoid truncating the line pointer array to 0 items, if necessary by
 * leaving behind a single remaining LP_UNUSED item.  This is a little
 * arbitrary, but it seems like a good idea to avoid leaving a PageIsEmpty()
 * page behind.
 *
 * Caller can have either an exclusive lock or a full cleanup lock on page's
 * buffer.  The page's PD_HAS_FREE_LINES hint bit will be set or unset based
 * on whether or not we leave behind any remaining LP_UNUSED items.
 */
export function PageTruncateLinePointerArray(page: Ptr): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let countdone: boolean = false;
  let sethint: boolean = false;
  let nunusedend: number = 0;
  // Scan line pointer array back-to-front
  for (let i: number = PageGetMaxOffsetNumber(page); i >= FirstOffsetNumber; i--) {
    const lp: ItemIdData = PageGetItemId(page, i & 0xffff);
    if (!countdone && i > FirstOffsetNumber) {
      // Still determining which line pointers from the end of the array
      // will be truncated away.  Either count another line pointer as
      // safe to truncate, or notice that it's not safe to truncate
      // additional line pointers (stop counting line pointers).
      if (!((lp.lp_flags | 0) !== 0)) {
        nunusedend++;
      } else {
        countdone = true;
      }
    } else {
      // Once we've stopped counting we still need to figure out if
      // there are any remaining LP_UNUSED line pointers somewhere more
      // towards the front of the array.
      if (!((lp.lp_flags | 0) !== 0)) {
        // This is an unused line pointer that we won't be truncating
        // away -- so there is at least one.  Set hint on page.
        sethint = true;
        break;
      }
    }
  }
  if (nunusedend > 0) {
    phdr.pd_lower = phdr.pd_lower - ItemIdData.$size * nunusedend & 0xffff;
  } else {
  }
  // Set hint bit for PageAddItemExtended
  if (sethint) {
    PageSetHasFreeLinePointers(page);
  } else {
    PageClearHasFreeLinePointers(page);
  }
}

/**
 * PageGetFreeSpace
 *   Returns the size of the free (allocatable) space on a page,
 *   reduced by the space needed for a new line pointer.
 *
 * Note: this should usually only be used on index pages.  Use
 * PageGetHeapFreeSpace on heap pages.
 */
export function PageGetFreeSpace(page: Ptr): number {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let space: number = 0;
  // Use signed arithmetic here so that we behave sensibly if pd_lower >
  // pd_upper.
  space = phdr.pd_upper - phdr.pd_lower;
  if (space < ItemIdData.$size) {
    return 0;
  }
  space = space - ItemIdData.$size | 0;
  return space;
}

/**
 * PageGetFreeSpaceForMultipleTuples
 *   Returns the size of the free (allocatable) space on a page,
 *   reduced by the space needed for multiple new line pointers.
 *
 * Note: this should usually only be used on index pages.  Use
 * PageGetHeapFreeSpace on heap pages.
 */
export function PageGetFreeSpaceForMultipleTuples(page: Ptr, ntups: number): number {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let space: number = 0;
  // Use signed arithmetic here so that we behave sensibly if pd_lower >
  // pd_upper.
  space = phdr.pd_upper - phdr.pd_lower;
  if (space < (ntups * ItemIdData.$size | 0)) {
    return 0;
  }
  space = space - ntups * ItemIdData.$size | 0;
  return space;
}

/**
 * PageGetExactFreeSpace
 *   Returns the size of the free (allocatable) space on a page,
 *   without any consideration for adding/removing line pointers.
 */
export function PageGetExactFreeSpace(page: Ptr): number {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let space: number = 0;
  // Use signed arithmetic here so that we behave sensibly if pd_lower >
  // pd_upper.
  space = phdr.pd_upper - phdr.pd_lower;
  if (space < 0) {
    return 0;
  }
  return space;
}

/**
 * PageGetHeapFreeSpace
 *   Returns the size of the free (allocatable) space on a page,
 *   reduced by the space needed for a new line pointer.
 *
 * The difference between this and PageGetFreeSpace is that this will return
 * zero if there are already MaxHeapTuplesPerPage line pointers in the page
 * and none are free.  We use this to enforce that no more than
 * MaxHeapTuplesPerPage line pointers are created on a heap page.  (Although
 * no more tuples than that could fit anyway, in the presence of redirected
 * or dead line pointers it'd be possible to have too many line pointers.
 * To avoid breaking code that assumes MaxHeapTuplesPerPage is a hard limit
 * on the number of line pointers, we make this extra check.)
 */
export function PageGetHeapFreeSpace(page: Ptr): number {
  let space: number = 0;
  space = PageGetFreeSpace(page);
  if (space > 0) {
    let offnum: OffsetNumber = 0;
    let nline: OffsetNumber = 0;
    // Are there already MaxHeapTuplesPerPage line pointers in the page?
    nline = PageGetMaxOffsetNumber(page);
    if (nline >= MaxHeapTuplesPerPage) {
      if (PageHasFreeLinePointers(page)) {
        // Since this is just a hint, we must confirm that there is
        // indeed a free line pointer
        for (offnum = FirstOffsetNumber; offnum <= nline; offnum = 1 + offnum & 0xffff) {
          const lp: ItemIdData = PageGetItemId(page, offnum);
          if (!((lp.lp_flags | 0) !== 0)) {
            break;
          }
        }
        if (offnum > nline) {
          // The hint is wrong, but we can't clear it here since we
          // don't have the ability to mark the page dirty.
          space = 0;
        }
      } else {
        // Although the hint might be wrong, PageAddItem will believe
        // it anyway, so we must believe it too.
        space = 0;
      }
    }
  }
  return space;
}

/**
 * PageIndexTupleDelete
 *
 * This routine does the work of removing a tuple from an index page.
 *
 * Unlike heap pages, we compact out the line pointer for the removed tuple.
 */
export function PageIndexTupleDelete(page: Ptr, offnum: OffsetNumber): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let addr: Ptr = null;
  let tup: ItemIdData = null;
  let size: number = 0;
  let offset: number = 0;
  let nbytes: number = 0;
  let offidx: number = 0;
  let nline: number = 0;
  // As with PageRepairFragmentation, paranoia seems justified.
  if (phdr.pd_lower < SizeOfPageHeaderData || phdr.pd_lower > phdr.pd_upper || phdr.pd_upper > phdr.pd_special || phdr.pd_special > BLCKSZ || phdr.pd_special !== alignDown(phdr.pd_special + 7, 8)) {
    throw ereport(21, $c, 1073, 'PageIndexTupleDelete')(errcode(16779816), errmsg("corrupted page pointers: lower = %u, upper = %u, special = %u", phdr.pd_lower, phdr.pd_upper, phdr.pd_special));
  }
  nline = PageGetMaxOffsetNumber(page);
  if (offnum <= 0 || offnum > nline) {
    throw elog(21, $c, 1080, 'PageIndexTupleDelete')("invalid index offnum: %u", offnum);
  }
  // change offset number to offset index
  offidx = offnum - 1;
  tup = PageGetItemId(page, offnum);
  size = tup.lp_len;
  offset = tup.lp_off;
  if (offset < phdr.pd_upper || offset + size > phdr.pd_special || offset !== alignDown(offset + 7, 8)) {
    throw ereport(21, $c, 1092, 'PageIndexTupleDelete')(errcode(16779816), errmsg("corrupted line pointer: offset = %u, size = %zu", offset, size));
  }
  // Amount of space to actually be deleted
  size = alignDown(size + 7, 8);
  // First, we want to get rid of the pd_linp entry for the index tuple. We
  // copy all subsequent linp's back one slot in the array. We don't use
  // PageGetItemId, because we are manipulating the _array_, not individual
  // linp's.
  nbytes = phdr.pd_lower - (ItemIdData.at(phdr.pd_linp, offidx + 1).$o - phdr.$o) | 0;
  if (nbytes > 0) {
    memmove(ItemIdData.at(phdr.pd_linp, offidx), ItemIdData.at(phdr.pd_linp, offidx + 1), nbytes);
  }
  // Now move everything between the old upper bound (beginning of tuple
  // space) and the beginning of the deleted tuple forward, so that space in
  // the middle of the page is left free.  If we've just deleted the tuple
  // at the beginning of tuple space, then there's no need to do the copy.
  // beginning of tuple space
  addr = page.$add(phdr.pd_upper);
  if (offset > phdr.pd_upper) {
    memmove(addr.$add(size), addr, (offset - phdr.pd_upper) >>> 0);
  }
  // adjust free space boundary pointers
  phdr.pd_upper = phdr.pd_upper + size & 0xffff;
  phdr.pd_lower = phdr.pd_lower - ItemIdData.$size & 0xffff;
  // Finally, we need to adjust the linp entries that remain.
  //
  // Anything that used to be before the deleted tuple's data was moved
  // forward by the size of the deleted tuple.
  if (!PageIsEmpty(page)) {
    let i: number = 0;
    nline--; // there's one less than when we started
    for (let dv = page.$m.dv, at = page.$o + 24, end = at + nline * 4; at < end; at += 4) {
      const item = dv.getUint32(at, true);
      if ((item & 32767) <= offset) {
        dv.setUint32(at, item + size, true);
      }
    }
  }
}

/**
 * PageIndexMultiDelete
 *
 * This routine handles the case of deleting multiple tuples from an
 * index page at once.  It is considerably faster than a loop around
 * PageIndexTupleDelete ... however, the caller *must* supply the array
 * of item numbers to be deleted in item number order!
 */
export function PageIndexMultiDelete(page: Ptr, itemnos: Arr<OffsetNumber>, nitems: number): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  const pd_lower: Offset = phdr.pd_lower;
  const pd_upper: Offset = phdr.pd_upper;
  const pd_special: Offset = phdr.pd_special;
  let last_offset: Offset = 0;
  let itemidptr: itemIdCompactData = null;
  let lp: ItemIdData = null;
  let nline: number = 0;
  let nused: number = 0;
  let totallen: number = 0;
  let size: number = 0;
  let offset: number = 0;
  let nextitm: number = 0;
  let offnum: OffsetNumber = 0;
  let presorted: boolean = true; // For now
  // If there aren't very many items to delete, then retail
  // PageIndexTupleDelete is the best way.  Delete the items in reverse
  // order so we don't have to think about adjusting item numbers for
  // previous deletions.
  //
  // TODO: tune the magic number here
  if (nitems <= 2) {
    while (--nitems >= 0) {
      PageIndexTupleDelete(page, itemnos[nitems]);
    }
    return;
  }
  // As with PageRepairFragmentation, paranoia seems justified.
  if (pd_lower < SizeOfPageHeaderData || pd_lower > pd_upper || pd_upper > pd_special || pd_special > BLCKSZ || pd_special !== alignDown(pd_special + 7, 8)) {
    throw ereport(21, $c, 1208, 'PageIndexMultiDelete')(errcode(16779816), errmsg("corrupted page pointers: lower = %u, upper = %u, special = %u", pd_lower, pd_upper, pd_special));
  }
  // Scan the line pointer array and build a list of just the ones we are
  // going to keep.  Notice we do not modify the page yet, since we are
  // still validity-checking.
  nline = PageGetMaxOffsetNumber(page);
  const itemidbase = itemIdCompactData.array(408);
  itemidptr = itemidbase;
  totallen = 0;
  nused = 0;
  nextitm = 0;
  last_offset = pd_special;
  const newitemids = ItemIdData.array(408);
  for (offnum = FirstOffsetNumber; offnum <= nline; offnum = 1 + offnum & 0xffff) {
    lp = PageGetItemId(page, offnum);
    size = lp.lp_len;
    offset = lp.lp_off;
    if (offset < pd_upper >>> 0 || offset + size > pd_special || offset !== alignDown(offset + 7, 8)) {
      throw ereport(21, $c, 1233, 'PageIndexMultiDelete')(errcode(16779816), errmsg("corrupted line pointer: offset = %u, size = %zu", offset, size));
    }
    if (nextitm < nitems && offnum === itemnos[nextitm]) {
      // skip item to be deleted
      nextitm++;
    } else {
      itemidptr.offsetindex = nused & 0xffff; // where it will go
      itemidptr.itemoff = toInt16(offset);
      if (last_offset > itemidptr.itemoff) {
        last_offset = itemidptr.itemoff;
      } else {
        presorted = false;
      }
      itemidptr.alignedlen = alignDown(size + 7, 8) & 0xffff;
      totallen += itemidptr.alignedlen;
      setPlain(ItemIdData.at(newitemids, nused), lp, 4);
      itemidptr = itemIdCompactData.at(itemidptr, 1);
      nused++;
    }
  }
  // this will catch invalid or out-of-order itemnos[]
  if (nextitm !== nitems) {
    throw elog(21, $c, 1263, 'PageIndexMultiDelete')("incorrect index offsets supplied");
  }
  if (totallen > pd_special - pd_lower) {
    throw ereport(21, $c, 1266, 'PageIndexMultiDelete')(errcode(16779816), errmsg("corrupted item lengths: total %zu, available space %u", totallen, pd_special - pd_lower));
  }
  // Looks good. Overwrite the line pointers with the copy, from which we've
  // removed all the unused items.
  memcpy(phdr.pd_linp, newitemids, nused * ItemIdData.$size);
  phdr.pd_lower = SizeOfPageHeaderData + nused * ItemIdData.$size & 0xffff;
  // and compactify the tuple data
  if (nused > 0) {
    compactify_tuples(itemidbase, nused, page, presorted);
  } else {
    phdr.pd_upper = pd_special & 0xffff;
  }
}

/**
 * PageIndexTupleDeleteNoCompact
 *
 * Remove the specified tuple from an index page, but set its line pointer
 * to "unused" instead of compacting it out, except that it can be removed
 * if it's the last line pointer on the page.
 *
 * This is used for index AMs that require that existing TIDs of live tuples
 * remain unchanged, and are willing to allow unused line pointers instead.
 */
export function PageIndexTupleDeleteNoCompact(page: Ptr, offnum: OffsetNumber): void {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let addr: Ptr = null;
  let tup: ItemIdData = null;
  let size: number = 0;
  let offset: number = 0;
  let nline: number = 0;
  // As with PageRepairFragmentation, paranoia seems justified.
  if (phdr.pd_lower < SizeOfPageHeaderData || phdr.pd_lower > phdr.pd_upper || phdr.pd_upper > phdr.pd_special || phdr.pd_special > BLCKSZ || phdr.pd_special !== alignDown(phdr.pd_special + 7, 8)) {
    throw ereport(21, $c, 1314, 'PageIndexTupleDeleteNoCompact')(errcode(16779816), errmsg("corrupted page pointers: lower = %u, upper = %u, special = %u", phdr.pd_lower, phdr.pd_upper, phdr.pd_special));
  }
  nline = PageGetMaxOffsetNumber(page);
  if (offnum <= 0 || offnum > nline) {
    throw elog(21, $c, 1321, 'PageIndexTupleDeleteNoCompact')("invalid index offnum: %u", offnum);
  }
  tup = PageGetItemId(page, offnum);
  size = tup.lp_len;
  offset = tup.lp_off;
  if (offset < phdr.pd_upper || offset + size > phdr.pd_special || offset !== alignDown(offset + 7, 8)) {
    throw ereport(21, $c, 1330, 'PageIndexTupleDeleteNoCompact')(errcode(16779816), errmsg("corrupted line pointer: offset = %u, size = %zu", offset, size));
  }
  // Amount of space to actually be deleted
  size = alignDown(size + 7, 8);
  // Either set the line pointer to "unused", or zap it if it's the last
  // one.  (Note: it's possible that the next-to-last one(s) are already
  // unused, but we do not trouble to try to compact them out if so.)
  if (offnum < nline) {
    tup.lp_flags = 0, tup.lp_off = 0, tup.lp_len = 0;
  } else {
    phdr.pd_lower = phdr.pd_lower - ItemIdData.$size & 0xffff;
    nline--; // there's one less than when we started
  }
  // Now move everything between the old upper bound (beginning of tuple
  // space) and the beginning of the deleted tuple forward, so that space in
  // the middle of the page is left free.  If we've just deleted the tuple
  // at the beginning of tuple space, then there's no need to do the copy.
  // beginning of tuple space
  addr = page.$add(phdr.pd_upper);
  if (offset > phdr.pd_upper) {
    memmove(addr.$add(size), addr, (offset - phdr.pd_upper) >>> 0);
  }
  // adjust free space boundary pointer
  phdr.pd_upper = phdr.pd_upper + size & 0xffff;
  // Finally, we need to adjust the linp entries that remain.
  //
  // Anything that used to be before the deleted tuple's data was moved
  // forward by the size of the deleted tuple.
  if (!PageIsEmpty(page)) {
    let i: number = 0;
    for (let dv = page.$m.dv, at = page.$o + 24, end = at + nline * 4; at < end; at += 4) {
      const item = dv.getUint32(at, true);
      if (item >>> 17 !== 0 && (item & 32767) <= offset) {
        dv.setUint32(at, item + size, true);
      }
    }
  }
}

/**
 * PageIndexTupleOverwrite
 *
 * Replace a specified tuple on an index page.
 *
 * The new tuple is placed exactly where the old one had been, shifting
 * other tuples' data up or down as needed to keep the page compacted.
 * This is better than deleting and reinserting the tuple, because it
 * avoids any data shifting when the tuple size doesn't change; and
 * even when it does, we avoid moving the line pointers around.
 * This could be used by an index AM that doesn't want to unset the
 * LP_DEAD bit when it happens to be set.  It could conceivably also be
 * used by an index AM that cares about the physical order of tuples as
 * well as their logical/ItemId order.
 *
 * If there's insufficient space for the new tuple, return false.  Other
 * errors represent data-corruption problems, so we just elog.
 */
export function PageIndexTupleOverwrite(page: Ptr, offnum: OffsetNumber, newtup: any, newsize: number): boolean {
  const phdr: PageHeaderData = PageHeaderData.of(page);
  let tupid: ItemIdData = null;
  let oldsize: number = 0;
  let offset: number = 0;
  let alignednewsize: number = 0;
  let size_diff: number = 0;
  let itemcount: number = 0;
  // As with PageRepairFragmentation, paranoia seems justified.
  if (phdr.pd_lower < SizeOfPageHeaderData || phdr.pd_lower > phdr.pd_upper || phdr.pd_upper > phdr.pd_special || phdr.pd_special > BLCKSZ || phdr.pd_special !== alignDown(phdr.pd_special + 7, 8)) {
    throw ereport(21, $c, 1426, 'PageIndexTupleOverwrite')(errcode(16779816), errmsg("corrupted page pointers: lower = %u, upper = %u, special = %u", phdr.pd_lower, phdr.pd_upper, phdr.pd_special));
  }
  itemcount = PageGetMaxOffsetNumber(page);
  if (offnum <= 0 || offnum > itemcount) {
    throw elog(21, $c, 1433, 'PageIndexTupleOverwrite')("invalid index offnum: %u", offnum);
  }
  tupid = PageGetItemId(page, offnum);
  oldsize = tupid.lp_len | 0;
  offset = tupid.lp_off;
  if (offset < phdr.pd_upper || (offset + (oldsize >>> 0)) >>> 0 > phdr.pd_special || offset !== alignDown(offset + 7, 8)) {
    throw ereport(21, $c, 1442, 'PageIndexTupleOverwrite')(errcode(16779816), errmsg("corrupted line pointer: offset = %u, size = %d", offset, oldsize));
  }
  // Determine actual change in space requirement, check for page overflow.
  oldsize = alignDown(oldsize + 7, 8) | 0;
  alignednewsize = alignDown(newsize + 7, 8);
  if (alignednewsize > oldsize + (phdr.pd_upper - phdr.pd_lower)) {
    return false;
  }
  // Relocate existing data and update line pointers, unless the new tuple
  // is the same size as the old (after alignment), in which case there's
  // nothing to do.  Notice that what we have to relocate is data before the
  // target tuple, not data after, so it's convenient to express size_diff
  // as the amount by which the tuple's size is decreasing, making it the
  // delta to add to pd_upper and affected line pointers.
  size_diff = oldsize - (alignednewsize | 0);
  if (size_diff !== 0) {
    const addr: Ptr = page.$add(phdr.pd_upper);
    let i: number = 0;
    // relocate all tuple data before the target tuple
    memmove(addr.$add(size_diff), addr, (offset - phdr.pd_upper) >>> 0);
    // adjust free space boundary pointer
    phdr.pd_upper = phdr.pd_upper + size_diff & 0xffff;
    // adjust affected line pointers too
    for (i = FirstOffsetNumber; i <= itemcount; i++) {
      const ii: ItemIdData = PageGetItemId(page, i & 0xffff);
      // Allow items without storage; currently only BRIN needs that
      if ((ii.lp_len | 0) !== 0 && ii.lp_off <= offset) {
        ii.lp_off = (ii.lp_off | 0) + size_diff >>> 0;
      }
    }
  }
  // Update the item's tuple length without changing its lp_flags field
  tupid.lp_off = (offset + (size_diff >>> 0)) >>> 0;
  tupid.lp_len = newsize >>> 0;
  // Copy new tuple data onto page
  copyAs(PageGetItem(page, tupid), "any", newtup, "any", newsize);
  return true;
}

/**
 * Set checksum on a page.
 *
 * If the page is in shared buffers, it needs to be locked in at least
 * share-exclusive mode.
 *
 * If checksums are disabled, or if the page is not initialized, just
 * return. Otherwise compute and set the checksum.
 *
 * In the past this needed to be done on a copy of the page, due to the
 * possibility of e.g., hint bits being set concurrently. However, this is not
 * necessary anymore as hint bits won't be set while IO is going on.
 */
export function PageSetChecksum(page: Ptr, blkno: BlockNumber): void {
  // If we don't need a checksum, just return
  if (PageIsNew(page) || !DataChecksumsEnabled()) {
    return;
  }
  PageHeaderData.of(page).pd_checksum = pg_checksum_page(page, blkno);
}
