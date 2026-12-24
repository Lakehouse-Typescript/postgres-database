// verify_nbtree.c
//   Verifies the integrity of nbtree indexes based on invariants.
//
// For B-Tree indexes, verification includes checking that each page in the
// target index has items in logical order as reported by an insertion scankey
// (the insertion scankey sort-wise NULL semantics are needed for
// verification).
//
// When index-to-heap verification is requested, a Bloom filter is used to
// fingerprint all tuples in the target index, as the index is traversed to
// verify its structure.  A heap scan later uses Bloom filter probes to verify
// that every visible heap tuple has a matching index tuple.
//
//
// Copyright (c) 2017-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   contrib/amcheck/verify_nbtree.c
import { index_form_tuple } from '../../backend/access/common/indextuple.ts';
import { _bt_form_posting } from '../../backend/access/nbtree/nbtdedup.ts';
import { _bt_checkpage, _bt_metaversion, _bt_relbuf } from '../../backend/access/nbtree/nbtpage.ts';
import { _bt_binsrch_insert, _bt_compare, _bt_search } from '../../backend/access/nbtree/nbtsearch.ts';
import { _bt_allequalimage, _bt_check_natts, _bt_mkscankey } from '../../backend/access/nbtree/nbtutils.ts';
import { table_slot_create } from '../../backend/access/table/tableam.ts';
import { XactIsoLevel } from '../../backend/access/transam/xact.ts';
import { BuildIndexInfo } from '../../backend/catalog/index.ts';
import { ExecDropSingleTupleTableSlot } from '../../backend/executor/execTuples.ts';
import { bloom_add_element, bloom_create, bloom_free, bloom_lacks_element, bloom_prop_bits_set } from '../../backend/lib/bloomfilter.ts';
import { ReadBufferExtended, RelationGetNumberOfBlocksInFork, UnlockReleaseBuffer } from '../../backend/storage/buffer/bufmgr.ts';
import { GetAccessStrategy } from '../../backend/storage/buffer/freelist.ts';
import { ItemPointerCompare } from '../../backend/storage/page/itemptr.ts';
import { smgrexists } from '../../backend/storage/smgr/smgr.ts';
import { errcode, errdetail, errdetail_internal, errhint, errmsg, errmsg_internal } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum } from '../../backend/utils/fmgr/fmgr.ts';
import { maintenance_work_mem } from '../../backend/utils/init/globals.ts';
import { CurrentMemoryContext, MemoryContextDelete, MemoryContextReset } from '../../backend/utils/mmgr/mcxt.ts';
import { GetTransactionSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../../backend/utils/time/snapmgr.ts';
import { pg_global_prng_state, pg_prng_uint64 } from '../../common/pg_prng.ts';
import { psprintf } from '../../common/psprintf.ts';
import { TOAST_INDEX_TARGET } from '../../include/access/heaptoast.ts';
import { HeapTupleHeaderGetXmin } from '../../include/access/htup_details.inline.ts';
import { IndexTupleData, MaxIndexTuplesPerPage } from '../../include/access/itup.ts';
import { IndexTupleHasVarwidths, IndexTupleSize, index_getattr } from '../../include/access/itup.inline.ts';
import { BTInsertStateData, BTMaxItemSize, BTMaxItemSizeNoHeapTid, BTMetaPageData, BTPageOpaqueData, BTREE_MAGIC, BTREE_METAPAGE, BTREE_MIN_VERSION, BTREE_VERSION, BT_READ, P_HIKEY, P_NONE } from '../../include/access/nbtree.ts';
import { BTreeTupleGetDownLink, BTreeTupleGetHeapTID, BTreeTupleGetMaxHeapTID, BTreeTupleGetNPosting, BTreeTupleGetPostingN, BTreeTupleGetTopParent, BTreeTupleIsPivot, BTreeTupleIsPosting } from '../../include/access/nbtree.inline.ts';
import { table_beginscan_strat, table_index_build_scan, table_tuple_fetch_row_version } from '../../include/access/tableam.inline.ts';
import { TransactionIdPrecedes } from '../../include/access/transam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { BTREE_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { TYPSTORAGE_EXTENDED, TYPSTORAGE_MAIN } from '../../include/catalog/pg_type_d.ts';
import { MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { BLCKSZ } from '../../include/pg_config.ts';
import { InvalidBlockNumber } from '../../include/storage/block.ts';
import { BlockNumberIsValid } from '../../include/storage/block.inline.ts';
import { InvalidBuffer } from '../../include/storage/buf.ts';
import { BAS_BULKREAD, RBM_NORMAL } from '../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../include/storage/bufmgr.inline.ts';
import { PageHeaderData } from '../../include/storage/bufpage.ts';
import { PageGetContents, PageGetItem, PageGetItemId, PageGetLSN, PageGetMaxOffsetNumber, PageValidateSpecialPointer } from '../../include/storage/bufpage.inline.ts';
import { ItemIdData } from '../../include/storage/itemid.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerGetBlockNumber, ItemPointerGetBlockNumberNoCheck, ItemPointerGetOffsetNumber, ItemPointerGetOffsetNumberNoCheck, ItemPointerIsValid } from '../../include/storage/itemptr.inline.ts';
import { AccessShareLock, ShareLock } from '../../include/storage/lockdefs.ts';
import { InvalidOffsetNumber } from '../../include/storage/off.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, charArray, compareAs, elemAt, memcpy, newArray, refAt, samePtr, setPlain, shr64, sizeof, struct, subArr } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetObjectId, DatumGetPointer, SET_VARSIZE_SHORT, VARATT_CAN_MAKE_SHORT, VARATT_CONVERTED_SHORT_SIZE, VARATT_IS_COMPRESSED, VARATT_IS_EXTERNAL, VARDATA, VARSIZE_ANY } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { amcheck_lock_relation_and_check } from './verify_common.ts';
import type { bloom_filter } from '../../backend/lib/bloomfilter.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { BTScanInsertData } from '../../include/access/nbtree.ts';
import type { TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { IndexInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { Buffer } from '../../include/storage/buf.ts';
import type { OffsetNumber } from '../../include/storage/off.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

export const InvalidBtreeLevel = 4294967295;

/**
 * State associated with verifying a B-Tree index
 *
 * target is the point of reference for a verification operation.
 *
 * Other B-Tree pages may be allocated, but those are always auxiliary (e.g.,
 * they are current target's child pages).  Conceptually, problems are only
 * ever found in the current target page (or for a particular heap tuple during
 * heapallindexed verification).  Each page found by verification's left/right,
 * top/bottom scan becomes the target exactly once.
 */
export class BtreeCheckState extends Struct {
  rel: RelationData = null;
  heaprel: RelationData = null;
  heapkeyspace: boolean = false;
  readonly: boolean = false;
  heapallindexed: boolean = false;
  rootdescend: boolean = false;
  checkunique: boolean = false;
  targetcontext: MemoryContextData = null;
  checkstrategy: BufferAccessStrategyData = null;
  indexinfo: IndexInfo = null;
  snapshot: SnapshotData = null;
  target: Ptr = null;
  targetblock: BlockNumber = 0;
  targetlsn: XLogRecPtr = 0;
  lowkey: IndexTupleData = null;
  prevrightlink: BlockNumber = 0;
  previncompletesplit: boolean = false;
  filter: bloom_filter = null;
  heaptuplespresent: bigint = 0n;
  $copy(s: any): void { this.rel = s.rel; this.heaprel = s.heaprel; this.heapkeyspace = s.heapkeyspace; this.readonly = s.readonly; this.heapallindexed = s.heapallindexed; this.rootdescend = s.rootdescend; this.checkunique = s.checkunique; this.targetcontext = s.targetcontext; this.checkstrategy = s.checkstrategy; this.indexinfo = s.indexinfo; this.snapshot = s.snapshot; this.target = s.target; this.targetblock = s.targetblock; this.targetlsn = s.targetlsn; this.lowkey = s.lowkey; this.prevrightlink = s.prevrightlink; this.previncompletesplit = s.previncompletesplit; this.filter = s.filter; this.heaptuplespresent = s.heaptuplespresent; }
  $clear(): void { this.rel = null; this.heaprel = null; this.heapkeyspace = false; this.readonly = false; this.heapallindexed = false; this.rootdescend = false; this.checkunique = false; this.targetcontext = null; this.checkstrategy = null; this.indexinfo = null; this.snapshot = null; this.target = null; this.targetblock = 0; this.targetlsn = 0; this.lowkey = null; this.prevrightlink = 0; this.previncompletesplit = false; this.filter = null; this.heaptuplespresent = 0n; }
  static at(p: BtreeCheckState, i: number): BtreeCheckState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["heaprel", 8, "ptr", 0], ["heapkeyspace", 16, "bool", 0], ["readonly", 17, "bool", 0], ["heapallindexed", 18, "bool", 0], ["rootdescend", 19, "bool", 0], ["checkunique", 20, "bool", 0], ["targetcontext", 24, "ptr", 0], ["checkstrategy", 32, "ptr", 0], ["indexinfo", 40, "ptr", 0], ["snapshot", 48, "ptr", 0], ["target", 56, "ptr", 0], ["targetblock", 64, "u32", 0], ["targetlsn", 72, "un64", 0], ["lowkey", 80, "ptr", 0], ["prevrightlink", 88, "u32", 0], ["previncompletesplit", 92, "bool", 0], ["filter", 96, "ptr", 0], ["heaptuplespresent", 104, "i64", 0]];
}

/** Starting point for verifying an entire B-Tree index level */
export class BtreeLevel extends Struct {
  level: number = 0;
  leftmost: BlockNumber = 0;
  istruerootlevel: boolean = false;
  $copy(s: any): void { this.level = s.level; this.leftmost = s.leftmost; this.istruerootlevel = s.istruerootlevel; }
  $clear(): void { this.level = 0; this.leftmost = 0; this.istruerootlevel = false; }
  static at(p: BtreeLevel, i: number): BtreeLevel { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["level", 0, "u32", 0], ["leftmost", 4, "u32", 0], ["istruerootlevel", 8, "bool", 0]];
}

/**
 * Information about the last visible entry with current B-tree key.  Used
 * for validation of the unique constraint.
 */
export class BtreeLastVisibleEntry extends Struct {
  /** Index block */
  blkno: BlockNumber = 0;
  /** Offset on index block */
  offset: OffsetNumber = 0;
  postingIndex: number = 0;
  /** Heap tid */
  tid: ItemPointerData = null;
  $copy(s: any): void { this.blkno = s.blkno; this.offset = s.offset; this.postingIndex = s.postingIndex; this.tid = s.tid; }
  $clear(): void { this.blkno = 0; this.offset = 0; this.postingIndex = 0; this.tid = null; }
  static at(p: BtreeLastVisibleEntry, i: number): BtreeLastVisibleEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["blkno", 0, "u32", 0], ["offset", 4, "u16", 0], ["postingIndex", 8, "i32", 0], ["tid", 16, "ptr", 0]];
}

/** arguments for the bt_index_check_callback callback */
export class BTCallbackState extends Struct {
  parentcheck: boolean = false;
  heapallindexed: boolean = false;
  rootdescend: boolean = false;
  checkunique: boolean = false;
  $copy(s: any): void { this.parentcheck = s.parentcheck; this.heapallindexed = s.heapallindexed; this.rootdescend = s.rootdescend; this.checkunique = s.checkunique; }
  $clear(): void { this.parentcheck = false; this.heapallindexed = false; this.rootdescend = false; this.checkunique = false; }
  static at(p: BTCallbackState, i: number): BTCallbackState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["parentcheck", 0, "bool", 0], ["heapallindexed", 1, "bool", 0], ["rootdescend", 2, "bool", 0], ["checkunique", 3, "bool", 0]];
}

/** For error reports. */
const $c = 'verify_nbtree.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: $("amcheck"), version: $("19.0") });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

// A B-Tree cannot possibly have this many levels, since there must be one
// block per level, which is bound by the range of BlockNumber:

// State associated with verifying a B-Tree index
//
// target is the point of reference for a verification operation.
//
// Other B-Tree pages may be allocated, but those are always auxiliary (e.g.,
// they are current target's child pages).  Conceptually, problems are only
// ever found in the current target page (or for a particular heap tuple during
// heapallindexed verification).  Each page found by verification's left/right,
// top/bottom scan becomes the target exactly once.

// Unchanging state, established at start of verification:

// B-Tree Index Relation and associated heap relation

// rel is heapkeyspace index?

// ShareLock held on heap/index, rather than AccessShareLock?

// Also verifying heap has no unindexed tuples?

// Also making sure non-pivot tuples can be found by new search?

// Also check uniqueness constraint if index is unique

// Per-page context

// Buffer access strategy

// Info for uniqueness checking. Fill this field and the one below once
// per index check.

// Table scan snapshot for heapallindexed and checkunique

// Mutable state, for verification of particular page:

// Current target page

// Target block number

// Target page's LSN

// Low key: high key of left sibling of target page.  Used only for child
// verification.  So, 'lowkey' is kept only when 'readonly' is set.

// The rightlink and incomplete split flag of block one level down to the
// target page, which was visited last time via downlink from target page.
// We use it to check for missing downlinks.

// Mutable state, for optional heapallindexed verification:

// Bloom filter fingerprints B-Tree index

// Debug counter

// Starting point for verifying an entire B-Tree index level

// Level number (0 is leaf page level).

// Left most block on level.  Scan of level begins here.

// Is this level reported as "true" root level by meta page?

// Information about the last visible entry with current B-tree key.  Used
// for validation of the unique constraint.

// Index block

// Offset on index block

// Number in the posting list (-1 for
// non-deduplicated tuples)

// Heap tid

/** arguments for the bt_index_check_callback callback */
let pg_finfo_bt_index_check$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_index_check(): Pg_finfo_record {
  return pg_finfo_bt_index_check$my_finfo;
}

let pg_finfo_bt_index_parent_check$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_bt_index_parent_check(): Pg_finfo_record {
  return pg_finfo_bt_index_parent_check$my_finfo;
}

/**
 * bt_index_check(index regclass, heapallindexed boolean, checkunique boolean)
 *
 * Verify integrity of B-Tree index.
 *
 * Acquires AccessShareLock on heap & index relations.  Does not consider
 * invariants that exist between parent/child pages.  Optionally verifies
 * that heap does not contain any unindexed or incorrectly indexed tuples.
 */
export function bt_index_check(fcinfo: FunctionCallInfoBaseData): Datum {
  const indrelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const args = new BTCallbackState();
  args.heapallindexed = false;
  args.rootdescend = false;
  args.parentcheck = false;
  args.checkunique = false;
  if (fcinfo.nargs >= 2) {
    args.heapallindexed = DatumGetBool(fcinfo.args[1].value);
  }
  if (fcinfo.nargs >= 3) {
    args.checkunique = DatumGetBool(fcinfo.args[2].value);
  }
  amcheck_lock_relation_and_check(indrelid, BTREE_AM_OID, bt_index_check_callback, AccessShareLock, args);
  return 0;
}

/**
 * bt_index_parent_check(index regclass, heapallindexed boolean, rootdescend boolean, checkunique boolean)
 *
 * Verify integrity of B-Tree index.
 *
 * Acquires ShareLock on heap & index relations.  Verifies that downlinks in
 * parent pages are valid lower bounds on child pages.  Optionally verifies
 * that heap does not contain any unindexed or incorrectly indexed tuples.
 */
export function bt_index_parent_check(fcinfo: FunctionCallInfoBaseData): Datum {
  const indrelid: Oid = DatumGetObjectId(fcinfo.args[0].value);
  const args = new BTCallbackState();
  args.heapallindexed = false;
  args.rootdescend = false;
  args.parentcheck = true;
  args.checkunique = false;
  if (fcinfo.nargs >= 2) {
    args.heapallindexed = DatumGetBool(fcinfo.args[1].value);
  }
  if (fcinfo.nargs >= 3) {
    args.rootdescend = DatumGetBool(fcinfo.args[2].value);
  }
  if (fcinfo.nargs >= 4) {
    args.checkunique = DatumGetBool(fcinfo.args[3].value);
  }
  amcheck_lock_relation_and_check(indrelid, BTREE_AM_OID, bt_index_check_callback, ShareLock, args);
  return 0;
}

/** Helper for bt_index_[parent_]check, coordinating the bulk of the work. */
export function bt_index_check_callback(indrel: RelationData, heaprel: RelationData, state_: any, readonly: boolean): void {
  const args: BTCallbackState = state_;
  const heapkeyspace = [false];
  const allequalimage = [false];
  if (!smgrexists(RelationGetSmgr(indrel), MAIN_FORKNUM)) {
    throw ereport(21, $c, 318, 'bt_index_check_callback')(errcode(33557032), errmsg("index \"%s\" lacks a main relation fork", indrel.rd_rel.relname.data));
  }
  // Extract metadata from metapage, and sanitize it in passing
  _bt_metaversion(indrel, heapkeyspace, allequalimage);
  if (allequalimage[0] && !heapkeyspace[0]) {
    throw ereport(21, $c, 326, 'bt_index_check_callback')(errcode(33557032), errmsg("index \"%s\" metapage has equalimage field set on unsupported nbtree version", indrel.rd_rel.relname.data));
  }
  if (allequalimage[0] && !_bt_allequalimage(indrel, false)) {
    throw ereport(21, $c, 331, 'bt_index_check_callback')(errcode(33557032), errmsg("index \"%s\" metapage incorrectly indicates that deduplication is safe", indrel.rd_rel.relname.data));
  }
  // Check index, possibly against table it is an index on
  bt_check_every_level(indrel, heaprel, heapkeyspace[0], readonly, args.heapallindexed, args.rootdescend, args.checkunique);
}

/**
 * Main entry point for B-Tree SQL-callable functions. Walks the B-Tree in
 * logical order, verifying invariants as it goes.  Optionally, verification
 * checks if the heap relation contains any tuples that are not represented in
 * the index but should be.
 *
 * It is the caller's responsibility to acquire appropriate heavyweight lock on
 * the index relation, and advise us if extra checks are safe when a ShareLock
 * is held.  (A lock of the same type must also have been acquired on the heap
 * relation.)
 *
 * A ShareLock is generally assumed to prevent any kind of physical
 * modification to the index structure, including modifications that VACUUM may
 * make.  This does not include setting of the LP_DEAD bit by concurrent index
 * scans, although that is just metadata that is not able to directly affect
 * any check performed here.  Any concurrent process that might act on the
 * LP_DEAD bit being set (recycle space) requires a heavyweight lock that
 * cannot be held while we hold a ShareLock.  (Besides, even if that could
 * happen, the ad-hoc recycling when a page might otherwise split is performed
 * per-page, and requires an exclusive buffer lock, which wouldn't cause us
 * trouble.  _bt_delitems_vacuum() may only delete leaf items, and so the extra
 * parent/child check cannot be affected.)
 */
export function bt_check_every_level(rel: RelationData, heaprel: RelationData, heapkeyspace: boolean, readonly: boolean, heapallindexed: boolean, rootdescend: boolean, checkunique: boolean): void {
  let state_: BtreeCheckState = null;
  let metapage: Ptr = null;
  let metad: BTMetaPageData = null;
  let previouslevel: number = 0;
  if (!readonly) {
    elog(14, $c, 376, 'bt_check_every_level')?.("verifying consistency of tree structure for index \"%s\"", rel.rd_rel.relname.data);
  } else {
    elog(14, $c, 379, 'bt_check_every_level')?.("verifying consistency of tree structure for index \"%s\" with cross-level checks", rel.rd_rel.relname.data);
  }
  // This assertion matches the one in index_getnext_tid().  See page
  // recycling/"visible to everyone" notes in nbtree README.
  // Initialize state for entire verification operation
  state_ = new BtreeCheckState();
  state_.rel = rel;
  state_.heaprel = heaprel;
  state_.heapkeyspace = heapkeyspace;
  state_.readonly = readonly;
  state_.heapallindexed = heapallindexed;
  state_.rootdescend = rootdescend;
  state_.checkunique = checkunique;
  state_.snapshot = null;
  if (state_.heapallindexed) {
    let total_pages: bigint = 0n;
    let total_elems: bigint = 0n;
    let seed: bigint = 0n;
    // Size Bloom filter based on estimated number of tuples in index,
    // while conservatively assuming that each block must contain at least
    // MaxTIDsPerBTreePage / 3 "plain" tuples -- see
    // bt_posting_plain_tuple() for definition, and details of how posting
    // list tuples are handled.
    total_pages = BigInt(RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM));
    total_elems = BigInt.asIntN(64, total_pages * 452n) > BigInt(Math.trunc(state_.rel.rd_rel.reltuples)) ? BigInt.asIntN(64, total_pages * 452n) : BigInt(Math.trunc(state_.rel.rd_rel.reltuples));
    // Generate a random seed to avoid repetition
    seed = pg_prng_uint64(pg_global_prng_state);
    // Create Bloom filter to fingerprint index
    state_.filter = bloom_create(total_elems, maintenance_work_mem, seed);
    state_.heaptuplespresent = 0n;
    // Register our own snapshot for heapallindexed, rather than asking
    // table_index_build_scan() to do this for us later.  This needs to
    // happen before index fingerprinting begins, so we can later be
    // certain that index fingerprinting should have reached all tuples
    // returned by table_index_build_scan().
    state_.snapshot = RegisterSnapshot(GetTransactionSnapshot());
    // GetTransactionSnapshot() always acquires a new MVCC snapshot in
    // READ COMMITTED mode.  A new snapshot is guaranteed to have all the
    // entries it requires in the index.
    //
    // We must defend against the possibility that an old xact snapshot
    // was returned at higher isolation levels when that snapshot is not
    // safe for index scans of the target index.  This is possible when
    // the snapshot sees tuples that are before the index's indcheckxmin
    // horizon.  Throwing an error here should be very rare.  It doesn't
    // seem worth using a secondary snapshot to avoid this.
    if (XactIsoLevel >= 2 && rel.rd_index.indcheckxmin && !TransactionIdPrecedes(HeapTupleHeaderGetXmin(rel.rd_indextuple.t_data), state_.snapshot.xmin)) {
      throw ereport(21, $c, 447, 'bt_check_every_level')(errcode(16777220), errmsg("index \"%s\" cannot be verified using transaction snapshot", rel.rd_rel.relname.data));
    }
  }
  // We need a snapshot to check the uniqueness of the index.  For better
  // performance, take it once per index check.  If one was already taken
  // above, use that.
  if (state_.checkunique) {
    state_.indexinfo = BuildIndexInfo(state_.rel);
    if (state_.indexinfo.ii_Unique && state_.snapshot === null) {
      state_.snapshot = RegisterSnapshot(GetTransactionSnapshot());
    }
  }
  if (state_.rootdescend && !state_.heapkeyspace) {
    throw ereport(21, $c, 468, 'bt_check_every_level')(errcode(1088), errmsg("cannot verify that tuples from index \"%s\" can each be found by an independent index search", rel.rd_rel.relname.data), errhint("Only B-Tree version 4 indexes support rootdescend verification."));
  }
  // Create context for page
  state_.targetcontext = AllocSetContextCreateInternal(CurrentMemoryContext, $("amcheck context"), 0, 8192, 8388608);
  state_.checkstrategy = GetAccessStrategy(BAS_BULKREAD);
  // Get true root block from meta-page
  metapage = palloc_btree_page(state_, BTREE_METAPAGE);
  metad = BTMetaPageData.of(PageGetContents(metapage));
  // Certain deletion patterns can result in "skinny" B-Tree indexes, where
  // the fast root and true root differ.
  //
  // Start from the true root, not the fast root, unlike conventional index
  // scans.  This approach is more thorough, and removes the risk of
  // following a stale fast root from the meta page.
  if (metad.btm_fastroot !== metad.btm_root) {
    ereport(14, $c, 493, 'bt_check_every_level')?.(errcode(128), errmsg_internal("harmless fast root mismatch in index \"%s\"", rel.rd_rel.relname.data), errdetail_internal("Fast root block %u (level %u) differs from true root block %u (level %u).", metad.btm_fastroot, metad.btm_fastlevel, metad.btm_root, metad.btm_level));
  }
  // Starting at the root, verify every level.  Move left to right, top to
  // bottom.  Note that there may be no pages other than the meta page (meta
  // page can indicate that root is P_NONE when the index is totally empty).
  previouslevel = InvalidBtreeLevel;
  let current = new BtreeLevel();
  current.level = metad.btm_level;
  current.leftmost = metad.btm_root;
  current.istruerootlevel = true;
  while (current.leftmost !== P_NONE) {
    // Verify this level, and get left most page for next level down, if
    // not at leaf level
    current.$set(bt_check_level_from_leftmost(state_, current.$clone()));
    if (current.leftmost === InvalidBlockNumber) {
      throw ereport(21, $c, 519, 'bt_check_every_level')(errcode(33557032), errmsg("index \"%s\" has no valid pages on level below %u or first level", rel.rd_rel.relname.data, previouslevel));
    }
    previouslevel = current.level;
  }
  // * Check whether heap contains unindexed/malformed tuples *
  if (state_.heapallindexed) {
    const indexinfo: IndexInfo = BuildIndexInfo(state_.rel);
    let scan: TableScanDescData = null;
    // Create our own scan for table_index_build_scan(), rather than
    // getting it to do so for us.  This is required so that we can
    // actually use the MVCC snapshot registered earlier.
    //
    // Note that table_index_build_scan() calls heap_endscan() for us.
    scan = table_beginscan_strat(state_.heaprel, state_.snapshot, 0, null, true, true);
    // relation
    // snapshot
    // number of keys
    // scan key
    // buffer access strategy OK
    // syncscan OK?
    // Scan will behave as the first scan of a CREATE INDEX CONCURRENTLY
    // behaves.
    //
    // It's okay that we don't actually use the same lock strength for the
    // heap relation as any other ii_Concurrent caller would.  We have no
    // reason to care about a concurrent VACUUM operation, since there
    // isn't going to be a second scan of the heap that needs to be sure
    // that there was no concurrent recycling of TIDs.
    indexinfo.ii_Concurrent = true;
    // Don't wait for uncommitted tuple xact commit/abort when index is a
    // unique index on a catalog (or an index used by an exclusion
    // constraint).  This could otherwise happen in the readonly case.
    indexinfo.ii_Unique = false;
    indexinfo.ii_ExclusionOps = null;
    indexinfo.ii_ExclusionProcs = null;
    indexinfo.ii_ExclusionStrats = null;
    elog(14, $c, 571, 'bt_check_every_level')?.("verifying that tuples from index \"%s\" are present in \"%s\"", state_.rel.rd_rel.relname.data, state_.heaprel.rd_rel.relname.data);
    table_index_build_scan(state_.heaprel, state_.rel, indexinfo, true, false, bt_tuple_present_callback, state_, scan);
    ereport(14, $c, 578, 'bt_check_every_level')?.(errmsg_internal("finished verifying presence of %ld tuples from table \"%s\" with bitset %.2f%% set", state_.heaptuplespresent, heaprel.rd_rel.relname.data, 100 * bloom_prop_bits_set(state_.filter)));
    bloom_free(state_.filter);
  }
  // Be tidy:
  if (state_.snapshot !== null) {
    UnregisterSnapshot(state_.snapshot);
  }
  MemoryContextDelete(state_.targetcontext);
}

/**
 * Given a left-most block at some level, move right, verifying each page
 * individually (with more verification across pages for "readonly"
 * callers).  Caller should pass the true root page as the leftmost initially,
 * working their way down by passing what is returned for the last call here
 * until level 0 (leaf page level) was reached.
 *
 * Returns state for next call, if any.  This includes left-most block number
 * one level lower that should be passed on next level/call, which is set to
 * P_NONE on last call here (when leaf level is verified).  Level numbers
 * follow the nbtree convention: higher levels have higher numbers, because new
 * levels are added only due to a root page split.  Note that prior to the
 * first root page split, the root is also a leaf page, so there is always a
 * level 0 (leaf level), and it's always the last level processed.
 *
 * Note on memory management:  State's per-page context is reset here, between
 * each call to bt_target_page_check().
 */
export function bt_check_level_from_leftmost(state_: BtreeCheckState, level: BtreeLevel): BtreeLevel {
  // State to establish early, concerning entire level
  let opaque: BTPageOpaqueData = null;
  let oldcontext: MemoryContextData = null;
  // Variables for iterating across level using right links
  let leftcurrent: BlockNumber = P_NONE;
  let current: BlockNumber = level.leftmost;
  const nextleveldown = new BtreeLevel();
  // Initialize return state
  nextleveldown.leftmost = InvalidBlockNumber;
  nextleveldown.level = InvalidBtreeLevel;
  nextleveldown.istruerootlevel = false;
  // Use page-level context for duration of this call
  oldcontext = MemoryContextSwitchTo(state_.targetcontext);
  elog(14, $c, 630, 'bt_check_level_from_leftmost')?.("verifying level %u%s", level.level, level.istruerootlevel ? $(" (true root level)") : level.level === 0 ? $(" (leaf level)") : $(""));
  state_.prevrightlink = InvalidBlockNumber;
  state_.previncompletesplit = false;
  do {
    nextpage: {
      // Don't rely on CHECK_FOR_INTERRUPTS() calls at lower level
      CHECK_FOR_INTERRUPTS();
      // Initialize state for this iteration
      state_.targetblock = current;
      state_.target = palloc_btree_page(state_, state_.targetblock);
      state_.targetlsn = PageGetLSN(state_.target);
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
      if ((opaque.btpo_flags & 20) !== 0) {
        // Since there cannot be a concurrent VACUUM operation in readonly
        // mode, and since a page has no links within other pages
        // (siblings and parent) once it is marked fully deleted, it
        // should be impossible to land on a fully deleted page in
        // readonly mode. See bt_child_check() for further details.
        //
        // The bt_child_check() P_ISDELETED() check is repeated here so
        // that pages that are only reachable through sibling links get
        // checked.
        if (state_.readonly && (opaque.btpo_flags & 4) !== 0) {
          throw ereport(21, $c, 663, 'bt_check_level_from_leftmost')(errcode(33557032), errmsg("downlink or sibling link points to deleted block in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u left block=%u left link from block=%u.", current, leftcurrent, opaque.btpo_prev));
        }
        if (opaque.btpo_next === 0) {
          throw ereport(21, $c, 671, 'bt_check_level_from_leftmost')(errcode(33557032), errmsg("block %u fell off the end of index \"%s\"", current, state_.rel.rd_rel.relname.data));
        } else {
          ereport(14, $c, 676, 'bt_check_level_from_leftmost')?.(errcode(128), errmsg_internal("block %u of index \"%s\" concurrently deleted", current, state_.rel.rd_rel.relname.data));
        }
        break nextpage;
      } else if (nextleveldown.leftmost === InvalidBlockNumber) {
        // A concurrent page split could make the caller supplied leftmost
        // block no longer contain the leftmost page, or no longer be the
        // true root, but where that isn't possible due to heavyweight
        // locking, check that the first valid page meets caller's
        // expectations.
        if (state_.readonly) {
          if (!bt_leftmost_ignoring_half_dead(state_, current, opaque)) {
            throw ereport(21, $c, 694, 'bt_check_level_from_leftmost')(errcode(33557032), errmsg("block %u is not leftmost in index \"%s\"", current, state_.rel.rd_rel.relname.data));
          }
          if (level.istruerootlevel && (!((opaque.btpo_flags & 2) !== 0) && !((opaque.btpo_flags & 128) !== 0))) {
            throw ereport(21, $c, 700, 'bt_check_level_from_leftmost')(errcode(33557032), errmsg("block %u is not true root in index \"%s\"", current, state_.rel.rd_rel.relname.data));
          }
        }
        // Before beginning any non-trivial examination of level, prepare
        // state for next bt_check_level_from_leftmost() invocation for
        // the next level for the next level down (if any).
        //
        // There should be at least one non-ignorable page per level,
        // unless this is the leaf level, which is assumed by caller to be
        // final level.
        if (!((opaque.btpo_flags & 1) !== 0)) {
          let itup: IndexTupleData = null;
          let itemid: ItemIdData = null;
          // Internal page -- downlink gets leftmost on next level
          itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, (opaque.btpo_next === 0 ? 1 : 2) & 0xffff);
          itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
          nextleveldown.leftmost = BTreeTupleGetDownLink(itup);
          nextleveldown.level = (opaque.btpo_level - 1) >>> 0;
        } else {
          // Leaf page -- final level caller must process.
          //
          // Note that this could also be the root page, if there has
          // been no root page split yet.
          nextleveldown.leftmost = P_NONE;
          nextleveldown.level = InvalidBtreeLevel;
        }
        // Finished setting up state for this call/level.  Control will
        // never end up back here in any future loop iteration for this
        // level.
      }
      // Sibling links should be in mutual agreement.  There arises
      // leftcurrent == P_NONE && btpo_prev != P_NONE when the left sibling
      // of the parent's low-key downlink is half-dead.  (A half-dead page
      // has no downlink from its parent.)  Under heavyweight locking, the
      // last bt_leftmost_ignoring_half_dead() validated this btpo_prev.
      // Without heavyweight locking, validation of the P_NONE case remains
      // unimplemented.
      if (opaque.btpo_prev !== leftcurrent && leftcurrent !== P_NONE) {
        bt_recheck_sibling_links(state_, opaque.btpo_prev, leftcurrent);
      }
      // Check level
      if (level.level !== opaque.btpo_level) {
        throw ereport(21, $c, 761, 'bt_check_level_from_leftmost')(errcode(33557032), errmsg("leftmost down link for level points to block in index \"%s\" whose level is not one level down", state_.rel.rd_rel.relname.data), errdetail_internal("Block pointed to=%u expected level=%u level in pointed to block=%u.", current, level.level, opaque.btpo_level));
      }
      // Verify invariants for page
      bt_target_page_check(state_);
    }
    // Try to detect circular links
    if (current === leftcurrent || current === opaque.btpo_prev) {
      throw ereport(21, $c, 775, 'bt_check_level_from_leftmost')(errcode(33557032), errmsg("circular link chain found in block %u of index \"%s\"", current, state_.rel.rd_rel.relname.data));
    }
    leftcurrent = current;
    current = opaque.btpo_next;
    if (state_.lowkey) {
      pfree(state_.lowkey);
      state_.lowkey = null;
    }
    // Copy current target high key as the low key of right sibling.
    // Allocate memory in upper level context, so it would be cleared
    // after reset of target context.
    //
    // We only need the low key in corner cases of checking child high
    // keys. We use high key only when incomplete split on the child level
    // falls to the boundary of pages on the target level.  See
    // bt_child_highkey_check() for details.  So, typically we won't end
    // up doing anything with low key, but it's simpler for general case
    // high key verification to always have it available.
    //
    // The correctness of managing low key in the case of concurrent
    // splits wasn't investigated yet.  Thankfully we only need low key
    // for readonly verification and concurrent splits won't happen.
    if (state_.readonly && opaque.btpo_next !== 0) {
      let itup: IndexTupleData = null;
      let itemid: ItemIdData = null;
      itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, P_HIKEY);
      itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
      state_.lowkey = IndexTupleData.allocIn(oldcontext, IndexTupleSize(itup));
      memcpy(state_.lowkey, itup, IndexTupleSize(itup));
    }
    // Free page and associated memory for this iteration
    MemoryContextReset(state_.targetcontext);
  } while (current !== P_NONE);
  if (state_.lowkey) {
    pfree(state_.lowkey);
    state_.lowkey = null;
  }
  // Don't change context for caller
  MemoryContextSwitchTo(oldcontext);
  return nextleveldown;
}

/** Check visibility of the table entry referenced by nbtree index */
export function heap_entry_is_visible(state_: BtreeCheckState, tid: ItemPointerData): boolean {
  let tid_visible: boolean = false;
  const slot: TupleTableSlot = table_slot_create(state_.heaprel, null);
  tid_visible = table_tuple_fetch_row_version(state_.heaprel, tid, state_.snapshot, slot);
  if (slot !== null) {
    ExecDropSingleTupleTableSlot(slot);
  }
  return tid_visible;
}

/**
 * Prepare an error message for unique constraint violation in
 * a btree index and report ERROR.
 */
export function bt_report_duplicate(state_: BtreeCheckState, lVis: BtreeLastVisibleEntry, nexttid: ItemPointerData, nblock: BlockNumber, noffset: OffsetNumber, nposting: number): void {
  let htid: Ptr = null;
  let nhtid: Ptr = null;
  let itid: Ptr = null;
  let nitid: Ptr = $("");
  let pposting: Ptr = $("");
  let pnposting: Ptr = $("");
  htid = psprintf("tid=(%u,%u)", ItemPointerGetBlockNumberNoCheck(lVis.tid), ItemPointerGetOffsetNumberNoCheck(lVis.tid));
  nhtid = psprintf("tid=(%u,%u)", ItemPointerGetBlockNumberNoCheck(nexttid), ItemPointerGetOffsetNumberNoCheck(nexttid));
  itid = psprintf("tid=(%u,%u)", lVis.blkno, lVis.offset);
  if (nblock !== lVis.blkno || noffset !== lVis.offset) {
    nitid = psprintf(" tid=(%u,%u)", nblock, noffset);
  }
  if (lVis.postingIndex >= 0) {
    pposting = psprintf(" posting %u", lVis.postingIndex);
  }
  if (nposting >= 0) {
    pnposting = psprintf(" posting %u", nposting);
  }
  throw ereport(21, $c, 887, 'bt_report_duplicate')(errcode(33557032), errmsg("index uniqueness is violated for index \"%s\"", state_.rel.rd_rel.relname.data), errdetail("Index %s%s and%s%s (point to heap %s and %s) page lsn=%X/%08X.", itid, pposting, nitid, pnposting, htid, nhtid, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
}

/** Check if current nbtree leaf entry complies with UNIQUE constraint */
export function bt_entry_unique_check(state_: BtreeCheckState, itup: IndexTupleData, targetblock: BlockNumber, offset: OffsetNumber, lVis: BtreeLastVisibleEntry): void {
  let tid: ItemPointerData = null;
  let has_visible_entry: boolean = false;
  // Current tuple has posting list. Report duplicate if TID of any posting
  // list entry is visible and lVis->tid is valid.
  if (BTreeTupleIsPosting(itup)) {
    for (let i: number = 0; i < BTreeTupleGetNPosting(itup); i++) {
      tid = BTreeTupleGetPostingN(itup, i);
      if (heap_entry_is_visible(state_, tid)) {
        has_visible_entry = true;
        if (ItemPointerIsValid(lVis.tid)) {
          bt_report_duplicate(state_, lVis, tid, targetblock, offset, i);
        }
        // Prevent double reporting unique constraint violation
        // between the posting list entries of the first tuple on the
        // page after cross-page check.
        if (lVis.blkno !== targetblock && ItemPointerIsValid(lVis.tid)) {
          return;
        }
        lVis.blkno = targetblock;
        lVis.offset = offset;
        lVis.postingIndex = i;
        lVis.tid = tid;
      }
    }
  } else {
    // Current tuple has no posting list. If TID is visible save info about it
    // for the next comparisons in the loop in bt_target_page_check(). Report
    // duplicate if lVis->tid is already valid.
    tid = BTreeTupleGetHeapTID(itup);
    if (heap_entry_is_visible(state_, tid)) {
      has_visible_entry = true;
      if (ItemPointerIsValid(lVis.tid)) {
        bt_report_duplicate(state_, lVis, tid, targetblock, offset, -1);
      }
      lVis.blkno = targetblock;
      lVis.offset = offset;
      lVis.tid = tid;
      lVis.postingIndex = -1;
    }
  }
  if (!has_visible_entry && lVis.blkno !== InvalidBlockNumber && lVis.blkno !== targetblock) {
    let posting: Ptr = $("");
    if (lVis.postingIndex >= 0) {
      posting = psprintf(" posting %u", lVis.postingIndex);
    }
    ereport(14, $c, 977, 'bt_entry_unique_check')?.(errcode(128), errmsg("index uniqueness can not be checked for index tid=(%u,%u) in index \"%s\"", targetblock, offset, state_.rel.rd_rel.relname.data), errdetail("It doesn't have visible heap tids and key is equal to the tid=(%u,%u)%s (points to heap tid=(%u,%u)).", lVis.blkno, lVis.offset, posting, ItemPointerGetBlockNumberNoCheck(lVis.tid), ItemPointerGetOffsetNumberNoCheck(lVis.tid)), errhint("VACUUM the table and repeat the check."));
  }
}

/**
 * Like P_LEFTMOST(start_opaque), but accept an arbitrarily-long chain of
 * half-dead, sibling-linked pages to the left.  If a half-dead page appears
 * under state->readonly, the database exited recovery between the first-stage
 * and second-stage WAL records of a deletion.
 */
export function bt_leftmost_ignoring_half_dead(state_: BtreeCheckState, start: BlockNumber, start_opaque: BTPageOpaqueData): boolean {
  let reached: BlockNumber = start_opaque.btpo_prev;
  let reached_from: BlockNumber = start;
  let all_half_dead: boolean = true;
  // To handle the !readonly case, we'd need to accept BTP_DELETED pages and
  // potentially observe nbtree/README "Page deletion and backwards scans".
  while (reached !== P_NONE && all_half_dead) {
    const page: Ptr = palloc_btree_page(state_, reached);
    const reached_opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    CHECK_FOR_INTERRUPTS();
    // Try to detect btpo_prev circular links.  _bt_unlink_halfdead_page()
    // writes that side-links will continue to point to the siblings.
    // Check btpo_next for that property.
    all_half_dead = (reached_opaque.btpo_flags & 16) !== 0 && reached !== start && reached !== reached_from && reached_opaque.btpo_next === reached_from;
    if (all_half_dead) {
      const pagelsn: XLogRecPtr = PageGetLSN(page);
      // pagelsn should point to an XLOG_BTREE_MARK_PAGE_HALFDEAD
      ereport(14, $c, 1032, 'bt_leftmost_ignoring_half_dead')?.(errcode(128), errmsg_internal("harmless interrupted page deletion detected in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u right block=%u page lsn=%X/%08X.", reached, reached_from, shr64(pagelsn, 32) >>> 0, pagelsn >>> 0));
      reached_from = reached;
      reached = reached_opaque.btpo_prev;
    }
    pfree(page);
  }
  return all_half_dead;
}

/**
 * Raise an error when target page's left link does not point back to the
 * previous target page, called leftcurrent here.  The leftcurrent page's
 * right link was followed to get to the current target page, and we expect
 * mutual agreement among leftcurrent and the current target page.  Make sure
 * that this condition has definitely been violated in the !readonly case,
 * where concurrent page splits are something that we need to deal with.
 *
 * Cross-page inconsistencies involving pages that don't agree about being
 * siblings are known to be a particularly good indicator of corruption
 * involving partial writes/lost updates.  The bt_right_page_check_scankey
 * check also provides a way of detecting cross-page inconsistencies for
 * !readonly callers, but it can only detect sibling pages that have an
 * out-of-order keyspace, which can't catch many of the problems that we
 * expect to catch here.
 *
 * The classic example of the kind of inconsistency that we can only catch
 * with this check (when in !readonly mode) involves three sibling pages that
 * were affected by a faulty page split at some point in the past.  The
 * effects of the split are reflected in the original page and its new right
 * sibling page, with a lack of any accompanying changes for the _original_
 * right sibling page.  The original right sibling page's left link fails to
 * point to the new right sibling page (its left link still points to the
 * original page), even though the first phase of a page split is supposed to
 * work as a single atomic action.  This subtle inconsistency will probably
 * only break backwards scans in practice.
 *
 * Note that this is the only place where amcheck will "couple" buffer locks
 * (and only for !readonly callers).  In general we prefer to avoid more
 * thorough cross-page checks in !readonly mode, but it seems worth the
 * complexity here.  Also, the performance overhead of performing lock
 * coupling here is negligible in practice.  Control only reaches here with a
 * non-corrupt index when there is a concurrent page split at the instant
 * caller crossed over to target page from leftcurrent page.
 */
export function bt_recheck_sibling_links(state_: BtreeCheckState, btpo_prev_from_target: BlockNumber, leftcurrent: BlockNumber): void {
  // passing metapage to BTPageGetOpaque() would give irrelevant findings
  if (!state_.readonly) {
    let lbuf: Buffer = 0;
    let newtargetbuf: Buffer = 0;
    let page: Ptr = null;
    let opaque: BTPageOpaqueData = null;
    let newtargetblock: BlockNumber = 0;
    // Couple locks in the usual order for nbtree:  Left to right
    lbuf = ReadBufferExtended(state_.rel, MAIN_FORKNUM, leftcurrent, RBM_NORMAL, state_.checkstrategy);
    LockBuffer(lbuf, BT_READ);
    _bt_checkpage(state_.rel, lbuf);
    page = BufferGetPage(lbuf);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    if ((opaque.btpo_flags & 4) !== 0) {
      // Cannot reason about concurrently deleted page -- the left link
      // in the page to the right is expected to point to some other
      // page to the left (not leftcurrent page).
      //
      // Note that we deliberately don't give up with a half-dead page.
      UnlockReleaseBuffer(lbuf);
      return;
    }
    newtargetblock = opaque.btpo_next;
    // Avoid self-deadlock when newtargetblock == leftcurrent
    if (newtargetblock !== leftcurrent) {
      newtargetbuf = ReadBufferExtended(state_.rel, MAIN_FORKNUM, newtargetblock, RBM_NORMAL, state_.checkstrategy);
      LockBuffer(newtargetbuf, BT_READ);
      _bt_checkpage(state_.rel, newtargetbuf);
      page = BufferGetPage(newtargetbuf);
      opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
      // btpo_prev_from_target may have changed; update it
      btpo_prev_from_target = opaque.btpo_prev;
    } else {
      // leftcurrent right sibling points back to leftcurrent block.
      // Index is corrupt.  Easiest way to handle this is to pretend
      // that we actually read from a distinct page that has an invalid
      // block number in its btpo_prev.
      newtargetbuf = InvalidBuffer;
      btpo_prev_from_target = InvalidBlockNumber;
    }
    // No need to check P_ISDELETED here, since new target block cannot be
    // marked deleted as long as we hold a lock on lbuf
    if (BufferIsValid(newtargetbuf)) {
      UnlockReleaseBuffer(newtargetbuf);
    }
    UnlockReleaseBuffer(lbuf);
    if (btpo_prev_from_target === leftcurrent) {
      // Report split in left sibling, not target (or new target)
      ereport(14, $c, 1158, 'bt_recheck_sibling_links')?.(errcode(2600), errmsg_internal("harmless concurrent page split detected in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u new right sibling=%u original right sibling=%u.", leftcurrent, newtargetblock, state_.targetblock));
      return;
    }
    // Index is corrupt.  Make sure that we report correct target page.
    //
    // This could have changed in cases where there was a concurrent page
    // split, as well as index corruption (at least in theory).  Note that
    // btpo_prev_from_target was already updated above.
    state_.targetblock = newtargetblock;
  }
  throw ereport(21, $c, 1178, 'bt_recheck_sibling_links')(errcode(33557032), errmsg("left link/right link pair in index \"%s\" not in agreement", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u left block=%u left link from block=%u.", state_.targetblock, leftcurrent, btpo_prev_from_target));
}

/**
 * Function performs the following checks on target page, or pages ancillary to
 * target page:
 *
 * - That every "real" data item is less than or equal to the high key, which
 *  is an upper bound on the items on the page.  Data items should be
 *  strictly less than the high key when the page is an internal page.
 *
 * - That within the page, every data item is strictly less than the item
 *  immediately to its right, if any (i.e., that the items are in order
 *  within the page, so that the binary searches performed by index scans are
 *  sane).
 *
 * - That the last data item stored on the page is strictly less than the
 *  first data item on the page to the right (when such a first item is
 *  available).
 *
 * - Various checks on the structure of tuples themselves.  For example, check
 *  that non-pivot tuples have no truncated attributes.
 *
 * - For index with unique constraint make sure that only one of table entries
 *   for equal keys is visible.
 *
 * Furthermore, when state passed shows ShareLock held, function also checks:
 *
 * - That all child pages respect strict lower bound from parent's pivot
 *  tuple.
 *
 * - That downlink to block was encountered in parent where that's expected.
 *
 * - That high keys of child pages matches corresponding pivot keys in parent.
 *
 * This is also where heapallindexed callers use their Bloom filter to
 * fingerprint IndexTuples for later table_index_build_scan() verification.
 *
 * Note:  Memory allocated in this routine is expected to be released by caller
 * resetting state->targetcontext.
 */
export function bt_target_page_check(state_: BtreeCheckState): void {
  let offset: OffsetNumber = 0;
  let max: OffsetNumber = 0;
  let topaque: BTPageOpaqueData = null;
  // Last visible entry info for checking indexes with unique constraint
  topaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
  max = PageGetMaxOffsetNumber(state_.target);
  elog(13, $c, 1238, 'bt_target_page_check')?.("verifying %u items on %s block %u", max, (topaque.btpo_flags & 1) !== 0 ? $("leaf") : $("internal"), state_.targetblock);
  // Check the number of attributes in high key. Note, rightmost page
  // doesn't contain a high key, so nothing to check
  if (topaque.btpo_next !== 0) {
    let itemid: ItemIdData = null;
    let itup: IndexTupleData = null;
    // Verify line pointer before checking tuple
    itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, P_HIKEY);
    if (!_bt_check_natts(state_.rel, state_.heapkeyspace, state_.target, P_HIKEY)) {
      itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
      throw ereport(21, $c, 1257, 'bt_target_page_check')(errcode(33557032), errmsg("wrong number of high key index tuple attributes in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index block=%u natts=%u block type=%s page lsn=%X/%08X.", state_.targetblock, BTreeTupleIsPivot(itup) ? ItemPointerGetOffsetNumberNoCheck(itup) & 0xfff : state_.rel.rd_index.indnatts, (topaque.btpo_flags & 1) !== 0 ? $("heap") : $("index"), shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
  }
  const lVis = new BtreeLastVisibleEntry();
  lVis.blkno = InvalidBlockNumber;
  lVis.offset = InvalidOffsetNumber;
  lVis.postingIndex = -1;
  // Loop over page items, starting from first non-highkey item, not high
  // key (if any).  Most tests are not performed for the "negative infinity"
  // real item (if any).
  for (offset = (topaque.btpo_next === 0 ? 1 : 2) & 0xffff; offset <= max; offset = 1 + offset & 0xffff) {
    let itemid: ItemIdData = null;
    let itup: IndexTupleData = null;
    let tupsize: number = 0;
    let skey: BTScanInsertData = null;
    let lowersizelimit: boolean = false;
    let scantid: ItemPointerData = null;
    // True if we already called bt_entry_unique_check() for the current
    // item.  This helps to avoid visiting the heap for keys, which are
    // anyway presented only once and can't comprise a unique violation.
    let unique_checked: boolean = false;
    CHECK_FOR_INTERRUPTS();
    itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, offset);
    itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
    tupsize = IndexTupleSize(itup);
    // lp_len should match the IndexTuple reported length exactly, since
    // lp_len is completely redundant in indexes, and both sources of
    // tuple length are MAXALIGN()'d.  nbtree does not use lp_len all that
    // frequently, and is surprisingly tolerant of corrupt lp_len fields.
    if (tupsize !== itemid.lp_len) {
      throw ereport(21, $c, 1306, 'bt_target_page_check')(errcode(33557032), errmsg("index tuple size does not equal lp_len in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=(%u,%u) tuple size=%zu lp_len=%u page lsn=%X/%08X.", state_.targetblock, offset, tupsize, itemid.lp_len | 0, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0), errhint("This could be a torn page problem."));
    }
    // Check the number of index tuple attributes
    if (!_bt_check_natts(state_.rel, state_.heapkeyspace, state_.target, offset)) {
      let tid: ItemPointerData = null;
      let itid: Ptr = null;
      let htid: Ptr = null;
      itid = psprintf("(%u,%u)", state_.targetblock, offset);
      tid = BTreeTupleGetPointsToTID(itup);
      htid = psprintf("(%u,%u)", ItemPointerGetBlockNumberNoCheck(tid), ItemPointerGetOffsetNumberNoCheck(tid));
      throw ereport(21, $c, 1330, 'bt_target_page_check')(errcode(33557032), errmsg("wrong number of index tuple attributes in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=%s natts=%u points to %s tid=%s page lsn=%X/%08X.", itid, BTreeTupleIsPivot(itup) ? ItemPointerGetOffsetNumberNoCheck(itup) & 0xfff : state_.rel.rd_index.indnatts, (topaque.btpo_flags & 1) !== 0 ? $("heap") : $("index"), htid, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
    // Don't try to generate scankey using "negative infinity" item on
    // internal pages. They are always truncated to zero attributes.
    if (offset_is_negative_infinity(topaque, offset)) {
      // We don't call bt_child_check() for "negative infinity" items.
      // But if we're performing downlink connectivity check, we do it
      // for every item including "negative infinity" one.
      if (!((topaque.btpo_flags & 1) !== 0) && state_.readonly) {
        bt_child_highkey_check(state_, offset, null, topaque.btpo_level);
      }
      continue;
    }
    // Readonly callers may optionally verify that non-pivot tuples can
    // each be found by an independent search that starts from the root.
    // Note that we deliberately don't do individual searches for each
    // TID, since the posting list itself is validated by other checks.
    if (state_.rootdescend && (topaque.btpo_flags & 1) !== 0 && !bt_rootdescend(state_, itup)) {
      const tid: ItemPointerData = BTreeTupleGetPointsToTID(itup);
      let itid: Ptr = null;
      let htid: Ptr = null;
      itid = psprintf("(%u,%u)", state_.targetblock, offset);
      htid = psprintf("(%u,%u)", ItemPointerGetBlockNumber(tid), ItemPointerGetOffsetNumber(tid));
      throw ereport(21, $c, 1380, 'bt_target_page_check')(errcode(33557032), errmsg("could not find tuple using search from root page in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=%s points to heap tid=%s page lsn=%X/%08X.", itid, htid, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
    // If tuple is a posting list tuple, make sure posting list TIDs are
    // in order
    if (BTreeTupleIsPosting(itup)) {
      let current: ItemPointerData = null;
      const last = ItemPointerData.alloc();
      ItemPointerCopy(BTreeTupleGetHeapTID(itup), last);
      for (let i: number = 1; i < BTreeTupleGetNPosting(itup); i++) {
        current = BTreeTupleGetPostingN(itup, i);
        if (ItemPointerCompare(current, last) <= 0) {
          const itid: Ptr = psprintf("(%u,%u)", state_.targetblock, offset);
          throw ereport(21, $c, 1409, 'bt_target_page_check')(errcode(33557032), errmsg_internal("posting list contains misplaced TID in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=%s posting list offset=%d page lsn=%X/%08X.", itid, i, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
        }
        ItemPointerCopy(current, last);
      }
    }
    // Build insertion scankey for current page offset
    skey = bt_mkscankey_pivotsearch(state_.rel, itup);
    // Make sure tuple size does not exceed the relevant BTREE_VERSION
    // specific limit.
    //
    // BTREE_VERSION 4 (which introduced heapkeyspace rules) requisitioned
    // a small amount of space from BTMaxItemSize() in order to ensure
    // that suffix truncation always has enough space to add an explicit
    // heap TID back to a tuple -- we pessimistically assume that every
    // newly inserted tuple will eventually need to have a heap TID
    // appended during a future leaf page split, when the tuple becomes
    // the basis of the new high key (pivot tuple) for the leaf page.
    //
    // Since the reclaimed space is reserved for that purpose, we must not
    // enforce the slightly lower limit when the extra space has been used
    // as intended.  In other words, there is only a cross-version
    // difference in the limit on tuple size within leaf pages.
    //
    // Still, we're particular about the details within BTREE_VERSION 4
    // internal pages.  Pivot tuples may only use the extra space for its
    // designated purpose.  Enforce the lower limit for pivot tuples when
    // an explicit heap TID isn't actually present. (In all other cases
    // suffix truncation is guaranteed to generate a pivot tuple that's no
    // larger than the firstright tuple provided to it by its caller.)
    lowersizelimit = skey.heapkeyspace && ((topaque.btpo_flags & 1) !== 0 || BTreeTupleGetHeapTID(itup) === null);
    if (tupsize > (lowersizelimit ? BTMaxItemSize : BTMaxItemSizeNoHeapTid)) {
      const tid: ItemPointerData = BTreeTupleGetPointsToTID(itup);
      let itid: Ptr = null;
      let htid: Ptr = null;
      itid = psprintf("(%u,%u)", state_.targetblock, offset);
      htid = psprintf("(%u,%u)", ItemPointerGetBlockNumberNoCheck(tid), ItemPointerGetOffsetNumberNoCheck(tid));
      throw ereport(21, $c, 1462, 'bt_target_page_check')(errcode(33557032), errmsg("index row size %zu exceeds maximum for index \"%s\"", tupsize, state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=%s points to %s tid=%s page lsn=%X/%08X.", itid, (topaque.btpo_flags & 1) !== 0 ? $("heap") : $("index"), htid, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
    // Fingerprint leaf page tuples (those that point to the heap)
    if (state_.heapallindexed && (topaque.btpo_flags & 1) !== 0 && !((itemid.lp_flags | 0) === 3)) {
      let norm: IndexTupleData = null;
      if (BTreeTupleIsPosting(itup)) {
        // Fingerprint all elements as distinct "plain" tuples
        for (let i: number = 0; i < BTreeTupleGetNPosting(itup); i++) {
          let logtuple: IndexTupleData = null;
          logtuple = bt_posting_plain_tuple(itup, i);
          norm = bt_normalize_tuple(state_, logtuple);
          bloom_add_element(state_.filter, norm, IndexTupleSize(norm));
          // Be tidy
          if (!samePtr(norm, logtuple)) {
            pfree(norm);
          }
          pfree(logtuple);
        }
      } else {
        norm = bt_normalize_tuple(state_, itup);
        bloom_add_element(state_.filter, norm, IndexTupleSize(norm));
        // Be tidy
        if (!samePtr(norm, itup)) {
          pfree(norm);
        }
      }
    }
    // * High key check *
    //
    // If there is a high key (if this is not the rightmost page on its
    // entire level), check that high key actually is upper bound on all
    // page items.  If this is a posting list tuple, we'll need to set
    // scantid to be highest TID in posting list.
    //
    // We prefer to check all items against high key rather than checking
    // just the last and trusting that the operator class obeys the
    // transitive law (which implies that all previous items also
    // respected the high key invariant if they pass the item order
    // check).
    //
    // Ideally, we'd compare every item in the index against every other
    // item in the index, and not trust opclass obedience of the
    // transitive law to bridge the gap between children and their
    // grandparents (as well as great-grandparents, and so on).  We don't
    // go to those lengths because that would be prohibitively expensive,
    // and probably not markedly more effective in practice.
    //
    // On the leaf level, we check that the key is <= the highkey.
    // However, on non-leaf levels we check that the key is < the highkey,
    // because the high key is "just another separator" rather than a copy
    // of some existing key item; we expect it to be unique among all keys
    // on the same level.  (Suffix truncation will sometimes produce a
    // leaf highkey that is an untruncated copy of the lastleft item, but
    // never any other item, which necessitates weakening the leaf level
    // check to <=.)
    //
    // Full explanation for why a highkey is never truly a copy of another
    // item from the same level on internal levels:
    //
    // While the new left page's high key is copied from the first offset
    // on the right page during an internal page split, that's not the
    // full story.  In effect, internal pages are split in the middle of
    // the firstright tuple, not between the would-be lastleft and
    // firstright tuples: the firstright key ends up on the left side as
    // left's new highkey, and the firstright downlink ends up on the
    // right side as right's new "negative infinity" item.  The negative
    // infinity tuple is truncated to zero attributes, so we're only left
    // with the downlink.  In other words, the copying is just an
    // implementation detail of splitting in the middle of a (pivot)
    // tuple. (See also: "Notes About Data Representation" in the nbtree
    // README.)
    scantid = skey.scantid;
    if (state_.heapkeyspace && BTreeTupleIsPosting(itup)) {
      skey.scantid = BTreeTupleGetMaxHeapTID(itup);
    }
    if (topaque.btpo_next !== 0 && !((topaque.btpo_flags & 1) !== 0 ? invariant_leq_offset(state_, skey, P_HIKEY) : invariant_l_offset(state_, skey, P_HIKEY))) {
      const tid: ItemPointerData = BTreeTupleGetPointsToTID(itup);
      let itid: Ptr = null;
      let htid: Ptr = null;
      itid = psprintf("(%u,%u)", state_.targetblock, offset);
      htid = psprintf("(%u,%u)", ItemPointerGetBlockNumberNoCheck(tid), ItemPointerGetOffsetNumberNoCheck(tid));
      throw ereport(21, $c, 1569, 'bt_target_page_check')(errcode(33557032), errmsg("high key invariant violated for index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=%s points to %s tid=%s page lsn=%X/%08X.", itid, (topaque.btpo_flags & 1) !== 0 ? $("heap") : $("index"), htid, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
    // Reset, in case scantid was set to (itup) posting tuple's max TID
    skey.scantid = scantid;
    // * Item order check *
    //
    // Check that items are stored on page in logical order, by checking
    // current item is strictly less than next item (if any).
    if ((1 + offset & 0xffff) <= max && !invariant_l_offset(state_, skey, 1 + offset & 0xffff)) {
      let tid: ItemPointerData = null;
      let itid: Ptr = null;
      let htid: Ptr = null;
      let nitid: Ptr = null;
      let nhtid: Ptr = null;
      itid = psprintf("(%u,%u)", state_.targetblock, offset);
      tid = BTreeTupleGetPointsToTID(itup);
      htid = psprintf("(%u,%u)", ItemPointerGetBlockNumberNoCheck(tid), ItemPointerGetOffsetNumberNoCheck(tid));
      nitid = psprintf("(%u,%u)", state_.targetblock, 1 + offset & 0xffff);
      // Reuse itup to get pointed-to heap location of second item
      itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, 1 + offset & 0xffff);
      itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
      tid = BTreeTupleGetPointsToTID(itup);
      nhtid = psprintf("(%u,%u)", ItemPointerGetBlockNumberNoCheck(tid), ItemPointerGetOffsetNumberNoCheck(tid));
      throw ereport(21, $c, 1615, 'bt_target_page_check')(errcode(33557032), errmsg("item order invariant violated for index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Lower index tid=%s (points to %s tid=%s) higher index tid=%s (points to %s tid=%s) page lsn=%X/%08X.", itid, (topaque.btpo_flags & 1) !== 0 ? $("heap") : $("index"), htid, nitid, (topaque.btpo_flags & 1) !== 0 ? $("heap") : $("index"), nhtid, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
    // If the index is unique verify entries uniqueness by checking the
    // heap tuples visibility.  Immediately check posting tuples and
    // tuples with repeated keys.  Postpone check for keys, which have the
    // first appearance.
    if (state_.checkunique && state_.indexinfo.ii_Unique && (topaque.btpo_flags & 1) !== 0 && !skey.anynullkeys && (BTreeTupleIsPosting(itup) || ItemPointerIsValid(lVis.tid))) {
      bt_entry_unique_check(state_, itup, state_.targetblock, offset, lVis);
      unique_checked = true;
    }
    if (state_.checkunique && state_.indexinfo.ii_Unique && (topaque.btpo_flags & 1) !== 0 && (1 + offset & 0xffff) <= max) {
      // Save current scankey tid
      scantid = skey.scantid;
      // Invalidate scankey tid to make _bt_compare compare only keys in
      // the item to report equality even if heap TIDs are different
      skey.scantid = null;
      // If next key tuple is different, invalidate last visible entry
      // data (whole index tuple or last posting in index tuple). Key
      // containing null value does not violate unique constraint and
      // treated as different to any other key.
      //
      // If the next key is the same as the previous one, do the
      // bt_entry_unique_check() call if it was postponed.
      if (_bt_compare(state_.rel, skey, state_.target, 1 + offset & 0xffff) !== 0 || skey.anynullkeys) {
        lVis.blkno = InvalidBlockNumber;
        lVis.offset = InvalidOffsetNumber;
        lVis.postingIndex = -1;
        lVis.tid = null;
      } else if (!unique_checked) {
        bt_entry_unique_check(state_, itup, state_.targetblock, offset, lVis);
      }
      skey.scantid = scantid; // Restore saved scan key state
    }
    // * Last item check *
    //
    // Check last item against next/right page's first data item's when
    // last item on page is reached.  This additional check will detect
    // transposed pages iff the supposed right sibling page happens to
    // belong before target in the key space.  (Otherwise, a subsequent
    // heap verification will probably detect the problem.)
    //
    // This check is similar to the item order check that will have
    // already been performed for every other "real" item on target page
    // when last item is checked.  The difference is that the next item
    // (the item that is compared to target's last item) needs to come
    // from the next/sibling page.  There may not be such an item
    // available from sibling for various reasons, though (e.g., target is
    // the rightmost page on level).
    if (offset === max) {
      let rightkey: BTScanInsertData = null;
      // first offset on a right index page (log only)
      const rightfirstoffset = [InvalidOffsetNumber];
      // Get item in next/right page
      rightkey = bt_right_page_check_scankey(state_, rightfirstoffset);
      if (rightkey !== null && !invariant_g_offset(state_, rightkey, max)) {
        // As explained at length in bt_right_page_check_scankey(),
        // there is a known !readonly race that could account for
        // apparent violation of invariant, which we must check for
        // before actually proceeding with raising error.  Our canary
        // condition is that target page was deleted.
        if (!state_.readonly) {
          // Get fresh copy of target page
          state_.target = palloc_btree_page(state_, state_.targetblock);
          // Note that we deliberately do not update target LSN
          topaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
          // All !readonly checks now performed; just return
          if ((topaque.btpo_flags & 20) !== 0) {
            return;
          }
        }
        throw ereport(21, $c, 1732, 'bt_target_page_check')(errcode(33557032), errmsg("cross page item order invariant violated for index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Last item on page tid=(%u,%u) page lsn=%X/%08X.", state_.targetblock, offset, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
      }
      // If index has unique constraint make sure that no more than one
      // found equal items is visible.
      if (state_.checkunique && state_.indexinfo.ii_Unique && rightkey !== null && (topaque.btpo_flags & 1) !== 0 && topaque.btpo_next !== 0) {
        const rightblock_number: BlockNumber = topaque.btpo_next;
        elog(13, $c, 1750, 'bt_target_page_check')?.("check cross page unique condition");
        // Make _bt_compare compare only index keys without heap TIDs.
        // rightkey->scantid is modified destructively but it is ok
        // for it is not used later.
        rightkey.scantid = null;
        // The first key on the next page is the same
        if (_bt_compare(state_.rel, rightkey, state_.target, max) === 0 && !rightkey.anynullkeys) {
          let rightpage: Ptr = null;
          // Do the bt_entry_unique_check() call if it was
          // postponed.
          if (!unique_checked) {
            bt_entry_unique_check(state_, itup, state_.targetblock, offset, lVis);
          }
          elog(13, $c, 1773, 'bt_target_page_check')?.("cross page equal keys");
          rightpage = palloc_btree_page(state_, rightblock_number);
          topaque = BTPageOpaqueData.of((PageValidateSpecialPointer(rightpage), rightpage.$add(PageHeaderData.of(rightpage).pd_special)));
          if ((topaque.btpo_flags & 20) !== 0) {
            pfree(rightpage);
            break;
          }
          if (!((topaque.btpo_flags & 1) !== 0)) {
            throw ereport(21, $c, 1785, 'bt_target_page_check')(errcode(33557032), errmsg("right block of leaf block is non-leaf for index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u page lsn=%X/%08X.", state_.targetblock, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
          }
          itemid = PageGetItemIdCareful(state_, rightblock_number, rightpage, rightfirstoffset[0]);
          itup = IndexTupleData.of(PageGetItem(rightpage, itemid));
          bt_entry_unique_check(state_, itup, rightblock_number, rightfirstoffset[0], lVis);
          pfree(rightpage);
        }
      }
    }
    // * Downlink check *
    //
    // Additional check of child items iff this is an internal page and
    // caller holds a ShareLock.  This happens for every downlink (item)
    // in target excluding the negative-infinity downlink (again, this is
    // because it has no useful value to compare).
    if (!((topaque.btpo_flags & 1) !== 0) && state_.readonly) {
      bt_child_check(state_, skey, offset);
    }
  }
  // Special case bt_child_highkey_check() call
  //
  // We don't pass a real downlink, but we've to finish the level
  // processing. If condition is satisfied, we've already processed all the
  // downlinks from the target level.  But there still might be pages to the
  // right of the child page pointer to by our rightmost downlink.  And they
  // might have missing downlinks.  This final call checks for them.
  if (!((topaque.btpo_flags & 1) !== 0) && topaque.btpo_next === 0 && state_.readonly) {
    bt_child_highkey_check(state_, InvalidOffsetNumber, null, topaque.btpo_level);
  }
}

/**
 * Return a scankey for an item on page to right of current target (or the
 * first non-ignorable page), sufficient to check ordering invariant on last
 * item in current target page.  Returned scankey relies on local memory
 * allocated for the child page, which caller cannot pfree().  Caller's memory
 * context should be reset between calls here.
 *
 * This is the first data item, and so all adjacent items are checked against
 * their immediate sibling item (which may be on a sibling page, or even a
 * "cousin" page at parent boundaries where target's rightlink points to page
 * with different parent page).  If no such valid item is available, return
 * NULL instead.
 *
 * Note that !readonly callers must reverify that target page has not
 * been concurrently deleted.
 *
 * Save rightfirstoffset for detailed error message.
 */
export function bt_right_page_check_scankey(state_: BtreeCheckState, rightfirstoffset: Arr<OffsetNumber>): BTScanInsertData {
  let opaque: BTPageOpaqueData = null;
  let rightitem: ItemIdData = null;
  let firstitup: IndexTupleData = null;
  let targetnext: BlockNumber = 0;
  let rightpage: Ptr = null;
  let nline: OffsetNumber = 0;
  // Determine target's next block number
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
  // If target is already rightmost, no right sibling; nothing to do here
  if (opaque.btpo_next === 0) {
    return null;
  }
  // General notes on concurrent page splits and page deletion:
  //
  // Routines like _bt_search() don't require *any* page split interlock
  // when descending the tree, including something very light like a buffer
  // pin. That's why it's okay that we don't either.  This avoidance of any
  // need to "couple" buffer locks is the raison d' etre of the Lehman & Yao
  // algorithm, in fact.
  //
  // That leaves deletion.  A deleted page won't actually be recycled by
  // VACUUM early enough for us to fail to at least follow its right link
  // (or left link, or downlink) and find its sibling, because recycling
  // does not occur until no possible index scan could land on the page.
  // Index scans can follow links with nothing more than their snapshot as
  // an interlock and be sure of at least that much.  (See page
  // recycling/"visible to everyone" notes in nbtree README.)
  //
  // Furthermore, it's okay if we follow a rightlink and find a half-dead or
  // dead (ignorable) page one or more times.  There will either be a
  // further right link to follow that leads to a live page before too long
  // (before passing by parent's rightmost child), or we will find the end
  // of the entire level instead (possible when parent page is itself the
  // rightmost on its level).
  targetnext = opaque.btpo_next;
  for (;;) {
    CHECK_FOR_INTERRUPTS();
    rightpage = palloc_btree_page(state_, targetnext);
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(rightpage), rightpage.$add(PageHeaderData.of(rightpage).pd_special)));
    if (!((opaque.btpo_flags & 20) !== 0) || opaque.btpo_next === 0) {
      break;
    }
    // We landed on a deleted or half-dead sibling page.  Step right until
    // we locate a live sibling page.
    ereport(13, $c, 1907, 'bt_right_page_check_scankey')?.(errcode(128), errmsg_internal("level %u sibling page in block %u of index \"%s\" was found deleted or half dead", opaque.btpo_level, targetnext, state_.rel.rd_rel.relname.data), errdetail_internal("Deleted page found when building scankey from right sibling."));
    targetnext = opaque.btpo_next;
    // Be slightly more pro-active in freeing this memory, just in case
    pfree(rightpage);
  }
  // No ShareLock held case -- why it's safe to proceed.
  //
  // Problem:
  //
  // We must avoid false positive reports of corruption when caller treats
  // item returned here as an upper bound on target's last item.  In
  // general, false positives are disallowed.  Avoiding them here when
  // caller is !readonly is subtle.
  //
  // A concurrent page deletion by VACUUM of the target page can result in
  // the insertion of items on to this right sibling page that would
  // previously have been inserted on our target page.  There might have
  // been insertions that followed the target's downlink after it was made
  // to point to right sibling instead of target by page deletion's first
  // phase. The inserters insert items that would belong on target page.
  // This race is very tight, but it's possible.  This is our only problem.
  //
  // Non-problems:
  //
  // We are not hindered by a concurrent page split of the target; we'll
  // never land on the second half of the page anyway.  A concurrent split
  // of the right page will also not matter, because the first data item
  // remains the same within the left half, which we'll reliably land on. If
  // we had to skip over ignorable/deleted pages, it cannot matter because
  // their key space has already been atomically merged with the first
  // non-ignorable page we eventually find (doesn't matter whether the page
  // we eventually find is a true sibling or a cousin of target, which we go
  // into below).
  //
  // Solution:
  //
  // Caller knows that it should reverify that target is not ignorable
  // (half-dead or deleted) when cross-page sibling item comparison appears
  // to indicate corruption (invariant fails).  This detects the single race
  // condition that exists for caller.  This is correct because the
  // continued existence of target block as non-ignorable (not half-dead or
  // deleted) implies that target page was not merged into from the right by
  // deletion; the key space at or after target never moved left.  Target's
  // parent either has the same downlink to target as before, or a <
  // downlink due to deletion at the left of target.  Target either has the
  // same highkey as before, or a highkey < before when there is a page
  // split. (The rightmost concurrently-split-from-target-page page will
  // still have the same highkey as target was originally found to have,
  // which for our purposes is equivalent to target's highkey itself never
  // changing, since we reliably skip over
  // concurrently-split-from-target-page pages.)
  //
  // In simpler terms, we allow that the key space of the target may expand
  // left (the key space can move left on the left side of target only), but
  // the target key space cannot expand right and get ahead of us without
  // our detecting it.  The key space of the target cannot shrink, unless it
  // shrinks to zero due to the deletion of the original page, our canary
  // condition.  (To be very precise, we're a bit stricter than that because
  // it might just have been that the target page split and only the
  // original target page was deleted.  We can be more strict, just not more
  // lax.)
  //
  // Top level tree walk caller moves on to next page (makes it the new
  // target) following recovery from this race.  (cf.  The rationale for
  // child/downlink verification needing a ShareLock within
  // bt_child_check(), where page deletion is also the main source of
  // trouble.)
  //
  // Note that it doesn't matter if right sibling page here is actually a
  // cousin page, because in order for the key space to be readjusted in a
  // way that causes us issues in next level up (guiding problematic
  // concurrent insertions to the cousin from the grandparent rather than to
  // the sibling from the parent), there'd have to be page deletion of
  // target's parent page (affecting target's parent's downlink in target's
  // grandparent page).  Internal page deletion only occurs when there are
  // no child pages (they were all fully deleted), and caller is checking
  // that the target's parent has at least one non-deleted (so
  // non-ignorable) child: the target page.  (Note that the first phase of
  // deletion atomically marks the page to be deleted half-dead/ignorable at
  // the same time downlink in its parent is removed, so caller will
  // definitely not fail to detect that this happened.)
  //
  // This trick is inspired by the method backward scans use for dealing
  // with concurrent page splits; concurrent page deletion is a problem that
  // similarly receives special consideration sometimes (it's possible that
  // the backwards scan will re-read its "original" block after failing to
  // find a right-link to it, having already moved in the opposite direction
  // (right/"forwards") a few times to try to locate one).  Just like us,
  // that happens only to determine if there was a concurrent page deletion
  // of a reference page, and just like us if there was a page deletion of
  // that reference page it means we can move on from caring about the
  // reference page.  See the nbtree README for a full description of how
  // that works.
  nline = PageGetMaxOffsetNumber(rightpage);
  // Get first data item, if any
  if ((opaque.btpo_flags & 1) !== 0 && nline >= (opaque.btpo_next === 0 ? 1 : 2)) {
    // Return first data item (if any)
    rightitem = PageGetItemIdCareful(state_, targetnext, rightpage, (opaque.btpo_next === 0 ? 1 : 2) & 0xffff);
    rightfirstoffset[0] = (opaque.btpo_next === 0 ? 1 : 2) & 0xffff;
  } else if (!((opaque.btpo_flags & 1) !== 0) && nline >= (1 + (opaque.btpo_next === 0 ? 1 : 2) & 0xffff)) {
    // Return first item after the internal page's "negative infinity"
    // item
    rightitem = PageGetItemIdCareful(state_, targetnext, rightpage, 1 + (opaque.btpo_next === 0 ? 1 : 2) & 0xffff);
  } else {
    // No first item.  Page is probably empty leaf page, but it's also
    // possible that it's an internal page with only a negative infinity
    // item.
    ereport(13, $c, 2038, 'bt_right_page_check_scankey')?.(errcode(128), errmsg_internal("%s block %u of index \"%s\" has no first data item", (opaque.btpo_flags & 1) !== 0 ? $("leaf") : $("internal"), targetnext, state_.rel.rd_rel.relname.data));
    return null;
  }
  // Return first real item scankey.  Note that this relies on right page
  // memory remaining allocated.
  firstitup = IndexTupleData.of(PageGetItem(rightpage, rightitem));
  return bt_mkscankey_pivotsearch(state_.rel, firstitup);
}

/**
 * Check if two tuples are binary identical except the block number.  So,
 * this function is capable to compare pivot keys on different levels.
 */
export function bt_pivot_tuple_identical(heapkeyspace: boolean, itup1: IndexTupleData, itup2: IndexTupleData): boolean {
  if (IndexTupleSize(itup1) !== IndexTupleSize(itup2)) {
    return false;
  }
  if (heapkeyspace) {
    // Offset number will contain important information in heapkeyspace
    // indexes: the number of attributes left in the pivot tuple following
    // suffix truncation.  Don't skip over it (compare it too).
    if (compareAs(refAt(itup1, 4, "u16"), "u16", refAt(itup2, 4, "u16"), "u16", IndexTupleSize(itup1) - 4 /* ip_posid */) !== 0) {
      return false;
    }
  } else {
    // Cannot rely on offset number field having consistent value across
    // levels on pg_upgrade'd !heapkeyspace indexes.  Compare contents of
    // tuple starting from just after item pointer (i.e. after block
    // number and offset number).
    if (compareAs(refAt(itup1, 6, "u16"), "u16", refAt(itup2, 6, "u16"), "u16", IndexTupleSize(itup1) - 6 /* t_info */) !== 0) {
      return false;
    }
  }
  return true;
}

/**
 * ---
 * Check high keys on the child level.  Traverse rightlinks from previous
 * downlink to the current one.  Check that there are no intermediate pages
 * with missing downlinks.
 *
 * If 'loaded_child' is given, it's assumed to be the page pointed to by the
 * downlink referenced by 'downlinkoffnum' of the target page.
 *
 * Basically this function is called for each target downlink and checks two
 * invariants:
 *
 * 1) You can reach the next child from previous one via rightlinks;
 * 2) Each child high key have matching pivot key on target level.
 *
 * Consider the sample tree picture.
 *
 *               1
 *           /       \
 *        2     <->     3
 *      /   \        /     \
 *    4  <>  5  <> 6 <> 7 <> 8
 *
 * This function will be called for blocks 4, 5, 6 and 8.  Consider what is
 * happening for each function call.
 *
 * - The function call for block 4 initializes data structure and matches high
 *   key of block 4 to downlink's pivot key of block 2.
 * - The high key of block 5 is matched to the high key of block 2.
 * - The block 6 has an incomplete split flag set, so its high key isn't
 *   matched to anything.
 * - The function call for block 8 checks that block 8 can be found while
 *   following rightlinks from block 6.  The high key of block 7 will be
 *   matched to downlink's pivot key in block 3.
 *
 * There is also final call of this function, which checks that there is no
 * missing downlinks for children to the right of the child referenced by
 * rightmost downlink in target level.
 */
export function bt_child_highkey_check(state_: BtreeCheckState, target_downlinkoffnum: OffsetNumber, loaded_child: Ptr, target_level: number): void {
  let blkno: BlockNumber = state_.prevrightlink;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let rightsplit: boolean = state_.previncompletesplit;
  let first: boolean = true;
  let itemid: ItemIdData = null;
  let itup: IndexTupleData = null;
  let downlink: BlockNumber = 0;
  if (target_downlinkoffnum !== 0 && target_downlinkoffnum <= 2048) {
    itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, target_downlinkoffnum);
    itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
    downlink = BTreeTupleGetDownLink(itup);
  } else {
    downlink = P_NONE;
  }
  // If no previous rightlink is memorized for current level just below
  // target page's level, we are about to start from the leftmost page. We
  // can't follow rightlinks from previous page, because there is no
  // previous page.  But we still can match high key.
  //
  // So we initialize variables for the loop above like there is previous
  // page referencing current child.  Also we imply previous page to not
  // have incomplete split flag, that would make us require downlink for
  // current child.  That's correct, because leftmost page on the level
  // should always have parent downlink.
  if (!BlockNumberIsValid(blkno)) {
    blkno = downlink;
    rightsplit = false;
  }
  // Move to the right on the child level
  while (true) {
    // Did we traverse the whole tree level and this is check for pages to
    // the right of rightmost downlink?
    if (blkno === P_NONE && downlink === P_NONE) {
      state_.prevrightlink = InvalidBlockNumber;
      state_.previncompletesplit = false;
      return;
    }
    // Did we traverse the whole tree level and don't find next downlink?
    if (blkno === P_NONE) {
      throw ereport(21, $c, 2192, 'bt_child_highkey_check')(errcode(33557032), errmsg("can't traverse from downlink %u to downlink %u of index \"%s\"", state_.prevrightlink, downlink, state_.rel.rd_rel.relname.data));
    }
    // Load page contents
    if (blkno === downlink && loaded_child !== null) {
      page = loaded_child;
    } else {
      page = palloc_btree_page(state_, blkno);
    }
    opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
    // The first page we visit at the level should be leftmost
    if (first && !BlockNumberIsValid(state_.prevrightlink) && !bt_leftmost_ignoring_half_dead(state_, blkno, opaque)) {
      throw ereport(21, $c, 2209, 'bt_child_highkey_check')(errcode(33557032), errmsg("the first child of leftmost target page is not leftmost of its level in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Target block=%u child block=%u target page lsn=%X/%08X.", state_.targetblock, blkno, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
    // Do level sanity check
    if ((!((opaque.btpo_flags & 4) !== 0) || (opaque.btpo_flags & 256) !== 0) && opaque.btpo_level !== (target_level - 1) >>> 0) {
      throw ereport(21, $c, 2220, 'bt_child_highkey_check')(errcode(33557032), errmsg("block found while following rightlinks from child of index \"%s\" has invalid level", state_.rel.rd_rel.relname.data), errdetail_internal("Block pointed to=%u expected level=%u level in pointed to block=%u.", blkno, (target_level - 1) >>> 0, opaque.btpo_level));
    }
    // Try to detect circular links
    if (!first && blkno === state_.prevrightlink || blkno === opaque.btpo_prev) {
      throw ereport(21, $c, 2229, 'bt_child_highkey_check')(errcode(33557032), errmsg("circular link chain found in block %u of index \"%s\"", blkno, state_.rel.rd_rel.relname.data));
    }
    if (blkno !== downlink && !((opaque.btpo_flags & 20) !== 0)) {
      // blkno probably has missing parent downlink
      bt_downlink_missing_check(state_, rightsplit, blkno, page);
    }
    rightsplit = (opaque.btpo_flags & 128) !== 0;
    // If we visit page with high key, check that it is equal to the
    // target key next to corresponding downlink.
    if (!rightsplit && opaque.btpo_next !== 0 && !((opaque.btpo_flags & 16) !== 0)) {
      let topaque: BTPageOpaqueData = null;
      let highkey: IndexTupleData = null;
      let pivotkey_offset: OffsetNumber = 0;
      // Get high key
      itemid = PageGetItemIdCareful(state_, blkno, page, P_HIKEY);
      highkey = IndexTupleData.of(PageGetItem(page, itemid));
      // There might be two situations when we examine high key.  If
      // current child page is referenced by given target downlink, we
      // should look to the next offset number for matching key from
      // target page.
      //
      // Alternatively, we're following rightlinks somewhere in the
      // middle between page referenced by previous target's downlink
      // and the page referenced by current target's downlink.  If
      // current child page hasn't incomplete split flag set, then its
      // high key should match to the target's key of current offset
      // number. This happens when a previous call here (to
      // bt_child_highkey_check()) found an incomplete split, and we
      // reach a right sibling page without a downlink -- the right
      // sibling page's high key still needs to be matched to a
      // separator key on the parent/target level.
      //
      // Don't apply OffsetNumberNext() to target_downlinkoffnum when we
      // already had to step right on the child level. Our traversal of
      // the child level must try to move in perfect lockstep behind (to
      // the left of) the target/parent level traversal.
      if (blkno === downlink) {
        pivotkey_offset = 1 + target_downlinkoffnum & 0xffff;
      } else {
        pivotkey_offset = target_downlinkoffnum;
      }
      topaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
      if (!offset_is_negative_infinity(topaque, pivotkey_offset)) {
        // If we're looking for the next pivot tuple in target page,
        // but there is no more pivot tuples, then we should match to
        // high key instead.
        if (pivotkey_offset > PageGetMaxOffsetNumber(state_.target)) {
          if (topaque.btpo_next === 0) {
            throw ereport(21, $c, 2295, 'bt_child_highkey_check')(errcode(33557032), errmsg("child high key is greater than rightmost pivot key on target level in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Target block=%u child block=%u target page lsn=%X/%08X.", state_.targetblock, blkno, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
          }
          pivotkey_offset = P_HIKEY;
        }
        itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, pivotkey_offset);
        itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
      } else {
        // We cannot try to match child's high key to a negative
        // infinity key in target, since there is nothing to compare.
        // However, it's still possible to match child's high key
        // outside of target page.  The reason why we're are is that
        // bt_child_highkey_check() was previously called for the
        // cousin page of 'loaded_child', which is incomplete split.
        // So, now we traverse to the right of that cousin page and
        // current child level page under consideration still belongs
        // to the subtree of target's left sibling.  Thus, we need to
        // match child's high key to its left uncle page high key.
        // Thankfully we saved it, it's called a "low key" of target
        // page.
        if (state_.lowkey === null) {
          throw ereport(21, $c, 2325, 'bt_child_highkey_check')(errcode(33557032), errmsg("can't find left sibling high key in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Target block=%u child block=%u target page lsn=%X/%08X.", state_.targetblock, blkno, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
        }
        itup = state_.lowkey;
      }
      if (!bt_pivot_tuple_identical(state_.heapkeyspace, highkey, itup)) {
        throw ereport(21, $c, 2337, 'bt_child_highkey_check')(errcode(33557032), errmsg("mismatch between parent key and child high key in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Target block=%u child block=%u target page lsn=%X/%08X.", state_.targetblock, blkno, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
      }
    }
    // Exit if we already found next downlink
    if (blkno === downlink) {
      state_.prevrightlink = opaque.btpo_next;
      state_.previncompletesplit = rightsplit;
      return;
    }
    // Traverse to the next page using rightlink
    blkno = opaque.btpo_next;
    // Free page contents if it's allocated by us
    if (!samePtr(page, loaded_child)) {
      pfree(page);
    }
    first = false;
  }
}

/**
 * Checks one of target's downlink against its child page.
 *
 * Conceptually, the target page continues to be what is checked here.  The
 * target block is still blamed in the event of finding an invariant violation.
 * The downlink insertion into the target is probably where any problem raised
 * here arises, and there is no such thing as a parent link, so doing the
 * verification this way around is much more practical.
 *
 * This function visits child page and it's sequentially called for each
 * downlink of target page.  Assuming this we also check downlink connectivity
 * here in order to save child page visits.
 */
export function bt_child_check(state_: BtreeCheckState, targetkey: BTScanInsertData, downlinkoffnum: OffsetNumber): void {
  let itemid: ItemIdData = null;
  let itup: IndexTupleData = null;
  let childblock: BlockNumber = 0;
  let offset: OffsetNumber = 0;
  let maxoffset: OffsetNumber = 0;
  let child: Ptr = null;
  let copaque: BTPageOpaqueData = null;
  let topaque: BTPageOpaqueData = null;
  itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, downlinkoffnum);
  itup = IndexTupleData.of(PageGetItem(state_.target, itemid));
  childblock = BTreeTupleGetDownLink(itup);
  // Caller must have ShareLock on target relation, because of
  // considerations around page deletion by VACUUM.
  //
  // NB: In general, page deletion deletes the right sibling's downlink, not
  // the downlink of the page being deleted; the deleted page's downlink is
  // reused for its sibling.  The key space is thereby consolidated between
  // the deleted page and its right sibling.  (We cannot delete a parent
  // page's rightmost child unless it is the last child page, and we intend
  // to also delete the parent itself.)
  //
  // If this verification happened without a ShareLock, the following race
  // condition could cause false positives:
  //
  // In general, concurrent page deletion might occur, including deletion of
  // the left sibling of the child page that is examined here.  If such a
  // page deletion were to occur, closely followed by an insertion into the
  // newly expanded key space of the child, a window for the false positive
  // opens up: the stale parent/target downlink originally followed to get
  // to the child legitimately ceases to be a lower bound on all items in
  // the page, since the key space was concurrently expanded "left".
  // (Insertion followed the "new" downlink for the child, not our now-stale
  // downlink, which was concurrently physically removed in target/parent as
  // part of deletion's first phase.)
  //
  // While we use various techniques elsewhere to perform cross-page
  // verification for !readonly callers, a similar trick seems difficult
  // here.  The tricks used by bt_recheck_sibling_links and by
  // bt_right_page_check_scankey both involve verification of a same-level,
  // cross-sibling invariant.  Cross-level invariants are far more squishy,
  // though.  The nbtree REDO routines do not actually couple buffer locks
  // across levels during page splits, so making any cross-level check work
  // reliably in !readonly mode may be impossible.
  // Verify child page has the downlink key from target page (its parent) as
  // a lower bound; downlink must be strictly less than all keys on the
  // page.
  //
  // Check all items, rather than checking just the first and trusting that
  // the operator class obeys the transitive law.
  topaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
  child = palloc_btree_page(state_, childblock);
  copaque = BTPageOpaqueData.of((PageValidateSpecialPointer(child), child.$add(PageHeaderData.of(child).pd_special)));
  maxoffset = PageGetMaxOffsetNumber(child);
  // Since we've already loaded the child block, combine this check with
  // check for downlink connectivity.
  bt_child_highkey_check(state_, downlinkoffnum, child, topaque.btpo_level);
  // Since there cannot be a concurrent VACUUM operation in readonly mode,
  // and since a page has no links within other pages (siblings and parent)
  // once it is marked fully deleted, it should be impossible to land on a
  // fully deleted page.
  //
  // It does not quite make sense to enforce that the page cannot even be
  // half-dead, despite the fact the downlink is modified at the same stage
  // that the child leaf page is marked half-dead.  That's incorrect because
  // there may occasionally be multiple downlinks from a chain of pages
  // undergoing deletion, where multiple successive calls are made to
  // _bt_unlink_halfdead_page() by VACUUM before it can finally safely mark
  // the leaf page as fully dead.  While _bt_mark_page_halfdead() usually
  // removes the downlink to the leaf page that is marked half-dead, that's
  // not guaranteed, so it's possible we'll land on a half-dead page with a
  // downlink due to an interrupted multi-level page deletion.
  //
  // We go ahead with our checks if the child page is half-dead.  It's safe
  // to do so because we do not test the child's high key, so it does not
  // matter that the original high key will have been replaced by a dummy
  // truncated high key within _bt_mark_page_halfdead().  All other page
  // items are left intact on a half-dead page, so there is still something
  // to test.
  if ((copaque.btpo_flags & 4) !== 0) {
    throw ereport(21, $c, 2477, 'bt_child_check')(errcode(33557032), errmsg("downlink to deleted page found in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Parent block=%u child block=%u parent page lsn=%X/%08X.", state_.targetblock, childblock, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
  }
  for (offset = (copaque.btpo_next === 0 ? 1 : 2) & 0xffff; offset <= maxoffset; offset = 1 + offset & 0xffff) {
    // Skip comparison of target page key against "negative infinity"
    // item, if any.  Checking it would indicate that it's not a strict
    // lower bound, but that's only because of the hard-coding for
    // negative infinity items within _bt_compare().
    //
    // If nbtree didn't truncate negative infinity tuples during internal
    // page splits then we'd expect child's negative infinity key to be
    // equal to the scankey/downlink from target/parent (it would be a
    // "low key" in this hypothetical scenario, and so it would still need
    // to be treated as a special case here).
    //
    // Negative infinity items can be thought of as a strict lower bound
    // that works transitively, with the last non-negative-infinity pivot
    // followed during a descent from the root as its "true" strict lower
    // bound.  Only a small number of negative infinity items are truly
    // negative infinity; those that are the first items of leftmost
    // internal pages.  In more general terms, a negative infinity item is
    // only negative infinity with respect to the subtree that the page is
    // at the root of.
    //
    // See also: bt_rootdescend(), which can even detect transitive
    // inconsistencies on cousin leaf pages.
    if (offset_is_negative_infinity(copaque, offset)) {
      continue;
    }
    if (!invariant_l_nontarget_offset(state_, targetkey, childblock, child, offset)) {
      throw ereport(21, $c, 2518, 'bt_child_check')(errcode(33557032), errmsg("down-link lower bound invariant violated for index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Parent block=%u child index tid=(%u,%u) parent page lsn=%X/%08X.", state_.targetblock, childblock, offset, shr64(state_.targetlsn, 32) >>> 0, state_.targetlsn >>> 0));
    }
  }
  pfree(child);
}

/**
 * Checks if page is missing a downlink that it should have.
 *
 * A page that lacks a downlink/parent may indicate corruption.  However, we
 * must account for the fact that a missing downlink can occasionally be
 * encountered in a non-corrupt index.  This can be due to an interrupted page
 * split, or an interrupted multi-level page deletion (i.e. there was a hard
 * crash or an error during a page split, or while VACUUM was deleting a
 * multi-level chain of pages).
 *
 * Note that this can only be called in readonly mode, so there is no need to
 * be concerned about concurrent page splits or page deletions.
 */
export function bt_downlink_missing_check(state_: BtreeCheckState, rightsplit: boolean, blkno: BlockNumber, page: Ptr): void {
  const opaque: BTPageOpaqueData = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  let itemid: ItemIdData = null;
  let itup: IndexTupleData = null;
  let child: Ptr = null;
  let copaque: BTPageOpaqueData = null;
  let level: number = 0;
  let childblk: BlockNumber = 0;
  let pagelsn: XLogRecPtr = 0;
  // No next level up with downlinks to fingerprint from the true root
  if ((opaque.btpo_flags & 2) !== 0) {
    return;
  }
  pagelsn = PageGetLSN(page);
  // Incomplete (interrupted) page splits can account for the lack of a
  // downlink.  Some inserting transaction should eventually complete the
  // page split in passing, when it notices that the left sibling page is
  // P_INCOMPLETE_SPLIT().
  //
  // In general, VACUUM is not prepared for there to be no downlink to a
  // page that it deletes.  This is the main reason why the lack of a
  // downlink can be reported as corruption here.  It's not obvious that an
  // invalid missing downlink can result in wrong answers to queries,
  // though, since index scans that land on the child may end up
  // consistently moving right. The handling of concurrent page splits (and
  // page deletions) within _bt_moveright() cannot distinguish
  // inconsistencies that last for a moment from inconsistencies that are
  // permanent and irrecoverable.
  //
  // VACUUM isn't even prepared to delete pages that have no downlink due to
  // an incomplete page split, but it can detect and reason about that case
  // by design, so it shouldn't be taken to indicate corruption.  See
  // _bt_pagedel() for full details.
  if (rightsplit) {
    ereport(14, $c, 2588, 'bt_downlink_missing_check')?.(errcode(128), errmsg_internal("harmless interrupted page split detected in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u level=%u left sibling=%u page lsn=%X/%08X.", blkno, opaque.btpo_level, opaque.btpo_prev, shr64(pagelsn, 32) >>> 0, pagelsn >>> 0));
    return;
  }
  // Page under check is probably the "top parent" of a multi-level page
  // deletion.  We'll need to descend the subtree to make sure that
  // descendant pages are consistent with that, though.
  //
  // If the page (which must be non-ignorable) is a leaf page, then clearly
  // it can't be the top parent.  The lack of a downlink is probably a
  // symptom of a broad problem that could just as easily cause
  // inconsistencies anywhere else.
  if ((opaque.btpo_flags & 1) !== 0) {
    throw ereport(21, $c, 2610, 'bt_downlink_missing_check')(errcode(33557032), errmsg("leaf index block lacks downlink in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u page lsn=%X/%08X.", blkno, shr64(pagelsn, 32) >>> 0, pagelsn >>> 0));
  }
  // Descend from the given page, which is an internal page
  elog(14, $c, 2619, 'bt_downlink_missing_check')?.("checking for interrupted multi-level deletion due to missing downlink in index \"%s\"", state_.rel.rd_rel.relname.data);
  level = opaque.btpo_level;
  itemid = PageGetItemIdCareful(state_, blkno, page, (opaque.btpo_next === 0 ? 1 : 2) & 0xffff);
  itup = IndexTupleData.of(PageGetItem(page, itemid));
  childblk = BTreeTupleGetDownLink(itup);
  for (;;) {
    CHECK_FOR_INTERRUPTS();
    child = palloc_btree_page(state_, childblk);
    copaque = BTPageOpaqueData.of((PageValidateSpecialPointer(child), child.$add(PageHeaderData.of(child).pd_special)));
    if ((copaque.btpo_flags & 1) !== 0) {
      break;
    }
    // Do an extra sanity check in passing on internal pages
    if (copaque.btpo_level !== (level - 1) >>> 0) {
      throw ereport(21, $c, 2638, 'bt_downlink_missing_check')(errcode(33557032), errmsg_internal("downlink points to block in index \"%s\" whose level is not one level down", state_.rel.rd_rel.relname.data), errdetail_internal("Top parent/under check block=%u block pointed to=%u expected level=%u level in pointed to block=%u.", blkno, childblk, (level - 1) >>> 0, copaque.btpo_level));
    }
    level = copaque.btpo_level;
    itemid = PageGetItemIdCareful(state_, childblk, child, (copaque.btpo_next === 0 ? 1 : 2) & 0xffff);
    itup = IndexTupleData.of(PageGetItem(child, itemid));
    childblk = BTreeTupleGetDownLink(itup);
    // Be slightly more pro-active in freeing this memory, just in case
    pfree(child);
  }
  // Since there cannot be a concurrent VACUUM operation in readonly mode,
  // and since a page has no links within other pages (siblings and parent)
  // once it is marked fully deleted, it should be impossible to land on a
  // fully deleted page.  See bt_child_check() for further details.
  //
  // The bt_child_check() P_ISDELETED() check is repeated here because
  // bt_child_check() does not visit pages reachable through negative
  // infinity items.  Besides, bt_child_check() is unwilling to descend
  // multiple levels.  (The similar bt_child_check() P_ISDELETED() check
  // within bt_check_level_from_leftmost() won't reach the page either,
  // since the leaf's live siblings should have their sibling links updated
  // to bypass the deletion target page when it is marked fully dead.)
  //
  // If this error is raised, it might be due to a previous multi-level page
  // deletion that failed to realize that it wasn't yet safe to mark the
  // leaf page as fully dead.  A "dangling downlink" will still remain when
  // this happens.  The fact that the dangling downlink's page (the leaf's
  // parent/ancestor page) lacked a downlink is incidental.
  if ((copaque.btpo_flags & 4) !== 0) {
    throw ereport(21, $c, 2676, 'bt_downlink_missing_check')(errcode(33557032), errmsg_internal("downlink to deleted leaf page found in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Top parent/target block=%u leaf block=%u top parent/under check lsn=%X/%08X.", blkno, childblk, shr64(pagelsn, 32) >>> 0, pagelsn >>> 0));
  }
  // Iff leaf page is half-dead, its high key top parent link should point
  // to what VACUUM considered to be the top parent page at the instant it
  // was interrupted.  Provided the high key link actually points to the
  // page under check, the missing downlink we detected is consistent with
  // there having been an interrupted multi-level page deletion.  This means
  // that the subtree with the page under check at its root (a page deletion
  // chain) is in a consistent state, enabling VACUUM to resume deleting the
  // entire chain the next time it encounters the half-dead leaf page.
  if ((copaque.btpo_flags & 16) !== 0 && copaque.btpo_next !== 0) {
    itemid = PageGetItemIdCareful(state_, childblk, child, P_HIKEY);
    itup = IndexTupleData.of(PageGetItem(child, itemid));
    if (BTreeTupleGetTopParent(itup) === blkno) {
      return;
    }
  }
  throw ereport(21, $c, 2702, 'bt_downlink_missing_check')(errcode(33557032), errmsg("internal index block lacks downlink in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Block=%u level=%u page lsn=%X/%08X.", blkno, opaque.btpo_level, shr64(pagelsn, 32) >>> 0, pagelsn >>> 0));
}

/**
 * Per-tuple callback from table_index_build_scan, used to determine if index has
 * all the entries that definitely should have been observed in leaf pages of
 * the target index (that is, all IndexTuples that were fingerprinted by our
 * Bloom filter).  All heapallindexed checks occur here.
 *
 * The redundancy between an index and the table it indexes provides a good
 * opportunity to detect corruption, especially corruption within the table.
 * The high level principle behind the verification performed here is that any
 * IndexTuple that should be in an index following a fresh CREATE INDEX (based
 * on the same index definition) should also have been in the original,
 * existing index, which should have used exactly the same representation
 *
 * Since the overall structure of the index has already been verified, the most
 * likely explanation for error here is a corrupt heap page (could be logical
 * or physical corruption).  Index corruption may still be detected here,
 * though.  Only readonly callers will have verified that left links and right
 * links are in agreement, and so it's possible that a leaf page transposition
 * within index is actually the source of corruption detected here (for
 * !readonly callers).  The checks performed only for readonly callers might
 * more accurately frame the problem as a cross-page invariant issue (this
 * could even be due to recovery not replaying all WAL records).  The !readonly
 * ERROR message raised here includes a HINT about retrying with readonly
 * verification, just in case it's a cross-page invariant issue, though that
 * isn't particularly likely.
 *
 * table_index_build_scan() expects to be able to find the root tuple when a
 * heap-only tuple (the live tuple at the end of some HOT chain) needs to be
 * indexed, in order to replace the actual tuple's TID with the root tuple's
 * TID (which is what we're actually passed back here).  The index build heap
 * scan code will raise an error when a tuple that claims to be the root of the
 * heap-only tuple's HOT chain cannot be located.  This catches cases where the
 * original root item offset/root tuple for a HOT chain indicates (for whatever
 * reason) that the entire HOT chain is dead, despite the fact that the latest
 * heap-only tuple should be indexed.  When this happens, sequential scans may
 * always give correct answers, and all indexes may be considered structurally
 * consistent (i.e. the nbtree structural checks would not detect corruption).
 * It may be the case that only index scans give wrong answers, and yet heap or
 * SLRU corruption is the real culprit.  (While it's true that LP_DEAD bit
 * setting will probably also leave the index in a corrupt state before too
 * long, the problem is nonetheless that there is heap corruption.)
 *
 * Heap-only tuple handling within table_index_build_scan() works in a way that
 * helps us to detect index tuples that contain the wrong values (values that
 * don't match the latest tuple in the HOT chain).  This can happen when there
 * is no superseding index tuple due to a faulty assessment of HOT safety,
 * perhaps during the original CREATE INDEX.  Because the latest tuple's
 * contents are used with the root TID, an error will be raised when a tuple
 * with the same TID but non-matching attribute values is passed back to us.
 * Faulty assessment of HOT-safety was behind at least two distinct CREATE
 * INDEX CONCURRENTLY bugs that made it into stable releases, one of which was
 * undetected for many years.  In short, the same principle that allows a
 * REINDEX to repair corruption when there was an (undetected) broken HOT chain
 * also allows us to detect the corruption in many cases.
 */
export function bt_tuple_present_callback(index: RelationData, tid: ItemPointerData, values: Arr<Datum>, isnull: Arr<boolean>, tupleIsAlive: boolean, checkstate: any): void {
  const state_: BtreeCheckState = checkstate;
  let itup: IndexTupleData = null;
  let norm: IndexTupleData = null;
  // Generate a normalized index tuple for fingerprinting
  itup = index_form_tuple(index.rd_att, values, isnull);
  setPlain(itup, tid, 6);
  norm = bt_normalize_tuple(state_, itup);
  // Probe Bloom filter -- tuple should be present
  if (bloom_lacks_element(state_.filter, norm, IndexTupleSize(norm))) {
    throw ereport(21, $c, 2784, 'bt_tuple_present_callback')(errcode(16779816), errmsg("heap tuple (%u,%u) from table \"%s\" lacks matching index tuple within index \"%s\"", ItemPointerGetBlockNumber(itup), ItemPointerGetOffsetNumber(itup), state_.heaprel.rd_rel.relname.data, state_.rel.rd_rel.relname.data), !state_.readonly ? errhint("Retrying verification using the function bt_index_parent_check() might provide a more specific error.") : 0);
  }
  state_.heaptuplespresent++;
  pfree(itup);
  // Cannot leak memory here
  if (!samePtr(norm, itup)) {
    pfree(norm);
  }
}

/**
 * Normalize an index tuple for fingerprinting.
 *
 * In general, index tuple formation is assumed to be deterministic by
 * heapallindexed verification, and IndexTuples are assumed immutable.  While
 * the LP_DEAD bit is mutable in leaf pages, that's ItemId metadata, which is
 * not fingerprinted.  Normalization is required to compensate for corner
 * cases where the determinism assumption doesn't quite work.
 *
 * There is currently one such case: index_form_tuple() does not try to hide
 * the source TOAST state of input datums.  The executor applies TOAST
 * compression for heap tuples based on different criteria to the compression
 * applied within btinsert()'s call to index_form_tuple(): it sometimes
 * compresses more aggressively, resulting in compressed heap tuple datums but
 * uncompressed corresponding index tuple datums.  A subsequent heapallindexed
 * verification will get a logically equivalent though bitwise unequal tuple
 * from index_form_tuple().  False positive heapallindexed corruption reports
 * could occur without normalizing away the inconsistency.
 *
 * Returned tuple is often caller's own original tuple.  Otherwise, it is a
 * new representation of caller's original index tuple, palloc()'d in caller's
 * memory context.
 *
 * Note: This routine is not concerned with distinctions about the
 * representation of tuples beyond those that might break heapallindexed
 * verification.  In particular, it won't try to normalize opclass-equal
 * datums with potentially distinct representations (e.g., btree/numeric_ops
 * index datums will not get their display scale normalized-away here).
 * Caller does normalization for non-pivot tuples that have a posting list,
 * since dummy CREATE INDEX callback code generates new tuples with the same
 * normalized representation.
 */
export function bt_normalize_tuple(state_: BtreeCheckState, itup: IndexTupleData): IndexTupleData {
  const tupleDescriptor: TupleDescData = state_.rel.rd_att;
  let formnewtup: boolean = false;
  let reformed: IndexTupleData = null;
  let i: number = 0;
  // Caller should only pass "logical" non-pivot tuples here
  // Easy case: It's immediately clear that tuple has no varlena datums
  if (!IndexTupleHasVarwidths(itup)) {
    return itup;
  }
  const need_free = newArray(32, false);
  const isnull = newArray(32, false);
  const normalized = newArray<Datum>(32, 0);
  for (i = 0; i < tupleDescriptor.natts; i++) {
    let att: FormData_pg_attribute = null;
    att = TupleDescAttr(tupleDescriptor, i);
    // Assume untoasted/already normalized datum initially
    need_free[i] = false;
    normalized[i] = index_getattr(itup, att.attnum, tupleDescriptor, subArr(isnull, i));
    if (att.attbyval || att.attlen !== -1 || isnull[i]) {
      continue;
    }
    // Callers always pass a tuple that could safely be inserted into the
    // index without further processing, so an external varlena header
    // should never be encountered here
    if (VARATT_IS_EXTERNAL(DatumGetPointer(normalized[i]))) {
      throw ereport(21, $c, 2872, 'bt_normalize_tuple')(errcode(33557032), errmsg("external varlena datum in tuple that references heap row (%u,%u) in index \"%s\"", ItemPointerGetBlockNumber(itup), ItemPointerGetOffsetNumber(itup), state_.rel.rd_rel.relname.data));
    } else if (!VARATT_IS_COMPRESSED(DatumGetPointer(normalized[i])) && VARSIZE_ANY(DatumGetPointer(normalized[i])) > TOAST_INDEX_TARGET && (att.attstorage === TYPSTORAGE_EXTENDED || att.attstorage === TYPSTORAGE_MAIN)) {
      // This value will be compressed by index_form_tuple() with the
      // current storage settings.  We may be here because this tuple
      // was formed with different storage settings.  So, force forming.
      formnewtup = true;
    } else if (VARATT_IS_COMPRESSED(DatumGetPointer(normalized[i]))) {
      formnewtup = true;
      normalized[i] = pg_detoast_datum(DatumGetPointer(normalized[i])) ?? 0;
      need_free[i] = true;
    // Short tuples may have 1B or 4B header. Convert 4B header of short
    // tuples to 1B
    } else if (VARATT_CAN_MAKE_SHORT(DatumGetPointer(normalized[i]))) {
      // convert to short varlena
      const len: number = VARATT_CONVERTED_SHORT_SIZE(DatumGetPointer(normalized[i]));
      const data: Ptr = palloc(len);
      SET_VARSIZE_SHORT(data, len);
      memcpy(data.$add(1), VARDATA(DatumGetPointer(normalized[i])), len - 1);
      formnewtup = true;
      normalized[i] = data ?? 0;
      need_free[i] = true;
    }
  }
  // Easier case: Tuple has varlena datums, none of which are compressed or
  // short with 4B header
  if (!formnewtup) {
    return itup;
  }
  // Hard case: Tuple had compressed varlena datums that necessitate
  // creating normalized version of the tuple from uncompressed input datums
  // (normalized input datums).  This is rather naive, but shouldn't be
  // necessary too often.
  //
  // In the heap, tuples may contain short varlena datums with both 1B
  // header and 4B headers.  But the corresponding index tuple should always
  // have such varlena's with 1B headers.  So, if there is a short varlena
  // with 4B header, we need to convert it for fingerprinting.
  //
  // Note that we rely on deterministic index_form_tuple() TOAST compression
  // of normalized input.
  reformed = index_form_tuple(tupleDescriptor, normalized, isnull);
  setPlain(reformed, itup, 6);
  // Cannot leak memory here
  for (i = 0; i < tupleDescriptor.natts; i++) {
    if (need_free[i]) {
      pfree(DatumGetPointer(normalized[i]));
    }
  }
  return reformed;
}

/**
 * Produce palloc()'d "plain" tuple for nth posting list entry/TID.
 *
 * In general, deduplication is not supposed to change the logical contents of
 * an index.  Multiple index tuples are merged together into one equivalent
 * posting list index tuple when convenient.
 *
 * heapallindexed verification must normalize-away this variation in
 * representation by converting posting list tuples into two or more "plain"
 * tuples.  Each tuple must be fingerprinted separately -- there must be one
 * tuple for each corresponding Bloom filter probe during the heap scan.
 *
 * Note: Caller still needs to call bt_normalize_tuple() with returned tuple.
 */
export function bt_posting_plain_tuple(itup: IndexTupleData, n: number): IndexTupleData {
  // Returns non-posting-list tuple
  return _bt_form_posting(itup, BTreeTupleGetPostingN(itup, n), 1);
}

/**
 * Search for itup in index, starting from fast root page.  itup must be a
 * non-pivot tuple.  This is only supported with heapkeyspace indexes, since
 * we rely on having fully unique keys to find a match with only a single
 * visit to a leaf page, barring an interrupted page split, where we may have
 * to move right.  (A concurrent page split is impossible because caller must
 * be readonly caller.)
 *
 * This routine can detect very subtle transitive consistency issues across
 * more than one level of the tree.  Leaf pages all have a high key (even the
 * rightmost page has a conceptual positive infinity high key), but not a low
 * key.  Their downlink in parent is a lower bound, which along with the high
 * key is almost enough to detect every possible inconsistency.  A downlink
 * separator key value won't always be available from parent, though, because
 * the first items of internal pages are negative infinity items, truncated
 * down to zero attributes during internal page splits.  While it's true that
 * bt_child_check() and the high key check can detect most imaginable key
 * space problems, there are remaining problems it won't detect with non-pivot
 * tuples in cousin leaf pages.  Starting a search from the root for every
 * existing leaf tuple detects small inconsistencies in upper levels of the
 * tree that cannot be detected any other way.  (Besides all this, this is
 * probably also useful as a direct test of the code used by index scans
 * themselves.)
 */
export function bt_rootdescend(state_: BtreeCheckState, itup: IndexTupleData): boolean {
  let key: BTScanInsertData = null;
  const lbuf = [0];
  let exists: boolean = false;
  key = _bt_mkscankey(state_.rel, itup);
  // Search from root.
  //
  // Ideally, we would arrange to only move right within _bt_search() when
  // an interrupted page split is detected (i.e. when the incomplete split
  // bit is found to be set), but for now we accept the possibility that
  // that could conceal an inconsistency.
  exists = false;
  _bt_search(state_.rel, null, key, lbuf, BT_READ, false);
  if (BufferIsValid(lbuf[0])) {
    let offnum: OffsetNumber = 0;
    let page: Ptr = null;
    const insertstate = new BTInsertStateData();
    insertstate.itup = itup;
    insertstate.itemsz = alignDown(IndexTupleSize(itup) + 7, 8);
    insertstate.itup_key = key;
    insertstate.postingoff = 0;
    insertstate.bounds_valid = false;
    insertstate.buf = lbuf[0];
    // Get matching tuple on leaf page
    offnum = _bt_binsrch_insert(state_.rel, insertstate);
    // Compare first >= matching item on leaf page, if any
    page = BufferGetPage(lbuf[0]);
    // Should match on first heap TID when tuple has a posting list
    if (offnum <= PageGetMaxOffsetNumber(page) && insertstate.postingoff <= 0 && _bt_compare(state_.rel, key, page, offnum) === 0) {
      exists = true;
    }
    _bt_relbuf(state_.rel, lbuf[0]);
  }
  pfree(key);
  return exists;
}

/**
 * Is particular offset within page (whose special state is passed by caller)
 * the page negative-infinity item?
 *
 * As noted in comments above _bt_compare(), there is special handling of the
 * first data item as a "negative infinity" item.  The hard-coding within
 * _bt_compare() makes comparing this item for the purposes of verification
 * pointless at best, since the IndexTuple only contains a valid TID (a
 * reference TID to child page).
 */
export function offset_is_negative_infinity(opaque: BTPageOpaqueData, offset: OffsetNumber): boolean {
  // For internal pages only, the first item after high key, if any, is
  // negative infinity item.  Internal pages always have a negative infinity
  // item, whereas leaf pages never have one.  This implies that negative
  // infinity item is either first or second line item, or there is none
  // within page.
  //
  // Negative infinity items are a special case among pivot tuples.  They
  // always have zero attributes, while all other pivot tuples always have
  // nkeyatts attributes.
  //
  // Right-most pages don't have a high key, but could be said to
  // conceptually have a "positive infinity" high key.  Thus, there is a
  // symmetry between down link items in parent pages, and high keys in
  // children.  Together, they represent the part of the key space that
  // belongs to each page in the index.  For example, all children of the
  // root page will have negative infinity as a lower bound from root
  // negative infinity downlink, and positive infinity as an upper bound
  // (implicitly, from "imaginary" positive infinity high key in root).
  return !((opaque.btpo_flags & 1) !== 0) && offset === (opaque.btpo_next === 0 ? 1 : 2);
}

/**
 * Does the invariant hold that the key is strictly less than a given upper
 * bound offset item?
 *
 * Verifies line pointer on behalf of caller.
 *
 * If this function returns false, convention is that caller throws error due
 * to corruption.
 */
export function invariant_l_offset(state_: BtreeCheckState, key: BTScanInsertData, upperbound: OffsetNumber): boolean {
  let itemid: ItemIdData = null;
  let cmp: number = 0;
  // Verify line pointer before checking tuple
  itemid = PageGetItemIdCareful(state_, state_.targetblock, state_.target, upperbound);
  // pg_upgrade'd indexes may legally have equal sibling tuples
  if (!key.heapkeyspace) {
    return invariant_leq_offset(state_, key, upperbound);
  }
  cmp = _bt_compare(state_.rel, key, state_.target, upperbound);
  // _bt_compare() is capable of determining that a scankey with a
  // filled-out attribute is greater than pivot tuples where the comparison
  // is resolved at a truncated attribute (value of attribute in pivot is
  // minus infinity).  However, it is not capable of determining that a
  // scankey is _less than_ a tuple on the basis of a comparison resolved at
  // _scankey_ minus infinity attribute.  Complete an extra step to simulate
  // having minus infinity values for omitted scankey attribute(s).
  if (cmp === 0) {
    let topaque: BTPageOpaqueData = null;
    let ritup: IndexTupleData = null;
    let uppnkeyatts: number = 0;
    let rheaptid: ItemPointerData = null;
    let nonpivot: boolean = false;
    ritup = IndexTupleData.of(PageGetItem(state_.target, itemid));
    topaque = BTPageOpaqueData.of((PageValidateSpecialPointer(state_.target), state_.target.$add(PageHeaderData.of(state_.target).pd_special)));
    nonpivot = (topaque.btpo_flags & 1) !== 0 && upperbound >= (topaque.btpo_next === 0 ? 1 : 2);
    // Get number of keys + heap TID for item to the right
    uppnkeyatts = state_.rel.rd_index.indnkeyatts < (BTreeTupleIsPivot(ritup) ? ItemPointerGetOffsetNumberNoCheck(ritup) & 0xfff : state_.rel.rd_index.indnatts) ? state_.rel.rd_index.indnkeyatts : BTreeTupleIsPivot(ritup) ? ItemPointerGetOffsetNumberNoCheck(ritup) & 0xfff : state_.rel.rd_index.indnatts;
    rheaptid = BTreeTupleGetHeapTIDCareful(state_, ritup, nonpivot);
    // Heap TID is tiebreaker key attribute
    if (key.keysz === uppnkeyatts) {
      return key.scantid === null && rheaptid !== null;
    }
    return key.keysz < uppnkeyatts;
  }
  return cmp < 0;
}

/**
 * Does the invariant hold that the key is less than or equal to a given upper
 * bound offset item?
 *
 * Caller should have verified that upperbound's line pointer is consistent
 * using PageGetItemIdCareful() call.
 *
 * If this function returns false, convention is that caller throws error due
 * to corruption.
 */
export function invariant_leq_offset(state_: BtreeCheckState, key: BTScanInsertData, upperbound: OffsetNumber): boolean {
  let cmp: number = 0;
  cmp = _bt_compare(state_.rel, key, state_.target, upperbound);
  return cmp <= 0;
}

/**
 * Does the invariant hold that the key is strictly greater than a given lower
 * bound offset item?
 *
 * Caller should have verified that lowerbound's line pointer is consistent
 * using PageGetItemIdCareful() call.
 *
 * If this function returns false, convention is that caller throws error due
 * to corruption.
 */
export function invariant_g_offset(state_: BtreeCheckState, key: BTScanInsertData, lowerbound: OffsetNumber): boolean {
  let cmp: number = 0;
  cmp = _bt_compare(state_.rel, key, state_.target, lowerbound);
  // pg_upgrade'd indexes may legally have equal sibling tuples
  if (!key.heapkeyspace) {
    return cmp >= 0;
  }
  // No need to consider the possibility that scankey has attributes that we
  // need to force to be interpreted as negative infinity.  _bt_compare() is
  // able to determine that scankey is greater than negative infinity.  The
  // distinction between "==" and "<" isn't interesting here, since
  // corruption is indicated either way.
  return cmp > 0;
}

/**
 * Does the invariant hold that the key is strictly less than a given upper
 * bound offset item, with the offset relating to a caller-supplied page that
 * is not the current target page?
 *
 * Caller's non-target page is a child page of the target, checked as part of
 * checking a property of the target page (i.e. the key comes from the
 * target).  Verifies line pointer on behalf of caller.
 *
 * If this function returns false, convention is that caller throws error due
 * to corruption.
 */
export function invariant_l_nontarget_offset(state_: BtreeCheckState, key: BTScanInsertData, nontargetblock: BlockNumber, nontarget: Ptr, upperbound: OffsetNumber): boolean {
  let itemid: ItemIdData = null;
  let cmp: number = 0;
  // Verify line pointer before checking tuple
  itemid = PageGetItemIdCareful(state_, nontargetblock, nontarget, upperbound);
  cmp = _bt_compare(state_.rel, key, nontarget, upperbound);
  // pg_upgrade'd indexes may legally have equal sibling tuples
  if (!key.heapkeyspace) {
    return cmp <= 0;
  }
  // See invariant_l_offset() for an explanation of this extra step
  if (cmp === 0) {
    let child: IndexTupleData = null;
    let uppnkeyatts: number = 0;
    let childheaptid: ItemPointerData = null;
    let copaque: BTPageOpaqueData = null;
    let nonpivot: boolean = false;
    child = IndexTupleData.of(PageGetItem(nontarget, itemid));
    copaque = BTPageOpaqueData.of((PageValidateSpecialPointer(nontarget), nontarget.$add(PageHeaderData.of(nontarget).pd_special)));
    nonpivot = (copaque.btpo_flags & 1) !== 0 && upperbound >= (copaque.btpo_next === 0 ? 1 : 2);
    // Get number of keys + heap TID for child/non-target item
    uppnkeyatts = state_.rel.rd_index.indnkeyatts < (BTreeTupleIsPivot(child) ? ItemPointerGetOffsetNumberNoCheck(child) & 0xfff : state_.rel.rd_index.indnatts) ? state_.rel.rd_index.indnkeyatts : BTreeTupleIsPivot(child) ? ItemPointerGetOffsetNumberNoCheck(child) & 0xfff : state_.rel.rd_index.indnatts;
    childheaptid = BTreeTupleGetHeapTIDCareful(state_, child, nonpivot);
    // Heap TID is tiebreaker key attribute
    if (key.keysz === uppnkeyatts) {
      return key.scantid === null && childheaptid !== null;
    }
    return key.keysz < uppnkeyatts;
  }
  return cmp < 0;
}

/**
 * Given a block number of a B-Tree page, return page in palloc()'d memory.
 * While at it, perform some basic checks of the page.
 *
 * There is never an attempt to get a consistent view of multiple pages using
 * multiple concurrent buffer locks; in general, we only acquire a single pin
 * and buffer lock at a time, which is often all that the nbtree code requires.
 * (Actually, bt_recheck_sibling_links couples buffer locks, which is the only
 * exception to this general rule.)
 *
 * Operating on a copy of the page is useful because it prevents control
 * getting stuck in an uninterruptible state when an underlying operator class
 * misbehaves.
 */
export function palloc_btree_page(state_: BtreeCheckState, blocknum: BlockNumber): Ptr {
  let buffer: Buffer = 0;
  let page: Ptr = null;
  let opaque: BTPageOpaqueData = null;
  let maxoffset: OffsetNumber = 0;
  page = palloc(BLCKSZ);
  // We copy the page into local storage to avoid holding pin on the buffer
  // longer than we must.
  buffer = ReadBufferExtended(state_.rel, MAIN_FORKNUM, blocknum, RBM_NORMAL, state_.checkstrategy);
  LockBuffer(buffer, BT_READ);
  // Perform the same basic sanity checking that nbtree itself performs for
  // every page:
  _bt_checkpage(state_.rel, buffer);
  // Only use copy of page in palloc()'d memory
  memcpy(page, BufferGetPage(buffer), BLCKSZ);
  UnlockReleaseBuffer(buffer);
  opaque = BTPageOpaqueData.of((PageValidateSpecialPointer(page), page.$add(PageHeaderData.of(page).pd_special)));
  if ((opaque.btpo_flags & 8) !== 0 && blocknum !== BTREE_METAPAGE) {
    throw ereport(21, $c, 3305, 'palloc_btree_page')(errcode(33557032), errmsg("invalid meta page found at block %u in index \"%s\"", blocknum, state_.rel.rd_rel.relname.data));
  }
  // Check page from block that ought to be meta page
  if (blocknum === BTREE_METAPAGE) {
    const metad: BTMetaPageData = BTMetaPageData.of(PageGetContents(page));
    if (!((opaque.btpo_flags & 8) !== 0) || metad.btm_magic !== BTREE_MAGIC) {
      throw ereport(21, $c, 3317, 'palloc_btree_page')(errcode(33557032), errmsg("index \"%s\" meta page is corrupt", state_.rel.rd_rel.relname.data));
    }
    if (metad.btm_version < BTREE_MIN_VERSION || metad.btm_version > BTREE_VERSION) {
      throw ereport(21, $c, 3324, 'palloc_btree_page')(errcode(33557032), errmsg("version mismatch in index \"%s\": file version %d, current version %d, minimum supported version %d", state_.rel.rd_rel.relname.data, metad.btm_version, 4, 2));
    }
    // Finished with metapage checks
    return page;
  }
  // Deleted pages that still use the old 32-bit XID representation have no
  // sane "level" field because they type pun the field, but all other pages
  // (including pages deleted on Postgres 14+) have a valid value.
  if (!((opaque.btpo_flags & 4) !== 0) || (opaque.btpo_flags & 256) !== 0) {
    // Okay, no reason not to trust btpo_level field from page
    if ((opaque.btpo_flags & 1) !== 0 && opaque.btpo_level !== 0) {
      throw ereport(21, $c, 3346, 'palloc_btree_page')(errcode(33557032), errmsg_internal("invalid leaf page level %u for block %u in index \"%s\"", opaque.btpo_level, blocknum, state_.rel.rd_rel.relname.data));
    }
    if (!((opaque.btpo_flags & 1) !== 0) && opaque.btpo_level === 0) {
      throw ereport(21, $c, 3353, 'palloc_btree_page')(errcode(33557032), errmsg_internal("invalid internal page level 0 for block %u in index \"%s\"", blocknum, state_.rel.rd_rel.relname.data));
    }
  }
  // Sanity checks for number of items on page.
  //
  // As noted at the beginning of _bt_binsrch(), an internal page must have
  // children, since there must always be a negative infinity downlink
  // (there may also be a highkey).  In the case of non-rightmost leaf
  // pages, there must be at least a highkey.  The exceptions are deleted
  // pages, which contain no items.
  //
  // This is correct when pages are half-dead, since internal pages are
  // never half-dead, and leaf pages must have a high key when half-dead
  // (the rightmost page can never be deleted).  It's also correct with
  // fully deleted pages: _bt_unlink_halfdead_page() doesn't change anything
  // about the target page other than setting the page as fully dead, and
  // setting its xact field.  In particular, it doesn't change the sibling
  // links in the deletion target itself, since they're required when index
  // scans land on the deletion target, and then need to move right (or need
  // to move left, in the case of backward index scans).
  maxoffset = PageGetMaxOffsetNumber(page);
  if (maxoffset > MaxIndexTuplesPerPage) {
    throw ereport(21, $c, 3381, 'palloc_btree_page')(errcode(33557032), errmsg("Number of items on block %u of index \"%s\" exceeds MaxIndexTuplesPerPage (%u)", blocknum, state_.rel.rd_rel.relname.data, 408));
  }
  if (!((opaque.btpo_flags & 1) !== 0) && !((opaque.btpo_flags & 4) !== 0) && maxoffset < (opaque.btpo_next === 0 ? 1 : 2)) {
    throw ereport(21, $c, 3388, 'palloc_btree_page')(errcode(33557032), errmsg("internal block %u in index \"%s\" lacks high key and/or at least one downlink", blocknum, state_.rel.rd_rel.relname.data));
  }
  if ((opaque.btpo_flags & 1) !== 0 && !((opaque.btpo_flags & 4) !== 0) && opaque.btpo_next !== 0 && maxoffset < P_HIKEY) {
    throw ereport(21, $c, 3394, 'palloc_btree_page')(errcode(33557032), errmsg("non-rightmost leaf block %u in index \"%s\" lacks high key item", blocknum, state_.rel.rd_rel.relname.data));
  }
  // In general, internal pages are never marked half-dead, except on
  // versions of Postgres prior to 9.4, where it can be valid transient
  // state.  This state is nonetheless treated as corruption by VACUUM on
  // from version 9.4 on, so do the same here.  See _bt_pagedel() for full
  // details.
  if (!((opaque.btpo_flags & 1) !== 0) && (opaque.btpo_flags & 16) !== 0) {
    throw ereport(21, $c, 3407, 'palloc_btree_page')(errcode(33557032), errmsg("internal page block %u in index \"%s\" is half-dead", blocknum, state_.rel.rd_rel.relname.data), errhint("This can be caused by an interrupted VACUUM in version 9.3 or older, before upgrade. Please REINDEX it."));
  }
  // Check that internal pages have no garbage items, and that no page has
  // an invalid combination of deletion-related page level flags
  if (!((opaque.btpo_flags & 1) !== 0) && (opaque.btpo_flags & 64) !== 0) {
    throw ereport(21, $c, 3418, 'palloc_btree_page')(errcode(33557032), errmsg_internal("internal page block %u in index \"%s\" has garbage items", blocknum, state_.rel.rd_rel.relname.data));
  }
  if ((opaque.btpo_flags & 256) !== 0 && !((opaque.btpo_flags & 4) !== 0)) {
    throw ereport(21, $c, 3424, 'palloc_btree_page')(errcode(33557032), errmsg_internal("full transaction id page flag appears in non-deleted block %u in index \"%s\"", blocknum, state_.rel.rd_rel.relname.data));
  }
  if ((opaque.btpo_flags & 4) !== 0 && (opaque.btpo_flags & 16) !== 0) {
    throw ereport(21, $c, 3430, 'palloc_btree_page')(errcode(33557032), errmsg_internal("deleted page block %u in index \"%s\" is half-dead", blocknum, state_.rel.rd_rel.relname.data));
  }
  return page;
}

/**
 * _bt_mkscankey() wrapper that automatically prevents insertion scankey from
 * being considered greater than the pivot tuple that its values originated
 * from (or some other identical pivot tuple) in the common case where there
 * are truncated/minus infinity attributes.  Without this extra step, there
 * are forms of corruption that amcheck could theoretically fail to report.
 *
 * For example, invariant_g_offset() might miss a cross-page invariant failure
 * on an internal level if the scankey built from the first item on the
 * target's right sibling page happened to be equal to (not greater than) the
 * last item on target page.  The !backward tiebreaker in _bt_compare() might
 * otherwise cause amcheck to assume (rather than actually verify) that the
 * scankey is greater.
 */
export function bt_mkscankey_pivotsearch(rel: RelationData, itup: IndexTupleData): BTScanInsertData {
  let skey: BTScanInsertData = null;
  skey = _bt_mkscankey(rel, itup);
  skey.backward = true;
  return skey;
}

/**
 * PageGetItemId() wrapper that validates returned line pointer.
 *
 * Buffer page/page item access macros generally trust that line pointers are
 * not corrupt, which might cause problems for verification itself.  For
 * example, there is no bounds checking in PageGetItem().  Passing it a
 * corrupt line pointer can cause it to return a tuple/pointer that is unsafe
 * to dereference.
 *
 * Validating line pointers before tuples avoids undefined behavior and
 * assertion failures with corrupt indexes, making the verification process
 * more robust and predictable.
 */
export function PageGetItemIdCareful(state_: BtreeCheckState, block: BlockNumber, page: Ptr, offset: OffsetNumber): ItemIdData {
  const itemid: ItemIdData = PageGetItemId(page, offset);
  if ((itemid.lp_off | 0) + (itemid.lp_len | 0) > BLCKSZ - 16) {
    throw ereport(21, $c, 3484, 'PageGetItemIdCareful')(errcode(33557032), errmsg("line pointer points past end of tuple space in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=(%u,%u) lp_off=%u, lp_len=%u lp_flags=%u.", block, offset, itemid.lp_off | 0, itemid.lp_len | 0, itemid.lp_flags | 0));
  }
  // Verify that line pointer isn't LP_REDIRECT or LP_UNUSED, since nbtree
  // never uses either.  Verify that line pointer has storage, too, since
  // even LP_DEAD items should within nbtree.
  if ((itemid.lp_flags | 0) === 2 || !((itemid.lp_flags | 0) !== 0) || (itemid.lp_len | 0) === 0) {
    throw ereport(21, $c, 3500, 'PageGetItemIdCareful')(errcode(33557032), errmsg("invalid line pointer storage in index \"%s\"", state_.rel.rd_rel.relname.data), errdetail_internal("Index tid=(%u,%u) lp_off=%u, lp_len=%u lp_flags=%u.", block, offset, itemid.lp_off | 0, itemid.lp_len | 0, itemid.lp_flags | 0));
  }
  return itemid;
}

/**
 * BTreeTupleGetHeapTID() wrapper that enforces that a heap TID is present in
 * cases where that is mandatory (i.e. for non-pivot tuples)
 */
export function BTreeTupleGetHeapTIDCareful(state_: BtreeCheckState, itup: IndexTupleData, nonpivot: boolean): ItemPointerData {
  let htid: ItemPointerData = null;
  // Caller determines whether this is supposed to be a pivot or non-pivot
  // tuple using page type and item offset number.  Verify that tuple
  // metadata agrees with this.
  if (BTreeTupleIsPivot(itup) && nonpivot) {
    throw ereport(21, $c, 3529, 'BTreeTupleGetHeapTIDCareful')(errcode(33557032), errmsg_internal("block %u or its right sibling block or child block in index \"%s\" has unexpected pivot tuple", state_.targetblock, state_.rel.rd_rel.relname.data));
  }
  if (!BTreeTupleIsPivot(itup) && !nonpivot) {
    throw ereport(21, $c, 3536, 'BTreeTupleGetHeapTIDCareful')(errcode(33557032), errmsg_internal("block %u or its right sibling block or child block in index \"%s\" has unexpected non-pivot tuple", state_.targetblock, state_.rel.rd_rel.relname.data));
  }
  htid = BTreeTupleGetHeapTID(itup);
  if (!ItemPointerIsValid(htid) && nonpivot) {
    throw ereport(21, $c, 3544, 'BTreeTupleGetHeapTIDCareful')(errcode(33557032), errmsg("block %u or its right sibling block or child block in index \"%s\" contains non-pivot tuple that lacks a heap TID", state_.targetblock, state_.rel.rd_rel.relname.data));
  }
  return htid;
}

/**
 * Return the "pointed to" TID for itup, which is used to generate a
 * descriptive error message.  itup must be a "data item" tuple (it wouldn't
 * make much sense to call here with a high key tuple, since there won't be a
 * valid downlink/block number to display).
 *
 * Returns either a heap TID (which will be the first heap TID in posting list
 * if itup is posting list tuple), or a TID that contains downlink block
 * number, plus some encoded metadata (e.g., the number of attributes present
 * in itup).
 */
export function BTreeTupleGetPointsToTID(itup: IndexTupleData): ItemPointerData {
  // Rely on the assumption that !heapkeyspace internal page data items will
  // correctly return TID with downlink here -- BTreeTupleGetHeapTID() won't
  // recognize it as a pivot tuple, but everything still works out because
  // the t_tid field is still returned
  if (!BTreeTupleIsPivot(itup)) {
    return BTreeTupleGetHeapTID(itup);
  }
  // Pivot tuple returns TID with downlink block (heapkeyspace variant)
  return itup;
}
