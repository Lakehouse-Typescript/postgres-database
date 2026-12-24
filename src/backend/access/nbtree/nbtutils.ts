// nbtutils.c
//   Utility code for Postgres btree implementation.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/nbtree/nbtutils.c
import { index_truncate_tuple } from '../common/indextuple.ts';
import { build_reloptions } from '../common/reloptions.ts';
import { ScanKeyEntryInitializeWithInfo } from '../common/scankey.ts';
import { index_getprocinfo } from '../index/indexam.ts';
import { _bt_getbuf, _bt_lockbuf, _bt_metaversion, _bt_relbuf, _bt_unlockbuf } from './nbtpage.ts';
import { BufferBeginSetHintBits, BufferFinishSetHintBits, BufferGetLSNAtomic } from '../../storage/buffer/bufmgr.ts';
import { ShmemRequestStructWithOpts } from '../../storage/ipc/shmem.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { datum_image_eq } from '../../utils/adt/datum.ts';
import { get_opfamily_proc } from '../../utils/cache/lsyscache.ts';
import { errtableconstraint } from '../../utils/cache/relcache.ts';
import { errcode, errdetail, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall2Coll, OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { MaxBackends } from '../../utils/init/globals.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { AMPROP_RETURNABLE } from '../../../include/access/amapi.ts';
import { INDEX_SIZE_MASK, IndexTupleData } from '../../../include/access/itup.ts';
import { IndexTupleSize, index_getattr } from '../../../include/access/itup.inline.ts';
import { BTEQUALIMAGE_PROC, BTMaxItemSize, BTMaxItemSizeNoHeapTid, BTORDER_PROC, BTOptions, BTP_HAS_GARBAGE, BTPageOpaqueData, BTScanInsertData, BTScanPosItem, BT_PIVOT_HEAP_TID_ATTR, BT_READ, MAX_BT_CYCLE_ID, PROGRESS_BTREE_PHASE_INDEXBUILD_TABLESCAN, PROGRESS_BTREE_PHASE_LEAF_LOAD, PROGRESS_BTREE_PHASE_PERFORMSORT_1, PROGRESS_BTREE_PHASE_PERFORMSORT_2, P_HIKEY, SK_BT_INDOPTION_SHIFT } from '../../../include/access/nbtree.ts';
import { BTreeTupleGetHeapTID, BTreeTupleGetMaxHeapTID, BTreeTupleGetNPosting, BTreeTupleGetPostingN, BTreeTupleGetPostingOffset, BTreeTupleIsPivot, BTreeTupleIsPosting, BTreeTupleSetNAtts } from '../../../include/access/nbtree.inline.ts';
import { RELOPT_KIND_BTREE, RELOPT_TYPE_BOOL, RELOPT_TYPE_INT, RELOPT_TYPE_REAL, relopt_parse_elt } from '../../../include/access/reloptions.ts';
import { SK_ISNULL, ScanKeyData } from '../../../include/access/skey.ts';
import { InvalidStrategy } from '../../../include/access/stratnum.ts';
import { TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { PROGRESS_CREATEIDX_SUBPHASE_INITIALIZE } from '../../../include/commands/progress.ts';
import { pg_cmp_s32 } from '../../../include/common/int.inline.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { BufferGetPage } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerGetBlockNumber, ItemPointerGetOffsetNumber, ItemPointerGetOffsetNumberNoCheck } from '../../../include/storage/itemptr.inline.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { LockRelId } from '../../../include/utils/rel.ts';
import { $, Arr, Datum, Mem, Ptr, View, alignDown, allocOf, allocator, asArr, asView, bare, firstOf, globalRef, memcpy, or64, reserve, reserved, setArr, setPlain, signed64, sizeof, struct, structArray, toInt16, typed, viewRef } from '../../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_qsort, qunique } from '../../../runtime/sort.ts';
import { time } from '../../../runtime/sys.ts';
import type { IndexAMProperty } from '../../../include/access/amapi.ts';
import type { BTCycleId, BTScanOpaqueData } from '../../../include/access/nbtree.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FmgrInfo } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class BTOneVacInfo extends bare(LockRelId) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** cycle ID for its active VACUUM */
  get cycleid(): BTCycleId { return this.$m.getU16(this.$o + 8); }
  set cycleid(v: BTCycleId) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): BTOneVacInfo { return p === null || p.constructor === BTOneVacInfo ? p : p.$m !== undefined ? new BTOneVacInfo(p.$m, p.$o) : asView(BTOneVacInfo, p); }
  static at(p: Ptr, i: number): BTOneVacInfo { return new BTOneVacInfo(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): BTOneVacInfo { return new BTOneVacInfo(p.$m, p.$o + n); }
  static alloc(n: number = 12): BTOneVacInfo { const o = reserve(n); return new BTOneVacInfo(reserved, o); }
  static palloc(n: number = 12): BTOneVacInfo { const o = allocator.take(allocator.current(), n); return new BTOneVacInfo(reserved, o); }
  static $size = 12;
}

export class BTVacInfo extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** cycle ID most recently assigned */
  get cycle_ctr(): BTCycleId { return this.$m.getU16(this.$o); }
  set cycle_ctr(v: BTCycleId) { this.$m.setU16(this.$o, v); }
  /** number of currently active VACUUMs */
  get num_vacuums(): number { return this.$m.getI32(this.$o + 4); }
  set num_vacuums(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** allocated length of vacuums[] array */
  get max_vacuums(): number { return this.$m.getI32(this.$o + 8); }
  set max_vacuums(v: number) { this.$m.setI32(this.$o + 8, v); }
  get vacuums(): BTOneVacInfo { return new BTOneVacInfo(this.$m, this.$o + 12); }
  set vacuums(v: BTOneVacInfo) { setArr(this.vacuums, v, -1); }
  static of(p: any): BTVacInfo { return p === null || p.constructor === BTVacInfo ? p : p.$m !== undefined ? new BTVacInfo(p.$m, p.$o) : asView(BTVacInfo, p); }
  static at(p: Ptr, i: number): BTVacInfo { return new BTVacInfo(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): BTVacInfo { return new BTVacInfo(p.$m, p.$o + n); }
  static alloc(n: number = 12): BTVacInfo { const o = reserve(n); return new BTVacInfo(reserved, o); }
  static palloc(n: number = 12): BTVacInfo { const o = allocator.take(allocator.current(), n); return new BTVacInfo(reserved, o); }
  static $size = 12;
}

/** For error reports. */
const $c = 'nbtutils.c';

/**
 * _bt_mkscankey
 *   Build an insertion scan key that contains comparison data from itup
 *   as well as comparator routines appropriate to the key datatypes.
 *
 *   The result is intended for use with _bt_compare() and _bt_truncate().
 *   Callers that don't need to fill out the insertion scankey arguments
 *   (e.g. they use an ad-hoc comparison routine, or only need a scankey
 *   for _bt_truncate()) can pass a NULL index tuple.  The scankey will
 *   be initialized as if an "all truncated" pivot tuple was passed
 *   instead.
 *
 *   Note that we may occasionally have to share lock the metapage to
 *   determine whether or not the keys in the index are expected to be
 *   unique (i.e. if this is a "heapkeyspace" index).  We assume a
 *   heapkeyspace index when caller passes a NULL tuple, allowing index
 *   build callers to avoid accessing the non-existent metapage.  We
 *   also assume that the index is _not_ allequalimage when a NULL tuple
 *   is passed; CREATE INDEX callers call _bt_allequalimage() to set the
 *   field themselves.
 */
export function _bt_mkscankey(rel: RelationData, itup: IndexTupleData): BTScanInsertData {
  let key: BTScanInsertData = null;
  let skey: ScanKeyData = null;
  let itupdesc: TupleDescData = null;
  let indnkeyatts: number = 0;
  let indoption: Arr<number> = null;
  let tupnatts: number = 0;
  let i: number = 0;
  itupdesc = rel.rd_att;
  indnkeyatts = rel.rd_index.indnkeyatts;
  indoption = rel.rd_indoption;
  tupnatts = itup ? BTreeTupleIsPivot(itup) ? ItemPointerGetOffsetNumberNoCheck(itup) & 0xfff : rel.rd_index.indnatts : 0;
  // We'll execute search using scan key constructed on key columns.
  // Truncated attributes and non-key attributes are omitted from the final
  // scan key.
  key = allocOf(BTScanInsertData, 24 /* scankeys */ + ScanKeyData.$size * indnkeyatts);
  if (itup) {
    _bt_metaversion(rel, key.heapkeyspace$, key.allequalimage$);
  } else {
    // Utility statement callers can set these fields themselves
    key.heapkeyspace = true;
    key.allequalimage = false;
  }
  key.anynullkeys = false; // initial assumption
  key.nextkey = false; // usual case, required by btinsert
  key.backward = false; // usual case, required by btinsert
  key.keysz = indnkeyatts < tupnatts ? indnkeyatts : tupnatts;
  key.scantid = key.heapkeyspace && itup !== null ? BTreeTupleGetHeapTID(itup) : null;
  skey = firstOf(key.scankeys);
  for (i = 0; i < indnkeyatts; i++) {
    let procinfo: FmgrInfo = null;
    let arg: Datum = 0;
    const null_ = [false];
    let flags: number = 0;
    // We can use the cached (default) support procs since no cross-type
    // comparison can be needed.
    procinfo = index_getprocinfo(rel, toInt16(i + 1), BTORDER_PROC);
    // Key arguments built from truncated attributes (or when caller
    // provides no tuple) are defensively represented as NULL values. They
    // should never be used.
    if (i < tupnatts) {
      arg = index_getattr(itup, i + 1, itupdesc, null_);
    } else {
      arg = 0;
      null_[0] = true;
    }
    flags = (null_[0] ? SK_ISNULL : 0) | indoption[i] << SK_BT_INDOPTION_SHIFT;
    ScanKeyEntryInitializeWithInfo(ScanKeyData.at(skey, i), flags, toInt16(i + 1), InvalidStrategy, InvalidOid, rel.rd_indcollation[i], procinfo, arg);
    // Record if any key attribute is NULL (or truncated)
    if (null_[0]) {
      key.anynullkeys = true;
    }
  }
  // In NULLS NOT DISTINCT mode, we pretend that there are no null keys, so
  // that full uniqueness check is done.
  if (rel.rd_index.indnullsnotdistinct) {
    key.anynullkeys = false;
  }
  return key;
}

/** qsort comparison function for int arrays */
export function _bt_compare_int(va: any, vb: any): number {
  const a: number = asArr(va, "i32")[0];
  const b: number = asArr(vb, "i32")[0];
  return pg_cmp_s32(a, b);
}

/**
 * _bt_killitems - set LP_DEAD state for items an indexscan caller has
 * told us were killed
 *
 * scan->opaque, referenced locally through so, contains information about the
 * current page and killed tuples thereon (generally, this should only be
 * called if so->numKilled > 0).
 *
 * Caller should not have a lock on the so->currPos page, but must hold a
 * buffer pin when !so->dropPin.  When we return, it still won't be locked.
 * It'll continue to hold whatever pins were held before calling here.
 *
 * We match items by heap TID before assuming they are the right ones to set
 * LP_DEAD.  If the scan is one that holds a buffer pin on the target page
 * continuously from initially reading the items until applying this function
 * (if it is a !so->dropPin scan), VACUUM cannot have deleted any items on the
 * page, so the page's TIDs can't have been recycled by now.  There's no risk
 * that we'll confuse a new index tuple that happens to use a recycled TID
 * with a now-removed tuple with the same TID (that used to be on this same
 * page).  We can't rely on that during scans that drop buffer pins eagerly
 * (so->dropPin scans), though, so we must condition setting LP_DEAD bits on
 * the page LSN having not changed since back when _bt_readpage saw the page.
 * We totally give up on setting LP_DEAD bits when the page LSN changed.
 *
 * We give up much less often during !so->dropPin scans, but it still happens.
 * We cope with cases where items have moved right due to insertions.  If an
 * item has moved off the current page due to a split, we'll fail to find it
 * and just give up on it.
 */
export function _bt_killitems(scan: IndexScanDescData): void {
  let rel: RelationData = null;
  let so: BTScanOpaqueData = null;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let minoff: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let numKilled: number = 0;
  let killedsomething: boolean = false;
  let buf: Buffer = 0;
  unlock_page: {
    rel = scan.indexRelation;
    so = scan.opaque;
    numKilled = so.numKilled;
    killedsomething = false; // can't be a bitmap index scan
    // Always invalidate so->killedItems[] before leaving so->currPos
    so.numKilled = 0;
    // We need to iterate through so->killedItems[] in leaf page order; the
    // loop below expects this (when marking posting list tuples, at least).
    // so->killedItems[] is now in whatever order the scan returned items in.
    // Scrollable cursor scans might have even saved the same item/TID twice.
    //
    // Sort and unique-ify so->killedItems[] to deal with all this.
    if (numKilled > 1) {
      pg_qsort(typed(so.killedItems, "i32"), numKilled, 4, _bt_compare_int);
      numKilled = qunique(typed(so.killedItems, "i32"), numKilled, 4, _bt_compare_int) | 0;
    }
    if (!so.dropPin) {
      // We have held the pin on this page since we read the index tuples,
      // so all we need to do is lock it.  The pin will have prevented
      // concurrent VACUUMs from recycling any of the TIDs on the page.
      buf = so.currPos.buf;
      _bt_lockbuf(rel, buf, BT_READ);
    } else {
      let latestlsn: XLogRecPtr = 0;
      buf = _bt_getbuf(rel, so.currPos.currPage, BT_READ);
      latestlsn = BufferGetLSNAtomic(buf);
      if (so.currPos.lsn !== latestlsn) {
        // Modified, give up on hinting
        _bt_relbuf(rel, buf);
        return;
      }
      // Unmodified, hinting is safe
    }
    page = BufferGetPage(buf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    minoff = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
    maxoff = PageGetMaxOffsetNumber(page);
    // Iterate through so->killedItems[] in leaf page order
    for (let i: number = 0; i < numKilled; i++) {
      const itemIndex: number = so.killedItems[i];
      let kitem: BTScanPosItem = BTScanPosItem.at(so.currPos.items, itemIndex);
      let offnum: OffsetNumber = kitem.indexOffset;
      if (offnum < minoff) {
        continue;
      }
      // pure paranoia
      while (offnum <= maxoff) {
        const iid: ItemIdData = PageGetItemId(page, offnum);
        const ituple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
        let killtuple: boolean = false;
        if (BTreeTupleIsPosting(ituple)) {
          let pi: number = i + 1;
          const nposting: number = BTreeTupleGetNPosting(ituple);
          let j: number = 0;
          // Note that the page may have been modified in almost any way
          // since we first read it (in the !so->dropPin case), so it's
          // possible that this posting list tuple wasn't a posting list
          // tuple when we first encountered its heap TIDs.
          for (j = 0; j < nposting; j++) {
            const item: ItemPointerData = BTreeTupleGetPostingN(ituple, j);
            if (!ItemPointerEquals(item, kitem)) {
              break;
            }
            // out of posting list loop
            // kitem must have matching offnum when heap TIDs match,
            // though only in the common case where the page can't
            // have been concurrently modified
            // Read-ahead to later kitems here.
            //
            // We rely on the assumption that not advancing kitem here
            // will prevent us from considering the posting list tuple
            // fully dead by not matching its next heap TID in next
            // loop iteration.
            //
            // If, on the other hand, this is the final heap TID in
            // the posting list tuple, then tuple gets killed
            // regardless (i.e. we handle the case where the last
            // kitem is also the last heap TID in the last index tuple
            // correctly -- posting tuple still gets killed).
            if (pi < numKilled) {
              kitem = BTScanPosItem.at(so.currPos.items, so.killedItems[pi++]);
            }
          }
          // Don't bother advancing the outermost loop's int iterator to
          // avoid processing killed items that relate to the same
          // offnum/posting list tuple.  This micro-optimization hardly
          // seems worth it.  (Further iterations of the outermost loop
          // will fail to match on this same posting list's first heap
          // TID instead, so we'll advance to the next offnum/index
          // tuple pretty quickly.)
          if (j === nposting) {
            killtuple = true;
          }
        } else if (ItemPointerEquals(ituple, kitem)) {
          killtuple = true;
        }
        // Mark index item as dead, if it isn't already.  Since this
        // happens while holding a buffer lock possibly in shared mode,
        // it's possible that multiple processes attempt to do this
        // simultaneously, leading to multiple full-page images being sent
        // to WAL (if wal_log_hints or data checksums are enabled), which
        // is undesirable.
        if (killtuple && !((iid.lp_flags | 0) === 3)) {
          if (!killedsomething) {
            // Use the hint bit infrastructure to check if we can
            // update the page while just holding a share lock. If we
            // are not allowed, there's no point continuing.
            if (!BufferBeginSetHintBits(buf)) {
              break unlock_page;
            }
          }
          // found the item/all posting list items
          iid.lp_flags = 3;
          killedsomething = true;
          break;
          // out of inner search loop
        }
        offnum = 1 + offnum & 0xffff;
      }
    }
    // Since this can be redone later if needed, mark as dirty hint.
    //
    // Whenever we mark anything LP_DEAD, we also set the page's
    // BTP_HAS_GARBAGE flag, which is likewise just a hint.  (Note that we
    // only rely on the page-level flag in !heapkeyspace indexes.)
    if (killedsomething) {
      opaque.btpo_flags |= BTP_HAS_GARBAGE;
      BufferFinishSetHintBits(buf, true, true);
    }
  }
  if (!so.dropPin) {
    _bt_unlockbuf(rel, buf);
  } else {
    _bt_relbuf(rel, buf);
  }
}

// The following routines manage a shared-memory area in which we track
// assignment of "vacuum cycle IDs" to currently-active btree vacuuming
// operations.  There is a single counter which increments each time we
// start a vacuum to assign it a cycle ID.  Since multiple vacuums could
// be active concurrently, we have to track the cycle ID for each active
// vacuum; this requires at most MaxBackends entries (usually far fewer).
// We assume at most one vacuum can be active for a given index.
//
// Access to the shared memory area is controlled by BtreeVacuumLock.
// In principle we could use a separate lmgr locktag for each index,
// but a single LWLock is much cheaper, and given the short time that
// the lock is ever held, the concurrency hit should be minimal.
// global identifier of an index
// cycle ID for its active VACUUM
// cycle ID most recently assigned
// number of currently active VACUUMs
// allocated length of vacuums[] array
export let btvacinfo: BTVacInfo = null;
export function set_btvacinfo(v: BTVacInfo): BTVacInfo { return (btvacinfo = v); }

export const BTreeShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: BTreeShmemRequest, init_fn: BTreeShmemInit });

/**
 * _bt_vacuum_cycleid --- get the active vacuum cycle ID for an index,
 *   or zero if there is no active VACUUM
 *
 * Note: for correct interlocking, the caller must already hold pin and
 * exclusive lock on each buffer it will store the cycle ID into.  This
 * ensures that even if a VACUUM starts immediately afterwards, it cannot
 * process those pages until the page split is complete.
 */
export function _bt_vacuum_cycleid(rel: RelationData): BTCycleId {
  let result: BTCycleId = 0;
  let i: number = 0;
  // Share lock is enough since this is a read-only operation
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 20).lock, LW_SHARED);
  for (i = 0; i < btvacinfo.num_vacuums; i++) {
    const vac: BTOneVacInfo = BTOneVacInfo.at(btvacinfo.vacuums, i);
    if (vac.$m.getU32(vac.$o /* relid.relId */) === rel.rd_lockInfo.lockRelId.relId && vac.$m.getU32(vac.$o + 4 /* relid.dbId */) === rel.rd_lockInfo.lockRelId.dbId) {
      result = vac.cycleid;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 20).lock);
  return result;
}

/**
 * _bt_start_vacuum --- assign a cycle ID to a just-starting VACUUM operation
 *
 * Note: the caller must guarantee that it will eventually call
 * _bt_end_vacuum, else we'll permanently leak an array slot.  To ensure
 * that this happens even in elog(FATAL) scenarios, the appropriate coding
 * is not just a PG_TRY, but
 *   PG_ENSURE_ERROR_CLEANUP(_bt_end_vacuum_callback, PointerGetDatum(rel))
 */
export function _bt_start_vacuum(rel: RelationData): BTCycleId {
  let result: BTCycleId = 0;
  let i: number = 0;
  let vac: BTOneVacInfo = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 20).lock, LW_EXCLUSIVE);
  // Assign the next cycle ID, being careful to avoid zero as well as the
  // reserved high values.
  result = ++btvacinfo.cycle_ctr;
  if (result === 0 || result > MAX_BT_CYCLE_ID) {
    result = btvacinfo.cycle_ctr = 1;
  }
  // Let's just make sure there's no entry already for this index
  for (i = 0; i < btvacinfo.num_vacuums; i++) {
    vac = BTOneVacInfo.at(btvacinfo.vacuums, i);
    if (vac.$m.getU32(vac.$o /* relid.relId */) === rel.rd_lockInfo.lockRelId.relId && vac.$m.getU32(vac.$o + 4 /* relid.dbId */) === rel.rd_lockInfo.lockRelId.dbId) {
      // Unlike most places in the backend, we have to explicitly
      // release our LWLock before throwing an error.  This is because
      // we expect _bt_end_vacuum() to be called before transaction
      // abort cleanup can run to release LWLocks.
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 20).lock);
      throw elog(21, $c, 503, '_bt_start_vacuum')("multiple active vacuums for index \"%s\"", rel.rd_rel.relname.data);
    }
  }
  // OK, add an entry
  if (btvacinfo.num_vacuums >= btvacinfo.max_vacuums) {
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 20).lock);
    throw elog(21, $c, 512, '_bt_start_vacuum')("out of btvacinfo slots");
  }
  vac = BTOneVacInfo.at(btvacinfo.vacuums, btvacinfo.num_vacuums);
  setPlain(vac, rel.rd_lockInfo.lockRelId, 8);
  vac.cycleid = result;
  btvacinfo.num_vacuums++;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 20).lock);
  return result;
}

/**
 * _bt_end_vacuum --- mark a btree VACUUM operation as done
 *
 * Note: this is deliberately coded not to complain if no entry is found;
 * this allows the caller to put PG_TRY around the start_vacuum operation.
 */
export function _bt_end_vacuum(rel: RelationData): void {
  let i: number = 0;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 20).lock, LW_EXCLUSIVE);
  // Find the array entry
  for (i = 0; i < btvacinfo.num_vacuums; i++) {
    const vac: BTOneVacInfo = BTOneVacInfo.at(btvacinfo.vacuums, i);
    if (vac.$m.getU32(vac.$o /* relid.relId */) === rel.rd_lockInfo.lockRelId.relId && vac.$m.getU32(vac.$o + 4 /* relid.dbId */) === rel.rd_lockInfo.lockRelId.dbId) {
      // Remove it by shifting down the last entry
      setPlain(vac, BTOneVacInfo.at(btvacinfo.vacuums, btvacinfo.num_vacuums - 1), 12);
      btvacinfo.num_vacuums--;
      break;
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 20).lock);
}

/** _bt_end_vacuum wrapped as an on_shmem_exit callback function */
export function _bt_end_vacuum_callback(code: number, arg: Datum): void {
  _bt_end_vacuum(DatumGetPointer(arg));
}

/** BTreeShmemRequest --- register this module's shared memory */
export function BTreeShmemRequest(arg: any): void {
  let size: number = 0;
  size = 12 /* vacuums */;
  size = add_size(size, mul_size(MaxBackends, sizeof(BTOneVacInfo)));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("BTree Vacuum State"), size: signed64(size), ptr: viewRef(globalRef(() => btvacinfo, (v) => { btvacinfo = v; }, "ptr"), BTVacInfo) }));
}

/** BTreeShmemInit --- initialize this module's shared memory */
export function BTreeShmemInit(arg: any): void {
  // It doesn't really matter what the cycle counter starts at, but having
  // it always start the same doesn't seem good.  Seed with low-order bits
  // of time() instead.
  btvacinfo.cycle_ctr = time(null) & 0xffff;
  btvacinfo.num_vacuums = 0;
  btvacinfo.max_vacuums = MaxBackends;
}

let btoptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 3, [{ optname: $("fillfactor"), opttype: RELOPT_TYPE_INT, offset: 4 /* fillfactor */ }, { optname: $("vacuum_cleanup_index_scale_factor"), opttype: RELOPT_TYPE_REAL, offset: 8 /* vacuum_cleanup_index_scale_factor */ }, { optname: $("deduplicate_items"), opttype: RELOPT_TYPE_BOOL, offset: 16 /* deduplicate_items */ }]);

export function btoptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_BTREE, BTOptions.$size, firstOf(btoptions$tab), 3);
}

/**
 * btproperty() -- Check boolean properties of indexes.
 *
 * This is optional, but handling AMPROP_RETURNABLE here saves opening the rel
 * to call btcanreturn.
 */
export function btproperty(index_oid: Oid, attno: number, prop: IndexAMProperty, propname: Ptr, res: Arr<boolean>, isnull: Arr<boolean>): boolean {
  switch (prop) {
    case AMPROP_RETURNABLE:
      // answer only for columns, not AM or whole index
      if (attno === 0) {
        return false;
      }
      // otherwise, btree can always return data
      res[0] = true;
      return true;
    default:
      return false; // punt to generic code
  }
}

/** btbuildphasename() -- Return name of index build phase. */
export function btbuildphasename(phasenum: bigint): Ptr {
  switch (Number(phasenum)) {
    case 1:
      return $("initializing");
    case 2:
      return $("scanning table");
    case 3:
      return $("sorting live tuples");
    case 4:
      return $("sorting dead tuples");
    case 5:
      return $("loading tuples in tree");
    default:
      return null;
  }
}

/**
 * _bt_truncate() -- create tuple without unneeded suffix attributes.
 *
 * Returns truncated pivot index tuple allocated in caller's memory context,
 * with key attributes copied from caller's firstright argument.  If rel is
 * an INCLUDE index, non-key attributes will definitely be truncated away,
 * since they're not part of the key space.  More aggressive suffix
 * truncation can take place when it's clear that the returned tuple does not
 * need one or more suffix key attributes.  We only need to keep firstright
 * attributes up to and including the first non-lastleft-equal attribute.
 * Caller's insertion scankey is used to compare the tuples; the scankey's
 * argument values are not considered here.
 *
 * Note that returned tuple's t_tid offset will hold the number of attributes
 * present, so the original item pointer offset is not represented.  Caller
 * should only change truncated tuple's downlink.  Note also that truncated
 * key attributes are treated as containing "minus infinity" values by
 * _bt_compare().
 *
 * In the worst case (when a heap TID must be appended to distinguish lastleft
 * from firstright), the size of the returned tuple is the size of firstright
 * plus the size of an additional MAXALIGN()'d item pointer.  This guarantee
 * is important, since callers need to stay under the 1/3 of a page
 * restriction on tuple size.  If this routine is ever taught to truncate
 * within an attribute/datum, it will need to avoid returning an enlarged
 * tuple to caller when truncation + TOAST compression ends up enlarging the
 * final datum.
 */
export function _bt_truncate(rel: RelationData, lastleft: IndexTupleData, firstright: IndexTupleData, itup_key: BTScanInsertData): IndexTupleData {
  const itupdesc: TupleDescData = rel.rd_att;
  const nkeyatts: number = rel.rd_index.indnkeyatts;
  let keepnatts: number = 0;
  let pivot: IndexTupleData = null;
  let tidpivot: IndexTupleData = null;
  let pivotheaptid: ItemPointerData = null;
  let newsize: number = 0;
  // We should only ever truncate non-pivot tuples from leaf pages.  It's
  // never okay to truncate when splitting an internal page.
  // Determine how many attributes must be kept in truncated tuple
  keepnatts = _bt_keep_natts(rel, lastleft, firstright, itup_key);
  pivot = index_truncate_tuple(itupdesc, firstright, keepnatts < nkeyatts ? keepnatts : nkeyatts);
  if (BTreeTupleIsPosting(pivot)) {
    // index_truncate_tuple() just returns a straight copy of firstright
    // when it has no attributes to truncate.  When that happens, we may
    // need to truncate away a posting list here instead.
    pivot.t_info &= ~INDEX_SIZE_MASK;
    pivot.t_info = or64(pivot.t_info, alignDown(BTreeTupleGetPostingOffset(firstright) + 7, 8)) & 0xffff;
  }
  // If there is a distinguishing key attribute within pivot tuple, we're
  // done
  if (keepnatts <= nkeyatts) {
    BTreeTupleSetNAtts(pivot, keepnatts & 0xffff, false);
    return pivot;
  }
  // We have to store a heap TID in the new pivot tuple, since no non-TID
  // key attribute value in firstright distinguishes the right side of the
  // split from the left side.  nbtree conceptualizes this case as an
  // inability to truncate away any key attributes, since heap TID is
  // treated as just another key attribute (despite lacking a pg_attribute
  // entry).
  //
  // Use enlarged space that holds a copy of pivot.  We need the extra space
  // to store a heap TID at the end (using the special pivot tuple
  // representation).  Note that the original pivot already has firstright's
  // possible posting list/non-key attribute values removed at this point.
  newsize = alignDown(IndexTupleSize(pivot) + 7, 8) + 8;
  tidpivot = IndexTupleData.palloc(newsize);
  memcpy(tidpivot, pivot, alignDown(IndexTupleSize(pivot) + 7, 8));
  // Cannot leak memory here
  pfree(pivot);
  // Store all of firstright's key attribute values plus a tiebreaker heap
  // TID value in enlarged pivot tuple
  tidpivot.t_info &= ~INDEX_SIZE_MASK;
  tidpivot.t_info = or64(tidpivot.t_info, newsize) & 0xffff;
  BTreeTupleSetNAtts(tidpivot, nkeyatts & 0xffff, true);
  pivotheaptid = BTreeTupleGetHeapTID(tidpivot);
  // Lehman & Yao use lastleft as the leaf high key in all cases, but don't
  // consider suffix truncation.  It seems like a good idea to follow that
  // example in cases where no truncation takes place -- use lastleft's heap
  // TID.  (This is also the closest value to negative infinity that's
  // legally usable.)
  ItemPointerCopy(BTreeTupleGetMaxHeapTID(lastleft), pivotheaptid);
  // We're done.  Assert() that heap TID invariants hold before returning.
  //
  // Lehman and Yao require that the downlink to the right page, which is to
  // be inserted into the parent page in the second phase of a page split be
  // a strict lower bound on items on the right page, and a non-strict upper
  // bound for items on the left page.  Assert that heap TIDs follow these
  // invariants, since a heap TID value is apparently needed as a
  // tiebreaker.
  return tidpivot;
}

/**
 * _bt_keep_natts - how many key attributes to keep when truncating.
 *
 * Caller provides two tuples that enclose a split point.  Caller's insertion
 * scankey is used to compare the tuples; the scankey's argument values are
 * not considered here.
 *
 * This can return a number of attributes that is one greater than the
 * number of key attributes for the index relation.  This indicates that the
 * caller must use a heap TID as a unique-ifier in new pivot tuple.
 */
export function _bt_keep_natts(rel: RelationData, lastleft: IndexTupleData, firstright: IndexTupleData, itup_key: BTScanInsertData): number {
  const nkeyatts: number = rel.rd_index.indnkeyatts;
  const itupdesc: TupleDescData = rel.rd_att;
  let keepnatts: number = 0;
  let scankey: ScanKeyData = null;
  // _bt_compare() treats truncated key attributes as having the value minus
  // infinity, which would break searches within !heapkeyspace indexes.  We
  // must still truncate away non-key attribute values, though.
  if (!itup_key.heapkeyspace) {
    return nkeyatts;
  }
  scankey = firstOf(itup_key.scankeys);
  keepnatts = 1;
  for (let attnum: number = 1; attnum <= nkeyatts; attnum++, scankey = ScanKeyData.at(scankey, 1)) {
    let datum1: Datum = 0;
    let datum2: Datum = 0;
    const isNull1 = [false];
    const isNull2 = [false];
    datum1 = index_getattr(lastleft, attnum, itupdesc, isNull1);
    datum2 = index_getattr(firstright, attnum, itupdesc, isNull2);
    if (isNull1[0] !== isNull2[0]) {
      break;
    }
    if (!isNull1[0] && DatumGetInt32(FunctionCall2Coll(scankey.sk_func, scankey.sk_collation, datum1, datum2)) !== 0) {
      break;
    }
    keepnatts++;
  }
  // Assert that _bt_keep_natts_fast() agrees with us in passing.  This is
  // expected in an allequalimage index.
  return keepnatts;
}

/**
 * _bt_keep_natts_fast - fast bitwise variant of _bt_keep_natts.
 *
 * This is exported so that a candidate split point can have its effect on
 * suffix truncation inexpensively evaluated ahead of time when finding a
 * split location.  A naive bitwise approach to datum comparisons is used to
 * save cycles.
 *
 * The approach taken here usually provides the same answer as _bt_keep_natts
 * will (for the same pair of tuples from a heapkeyspace index), since the
 * majority of btree opclasses can never indicate that two datums are equal
 * unless they're bitwise equal after detoasting.  When an index only has
 * "equal image" columns, routine is guaranteed to give the same result as
 * _bt_keep_natts would.
 *
 * Callers can rely on the fact that attributes considered equal here are
 * definitely also equal according to _bt_keep_natts, even when the index uses
 * an opclass or collation that is not "allequalimage"/deduplication-safe.
 * This weaker guarantee is good enough for nbtsplitloc.c caller, since false
 * negatives generally only have the effect of making leaf page splits use a
 * more balanced split point.
 */
export function _bt_keep_natts_fast(rel: RelationData, lastleft: IndexTupleData, firstright: IndexTupleData): number {
  const itupdesc: TupleDescData = rel.rd_att;
  const keysz: number = rel.rd_index.indnkeyatts;
  let keepnatts: number = 0;
  keepnatts = 1;
  for (let attnum: number = 1; attnum <= keysz; attnum++) {
    let datum1: Datum = 0;
    let datum2: Datum = 0;
    const isNull1 = [false];
    const isNull2 = [false];
    let att: CompactAttribute = null;
    datum1 = index_getattr(lastleft, attnum, itupdesc, isNull1);
    datum2 = index_getattr(firstright, attnum, itupdesc, isNull2);
    att = TupleDescCompactAttr(itupdesc, attnum - 1);
    if (isNull1[0] !== isNull2[0]) {
      break;
    }
    if (!isNull1[0] && !datum_image_eq(datum1, datum2, att.attbyval, att.attlen)) {
      break;
    }
    keepnatts++;
  }
  return keepnatts;
}

/**
 *  _bt_check_natts() -- Verify tuple has expected number of attributes.
 *
 * Returns value indicating if the expected number of attributes were found
 * for a particular offset on page.  This can be used as a general purpose
 * sanity check.
 *
 * Testing a tuple directly with BTreeTupleGetNAtts() should generally be
 * preferred to calling here.  That's usually more convenient, and is always
 * more explicit.  Call here instead when offnum's tuple may be a negative
 * infinity tuple that uses the pre-v11 on-disk representation, or when a low
 * context check is appropriate.  This routine is as strict as possible about
 * what is expected on each version of btree.
 */
export function _bt_check_natts(rel: RelationData, heapkeyspace: boolean, page: Ptr, offnum: OffsetNumber): boolean {
  const natts: number = rel.rd_index.indnatts;
  const nkeyatts: number = rel.rd_index.indnkeyatts;
  const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let itup: IndexTupleData = null;
  let tupnatts: number = 0;
  // We cannot reliably test a deleted or half-dead page, since they have
  // dummy high keys
  if ((opaque.btpo_flags & 20) !== 0) {
    return true;
  }
  itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offnum)));
  tupnatts = BTreeTupleIsPivot(itup) ? ItemPointerGetOffsetNumberNoCheck(itup) & 0xfff : rel.rd_index.indnatts;
  // !heapkeyspace indexes do not support deduplication
  if (!heapkeyspace && BTreeTupleIsPosting(itup)) {
    return false;
  }
  // Posting list tuples should never have "pivot heap TID" bit set
  if (BTreeTupleIsPosting(itup) && (ItemPointerGetOffsetNumberNoCheck(itup) & BT_PIVOT_HEAP_TID_ATTR) !== 0) {
    return false;
  }
  // INCLUDE indexes do not support deduplication
  if (natts !== nkeyatts && BTreeTupleIsPosting(itup)) {
    return false;
  }
  if ((opaque.btpo_flags & 1) !== 0) {
    if (offnum >= (opaque.btpo_next === 0 ? 1 : 2)) {
      // Non-pivot tuple should never be explicitly marked as a pivot
      // tuple
      if (BTreeTupleIsPivot(itup)) {
        return false;
      }
      // Leaf tuples that are not the page high key (non-pivot tuples)
      // should never be truncated.  (Note that tupnatts must have been
      // inferred, even with a posting list tuple, because only pivot
      // tuples store tupnatts directly.)
      return tupnatts === natts;
    } else {
      // Rightmost page doesn't contain a page high key, so tuple was
      // checked above as ordinary leaf tuple
      // !heapkeyspace high key tuple contains only key attributes. Note
      // that tupnatts will only have been explicitly represented in
      // !heapkeyspace indexes that happen to have non-key attributes.
      if (!heapkeyspace) {
        return tupnatts === nkeyatts;
      }
      // Use generic heapkeyspace pivot tuple handling
    }
  } else {
    // !P_ISLEAF(opaque)
    if (offnum === (opaque.btpo_next === 0 ? 1 : 2)) {
      // The first tuple on any internal page (possibly the first after
      // its high key) is its negative infinity tuple.  Negative
      // infinity tuples are always truncated to zero attributes.  They
      // are a particular kind of pivot tuple.
      if (heapkeyspace) {
        return tupnatts === 0;
      }
      // The number of attributes won't be explicitly represented if the
      // negative infinity tuple was generated during a page split that
      // occurred with a version of Postgres before v11.  There must be
      // a problem when there is an explicit representation that is
      // non-zero, or when there is no explicit representation and the
      // tuple is evidently not a pre-pg_upgrade tuple.
      //
      // Prior to v11, downlinks always had P_HIKEY as their offset.
      // Accept that as an alternative indication of a valid
      // !heapkeyspace negative infinity tuple.
      return tupnatts === 0 || ItemPointerGetOffsetNumber(itup) === P_HIKEY;
    } else {
      // !heapkeyspace downlink tuple with separator key contains only
      // key attributes.  Note that tupnatts will only have been
      // explicitly represented in !heapkeyspace indexes that happen to
      // have non-key attributes.
      if (!heapkeyspace) {
        return tupnatts === nkeyatts;
      }
      // Use generic heapkeyspace pivot tuple handling
    }
  }
  // Handle heapkeyspace pivot tuples (excluding minus infinity items)
  // Explicit representation of the number of attributes is mandatory with
  // heapkeyspace index pivot tuples, regardless of whether or not there are
  // non-key attributes.
  if (!BTreeTupleIsPivot(itup)) {
    return false;
  }
  // Pivot tuple should not use posting list representation (redundant)
  if (BTreeTupleIsPosting(itup)) {
    return false;
  }
  // Heap TID is a tiebreaker key attribute, so it cannot be untruncated
  // when any other key attribute is truncated
  if (BTreeTupleGetHeapTID(itup) !== null && tupnatts !== nkeyatts) {
    return false;
  }
  // Pivot tuple must have at least one untruncated key attribute (minus
  // infinity pivot tuples are the only exception).  Pivot tuples can never
  // represent that there is a value present for a key attribute that
  // exceeds pg_index.indnkeyatts for the index.
  return tupnatts > 0 && tupnatts <= nkeyatts;
}

/**
 *  _bt_check_third_page() -- check whether tuple fits on a btree page at all.
 *
 * We actually need to be able to fit three items on every page, so restrict
 * any one item to 1/3 the per-page available space.  Note that itemsz should
 * not include the ItemId overhead.
 *
 * It might be useful to apply TOAST methods rather than throw an error here.
 * Using out of line storage would break assumptions made by suffix truncation
 * and by contrib/amcheck, though.
 */
export function _bt_check_third_page(rel: RelationData, heap: RelationData, needheaptidspace: boolean, page: Ptr, newtup: IndexTupleData): void {
  let itemsz: number = 0;
  let opaque: BTPageOpaqueData = null;
  itemsz = alignDown(IndexTupleSize(newtup) + 7, 8);
  // Double check item size against limit
  if (itemsz <= BTMaxItemSize) {
    return;
  }
  // Tuple is probably too large to fit on page, but it's possible that the
  // index uses version 2 or version 3, or that page is an internal page, in
  // which case a slightly higher limit applies.
  if (!needheaptidspace && itemsz <= BTMaxItemSizeNoHeapTid) {
    return;
  }
  // Internal page insertions cannot fail here, because that would mean that
  // an earlier leaf level insertion that should have failed didn't
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if (!((opaque.btpo_flags & 1) !== 0)) {
    throw elog(21, $c, 1144, '_bt_check_third_page')("cannot insert oversized tuple of size %zu on internal page of index \"%s\"", itemsz, rel.rd_rel.relname.data);
  }
  throw ereport(21, $c, 1147, '_bt_check_third_page')(errcode(261), errmsg("index row size %zu exceeds btree version %u maximum %zu for index \"%s\"", itemsz, needheaptidspace ? 4 : 3, needheaptidspace ? 2704 : 2712, rel.rd_rel.relname.data), errdetail("Index row references tuple (%u,%u) in relation \"%s\".", ItemPointerGetBlockNumber(BTreeTupleGetHeapTID(newtup)), ItemPointerGetOffsetNumber(BTreeTupleGetHeapTID(newtup)), heap.rd_rel.relname.data), errhint("Values larger than 1/3 of a buffer page cannot be indexed.\nConsider a function index of an MD5 hash of the value, or use full text indexing."), errtableconstraint(heap, rel.rd_rel.relname.data));
}

/**
 * Are all attributes in rel "equality is image equality" attributes?
 *
 * We use each attribute's BTEQUALIMAGE_PROC opclass procedure.  If any
 * opclass either lacks a BTEQUALIMAGE_PROC procedure or returns false, we
 * return false; otherwise we return true.
 *
 * Returned boolean value is stored in index metapage during index builds.
 * Deduplication can only be used when we return true.
 */
export function _bt_allequalimage(rel: RelationData, debugmessage: boolean): boolean {
  let allequalimage: boolean = true;
  // INCLUDE indexes can never support deduplication
  if (rel.rd_index.indnatts !== rel.rd_index.indnkeyatts) {
    return false;
  }
  for (let i: number = 0; i < rel.rd_index.indnkeyatts; i++) {
    const opfamily: Oid = rel.rd_opfamily[i];
    const opcintype: Oid = rel.rd_opcintype[i];
    const collation: Oid = rel.rd_indcollation[i];
    let equalimageproc: Oid = 0;
    equalimageproc = get_opfamily_proc(opfamily, opcintype, opcintype, BTEQUALIMAGE_PROC);
    // If there is no BTEQUALIMAGE_PROC then deduplication is assumed to
    // be unsafe.  Otherwise, actually call proc and see what it says.
    if (equalimageproc === 0 || !DatumGetBool(OidFunctionCall1Coll(equalimageproc, collation, ObjectIdGetDatum(opcintype)))) {
      allequalimage = false;
      break;
    }
  }
  if (debugmessage) {
    if (allequalimage) {
      elog(14, $c, 1210, '_bt_allequalimage')?.("index \"%s\" can safely use deduplication", rel.rd_rel.relname.data);
    } else {
      elog(14, $c, 1213, '_bt_allequalimage')?.("index \"%s\" cannot use deduplication", rel.rd_rel.relname.data);
    }
  }
  return allequalimage;
}
