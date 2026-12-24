// xlogutils.c
//
// PostgreSQL write-ahead log manager utility routines
//
// This file contains support routines that are used by XLOG replay functions.
// None of this code is used during normal system operation.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/xlogutils.c
import { readTimeLineHistory, tliOfPointInHistory, tliSwitchPoint } from './timeline.ts';
import { GetFlushRecPtr, GetWALInsertionTimeLineIfSet, RecoveryInProgress, wal_segment_size } from './xlog.ts';
import { RestoreBlockImage, WALRead, XLogRecGetBlockTag, XLogRecGetBlockTagExtended } from './xlogreader.ts';
import { GetXLogReplayRecPtr, reachedConsistency } from './xlogrecovery.ts';
import { list_free_deep } from '../../nodes/list.ts';
import { ExtendBufferedRelTo, FlushOneBuffer, LockBufferForCleanup, MarkBufferDirty, ReadBufferWithoutRelcache, ReadRecentBuffer, ReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { BasicOpenFile } from '../../storage/file/fd.ts';
import { smgrcreate, smgrdestroyall, smgrnblocks, smgropen } from '../../storage/smgr/smgr.ts';
import { errcode, errcode_for_file_access, errmsg, errmsg_internal, message_level_is_interesting } from '../../utils/error/elog.ts';
import { GetRelationPath } from '../../../common/relpath.ts';
import { XLogFileName, XLogFilePath } from '../../../include/access/xlog_internal.inline.ts';
import { WALReadError } from '../../../include/access/xlogreader.ts';
import { BKPBLOCK_WILL_INIT } from '../../../include/access/xlogrecord.ts';
import { BLK_DONE, BLK_NEEDS_REDO, BLK_NOTFOUND, BLK_RESTORED, STANDBY_DISABLED } from '../../../include/access/xlogutils.ts';
import { PG_BINARY } from '../../../include/c.ts';
import { FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { RELPERSISTENCE_PERMANENT } from '../../../include/catalog/pg_class_d.ts';
import { INIT_FORKNUM } from '../../../include/common/relpath.ts';
import { XLOG_BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { BUFFER_LOCK_EXCLUSIVE, BufferManagerRelation, EB_PERFORMING_RECOVERY, EB_SKIP_EXTENSION_LOCK, RBM_NORMAL, RBM_NORMAL_NO_LOG, RBM_ZERO_AND_CLEANUP_LOCK, RBM_ZERO_AND_LOCK } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, BufferIsValid, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageGetLSN, PageIsNew, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ENOENT, O_RDONLY } from '../../../include/system.ts';
import { DEBUG1, WARNING } from '../../../include/utils/elog.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { LockInfoData, RelationData } from '../../../include/utils/rel.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocator, asView, bare, elemAt, memset, newBytes, reserve, reserved, setPlain, shr64, sizeof, struct } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_destroy, hash_get_num_entries, hash_search, hash_seq_init, hash_seq_search } from '../../../runtime/hash.ts';
import { close } from '../../../runtime/io.ts';
import { errno, set_errno } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_sprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pg_usleep } from '../../../runtime/process.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { WALOpenSegment, XLogReaderState } from '../../../include/access/xlogreader.ts';
import type { HotStandbyState, ReadLocalXLogPageNoWaitPrivate, XLogRedoAction } from '../../../include/access/xlogutils.ts';
import type { ForkNumber, RelPathStr } from '../../../include/common/relpath.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { ReadBufferMode } from '../../../include/storage/bufmgr.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { HTAB } from '../../../runtime/hash.ts';

/**
 * During XLOG replay, we may see XLOG records for incremental updates of
 * pages that no longer exist, because their relation was later dropped or
 * truncated.  (Note: this is only possible when full_page_writes = OFF,
 * since when it's ON, the first reference we see to a page should always
 * be a full-page rewrite not an incremental update.)  Rather than simply
 * ignoring such records, we make a note of the referenced page, and then
 * complain if we don't actually see a drop or truncate covering the page
 * later in replay.
 */
export class xl_invalid_page_key extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** the fork number */
  get forkno(): ForkNumber { return this.$m.getI32(this.$o + 12); }
  set forkno(v: ForkNumber) { this.$m.setI32(this.$o + 12, v); }
  /** the page */
  get blkno(): BlockNumber { return this.$m.getU32(this.$o + 16); }
  set blkno(v: BlockNumber) { this.$m.setU32(this.$o + 16, v); }
  static of(p: any): xl_invalid_page_key { return p === null || p.constructor === xl_invalid_page_key ? p : p.$m !== undefined ? new xl_invalid_page_key(p.$m, p.$o) : asView(xl_invalid_page_key, p); }
  static at(p: Ptr, i: number): xl_invalid_page_key { return new xl_invalid_page_key(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): xl_invalid_page_key { return new xl_invalid_page_key(p.$m, p.$o + n); }
  static alloc(n: number = 20): xl_invalid_page_key { const o = reserve(n); return new xl_invalid_page_key(reserved, o); }
  static palloc(n: number = 20): xl_invalid_page_key { const o = allocator.take(allocator.current(), n); return new xl_invalid_page_key(reserved, o); }
  static $size = 20;
}

export class xl_invalid_page extends bare(xl_invalid_page_key) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** page existed but contained zeroes */
  get present(): boolean { return this.$m.getBool(this.$o + 20); }
  set present(v: boolean) { this.$m.setBool(this.$o + 20, v); }
  static of(p: any): xl_invalid_page { return p === null || p.constructor === xl_invalid_page ? p : p.$m !== undefined ? new xl_invalid_page(p.$m, p.$o) : asView(xl_invalid_page, p); }
  static at(p: Ptr, i: number): xl_invalid_page { return new xl_invalid_page(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): xl_invalid_page { return new xl_invalid_page(p.$m, p.$o + n); }
  static alloc(n: number = 24): xl_invalid_page { const o = reserve(n); return new xl_invalid_page(reserved, o); }
  static palloc(n: number = 24): xl_invalid_page { const o = allocator.take(allocator.current(), n); return new xl_invalid_page(reserved, o); }
  static $size = 24;
}

/**
 * Struct actually returned by CreateFakeRelcacheEntry, though the declared
 * return type is Relation.
 */
export class FakeRelCacheEntryData extends bare(RelationData) {
  pgc: FormData_pg_class = FormData_pg_class.alloc();
  constructor() { super(); this.rd_locator = RelFileLocator.alloc(); this.rd_smgr = null; this.rd_refcnt = 0; this.rd_backend = 0; this.rd_islocaltemp = false; this.rd_isnailed = false; this.rd_isvalid = false; this.rd_indexvalid = false; this.rd_statvalid = false; this.rd_createSubid = 0; this.rd_newRelfilelocatorSubid = 0; this.rd_firstRelfilelocatorSubid = 0; this.rd_droppedSubid = 0; this.rd_rel = null; this.rd_att = null; this.rd_id$v = 0; this.rd_id$p = null; this.rd_lockInfo = new LockInfoData(); this.rd_rules = null; this.rd_rulescxt = null; this.trigdesc = null; this.rd_rsdesc = null; this.rd_fkeylist = null; this.rd_fkeyvalid = false; this.rd_partkey = null; this.rd_partkeycxt = null; this.rd_partdesc = null; this.rd_pdcxt = null; this.rd_partdesc_nodetached = null; this.rd_pddcxt = null; this.rd_partdesc_nodetached_xmin = 0; this.rd_partcheck = null; this.rd_partcheckvalid = false; this.rd_partcheckcxt = null; this.rd_indexlist = null; this.rd_pkindex = 0; this.rd_ispkdeferrable = false; this.rd_replidindex = 0; this.rd_statlist = null; this.rd_attrsvalid = false; this.rd_keyattr = null; this.rd_pkattr = null; this.rd_idattr = null; this.rd_hotblockingattr = null; this.rd_summarizedattr = null; this.rd_pubdesc = null; this.rd_options = null; this.rd_amhandler = 0; this.rd_tableam = null; this.rd_index = null; this.rd_indextuple = null; this.rd_indexcxt = null; this.rd_indam = null; this.rd_opfamily = null; this.rd_opcintype = null; this.rd_support = null; this.rd_supportinfo = null; this.rd_indoption = null; this.rd_indexprs = null; this.rd_indpred = null; this.rd_exclops = null; this.rd_exclprocs = null; this.rd_exclstrats = null; this.rd_indcollation = null; this.rd_opcoptions = null; this.rd_amcache = null; this.rd_fdwroutine = null; this.rd_toastoid = 0; this.pgstat_enabled = false; this.pgstat_info = null; }
  $copy(s: any): void { super.$copy(s); this.pgc.$set(s.pgc); }
  $clear(): void { super.$clear(); memset(this.pgc, 0, FormData_pg_class.$size); }
  static at(p: FakeRelCacheEntryData, i: number): FakeRelCacheEntryData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 632;
  static $layout: Layout = [["pgc", 488, "mem", 0, () => FormData_pg_class]];
}

/** For error reports. */
const $c = 'xlogutils.c';

// GUC variable
export let ignore_invalid_pages: boolean = false;
export function set_ignore_invalid_pages(v: boolean): boolean { return (ignore_invalid_pages = v); }

// Are we doing recovery from XLOG?
//
// This is only ever true in the startup process; it should be read as meaning
// "this process is replaying WAL records", rather than "the system is in
// recovery mode".  It should be examined primarily by functions that need
// to act differently when called from a WAL redo function (e.g., to skip WAL
// logging).  To check whether the system is in recovery regardless of which
// process you're running in, use RecoveryInProgress() but only after shared
// memory startup and lock initialization.
//
// This is updated from xlog.c and xlogrecovery.c, but lives here because
// it's mostly read by WAL redo functions.
export let InRecovery: boolean = false;
export function set_InRecovery(v: boolean): boolean { return (InRecovery = v); }

// Are we in Hot Standby mode? Only valid in startup process, see xlogutils.h
export let standbyState: HotStandbyState = STANDBY_DISABLED;
export function set_standbyState(v: HotStandbyState): HotStandbyState { return (standbyState = v); }

// During XLOG replay, we may see XLOG records for incremental updates of
// pages that no longer exist, because their relation was later dropped or
// truncated.  (Note: this is only possible when full_page_writes = OFF,
// since when it's ON, the first reference we see to a page should always
// be a full-page rewrite not an incremental update.)  Rather than simply
// ignoring such records, we make a note of the referenced page, and then
// complain if we don't actually see a drop or truncate covering the page
// later in replay.
// the relation
// the fork number
// the page
// hash key ... must be first
// page existed but contained zeroes
export let invalid_page_tab: HTAB = null;
export function set_invalid_page_tab(v: HTAB): HTAB { return (invalid_page_tab = v); }

/** Report a reference to an invalid page */
export function report_invalid_page(elevel: number, locator: RelFileLocator, forkno: ForkNumber, blkno: BlockNumber, present: boolean): void {
  const path = GetRelationPath(locator.dbOid, locator.spcOid, locator.relNumber, -1, forkno);
  if (present) {
    elog(elevel, $c, 92, 'report_invalid_page')?.("page %u of relation %s is uninitialized", blkno, path.str);
  } else {
    elog(elevel, $c, 95, 'report_invalid_page')?.("page %u of relation %s does not exist", blkno, path.str);
  }
}

/** Log a reference to an invalid page */
export function log_invalid_page(locator: RelFileLocator, forkno: ForkNumber, blkno: BlockNumber, present: boolean): void {
  let hentry: xl_invalid_page = null;
  const found = [false];
  // Once recovery has reached a consistent state, the invalid-page table
  // should be empty and remain so. If a reference to an invalid page is
  // found after consistency is reached, PANIC immediately. This might seem
  // aggressive, but it's better than letting the invalid reference linger
  // in the hash table until the end of recovery and PANIC there, which
  // might come only much later if this is a standby server.
  if (reachedConsistency) {
    report_invalid_page(WARNING, setPlain(RelFileLocator.alloc(), locator, 12), forkno, blkno, present);
    elog(ignore_invalid_pages ? 19 : 24, $c, 119, 'log_invalid_page')?.("WAL contains references to invalid pages");
  }
  // Log references to invalid pages at DEBUG1 level.  This allows some
  // tracing of the cause (note the elog context mechanism will tell us
  // something about the XLOG record that generated the reference).
  if (message_level_is_interesting(DEBUG1)) {
    report_invalid_page(DEBUG1, setPlain(RelFileLocator.alloc(), locator, 12), forkno, blkno, present);
  }
  if (invalid_page_tab === null) {
    // create hash table when first needed
    const ctl = new HASHCTL();
    ctl.keysize = sizeof(xl_invalid_page_key);
    ctl.entrysize = sizeof(xl_invalid_page), ctl.$entry = xl_invalid_page;
    invalid_page_tab = hash_create($("XLOG invalid-page table"), 100n, ctl, HASH_ELEM | HASH_BLOBS);
  }
  const key = xl_invalid_page_key.alloc();
  // we currently assume xl_invalid_page_key contains no padding
  setPlain(key, locator, 12);
  key.forkno = forkno;
  key.blkno = blkno;
  hentry = xl_invalid_page.of(hash_search(invalid_page_tab, key, HASH_ENTER, found));
  if (!found[0]) {
    // hash_search already filled in the key
    hentry.present = present;
  }
  // repeat reference ... leave "present" as it was
}

/** Forget any invalid pages >= minblkno, because they've been dropped */
export function forget_invalid_pages(locator: RelFileLocator, forkno: ForkNumber, minblkno: BlockNumber): void {
  let hentry: xl_invalid_page = null;
  if (invalid_page_tab === null) {
    return; // nothing to do
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, invalid_page_tab);
  while ((hentry = xl_invalid_page.of(hash_seq_search(status))) !== null) {
    if (hentry.$m.getU32(hentry.$o + 8 /* key.locator.relNumber */) === locator.relNumber && hentry.$m.getU32(hentry.$o + 4 /* key.locator.dbOid */) === locator.dbOid && hentry.$m.getU32(hentry.$o /* key.locator.spcOid */) === locator.spcOid && (hentry.$m.getI32(hentry.$o + 12 /* key.forkno */) | 0) === (forkno | 0) && hentry.$m.getU32(hentry.$o + 16 /* key.blkno */) >= minblkno) {
      elog(13, $c, 182, 'forget_invalid_pages')?.("page %u of relation %s has been dropped", hentry.$m.getU32(hentry.$o + 16 /* key.blkno */), GetRelationPath(hentry.$m.getU32(hentry.$o + 4 /* key.locator.dbOid */), hentry.$m.getU32(hentry.$o /* key.locator.spcOid */), hentry.$m.getU32(hentry.$o + 8 /* key.locator.relNumber */), -1, forkno).str);
      if (hash_search(invalid_page_tab, hentry, HASH_REMOVE, null) === null) {
        throw elog(21, $c, 189, 'forget_invalid_pages')("hash table corrupted");
      }
    }
  }
}

/** Forget any invalid pages in a whole database */
export function forget_invalid_pages_db(dbid: Oid): void {
  let hentry: xl_invalid_page = null;
  if (invalid_page_tab === null) {
    return; // nothing to do
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, invalid_page_tab);
  while ((hentry = xl_invalid_page.of(hash_seq_search(status))) !== null) {
    if (hentry.$m.getU32(hentry.$o + 4 /* key.locator.dbOid */) === dbid) {
      elog(13, $c, 210, 'forget_invalid_pages_db')?.("page %u of relation %s has been dropped", hentry.$m.getU32(hentry.$o + 16 /* key.blkno */), GetRelationPath(hentry.$m.getU32(hentry.$o + 4 /* key.locator.dbOid */), hentry.$m.getU32(hentry.$o /* key.locator.spcOid */), hentry.$m.getU32(hentry.$o + 8 /* key.locator.relNumber */), -1, hentry.$m.getI32(hentry.$o + 12 /* key.forkno */)).str);
      if (hash_search(invalid_page_tab, hentry, HASH_REMOVE, null) === null) {
        throw elog(21, $c, 217, 'forget_invalid_pages_db')("hash table corrupted");
      }
    }
  }
}

/** Are there any unresolved references to invalid pages? */
export function XLogHaveInvalidPages(): boolean {
  if (invalid_page_tab !== null && hash_get_num_entries(invalid_page_tab) > 0n) {
    return true;
  }
  return false;
}

/** Complain about any remaining invalid-page entries */
export function XLogCheckInvalidPages(): void {
  let hentry: xl_invalid_page = null;
  let foundone: boolean = false;
  if (invalid_page_tab === null) {
    return; // nothing to do
  }
  const status = new HASH_SEQ_STATUS();
  hash_seq_init(status, invalid_page_tab);
  // Our strategy is to emit WARNING messages for all remaining entries and
  // only PANIC after we've dumped all the available info.
  while ((hentry = xl_invalid_page.of(hash_seq_search(status))) !== null) {
    report_invalid_page(WARNING, setPlain(RelFileLocator.alloc(), hentry, 12), hentry.$m.getI32(hentry.$o + 12 /* key.forkno */), hentry.$m.getU32(hentry.$o + 16 /* key.blkno */), hentry.present);
    foundone = true;
  }
  if (foundone) {
    elog(ignore_invalid_pages ? 19 : 24, $c, 257, 'XLogCheckInvalidPages')?.("WAL contains references to invalid pages");
  }
  hash_destroy(invalid_page_tab);
  invalid_page_tab = null;
}

/**
 * XLogReadBufferForRedo
 *   Read a page during XLOG replay
 *
 * Reads a block referenced by a WAL record into shared buffer cache, and
 * determines what needs to be done to redo the changes to it.  If the WAL
 * record includes a full-page image of the page, it is restored.
 *
 * 'record.EndRecPtr' is compared to the page's LSN to determine if the record
 * has already been replayed.  'block_id' is the ID number the block was
 * registered with, when the WAL record was created.
 *
 * Returns one of the following:
 *
 * BLK_NEEDS_REDO  - changes from the WAL record need to be applied
 * BLK_DONE    - block doesn't need replaying
 * BLK_RESTORED  - block was restored from a full-page image included in
 *           the record
 * BLK_NOTFOUND  - block was not found (because it was truncated away by
 *           an operation later in the WAL stream)
 *
 * On return, the buffer is locked in exclusive-mode, and returned in *buf.
 * Note that the buffer is locked and returned even if it doesn't need
 * replaying.  (Getting the buffer lock is not really necessary during
 * single-process crash recovery, but some subroutines such as MarkBufferDirty
 * will complain if we don't have the lock.  In hot standby mode it's
 * definitely necessary.)
 *
 * Note: when a backup block is available in XLOG with the BKPIMAGE_APPLY flag
 * set, we restore it, even if the page in the database appears newer.  This
 * is to protect ourselves against database pages that were partially or
 * incorrectly written during a crash.  We assume that the XLOG data must be
 * good because it has passed a CRC check, while the database page might not
 * be.  This will force us to replay all subsequent modifications of the page
 * that appear in XLOG, rather than possibly ignoring them as already
 * applied, but that's not a huge drawback.
 */
export function XLogReadBufferForRedo(record: XLogReaderState, block_id: number, buf: Arr<Buffer>): XLogRedoAction {
  return XLogReadBufferForRedoExtended(record, block_id, RBM_NORMAL, false, buf);
}

/**
 * Pin and lock a buffer referenced by a WAL record, for the purpose of
 * re-initializing it.
 */
export function XLogInitBufferForRedo(record: XLogReaderState, block_id: number): Buffer {
  const buf = [0];
  XLogReadBufferForRedoExtended(record, block_id, RBM_ZERO_AND_LOCK, false, buf);
  return buf[0];
}

/**
 * If a redo routine modified an init fork, flush the buffer immediately.
 *
 * At the end of crash recovery the init forks of unlogged relations are
 * copied to the main fork directly from disk, without going through shared
 * buffers. Therefore, redo routines that update init forks without
 * restoring a full-page image must call this after setting the page LSN and
 * marking the buffer dirty.
 */
export function XLogFlushBufferForRedoIfInit(record: XLogReaderState, block_id: number, buffer: Buffer): void {
  const forknum = [0];
  XLogRecGetBlockTag(record, block_id, null, forknum, null);
  if ((forknum[0] | 0) === INIT_FORKNUM) {
    FlushOneBuffer(buffer);
  }
}

/**
 * XLogReadBufferForRedoExtended
 *   Like XLogReadBufferForRedo, but with extra options.
 *
 * In RBM_ZERO_* modes, if the page doesn't exist, the relation is extended
 * with all-zeroes pages up to the referenced block number.  In
 * RBM_ZERO_AND_LOCK and RBM_ZERO_AND_CLEANUP_LOCK modes, the return value
 * is always BLK_NEEDS_REDO.
 *
 * (The RBM_ZERO_AND_CLEANUP_LOCK mode is redundant with the get_cleanup_lock
 * parameter. Do not use an inconsistent combination!)
 *
 * If 'get_cleanup_lock' is true, a "cleanup lock" is acquired on the buffer
 * using LockBufferForCleanup(), instead of a regular exclusive lock.
 */
export function XLogReadBufferForRedoExtended(record: XLogReaderState, block_id: number, mode: ReadBufferMode, get_cleanup_lock: boolean, buf: Arr<Buffer>): XLogRedoAction {
  const lsn: XLogRecPtr = record.EndRecPtr;
  const forknum = [0];
  const blkno = [0];
  const prefetch_buffer = [0];
  let page: Ptr = null;
  let zeromode: boolean = false;
  let willinit: boolean = false;
  const rlocator = RelFileLocator.alloc();
  if (!XLogRecGetBlockTagExtended(record, block_id, rlocator, forknum, blkno, prefetch_buffer)) {
    // Caller specified a bogus block_id
    throw elog(24, $c, 380, 'XLogReadBufferForRedoExtended')("failed to locate backup block with ID %d in WAL record", block_id);
  }
  // Make sure that if the block is marked with WILL_INIT, the caller is
  // going to initialize it. And vice versa.
  zeromode = mode === RBM_ZERO_AND_LOCK || mode === RBM_ZERO_AND_CLEANUP_LOCK;
  willinit = (record.record.blocks[block_id].flags & BKPBLOCK_WILL_INIT) !== 0;
  if (willinit && !zeromode) {
    throw elog(24, $c, 391, 'XLogReadBufferForRedoExtended')("block with WILL_INIT flag in WAL record must be zeroed by redo routine");
  }
  if (!willinit && zeromode) {
    throw elog(24, $c, 393, 'XLogReadBufferForRedoExtended')("block to be initialized in redo routine must be marked with WILL_INIT flag in the WAL record");
  }
  // If it has a full-page image and it should be restored, do it.
  if (record.record.blocks[block_id].apply_image) {
    buf[0] = XLogReadBufferExtended(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum[0], blkno[0], (get_cleanup_lock ? RBM_ZERO_AND_CLEANUP_LOCK : RBM_ZERO_AND_LOCK) >>> 0, prefetch_buffer[0]);
    page = BufferGetPage(buf[0]);
    if (!RestoreBlockImage(record, block_id, page)) {
      throw ereport(21, $c, 404, 'XLogReadBufferForRedoExtended')(errcode(2600), errmsg_internal("%s", record.errormsg_buf));
    }
    // The page may be uninitialized. If so, we can't set the LSN because
    // that would corrupt the page.
    if (!PageIsNew(page)) {
      PageSetLSN(page, lsn);
    }
    MarkBufferDirty(buf[0]);
    // At the end of crash recovery the init forks of unlogged relations
    // are copied, without going through shared buffers. So we need to
    // force the on-disk state of init forks to always be in sync with the
    // state in shared buffers. Use XLogFlushBufferForRedoIfInit() for
    // redo routines that dirty init-fork buffers without restoring a
    // full-page image.
    if ((forknum[0] | 0) === INIT_FORKNUM) {
      FlushOneBuffer(buf[0]);
    }
    return BLK_RESTORED;
  } else {
    buf[0] = XLogReadBufferExtended(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum[0], blkno[0], mode, prefetch_buffer[0]);
    if (BufferIsValid(buf[0])) {
      if (mode !== RBM_ZERO_AND_LOCK && mode !== RBM_ZERO_AND_CLEANUP_LOCK) {
        if (get_cleanup_lock) {
          LockBufferForCleanup(buf[0]);
        } else {
          LockBuffer(buf[0], BUFFER_LOCK_EXCLUSIVE);
        }
      }
      if (lsn <= PageGetLSN(BufferGetPage(buf[0]))) {
        return BLK_DONE;
      } else {
        return BLK_NEEDS_REDO;
      }
    } else {
      return BLK_NOTFOUND;
    }
  }
}

/**
 * XLogReadBufferExtended
 *   Read a page during XLOG replay
 *
 * This is functionally comparable to ReadBufferExtended. There's some
 * differences in the behavior wrt. the "mode" argument:
 *
 * In RBM_NORMAL mode, if the page doesn't exist, or contains all-zeroes, we
 * return InvalidBuffer. In this case the caller should silently skip the
 * update on this page. (In this situation, we expect that the page was later
 * dropped or truncated. If we don't see evidence of that later in the WAL
 * sequence, we'll complain at the end of WAL replay.)
 *
 * In RBM_ZERO_* modes, if the page doesn't exist, the relation is extended
 * with all-zeroes pages up to the given block number.
 *
 * In RBM_NORMAL_NO_LOG mode, we return InvalidBuffer if the page doesn't
 * exist, and we don't check for all-zeroes.  Thus, no log entry is made
 * to imply that the page should be dropped or truncated later.
 *
 * Optionally, recent_buffer can be used to provide a hint about the location
 * of the page in the buffer pool; it does not have to be correct, but avoids
 * a buffer mapping table probe if it is.
 *
 * NB: A redo function should normally not call this directly. To get a page
 * to modify, use XLogReadBufferForRedoExtended instead. It is important that
 * all pages modified by a WAL record are registered in the WAL records, or
 * they will be invisible to tools that need to know which pages are modified.
 */
export function XLogReadBufferExtended(rlocator: RelFileLocator, forknum: ForkNumber, blkno: BlockNumber, mode: ReadBufferMode, recent_buffer: Buffer): Buffer {
  let lastblock: BlockNumber = 0;
  let buffer: Buffer = 0;
  let smgr: SMgrRelationData = null;
  recent_buffer_fast_path: {
    // Do we have a clue where the buffer might be already?
    if (BufferIsValid(recent_buffer) && mode === RBM_NORMAL && ReadRecentBuffer(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum, blkno, recent_buffer)) {
      buffer = recent_buffer;
      break recent_buffer_fast_path;
    }
    // Open the relation at smgr level
    smgr = smgropen(setPlain(RelFileLocator.alloc(), rlocator, 12), -1);
    // Create the target file if it doesn't already exist.  This lets us cope
    // if the replay sequence contains writes to a relation that is later
    // deleted.  (The original coding of this routine would instead suppress
    // the writes, but that seems like it risks losing valuable data if the
    // filesystem loses an inode during a crash.  Better to write the data
    // until we are actually told to delete the file.)
    smgrcreate(smgr, forknum, true);
    lastblock = smgrnblocks(smgr, forknum);
    if (blkno < lastblock) {
      // page exists in file
      buffer = ReadBufferWithoutRelcache(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum, blkno, mode, null, true);
    } else {
      // hm, page doesn't exist in file
      if (mode === RBM_NORMAL) {
        log_invalid_page(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum, blkno, false);
        return InvalidBuffer;
      }
      if (mode === RBM_NORMAL_NO_LOG) {
        return InvalidBuffer;
      }
      // OK to extend the file
      // we do this in recovery only - no rel-extension lock needed
      buffer = ExtendBufferedRelTo(struct(BufferManagerRelation, { smgr: smgr, relpersistence: 112 /* 'p' */ }), forknum, null, EB_PERFORMING_RECOVERY | EB_SKIP_EXTENSION_LOCK, (blkno + 1) >>> 0, mode);
    }
  }
  if (mode === RBM_NORMAL) {
    // check that page has been initialized
    const page: Ptr = BufferGetPage(buffer);
    // We assume that PageIsNew is safe without a lock. During recovery,
    // there should be no other backends that could modify the buffer at
    // the same time.
    if (PageIsNew(page)) {
      ReleaseBuffer(buffer);
      log_invalid_page(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum, blkno, true);
      return InvalidBuffer;
    }
  }
  return buffer;
}

// Struct actually returned by CreateFakeRelcacheEntry, though the declared
// return type is Relation.

// Note: this must be first

/**
 * Create a fake relation cache entry for a physical relation
 *
 * It's often convenient to use the same functions in XLOG replay as in the
 * main codepath, but those functions typically work with a relcache entry.
 * We don't have a working relation cache during XLOG replay, but this
 * function can be used to create a fake relcache entry instead. Only the
 * fields related to physical storage, like rd_rel, are initialized, so the
 * fake entry is only usable in low-level operations like ReadBuffer().
 *
 * This is also used for syncing WAL-skipped files.
 *
 * Caller must free the returned entry with FreeFakeRelcacheEntry().
 */
export function CreateFakeRelcacheEntry(rlocator: RelFileLocator): RelationData {
  let fakeentry: FakeRelCacheEntryData = null;
  let rel: RelationData = null;
  // Allocate the Relation struct and all related space in one block.
  fakeentry = new FakeRelCacheEntryData();
  rel = fakeentry;
  rel.rd_rel = fakeentry.pgc;
  setPlain(rel.rd_locator, rlocator, 12);
  // We will never be working with temp rels during recovery or while
  // syncing WAL-skipped files.
  rel.rd_backend = -1;
  // It must be a permanent table here
  rel.rd_rel.relpersistence = RELPERSISTENCE_PERMANENT;
  // We don't know the name of the relation; use relfilenumber instead
  pg_sprintf(rel.rd_rel.relname.data, "%u", rlocator.relNumber);
  // We set up the lockRelId in case anything tries to lock the dummy
  // relation.  Note that this is fairly bogus since relNumber may be
  // different from the relation's OID.  It shouldn't really matter though.
  // In recovery, we are running by ourselves and can't have any lock
  // conflicts.  While syncing, we already hold AccessExclusiveLock.
  rel.rd_lockInfo.lockRelId.dbId = rlocator.dbOid;
  rel.rd_lockInfo.lockRelId.relId = rlocator.relNumber;
  // Set up a non-pinned SMgrRelation reference, so that we don't need to
  // worry about unpinning it on error.
  rel.rd_smgr = smgropen(setPlain(RelFileLocator.alloc(), rlocator, 12), -1);
  return rel;
}

/** Free a fake relation cache entry. */
export function FreeFakeRelcacheEntry(fakerel: RelationData): void {
  pfree(fakerel);
}

/**
 * Drop a relation during XLOG replay
 *
 * This is called when the relation is about to be deleted; we need to remove
 * any open "invalid-page" records for the relation.
 */
export function XLogDropRelation(rlocator: RelFileLocator, forknum: ForkNumber): void {
  forget_invalid_pages(setPlain(RelFileLocator.alloc(), rlocator, 12), forknum, 0);
}

/**
 * Drop a whole database during XLOG replay
 *
 * As above, but for DROP DATABASE instead of dropping a single rel
 */
export function XLogDropDatabase(dbid: Oid): void {
  // This is unnecessarily heavy-handed, as it will close SMgrRelation
  // objects for other databases as well. DROP DATABASE occurs seldom enough
  // that it's not worth introducing a variant of smgrdestroy for just this
  // purpose.
  smgrdestroyall();
  forget_invalid_pages_db(dbid);
}

/**
 * Truncate a relation during XLOG replay
 *
 * We need to clean up any open "invalid-page" records for the dropped pages.
 */
export function XLogTruncateRelation(rlocator: RelFileLocator, forkNum: ForkNumber, nblocks: BlockNumber): void {
  forget_invalid_pages(setPlain(RelFileLocator.alloc(), rlocator, 12), forkNum, nblocks);
}

/**
 * Determine which timeline to read an xlog page from and set the
 * XLogReaderState's currTLI to that timeline ID.
 *
 * We care about timelines in xlogreader when we might be reading xlog
 * generated prior to a promotion, either if we're currently a standby in
 * recovery or if we're a promoted primary reading xlogs generated by the old
 * primary before our promotion.
 *
 * wantPage must be set to the start address of the page to read and
 * wantLength to the amount of the page that will be read, up to
 * XLOG_BLCKSZ. If the amount to be read isn't known, pass XLOG_BLCKSZ.
 *
 * The currTLI argument should be the system-wide current timeline.
 * Note that this may be different from state->currTLI, which is the timeline
 * from which the caller is currently reading previous xlog records.
 *
 * We switch to an xlog segment from the new timeline eagerly when on a
 * historical timeline, as soon as we reach the start of the xlog segment
 * containing the timeline switch.  The server copied the segment to the new
 * timeline so all the data up to the switch point is the same, but there's no
 * guarantee the old segment will still exist. It may have been deleted or
 * renamed with a .partial suffix so we can't necessarily keep reading from
 * the old TLI even though tliSwitchPoint says it's OK.
 *
 * We can't just check the timeline when we read a page on a different segment
 * to the last page. We could've received a timeline switch from a cascading
 * upstream, so the current segment ends abruptly (possibly getting renamed to
 * .partial) and we have to switch to a new one.  Even in the middle of reading
 * a page we could have to dump the cached page and switch to a new TLI.
 *
 * Because of this, callers MAY NOT assume that currTLI is the timeline that
 * will be in a page's xlp_tli; the page may begin on an older timeline or we
 * might be reading from historical timeline data on a segment that's been
 * copied to a new timeline.
 *
 * The caller must also make sure it doesn't read past the current replay
 * position (using GetXLogReplayRecPtr) if executing in recovery, so it
 * doesn't fail to notice that the current timeline became historical.
 */
export function XLogReadDetermineTimeline(state_: XLogReaderState, wantPage: XLogRecPtr, wantLength: number, currTLI: TimeLineID): void {
  const lastReadPage: XLogRecPtr = state_.seg.ws_segno * state_.segcxt.ws_segsize + state_.segoff;
  // If the desired page is currently read in and valid, we have nothing to
  // do.
  //
  // The caller should've ensured that it didn't previously advance readOff
  // past the valid limit of this timeline, so it doesn't matter if the
  // current TLI has since become historical.
  if (lastReadPage === wantPage && state_.readLen !== 0 && lastReadPage + state_.readLen >= wantPage + (wantLength < 8191 ? wantLength : 8191)) {
    return;
  }
  // If we're reading from the current timeline, it hasn't become historical
  // and the page we're reading is after the last page read, we can again
  // just carry on. (Seeking backwards requires a check to make sure the
  // older page isn't on a prior timeline).
  //
  // currTLI might've become historical since the caller obtained the value,
  // but the caller is required not to read past the flush limit it saw at
  // the time it looked up the timeline. There's nothing we can do about it
  // if StartupXLOG() renames it to .partial concurrently.
  if (state_.currTLI === currTLI && wantPage >= lastReadPage) {
    return;
  }
  // If we're just reading pages from a previously validated historical
  // timeline and the timeline we're reading from is valid until the end of
  // the current segment we can just keep reading.
  if (state_.currTLIValidUntil !== 0 && state_.currTLI !== currTLI && state_.currTLI !== 0 && Math.trunc((wantPage + wantLength) / state_.segcxt.ws_segsize) < Math.trunc(state_.currTLIValidUntil / state_.segcxt.ws_segsize)) {
    return;
  }
  {
    // If we reach this point we're either looking up a page for random
    // access, the current timeline just became historical, or we're reading
    // from a new segment containing a timeline switch. In all cases we need
    // to determine the newest timeline on the segment.
    //
    // If it's the current timeline we can just keep reading from here unless
    // we detect a timeline switch that makes the current timeline historical.
    // If it's a historical timeline we can read all the segment on the newest
    // timeline because it contains all the old timelines' data too. So only
    // one switch check is required.
    // We need to re-read the timeline history in case it's been changed
    // by a promotion or replay from a cascaded replica.
    const timelineHistory: List = readTimeLineHistory(currTLI);
    let endOfSegment: XLogRecPtr = 0;
    endOfSegment = (Math.trunc(wantPage / state_.segcxt.ws_segsize) + 1) * state_.segcxt.ws_segsize - 1;
    // Find the timeline of the last LSN on the segment containing
    // wantPage.
    state_.currTLI = tliOfPointInHistory(endOfSegment, timelineHistory);
    state_.currTLIValidUntil = tliSwitchPoint(state_.currTLI, timelineHistory, state_.nextTLI$);
    list_free_deep(timelineHistory);
    elog(12, $c, 822, 'XLogReadDetermineTimeline')?.("switched to timeline %u valid until %X/%08X", state_.currTLI, shr64(state_.currTLIValidUntil, 32) >>> 0, state_.currTLIValidUntil >>> 0);
  }
}

/** XLogReaderRoutine->segment_open callback for local pg_wal files */
export function wal_segment_open(state_: XLogReaderState, nextSegNo: XLogSegNo, tli_p: Arr<TimeLineID>): void {
  const tli: TimeLineID = tli_p[0];
  const path = newBytes(1024);
  XLogFilePath(path, tli, nextSegNo, state_.segcxt.ws_segsize);
  state_.seg.ws_file = BasicOpenFile(path, O_RDONLY | PG_BINARY);
  if (state_.seg.ws_file >= 0) {
    return;
  }
  if (errno === ENOENT) {
    throw ereport(21, $c, 842, 'wal_segment_open')(errcode_for_file_access(), errmsg("requested WAL segment %s has already been removed", path));
  } else {
    throw ereport(21, $c, 847, 'wal_segment_open')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
  }
}

/** stock XLogReaderRoutine->segment_close callback */
export function wal_segment_close(state_: XLogReaderState): void {
  close(state_.seg.ws_file);
  // need to check errno?
  state_.seg.ws_file = -1;
}

/**
 * XLogReaderRoutine->page_read callback for reading local xlog files
 *
 * Public because it would likely be very helpful for someone writing another
 * output method outside walsender, e.g. in a bgworker.
 */
export function read_local_xlog_page(state_: XLogReaderState, targetPagePtr: XLogRecPtr, reqLen: number, targetRecPtr: XLogRecPtr, cur_page: Ptr): number {
  return read_local_xlog_page_guts(state_, targetPagePtr, reqLen, targetRecPtr, cur_page, true);
}

/**
 * Same as read_local_xlog_page except that it doesn't wait for future WAL
 * to be available.
 */
export function read_local_xlog_page_no_wait(state_: XLogReaderState, targetPagePtr: XLogRecPtr, reqLen: number, targetRecPtr: XLogRecPtr, cur_page: Ptr): number {
  return read_local_xlog_page_guts(state_, targetPagePtr, reqLen, targetRecPtr, cur_page, false);
}

/** Implementation of read_local_xlog_page and its no wait version. */
export function read_local_xlog_page_guts(state_: XLogReaderState, targetPagePtr: XLogRecPtr, reqLen: number, targetRecPtr: XLogRecPtr, cur_page: Ptr, wait_for_wal: boolean): number {
  let read_upto: XLogRecPtr = 0;
  let loc: XLogRecPtr = 0;
  let tli: TimeLineID = 0;
  let count: number = 0;
  const currTLI = [0];
  loc = targetPagePtr + reqLen;
  // Loop waiting for xlog to be available if necessary
  //
  // TODO: The walsender has its own version of this function, which uses a
  // condition variable to wake up whenever WAL is flushed. We could use the
  // same infrastructure here, instead of the check/sleep/repeat style of
  // loop.
  while (true) {
    // Determine the limit of xlog we can currently read to, and what the
    // most recent timeline is.
    if (!RecoveryInProgress()) {
      read_upto = GetFlushRecPtr(currTLI);
    } else {
      let insertTLI: TimeLineID = 0;
      read_upto = GetXLogReplayRecPtr(currTLI);
      // If the insertion timeline has already been set, use it. See
      // logical_read_xlog_page() for details.
      insertTLI = GetWALInsertionTimeLineIfSet();
      if (insertTLI !== 0) {
        currTLI[0] = insertTLI;
      }
    }
    tli = currTLI[0];
    // Check which timeline to get the record from.
    //
    // We have to do it each time through the loop because if we're in
    // recovery as a cascading standby, the current timeline might've
    // become historical. We can't rely on RecoveryInProgress() because in
    // a standby configuration like
    //
    // A => B => C
    //
    // if we're a logical decoding session on C, and B gets promoted, our
    // timeline will change while we remain in recovery.
    //
    // We can't just keep reading from the old timeline as the last WAL
    // archive in the timeline will get renamed to .partial by
    // StartupXLOG().
    //
    // If that happens after our caller determined the TLI but before we
    // actually read the xlog page, we might still try to read from the
    // old (now renamed) segment and fail. There's not much we can do
    // about this, but it can only happen when we're a leaf of a cascading
    // standby whose primary gets promoted while we're decoding, so a
    // one-off ERROR isn't too bad.
    XLogReadDetermineTimeline(state_, targetPagePtr, reqLen >>> 0, tli);
    if (state_.currTLI === currTLI[0]) {
      if (loc <= read_upto) {
        break;
      }
      // If asked, let's not wait for future WAL.
      if (!wait_for_wal) {
        let private_data: ReadLocalXLogPageNoWaitPrivate = null;
        // Inform the caller of read_local_xlog_page_no_wait that the
        // end of WAL has been reached.
        private_data = state_.private_data;
        private_data.end_of_wal = true;
        break;
      }
      CHECK_FOR_INTERRUPTS();
      pg_usleep(1000);
    } else {
      // We're on a historical timeline, so limit reading to the switch
      // point where we moved to the next timeline.
      //
      // We don't need to GetFlushRecPtr or GetXLogReplayRecPtr. We know
      // about the new timeline, so we must've received past the end of
      // it.
      read_upto = state_.currTLIValidUntil;
      // Setting tli to our wanted record's TLI is slightly wrong; the
      // page might begin on an older timeline if it contains a timeline
      // switch, since its xlog segment will have been copied from the
      // prior timeline. This is pretty harmless though, as nothing
      // cares so long as the timeline doesn't go backwards.  We should
      // read the page header instead; FIXME someday.
      tli = state_.currTLI;
      // No need to wait on a historical timeline
      break;
    }
  }
  if (targetPagePtr + XLOG_BLCKSZ <= read_upto) {
    // more than one block available; read only that block, have caller
    // come back if they need more.
    count = XLOG_BLCKSZ;
  } else if (targetPagePtr + reqLen > read_upto) {
    // not enough data there
    return -1;
  } else {
    // enough bytes available to satisfy the request
    count = read_upto - targetPagePtr | 0;
  }
  const errinfo = new WALReadError();
  if (!WALRead(state_, cur_page, targetPagePtr, count, tli, errinfo)) {
    WALReadRaiseError(errinfo);
  }
  // number of valid bytes in the buffer
  return count;
}

/**
 * Backend-specific convenience code to handle read errors encountered by
 * WALRead().
 */
export function WALReadRaiseError(errinfo: WALReadError): void {
  const seg: WALOpenSegment = errinfo.wre_seg;
  const fname = newBytes(64);
  XLogFileName(fname, seg.ws_tli, seg.ws_segno, wal_segment_size);
  if (errinfo.wre_read < 0) {
    set_errno(errinfo.wre_errno);
    throw ereport(21, $c, 1057, 'WALReadRaiseError')(errcode_for_file_access(), errmsg("could not read from WAL segment %s, offset %d: %m", fname, errinfo.wre_off));
  } else if (errinfo.wre_read === 0) {
    throw ereport(21, $c, 1064, 'WALReadRaiseError')(errcode(16779816), errmsg("could not read from WAL segment %s, offset %d: read %d of %d", fname, errinfo.wre_off, errinfo.wre_read, errinfo.wre_req));
  }
}
