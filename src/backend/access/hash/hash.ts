// hash.c
//   Implementation of Margo Seltzer's Hashing package for postgres.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/access/hash/hash.c
//
// NOTES
//   This file contains only the public interface routines.
import { index_form_tuple } from '../common/indextuple.ts';
import { _hash_doinsert } from './hashinsert.ts';
import { _hash_squeezebucket } from './hashovfl.ts';
import { _hash_dropbuf, _hash_dropscanbuf, _hash_getbuf, _hash_getbuf_with_strategy, _hash_getcachedmetap, _hash_init, _hash_relbuf } from './hashpage.ts';
import { _hash_first, _hash_next } from './hashsearch.ts';
import { _h_indexbuild, _h_spool, _h_spooldestroy, _h_spoolinit } from './hashsort.ts';
import { _hash_checkpage, _hash_convert_tuple, _hash_get_indextuple_hashkey, _hash_get_newbucket_from_oldbucket, _hash_hashkey2bucket, _hash_kill_items, _hash_spareindex, hashoptions } from './hashutil.ts';
import { hashadjustmembers, hashvalidate } from './hashvalidate.ts';
import { RelationGetIndexScan } from '../index/genam.ts';
import { wal_level } from '../transam/xlog.ts';
import { XLogBeginInsert, XLogGetFakeLSN, XLogInsert, XLogRegisterBufData, XLogRegisterBuffer, XLogRegisterData } from '../transam/xloginsert.ts';
import { vacuum_delay_point } from '../../commands/vacuum.ts';
import { tbm_add_tuples } from '../../nodes/tidbitmap.ts';
import { estimate_rel_size } from '../../optimizer/util/plancat.ts';
import { read_stream_begin_relation, read_stream_end, read_stream_next_buffer, read_stream_reset } from '../../storage/aio/read_stream.ts';
import { IsBufferCleanupOK, LockBufferForCleanup, MarkBufferDirty, RelationGetNumberOfBlocksInFork } from '../../storage/buffer/bufmgr.ts';
import { NLocBuffer } from '../../storage/buffer/localbuf.ts';
import { PageIndexMultiDelete } from '../../storage/page/bufpage.ts';
import { pgstat_progress_update_param } from '../../utils/activity/backend_progress.ts';
import { hashcostestimate } from '../../utils/adt/selfuncs.ts';
import { CritSectionCount, NBuffers, maintenance_work_mem, set_CritSectionCount } from '../../utils/init/globals.ts';
import { IndexAmRoutine } from '../../../include/access/amapi.ts';
import { COMPARE_EQ, COMPARE_INVALID } from '../../../include/access/cmptype.ts';
import { IndexBuildResult, IndexBulkDeleteResult } from '../../../include/access/genam.ts';
import { HASHNProcs, HASHOPTIONS_PROC, HASH_METAPAGE, HASH_NOLOCK, HASH_WRITE, HashMetaPageData, HashPageOpaqueData, HashScanOpaqueData, HashScanPosItem, InvalidBucket, LH_BUCKET_NEEDS_SPLIT_CLEANUP, LH_BUCKET_PAGE, LH_META_PAGE, LH_OVERFLOW_PAGE, LH_PAGE_HAS_DEAD_TUPLES } from '../../../include/access/hash.ts';
import { SizeOfHashDelete, SizeOfHashUpdateMetaPage, XLOG_HASH_DELETE, XLOG_HASH_SPLIT_CLEANUP, XLOG_HASH_UPDATE_META_PAGE, xl_hash_delete, xl_hash_update_meta_page } from '../../../include/access/hash_xlog.ts';
import { IndexTupleData, MaxIndexTuplesPerPage } from '../../../include/access/itup.ts';
import { RM_HASH_ID } from '../../../include/access/rmgr.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { HTEqualStrategyNumber, HTMaxStrategyNumber, InvalidStrategy } from '../../../include/access/stratnum.ts';
import { table_index_build_scan } from '../../../include/access/tableam.inline.ts';
import { WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { REGBUF_NO_CHANGE, REGBUF_NO_IMAGE, REGBUF_STANDARD } from '../../../include/access/xloginsert.ts';
import { RELPERSISTENCE_TEMP } from '../../../include/catalog/pg_class_d.ts';
import { INT4OID } from '../../../include/catalog/pg_type_d.ts';
import { PROGRESS_CREATEIDX_TUPLES_TOTAL } from '../../../include/commands/progress.ts';
import { VACUUM_OPTION_PARALLEL_BULKDEL } from '../../../include/commands/vacuum.ts';
import { INIT_FORKNUM, MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { T_IndexAmRoutine } from '../../../include/nodes/nodes.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BUFFER_LOCK_UNLOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetMaxOffsetNumber, PageSetLSN, PageValidateSpecialPointer } from '../../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { FirstOffsetNumber } from '../../../include/storage/off.ts';
import { READ_STREAM_MAINTENANCE, READ_STREAM_USE_BATCHING } from '../../../include/storage/read_stream.ts';
import { Arr, Datum, Layout, Ptr, Struct, copyAs, elemAt, newArray, numbers, setPlain, sizeof, struct, typed } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { HSpool } from './hashsort.ts';
import type { TIDBitmap } from '../../nodes/tidbitmap.ts';
import type { ReadStream } from '../../storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../storage/buffer/freelist.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { IndexBulkDeleteCallback, IndexUniqueCheck, IndexVacuumInfo } from '../../../include/access/genam.ts';
import type { Bucket } from '../../../include/access/hash.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { ScanDirection } from '../../../include/access/sdir.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ItemPointerData } from '../../../include/storage/itemptr.ts';
import type { OffsetNumber } from '../../../include/storage/off.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** Working state for hashbuild and its callback */
export class HashBuildState extends Struct {
  /** NULL if not using spooling */
  spool: HSpool = null;
  /** # tuples accepted into index */
  indtuples: number = 0;
  /** heap relation descriptor */
  heapRel: RelationData = null;
  $copy(s: any): void { this.spool = s.spool; this.indtuples = s.indtuples; this.heapRel = s.heapRel; }
  $clear(): void { this.spool = null; this.indtuples = 0; this.heapRel = null; }
  static at(p: HashBuildState, i: number): HashBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["spool", 0, "ptr", 0], ["indtuples", 8, "f64", 0], ["heapRel", 16, "ptr", 0]];
}

/** Working state for streaming reads in hashbulkdelete */
export class HashBulkDeleteStreamPrivate extends Struct {
  /** cached metapage for BUCKET_TO_BLKNO */
  metap: HashMetaPageData = null;
  /** next bucket to prefetch */
  next_bucket: Bucket = 0;
  /** stop when next_bucket > max_bucket */
  max_bucket: Bucket = 0;
  $copy(s: any): void { this.metap = s.metap; this.next_bucket = s.next_bucket; this.max_bucket = s.max_bucket; }
  $clear(): void { this.metap = null; this.next_bucket = 0; this.max_bucket = 0; }
  static at(p: HashBulkDeleteStreamPrivate, i: number): HashBulkDeleteStreamPrivate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["metap", 0, "ptr", 0], ["next_bucket", 8, "u32", 0], ["max_bucket", 12, "u32", 0]];
}

/** For error reports. */
const $c = 'hash.c';

// Working state for hashbuild and its callback

// NULL if not using spooling

// # tuples accepted into index

// heap relation descriptor

// Working state for streaming reads in hashbulkdelete

// cached metapage for BUCKET_TO_BLKNO

// next bucket to prefetch

// stop when next_bucket > max_bucket

/**
 * Hash handler function: return IndexAmRoutine with access method parameters
 * and callbacks.
 */
let hashhandler$amroutine: IndexAmRoutine = struct(IndexAmRoutine, { type: T_IndexAmRoutine, amstrategies: HTMaxStrategyNumber, amsupport: HASHNProcs, amoptsprocnum: HASHOPTIONS_PROC, amcanorder: false, amcanorderbyop: false, amcanhash: true, amconsistentequality: true, amconsistentordering: false, amcanbackward: true, amcanunique: false, amcanmulticol: false, amoptionalkey: false, amsearcharray: false, amsearchnulls: false, amstorage: false, amclusterable: false, ampredlocks: true, amcanparallel: false, amcanbuildparallel: false, amcaninclude: false, amusemaintenanceworkmem: false, amsummarizing: false, amparallelvacuumoptions: VACUUM_OPTION_PARALLEL_BULKDEL, amkeytype: INT4OID, ambuild: hashbuild, ambuildempty: hashbuildempty, aminsert: hashinsert, aminsertcleanup: null, ambulkdelete: hashbulkdelete, amvacuumcleanup: hashvacuumcleanup, amcanreturn: null, amcostestimate: hashcostestimate, amgettreeheight: null, amoptions: hashoptions, amproperty: null, ambuildphasename: null, amvalidate: hashvalidate, amadjustmembers: hashadjustmembers, ambeginscan: hashbeginscan, amrescan: hashrescan, amgettuple: hashgettuple, amgetbitmap: hashgetbitmap, amendscan: hashendscan, ammarkpos: null, amrestrpos: null, amestimateparallelscan: null, aminitparallelscan: null, amparallelrescan: null, amtranslatestrategy: hashtranslatestrategy, amtranslatecmptype: hashtranslatecmptype });

export function hashhandler(fcinfo: FunctionCallInfoBaseData): Datum {
  return hashhandler$amroutine ?? 0;
}

/** hashbuild() -- build a new hash index. */
export function hashbuild(heap: RelationData, index: RelationData, indexInfo: IndexInfo): IndexBuildResult {
  let result: IndexBuildResult = null;
  const relpages = [0];
  const reltuples = [0];
  const allvisfrac = [0];
  let num_buckets: number = 0;
  let sort_threshold: number = 0;
  // We expect to be called exactly once for any index relation. If that's
  // not the case, big trouble's what we have.
  if (RelationGetNumberOfBlocksInFork(index, MAIN_FORKNUM) !== 0) {
    throw elog(21, $c, 150, 'hashbuild')("index \"%s\" already contains data", index.rd_rel.relname.data);
  }
  // Estimate the number of rows currently present in the table
  estimate_rel_size(heap, null, relpages, reltuples, allvisfrac);
  // Initialize the hash index metadata page and initial buckets
  num_buckets = _hash_init(index, reltuples[0], MAIN_FORKNUM);
  // If we just insert the tuples into the index in scan order, then
  // (assuming their hash codes are pretty random) there will be no locality
  // of access to the index, and if the index is bigger than available RAM
  // then we'll thrash horribly.  To prevent that scenario, we can sort the
  // tuples by (expected) bucket number.  However, such a sort is useless
  // overhead when the index does fit in RAM.  We choose to sort if the
  // initial index size exceeds maintenance_work_mem, or the number of
  // buffers usable for the index, whichever is less.  (Limiting by the
  // number of buffers should reduce thrashing between PG buffers and kernel
  // buffers, which seems useful even if no physical I/O results.  Limiting
  // by maintenance_work_mem is useful to allow easy testing of the sort
  // code path, and may be useful to DBAs as an additional control knob.)
  //
  // NOTE: this test will need adjustment if a bucket is ever different from
  // one page.  Also, "initial index size" accounting does not include the
  // metapage, nor the first bitmap page.
  sort_threshold = Math.trunc(maintenance_work_mem * 1024 / BLCKSZ);
  if (index.rd_rel.relpersistence !== RELPERSISTENCE_TEMP) {
    sort_threshold = sort_threshold < NBuffers ? sort_threshold : NBuffers;
  } else {
    sort_threshold = sort_threshold < NLocBuffer ? sort_threshold : NLocBuffer;
  }
  const buildstate = new HashBuildState();
  if (num_buckets >= sort_threshold) {
    buildstate.spool = _h_spoolinit(heap, index, num_buckets);
  } else {
    buildstate.spool = null;
  }
  // prepare to build the index
  buildstate.indtuples = 0;
  buildstate.heapRel = heap;
  // do the heap scan
  reltuples[0] = table_index_build_scan(heap, index, indexInfo, true, true, hashbuildCallback, buildstate, null);
  pgstat_progress_update_param(PROGRESS_CREATEIDX_TUPLES_TOTAL, BigInt(Math.trunc(buildstate.indtuples)));
  if (buildstate.spool) {
    // sort the tuples and insert them into the index
    _h_indexbuild(buildstate.spool, buildstate.heapRel);
    _h_spooldestroy(buildstate.spool);
  }
  // Return statistics
  result = new IndexBuildResult();
  result.heap_tuples = reltuples[0];
  result.index_tuples = buildstate.indtuples;
  return result;
}

/** hashbuildempty() -- build an empty hash index in the initialization fork */
export function hashbuildempty(index: RelationData): void {
  _hash_init(index, 0, INIT_FORKNUM);
}

/** Per-tuple callback for table_index_build_scan */
export function hashbuildCallback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, state_: any): void {
  const buildstate: HashBuildState = state_;
  let itup: IndexTupleData = null;
  const index_isnull = newArray(1, false);
  const index_values = newArray<Datum>(1, 0);
  // convert data to a hash key; on failure, do not insert anything
  if (!_hash_convert_tuple(index, values, isnull, index_values, index_isnull)) {
    return;
  }
  // Either spool the tuple for sorting, or just put it into the index
  if (buildstate.spool) {
    _h_spool(buildstate.spool, tid, index_values, index_isnull);
  } else {
    // form an index tuple and point it at the heap tuple
    itup = index_form_tuple(index.rd_att, index_values, index_isnull);
    setPlain(itup, tid, 6);
    _hash_doinsert(index, itup, buildstate.heapRel, false);
    pfree(itup);
  }
  buildstate.indtuples += 1;
}

/**
 * hashinsert() -- insert an index tuple into a hash table.
 *
 * Hash on the heap tuple's key, form an index tuple with hash code.
 * Find the appropriate location for the new tuple, and put it there.
 */
export function hashinsert(rel: RelationData, values: Arr<Datum>, isnull: Arr<boolean>, ht_ctid: ItemPointerData, heapRel: RelationData, checkUnique: IndexUniqueCheck, indexUnchanged: boolean, indexInfo: IndexInfo): boolean {
  let itup: IndexTupleData = null;
  const index_isnull = newArray(1, false);
  const index_values = newArray<Datum>(1, 0);
  // convert data to a hash key; on failure, do not insert anything
  if (!_hash_convert_tuple(rel, values, isnull, index_values, index_isnull)) {
    return false;
  }
  // form an index tuple and point it at the heap tuple
  itup = index_form_tuple(rel.rd_att, index_values, index_isnull);
  setPlain(itup, ht_ctid, 6);
  _hash_doinsert(rel, itup, heapRel, false);
  pfree(itup);
  return false;
}

/** hashgettuple() -- Get the next tuple in the scan. */
export function hashgettuple(scan: IndexScanDescData, dir: ScanDirection): boolean {
  const so: HashScanOpaqueData = scan.opaque;
  let res: boolean = false;
  // Hash indexes are always lossy since we store only the hash code
  scan.xs_recheck = true;
  // If we've already initialized this scan, we can just advance it in the
  // appropriate direction.  If we haven't done so yet, we call a routine to
  // get the first item in the scan.
  if (!BlockNumberIsValid(so.currPos.currPage)) {
    res = _hash_first(scan, dir);
  } else {
    // Check to see if we should kill the previously-fetched tuple.
    if (scan.kill_prior_tuple) {
      // Yes, so remember it for later. (We'll deal with all such tuples
      // at once right after leaving the index page or at end of scan.)
      // In case if caller reverses the indexscan direction it is quite
      // possible that the same item might get entered multiple times.
      // But, we don't detect that; instead, we just forget any excess
      // entries.
      if (so.killedItems === null) {
        so.killedItems = numbers(Int32Array, 408);
      }
      if (so.numKilled < MaxIndexTuplesPerPage) {
        so.killedItems[so.numKilled++] = so.currPos.itemIndex;
      }
    }
    // Now continue the scan.
    res = _hash_next(scan, dir);
  }
  return res;
}

/** hashgetbitmap() -- get all tuples at once */
export function hashgetbitmap(scan: IndexScanDescData, tbm: TIDBitmap): bigint {
  const so: HashScanOpaqueData = scan.opaque;
  let res: boolean = false;
  let ntids: bigint = 0n;
  let currItem: HashScanPosItem = null;
  res = _hash_first(scan, ForwardScanDirection);
  while (res) {
    currItem = HashScanPosItem.at(so.currPos.items, so.currPos.itemIndex);
    // _hash_first and _hash_next handle eliminate dead index entries
    // whenever scan->ignore_killed_tuples is true.  Therefore, there's
    // nothing to do here except add the results to the TIDBitmap.
    tbm_add_tuples(tbm, currItem, 1, true);
    ntids++;
    res = _hash_next(scan, ForwardScanDirection);
  }
  return ntids;
}

/** hashbeginscan() -- start a scan on a hash index */
export function hashbeginscan(rel: RelationData, nkeys: number, norderbys: number): IndexScanDescData {
  let scan: IndexScanDescData = null;
  let so: HashScanOpaqueData = null;
  // no order by operators allowed
  scan = RelationGetIndexScan(rel, nkeys, norderbys);
  so = new HashScanOpaqueData();
  so.currPos.buf = 0;
  so.currPos.currPage = 0xffffffff;
  so.currPos.nextPage = 0xffffffff;
  so.currPos.prevPage = 0xffffffff;
  so.currPos.firstItem = 0;
  so.currPos.lastItem = 0;
  so.currPos.itemIndex = 0;
  so.hashso_bucket_buf = InvalidBuffer;
  so.hashso_split_bucket_buf = InvalidBuffer;
  so.hashso_buc_populated = false;
  so.hashso_buc_split = false;
  so.killedItems = null;
  so.numKilled = 0;
  scan.opaque = so;
  return scan;
}

/** hashrescan() -- rescan an index relation */
export function hashrescan(scan: IndexScanDescData, scankey: ScanKeyData, nscankeys: number, orderbys: ScanKeyData, norderbys: number): void {
  const so: HashScanOpaqueData = scan.opaque;
  const rel: RelationData = scan.indexRelation;
  if (BlockNumberIsValid(so.currPos.currPage)) {
    // Before leaving current page, deal with any killed items
    if (so.numKilled > 0) {
      _hash_kill_items(scan);
    }
  }
  _hash_dropscanbuf(rel, so);
  // set position invalid (this will cause _hash_first call)
  so.currPos.buf = 0;
  so.currPos.currPage = 0xffffffff;
  so.currPos.nextPage = 0xffffffff;
  so.currPos.prevPage = 0xffffffff;
  so.currPos.firstItem = 0;
  so.currPos.lastItem = 0;
  so.currPos.itemIndex = 0;
  // Update scan key, if a new one is given
  if (scankey !== null && scan.numberOfKeys > 0) {
    copyAs(scan.keyData, "obj", scankey, "obj", scan.numberOfKeys * ScanKeyData.$size);
  }
  so.hashso_buc_populated = false;
  so.hashso_buc_split = false;
}

/** hashendscan() -- close down a scan */
export function hashendscan(scan: IndexScanDescData): void {
  const so: HashScanOpaqueData = scan.opaque;
  const rel: RelationData = scan.indexRelation;
  if (BlockNumberIsValid(so.currPos.currPage)) {
    // Before leaving current page, deal with any killed items
    if (so.numKilled > 0) {
      _hash_kill_items(scan);
    }
  }
  _hash_dropscanbuf(rel, so);
  if (so.killedItems !== null) {
    pfree(typed(so.killedItems, "i32"));
  }
  pfree(so);
  scan.opaque = null;
}

/**
 * Read stream callback for hashbulkdelete.
 *
 * Returns the block number of the primary page for the next bucket to
 * vacuum, using the BUCKET_TO_BLKNO mapping from the cached metapage.
 */
export function hash_bulkdelete_read_stream_cb(stream: ReadStream, callback_private_data: any, per_buffer_data: any): BlockNumber {
  const p: HashBulkDeleteStreamPrivate = callback_private_data;
  let bucket: Bucket = 0;
  if (p.next_bucket > p.max_bucket) {
    return InvalidBlockNumber;
  }
  bucket = p.next_bucket++;
  return (((bucket + (bucket ? p.metap.hashm_spares$at((_hash_spareindex((bucket + 1) >>> 0) - 1) >>> 0) : 0)) >>> 0) + 1) >>> 0;
}

/**
 * Bulk deletion of all index entries pointing to a set of heap tuples.
 * The set of target tuples is specified via a callback routine that tells
 * whether any given heap tuple (identified by ItemPointer) is being deleted.
 *
 * This function also deletes the tuples that are moved by split to other
 * bucket.
 *
 * Result: a palloc'd struct containing statistical info for VACUUM displays.
 */
export function hashbulkdelete(info: IndexVacuumInfo, stats: IndexBulkDeleteResult, callback: IndexBulkDeleteCallback, callback_state: any): IndexBulkDeleteResult {
  let rel: RelationData = null;
  let tuples_removed = [0];
  let num_index_tuples = [0];
  let orig_ntuples: number = 0;
  let orig_maxbucket: Bucket = 0;
  let cur_maxbucket: Bucket = 0;
  let cur_bucket: Bucket = 0;
  let metabuf = [0];
  let metap: HashMetaPageData = null;
  let cachedmetap: HashMetaPageData = null;
  let stream_private: HashBulkDeleteStreamPrivate;
  let stream: ReadStream = null;
  let recptr: XLogRecPtr = 0;
  rel = info.index;
  metabuf[0] = InvalidBuffer;
  stream_private = new HashBulkDeleteStreamPrivate();
  stream = null;
  tuples_removed[0] = 0;
  num_index_tuples[0] = 0;
  // Set up the streaming read before fetching the cached metapage as read
  // stream initialization may process relcache invalidation messages,
  // invalidating the cached metapage.  It is safe to use batchmode as
  // hash_bulkdelete_read_stream_cb takes no locks.
  stream = read_stream_begin_relation(READ_STREAM_MAINTENANCE | READ_STREAM_USE_BATCHING, info.strategy, rel, MAIN_FORKNUM, hash_bulkdelete_read_stream_cb, stream_private, 0);
  // We need a copy of the metapage so that we can use its hashm_spares[]
  // values to compute bucket page addresses, but a cached copy should be
  // good enough.  (If not, we'll detect that further down and refresh the
  // cache as necessary.)
  cachedmetap = _hash_getcachedmetap(rel, metabuf, false);
  orig_maxbucket = cachedmetap.hashm_maxbucket;
  orig_ntuples = cachedmetap.hashm_ntuples;
  // Scan the buckets that we know exist
  cur_bucket = 0;
  cur_maxbucket = orig_maxbucket;
  // Set up streaming read for primary bucket pages
  stream_private.metap = cachedmetap;
  stream_private.next_bucket = cur_bucket;
  stream_private.max_bucket = cur_maxbucket;
  bucket_loop$again: for (;;) {
    while (cur_bucket <= cur_maxbucket) {
      let bucket_blkno: BlockNumber = 0;
      let blkno: BlockNumber = 0;
      let bucket_buf: Buffer = 0;
      let buf: Buffer = 0;
      let bucket_opaque: HashPageOpaqueData = null;
      let page: Ptr = null;
      let split_cleanup: boolean = false;
      // call vacuum_delay_point while not holding any buffer lock
      vacuum_delay_point(false);
      // Get address of bucket's start page
      bucket_blkno = (((cur_bucket + (cur_bucket ? cachedmetap.hashm_spares$at((_hash_spareindex((cur_bucket + 1) >>> 0) - 1) >>> 0) : 0)) >>> 0) + 1) >>> 0;
      blkno = bucket_blkno;
      // We need to acquire a cleanup lock on the primary bucket page to out
      // wait concurrent scans before deleting the dead tuples.
      buf = read_stream_next_buffer(stream, null);
      LockBufferForCleanup(buf);
      _hash_checkpage(rel, buf, LH_BUCKET_PAGE);
      page = BufferGetPage(buf);
      bucket_opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      // If the bucket contains tuples that are moved by split, then we need
      // to delete such tuples.  We can't delete such tuples if the split
      // operation on bucket is not finished as those are needed by scans.
      if (!((bucket_opaque.hasho_flag & 32) !== 0) && (bucket_opaque.hasho_flag & 64) !== 0) {
        split_cleanup = true;
        // This bucket might have been split since we last held a lock on
        // the metapage.  If so, hashm_maxbucket, hashm_highmask and
        // hashm_lowmask might be old enough to cause us to fail to remove
        // tuples left behind by the most recent split.  To prevent that,
        // now that the primary page of the target bucket has been locked
        // (and thus can't be further split), check whether we need to
        // update our cached metapage data.
        if (bucket_opaque.hasho_prevblkno > cachedmetap.hashm_maxbucket) {
          cachedmetap = _hash_getcachedmetap(rel, metabuf, true);
          // Reset stream with updated metadata for remaining buckets.
          // The BUCKET_TO_BLKNO mapping depends on hashm_spares[],
          // which may have changed.
          stream_private.metap = cachedmetap;
          stream_private.next_bucket = (cur_bucket + 1) >>> 0;
          stream_private.max_bucket = cur_maxbucket;
          read_stream_reset(stream);
        }
      }
      bucket_buf = buf;
      hashbucketcleanup(rel, cur_bucket, bucket_buf, blkno, info.strategy, cachedmetap.hashm_maxbucket, cachedmetap.hashm_highmask, cachedmetap.hashm_lowmask, tuples_removed, num_index_tuples, split_cleanup, callback, callback_state);
      _hash_dropbuf(rel, bucket_buf);
      // Advance to next bucket
      cur_bucket = (cur_bucket + 1) >>> 0;
    }
    if (metabuf[0] === 0) {
      metabuf[0] = _hash_getbuf(rel, HASH_METAPAGE, HASH_NOLOCK, LH_META_PAGE);
    }
    // Write-lock metapage and check for split since we started
    LockBuffer(metabuf[0], BUFFER_LOCK_EXCLUSIVE);
    metap = HashMetaPageData.of(PageGetContents(BufferGetPage(metabuf[0])));
    if (cur_maxbucket !== metap.hashm_maxbucket) {
      // There's been a split, so process the additional bucket(s)
      LockBuffer(metabuf[0], BUFFER_LOCK_UNLOCK);
      cachedmetap = _hash_getcachedmetap(rel, metabuf, true);
      cur_maxbucket = cachedmetap.hashm_maxbucket;
      // Reset stream to process additional buckets from split
      stream_private.metap = cachedmetap;
      stream_private.next_bucket = cur_bucket;
      stream_private.max_bucket = cur_maxbucket;
      read_stream_reset(stream);
      continue bucket_loop$again;
    }
    // Stream should be exhausted since we processed all buckets
    read_stream_end(stream);
    // Okay, we're really done.  Update tuple count in metapage.
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    if (orig_maxbucket === metap.hashm_maxbucket && orig_ntuples === metap.hashm_ntuples) {
      // No one has split or inserted anything since start of scan, so
      // believe our count as gospel.
      metap.hashm_ntuples = num_index_tuples[0];
    } else {
      // Otherwise, our count is untrustworthy since we may have
      // double-scanned tuples in split buckets.  Proceed by dead-reckoning.
      // (Note: we still return estimated_count = false, because using this
      // count is better than not updating reltuples at all.)
      if (metap.hashm_ntuples > tuples_removed[0]) {
        metap.hashm_ntuples -= tuples_removed[0];
      } else {
        metap.hashm_ntuples = 0;
      }
      num_index_tuples[0] = metap.hashm_ntuples;
    }
    MarkBufferDirty(metabuf[0]);
    // XLOG stuff
    if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
      const xlrec = xl_hash_update_meta_page.alloc();
      xlrec.ntuples = metap.hashm_ntuples;
      XLogBeginInsert();
      XLogRegisterData(xlrec, SizeOfHashUpdateMetaPage);
      XLogRegisterBuffer(0, metabuf[0], REGBUF_STANDARD);
      recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_UPDATE_META_PAGE);
    } else {
      recptr = XLogGetFakeLSN(rel);
    }
    PageSetLSN(BufferGetPage(metabuf[0]), recptr);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    _hash_relbuf(rel, metabuf[0]);
    // return statistics
    if (stats === null) {
      stats = IndexBulkDeleteResult.palloc();
    }
    stats.estimated_count = false;
    stats.num_index_tuples = num_index_tuples[0];
    stats.tuples_removed += tuples_removed[0];
    // hashvacuumcleanup will fill in num_pages
    return stats;
  }
}

/**
 * Post-VACUUM cleanup.
 *
 * Result: a palloc'd struct containing statistical info for VACUUM displays.
 */
export function hashvacuumcleanup(info: IndexVacuumInfo, stats: IndexBulkDeleteResult): IndexBulkDeleteResult {
  const rel: RelationData = info.index;
  let num_pages: BlockNumber = 0;
  // If hashbulkdelete wasn't called, return NULL signifying no change
  // Note: this covers the analyze_only case too
  if (stats === null) {
    return null;
  }
  // update statistics
  num_pages = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
  stats.num_pages = num_pages;
  return stats;
}

/**
 * Helper function to perform deletion of index entries from a bucket.
 *
 * This function expects that the caller has acquired a cleanup lock on the
 * primary bucket page, and will return with a write lock again held on the
 * primary bucket page.  The lock won't necessarily be held continuously,
 * though, because we'll release it when visiting overflow pages.
 *
 * There can't be any concurrent scans in progress when we first enter this
 * function because of the cleanup lock we hold on the primary bucket page,
 * but as soon as we release that lock, there might be.  If those scans got
 * ahead of our cleanup scan, they might see a tuple before we kill it and
 * wake up only after VACUUM has completed and the TID has been recycled for
 * an unrelated tuple.  To avoid that calamity, we prevent scans from passing
 * our cleanup scan by locking the next page in the bucket chain before
 * releasing the lock on the previous page.  (This type of lock chaining is not
 * ideal, so we might want to look for a better solution at some point.)
 *
 * We need to retain a pin on the primary bucket to ensure that no concurrent
 * split can start.
 */
export function hashbucketcleanup(rel: RelationData, cur_bucket: Bucket, bucket_buf: Buffer, bucket_blkno: BlockNumber, bstrategy: BufferAccessStrategyData, maxbucket: number, highmask: number, lowmask: number, tuples_removed: Arr<number>, num_index_tuples: Arr<number>, split_cleanup: boolean, callback: IndexBulkDeleteCallback, callback_state: any): void {
  let blkno: BlockNumber = 0;
  let buf: Buffer = 0;
  let new_bucket: Bucket = InvalidBucket;
  let bucket_dirty: boolean = false;
  let recptr: XLogRecPtr = 0;
  blkno = bucket_blkno;
  buf = bucket_buf;
  if (split_cleanup) {
    new_bucket = _hash_get_newbucket_from_oldbucket(rel, cur_bucket, lowmask, maxbucket);
  }
  // Scan each page in bucket
  for (;;) {
    let opaque: HashPageOpaqueData = null;
    let offno: OffsetNumber = 0;
    let maxoffno: OffsetNumber = 0;
    let next_buf: Buffer = 0;
    let page: Ptr = null;
    let ndeletable: number = 0;
    let retain_pin: boolean = false;
    let clear_dead_marking: boolean = false;
    page = BufferGetPage(buf);
    opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    // Scan each tuple in page
    maxoffno = PageGetMaxOffsetNumber(page);
    const deletable = numbers(Uint16Array, 2048);
    for (offno = FirstOffsetNumber; offno <= maxoffno; offno = 1 + offno & 0xffff) {
      let htup: ItemPointerData = null;
      let itup: IndexTupleData = null;
      let bucket: Bucket = 0;
      let kill_tuple: boolean = false;
      itup = IndexTupleData.of(PageGetItem(page, PageGetItemId(page, offno)));
      htup = itup;
      // To remove the dead tuples, we strictly want to rely on results
      // of callback function.  refer btvacuumpage for detailed reason.
      if (callback !== null && callback(htup, callback_state)) {
        kill_tuple = true;
        if (tuples_removed) {
          tuples_removed[0] += 1;
        }
      } else if (split_cleanup) {
        // delete the tuples that are moved by split.
        bucket = _hash_hashkey2bucket(_hash_get_indextuple_hashkey(itup), maxbucket, highmask, lowmask);
        // mark the item for deletion
        if (bucket !== cur_bucket) {
          // We expect tuples to either belong to current bucket or
          // new_bucket.  This is ensured because we don't allow
          // further splits from bucket that contains garbage. See
          // comments in _hash_expandtable.
          kill_tuple = true;
        }
      }
      if (kill_tuple) {
        // mark the item for deletion
        deletable[ndeletable++] = offno;
      } else {
        // we're keeping it, so count it
        if (num_index_tuples) {
          num_index_tuples[0] += 1;
        }
      }
    }
    // retain the pin on primary bucket page till end of bucket scan
    if (blkno === bucket_blkno) {
      retain_pin = true;
    } else {
      retain_pin = false;
    }
    blkno = opaque.hasho_nextblkno;
    // Apply deletions, advance to next page and write page if needed.
    if (ndeletable > 0) {
      // No ereport(ERROR) until changes are logged
      set_CritSectionCount((CritSectionCount + 1) >>> 0);
      PageIndexMultiDelete(page, deletable, ndeletable);
      bucket_dirty = true;
      // Let us mark the page as clean if vacuum removes the DEAD tuples
      // from an index page. We do this by clearing
      // LH_PAGE_HAS_DEAD_TUPLES flag.
      if (tuples_removed !== null && tuples_removed[0] > 0 && (opaque.hasho_flag & 128) !== 0) {
        opaque.hasho_flag &= ~LH_PAGE_HAS_DEAD_TUPLES;
        clear_dead_marking = true;
      }
      MarkBufferDirty(buf);
      // XLOG stuff
      if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
        const xlrec = xl_hash_delete.alloc();
        xlrec.clear_dead_marking = clear_dead_marking;
        xlrec.is_primary_bucket_page = buf === bucket_buf;
        XLogBeginInsert();
        XLogRegisterData(xlrec, SizeOfHashDelete);
        // bucket buffer was not changed, but still needs to be
        // registered to ensure that we can acquire a cleanup lock on
        // it during replay.
        if (!xlrec.is_primary_bucket_page) {
          const flags: number = REGBUF_STANDARD | REGBUF_NO_IMAGE | REGBUF_NO_CHANGE;
          XLogRegisterBuffer(0, bucket_buf, flags);
        }
        XLogRegisterBuffer(1, buf, REGBUF_STANDARD);
        XLogRegisterBufData(1, typed(deletable, "u16"), ndeletable * 2 >>> 0);
        recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_DELETE);
      } else {
        recptr = XLogGetFakeLSN(rel);
      }
      PageSetLSN(BufferGetPage(buf), recptr);
      set_CritSectionCount((CritSectionCount - 1) >>> 0);
    }
    // bail out if there are no more pages to scan.
    if (!BlockNumberIsValid(blkno)) {
      break;
    }
    next_buf = _hash_getbuf_with_strategy(rel, blkno, HASH_WRITE, LH_OVERFLOW_PAGE, bstrategy);
    // release the lock on previous page after acquiring the lock on next
    // page
    if (retain_pin) {
      LockBuffer(buf, BUFFER_LOCK_UNLOCK);
    } else {
      _hash_relbuf(rel, buf);
    }
    buf = next_buf;
  }
  // lock the bucket page to clear the garbage flag and squeeze the bucket.
  // if the current buffer is same as bucket buffer, then we already have
  // lock on bucket page.
  if (buf !== bucket_buf) {
    _hash_relbuf(rel, buf);
    LockBuffer(bucket_buf, BUFFER_LOCK_EXCLUSIVE);
  }
  // Clear the garbage flag from bucket after deleting the tuples that are
  // moved by split.  We purposefully clear the flag before squeeze bucket,
  // so that after restart, vacuum shouldn't again try to delete the moved
  // by split tuples.
  if (split_cleanup) {
    let bucket_opaque: HashPageOpaqueData = null;
    let page: Ptr = null;
    page = BufferGetPage(bucket_buf);
    bucket_opaque = HashPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    // No ereport(ERROR) until changes are logged
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    bucket_opaque.hasho_flag &= ~LH_BUCKET_NEEDS_SPLIT_CLEANUP;
    MarkBufferDirty(bucket_buf);
    // XLOG stuff
    if (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) {
      XLogBeginInsert();
      XLogRegisterBuffer(0, bucket_buf, REGBUF_STANDARD);
      recptr = XLogInsert(RM_HASH_ID, XLOG_HASH_SPLIT_CLEANUP);
    } else {
      recptr = XLogGetFakeLSN(rel);
    }
    PageSetLSN(page, recptr);
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
  }
  // If we have deleted anything, try to compact free space.  For squeezing
  // the bucket, we must have a cleanup lock, else it can impact the
  // ordering of tuples for a scan that has started before it.
  if (bucket_dirty && IsBufferCleanupOK(bucket_buf)) {
    _hash_squeezebucket(rel, cur_bucket, bucket_blkno, bucket_buf, bstrategy);
  } else {
    LockBuffer(bucket_buf, BUFFER_LOCK_UNLOCK);
  }
}

export function hashtranslatestrategy(strategy: StrategyNumber, opfamily: Oid): CompareType {
  if (strategy === HTEqualStrategyNumber) {
    return COMPARE_EQ;
  }
  return COMPARE_INVALID;
}

export function hashtranslatecmptype(cmptype: CompareType, opfamily: Oid): StrategyNumber {
  if (cmptype === COMPARE_EQ) {
    return HTEqualStrategyNumber;
  }
  return InvalidStrategy;
}
