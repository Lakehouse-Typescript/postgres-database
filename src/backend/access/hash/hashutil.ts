// hashutil.c
//   Utility code for Postgres hash implementation.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/hash/hashutil.c
import { build_reloptions } from '../common/reloptions.ts';
import { _hash_getbuf, _hash_relbuf } from './hashpage.ts';
import { index_getprocinfo } from '../index/indexam.ts';
import { BufferBeginSetHintBits, BufferFinishSetHintBits, BufferGetBlockNumber } from '../../storage/buffer/bufmgr.ts';
import { ItemPointerEquals } from '../../storage/page/itemptr.ts';
import { get_opfamily_proc } from '../../utils/cache/lsyscache.ts';
import { errcode, errhint, errmsg } from '../../utils/error/elog.ts';
import { FunctionCall1Coll, OidFunctionCall1Coll } from '../../utils/fmgr/fmgr.ts';
import { HASHSTANDARD_PROC, HASH_MAGIC, HASH_METAPAGE, HASH_READ, HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE, HASH_SPLITPOINT_PHASE_BITS, HASH_SPLITPOINT_PHASE_MASK, HASH_VERSION, HashMetaPageData, HashOptions, HashPageOpaqueData, HashScanPosItem, LH_META_PAGE, LH_OVERFLOW_PAGE, LH_PAGE_HAS_DEAD_TUPLES } from '../../../include/access/hash.ts';
import { IndexTupleData } from '../../../include/access/itup.ts';
import { IndexInfoFindDataOffset } from '../../../include/access/itup.inline.ts';
import { RELOPT_KIND_HASH, RELOPT_TYPE_INT, relopt_parse_elt } from '../../../include/access/reloptions.ts';
import { pg_ceil_log2_32, pg_leftmost_one_pos32 } from '../../../include/port/pg_bitutils.inline.ts';
import { BUFFER_LOCK_SHARE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageGetSpecialSize, PageIsNew, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { $, Arr, Datum, Ptr, arrAt, firstOf, readU32, structArray } from '../../../runtime/c.ts';
import { DatumGetUInt32, UInt32GetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { Bucket, HashScanOpaqueData } from '../../../include/access/hash.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { FmgrInfo } from '../../../include/fmgr.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemIdData } from '../../../include/storage/itemid.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'hashutil.c';

/** _hash_checkqual -- does the index tuple satisfy the scan conditions? */
export function _hash_checkqual(scan: IndexScanDescData, itup: IndexTupleData): boolean {
  // Currently, we can't check any of the scan conditions since we do not
  // have the original index entry value to supply to the sk_func. Always
  // return true; we expect that hashgettuple already set the recheck flag
  // to make the main indexscan code do it.
  return true;
}

/**
 * _hash_datum2hashkey -- given a Datum, call the index's hash function
 *
 * The Datum is assumed to be of the index's column type, so we can use the
 * "primary" hash function that's tracked for us by the generic index code.
 */
export function _hash_datum2hashkey(rel: RelationData, key: Datum): number {
  let procinfo: FmgrInfo = null;
  let collation: Oid = 0;
  // XXX assumes index has only one attribute
  procinfo = index_getprocinfo(rel, 1, HASHSTANDARD_PROC);
  collation = rel.rd_indcollation[0];
  return DatumGetUInt32(FunctionCall1Coll(procinfo, collation, key));
}

/**
 * _hash_datum2hashkey_type -- given a Datum of a specified type,
 *     hash it in a fashion compatible with this index
 *
 * This is much more expensive than _hash_datum2hashkey, so use it only in
 * cross-type situations.
 */
export function _hash_datum2hashkey_type(rel: RelationData, key: Datum, keytype: Oid): number {
  let hash_proc: RegProcedure = 0;
  let collation: Oid = 0;
  // XXX assumes index has only one attribute
  hash_proc = get_opfamily_proc(rel.rd_opfamily[0], keytype, keytype, HASHSTANDARD_PROC);
  if (hash_proc === 0) {
    throw elog(21, $c, 113, '_hash_datum2hashkey_type')("missing support function %d(%u,%u) for index \"%s\"", 1, keytype, keytype, rel.rd_rel.relname.data);
  }
  collation = rel.rd_indcollation[0];
  return DatumGetUInt32(OidFunctionCall1Coll(hash_proc, collation, key));
}

/** _hash_hashkey2bucket -- determine which bucket the hashkey maps to. */
export function _hash_hashkey2bucket(hashkey: number, maxbucket: number, highmask: number, lowmask: number): Bucket {
  let bucket: Bucket = 0;
  bucket = (hashkey & highmask) >>> 0;
  if (bucket > maxbucket) {
    bucket = (bucket & lowmask) >>> 0;
  }
  return bucket;
}

/**
 * _hash_spareindex -- returns spare index / global splitpoint phase of the
 *            bucket
 */
export function _hash_spareindex(num_bucket: number): number {
  let splitpoint_group: number = 0;
  let splitpoint_phases: number = 0;
  splitpoint_group = pg_ceil_log2_32(num_bucket);
  if (splitpoint_group < HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE) {
    return splitpoint_group;
  }
  // account for single-phase groups
  splitpoint_phases = HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE;
  // account for multi-phase groups before splitpoint_group
  splitpoint_phases = (splitpoint_phases + (((splitpoint_group - HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE) >>> 0 << HASH_SPLITPOINT_PHASE_BITS) >>> 0)) >>> 0;
  // account for phases within current group
  splitpoint_phases = (splitpoint_phases + ((num_bucket - 1) >>> 0 >>> ((splitpoint_group - (HASH_SPLITPOINT_PHASE_BITS + 1)) >>> 0) & HASH_SPLITPOINT_PHASE_MASK)) >>> 0; // to 0-based value.
  return splitpoint_phases;
}

/**
 * _hash_get_totalbuckets -- returns total number of buckets allocated till
 *             the given splitpoint phase.
 */
export function _hash_get_totalbuckets(splitpoint_phase: number): number {
  let splitpoint_group: number = 0;
  let total_buckets: number = 0;
  let phases_within_splitpoint_group: number = 0;
  if (splitpoint_phase < HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE) {
    return 1 << splitpoint_phase >>> 0;
  }
  // get splitpoint's group
  splitpoint_group = HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE;
  splitpoint_group = (splitpoint_group + ((splitpoint_phase - HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE) >>> 0 >>> HASH_SPLITPOINT_PHASE_BITS)) >>> 0;
  // account for buckets before splitpoint_group
  total_buckets = 1 << ((splitpoint_group - 1) >>> 0) >>> 0;
  // account for buckets within splitpoint_group
  phases_within_splitpoint_group = (((splitpoint_phase - HASH_SPLITPOINT_GROUPS_WITH_ONE_PHASE) >>> 0 & HASH_SPLITPOINT_PHASE_MASK) + 1) >>> 0; // from 0-based to 1-based
  total_buckets = (total_buckets + (Math.imul(1 << ((splitpoint_group - 1) >>> 0) >> HASH_SPLITPOINT_PHASE_BITS >>> 0, phases_within_splitpoint_group) >>> 0)) >>> 0;
  return total_buckets;
}

/**
 * _hash_checkpage -- sanity checks on the format of all hash pages
 *
 * If flags is not zero, it is a bitwise OR of the acceptable page types
 * (values of hasho_flag & LH_PAGE_TYPE).
 */
export function _hash_checkpage(rel: RelationData, buf: Buffer, flags: number): void {
  const page: Ptr = BufferGetPage(buf);
  // ReadBuffer verifies that every newly-read page passes
  // PageHeaderIsValid, which means it either contains a reasonably sane
  // page header or is all-zero.  We have to defend against the all-zero
  // case, however.
  if (PageIsNew(page)) {
    throw ereport(21, $c, 221, '_hash_checkpage')(errcode(33557032), errmsg("index \"%s\" contains unexpected zero page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buf)), errhint("Please REINDEX it."));
  }
  // Additionally check that the special area looks sane.
  if (PageGetSpecialSize(page) !== 16) {
    throw ereport(21, $c, 232, '_hash_checkpage')(errcode(33557032), errmsg("index \"%s\" contains corrupted page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buf)), errhint("Please REINDEX it."));
  }
  if (flags) {
    const opaque: HashPageOpaqueData = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if ((opaque.hasho_flag & flags) === 0) {
      throw ereport(21, $c, 244, '_hash_checkpage')(errcode(33557032), errmsg("index \"%s\" contains corrupted page at block %u", rel.rd_rel.relname.data, BufferGetBlockNumber(buf)), errhint("Please REINDEX it."));
    }
  }
  // When checking the metapage, also verify magic number and version.
  if (flags === LH_META_PAGE) {
    const metap: HashMetaPageData = HashMetaPageData.of(PageGetContents(page));
    if (metap.hashm_magic !== HASH_MAGIC) {
      throw ereport(21, $c, 260, '_hash_checkpage')(errcode(33557032), errmsg("index \"%s\" is not a hash index", rel.rd_rel.relname.data));
    }
    if (metap.hashm_version !== HASH_VERSION) {
      throw ereport(21, $c, 266, '_hash_checkpage')(errcode(33557032), errmsg("index \"%s\" has wrong hash version", rel.rd_rel.relname.data), errhint("Please REINDEX it."));
    }
  }
}

let hashoptions$tab: relopt_parse_elt[] = structArray(relopt_parse_elt, 1, [{ optname: $("fillfactor"), opttype: RELOPT_TYPE_INT, offset: 4 /* fillfactor */ }]);

export function hashoptions(reloptions: Datum, validate: boolean): Ptr {
  return build_reloptions(reloptions, validate, RELOPT_KIND_HASH, HashOptions.$size, firstOf(hashoptions$tab), 1);
}

/** _hash_get_indextuple_hashkey - get the hash index tuple's hash key value */
export function _hash_get_indextuple_hashkey(itup: IndexTupleData): number {
  let attp: Ptr = null;
  // We assume the hash key is the first attribute and can't be null, so
  // this can be done crudely but very very cheaply ...
  attp = itup.$add(IndexInfoFindDataOffset(itup.t_info));
  return readU32(attp);
}

/**
 * _hash_convert_tuple - convert raw index data to hash key
 *
 * Inputs: values and isnull arrays for the user data column(s)
 * Outputs: values and isnull arrays for the index tuple, suitable for
 *   passing to index_form_tuple().
 *
 * Returns true if successful, false if not (because there are null values).
 * On a false result, the given data need not be indexed.
 *
 * Note: callers know that the index-column arrays are always of length 1.
 * In principle, there could be more than one input column, though we do not
 * currently support that.
 */
export function _hash_convert_tuple(index: RelationData, user_values: Arr<Datum>, user_isnull: Arr<boolean>, index_values: Arr<Datum>, index_isnull: Arr<boolean>): boolean {
  let hashkey: number = 0;
  // We do not insert null values into hash indexes.  This is okay because
  // the only supported search operator is '=', and we assume it is strict.
  if (user_isnull[0]) {
    return false;
  }
  hashkey = _hash_datum2hashkey(index, user_values[0]);
  index_values[0] = UInt32GetDatum(hashkey);
  index_isnull[0] = false;
  return true;
}

/**
 * _hash_binsearch - Return the offset number in the page where the
 *          specified hash value should be sought or inserted.
 *
 * We use binary search, relying on the assumption that the existing entries
 * are ordered by hash key.
 *
 * Returns the offset of the first index entry having hashkey >= hash_value,
 * or the page's max offset plus one if hash_value is greater than all
 * existing hash keys in the page.  This is the appropriate place to start
 * a search, or to insert a new item.
 */
export function _hash_binsearch(page: Ptr, hash_value: number): OffsetNumber {
  let upper: OffsetNumber = 0;
  let lower: OffsetNumber = 0;
  // Loop invariant: lower <= desired place <= upper
  upper = PageGetMaxOffsetNumber(page) + 1 & 0xffff;
  lower = FirstOffsetNumber;
  while (upper > lower) {
    let off: OffsetNumber = 0;
    let itup: IndexTupleData = null;
    let hashkey: number = 0;
    off = Math.trunc((upper + lower) / 2) & 0xffff;
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, off)));
    hashkey = _hash_get_indextuple_hashkey(itup);
    if (hashkey < hash_value) {
      lower = off + 1 & 0xffff;
    } else {
      upper = off;
    }
  }
  return lower;
}

/**
 * _hash_binsearch_last
 *
 * Same as above, except that if there are multiple matching items in the
 * page, we return the offset of the last one instead of the first one,
 * and the possible range of outputs is 0..maxoffset not 1..maxoffset+1.
 * This is handy for starting a new page in a backwards scan.
 */
export function _hash_binsearch_last(page: Ptr, hash_value: number): OffsetNumber {
  let upper: OffsetNumber = 0;
  let lower: OffsetNumber = 0;
  // Loop invariant: lower <= desired place <= upper
  upper = PageGetMaxOffsetNumber(page);
  lower = FirstOffsetNumber - 1;
  while (upper > lower) {
    let itup: IndexTupleData = null;
    let off: OffsetNumber = 0;
    let hashkey: number = 0;
    off = Math.trunc((upper + lower + 1) / 2) & 0xffff;
    itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, off)));
    hashkey = _hash_get_indextuple_hashkey(itup);
    if (hashkey > hash_value) {
      upper = off - 1 & 0xffff;
    } else {
      lower = off;
    }
  }
  return lower;
}

/**
 * _hash_get_oldblock_from_newbucket() -- get the block number of a bucket
 *     from which current (new) bucket is being split.
 */
export function _hash_get_oldblock_from_newbucket(rel: RelationData, new_bucket: Bucket): BlockNumber {
  let old_bucket: Bucket = 0;
  let mask: number = 0;
  let metabuf: Buffer = 0;
  let metap: HashMetaPageData = null;
  let blkno: BlockNumber = 0;
  // To get the old bucket from the current bucket, we need a mask to modulo
  // into lower half of table.  This mask is stored in meta page as
  // hashm_lowmask, but here we can't rely on the same, because we need a
  // value of lowmask that was prevalent at the time when bucket split was
  // started.  Masking the most significant bit of new bucket would give us
  // old bucket.
  mask = (((1 << pg_leftmost_one_pos32(new_bucket)) >>> 0) - 1) >>> 0;
  old_bucket = (new_bucket & mask) >>> 0;
  metabuf = _hash_getbuf(rel, HASH_METAPAGE, HASH_READ, LH_META_PAGE);
  metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf)));
  blkno = (((old_bucket + (old_bucket ? metap.hashm_spares$at((_hash_spareindex((old_bucket + 1) >>> 0) - 1) >>> 0) : 0)) >>> 0) + 1) >>> 0;
  _hash_relbuf(rel, metabuf);
  return blkno;
}

/**
 * _hash_get_newblock_from_oldbucket() -- get the block number of a bucket
 *     that will be generated after split from old bucket.
 *
 * This is used to find the new bucket from old bucket based on current table
 * half.  It is mainly required to finish the incomplete splits where we are
 * sure that not more than one bucket could have split in progress from old
 * bucket.
 */
export function _hash_get_newblock_from_oldbucket(rel: RelationData, old_bucket: Bucket): BlockNumber {
  let new_bucket: Bucket = 0;
  let metabuf: Buffer = 0;
  let metap: HashMetaPageData = null;
  let blkno: BlockNumber = 0;
  metabuf = _hash_getbuf(rel, HASH_METAPAGE, HASH_READ, LH_META_PAGE);
  metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf)));
  new_bucket = _hash_get_newbucket_from_oldbucket(rel, old_bucket, metap.hashm_lowmask, metap.hashm_maxbucket);
  blkno = (((new_bucket + (new_bucket ? metap.hashm_spares$at((_hash_spareindex((new_bucket + 1) >>> 0) - 1) >>> 0) : 0)) >>> 0) + 1) >>> 0;
  _hash_relbuf(rel, metabuf);
  return blkno;
}

/**
 * _hash_get_newbucket_from_oldbucket() -- get the new bucket that will be
 *     generated after split from current (old) bucket.
 *
 * This is used to find the new bucket from old bucket.  New bucket can be
 * obtained by OR'ing old bucket with most significant bit of current table
 * half (lowmask passed in this function can be used to identify msb of
 * current table half).  There could be multiple buckets that could have
 * been split from current bucket.  We need the first such bucket that exists.
 * Caller must ensure that no more than one split has happened from old
 * bucket.
 */
export function _hash_get_newbucket_from_oldbucket(rel: RelationData, old_bucket: Bucket, lowmask: number, maxbucket: number): Bucket {
  let new_bucket: Bucket = 0;
  new_bucket = (old_bucket | (lowmask + 1) >>> 0) >>> 0;
  if (new_bucket > maxbucket) {
    lowmask = lowmask >>> 1;
    new_bucket = (old_bucket | (lowmask + 1) >>> 0) >>> 0;
  }
  return new_bucket;
}

/**
 * _hash_kill_items - set LP_DEAD state for items an indexscan caller has
 * told us were killed.
 *
 * scan->opaque, referenced locally through so, contains information about the
 * current page and killed tuples thereon (generally, this should only be
 * called if so->numKilled > 0).
 *
 * The caller does not have a lock on the page and may or may not have the
 * page pinned in a buffer.  Note that read-lock is sufficient for setting
 * LP_DEAD status (which is only a hint).
 *
 * The caller must have pin on bucket buffer, but may or may not have pin
 * on overflow buffer, as indicated by HashScanPosIsPinned(so->currPos).
 *
 * We match items by heap TID before assuming they are the right ones to
 * delete.
 *
 * There are never any scans active in a bucket at the time VACUUM begins,
 * because VACUUM takes a cleanup lock on the primary bucket page and scans
 * hold a pin.  A scan can begin after VACUUM leaves the primary bucket page
 * but before it finishes the entire bucket, but it can never pass VACUUM,
 * because VACUUM always locks the next page before releasing the lock on
 * the previous one.  Therefore, we don't have to worry about accidentally
 * killing a TID that has been reused for an unrelated tuple.
 */
export function _hash_kill_items(scan: IndexScanDescData): void {
  let so: HashScanOpaqueData = null;
  let rel: RelationData = null;
  let blkno: BlockNumber = 0;
  let buf: Buffer = 0;
  let page: Ptr = null;
  let opaque: HashPageOpaqueData = null;
  let offnum: OffsetNumber = 0;
  let maxoff: OffsetNumber = 0;
  let numKilled: number = 0;
  let i: number = 0;
  let killedsomething: boolean = false;
  let havePin: boolean = false;
  unlock_page: {
    so = scan.opaque;
    rel = scan.indexRelation;
    numKilled = so.numKilled;
    killedsomething = false;
    havePin = false;
    // Always reset the scan state, so we don't look for same items on other
    // pages.
    so.numKilled = 0;
    blkno = so.currPos.currPage;
    if (BufferIsValid(so.currPos.buf)) {
      // We already have pin on this buffer, so, all we need to do is
      // acquire lock on it.
      havePin = true;
      buf = so.currPos.buf;
      LockBuffer(buf, BUFFER_LOCK_SHARE);
    } else {
      buf = _hash_getbuf(rel, blkno, HASH_READ, LH_OVERFLOW_PAGE);
    }
    page = BufferGetPage(buf);
    opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    maxoff = PageGetMaxOffsetNumber(page);
    for (i = 0; i < numKilled; i++) {
      const itemIndex: number = so.killedItems[i];
      const currItem: HashScanPosItem = HashScanPosItem.at(so.currPos.items, itemIndex);
      offnum = currItem.indexOffset;
      while (offnum <= maxoff) {
        const iid: ItemIdData = PageGetItemId(page, offnum);
        const ituple: IndexTupleData = IndexTupleData.of(PageGetItem(page, iid));
        if (ItemPointerEquals(ituple, currItem)) {
          if (!killedsomething) {
            // Use the hint bit infrastructure to check if we can
            // update the page while just holding a share lock. If we
            // are not allowed, there's no point continuing.
            if (!BufferBeginSetHintBits(buf)) {
              break unlock_page;
            }
          }
          // found the item
          iid.lp_flags = 3;
          killedsomething = true;
          break;
          // out of inner search loop
        }
        offnum = 1 + offnum & 0xffff;
      }
    }
    // Since this can be redone later if needed, mark as dirty hint. Whenever
    // we mark anything LP_DEAD, we also set the page's
    // LH_PAGE_HAS_DEAD_TUPLES flag, which is likewise just a hint.
    if (killedsomething) {
      opaque.hasho_flag |= LH_PAGE_HAS_DEAD_TUPLES;
      BufferFinishSetHintBits(buf, true, true);
    }
  }
  if (havePin) {
    LockBuffer(so.currPos.buf, BUFFER_LOCK_UNLOCK);
  } else {
    _hash_relbuf(rel, buf);
  }
}
