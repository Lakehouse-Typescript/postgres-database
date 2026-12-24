// nbtinsert.c
//   Item insertion in Lehman and Yao btrees for Postgres.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtinsert.c
import { CopyIndexTuple, index_deform_tuple } from '../common/indextuple.ts';
import { BuildIndexValueDescription } from '../index/genam.ts';
import { _bt_bottomupdel_pass, _bt_dedup_pass, _bt_swap_posting } from './nbtdedup.ts';
import { _bt_allocbuf, _bt_checkpage, _bt_conditionallockbuf, _bt_delitems_delete_check, _bt_getbuf, _bt_getrootheight, _bt_pageinit, _bt_relandgetbuf, _bt_relbuf, _bt_upgrademetapage } from './nbtpage.ts';
import { _bt_binsrch_insert, _bt_compare, _bt_get_endpoint, _bt_search } from './nbtsearch.ts';
import { _bt_findsplitloc } from './nbtsplitloc.ts';
import { _bt_check_third_page, _bt_mkscankey, _bt_truncate, _bt_vacuum_cycleid } from './nbtutils.ts';
import { table_index_fetch_tuple_check } from '../table/tableam.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogGetFakeLSN, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { BufferBeginSetHintBits, BufferFinishSetHintBits, BufferGetBlockNumber, MarkBufferDirty, ReadBuffer, ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { SpeculativeInsertionWait, XactLockTableWait } from '../../storage/lmgr/lmgr.ts';
import { CheckForSerializableConflictIn, PredicateLockPageSplit } from '../../storage/lmgr/predicate.ts';
import { PageAddItemExtended, PageGetFreeSpace } from '../../storage/page/bufpage.ts';
import { ItemPointerCompare } from '../../storage/page/itemptr.ts';
import { errtableconstraint } from '../../utils/cache/relcache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { SnapshotSelfData } from '../../utils/time/snapmgr.ts';
import { pg_global_prng_state, pg_prng_uint32 } from '../../../common/pg_prng.ts';
import { UNIQUE_CHECK_EXISTING, UNIQUE_CHECK_NO, UNIQUE_CHECK_PARTIAL } from '../../../include/access/genam.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize } from '../../../include/access/itup.inline.ts';
import { BTInsertStateData, BTMetaPageData, BTOptions, BTP_HAS_GARBAGE, BTP_INCOMPLETE_SPLIT, BTP_ROOT, BTP_SPLIT_END, BTPageOpaqueData, BTREE_METAPAGE, BTREE_NOVAC_VERSION, BTStackData, BT_READ, BT_WRITE, MaxTIDsPerBTreePage, P_HIKEY, P_NONE } from '../../../include/access/nbtree.ts';
import { BTreeTupleGetDownLink, BTreeTupleGetNPosting, BTreeTupleGetPostingN, BTreeTupleIsPosting, BTreeTupleSetDownLink, BTreeTupleSetNAtts } from '../../../include/access/nbtree.inline.ts';
import { SizeOfBtreeInsert, SizeOfBtreeNewroot, SizeOfBtreeSplit, XLOG_BTREE_INSERT_LEAF, XLOG_BTREE_INSERT_META, XLOG_BTREE_INSERT_POST, XLOG_BTREE_INSERT_UPPER, XLOG_BTREE_NEWROOT, XLOG_BTREE_SPLIT_L, XLOG_BTREE_SPLIT_R, xl_btree_insert, xl_btree_metadata, xl_btree_newroot, xl_btree_split } from '../../../include/access/nbtxlog.ts';
import { RM_BTREE_ID } from '../../../include/access/rmgr.ts';
import { TM_IndexDelete, TM_IndexDeleteOp, TM_IndexStatus } from '../../../include/access/tableam.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_STANDARD, REGBUF_WILL_INIT } from '../../../include/access/xloginsert.ts';
import { PGAlignedBlock, PG_UINT32_MAX } from '../../../include/c.ts';
import { pg_cmp_u32 } from '../../../include/common/int.inline.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BufferGetPage, BufferGetPageSize, BufferIsValid } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetLSN, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber } from '../../../include/storage/itemptr.inline.ts';
import { XLTW_InsertIndex } from '../../../include/storage/lmgr.ts';
import { InvalidOffsetNumber } from '../../../include/storage/off.ts';
import { RelationGetSmgr } from '../../../include/utils/rel.inline.ts';
import { SNAPSHOT_DIRTY, SnapshotData } from '../../../include/utils/snapshot.ts';
import { $, Arr, Datum, Ptr, alignDown, allocObjs, asArr, lazyObjs, memcpy, memset, newArray, numbers, reallocArr, scalarBox, setPlain, sizeof, toInt16, typed } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { bsearch } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import { testing } from '../../../runtime/testing.ts';
import type { IndexUniqueCheck } from '../../../include/access/genam.ts';
import type { BTScanInsertData } from '../../../include/access/nbtree.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const BTREE_FASTPATH_MIN_LEVEL = 2;

/** For error reports. */
const $c = 'nbtinsert.c';

// Minimum tree height for application of fastpath optimization

/**
 * _bt_doinsert() -- Handle insertion of a single index tuple in the tree.
 *
 *   This routine is called by the public interface routine, btinsert.
 *   By here, itup is filled in, including the TID.
 *
 *   If checkUnique is UNIQUE_CHECK_NO or UNIQUE_CHECK_PARTIAL, this
 *   will allow duplicates.  Otherwise (UNIQUE_CHECK_YES or
 *   UNIQUE_CHECK_EXISTING) it will throw error for a duplicate.
 *   For UNIQUE_CHECK_EXISTING we merely run the duplicate check, and
 *   don't actually insert.
 *
 *   indexUnchanged executor hint indicates if itup is from an
 *   UPDATE that didn't logically change the indexed value, but
 *   must nevertheless have a new entry to point to a successor
 *   version.
 *
 *   The result value is only significant for UNIQUE_CHECK_PARTIAL:
 *   it must be true if the entry is known unique, else false.
 *   (In the current implementation we'll also return true after a
 *   successful UNIQUE_CHECK_YES or UNIQUE_CHECK_EXISTING call, but
 *   that's just a coding artifact.)
 */
export function _bt_doinsert(rel: RelationData, itup: IndexTupleData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, heapRel: RelationData): boolean {
  let is_unique = [false];
  let insertstate: BTInsertStateData;
  let itup_key: BTScanInsertData = null;
  let stack: BTStackData = null;
  let checkingunique: boolean = false;
  is_unique[0] = false;
  insertstate = new BTInsertStateData();
  checkingunique = checkUnique !== UNIQUE_CHECK_NO;
  // we need an insertion scan key to do our search, so build one
  itup_key = _bt_mkscankey(rel, itup);
  if (checkingunique) {
    if (!itup_key.anynullkeys) {
      // No (heapkeyspace) scantid until uniqueness established
      itup_key.scantid = null;
    } else {
      // Scan key for new tuple contains NULL key values.  Bypass
      // checkingunique steps.  They are unnecessary because core code
      // considers NULL unequal to every value, including NULL.
      //
      // This optimization avoids O(N^2) behavior within the
      // _bt_findinsertloc() heapkeyspace path when a unique index has a
      // large number of "duplicates" with NULL key values.
      checkingunique = false;
      // Tuple is unique in the sense that core code cares about
      is_unique[0] = true;
    }
  }
  // Fill in the BTInsertState working area, to track the current page and
  // position within the page to insert on.
  //
  // Note that itemsz is passed down to lower level code that deals with
  // inserting the item.  It must be MAXALIGN()'d.  This ensures that space
  // accounting code consistently considers the alignment overhead that we
  // expect PageAddItem() will add later.  (Actually, index_form_tuple() is
  // already conservative about alignment, but we don't rely on that from
  // this distance.  Besides, preserving the "true" tuple size in index
  // tuple headers for the benefit of nbtsplitloc.c might happen someday.
  // Note that heapam does not MAXALIGN() each heap tuple's lp_len field.)
  insertstate.itup = itup;
  insertstate.itemsz = alignDown(IndexTupleSize(itup) + 7, 8);
  insertstate.itup_key = itup_key;
  insertstate.bounds_valid = false;
  insertstate.buf = InvalidBuffer;
  insertstate.postingoff = 0;
  search$again: for (;;) {
    // Find and lock the leaf page that the tuple should be added to by
    // searching from the root page.  insertstate.buf will hold a buffer that
    // is locked in exclusive mode afterwards.
    stack = _bt_search_insert(rel, heapRel, insertstate);
    // checkingunique inserts are not allowed to go ahead when two tuples with
    // equal key attribute values would be visible to new MVCC snapshots once
    // the xact commits.  Check for conflicts in the locked page/buffer (if
    // needed) here.
    //
    // It might be necessary to check a page to the right in _bt_check_unique,
    // though that should be very rare.  In practice the first page the value
    // could be on (with scantid omitted) is almost always also the only page
    // that a matching tuple might be found on.  This is due to the behavior
    // of _bt_findsplitloc with duplicate tuples -- a group of duplicates can
    // only be allowed to cross a page boundary when there is no candidate
    // leaf page split point that avoids it.  Also, _bt_check_unique can use
    // the leaf page high key to determine that there will be no duplicates on
    // the right sibling without actually visiting it (it uses the high key in
    // cases where the new item happens to belong at the far right of the leaf
    // page).
    //
    // NOTE: obviously, _bt_check_unique can only detect keys that are already
    // in the index; so it cannot defend against concurrent insertions of the
    // same key.  We protect against that by means of holding a write lock on
    // the first page the value could be on, with omitted/-inf value for the
    // implicit heap TID tiebreaker attribute.  Any other would-be inserter of
    // the same key must acquire a write lock on the same page, so only one
    // would-be inserter can be making the check at one time.  Furthermore,
    // once we are past the check we hold write locks continuously until we
    // have performed our insertion, so no later inserter can fail to see our
    // insertion.  (This requires some care in _bt_findinsertloc.)
    //
    // If we must wait for another xact, we release the lock while waiting,
    // and then must perform a new search.
    //
    // For a partial uniqueness check, we don't wait for the other xact. Just
    // let the tuple in and return false for possibly non-unique, or true for
    // definitely unique.
    if (checkingunique) {
      let xwait: TransactionId = 0;
      const speculativeToken = [0];
      xwait = _bt_check_unique(rel, insertstate, heapRel, checkUnique, is_unique, speculativeToken);
      if (xwait !== 0) {
        // Have to wait for the other guy ...
        _bt_relbuf(rel, insertstate.buf);
        insertstate.buf = InvalidBuffer;
        // If it's a speculative insertion, wait for it to finish (ie. to
        // go ahead with the insertion, or kill the tuple).  Otherwise
        // wait for the transaction to finish as usual.
        if (speculativeToken[0]) {
          SpeculativeInsertionWait(xwait, speculativeToken[0]);
        } else {
          XactLockTableWait(xwait, rel, itup, XLTW_InsertIndex);
        }
        // start over...
        if (stack) {
          _bt_freestack(stack);
        }
        continue search$again;
      }
      // Uniqueness is established -- restore heap tid as scantid
      if (itup_key.heapkeyspace) {
        itup_key.scantid = itup;
      }
    }
    if (checkUnique !== UNIQUE_CHECK_EXISTING) {
      let newitemoff: OffsetNumber = 0;
      // The only conflict predicate locking cares about for indexes is when
      // an index tuple insert conflicts with an existing lock.  We don't
      // know the actual page we're going to insert on for sure just yet in
      // checkingunique and !heapkeyspace cases, but it's okay to use the
      // first page the value could be on (with scantid omitted) instead.
      CheckForSerializableConflictIn(rel, null, BufferGetBlockNumber(insertstate.buf));
      // Do the insertion.  Note that insertstate contains cached binary
      // search bounds established within _bt_check_unique when insertion is
      // checkingunique.
      newitemoff = _bt_findinsertloc(rel, insertstate, checkingunique, indexUnchanged, stack, heapRel);
      _bt_insertonpg(rel, heapRel, itup_key, insertstate.buf, InvalidBuffer, stack, itup, insertstate.itemsz, newitemoff, insertstate.postingoff, false);
    } else {
      // just release the buffer
      _bt_relbuf(rel, insertstate.buf);
    }
    // be tidy
    if (stack) {
      _bt_freestack(stack);
    }
    pfree(itup_key);
    return is_unique[0];
  }
}

/**
 * _bt_search_insert() -- _bt_search() wrapper for inserts
 *
 * Search the tree for a particular scankey, or more precisely for the first
 * leaf page it could be on.  Try to make use of the fastpath optimization's
 * rightmost leaf page cache before actually searching the tree from the root
 * page, though.
 *
 * Return value is a stack of parent-page pointers (though see notes about
 * fastpath optimization and page splits below).  insertstate->buf is set to
 * the address of the leaf-page buffer, which is write-locked and pinned in
 * all cases (if necessary by creating a new empty root page for caller).
 *
 * The fastpath optimization avoids most of the work of searching the tree
 * repeatedly when a single backend inserts successive new tuples on the
 * rightmost leaf page of an index.  A backend cache of the rightmost leaf
 * page is maintained within _bt_insertonpg(), and used here.  The cache is
 * invalidated here when an insert of a non-pivot tuple must take place on a
 * non-rightmost leaf page.
 *
 * The optimization helps with indexes on an auto-incremented field.  It also
 * helps with indexes on datetime columns, as well as indexes with lots of
 * NULL values.  (NULLs usually get inserted in the rightmost page for single
 * column indexes, since they usually get treated as coming after everything
 * else in the key space.  Individual NULL tuples will generally be placed on
 * the rightmost leaf page due to the influence of the heap TID column.)
 *
 * Note that we avoid applying the optimization when there is insufficient
 * space on the rightmost page to fit caller's new item.  This is necessary
 * because we'll need to return a real descent stack when a page split is
 * expected (actually, caller can cope with a leaf page split that uses a NULL
 * stack, but that's very slow and so must be avoided).  Note also that the
 * fastpath optimization acquires the lock on the page conditionally as a way
 * of reducing extra contention when there are concurrent insertions into the
 * rightmost page (we give up if we'd have to wait for the lock).  We assume
 * that it isn't useful to apply the optimization when there is contention,
 * since each per-backend cache won't stay valid for long.
 */
export function _bt_search_insert(rel: RelationData, heaprel: RelationData, insertstate: BTInsertStateData): BTStackData {
  if ((rel.rd_smgr !== null ? rel.rd_smgr.smgr_targblock : 0xffffffff) !== InvalidBlockNumber) {
    // Simulate a _bt_getbuf() call with conditional locking
    insertstate.buf = ReadBuffer(rel, rel.rd_smgr !== null ? rel.rd_smgr.smgr_targblock : 0xffffffff);
    if (_bt_conditionallockbuf(rel, insertstate.buf)) {
      let page: Ptr = null;
      let opaque: BTPageOpaqueData = null;
      _bt_checkpage(rel, insertstate.buf);
      page = BufferGetPage(insertstate.buf);
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      // Check if the page is still the rightmost leaf page and has
      // enough free space to accommodate the new tuple.  Also check
      // that the insertion scan key is strictly greater than the first
      // non-pivot tuple on the page.  (Note that we expect itup_key's
      // scantid to be unset when our caller is a checkingunique
      // inserter.)
      if (opaque.btpo_next === 0 && (opaque.btpo_flags & 1) !== 0 && !((opaque.btpo_flags & 20) !== 0) && PageGetFreeSpace(page) > insertstate.itemsz && PageGetMaxOffsetNumber(page) >= P_HIKEY && _bt_compare(rel, insertstate.itup_key, page, P_HIKEY) > 0) {
        // Caller can use the fastpath optimization because cached
        // block is still rightmost leaf page, which can fit caller's
        // new tuple without splitting.  Keep block in local cache for
        // next insert, and have caller use NULL stack.
        //
        // Note that _bt_insert_parent() has an assertion that catches
        // leaf page splits that somehow follow from a fastpath insert
        // (it should only be passed a NULL stack when it must deal
        // with a concurrent root page split, and never because a NULL
        // stack was returned here).
        return null;
      }
      // Page unsuitable for caller, drop lock and pin
      _bt_relbuf(rel, insertstate.buf);
    } else {
      // Lock unavailable, drop pin
      ReleaseBuffer(insertstate.buf);
    }
    // Forget block, since cache doesn't appear to be useful
    RelationGetSmgr(rel).smgr_targblock = 0xffffffff;
  }
  // Cannot use optimization -- descend tree, return proper descent stack
  return _bt_search(rel, heaprel, insertstate.itup_key, insertstate.buf$, BT_WRITE, true);
}

/**
 * _bt_check_unique() -- Check for violation of unique index constraint
 *
 * Returns InvalidTransactionId if there is no conflict, else an xact ID
 * we must wait for to see if it commits a conflicting tuple.   If an actual
 * conflict is detected, no return --- just ereport().  If an xact ID is
 * returned, and the conflicting tuple still has a speculative insertion in
 * progress, *speculativeToken is set to non-zero, and the caller can wait for
 * the verdict on the insertion using SpeculativeInsertionWait().
 *
 * However, if checkUnique == UNIQUE_CHECK_PARTIAL, we always return
 * InvalidTransactionId because we don't want to wait.  In this case we
 * set *is_unique to false if there is a potential conflict, and the
 * core code must redo the uniqueness check later.
 *
 * As a side-effect, sets state in insertstate that can later be used by
 * _bt_findinsertloc() to reuse most of the binary search work we do
 * here.
 *
 * This code treats NULLs as equal, unlike the default semantics for unique
 * indexes.  So do not call here when there are NULL values in scan key and
 * the index uses the default NULLS DISTINCT mode.
 */
export function _bt_check_unique(rel: RelationData, insertstate: BTInsertStateData, heapRel: RelationData, checkUnique: IndexUniqueCheck, is_unique: Arr<boolean>, speculativeToken: Arr<number>): TransactionId {
  const itup: IndexTupleData = insertstate.itup;
  let curitup: IndexTupleData = null;
  let curitemid: ItemIdData = null;
  const itup_key: BTScanInsertData = insertstate.itup_key;
  let offset: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let nbuf: Buffer = InvalidBuffer;
  let found: boolean = false;
  let inposting: boolean = false;
  let prevalldead: boolean = true;
  let curposti: number = 0;
  // Assume unique until we find a duplicate
  is_unique[0] = true;
  const SnapshotDirty = new SnapshotData();
  SnapshotDirty.snapshot_type = SNAPSHOT_DIRTY;
  page = BufferGetPage(insertstate.buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  maxoff = PageGetMaxOffsetNumber(page);
  // Find the first tuple with the same key.
  //
  // This also saves the binary search bounds in insertstate.  We use them
  // in the fastpath below, but also in the _bt_findinsertloc() call later.
  offset = _bt_binsrch_insert(rel, insertstate);
  // Scan over all equal tuples, looking for live conflicts.
  for (;;) {
    // Each iteration of the loop processes one heap TID, not one index
    // tuple.  Current offset number for page isn't usually advanced on
    // iterations that process heap TIDs from posting list tuples.
    //
    // "inposting" state is set when _inside_ a posting list --- not when
    // we're at the start (or end) of a posting list.  We advance curposti
    // at the end of the iteration when inside a posting list tuple.  In
    // general, every loop iteration either advances the page offset or
    // advances curposti --- an iteration that handles the rightmost/max
    // heap TID in a posting list finally advances the page offset (and
    // unsets "inposting").
    //
    // Make sure the offset points to an actual index tuple before trying
    // to examine it...
    if (offset <= maxoff) {
      // Fastpath: In most cases, we can use cached search bounds to
      // limit our consideration to items that are definitely
      // duplicates.  This fastpath doesn't apply when the original page
      // is empty, or when initial offset is past the end of the
      // original page, which may indicate that we need to examine a
      // second or subsequent page.
      //
      // Note that this optimization allows us to avoid calling
      // _bt_compare() directly when there are no duplicates, as long as
      // the offset where the key will go is not at the end of the page.
      if (nbuf === InvalidBuffer && offset === insertstate.stricthigh) {
        break;
      }
      // We can skip items that are already marked killed.
      //
      // In the presence of heavy update activity an index may contain
      // many killed items with the same key; running _bt_compare() on
      // each killed item gets expensive.  Just advance over killed
      // items as quickly as we can.  We only apply _bt_compare() when
      // we get to a non-killed item.  We could reuse the bounds to
      // avoid _bt_compare() calls for known equal tuples, but it
      // doesn't seem worth it.
      if (!inposting) {
        curitemid = PageGetItemId(page, offset);
      }
      if (inposting || !((curitemid.lp_flags | 0) === 3)) {
        const all_dead = [false];
        if (!inposting) {
          // Plain tuple, or first TID in posting list tuple
          if (_bt_compare(rel, itup_key, page, offset) !== 0) {
            break;
          }
          // we're past all the equal tuples
          // Advanced curitup
          curitup = IndexTupleData.of(PageGetItem(page, curitemid));
        }
        let htid = ItemPointerData.alloc();
        // okay, we gotta fetch the heap tuple using htid ...
        if (!BTreeTupleIsPosting(curitup)) {
          // ... htid is from simple non-pivot tuple
          setPlain(htid, curitup, 6);
        } else if (!inposting) {
          // ... htid is first TID in new posting list
          inposting = true;
          prevalldead = true;
          curposti = 0;
          setPlain(htid, BTreeTupleGetPostingN(curitup, 0), 6);
        } else {
          // ... htid is second or subsequent TID in posting list
          setPlain(htid, BTreeTupleGetPostingN(curitup, curposti), 6);
        }
        // If we are doing a recheck, we expect to find the tuple we
        // are rechecking.  It's not a duplicate, but we have to keep
        // scanning.
        if (checkUnique === UNIQUE_CHECK_EXISTING && ItemPointerCompare(htid, itup) === 0) {
          found = true;
        // Check if there's any table tuples for this index entry
        // satisfying SnapshotDirty. This is necessary because for AMs
        // with optimizations like heap's HOT, we have just a single
        // index entry for the entire chain.
        } else if (table_index_fetch_tuple_check(heapRel, htid, SnapshotDirty, all_dead)) {
          let xwait: TransactionId = 0;
          // It is a duplicate. If we are only doing a partial
          // check, then don't bother checking if the tuple is being
          // updated in another transaction. Just return the fact
          // that it is a potential conflict and leave the full
          // check till later. Don't invalidate binary search
          // bounds.
          if (checkUnique === UNIQUE_CHECK_PARTIAL) {
            if (nbuf !== InvalidBuffer) {
              _bt_relbuf(rel, nbuf);
            }
            is_unique[0] = false;
            return InvalidTransactionId;
          }
          // If this tuple is being updated by other transaction
          // then we have to wait for its commit/abort.
          xwait = SnapshotDirty.xmin !== 0 ? SnapshotDirty.xmin : SnapshotDirty.xmax;
          if (xwait !== 0) {
            if (nbuf !== InvalidBuffer) {
              _bt_relbuf(rel, nbuf);
            }
            // Tell _bt_doinsert to wait...
            speculativeToken[0] = SnapshotDirty.speculativeToken;
            // Caller releases lock on buf immediately
            insertstate.bounds_valid = false;
            return xwait;
          }
          // Otherwise we have a definite conflict.  But before
          // complaining, look to see if the tuple we want to insert
          // is itself now committed dead --- if so, don't complain.
          // This is a waste of time in normal scenarios but we must
          // do it to support CREATE INDEX CONCURRENTLY.
          //
          // We must follow HOT-chains here because during
          // concurrent index build, we insert the root TID though
          // the actual tuple may be somewhere in the HOT-chain.
          // While following the chain we might not stop at the
          // exact tuple which triggered the insert, but that's OK
          // because if we find a live tuple anywhere in this chain,
          // we have a unique key conflict.  The other live tuple is
          // not part of this chain because it had a different index
          // entry.
          setPlain(htid, itup, 6);
          if (table_index_fetch_tuple_check(heapRel, htid, SnapshotSelfData, null)) {
            // Normal case --- it's still live
          } else {
            // It's been deleted, so no error, and no need to
            // continue searching
            break;
          }
          // Check for a conflict-in as we would if we were going to
          // write to this page.  We aren't actually going to write,
          // but we want a chance to report SSI conflicts that would
          // otherwise be masked by this unique constraint
          // violation.
          CheckForSerializableConflictIn(rel, null, BufferGetBlockNumber(insertstate.buf));
          // This is a definite conflict.  Break the tuple down into
          // datums and report the error.  But first, make sure we
          // release the buffer locks we're holding ---
          // BuildIndexValueDescription could make catalog accesses,
          // which in the worst case might touch this same index and
          // cause deadlocks.
          if (nbuf !== InvalidBuffer) {
            _bt_relbuf(rel, nbuf);
          }
          _bt_relbuf(rel, insertstate.buf);
          insertstate.buf = InvalidBuffer;
          insertstate.bounds_valid = false;
          {
            let key_desc: Ptr = null;
            const isnull = newArray(32, false);
            const values = newArray<Datum>(32, 0);
            index_deform_tuple(itup, rel.rd_att, values, isnull);
            key_desc = BuildIndexValueDescription(rel, values, isnull);
            throw ereport(21, $c, 669, '_bt_check_unique')(errcode(83906754), errmsg("duplicate key value violates unique constraint \"%s\"", rel.rd_rel.relname.data), key_desc ? errdetail("Key %s already exists.", key_desc) : 0, errtableconstraint(heapRel, rel.rd_rel.relname.data));
          }
        } else if (all_dead[0] && (!inposting || prevalldead && curposti === BTreeTupleGetNPosting(curitup) - 1)) {
          // The conflicting tuple (or all HOT chains pointed to by
          // all posting list TIDs) is dead to everyone, so try to
          // mark the index entry killed. It's ok if we're not
          // allowed to, this isn't required for correctness.
          let buf: Buffer = 0;
          // Be sure to operate on the proper buffer
          if (nbuf !== InvalidBuffer) {
            buf = nbuf;
          } else {
            buf = insertstate.buf;
          }
          // Use the hint bit infrastructure to check if we can
          // update the page while just holding a share lock.
          //
          // Can't use BufferSetHintBits16() here as we update two
          // different locations.
          if (BufferBeginSetHintBits(buf)) {
            curitemid.lp_flags = 3;
            opaque.btpo_flags |= BTP_HAS_GARBAGE;
            BufferFinishSetHintBits(buf, true, true);
          }
        }
        // Remember if posting list tuple has even a single HOT chain
        // whose members are not all dead
        if (!all_dead[0] && inposting) {
          prevalldead = false;
        }
      }
    }
    if (inposting && curposti < BTreeTupleGetNPosting(curitup) - 1) {
      // Advance to next TID in same posting list
      curposti++;
      continue;
    } else if (offset < maxoff) {
      // Advance to next tuple
      curposti = 0;
      inposting = false;
      offset = 1 + offset & 0xffff;
    } else {
      let highkeycmp: number = 0;
      // If scankey == hikey we gotta check the next page too
      if (opaque.btpo_next === 0) {
        break;
      }
      highkeycmp = _bt_compare(rel, itup_key, page, P_HIKEY);
      if (highkeycmp !== 0) {
        break;
      }
      // Advance to next non-dead page --- there must be one
      for (;;) {
        const nblkno: BlockNumber = opaque.btpo_next;
        nbuf = _bt_relandgetbuf(rel, nbuf, nblkno, BT_READ);
        page = BufferGetPage(nbuf);
        opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
        if (!((opaque.btpo_flags & 20) !== 0)) {
          break;
        }
        if (opaque.btpo_next === 0) {
          throw elog(21, $c, 756, '_bt_check_unique')("fell off the end of index \"%s\"", rel.rd_rel.relname.data);
        }
      }
      // Will also advance to next tuple
      curposti = 0;
      inposting = false;
      maxoff = PageGetMaxOffsetNumber(page);
      offset = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
      // Don't invalidate binary search bounds
    }
  }
  // If we are doing a recheck then we should have found the tuple we are
  // checking.  Otherwise there's something very wrong --- probably, the
  // index is on a non-immutable expression.
  if (checkUnique === UNIQUE_CHECK_EXISTING && !found) {
    throw ereport(21, $c, 774, '_bt_check_unique')(errcode(2600), errmsg("failed to re-find tuple within index \"%s\"", rel.rd_rel.relname.data), errhint("This may be because of a non-immutable index expression."), errtableconstraint(heapRel, rel.rd_rel.relname.data));
  }
  if (nbuf !== InvalidBuffer) {
    _bt_relbuf(rel, nbuf);
  }
  return InvalidTransactionId;
}

/**
 * _bt_findinsertloc() -- Finds an insert location for a tuple
 *
 *   On entry, insertstate buffer contains the page the new tuple belongs
 *   on.  It is exclusive-locked and pinned by the caller.
 *
 *   If 'checkingunique' is true, the buffer on entry is the first page
 *   that contains duplicates of the new key.  If there are duplicates on
 *   multiple pages, the correct insertion position might be some page to
 *   the right, rather than the first page.  In that case, this function
 *   moves right to the correct target page.
 *
 *   (In a !heapkeyspace index, there can be multiple pages with the same
 *   high key, where the new tuple could legitimately be placed on.  In
 *   that case, the caller passes the first page containing duplicates,
 *   just like when checkingunique=true.  If that page doesn't have enough
 *   room for the new tuple, this function moves right, trying to find a
 *   legal page that does.)
 *
 *   If 'indexUnchanged' is true, this is for an UPDATE that didn't
 *   logically change the indexed value, but must nevertheless have a new
 *   entry to point to a successor version.  This hint from the executor
 *   will influence our behavior when the page might have to be split and
 *   we must consider our options.  Bottom-up index deletion can avoid
 *   pathological version-driven page splits, but we only want to go to the
 *   trouble of trying it when we already have moderate confidence that
 *   it's appropriate.  The hint should not significantly affect our
 *   behavior over time unless practically all inserts on to the leaf page
 *   get the hint.
 *
 *   On exit, insertstate buffer contains the chosen insertion page, and
 *   the offset within that page is returned.  If _bt_findinsertloc needed
 *   to move right, the lock and pin on the original page are released, and
 *   the new buffer is exclusively locked and pinned instead.
 *
 *   If insertstate contains cached binary search bounds, we will take
 *   advantage of them.  This avoids repeating comparisons that we made in
 *   _bt_check_unique() already.
 */
export function _bt_findinsertloc(rel: RelationData, insertstate: BTInsertStateData, checkingunique: boolean, indexUnchanged: boolean, stack: BTStackData, heapRel: RelationData): OffsetNumber {
  const itup_key: BTScanInsertData = insertstate.itup_key;
  let page: Ptr = BufferGetPage(insertstate.buf);
  let opaque: BTPageOpaqueData = null;
  let newitemoff: OffsetNumber = 0;
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  // Check 1/3 of a page restriction
  if (insertstate.itemsz > 2704) {
    _bt_check_third_page(rel, heapRel, itup_key.heapkeyspace, page, insertstate.itup);
  }
  if (itup_key.heapkeyspace) {
    // Keep track of whether checkingunique duplicate seen
    let uniquedup: boolean = indexUnchanged;
    // If we're inserting into a unique index, we may have to walk right
    // through leaf pages to find the one leaf page that we must insert on
    // to.
    //
    // This is needed for checkingunique callers because a scantid was not
    // used when we called _bt_search().  scantid can only be set after
    // _bt_check_unique() has checked for duplicates.  The buffer
    // initially stored in insertstate->buf has the page where the first
    // duplicate key might be found, which isn't always the page that new
    // tuple belongs on.  The heap TID attribute for new tuple (scantid)
    // could force us to insert on a sibling page, though that should be
    // very rare in practice.
    if (checkingunique) {
      if (insertstate.low < insertstate.stricthigh) {
        // Encountered a duplicate in _bt_check_unique()
        uniquedup = true;
      }
      for (;;) {
        // Does the new tuple belong on this page?
        //
        // The earlier _bt_check_unique() call may well have
        // established a strict upper bound on the offset for the new
        // item.  If it's not the last item of the page (i.e. if there
        // is at least one tuple on the page that goes after the tuple
        // we're inserting) then we know that the tuple belongs on
        // this page.  We can skip the high key check.
        if (insertstate.bounds_valid && insertstate.low <= insertstate.stricthigh && insertstate.stricthigh <= PageGetMaxOffsetNumber(page)) {
          break;
        }
        // Test '<=', not '!=', since scantid is set now
        if (opaque.btpo_next === 0 || _bt_compare(rel, itup_key, page, P_HIKEY) <= 0) {
          break;
        }
        _bt_stepright(rel, heapRel, insertstate, stack);
        // Update local state after stepping right
        page = BufferGetPage(insertstate.buf);
        opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
        // Assume duplicates (if checkingunique)
        uniquedup = true;
      }
    }
    // If the target page cannot fit newitem, try to avoid splitting the
    // page on insert by performing deletion or deduplication now
    if (PageGetFreeSpace(page) < insertstate.itemsz) {
      _bt_delete_or_dedup_one_page(rel, heapRel, insertstate, false, checkingunique, uniquedup, indexUnchanged);
    }
  } else {
    // This is a !heapkeyspace (version 2 or 3) index.  The current page
    // is the first page that we could insert the new tuple to, but there
    // may be other pages to the right that we could opt to use instead.
    //
    // If the new key is equal to one or more existing keys, we can
    // legitimately place it anywhere in the series of equal keys.  In
    // fact, if the new key is equal to the page's "high key" we can place
    // it on the next page.  If it is equal to the high key, and there's
    // not room to insert the new tuple on the current page without
    // splitting, then we move right hoping to find more free space and
    // avoid a split.
    //
    // Keep scanning right until we
    //   (a) find a page with enough free space,
    //   (b) reach the last page where the tuple can legally go, or
    //   (c) get tired of searching.
    // (c) is not flippant; it is important because if there are many
    // pages' worth of equal keys, it's better to split one of the early
    // pages than to scan all the way to the end of the run of equal keys
    // on every insert.  We implement "get tired" as a random choice,
    // since stopping after scanning a fixed number of pages wouldn't work
    // well (we'd never reach the right-hand side of previously split
    // pages).  The probability of moving right is set at 0.99, which may
    // seem too high to change the behavior much, but it does an excellent
    // job of preventing O(N^2) behavior with many equal keys.
    while (PageGetFreeSpace(page) < insertstate.itemsz) {
      // Before considering moving right, see if we can obtain enough
      // space by erasing LP_DEAD items
      if ((opaque.btpo_flags & 64) !== 0) {
        // Perform simple deletion
        _bt_delete_or_dedup_one_page(rel, heapRel, insertstate, true, false, false, false);
        if (PageGetFreeSpace(page) >= insertstate.itemsz) {
          break;
        }
        // OK, now we have enough space
      }
      // Nope, so check conditions (b) and (c) enumerated above
      //
      // The earlier _bt_check_unique() call may well have established a
      // strict upper bound on the offset for the new item.  If it's not
      // the last item of the page (i.e. if there is at least one tuple
      // on the page that's greater than the tuple we're inserting to)
      // then we know that the tuple belongs on this page.  We can skip
      // the high key check.
      if (insertstate.bounds_valid && insertstate.low <= insertstate.stricthigh && insertstate.stricthigh <= PageGetMaxOffsetNumber(page)) {
        break;
      }
      if (opaque.btpo_next === 0 || _bt_compare(rel, itup_key, page, P_HIKEY) !== 0 || pg_prng_uint32(pg_global_prng_state) <= (PG_UINT32_MAX / 100) >>> 0) {
        break;
      }
      _bt_stepright(rel, heapRel, insertstate, stack);
      // Update local state after stepping right
      page = BufferGetPage(insertstate.buf);
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    }
  }
  // We should now be on the correct page.  Find the offset within the page
  // for the new tuple. (Possibly reusing earlier search bounds.)
  newitemoff = _bt_binsrch_insert(rel, insertstate);
  if (insertstate.postingoff === -1) {
    // There is an overlapping posting list tuple with its LP_DEAD bit
    // set.  We don't want to unnecessarily unset its LP_DEAD bit while
    // performing a posting list split, so perform simple index tuple
    // deletion early.
    _bt_delete_or_dedup_one_page(rel, heapRel, insertstate, true, false, false, false);
    // Do new binary search.  New insert location cannot overlap with any
    // posting list now.
    insertstate.postingoff = 0;
    newitemoff = _bt_binsrch_insert(rel, insertstate);
  }
  return newitemoff;
}

/**
 * Step right to next non-dead page, during insertion.
 *
 * This is a bit more complicated than moving right in a search.  We must
 * write-lock the target page before releasing write lock on current page;
 * else someone else's _bt_check_unique scan could fail to see our insertion.
 * Write locks on intermediate dead pages won't do because we don't know when
 * they will get de-linked from the tree.
 *
 * This is more aggressive than it needs to be for non-unique !heapkeyspace
 * indexes.
 */
export function _bt_stepright(rel: RelationData, heaprel: RelationData, insertstate: BTInsertStateData, stack: BTStackData): void {
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let rbuf: Buffer = 0;
  let rblkno: BlockNumber = 0;
  page = BufferGetPage(insertstate.buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  rbuf = InvalidBuffer;
  rblkno = opaque.btpo_next;
  for (;;) {
    rbuf = _bt_relandgetbuf(rel, rbuf, rblkno, BT_WRITE);
    page = BufferGetPage(rbuf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    // If this page was incompletely split, finish the split now.  We do
    // this while holding a lock on the left sibling, which is not good
    // because finishing the split could be a fairly lengthy operation.
    // But this should happen very seldom.
    if ((opaque.btpo_flags & 128) !== 0) {
      _bt_finish_split(rel, heaprel, rbuf, stack);
      rbuf = InvalidBuffer;
      continue;
    }
    if (!((opaque.btpo_flags & 20) !== 0)) {
      break;
    }
    if (opaque.btpo_next === 0) {
      throw elog(21, $c, 1077, '_bt_stepright')("fell off the end of index \"%s\"", rel.rd_rel.relname.data);
    }
    rblkno = opaque.btpo_next;
  }
  // rbuf locked; unlock buf, update state for caller
  _bt_relbuf(rel, insertstate.buf);
  insertstate.buf = rbuf;
  insertstate.bounds_valid = false;
}

/**
 * _bt_insertonpg() -- Insert a tuple on a particular page in the index.
 *
 *   This recursive procedure does the following things:
 *
 *     +  if postingoff != 0, splits existing posting list tuple
 *        (since it overlaps with new 'itup' tuple).
 *     +  if necessary, splits the target page, using 'itup_key' for
 *        suffix truncation on leaf pages (caller passes NULL for
 *        non-leaf pages).
 *     +  inserts the new tuple (might be split from posting list).
 *     +  if the page was split, pops the parent stack, and finds the
 *        right place to insert the new child pointer (by walking
 *        right using information stored in the parent stack).
 *     +  invokes itself with the appropriate tuple for the right
 *        child page on the parent.
 *     +  updates the metapage if a true root or fast root is split.
 *
 *   On entry, we must have the correct buffer in which to do the
 *   insertion, and the buffer must be pinned and write-locked.  On return,
 *   we will have dropped both the pin and the lock on the buffer.
 *
 *   This routine only performs retail tuple insertions.  'itup' should
 *   always be either a non-highkey leaf item, or a downlink (new high
 *   key items are created indirectly, when a page is split).  When
 *   inserting to a non-leaf page, 'cbuf' is the left-sibling of the page
 *   we're inserting the downlink for.  This function will clear the
 *   INCOMPLETE_SPLIT flag on it, and release the buffer.
 */
let _bt_insertonpg$xlrec: xl_btree_insert = null;

export function _bt_insertonpg(rel: RelationData, heaprel: RelationData, itup_key: BTScanInsertData, buf: Buffer, cbuf: Buffer, stack: BTStackData, itup: IndexTupleData, itemsz: number, newitemoff: OffsetNumber, postingoff: number, split_only_page: boolean): void {
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let isleaf: boolean = false;
  let isroot: boolean = false;
  let isrightmost: boolean = false;
  let isonly: boolean = false;
  let oposting: IndexTupleData = null;
  let origitup: IndexTupleData = null;
  let nposting: IndexTupleData = null;
  let recptr: XLogRecPtr = 0;
  page = BufferGetPage(buf);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  isleaf = (opaque.btpo_flags & 1) !== 0;
  isroot = (opaque.btpo_flags & 2) !== 0;
  isrightmost = opaque.btpo_next === 0;
  isonly = opaque.btpo_prev === 0 && opaque.btpo_next === 0;
  // child buffer must be given iff inserting on an internal page
  // tuple must have appropriate number of attributes
  // Caller must always finish incomplete split for us
  // Every internal page should have exactly one negative infinity item at
  // all times.  Only _bt_split() and _bt_newlevel() should add items that
  // become negative infinity items through truncation, since they're the
  // only routines that allocate new internal pages.
  // Do we need to split an existing posting list item?
  if (postingoff !== 0) {
    const itemid: ItemIdData = PageGetItemId(page, newitemoff);
    // The new tuple is a duplicate with a heap TID that falls inside the
    // range of an existing posting list tuple on a leaf page.  Prepare to
    // split an existing posting list.  Overwriting the posting list with
    // its post-split version is treated as an extra step in either the
    // insert or page split critical section.
    oposting = IndexTupleData.of(PageGetItem(page, itemid));
    // postingoff value comes from earlier call to _bt_binsrch_posting().
    // Its binary search might think that a plain tuple must be a posting
    // list tuple that needs to be split.  This can happen with corruption
    // involving an existing plain tuple that is a duplicate of the new
    // item, up to and including its table TID.  Check for that here in
    // passing.
    //
    // Also verify that our caller has made sure that the existing posting
    // list tuple does not have its LP_DEAD bit set.
    if (!BTreeTupleIsPosting(oposting) || (itemid.lp_flags | 0) === 3) {
      throw ereport(21, $c, 1200, '_bt_insertonpg')(errcode(33557032), errmsg_internal("table tid from new index tuple (%u,%u) overlaps with invalid duplicate tuple at offset %u of block %u in index \"%s\"", ItemPointerGetBlockNumber(itup), ItemPointerGetOffsetNumber(itup), newitemoff, BufferGetBlockNumber(buf), rel.rd_rel.relname.data));
    }
    // use a mutable copy of itup as our itup from here on
    origitup = itup;
    itup = CopyIndexTuple(origitup);
    nposting = _bt_swap_posting(itup, oposting, postingoff);
    // itup now contains rightmost/max TID from oposting
    // Alter offset so that newitem goes after posting list
    newitemoff = 1 + newitemoff & 0xffff;
  }
  // Do we need to split the page to fit the item on it?
  //
  // Note: PageGetFreeSpace() subtracts sizeof(ItemIdData) from its result,
  // so this comparison is correct even though we appear to be accounting
  // only for the item and not for its line pointer.
  if (PageGetFreeSpace(page) < itemsz) {
    let rbuf: Buffer = 0;
    // split the buffer into left and right halves
    rbuf = _bt_split(rel, heaprel, itup_key, buf, cbuf, newitemoff, itemsz, itup, origitup, nposting, postingoff & 0xffff);
    PredicateLockPageSplit(rel, BufferGetBlockNumber(buf), BufferGetBlockNumber(rbuf));
    // By here,
    //
    //   +  our target page has been split;
    //   +  the original tuple has been inserted;
    //   +  we have write locks on both the old (left half)
    //      and new (right half) buffers, after the split; and
    //   +  we know the key we want to insert into the parent
    //      (it's the "high key" on the left child page).
    //
    // We're ready to do the parent insertion.  We need to hold onto the
    // locks for the child pages until we locate the parent, but we can
    // at least release the lock on the right child before doing the
    // actual insertion.  The lock on the left child will be released
    // last of all by parent insertion, where it is the 'cbuf' of parent
    // page.
    if ((opaque.btpo_flags & 1) !== 0) {
      if (testing) {
        InjectionPointRun($("nbtree-leave-leaf-split-incomplete"), null);
      }
    } else {
      if (testing) {
        InjectionPointRun($("nbtree-leave-internal-split-incomplete"), null);
      }
    }
    _bt_insert_parent(rel, heaprel, buf, rbuf, stack, isroot, isonly);
  } else {
    let metabuf: Buffer = InvalidBuffer;
    let metapg: Ptr = null;
    let metad: BTMetaPageData = null;
    let blockcache: BlockNumber = 0;
    // If we are doing this insert because we split a page that was the
    // only one on its tree level, but was not the root, it may have been
    // the "fast root".  We need to ensure that the fast root link points
    // at or above the current page.  We can safely acquire a lock on the
    // metapage here --- see comments for _bt_newlevel().
    if (split_only_page) {
      metabuf = _bt_getbuf(rel, BTREE_METAPAGE, BT_WRITE);
      metapg = BufferGetPage(metabuf);
      metad = BTMetaPageData.of(PageGetContents(metapg));
      if (metad.btm_fastlevel >= opaque.btpo_level) {
        // no update wanted
        _bt_relbuf(rel, metabuf);
        metabuf = InvalidBuffer;
      }
    }
    // Do the update.  No ereport(ERROR) until changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    if (postingoff !== 0) {
      memcpy(oposting, nposting, alignDown(IndexTupleSize(nposting) + 7, 8));
    }
    if (PageAddItemExtended(page, itup, itemsz, newitemoff, 0) === InvalidOffsetNumber) {
      throw elog(24, $c, 1303, '_bt_insertonpg')("failed to add new item to block %u in index \"%s\"", BufferGetBlockNumber(buf), rel.rd_rel.relname.data);
    }
    MarkBufferDirty(buf);
    if (BufferIsValid(metabuf)) {
      // upgrade meta-page if needed
      if (metad.btm_version < BTREE_NOVAC_VERSION) {
        _bt_upgrademetapage(metapg);
      }
      metad.btm_fastroot = BufferGetBlockNumber(buf);
      metad.btm_fastlevel = opaque.btpo_level;
      MarkBufferDirty(metabuf);
    }
    // Clear INCOMPLETE_SPLIT flag on child if inserting the new item
    // finishes a split
    if (!isleaf) {
      const cpage: Ptr = BufferGetPage(cbuf);
      const cpageop: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(cpage), cpage.$add(PageHeaderData.of(cpage).pd_special)));
      cpageop.btpo_flags &= ~BTP_INCOMPLETE_SPLIT;
      MarkBufferDirty(cbuf);
    }
    // XLOG stuff
    if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
      const xlrec = _bt_insertonpg$xlrec ??= xl_btree_insert.alloc();
      let xlinfo: number = 0;
      const upostingoff = scalarBox("u16", 0);
      xlrec.offnum = newitemoff;
      XLogBeginInsert();
      XLogRegisterData(xlrec, SizeOfBtreeInsert);
      if (isleaf && postingoff === 0) {
        // Simple leaf insert
        xlinfo = XLOG_BTREE_INSERT_LEAF;
      } else {
        if (postingoff !== 0) {
          // Leaf insert with posting list split.  Must include
          // postingoff field before newitem/orignewitem.
          xlinfo = XLOG_BTREE_INSERT_POST;
        } else {
          // Internal page insert, which finishes a split on cbuf
          xlinfo = XLOG_BTREE_INSERT_UPPER;
          XLogRegisterBuffer(1, cbuf, REGBUF_STANDARD);
          if (BufferIsValid(metabuf)) {
            // Actually, it's an internal page insert + meta update
            xlinfo = XLOG_BTREE_INSERT_META;
            const xlmeta = xl_btree_metadata.alloc();
            xlmeta.version = metad.btm_version;
            xlmeta.root = metad.btm_root;
            xlmeta.level = metad.btm_level;
            xlmeta.fastroot = metad.btm_fastroot;
            xlmeta.fastlevel = metad.btm_fastlevel;
            xlmeta.last_cleanup_num_delpages = metad.btm_last_cleanup_num_delpages;
            xlmeta.allequalimage = metad.btm_allequalimage;
            XLogRegisterBuffer(2, metabuf, REGBUF_WILL_INIT | REGBUF_STANDARD);
            XLogRegisterBufData(2, xlmeta, xl_btree_metadata.$size);
          }
        }
      }
      XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
      if (postingoff === 0) {
        // Just log itup from caller
        XLogRegisterBufData(0, itup, IndexTupleSize(itup) >>> 0);
      } else {
        // Insert with posting list split (XLOG_BTREE_INSERT_POST
        // record) case.
        //
        // Log postingoff.  Also log origitup, not itup.  REDO routine
        // must reconstruct final itup (as well as nposting) using
        // _bt_swap_posting().
        upostingoff[0] = postingoff & 0xffff;
        XLogRegisterBufData(0, typed(upostingoff, "u16"), 2);
        XLogRegisterBufData(0, origitup, IndexTupleSize(origitup) >>> 0);
      }
      recptr = XLogInsert(RM_BTREE_ID, xlinfo);
    } else {
      recptr = XLogGetFakeLSN(rel);
    }
    if (BufferIsValid(metabuf)) {
      PageSetLSN(metapg, recptr);
    }
    if (!isleaf) {
      PageSetLSN(BufferGetPage(cbuf), recptr);
    }
    PageSetLSN(page, recptr);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    // Release subsidiary buffers
    if (BufferIsValid(metabuf)) {
      _bt_relbuf(rel, metabuf);
    }
    if (!isleaf) {
      _bt_relbuf(rel, cbuf);
    }
    // Cache the block number if this is the rightmost leaf page.  Cache
    // may be used by a future inserter within _bt_search_insert().
    blockcache = InvalidBlockNumber;
    if (isrightmost && isleaf && !isroot) {
      blockcache = BufferGetBlockNumber(buf);
    }
    // Release buffer for insertion target block
    _bt_relbuf(rel, buf);
    // If we decided to cache the insertion target block before releasing
    // its buffer lock, then cache it now.  Check the height of the tree
    // first, though.  We don't go for the optimization with small
    // indexes.  Defer final check to this point to ensure that we don't
    // call _bt_getrootheight while holding a buffer lock.
    if (BlockNumberIsValid(blockcache) && _bt_getrootheight(rel) >= BTREE_FASTPATH_MIN_LEVEL) {
      RelationGetSmgr(rel).smgr_targblock = blockcache;
    }
  }
  // be tidy
  if (postingoff !== 0) {
    // itup is actually a modified copy of caller's original
    pfree(nposting);
    pfree(itup);
  }
}

/**
 * _bt_split() -- split a page in the btree.
 *
 *   On entry, buf is the page to split, and is pinned and write-locked.
 *   newitemoff etc. tell us about the new item that must be inserted
 *   along with the data from the original page.
 *
 *   itup_key is used for suffix truncation on leaf pages (internal
 *   page callers pass NULL).  When splitting a non-leaf page, 'cbuf'
 *   is the left-sibling of the page we're inserting the downlink for.
 *   This function will clear the INCOMPLETE_SPLIT flag on it, and
 *   release the buffer.
 *
 *   orignewitem, nposting, and postingoff are needed when an insert of
 *   orignewitem results in both a posting list split and a page split.
 *   These extra posting list split details are used here in the same
 *   way as they are used in the more common case where a posting list
 *   split does not coincide with a page split.  We need to deal with
 *   posting list splits directly in order to ensure that everything
 *   that follows from the insert of orignewitem is handled as a single
 *   atomic operation (though caller's insert of a new pivot/downlink
 *   into parent page will still be a separate operation).  See
 *   nbtree/README for details on the design of posting list splits.
 *
 *   Returns the new right sibling of buf, pinned and write-locked.
 *   The pin and lock on buf are maintained.
 */
export function _bt_split(rel: RelationData, heaprel: RelationData, itup_key: BTScanInsertData, buf: Buffer, cbuf: Buffer, newitemoff: OffsetNumber, newitemsz: number, newitem: IndexTupleData, orignewitem: IndexTupleData, nposting: IndexTupleData, postingoff: number): Buffer {
  let rbuf: Buffer = 0;
  let origpage: Ptr = null;
  let leftpage: Ptr = null;
  let rightpage: Ptr = null;
  let origpagenumber: BlockNumber = 0;
  let rightpagenumber: BlockNumber = 0;
  let ropaque: BTPageOpaqueData = null;
  let lopaque: BTPageOpaqueData = null;
  let oopaque: BTPageOpaqueData = null;
  let sbuf: Buffer = InvalidBuffer;
  let spage: Ptr = null;
  let sopaque: BTPageOpaqueData = null;
  let itemsz: number = 0;
  let itemid: ItemIdData = null;
  let firstright: IndexTupleData = null;
  let lefthighkey: IndexTupleData = null;
  let firstrightoff: OffsetNumber = 0;
  let afterleftoff: OffsetNumber = 0;
  let afterrightoff: OffsetNumber = 0;
  let minusinfoff: OffsetNumber = 0;
  let origpagepostingoff: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let i: OffsetNumber = 0;
  const newitemonleft = [false];
  let isleaf: boolean = false;
  let isrightmost: boolean = false;
  let recptr: XLogRecPtr = 0;
  // origpage is the original page to be split.  leftpage is a temporary
  // buffer that receives the left-sibling data, which will be copied back
  // into origpage on success.  rightpage is the new page that will receive
  // the right-sibling data.
  //
  // leftpage is allocated after choosing a split point.  rightpage's new
  // buffer isn't acquired until after leftpage is initialized and has new
  // high key, the last point where splitting the page may fail (barring
  // corruption).  Failing before acquiring new buffer won't have lasting
  // consequences, since origpage won't have been modified and leftpage is
  // only workspace.
  origpage = BufferGetPage(buf);
  oopaque = BTPageOpaqueData.of((PageValidateSpecialPointer(origpage), origpage.$add(PageHeaderData.of(origpage).pd_special)));
  isleaf = (oopaque.btpo_flags & 1) !== 0;
  isrightmost = oopaque.btpo_next === 0;
  maxoff = PageGetMaxOffsetNumber(origpage);
  origpagenumber = BufferGetBlockNumber(buf);
  // Choose a point to split origpage at.
  //
  // A split point can be thought of as a point _between_ two existing data
  // items on origpage (the lastleft and firstright tuples), provided you
  // pretend that the new item that didn't fit is already on origpage.
  //
  // Since origpage does not actually contain newitem, the representation of
  // split points needs to work with two boundary cases: splits where
  // newitem is lastleft, and splits where newitem is firstright.
  // newitemonleft resolves the ambiguity that would otherwise exist when
  // newitemoff == firstrightoff.  In all other cases it's clear which side
  // of the split every tuple goes on from context.  newitemonleft is
  // usually (but not always) redundant information.
  //
  // firstrightoff is supposed to be an origpage offset number, but it's
  // possible that its value will be maxoff+1, which is "past the end" of
  // origpage.  This happens in the rare case where newitem goes after all
  // existing items (i.e. newitemoff is maxoff+1) and we end up splitting
  // origpage at the point that leaves newitem alone on new right page.  Any
  // "!newitemonleft && newitemoff == firstrightoff" split point makes
  // newitem the firstright tuple, though, so this case isn't a special
  // case.
  firstrightoff = _bt_findsplitloc(rel, origpage, newitemoff, newitemsz, newitem, newitemonleft);
  const leftpage_buf = PGAlignedBlock.alloc();
  // Use temporary buffer for leftpage
  leftpage = leftpage_buf.data;
  _bt_pageinit(leftpage, BufferGetPageSize(buf));
  lopaque = BTPageOpaqueData.of((PageValidateSpecialPointer(leftpage), leftpage.$add(PageHeaderData.of(leftpage).pd_special)));
  // leftpage won't be the root when we're done.  Also, clear the SPLIT_END
  // and HAS_GARBAGE flags.
  lopaque.btpo_flags = oopaque.btpo_flags;
  lopaque.btpo_flags &= -99;
  // set flag in leftpage indicating that rightpage has no downlink yet
  lopaque.btpo_flags |= BTP_INCOMPLETE_SPLIT;
  lopaque.btpo_prev = oopaque.btpo_prev;
  // handle btpo_next after rightpage buffer acquired
  lopaque.btpo_level = oopaque.btpo_level;
  // handle btpo_cycleid after rightpage buffer acquired
  // Copy the original page's LSN into leftpage, which will become the
  // updated version of the page.  We need this because XLogInsert will
  // examine the LSN and possibly dump it in a page image.
  PageSetLSN(leftpage, PageGetLSN(origpage));
  // Determine page offset number of existing overlapped-with-orignewitem
  // posting list when it is necessary to perform a posting list split in
  // passing.  Note that newitem was already changed by caller (newitem no
  // longer has the orignewitem TID).
  //
  // This page offset number (origpagepostingoff) will be used to pretend
  // that the posting split has already taken place, even though the
  // required modifications to origpage won't occur until we reach the
  // critical section.  The lastleft and firstright tuples of our page split
  // point should, in effect, come from an imaginary version of origpage
  // that has the nposting tuple instead of the original posting list tuple.
  //
  // Note: _bt_findsplitloc() should have compensated for coinciding posting
  // list splits in just the same way, at least in theory.  It doesn't
  // bother with that, though.  In practice it won't affect its choice of
  // split point.
  origpagepostingoff = InvalidOffsetNumber;
  if (postingoff !== 0) {
    origpagepostingoff = -1 + newitemoff & 0xffff;
  }
  // The high key for the new left page is a possibly-truncated copy of
  // firstright on the leaf level (it's "firstright itself" on internal
  // pages; see !isleaf comments below).  This may seem to be contrary to
  // Lehman & Yao's approach of using a copy of lastleft as the new high key
  // when splitting on the leaf level.  It isn't, though.
  //
  // Suffix truncation will leave the left page's high key fully equal to
  // lastleft when lastleft and firstright are equal prior to heap TID (that
  // is, the tiebreaker TID value comes from lastleft).  It isn't actually
  // necessary for a new leaf high key to be a copy of lastleft for the L&Y
  // "subtree" invariant to hold.  It's sufficient to make sure that the new
  // leaf high key is strictly less than firstright, and greater than or
  // equal to (not necessarily equal to) lastleft.  In other words, when
  // suffix truncation isn't possible during a leaf page split, we take
  // L&Y's exact approach to generating a new high key for the left page.
  // (Actually, that is slightly inaccurate.  We don't just use a copy of
  // lastleft.  A tuple with all the keys from firstright but the max heap
  // TID from lastleft is used, to avoid introducing a special case.)
  if (!newitemonleft[0] && newitemoff === firstrightoff) {
    // incoming tuple becomes firstright
    itemsz = newitemsz;
    firstright = newitem;
  } else {
    // existing item at firstrightoff becomes firstright
    itemid = PageGetItemId(origpage, firstrightoff);
    itemsz = itemid.lp_len;
    firstright = IndexTupleData.of(PageGetItem(origpage, itemid));
    if (firstrightoff === origpagepostingoff) {
      firstright = nposting;
    }
  }
  if (isleaf) {
    let lastleft: IndexTupleData = null;
    // Attempt suffix truncation for leaf page splits
    if (newitemonleft[0] && newitemoff === firstrightoff) {
      // incoming tuple becomes lastleft
      lastleft = newitem;
    } else {
      let lastleftoff: OffsetNumber = 0;
      // existing item before firstrightoff becomes lastleft
      lastleftoff = -1 + firstrightoff & 0xffff;
      itemid = PageGetItemId(origpage, lastleftoff);
      lastleft = IndexTupleData.of(PageGetItem(origpage, itemid));
      if (lastleftoff === origpagepostingoff) {
        lastleft = nposting;
      }
    }
    lefthighkey = _bt_truncate(rel, lastleft, firstright, itup_key);
    itemsz = IndexTupleSize(lefthighkey);
  } else {
    // Don't perform suffix truncation on a copy of firstright to make
    // left page high key for internal page splits.  Must use firstright
    // as new high key directly.
    //
    // Each distinct separator key value originates as a leaf level high
    // key; all other separator keys/pivot tuples are copied from one
    // level down.  A separator key in a grandparent page must be
    // identical to high key in rightmost parent page of the subtree to
    // its left, which must itself be identical to high key in rightmost
    // child page of that same subtree (this even applies to separator
    // from grandparent's high key).  There must always be an unbroken
    // "seam" of identical separator keys that guide index scans at every
    // level, starting from the grandparent.  That's why suffix truncation
    // is unsafe here.
    //
    // Internal page splits will truncate firstright into a "negative
    // infinity" data item when it gets inserted on the new right page
    // below, though.  This happens during the call to _bt_pgaddtup() for
    // the new first data item for right page.  Do not confuse this
    // mechanism with suffix truncation.  It is just a convenient way of
    // implementing page splits that split the internal page "inside"
    // firstright.  The lefthighkey separator key cannot appear a second
    // time in the right page (only firstright's downlink goes in right
    // page).
    lefthighkey = firstright;
  }
  // Add new high key to leftpage
  afterleftoff = P_HIKEY;
  if (PageAddItemExtended(leftpage, lefthighkey, itemsz, afterleftoff, 0) === InvalidOffsetNumber) {
    throw elog(21, $c, 1726, '_bt_split')("failed to add high key to the left sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
  }
  afterleftoff = 1 + afterleftoff & 0xffff;
  // Acquire a new right page to split into, now that left page has a new
  // high key.
  //
  // To not confuse future VACUUM operations, we zero the right page and
  // work on an in-memory copy of it before writing WAL, then copy its
  // contents back to the actual page once we start the critical section
  // work.  This simplifies the split work, so as there is no need to zero
  // the right page before throwing an error.
  rbuf = _bt_allocbuf(rel, heaprel);
  const rightpage_buf = PGAlignedBlock.alloc();
  rightpage = rightpage_buf.data;
  // Copy the contents of the right page into its temporary location, and
  // zero the original space.
  memcpy(rightpage, BufferGetPage(rbuf), BLCKSZ);
  memset(BufferGetPage(rbuf), 0, BLCKSZ);
  rightpagenumber = BufferGetBlockNumber(rbuf);
  // rightpage was initialized by _bt_allocbuf
  ropaque = BTPageOpaqueData.of((PageValidateSpecialPointer(rightpage), rightpage.$add(PageHeaderData.of(rightpage).pd_special)));
  // Finish off remaining leftpage special area fields.  They cannot be set
  // before both origpage (leftpage) and rightpage buffers are acquired and
  // locked.
  //
  // btpo_cycleid is only used with leaf pages, though we set it here in all
  // cases just to be consistent.
  lopaque.btpo_next = rightpagenumber;
  lopaque.btpo_cycleid = _bt_vacuum_cycleid(rel);
  // rightpage won't be the root when we're done.  Also, clear the SPLIT_END
  // and HAS_GARBAGE flags.
  ropaque.btpo_flags = oopaque.btpo_flags;
  ropaque.btpo_flags &= -99;
  ropaque.btpo_prev = origpagenumber;
  ropaque.btpo_next = oopaque.btpo_next;
  ropaque.btpo_level = oopaque.btpo_level;
  ropaque.btpo_cycleid = lopaque.btpo_cycleid;
  // Add new high key to rightpage where necessary.
  //
  // If the page we're splitting is not the rightmost page at its level in
  // the tree, then the first entry on the page is the high key from
  // origpage.
  afterrightoff = P_HIKEY;
  if (!isrightmost) {
    let righthighkey: IndexTupleData = null;
    itemid = PageGetItemId(origpage, P_HIKEY);
    itemsz = itemid.lp_len;
    righthighkey = IndexTupleData.of(PageGetItem(origpage, itemid));
    if (PageAddItemExtended(rightpage, righthighkey, itemsz, afterrightoff, 0) === InvalidOffsetNumber) {
      throw elog(21, $c, 1797, '_bt_split')("failed to add high key to the right sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
    }
    afterrightoff = 1 + afterrightoff & 0xffff;
  }
  // Internal page splits truncate first data item on right page -- it
  // becomes "minus infinity" item for the page.  Set this up here.
  minusinfoff = InvalidOffsetNumber;
  if (!isleaf) {
    minusinfoff = afterrightoff;
  }
  // Now transfer all the data items (non-pivot tuples in isleaf case, or
  // additional pivot tuples in !isleaf case) to the appropriate page.
  //
  // Note: we *must* insert at least the right page's items in item-number
  // order, for the benefit of _bt_restore_page().
  for (i = (oopaque.btpo_next === 0 ? 1 : 2) & 0xffff; i <= maxoff; i = 1 + i & 0xffff) {
    let dataitem: IndexTupleData = null;
    itemid = PageGetItemId(origpage, i);
    itemsz = itemid.lp_len;
    dataitem = IndexTupleData.of(PageGetItem(origpage, itemid));
    // replace original item with nposting due to posting split?
    if (i === origpagepostingoff) {
      dataitem = nposting;
    // does new item belong before this one?
    } else if (i === newitemoff) {
      if (newitemonleft[0]) {
        if (!_bt_pgaddtup(leftpage, newitemsz, newitem, afterleftoff, false)) {
          throw elog(21, $c, 1844, '_bt_split')("failed to add new item to the left sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
        }
        afterleftoff = 1 + afterleftoff & 0xffff;
      } else {
        if (!_bt_pgaddtup(rightpage, newitemsz, newitem, afterrightoff, afterrightoff === minusinfoff)) {
          throw elog(21, $c, 1856, '_bt_split')("failed to add new item to the right sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
        }
        afterrightoff = 1 + afterrightoff & 0xffff;
      }
    }
    // decide which page to put it on
    if (i < firstrightoff) {
      if (!_bt_pgaddtup(leftpage, itemsz, dataitem, afterleftoff, false)) {
        throw elog(21, $c, 1869, '_bt_split')("failed to add old item to the left sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
      }
      afterleftoff = 1 + afterleftoff & 0xffff;
    } else {
      if (!_bt_pgaddtup(rightpage, itemsz, dataitem, afterrightoff, afterrightoff === minusinfoff)) {
        throw elog(21, $c, 1880, '_bt_split')("failed to add old item to the right sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
      }
      afterrightoff = 1 + afterrightoff & 0xffff;
    }
  }
  // Handle case where newitem goes at the end of rightpage
  if (i <= newitemoff) {
    // Can't have newitemonleft here; that would imply we were told to put
    // *everything* on the left page, which cannot fit (if it could, we'd
    // not be splitting the page).
    if (!_bt_pgaddtup(rightpage, newitemsz, newitem, afterrightoff, afterrightoff === minusinfoff)) {
      throw elog(21, $c, 1900, '_bt_split')("failed to add new item to the right sibling while splitting block %u of index \"%s\"", origpagenumber, rel.rd_rel.relname.data);
    }
    afterrightoff = 1 + afterrightoff & 0xffff;
  }
  // We have to grab the original right sibling (if any) and update its prev
  // link.  We are guaranteed that this is deadlock-free, since we couple
  // the locks in the standard order: left to right.
  if (!isrightmost) {
    sbuf = _bt_getbuf(rel, oopaque.btpo_next, BT_WRITE);
    spage = BufferGetPage(sbuf);
    sopaque = BTPageOpaqueData.of((PageValidateSpecialPointer(spage), spage.$add(PageHeaderData.of(spage).pd_special)));
    if (sopaque.btpo_prev !== origpagenumber) {
      throw ereport(21, $c, 1919, '_bt_split')(errcode(33557032), errmsg_internal("right sibling's left-link doesn't match: block %u links to %u instead of expected %u in index \"%s\"", oopaque.btpo_next, sopaque.btpo_prev, origpagenumber, rel.rd_rel.relname.data));
    }
    // Check to see if we can set the SPLIT_END flag in the right-hand
    // split page; this can save some I/O for vacuum since it need not
    // proceed to the right sibling.  We can set the flag if the right
    // sibling has a different cycleid: that means it could not be part of
    // a group of pages that were all split off from the same ancestor
    // page.  If you're confused, imagine that page A splits to A B and
    // then again, yielding A C B, while vacuum is in progress.  Tuples
    // originally in A could now be in either B or C, hence vacuum must
    // examine both pages.  But if D, our right sibling, has a different
    // cycleid then it could not contain any tuples that were in A when
    // the vacuum started.
    if (sopaque.btpo_cycleid !== ropaque.btpo_cycleid) {
      ropaque.btpo_flags |= BTP_SPLIT_END;
    }
  }
  // Right sibling is locked, new siblings are prepared, but original page
  // is not updated yet.
  //
  // NO EREPORT(ERROR) till right sibling is updated.  We can get away with
  // not starting the critical section till here because we haven't been
  // scribbling on the original page yet; see comments above.
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // By here, the original data page has been split into two new halves, and
  // these are correct.  The algorithm requires that the left page never
  // move during a split, so we copy the new left page back on top of the
  // original.  We need to do this before writing the WAL record, so that
  // XLogInsert can WAL log an image of the page if necessary.
  memcpy(origpage, leftpage, BLCKSZ);
  // leftpage, lopaque must not be used below here
  // Move the contents of the right page from its temporary location to the
  // destination buffer, before writing the WAL record.  Unlike the left
  // page, the right page and its opaque area are still needed to complete
  // the update of the page, so reinitialize them.
  rightpage = BufferGetPage(rbuf);
  memcpy(rightpage, rightpage_buf.data, BLCKSZ);
  ropaque = BTPageOpaqueData.of((PageValidateSpecialPointer(rightpage), rightpage.$add(PageHeaderData.of(rightpage).pd_special)));
  MarkBufferDirty(buf);
  MarkBufferDirty(rbuf);
  if (!isrightmost) {
    sopaque.btpo_prev = rightpagenumber;
    MarkBufferDirty(sbuf);
  }
  // Clear INCOMPLETE_SPLIT flag on child if inserting the new item finishes
  // a split
  if (!isleaf) {
    const cpage: Ptr = BufferGetPage(cbuf);
    const cpageop: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(cpage), cpage.$add(PageHeaderData.of(cpage).pd_special)));
    cpageop.btpo_flags &= ~BTP_INCOMPLETE_SPLIT;
    MarkBufferDirty(cbuf);
  }
  // XLOG stuff
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    let xlinfo: number = 0;
    const xlrec = xl_btree_split.alloc();
    xlrec.level = ropaque.btpo_level;
    // See comments below on newitem, orignewitem, and posting lists
    xlrec.firstrightoff = firstrightoff;
    xlrec.newitemoff = newitemoff;
    xlrec.postingoff = 0;
    if (postingoff !== 0 && origpagepostingoff < firstrightoff) {
      xlrec.postingoff = postingoff;
    }
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfBtreeSplit);
    XLogRegisterBuffer(0, buf, REGBUF_STANDARD);
    XLogRegisterBuffer(1, rbuf, REGBUF_WILL_INIT);
    // Log original right sibling, since we've changed its prev-pointer
    if (!isrightmost) {
      XLogRegisterBuffer(2, sbuf, REGBUF_STANDARD);
    }
    if (!isleaf) {
      XLogRegisterBuffer(3, cbuf, REGBUF_STANDARD);
    }
    // Log the new item, if it was inserted on the left page. (If it was
    // put on the right page, we don't need to explicitly WAL log it
    // because it's included with all the other items on the right page.)
    // Show the new item as belonging to the left page buffer, so that it
    // is not stored if XLogInsert decides it needs a full-page image of
    // the left page.  We always store newitemoff in the record, though.
    //
    // The details are sometimes slightly different for page splits that
    // coincide with a posting list split.  If both the replacement
    // posting list and newitem go on the right page, then we don't need
    // to log anything extra, just like the simple !newitemonleft
    // no-posting-split case (postingoff is set to zero in the WAL record,
    // so recovery doesn't need to process a posting list split at all).
    // Otherwise, we set postingoff and log orignewitem instead of
    // newitem, despite having actually inserted newitem.  REDO routine
    // must reconstruct nposting and newitem using _bt_swap_posting().
    //
    // Note: It's possible that our page split point is the point that
    // makes the posting list lastleft and newitem firstright.  This is
    // the only case where we log orignewitem/newitem despite newitem
    // going on the right page.  If XLogInsert decides that it can omit
    // orignewitem due to logging a full-page image of the left page,
    // everything still works out, since recovery only needs to log
    // orignewitem for items on the left page (just like the regular
    // newitem-logged case).
    if (newitemonleft[0] && xlrec.postingoff === 0) {
      XLogRegisterBufData(0, newitem, newitemsz >>> 0);
    } else if (xlrec.postingoff !== 0) {
      XLogRegisterBufData(0, orignewitem, newitemsz >>> 0);
    }
    // Log the left page's new high key
    if (!isleaf) {
      // lefthighkey isn't local copy, get current pointer
      itemid = PageGetItemId(origpage, P_HIKEY);
      lefthighkey = IndexTupleData.of(PageGetItem(origpage, itemid));
    }
    XLogRegisterBufData(0, lefthighkey, alignDown(IndexTupleSize(lefthighkey) + 7, 8) >>> 0);
    // Log the contents of the right page in the format understood by
    // _bt_restore_page().  The whole right page will be recreated.
    //
    // Direct access to page is not good but faster - we should implement
    // some new func in page API.  Note we only store the tuples
    // themselves, knowing that they were inserted in item-number order
    // and so the line pointers can be reconstructed.  See comments for
    // _bt_restore_page().
    XLogRegisterBufData(1, rightpage.$add(PageHeaderData.of(rightpage).pd_upper), PageHeaderData.of(rightpage).pd_special - PageHeaderData.of(rightpage).pd_upper >>> 0);
    xlinfo = (newitemonleft[0] ? XLOG_BTREE_SPLIT_L : XLOG_BTREE_SPLIT_R) & 0xff;
    recptr = XLogInsert(RM_BTREE_ID, xlinfo);
  } else {
    recptr = XLogGetFakeLSN(rel);
  }
  PageSetLSN(origpage, recptr);
  PageSetLSN(rightpage, recptr);
  if (!isrightmost) {
    PageSetLSN(spage, recptr);
  }
  if (!isleaf) {
    PageSetLSN(BufferGetPage(cbuf), recptr);
  }
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // release the old right sibling
  if (!isrightmost) {
    _bt_relbuf(rel, sbuf);
  }
  // release the child
  if (!isleaf) {
    _bt_relbuf(rel, cbuf);
  }
  // be tidy
  if (isleaf) {
    pfree(lefthighkey);
  }
  // split's done
  return rbuf;
}

/**
 * _bt_insert_parent() -- Insert downlink into parent, completing split.
 *
 * On entry, buf and rbuf are the left and right split pages, which we
 * still hold write locks on.  Both locks will be released here.  We
 * release the rbuf lock once we have a write lock on the page that we
 * intend to insert a downlink to rbuf on (i.e. buf's current parent page).
 * The lock on buf is released at the same point as the lock on the parent
 * page, since buf's INCOMPLETE_SPLIT flag must be cleared by the same
 * atomic operation that completes the split by inserting a new downlink.
 *
 * stack - stack showing how we got here.  Will be NULL when splitting true
 *     root, or during concurrent root split, where we can be inefficient
 * isroot - we split the true root
 * isonly - we split a page alone on its level (might have been fast root)
 */
export function _bt_insert_parent(rel: RelationData, heaprel: RelationData, buf: Buffer, rbuf: Buffer, stack: BTStackData, isroot: boolean, isonly: boolean): void {
  // Here we have to do something Lehman and Yao don't talk about: deal with
  // a root split and construction of a new root.  If our stack is empty
  // then we have just split a node on what had been the root level when we
  // descended the tree.  If it was still the root then we perform a
  // new-root construction.  If it *wasn't* the root anymore, search to find
  // the next higher level that someone constructed meanwhile, and find the
  // right place to insert as for the normal case.
  //
  // If we have to search for the parent level, we do so by re-descending
  // from the root.  This is not super-efficient, but it's rare enough not
  // to matter.
  if (isroot) {
    let rootbuf: Buffer = 0;
    // create a new root node one level up and update the metapage
    rootbuf = _bt_newlevel(rel, heaprel, buf, rbuf);
    // release the split buffers
    _bt_relbuf(rel, rootbuf);
    _bt_relbuf(rel, rbuf);
    _bt_relbuf(rel, buf);
  } else {
    const bknum: BlockNumber = BufferGetBlockNumber(buf);
    const rbknum: BlockNumber = BufferGetBlockNumber(rbuf);
    const page: Ptr = BufferGetPage(buf);
    let new_item: IndexTupleData = null;
    let ritem: IndexTupleData = null;
    let pbuf: Buffer = 0;
    if (stack === null) {
      let opaque: BTPageOpaqueData = null;
      elog(13, $c, 2180, '_bt_insert_parent')?.("concurrent ROOT page split");
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      // We should never reach here when a leaf page split takes place
      // despite the insert of newitem being able to apply the fastpath
      // optimization.  Make sure of that with an assertion.
      //
      // This is more of a performance issue than a correctness issue.
      // The fastpath won't have a descent stack.  Using a phony stack
      // here works, but never rely on that.  The fastpath should be
      // rejected within _bt_search_insert() when the rightmost leaf
      // page will split, since it's faster to go through _bt_search()
      // and get a stack in the usual way.
      // Find the leftmost page at the next level up
      pbuf = _bt_get_endpoint(rel, (opaque.btpo_level + 1) >>> 0, false);
      const fakestack = new BTStackData();
      // Set up a phony stack entry pointing there
      stack = fakestack;
      stack.bts_blkno = BufferGetBlockNumber(pbuf);
      stack.bts_offset = InvalidOffsetNumber;
      stack.bts_parent = null;
      _bt_relbuf(rel, pbuf);
    }
    // get high key from left, a strict lower bound for new right page
    ritem = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, P_HIKEY)));
    // form an index tuple that points at the new right page
    new_item = CopyIndexTuple(ritem);
    BTreeTupleSetDownLink(new_item, rbknum);
    // Re-find and write lock the parent of buf.
    //
    // It's possible that the location of buf's downlink has changed since
    // our initial _bt_search() descent.  _bt_getstackbuf() will detect
    // and recover from this, updating the stack, which ensures that the
    // new downlink will be inserted at the correct offset. Even buf's
    // parent may have changed.
    pbuf = _bt_getstackbuf(rel, heaprel, stack, bknum);
    // Unlock the right child.  The left child will be unlocked in
    // _bt_insertonpg().
    //
    // Unlocking the right child must be delayed until here to ensure that
    // no concurrent VACUUM operation can become confused.  Page deletion
    // cannot be allowed to fail to re-find a downlink for the rbuf page.
    // (Actually, this is just a vestige of how things used to work.  The
    // page deletion code is expected to check for the INCOMPLETE_SPLIT
    // flag on the left child.  It won't attempt deletion of the right
    // child until the split is complete.  Despite all this, we opt to
    // conservatively delay unlocking the right child until here.)
    _bt_relbuf(rel, rbuf);
    if (pbuf === InvalidBuffer) {
      throw ereport(21, $c, 2243, '_bt_insert_parent')(errcode(33557032), errmsg_internal("failed to re-find parent key in index \"%s\" for split pages %u/%u", rel.rd_rel.relname.data, bknum, rbknum));
    }
    // Recursively insert into the parent
    _bt_insertonpg(rel, heaprel, null, pbuf, buf, stack.bts_parent, new_item, alignDown(IndexTupleSize(new_item) + 7, 8), stack.bts_offset + 1 & 0xffff, 0, isonly);
    // be tidy
    pfree(new_item);
  }
}

/**
 * _bt_finish_split() -- Finish an incomplete split
 *
 * A crash or other failure can leave a split incomplete.  The insertion
 * routines won't allow to insert on a page that is incompletely split.
 * Before inserting on such a page, call _bt_finish_split().
 *
 * On entry, 'lbuf' must be locked in write-mode.  On exit, it is unlocked
 * and unpinned.
 *
 * Caller must provide a valid heaprel, since finishing a page split requires
 * allocating a new page if and when the parent page splits in turn.
 */
export function _bt_finish_split(rel: RelationData, heaprel: RelationData, lbuf: Buffer, stack: BTStackData): void {
  const lpage: Ptr = BufferGetPage(lbuf);
  const lpageop: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(lpage), lpage.$add(PageHeaderData.of(lpage).pd_special)));
  let rbuf: Buffer = 0;
  let rpage: Ptr = null;
  let rpageop: BTPageOpaqueData = null;
  let wasroot: boolean = false;
  let wasonly: boolean = false;
  // Lock right sibling, the one missing the downlink
  rbuf = _bt_getbuf(rel, lpageop.btpo_next, BT_WRITE);
  rpage = BufferGetPage(rbuf);
  rpageop = BTPageOpaqueData.of((PageValidateSpecialPointer(rpage), rpage.$add(PageHeaderData.of(rpage).pd_special)));
  // Could this be a root split?
  if (stack === null) {
    let metabuf: Buffer = 0;
    let metapg: Ptr = null;
    let metad: BTMetaPageData = null;
    // acquire lock on the metapage
    metabuf = _bt_getbuf(rel, BTREE_METAPAGE, BT_WRITE);
    metapg = BufferGetPage(metabuf);
    metad = BTMetaPageData.of(PageGetContents(metapg));
    wasroot = metad.btm_root === BufferGetBlockNumber(lbuf);
    _bt_relbuf(rel, metabuf);
  } else {
    wasroot = false;
  }
  // Was this the only page on the level before split?
  wasonly = lpageop.btpo_prev === 0 && rpageop.btpo_next === 0;
  if (testing) {
    InjectionPointRun($("nbtree-finish-incomplete-split"), null);
  }
  elog(14, $c, 2313, '_bt_finish_split')?.("finishing incomplete split of %u/%u", BufferGetBlockNumber(lbuf), BufferGetBlockNumber(rbuf));
  _bt_insert_parent(rel, heaprel, lbuf, rbuf, stack, wasroot, wasonly);
}

/**
 * _bt_getstackbuf() -- Walk back up the tree one step, and find the pivot
 *            tuple whose downlink points to child page.
 *
 *   Caller passes child's block number, which is used to identify
 *   associated pivot tuple in parent page using a linear search that
 *   matches on pivot's downlink/block number.  The expected location of
 *   the pivot tuple is taken from the stack one level above the child
 *   page.  This is used as a starting point.  Insertions into the
 *   parent level could cause the pivot tuple to move right; deletions
 *   could cause it to move left, but not left of the page we previously
 *   found it on.
 *
 *   Caller can use its stack to relocate the pivot tuple/downlink for
 *   any same-level page to the right of the page found by its initial
 *   descent.  This is necessary because of the possibility that caller
 *   moved right to recover from a concurrent page split.  It's also
 *   convenient for certain callers to be able to step right when there
 *   wasn't a concurrent page split, while still using their original
 *   stack.  For example, the checkingunique _bt_doinsert() case may
 *   have to step right when there are many physical duplicates, and its
 *   scantid forces an insertion to the right of the "first page the
 *   value could be on".  (This is also relied on by all of our callers
 *   when dealing with !heapkeyspace indexes.)
 *
 *   Returns write-locked parent page buffer, or InvalidBuffer if pivot
 *   tuple not found (should not happen).  Adjusts bts_blkno &
 *   bts_offset if changed.  Page split caller should insert its new
 *   pivot tuple for its new right sibling page on parent page, at the
 *   offset number bts_offset + 1.
 */
export function _bt_getstackbuf(rel: RelationData, heaprel: RelationData, stack: BTStackData, child: BlockNumber): Buffer {
  let blkno: BlockNumber = 0;
  let start: OffsetNumber = 0;
  blkno = stack.bts_blkno;
  start = stack.bts_offset;
  for (;;) {
    let buf: Buffer = 0;
    let page: Ptr = null;
    let opaque: BTPageOpaqueData = null;
    buf = _bt_getbuf(rel, blkno, BT_WRITE);
    page = BufferGetPage(buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if ((opaque.btpo_flags & 128) !== 0) {
      _bt_finish_split(rel, heaprel, buf, stack.bts_parent);
      continue;
    }
    if (!((opaque.btpo_flags & 20) !== 0)) {
      let offnum: OffsetNumber = 0;
      let minoff: OffsetNumber = 0;
      let maxoff: OffsetNumber = 0;
      let itemid: ItemIdData = null;
      let item: IndexTupleData = null;
      minoff = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
      maxoff = PageGetMaxOffsetNumber(page);
      // start = InvalidOffsetNumber means "search the whole page". We
      // need this test anyway due to possibility that page has a high
      // key now when it didn't before.
      if (start < minoff) {
        start = minoff;
      }
      // Need this check too, to guard against possibility that page
      // split since we visited it originally.
      if (start > maxoff) {
        start = 1 + maxoff & 0xffff;
      }
      // These loops will check every item on the page --- but in an
      // order that's attuned to the probability of where it actually
      // is.  Scan to the right first, then to the left.
      for (offnum = start; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
        itemid = PageGetItemId(page, offnum);
        item = IndexTupleData.of(PageGetItem(page, itemid));
        if (BTreeTupleGetDownLink(item) === child) {
          // Return accurate pointer to where link is now
          stack.bts_blkno = blkno;
          stack.bts_offset = offnum;
          return buf;
        }
      }
      for (offnum = -1 + start & 0xffff; offnum >= minoff; offnum = -1 + offnum & 0xffff) {
        itemid = PageGetItemId(page, offnum);
        item = IndexTupleData.of(PageGetItem(page, itemid));
        if (BTreeTupleGetDownLink(item) === child) {
          // Return accurate pointer to where link is now
          stack.bts_blkno = blkno;
          stack.bts_offset = offnum;
          return buf;
        }
      }
    }
    // The item we're looking for moved right at least one page.
    //
    // Lehman and Yao couple/chain locks when moving right here, which we
    // can avoid.  See nbtree/README.
    if (opaque.btpo_next === 0) {
      _bt_relbuf(rel, buf);
      return InvalidBuffer;
    }
    blkno = opaque.btpo_next;
    start = InvalidOffsetNumber;
    _bt_relbuf(rel, buf);
  }
}

/** _bt_freestack() -- free a retracement stack made by _bt_search_insert. */
export function _bt_freestack(stack: BTStackData): void {
  let ostack: BTStackData = null;
  while (stack !== null) {
    ostack = stack;
    stack = stack.bts_parent;
    pfree(ostack);
  }
}

/**
 * _bt_newlevel() -- Create a new level above root page.
 *
 *   We've just split the old root page and need to create a new one.
 *   In order to do this, we add a new root page to the file, then lock
 *   the metadata page and update it.  This is guaranteed to be deadlock-
 *   free, because all readers release their locks on the metadata page
 *   before trying to lock the root, and all writers lock the root before
 *   trying to lock the metadata page.  We have a write lock on the old
 *   root page, so we have not introduced any cycles into the waits-for
 *   graph.
 *
 *   On entry, lbuf (the old root) and rbuf (its new peer) are write-
 *   locked. On exit, a new root page exists with entries for the
 *   two new children, metapage is updated and unlocked/unpinned.
 *   The new root buffer is returned to caller which has to unlock/unpin
 *   lbuf, rbuf & rootbuf.
 */
export function _bt_newlevel(rel: RelationData, heaprel: RelationData, lbuf: Buffer, rbuf: Buffer): Buffer {
  let rootbuf: Buffer = 0;
  let lpage: Ptr = null;
  let rootpage: Ptr = null;
  let lbkno: BlockNumber = 0;
  let rbkno: BlockNumber = 0;
  let rootblknum: BlockNumber = 0;
  let rootopaque: BTPageOpaqueData = null;
  let lopaque: BTPageOpaqueData = null;
  let itemid: ItemIdData = null;
  let item: IndexTupleData = null;
  let left_item: IndexTupleData = null;
  let left_item_sz: number = 0;
  let right_item: IndexTupleData = null;
  let right_item_sz: number = 0;
  let metabuf: Buffer = 0;
  let metapg: Ptr = null;
  let metad: BTMetaPageData = null;
  let recptr: XLogRecPtr = 0;
  lbkno = BufferGetBlockNumber(lbuf);
  rbkno = BufferGetBlockNumber(rbuf);
  lpage = BufferGetPage(lbuf);
  lopaque = BTPageOpaqueData.of((PageValidateSpecialPointer(lpage), lpage.$add(PageHeaderData.of(lpage).pd_special)));
  // get a new root page
  rootbuf = _bt_allocbuf(rel, heaprel);
  rootpage = BufferGetPage(rootbuf);
  rootblknum = BufferGetBlockNumber(rootbuf);
  // acquire lock on the metapage
  metabuf = _bt_getbuf(rel, BTREE_METAPAGE, BT_WRITE);
  metapg = BufferGetPage(metabuf);
  metad = BTMetaPageData.of(PageGetContents(metapg));
  // Create downlink item for left page (old root).  The key value used is
  // "minus infinity", a sentinel value that's reliably less than any real
  // key value that could appear in the left page.
  left_item_sz = sizeof(IndexTupleData);
  left_item = IndexTupleData.palloc(left_item_sz);
  left_item.t_info = left_item_sz & 0xffff;
  BTreeTupleSetDownLink(left_item, lbkno);
  BTreeTupleSetNAtts(left_item, 0, false);
  // Create downlink item for right page.  The key for it is obtained from
  // the "high key" position in the left page.
  itemid = PageGetItemId(lpage, P_HIKEY);
  right_item_sz = itemid.lp_len;
  item = IndexTupleData.of(PageGetItem(lpage, itemid));
  right_item = CopyIndexTuple(item);
  BTreeTupleSetDownLink(right_item, rbkno);
  // NO EREPORT(ERROR) from here till newroot op is logged
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // upgrade metapage if needed
  if (metad.btm_version < BTREE_NOVAC_VERSION) {
    _bt_upgrademetapage(metapg);
  }
  // set btree special data
  rootopaque = BTPageOpaqueData.of((PageValidateSpecialPointer(rootpage), rootpage.$add(PageHeaderData.of(rootpage).pd_special)));
  rootopaque.btpo_prev = rootopaque.btpo_next = P_NONE;
  rootopaque.btpo_flags = BTP_ROOT;
  rootopaque.btpo_level = (BTPageOpaqueData.of((PageValidateSpecialPointer(lpage), lpage.$add(PageHeaderData.of(lpage).pd_special))).btpo_level + 1) >>> 0;
  rootopaque.btpo_cycleid = 0;
  // update metapage data
  metad.btm_root = rootblknum;
  metad.btm_level = rootopaque.btpo_level;
  metad.btm_fastroot = rootblknum;
  metad.btm_fastlevel = rootopaque.btpo_level;
  // Insert the left page pointer into the new root page.  The root page is
  // the rightmost page on its level so there is no "high key" in it; the
  // two items will go into positions P_HIKEY and P_FIRSTKEY.
  //
  // Note: we *must* insert the two items in item-number order, for the
  // benefit of _bt_restore_page().
  if (PageAddItemExtended(rootpage, left_item, left_item_sz, 1, 0) === InvalidOffsetNumber) {
    throw elog(24, $c, 2580, '_bt_newlevel')("failed to add leftkey to new root page while splitting block %u of index \"%s\"", BufferGetBlockNumber(lbuf), rel.rd_rel.relname.data);
  }
  // insert the right page pointer into the new root page.
  if (PageAddItemExtended(rootpage, right_item, right_item_sz, 2, 0) === InvalidOffsetNumber) {
    throw elog(24, $c, 2591, '_bt_newlevel')("failed to add rightkey to new root page while splitting block %u of index \"%s\"", BufferGetBlockNumber(lbuf), rel.rd_rel.relname.data);
  }
  // Clear the incomplete-split flag in the left child
  lopaque.btpo_flags &= ~BTP_INCOMPLETE_SPLIT;
  MarkBufferDirty(lbuf);
  MarkBufferDirty(rootbuf);
  MarkBufferDirty(metabuf);
  // XLOG stuff
  if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
    const xlrec = xl_btree_newroot.alloc();
    xlrec.rootblk = rootblknum;
    xlrec.level = metad.btm_level;
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfBtreeNewroot);
    XLogRegisterBuffer(0, rootbuf, REGBUF_WILL_INIT);
    XLogRegisterBuffer(1, lbuf, REGBUF_STANDARD);
    XLogRegisterBuffer(2, metabuf, REGBUF_WILL_INIT | REGBUF_STANDARD);
    const md = xl_btree_metadata.alloc();
    md.version = metad.btm_version;
    md.root = rootblknum;
    md.level = metad.btm_level;
    md.fastroot = rootblknum;
    md.fastlevel = metad.btm_level;
    md.last_cleanup_num_delpages = metad.btm_last_cleanup_num_delpages;
    md.allequalimage = metad.btm_allequalimage;
    XLogRegisterBufData(2, md, xl_btree_metadata.$size);
    // Direct access to page is not good but faster - we should implement
    // some new func in page API.
    XLogRegisterBufData(0, rootpage.$add(PageHeaderData.of(rootpage).pd_upper), PageHeaderData.of(rootpage).pd_special - PageHeaderData.of(rootpage).pd_upper >>> 0);
    recptr = XLogInsert(RM_BTREE_ID, XLOG_BTREE_NEWROOT);
  } else {
    recptr = XLogGetFakeLSN(rel);
  }
  PageSetLSN(lpage, recptr);
  PageSetLSN(rootpage, recptr);
  PageSetLSN(metapg, recptr);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  // done with metapage
  _bt_relbuf(rel, metabuf);
  pfree(left_item);
  pfree(right_item);
  return rootbuf;
}

/**
 * _bt_pgaddtup() -- add a data item to a particular page during split.
 *
 *   The difference between this routine and a bare PageAddItem call is
 *   that this code can deal with the first data item on an internal btree
 *   page in passing.  This data item (which is called "firstright" within
 *   _bt_split()) has a key that must be treated as minus infinity after
 *   the split.  Therefore, we truncate away all attributes when caller
 *   specifies it's the first data item on page (downlink is not changed,
 *   though).  This extra step is only needed for the right page of an
 *   internal page split.  There is no need to do this for the first data
 *   item on the existing/left page, since that will already have been
 *   truncated during an earlier page split.
 *
 *   See _bt_split() for a high level explanation of why we truncate here.
 *   Note that this routine has nothing to do with suffix truncation,
 *   despite using some of the same infrastructure.
 */
export function _bt_pgaddtup(page: Ptr, itemsize: number, itup: IndexTupleData, itup_off: OffsetNumber, newfirstdataitem: boolean): boolean {
  if (newfirstdataitem) {
    let trunctuple = IndexTupleData.alloc();
    setPlain(trunctuple, itup, 8);
    trunctuple.t_info = sizeof(IndexTupleData);
    BTreeTupleSetNAtts(trunctuple, 0, false);
    itup = trunctuple;
    itemsize = sizeof(IndexTupleData);
  }
  if (PageAddItemExtended(page, itup, itemsize, itup_off, 0) === 0) {
    return false;
  }
  return true;
}

/**
 * _bt_delete_or_dedup_one_page - Try to avoid a leaf page split.
 *
 * There are three operations performed here: simple index deletion, bottom-up
 * index deletion, and deduplication.  If all three operations fail to free
 * enough space for the incoming item then caller will go on to split the
 * page.  We always consider simple deletion first.  If that doesn't work out
 * we consider alternatives.  Callers that only want us to consider simple
 * deletion (without any fallback) ask for that using the 'simpleonly'
 * argument.
 *
 * We usually pick only one alternative "complex" operation when simple
 * deletion alone won't prevent a page split.  The 'checkingunique',
 * 'uniquedup', and 'indexUnchanged' arguments are used for that.
 *
 * Note: We used to only delete LP_DEAD items when the BTP_HAS_GARBAGE page
 * level flag was found set.  The flag was useful back when there wasn't
 * necessarily one single page for a duplicate tuple to go on (before heap TID
 * became a part of the key space in version 4 indexes).  But we don't
 * actually look at the flag anymore (it's not a gating condition for our
 * caller).  That would cause us to miss tuples that are safe to delete,
 * without getting any benefit in return.  We know that the alternative is to
 * split the page; scanning the line pointer array in passing won't have
 * noticeable overhead.  (We still maintain the BTP_HAS_GARBAGE flag despite
 * all this because !heapkeyspace indexes must still do a "getting tired"
 * linear search, and so are likely to get some benefit from using it as a
 * gating condition.)
 */
export function _bt_delete_or_dedup_one_page(rel: RelationData, heapRel: RelationData, insertstate: BTInsertStateData, simpleonly: boolean, checkingunique: boolean, uniquedup: boolean, indexUnchanged: boolean): void {
  let ndeletable: number = 0;
  let offnum: OffsetNumber = 0;
  let minoff: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  const buffer: Buffer = insertstate.buf;
  const itup_key: BTScanInsertData = insertstate.itup_key;
  const page: Ptr = BufferGetPage(buffer);
  const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  // Scan over all items to see which ones need to be deleted according to
  // LP_DEAD flags.  We'll usually manage to delete a few extra items that
  // are not marked LP_DEAD in passing.  Often the extra items that actually
  // end up getting deleted are items that would have had their LP_DEAD bit
  // set before long anyway (if we opted not to include them as extras).
  minoff = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
  maxoff = PageGetMaxOffsetNumber(page);
  const deletable = numbers(Uint16Array, 408);
  for (offnum = minoff; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemId: ItemIdData = PageGetItemId(page, offnum);
    if ((itemId.lp_flags | 0) === 3) {
      deletable[ndeletable++] = offnum;
    }
  }
  if (ndeletable > 0) {
    _bt_simpledel_pass(rel, buffer, heapRel, deletable, ndeletable, insertstate.itup, minoff, maxoff);
    insertstate.bounds_valid = false;
    // Return when a page split has already been avoided
    if (PageGetFreeSpace(page) >= insertstate.itemsz) {
      return;
    }
    // Might as well assume duplicates (if checkingunique)
    uniquedup = true;
  }
  // We're done with simple deletion.  Return early with callers that only
  // call here so that simple deletion can be considered.  This includes
  // callers that explicitly ask for this and checkingunique callers that
  // probably don't have any version churn duplicates on the page.
  //
  // Note: The page's BTP_HAS_GARBAGE hint flag may still be set when we
  // return at this point (or when we go on the try either or both of our
  // other strategies and they also fail).  We do not bother expending a
  // separate write to clear it, however.  Caller will definitely clear it
  // when it goes on to split the page (note also that the deduplication
  // process will clear the flag in passing, just to keep things tidy).
  if (simpleonly || checkingunique && !uniquedup) {
    return;
  }
  // Assume bounds about to be invalidated (this is almost certain now)
  insertstate.bounds_valid = false;
  // Perform bottom-up index deletion pass when executor hint indicated that
  // incoming item is logically unchanged, or for a unique index that is
  // known to have physical duplicates for some other reason.  (There is a
  // large overlap between these two cases for a unique index.  It's worth
  // having both triggering conditions in order to apply the optimization in
  // the event of successive related INSERT and DELETE statements.)
  //
  // We'll go on to do a deduplication pass when a bottom-up pass fails to
  // delete an acceptable amount of free space (a significant fraction of
  // the page, or space for the new item, whichever is greater).
  //
  // Note: Bottom-up index deletion uses the same equality/equivalence
  // routines as deduplication internally.  However, it does not merge
  // together index tuples, so the same correctness considerations do not
  // apply.  We deliberately omit an index-is-allequalimage test here.
  if ((indexUnchanged || uniquedup) && _bt_bottomupdel_pass(rel, buffer, heapRel, insertstate.itemsz)) {
    return;
  }
  // Perform deduplication pass (when enabled and index-is-allequalimage)
  if ((rel.rd_options ? +BTOptions.of(rel.rd_options).deduplicate_items : 1) !== 0 && itup_key.allequalimage) {
    _bt_dedup_pass(rel, buffer, insertstate.itup, insertstate.itemsz, indexUnchanged || uniquedup);
  }
}

/**
 * _bt_simpledel_pass - Simple index tuple deletion pass.
 *
 * We delete all LP_DEAD-set index tuples on a leaf page.  The offset numbers
 * of all such tuples are determined by caller (caller passes these to us as
 * its 'deletable' argument).
 *
 * We might also delete extra index tuples that turn out to be safe to delete
 * in passing (though they must be cheap to check in passing to begin with).
 * There is no certainty that any extra tuples will be deleted, though.  The
 * high level goal of the approach we take is to get the most out of each call
 * here (without noticeably increasing the per-call overhead compared to what
 * we need to do just to be able to delete the page's LP_DEAD-marked index
 * tuples).
 *
 * The number of extra index tuples that turn out to be deletable might
 * greatly exceed the number of LP_DEAD-marked index tuples due to various
 * locality related effects.  For example, it's possible that the total number
 * of table blocks (pointed to by all TIDs on the leaf page) is naturally
 * quite low, in which case we might end up checking if it's possible to
 * delete _most_ index tuples on the page (without the tableam needing to
 * access additional table blocks).  The tableam will sometimes stumble upon
 * _many_ extra deletable index tuples in indexes where this pattern is
 * common.
 *
 * See nbtree/README for further details on simple index tuple deletion.
 */
export function _bt_simpledel_pass(rel: RelationData, buffer: Buffer, heapRel: RelationData, deletable: Arr<OffsetNumber>, ndeletable: number, newitem: IndexTupleData, minoff: OffsetNumber, maxoff: OffsetNumber): void {
  const page: Ptr = BufferGetPage(buffer);
  let deadblocks: Arr<BlockNumber> = null;
  const ndeadblocks = [0];
  let offnum: OffsetNumber = 0;
  // Get array of table blocks pointed to by LP_DEAD-set tuples
  deadblocks = _bt_deadblocks(page, deletable, ndeletable, newitem, ndeadblocks);
  const delstate = new TM_IndexDeleteOp();
  // Initialize tableam state that describes index deletion operation
  delstate.irel = rel;
  delstate.iblknum = BufferGetBlockNumber(buffer);
  delstate.bottomup = false;
  delstate.bottomupfreespace = 0;
  delstate.ndeltids = 0;
  delstate.deltids = lazyObjs(TM_IndexDelete);
  delstate.status = lazyObjs(TM_IndexStatus);
  for (offnum = minoff; offnum <= maxoff; offnum = 1 + offnum & 0xffff) {
    const itemid: ItemIdData = PageGetItemId(page, offnum);
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
    let odeltid: TM_IndexDelete = TM_IndexDelete.at(delstate.deltids, delstate.ndeltids);
    let ostatus: TM_IndexStatus = TM_IndexStatus.at(delstate.status, delstate.ndeltids);
    const tidblock = scalarBox("u32", 0);
    let match: any = null;
    if (!BTreeTupleIsPosting(itup)) {
      tidblock[0] = ItemPointerGetBlockNumber(itup);
      match = bsearch(typed(tidblock, "u32"), typed(deadblocks, "u32"), ndeadblocks[0], 4, _bt_blk_cmp);
      if (match === null) {
        continue;
      }
      // TID's table block is among those pointed to by the TIDs from
      // LP_DEAD-bit set tuples on page -- add TID to deltids
      setPlain(odeltid.tid, itup, 6);
      odeltid.id = toInt16(delstate.ndeltids);
      ostatus.idxoffnum = offnum;
      ostatus.knowndeletable = (itemid.lp_flags | 0) === 3;
      ostatus.promising = false; // unused
      ostatus.freespace = 0; // unused
      delstate.ndeltids++;
    } else {
      const nitem: number = BTreeTupleGetNPosting(itup);
      for (let p: number = 0; p < nitem; p++) {
        const tid: ItemPointerData = BTreeTupleGetPostingN(itup, p);
        tidblock[0] = ItemPointerGetBlockNumber(tid);
        match = bsearch(typed(tidblock, "u32"), typed(deadblocks, "u32"), ndeadblocks[0], 4, _bt_blk_cmp);
        if (match === null) {
          continue;
        }
        // TID's table block is among those pointed to by the TIDs
        // from LP_DEAD-bit set tuples on page -- add TID to deltids
        setPlain(odeltid.tid, tid, 6);
        odeltid.id = toInt16(delstate.ndeltids);
        ostatus.idxoffnum = offnum;
        ostatus.knowndeletable = (itemid.lp_flags | 0) === 3;
        ostatus.promising = false; // unused
        ostatus.freespace = 0; // unused
        odeltid = TM_IndexDelete.at(odeltid, 1);
        ostatus = TM_IndexStatus.at(ostatus, 1);
        delstate.ndeltids++;
      }
    }
  }
  pfree(typed(deadblocks, "u32"));
  // Physically delete LP_DEAD tuples (plus any delete-safe extra TIDs)
  _bt_delitems_delete_check(rel, buffer, heapRel, delstate);
  pfree(delstate.deltids);
  pfree(delstate.status);
}

/**
 * _bt_deadblocks() -- Get LP_DEAD related table blocks.
 *
 * Builds sorted and unique-ified array of table block numbers from index
 * tuple TIDs whose line pointers are marked LP_DEAD.  Also adds the table
 * block from incoming newitem just in case it isn't among the LP_DEAD-related
 * table blocks.
 *
 * Always counting the newitem's table block as an LP_DEAD related block makes
 * sense because the cost is consistently low; it is practically certain that
 * the table block will not incur a buffer miss in tableam.  On the other hand
 * the benefit is often quite high.  There is a decent chance that there will
 * be some deletable items from this block, since in general most garbage
 * tuples became garbage in the recent past (in many cases this won't be the
 * first logical row that core code added to/modified in table block
 * recently).
 *
 * Returns final array, and sets *nblocks to its final size for caller.
 */
export function _bt_deadblocks(page: Ptr, deletable: Arr<OffsetNumber>, ndeletable: number, newitem: IndexTupleData, nblocks: Arr<number>): Arr<BlockNumber> {
  let spacentids: number = 0;
  let ntids: number = 0;
  let tidblocks: Arr<BlockNumber> = null;
  // Accumulate each TID's block in array whose initial size has space for
  // one table block per LP_DEAD-set tuple (plus space for the newitem table
  // block).  Array will only need to grow when there are LP_DEAD-marked
  // posting list tuples (which is not that common).
  spacentids = ndeletable + 1;
  ntids = 0;
  tidblocks = numbers(Uint32Array, spacentids);
  // First add the table block for the incoming newitem.  This is the one
  // case where simple deletion can visit a table block that doesn't have
  // any known deletable items.
  tidblocks[ntids++] = ItemPointerGetBlockNumber(newitem);
  for (let i: number = 0; i < ndeletable; i++) {
    const itemid: ItemIdData = PageGetItemId(page, deletable[i]);
    const itup: IndexTupleData = IndexTupleData.of(PageGetItem(page, itemid));
    if (!BTreeTupleIsPosting(itup)) {
      if (ntids + 1 > spacentids) {
        spacentids = spacentids * 2;
        tidblocks = reallocArr(tidblocks, "u32", 4 * spacentids);
      }
      tidblocks[ntids++] = ItemPointerGetBlockNumber(itup);
    } else {
      const nposting: number = BTreeTupleGetNPosting(itup);
      if (ntids + nposting > spacentids) {
        spacentids = spacentids * 2 > ntids + nposting ? spacentids * 2 : ntids + nposting;
        tidblocks = reallocArr(tidblocks, "u32", 4 * spacentids);
      }
      for (let j: number = 0; j < nposting; j++) {
        const tid: ItemPointerData = BTreeTupleGetPostingN(itup, j);
        tidblocks[ntids++] = ItemPointerGetBlockNumber(tid);
      }
    }
  }
  pg_qsort(typed(tidblocks, "u32"), ntids, 4, _bt_blk_cmp);
  nblocks[0] = qunique(typed(tidblocks, "u32"), ntids, 4, _bt_blk_cmp) | 0;
  return tidblocks;
}

/** _bt_blk_cmp() -- qsort comparison function for _bt_simpledel_pass */
export function _bt_blk_cmp(arg1: any, arg2: any): number {
  const b1: BlockNumber = asArr(arg1, "u32")[0];
  const b2: BlockNumber = asArr(arg2, "u32")[0];
  return pg_cmp_u32(b1, b2);
}
