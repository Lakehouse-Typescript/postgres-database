// verify_gin.c
//   Verifies the integrity of GIN indexes based on invariants.
//
//
// GIN index verification checks a number of invariants:
//
// - consistency: Paths in GIN graph have to contain consistent keys: tuples
//   on parent pages consistently include tuples from children pages.
//
// - graph invariants: Each internal page must have at least one downlink, and
//   can reference either only leaf pages or only internal pages.
//
//
// Copyright (c) 2016-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/amcheck/verify_gin.c
import { CopyIndexTuple } from '../../backend/access/common/indextuple.ts';
import { GinDataLeafPageGetItems } from '../../backend/access/gin/gindatapage.ts';
import { ginPostingListDecode } from '../../backend/access/gin/ginpostinglist.ts';
import { gintuple_get_attrnum, gintuple_get_key, initGinState } from '../../backend/access/gin/ginutil.ts';
import { BufferGetBlockNumber, ReadBufferExtended, UnlockReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { GetAccessStrategy } from '../../backend/storage/buffer/freelist.ts';
import { ItemPointerCompare, ItemPointerEquals } from '../../backend/storage/page/itemptr.ts';
import { errcode, errdetail_internal, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { CurrentMemoryContext, MemoryContextDelete } from '../../backend/utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GIN_SHARE, GinState } from '../../include/access/gin_private.ts';
import { ginCompareAttEntries } from '../../include/access/gin_private.inline.ts';
import { GIN_ROOT_BLKNO, GinPageOpaqueData, GinPostingList, PostingItem } from '../../include/access/ginblock.ts';
import { IndexTupleData, MaxIndexTuplesPerPage } from '../../include/access/itup.ts';
import { IndexTupleSize } from '../../include/access/itup.inline.ts';
import { GIN_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record } from '../../include/fmgr.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { BlockIdGetBlockNumber } from '../../include/storage/block.inline.ts';
import { BAS_BULKREAD, RBM_NORMAL } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../include/storage/itemid.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumber, ItemPointerGetOffsetNumberNoCheck, ItemPointerIsValid, ItemPointerSet, ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { AccessShareLock } from '../../include/storage/lockdefs.ts';
import { FirstOffsetNumber, InvalidOffsetNumber } from '../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, byteBox, copyAs, elemAt, memset, newBytes, setPlain, sizeof, struct } from '../../runtime/c.ts';
import { DatumGetObjectId } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { amcheck_lock_relation_and_check } from './verify_common.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { GinNullCategory } from '../../include/access/ginblock.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { LocationIndex } from '../../include/storage/bufpage.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** GinScanItem represents one item of depth-first scan of the index. */
export class GinScanItem extends Struct {
  depth: number = 0;
  parenttup: IndexTupleData = null;
  parentblk: BlockNumber = 0;
  blkno: BlockNumber = 0;
  next: GinScanItem = null;
  $copy(s: any): void { this.depth = s.depth; this.parenttup = s.parenttup; this.parentblk = s.parentblk; this.blkno = s.blkno; this.next = s.next; }
  $clear(): void { this.depth = 0; this.parenttup = null; this.parentblk = 0; this.blkno = 0; this.next = null; }
  static at(p: GinScanItem, i: number): GinScanItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["depth", 0, "i32", 0], ["parenttup", 8, "ptr", 0], ["parentblk", 16, "u32", 0], ["blkno", 20, "u32", 0], ["next", 24, "ptr", 0]];
}

/** GinPostingTreeScanItem represents one item of a depth-first posting tree scan. */
export class GinPostingTreeScanItem extends Struct {
  depth: number = 0;
  parentkey: ItemPointerData = ItemPointerData.alloc();
  parentblk: BlockNumber = 0;
  blkno: BlockNumber = 0;
  next: GinPostingTreeScanItem = null;
  $copy(s: any): void { this.depth = s.depth; this.parentkey.$set(s.parentkey); this.parentblk = s.parentblk; this.blkno = s.blkno; this.next = s.next; }
  $clear(): void { this.depth = 0; memset(this.parentkey, 0, ItemPointerData.$size); this.parentblk = 0; this.blkno = 0; this.next = null; }
  static at(p: GinPostingTreeScanItem, i: number): GinPostingTreeScanItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["depth", 0, "i32", 0], ["parentkey", 4, "mem", 0, () => ItemPointerData], ["parentblk", 12, "u32", 0], ["blkno", 16, "u32", 0], ["next", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'verify_gin.c';

// GinScanItem represents one item of depth-first scan of the index.

/** GinPostingTreeScanItem represents one item of a depth-first posting tree scan. */
let pg_finfo_gin_index_check$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_gin_index_check(): Pg_finfo_record {
  return pg_finfo_gin_index_check$my_finfo;
}

/**
 * gin_index_check(index regclass)
 *
 * Verify integrity of GIN index.
 *
 * Acquires AccessShareLock on heap & index relations.
 */
export function gin_index_check(fcinfo: FunctionCallInfoBaseData): Datum {
  const indrelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  amcheck_lock_relation_and_check(indrelid, GIN_AM_OID, gin_check_parent_keys_consistency, AccessShareLock, null);
  return 0;
}

/**
 * Read item pointers from leaf entry tuple.
 *
 * Returns a palloc'd array of ItemPointers. The number of items is returned
 * in *nitems.
 */
export function ginReadTupleWithoutState(itup: IndexTupleData, nitems: Arr<number>): ItemPointerData {
  const ptr: any = itup.$add(ItemPointerGetBlockNumberNoCheck(itup) & 2147483647);
  const nipd: number = ItemPointerGetOffsetNumberNoCheck(itup);
  let ipd: ItemPointerData = null;
  const ndecoded = [0];
  if ((ItemPointerGetBlockNumberNoCheck(itup) & 2147483648) >>> 0 !== 0) {
    if (nipd > 0) {
      ipd = ginPostingListDecode(GinPostingList.of(ptr), ndecoded);
      if (nipd !== ndecoded[0]) {
        throw elog(21, $c, 112, 'ginReadTupleWithoutState')("number of items mismatch in GIN entry tuple, %d in tuple header, %d decoded", nipd, ndecoded[0]);
      }
    } else {
      ipd = ItemPointerData.palloc(0);
    }
  } else {
    ipd = ItemPointerData.palloc(sizeof(ItemPointerData) * nipd);
    copyAs(ipd, "mem", ptr, "any", sizeof(ItemPointerData) * nipd);
  }
  nitems[0] = nipd;
  return ipd;
}

/**
 * Scans through a posting tree (given by the root), and verifies that the keys
 * on a child keys are consistent with the parent.
 *
 * Allocates a separate memory context and scans through posting tree graph.
 */
export function gin_check_posting_tree_parent_keys_consistency(rel: RelationData, posting_tree_root: BlockNumber): void {
  const strategy: BufferAccessStrategyData = GetAccessStrategy(BAS_BULKREAD);
  let stack: GinPostingTreeScanItem = null;
  let mctx: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let leafdepth: number = 0;
  mctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("posting tree check context"), 0, 8192, 8388608);
  oldcontext = MemoryContextSwitchTo(mctx);
  // We don't know the height of the tree yet, but as soon as we encounter a
  // leaf page, we will set 'leafdepth' to its depth.
  leafdepth = -1;
  // Start the scan at the root page
  stack = new GinPostingTreeScanItem();
  stack.depth = 0;
  ItemPointerSetInvalid(stack.parentkey);
  stack.parentblk = InvalidBlockNumber;
  stack.blkno = posting_tree_root;
  elog(12, $c, 161, 'gin_check_posting_tree_parent_keys_consistency')?.("processing posting tree at blk %u", posting_tree_root);
  while (stack) {
    let stack_next: GinPostingTreeScanItem = null;
    let buffer: Buffer = 0;
    let page: Ptr = null;
    let i: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    let rightlink: BlockNumber = 0;
    CHECK_FOR_INTERRUPTS();
    buffer = ReadBufferExtended(rel, MAIN_FORKNUM, stack.blkno, RBM_NORMAL, strategy);
    LockBuffer(buffer, GIN_SHARE);
    page = BufferGetPage(buffer);
    // Check that the tree has the same height in all branches
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      const nlist = [0];
      let list: ItemPointerData = null;
      const minItem = ItemPointerData.alloc();
      ItemPointerSet(minItem, 0, 0);
      elog(14, $c, 191, 'gin_check_posting_tree_parent_keys_consistency')?.("page blk: %u, type leaf", stack.blkno);
      if (leafdepth === -1) {
        leafdepth = stack.depth;
      } else if (stack.depth !== leafdepth) {
        throw ereport(21, $c, 196, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": internal pages traversal encountered leaf page unexpectedly on block %u", rel.rd_rel.relname.data, stack.blkno));
      }
      list = GinDataLeafPageGetItems(page, nlist, setPlain(ItemPointerData.alloc(), minItem, 6));
      const tidrange_buf = newBytes(1024);
      if (nlist[0] > 0) {
        pg_snprintf(tidrange_buf, 1024, "%d tids (%u, %u) - (%u, %u)", nlist[0], ItemPointerGetBlockNumberNoCheck(list), ItemPointerGetOffsetNumberNoCheck(list), ItemPointerGetBlockNumberNoCheck(ItemPointerData.at(list, nlist[0] - 1)), ItemPointerGetOffsetNumberNoCheck(ItemPointerData.at(list, nlist[0] - 1)));
      } else {
        pg_snprintf(tidrange_buf, 1024, "0 tids");
      }
      if (stack.parentblk !== InvalidBlockNumber) {
        elog(12, $c, 214, 'gin_check_posting_tree_parent_keys_consistency')?.("blk %u: parent %u highkey (%u, %u), %s", stack.blkno, stack.parentblk, ItemPointerGetBlockNumberNoCheck(stack.parentkey), ItemPointerGetOffsetNumberNoCheck(stack.parentkey), tidrange_buf);
      } else {
        elog(12, $c, 221, 'gin_check_posting_tree_parent_keys_consistency')?.("blk %u: root leaf, %s", stack.blkno, tidrange_buf);
      }
      if (stack.parentblk !== InvalidBlockNumber && ItemPointerGetOffsetNumberNoCheck(stack.parentkey) !== InvalidOffsetNumber && nlist[0] > 0 && ItemPointerCompare(stack.parentkey, ItemPointerData.at(list, nlist[0] - 1)) < 0) {
        throw ereport(21, $c, 228, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": tid exceeds parent's high key in postingTree leaf on block %u", rel.rd_rel.relname.data, stack.blkno));
      }
    } else {
      let pd_lower: LocationIndex = 0;
      let lowersize: number = 0;
      // Check that tuples in each page are properly ordered and
      // consistent with parent high key
      maxoff = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).maxoff;
      rightlink = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
      elog(14, $c, 246, 'gin_check_posting_tree_parent_keys_consistency')?.("page blk: %u, type data, maxoff %d", stack.blkno, maxoff);
      if (stack.parentblk !== InvalidBlockNumber) {
        elog(12, $c, 249, 'gin_check_posting_tree_parent_keys_consistency')?.("blk %u: internal posting tree page with %u items, parent %u highkey (%u, %u)", stack.blkno, maxoff, stack.parentblk, ItemPointerGetBlockNumberNoCheck(stack.parentkey), ItemPointerGetOffsetNumberNoCheck(stack.parentkey));
      } else {
        elog(12, $c, 254, 'gin_check_posting_tree_parent_keys_consistency')?.("blk %u: root internal posting tree page with %u items", stack.blkno, maxoff);
      }
      // A GIN posting tree internal page stores PostingItems in the
      // 'lower' part of the page. The 'upper' part is unused. The
      // number of elements is stored in the opaque area (maxoff). Make
      // sure the size of the 'lower' part agrees with 'maxoff'
      //
      // We didn't set pd_lower until PostgreSQL version 9.4, so if this
      // check fails, it could also be because the index was
      // binary-upgraded from an earlier version. That was a long time
      // ago, though, so let's warn if it doesn't match.
      pd_lower = PageHeaderData.of(page).pd_lower;
      lowersize = pd_lower - 24 | 0;
      if (Math.trunc((lowersize - 8) / sizeof(PostingItem)) !== maxoff) {
        throw ereport(21, $c, 271, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\" has unexpected pd_lower %u in posting tree block %u with maxoff %u)", rel.rd_rel.relname.data, pd_lower, stack.blkno, maxoff));
      }
      let bound = ItemPointerData.alloc();
      // Before the PostingItems, there's one ItemPointerData in the
      // 'lower' part that stores the page's high key.
      setPlain(bound, ItemPointerData.of(PageGetContents(page)), 6);
      // Gin page right bound has a sane value only when not a highkey
      // on the rightmost page (at a given level). For the rightmost
      // page does not store the highkey explicitly, and the value is
      // infinity.
      if (ItemPointerIsValid(stack.parentkey) && rightlink !== InvalidBlockNumber && !ItemPointerEquals(stack.parentkey, bound)) {
        throw ereport(21, $c, 291, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": posting tree page's high key (%u, %u) doesn't match the downlink on block %u (parent blk %u, key (%u, %u))", rel.rd_rel.relname.data, ItemPointerGetBlockNumberNoCheck(bound), ItemPointerGetOffsetNumberNoCheck(bound), stack.blkno, stack.parentblk, ItemPointerGetBlockNumberNoCheck(stack.parentkey), ItemPointerGetOffsetNumberNoCheck(stack.parentkey)));
      }
      for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
        let ptr: GinPostingTreeScanItem = null;
        const posting_item: PostingItem = PostingItem.from(PageGetContents(page), 8 + ((i - 1) * sizeof(PostingItem)));
        // ItemPointerGetOffsetNumber expects a valid pointer
        if (!(i === maxoff && rightlink === InvalidBlockNumber)) {
          elog(12, $c, 309, 'gin_check_posting_tree_parent_keys_consistency')?.("key (%u, %u) -> %u", ItemPointerGetBlockNumber(posting_item.key), ItemPointerGetOffsetNumber(posting_item.key), BlockIdGetBlockNumber(posting_item));
        } else {
          elog(12, $c, 314, 'gin_check_posting_tree_parent_keys_consistency')?.("key (%u, %u) -> %u", 0, 0, BlockIdGetBlockNumber(posting_item));
        }
        if (i === maxoff && rightlink === InvalidBlockNumber) {
          // The rightmost item in the tree level has (0, 0) as the
          // key
          if (ItemPointerGetBlockNumberNoCheck(posting_item.key) !== 0 || ItemPointerGetOffsetNumberNoCheck(posting_item.key) !== 0) {
            throw ereport(21, $c, 325, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": rightmost posting tree page (blk %u) has unexpected last key (%u, %u)", rel.rd_rel.relname.data, stack.blkno, ItemPointerGetBlockNumberNoCheck(posting_item.key), ItemPointerGetOffsetNumberNoCheck(posting_item.key)));
          }
        } else if (i !== FirstOffsetNumber) {
          const previous_posting_item: PostingItem = PostingItem.from(PageGetContents(page), 8 + ((i - 1 - 1) * sizeof(PostingItem)));
          if (ItemPointerCompare(posting_item.key, previous_posting_item.key) < 0) {
            throw ereport(21, $c, 338, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\" has wrong tuple order in posting tree, block %u, offset %u", rel.rd_rel.relname.data, stack.blkno, i));
          }
        }
        // Check if this tuple is consistent with the downlink in the
        // parent.
        if (i === maxoff && ItemPointerIsValid(stack.parentkey) && ItemPointerCompare(stack.parentkey, posting_item.key) < 0) {
          throw ereport(21, $c, 350, 'gin_check_posting_tree_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": posting item exceeds parent's high key in postingTree internal page on block %u offset %u", rel.rd_rel.relname.data, stack.blkno, i));
        }
        // This is an internal page, recurse into the child.
        ptr = new GinPostingTreeScanItem();
        ptr.depth = stack.depth + 1;
        // The rightmost parent key is always invalid item pointer.
        // Its value is 'Infinity' and not explicitly stored.
        setPlain(ptr.parentkey, posting_item.key, 6);
        ptr.parentblk = stack.blkno;
        ptr.blkno = BlockIdGetBlockNumber(posting_item);
        ptr.next = stack.next;
        stack.next = ptr;
      }
    }
    UnlockReleaseBuffer(buffer);
    // Step to next item in the queue
    stack_next = stack.next;
    pfree(stack);
    stack = stack_next;
  }
  MemoryContextSwitchTo(oldcontext);
  MemoryContextDelete(mctx);
}

/**
 * Main entry point for GIN checks.
 *
 * Allocates memory context and scans through the whole GIN graph.
 */
export function gin_check_parent_keys_consistency(rel: RelationData, heaprel: RelationData, callback_state: any, readonly: boolean): void {
  const strategy: BufferAccessStrategyData = GetAccessStrategy(BAS_BULKREAD);
  let stack: GinScanItem = null;
  let mctx: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let leafdepth: number = 0;
  mctx = AllocSetContextCreateInternal(CurrentMemoryContext, $("amcheck consistency check context"), 0, 8192, 8388608);
  oldcontext = MemoryContextSwitchTo(mctx);
  const state_ = new GinState();
  initGinState(state_, rel);
  // We don't know the height of the tree yet, but as soon as we encounter a
  // leaf page, we will set 'leafdepth' to its depth.
  leafdepth = -1;
  // Start the scan at the root page
  stack = new GinScanItem();
  stack.depth = 0;
  stack.parenttup = null;
  stack.parentblk = InvalidBlockNumber;
  stack.blkno = GIN_ROOT_BLKNO;
  while (stack) {
    let stack_next: GinScanItem = null;
    let buffer: Buffer = 0;
    let page: Ptr = null;
    let i: OffsetNumber = 0;
    let maxoff: OffsetNumber = 0;
    let prev_attnum: OffsetNumber = 0;
    let prev_tuple: IndexTupleData = null;
    let rightlink: BlockNumber = 0;
    CHECK_FOR_INTERRUPTS();
    buffer = ReadBufferExtended(rel, MAIN_FORKNUM, stack.blkno, RBM_NORMAL, strategy);
    LockBuffer(buffer, GIN_SHARE);
    page = BufferGetPage(buffer);
    maxoff = PageGetMaxOffsetNumber(page);
    rightlink = GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).rightlink;
    // Do basic sanity checks on the page headers
    check_index_page(rel, buffer, stack.blkno);
    elog(12, $c, 443, 'gin_check_parent_keys_consistency')?.("processing entry tree page at blk %u, maxoff: %u", stack.blkno, maxoff);
    // It's possible that the page was split since we looked at the
    // parent, so that we didn't missed the downlink of the right sibling
    // when we scanned the parent.  If so, add the right sibling to the
    // stack now.
    if (stack.parenttup !== null) {
      const parent_key_category = byteBox(0);
      const parent_key: Datum = gintuple_get_key(state_, stack.parenttup, parent_key_category);
      const parent_key_attnum: OffsetNumber = gintuple_get_attrnum(state_, stack.parenttup);
      const iid: ItemIdData = PageGetItemIdCareful(rel, stack.blkno, page, maxoff);
      const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
      const page_max_key_attnum: OffsetNumber = gintuple_get_attrnum(state_, idxtuple);
      const page_max_key_category = byteBox(0);
      const page_max_key: Datum = gintuple_get_key(state_, idxtuple, page_max_key_category);
      if (rightlink !== InvalidBlockNumber && ginCompareAttEntries(state_, page_max_key_attnum, page_max_key, page_max_key_category.$m.i8[page_max_key_category.$o], parent_key_attnum, parent_key, parent_key_category.$m.i8[parent_key_category.$o]) < 0) {
        // split page detected, install right link to the stack
        let ptr: GinScanItem = null;
        elog(12, $c, 473, 'gin_check_parent_keys_consistency')?.("split detected for blk: %u, parent blk: %u", stack.blkno, stack.parentblk);
        ptr = new GinScanItem();
        ptr.depth = stack.depth;
        ptr.parenttup = CopyIndexTuple(stack.parenttup);
        ptr.parentblk = stack.parentblk;
        ptr.blkno = rightlink;
        ptr.next = stack.next;
        stack.next = ptr;
      }
    }
    // Check that the tree has the same height in all branches
    if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0) {
      if (leafdepth === -1) {
        leafdepth = stack.depth;
      } else if (stack.depth !== leafdepth) {
        throw ereport(21, $c, 491, 'gin_check_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": internal pages traversal encountered leaf page unexpectedly on block %u", rel.rd_rel.relname.data, stack.blkno));
      }
    }
    // Check that tuples in each page are properly ordered and consistent
    // with parent high key
    prev_tuple = null;
    prev_attnum = InvalidAttrNumber;
    for (i = FirstOffsetNumber; i <= maxoff; i = 1 + i & 0xffff) {
      const iid: ItemIdData = PageGetItemIdCareful(rel, stack.blkno, page, i);
      const idxtuple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
      const current_attnum: OffsetNumber = gintuple_get_attrnum(state_, idxtuple);
      const current_key_category = byteBox(0);
      let current_key: Datum = 0;
      if (alignDown(iid.lp_len + 7, 8) !== alignDown(IndexTupleSize(idxtuple) + 7, 8)) {
        throw ereport(21, $c, 512, 'gin_check_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\" has inconsistent tuple sizes, block %u, offset %u", rel.rd_rel.relname.data, stack.blkno, i));
      }
      current_key = gintuple_get_key(state_, idxtuple, current_key_category);
      // Compare the entry to the preceding one.
      //
      // Don't check for high key on the rightmost inner page, as this
      // key is not really stored explicitly.
      //
      // The entries may be for different attributes, so make sure to
      // use ginCompareAttEntries for comparison.
      if (i !== FirstOffsetNumber && !(i === maxoff && rightlink === InvalidBlockNumber && !((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0))) {
        let prev_key: Datum = 0;
        const prev_key_category = byteBox(0);
        prev_key = gintuple_get_key(state_, prev_tuple, prev_key_category);
        if (ginCompareAttEntries(state_, prev_attnum, prev_key, prev_key_category.$m.i8[prev_key_category.$o], current_attnum, current_key, current_key_category.$m.i8[current_key_category.$o]) >= 0) {
          throw ereport(21, $c, 538, 'gin_check_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\" has wrong tuple order on entry tree page, block %u, offset %u, rightlink %u", rel.rd_rel.relname.data, stack.blkno, i, rightlink));
        }
      }
      // Check if this tuple is consistent with the downlink in the
      // parent.
      if (stack.parenttup !== null && i === maxoff) {
        const parent_key_category = byteBox(0);
        let parent_key_attnum: OffsetNumber = gintuple_get_attrnum(state_, stack.parenttup);
        let parent_key: Datum = gintuple_get_key(state_, stack.parenttup, parent_key_category);
        if (ginCompareAttEntries(state_, current_attnum, current_key, current_key_category.$m.i8[current_key_category.$o], parent_key_attnum, parent_key, parent_key_category.$m.i8[parent_key_category.$o]) > 0) {
          // There was a discrepancy between parent and child
          // tuples. We need to verify it is not a result of
          // concurrent call of gistplacetopage(). So, lock parent
          // and try to find downlink for current page. It may be
          // missing due to concurrent page split, this is OK.
          pfree(stack.parenttup);
          stack.parenttup = gin_refind_parent(rel, stack.parentblk, stack.blkno, strategy);
          // We found it - make a final check before failing
          if (stack.parenttup === null) {
            elog(18, $c, 574, 'gin_check_parent_keys_consistency')?.("Unable to find parent tuple for block %u on block %u due to concurrent split", stack.blkno, stack.parentblk);
          } else {
            parent_key_attnum = gintuple_get_attrnum(state_, stack.parenttup);
            parent_key = gintuple_get_key(state_, stack.parenttup, parent_key_category);
            // Check if it is properly adjusted. If succeed,
            // proceed to the next key.
            if (ginCompareAttEntries(state_, current_attnum, current_key, current_key_category.$m.i8[current_key_category.$o], parent_key_attnum, parent_key, parent_key_category.$m.i8[parent_key_category.$o]) > 0) {
              throw ereport(21, $c, 590, 'gin_check_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\" has inconsistent records on page %u offset %u", rel.rd_rel.relname.data, stack.blkno, i));
            }
          }
        }
      }
      // If this is an internal page, recurse into the child
      if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
        let ptr: GinScanItem = null;
        ptr = new GinScanItem();
        ptr.depth = stack.depth + 1;
        // last tuple in layer has no high key
        if (i === maxoff && rightlink === InvalidBlockNumber) {
          ptr.parenttup = null;
        } else {
          ptr.parenttup = CopyIndexTuple(idxtuple);
        }
        ptr.parentblk = stack.blkno;
        ptr.blkno = ItemPointerGetBlockNumberNoCheck(idxtuple);
        ptr.next = stack.next;
        stack.next = ptr;
      // If this item is a pointer to a posting tree, recurse into it
      } else if (ItemPointerGetOffsetNumberNoCheck(idxtuple) === 0xffff) {
        const rootPostingTree: BlockNumber = ItemPointerGetBlockNumberNoCheck(idxtuple);
        gin_check_posting_tree_parent_keys_consistency(rel, rootPostingTree);
      } else {
        let ipd: ItemPointerData = null;
        const nipd = [0];
        ipd = ginReadTupleWithoutState(idxtuple, nipd);
        for (let j: number = 0; j < nipd[0]; j++) {
          if (!(ItemPointerGetOffsetNumber(ItemPointerData.at(ipd, j)) !== 0 && ItemPointerGetOffsetNumber(ItemPointerData.at(ipd, j)) <= 2048)) {
            throw ereport(21, $c, 632, 'gin_check_parent_keys_consistency')(errcode(33557032), errmsg("index \"%s\": posting list contains invalid heap pointer on block %u", rel.rd_rel.relname.data, stack.blkno));
          }
        }
        pfree(ipd);
      }
      if (prev_tuple) {
        pfree(prev_tuple);
      }
      prev_tuple = CopyIndexTuple(idxtuple);
      prev_attnum = current_attnum;
    }
    UnlockReleaseBuffer(buffer);
    // Step to next item in the queue
    stack_next = stack.next;
    if (stack.parenttup) {
      pfree(stack.parenttup);
    }
    pfree(stack);
    stack = stack_next;
  }
  MemoryContextSwitchTo(oldcontext);
  MemoryContextDelete(mctx);
}

/** Verify that a freshly-read page looks sane. */
export function check_index_page(rel: RelationData, buffer: Buffer, blockNo: BlockNumber): void {
  const page: Ptr = BufferGetPage(buffer);
  // ReadBuffer verifies that every newly-read page passes
  // PageHeaderIsValid, which means it either contains a reasonably sane
  // page header or is all-zero.  We have to defend against the all-zero
  // case, however.
  if (PageIsNew(page)) {
    throw ereport(21, $c, 676, 'check_index_page')(errcode(33557032), errmsg("index \"%s\" contains unexpected zero page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buffer)), errhint("Please REINDEX it."));
  }
  // Additionally check that the special area looks sane.
  if (PageGetSpecialSize(page) !== 8) {
    throw ereport(21, $c, 687, 'check_index_page')(errcode(33557032), errmsg("index \"%s\" contains corrupted page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buffer)), errhint("Please REINDEX it."));
  }
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 4) !== 0) {
    if (!((GinPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special))).flags & 2) !== 0)) {
      throw ereport(21, $c, 697, 'check_index_page')(errcode(33557032), errmsg("index \"%s\" has deleted internal page %u", rel.rd_rel.relname.data, blockNo));
    }
    if (PageGetMaxOffsetNumber(page) > InvalidOffsetNumber) {
      throw ereport(21, $c, 702, 'check_index_page')(errcode(33557032), errmsg("index \"%s\" has deleted page %u with tuples", rel.rd_rel.relname.data, blockNo));
    }
  } else if (PageGetMaxOffsetNumber(page) > MaxIndexTuplesPerPage) {
    throw ereport(21, $c, 708, 'check_index_page')(errcode(33557032), errmsg("index \"%s\" has page %u with exceeding count of tuples", rel.rd_rel.relname.data, blockNo));
  }
}

/**
 * Try to re-find downlink pointing to 'blkno', in 'parentblkno'.
 *
 * If found, returns a palloc'd copy of the downlink tuple. Otherwise,
 * returns NULL.
 */
export function gin_refind_parent(rel: RelationData, parentblkno: BlockNumber, childblkno: BlockNumber, strategy: BufferAccessStrategyData): IndexTupleData {
  let parentbuf: Buffer = 0;
  let parentpage: Ptr = null;
  let o: OffsetNumber = 0;
  let parent_maxoff: OffsetNumber = 0;
  let result: IndexTupleData = null;
  parentbuf = ReadBufferExtended(rel, MAIN_FORKNUM, parentblkno, RBM_NORMAL, strategy);
  LockBuffer(parentbuf, GIN_SHARE);
  parentpage = BufferGetPage(parentbuf);
  if ((GinPageOpaqueData.of((PageValidateSpecialPointer(parentpage), parentpage.$add(PageHeaderData.of(parentpage).pd_special))).flags & 2) !== 0) {
    UnlockReleaseBuffer(parentbuf);
    return result;
  }
  parent_maxoff = PageGetMaxOffsetNumber(parentpage);
  for (o = FirstOffsetNumber; o <= parent_maxoff; o = 1 + o & 0xffff) {
    const p_iid: ItemIdData = PageGetItemIdCareful(rel, parentblkno, parentpage, o);
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(parentpage, p_iid));
    if (ItemPointerGetBlockNumberNoCheck(itup) === childblkno) {
      // Found it! Make copy and return it
      result = CopyIndexTuple(itup);
      break;
    }
  }
  UnlockReleaseBuffer(parentbuf);
  return result;
}

export function PageGetItemIdCareful(rel: RelationData, block: BlockNumber, page: Ptr, offset: OffsetNumber): ItemIdData {
  const itemid: ItemIdData = PageGetItemId(page, offset);
  if ((itemid.lp_off | 0) + (itemid.lp_len | 0) > BLCKSZ - 8) {
    throw ereport(21, $c, 769, 'PageGetItemIdCareful')(errcode(33557032), errmsg("line pointer points past end of tuple space in index \"%s\"", rel.rd_rel.relname.data), errdetail_internal("Index tid=(%u,%u) lp_off=%u, lp_len=%u lp_flags=%u.", block, offset, itemid.lp_off | 0, itemid.lp_len | 0, itemid.lp_flags | 0));
  }
  // Verify that line pointer isn't LP_REDIRECT or LP_UNUSED or LP_DEAD,
  // since GIN never uses all three.  Verify that line pointer has storage,
  // too.
  if ((itemid.lp_flags | 0) === 2 || !((itemid.lp_flags | 0) !== 0) || (itemid.lp_flags | 0) === 3 || (itemid.lp_len | 0) === 0) {
    throw ereport(21, $c, 785, 'PageGetItemIdCareful')(errcode(33557032), errmsg("invalid line pointer storage in index \"%s\"", rel.rd_rel.relname.data), errdetail_internal("Index tid=(%u,%u) lp_off=%u, lp_len=%u lp_flags=%u.", block, offset, itemid.lp_off | 0, itemid.lp_len | 0, itemid.lp_flags | 0));
  }
  return itemid;
}
