// xloginsert.c
//   Functions for constructing WAL records
//
// Constructing a WAL record begins with a call to XLogBeginInsert,
// followed by a number of XLogRegister* calls. The registered data is
// collected in private working memory, and finally assembled into a chain
// of XLogRecData structs by a call to XLogRecordAssemble(). See
// access/transam/README for details.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/access/transam/xloginsert.c
import { GetCurrentTransactionIdIfAny, GetTopTransactionIdIfAny, IsSubxactTopXidLogPending } from './xact.ts';
import { GetFakeLSNForUnloggedRel, GetFullPageWriteInfo, GetRedoRecPtr, GetXLogInsertEndRecPtr, XLogAssignLSN, XLogInsertAllowed, XLogInsertRecord, wal_compression, wal_consistency_checking } from './xlog.ts';
import { replorigin_xact_state } from '../../replication/logical/origin.ts';
import { BufferGetTag, MarkBufferDirty, ReadBufferExtended, UnlockReleaseBuffer } from '../../storage/buffer/bufmgr.ts';
import { errdetail_internal, errmsg_internal } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { Mode } from '../../utils/init/miscinit.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { PGLZ_strategy_default, pglz_compress } from '../../../common/pg_lzcompress.ts';
import { RM_XLOG_ID } from '../../../include/access/rmgr.ts';
import { WAL_COMPRESSION_LZ4, WAL_COMPRESSION_NONE, WAL_COMPRESSION_PGLZ, WAL_COMPRESSION_ZSTD, XLOG_INCLUDE_ORIGIN } from '../../../include/access/xlog.ts';
import { SizeOfXLogLongPHD, XLogRecData } from '../../../include/access/xlog_internal.ts';
import { FirstNormalUnloggedLSN, InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { REGBUF_FORCE_IMAGE, REGBUF_KEEP_DATA, REGBUF_NO_CHANGE, REGBUF_NO_IMAGE, REGBUF_STANDARD, REGBUF_WILL_INIT, XLR_NORMAL_MAX_BLOCK_ID, XLR_NORMAL_RDATAS } from '../../../include/access/xloginsert.ts';
import { BKPBLOCK_HAS_DATA, BKPBLOCK_HAS_IMAGE, BKPBLOCK_SAME_REL, BKPBLOCK_WILL_INIT, BKPIMAGE_APPLY, BKPIMAGE_COMPRESS_LZ4, BKPIMAGE_COMPRESS_PGLZ, BKPIMAGE_COMPRESS_ZSTD, BKPIMAGE_HAS_HOLE, SizeOfXLogRecord, SizeOfXLogRecordBlockCompressHeader, SizeOfXLogRecordBlockHeader, SizeOfXLogRecordBlockImageHeader, XLR_BLOCK_ID_DATA_LONG, XLR_BLOCK_ID_DATA_SHORT, XLR_BLOCK_ID_ORIGIN, XLR_BLOCK_ID_TOPLEVEL_XID, XLR_CHECK_CONSISTENCY, XLR_MAX_BLOCK_ID, XLR_RMGR_INFO_MASK, XLR_SPECIAL_REL_UPDATE, XLogRecord, XLogRecordBlockCompressHeader, XLogRecordBlockHeader, XLogRecordBlockImageHeader, XLogRecordMaxSize } from '../../../include/access/xlogrecord.ts';
import { PGAlignedBlock, PG_UINT32_MAX } from '../../../include/c.ts';
import { RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED } from '../../../include/catalog/pg_class_d.ts';
import { XLOG_FPI, XLOG_FPI_FOR_HINT } from '../../../include/catalog/pg_control.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { GetBufferDescriptor, GetLocalBufferDescriptor } from '../../../include/storage/buf_internals.inline.ts';
import { BUFFER_LOCK_EXCLUSIVE, RBM_NORMAL } from '../../../include/storage/bufmgr.ts';
import { BufferGetPage, LockBuffer } from '../../../include/storage/bufmgr.inline.ts';
import { PageHeaderData, SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { PageGetLSN, PageIsNew, PageSetLSN } from '../../../include/storage/bufpage.inline.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { UINT16_MAX } from '../../../include/system.ts';
import { ZSTD_CLEVEL_DEFAULT } from '../../../include/zstd.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, allocArray, allocObjs, elemAt, fieldBox, fillAs, memOf, memcpy, memset, newBytes, numbers, offOf, poke, ptrTo, reallocOf, recordData, scalarBox, setArr, setPlain, toBytes, toInt8, typed, zeroArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { LZ4_compress_default } from '../../../runtime/lz4.ts';
import { AllocSetContextCreateInternal, MemoryContextAllocZero } from '../../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../../runtime/process.ts';
import { crcOf, pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import { ZSTD_compress, ZSTD_isError } from '../../../runtime/zstd.ts';
import type { RmgrId } from '../../../include/access/rmgr.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../../include/c.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export const COMPRESS_BUFSIZE = 8284;
export const HEADER_SCRATCH_SIZE = 928;

/**
 * For each block reference registered with XLogRegisterBuffer, we fill in
 * a registered_buffer struct.
 */
export class registered_buffer extends Struct {
  /** is this slot in use? */
  in_use: boolean = false;
  /** REGBUF_* flags */
  flags: number = 0;
  /** identifies the relation and block */
  rlocator: RelFileLocator = RelFileLocator.alloc();
  forkno$v: ForkNumber = 0;
  forkno$p: Arr<ForkNumber> = null;
  get forkno(): ForkNumber { const p = this.forkno$p; return p === null ? this.forkno$v : p[0]; }
  set forkno(v: ForkNumber) { const p = this.forkno$p; if (p === null) this.forkno$v = v; else p[0] = v; }
  get forkno$(): Arr<ForkNumber> { return (this.forkno$p ??= fieldBox(this.forkno$v, "e32")); }
  block$v: BlockNumber = 0;
  block$p: Arr<BlockNumber> = null;
  get block(): BlockNumber { const p = this.block$p; return p === null ? this.block$v : p[0]; }
  set block(v: BlockNumber) { const p = this.block$p; if (p === null) this.block$v = v; else p[0] = v; }
  get block$(): Arr<BlockNumber> { return (this.block$p ??= fieldBox(this.block$v, "u32")); }
  /** page content */
  page: Ptr = null;
  /** total length of data in rdata chain */
  rdata_len: number = 0;
  rdata_first: XLogRecData = new XLogRecData();
  rdata_tail: XLogRecData = null;
  bkp_rdatas: XLogRecData[] = allocArray(XLogRecData, 2);
  compressed_page: Ptr = newBytes(8284);
  $copy(s: any): void { this.in_use = s.in_use; this.flags = s.flags; this.rlocator.$set(s.rlocator); this.forkno = s.forkno; this.block = s.block; this.page = s.page; this.rdata_len = s.rdata_len; this.rdata_first.$set(s.rdata_first); this.rdata_tail = s.rdata_tail; setArr(this.bkp_rdatas, s.bkp_rdatas, 2); setArr(this.compressed_page, s.compressed_page, 8284); }
  $clear(): void { this.in_use = false; this.flags = 0; memset(this.rlocator, 0, RelFileLocator.$size); this.forkno = 0; this.block = 0; this.page = null; this.rdata_len = 0; this.rdata_first.$zero(); this.rdata_tail = null; zeroArr(this.bkp_rdatas, "obj", 2, null); zeroArr(this.compressed_page, "mem", 8284, null); }
  static at(p: registered_buffer, i: number): registered_buffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8408;
  static $layout: Layout = [["in_use", 0, "bool", 0], ["flags", 1, "u8", 0], ["rlocator", 4, "mem", 0, () => RelFileLocator], ["forkno", 16, "e32", 0], ["block", 20, "u32", 0], ["page", 24, "ptr", 0], ["rdata_len", 32, "u32", 0], ["rdata_first", 40, "obj", 0, () => XLogRecData], ["rdata_tail", 64, "ptr", 0], ["bkp_rdatas", 72, "obj[]", 2, () => XLogRecData], ["compressed_page", 120, "mem[]", 8284]];
}

/** For error reports. */
const $c = 'xloginsert.c';

// Guess the maximum buffer size required to store a compressed version of
// backup block image.
// Buffer size required to store a compressed version of backup block image
// For each block reference registered with XLogRegisterBuffer, we fill in
// a registered_buffer struct.
// is this slot in use?
// REGBUF_* flags
// identifies the relation and block
// page content
// total length of data in rdata chain
// head of the chain of data registered with
// this block
// last entry in the chain, or &rdata_head if
// empty
// temporary rdatas used to hold references to
// backup block data in XLogRecordAssemble()
// buffer to store a compressed version of backup block image
export let registered_buffers: registered_buffer = null;
export function set_registered_buffers(v: registered_buffer): registered_buffer { return (registered_buffers = v); }

export let max_registered_buffers: number = 0; // allocated size
export function set_max_registered_buffers(v: number): number { return (max_registered_buffers = v); }

export let max_registered_block_id: number = 0;
export function set_max_registered_block_id(v: number): number { return (max_registered_block_id = v); }

// highest block_id + 1 currently
// registered
// A chain of XLogRecDatas to hold the "main data" of a WAL record, registered
// with XLogRegisterData(...).
export const mainrdata_first: XLogRecData = new XLogRecData();

export let mainrdata_last: XLogRecData = mainrdata_first;
export function set_mainrdata_last(v: XLogRecData): XLogRecData { return (mainrdata_last = v); }

export let mainrdata_len: number = 0; // total # of bytes in chain
export function set_mainrdata_len(v: number): number { return (mainrdata_len = v); }

// flags for the in-progress insertion
export let curinsert_flags: number = 0;
export function set_curinsert_flags(v: number): number { return (curinsert_flags = v); }

// These are used to hold the record header while constructing a record.
// 'hdr_scratch' is not a plain variable, but is palloc'd at initialization,
// because we want it to be MAXALIGNed and padding bytes zeroed.
//
// For simplicity, it's allocated large enough to hold the headers for any
// WAL record.
export const hdr_rdt: XLogRecData = new XLogRecData();

export let hdr_scratch: Ptr = null;
export function set_hdr_scratch(v: Ptr): Ptr { return (hdr_scratch = v); }

// An array of XLogRecData structs, to hold registered data.
export let rdatas: XLogRecData = null;
export function set_rdatas(v: XLogRecData): XLogRecData { return (rdatas = v); }

export let num_rdatas: number = 0; // entries currently used
export function set_num_rdatas(v: number): number { return (num_rdatas = v); }

export let max_rdatas: number = 0; // allocated size
export function set_max_rdatas(v: number): number { return (max_rdatas = v); }

export let begininsert_called: boolean = false;
export function set_begininsert_called(v: boolean): boolean { return (begininsert_called = v); }

// Memory context to hold the registered buffer and data references.
export let xloginsert_cxt: MemoryContextData = null;
export function set_xloginsert_cxt(v: MemoryContextData): MemoryContextData { return (xloginsert_cxt = v); }

/**
 * Begin constructing a WAL record. This must be called before the
 * XLogRegister* functions and XLogInsert().
 */
export function XLogBeginInsert(): void {
  // cross-check on whether we should be here or not
  if (!XLogInsertAllowed()) {
    throw elog(21, $c, 161, 'XLogBeginInsert')("cannot make new WAL entries during recovery");
  }
  if (begininsert_called) {
    throw elog(21, $c, 164, 'XLogBeginInsert')("XLogBeginInsert was already called");
  }
  begininsert_called = true;
}

/**
 * Ensure that there are enough buffer and data slots in the working area,
 * for subsequent XLogRegisterBuffer, XLogRegisterData and XLogRegisterBufData
 * calls.
 *
 * There is always space for a small number of buffers and data chunks, enough
 * for most record types. This function is for the exceptional cases that need
 * more.
 */
export function XLogEnsureRecordSpace(max_block_id: number, ndatas: number): void {
  let nbuffers: number = 0;
  // This must be called before entering a critical section, because
  // allocating memory inside a critical section can fail. repalloc() will
  // check the same, but better to check it here too so that we fail
  // consistently even if the arrays happen to be large enough already.
  // the minimum values can't be decreased
  if (max_block_id < XLR_NORMAL_MAX_BLOCK_ID) {
    max_block_id = XLR_NORMAL_MAX_BLOCK_ID;
  }
  if (ndatas < XLR_NORMAL_RDATAS) {
    ndatas = XLR_NORMAL_RDATAS;
  }
  if (max_block_id > XLR_MAX_BLOCK_ID) {
    throw elog(21, $c, 198, 'XLogEnsureRecordSpace')("maximum number of WAL record block references exceeded");
  }
  nbuffers = max_block_id + 1;
  if (nbuffers > max_registered_buffers) {
    registered_buffers = reallocOf(registered_buffers, registered_buffer, registered_buffer.$size * nbuffers);
    // At least the padding bytes in the structs must be zeroed, because
    // they are included in WAL data, but initialize it all for tidiness.
    fillAs(registered_buffer.at(registered_buffers, max_registered_buffers), "obj", 0, (nbuffers - max_registered_buffers) * registered_buffer.$size);
    max_registered_buffers = nbuffers;
  }
  if (ndatas > max_rdatas) {
    rdatas = reallocOf(rdatas, XLogRecData, XLogRecData.$size * ndatas);
    max_rdatas = ndatas;
  }
}

/** Reset WAL record construction buffers. */
export function XLogResetInsertion(): void {
  let i: number = 0;
  for (i = 0; i < max_registered_block_id; i++) {
    registered_buffer.at(registered_buffers, i).in_use = false;
  }
  num_rdatas = 0;
  max_registered_block_id = 0;
  mainrdata_len = 0;
  mainrdata_last = mainrdata_first;
  curinsert_flags = 0;
  begininsert_called = false;
}

/**
 * Register a reference to a buffer with the WAL record being constructed.
 * This must be called for every page that the WAL-logged operation modifies.
 */
export function XLogRegisterBuffer(block_id: number, buffer: Buffer, flags: number): void {
  if (block_id >= max_registered_block_id) {
    if (block_id >= max_registered_buffers) {
      throw elog(21, $c, 275, 'XLogRegisterBuffer')("too many registered buffers");
    }
    max_registered_block_id = block_id + 1;
  }
  const regbuf = registered_buffer.at(registered_buffers, block_id), l = regbuf.rlocator;
  const h = buffer < 0 ? GetLocalBufferDescriptor(-buffer - 1) : GetBufferDescriptor(buffer - 1), dv = h.$m.dv, o = h.$o;
  l.spcOid = dv.getUint32(o + 0, true);
  l.dbOid = dv.getUint32(o + 4, true);
  l.relNumber = dv.getUint32(o + 8, true);
  regbuf.forkno = dv.getInt32(o + 12, true);
  regbuf.block = dv.getUint32(o + 16, true);
  regbuf.page = BufferGetPage(buffer);
  regbuf.flags = flags;
  regbuf.rdata_tail = regbuf.rdata_first;
  regbuf.rdata_len = 0;
  regbuf.in_use = true;
}

/**
 * Like XLogRegisterBuffer, but for registering a block that's not in the
 * shared buffer pool (i.e. when you don't have a Buffer for it).
 */
export function XLogRegisterBlock(block_id: number, rlocator: RelFileLocator, forknum: ForkNumber, blknum: BlockNumber, page: Ptr, flags: number): void {
  let regbuf: registered_buffer = null;
  if (block_id >= max_registered_block_id) {
    max_registered_block_id = block_id + 1;
  }
  if (block_id >= max_registered_buffers) {
    throw elog(21, $c, 328, 'XLogRegisterBlock')("too many registered buffers");
  }
  regbuf = registered_buffer.at(registered_buffers, block_id);
  setPlain(regbuf.rlocator, rlocator, 12);
  regbuf.forkno = forknum;
  regbuf.block = blknum;
  regbuf.page = page;
  regbuf.flags = flags;
  regbuf.rdata_tail = regbuf.rdata_first;
  regbuf.rdata_len = 0;
  // Check that this page hasn't already been registered with some other
  // block_id.
  regbuf.in_use = true;
}

/**
 * Add data to the WAL record that's being constructed.
 *
 * The data is appended to the "main chunk", available at replay with
 * XLogRecGetData().
 */
export function XLogRegisterData(data: any, len: number): void {
  let rdata: XLogRecData = null;
  if (num_rdatas >= max_rdatas) {
    throw ereport(21, $c, 379, 'XLogRegisterData')(errmsg_internal("too much WAL data"), errdetail_internal("%d out of %d data segments are already in use.", num_rdatas, max_rdatas));
  }
  rdata = XLogRecData.at(rdatas, num_rdatas++);
  rdata.data = recordData(data);
  rdata.len = len;
  // we use the mainrdata_last pointer to track the end of the chain, so no
  // need to clear 'next' here.
  mainrdata_last.next = rdata;
  mainrdata_last = rdata;
  mainrdata_len += len;
}

/**
 * Add buffer-specific data to the WAL record that's being constructed.
 *
 * Block_id must reference a block previously registered with
 * XLogRegisterBuffer(). If this is called more than once for the same
 * block_id, the data is appended.
 *
 * The maximum amount of data that can be registered per block is 65535
 * bytes. That should be plenty; if you need more than BLCKSZ bytes to
 * reconstruct the changes to the page, you might as well just log a full
 * copy of it. (the "main data" that's not associated with a block is not
 * limited)
 */
export function XLogRegisterBufData(block_id: number, data: any, len: number): void {
  let regbuf: registered_buffer = null;
  let rdata: XLogRecData = null;
  // find the registered buffer struct
  regbuf = registered_buffer.at(registered_buffers, block_id);
  if (!regbuf.in_use) {
    throw elog(21, $c, 423, 'XLogRegisterBufData')("no block with id %d registered with WAL insertion", block_id);
  }
  // Check against max_rdatas and ensure we do not register more data per
  // buffer than can be handled by the physical data format; i.e. that
  // regbuf->rdata_len does not grow beyond what
  // XLogRecordBlockHeader->data_length can hold.
  if (num_rdatas >= max_rdatas) {
    throw ereport(21, $c, 433, 'XLogRegisterBufData')(errmsg_internal("too much WAL data"), errdetail_internal("%d out of %d data segments are already in use.", num_rdatas, max_rdatas));
  }
  if ((regbuf.rdata_len + len) >>> 0 > UINT16_MAX || len > UINT16_MAX) {
    throw ereport(21, $c, 438, 'XLogRegisterBufData')(errmsg_internal("too much WAL data"), errdetail_internal("Registering more than maximum %u bytes allowed to block %u: current %u bytes, adding %u bytes.", 65535, block_id, regbuf.rdata_len, len));
  }
  rdata = XLogRecData.at(rdatas, num_rdatas++);
  rdata.data = recordData(data);
  rdata.len = len;
  regbuf.rdata_tail.next = rdata;
  regbuf.rdata_tail = rdata;
  regbuf.rdata_len = (regbuf.rdata_len + len) >>> 0;
}

/**
 * Set insert status flags for the upcoming WAL record.
 *
 * The flags that can be used here are:
 * - XLOG_INCLUDE_ORIGIN, to determine if the replication origin should be
 *  included in the record.
 * - XLOG_MARK_UNIMPORTANT, to signal that the record is not important for
 *  durability, which allows to avoid triggering WAL archiving and other
 *  background activity.
 */
export function XLogSetRecordFlags(flags: number): void {
  curinsert_flags |= flags;
}

/**
 * Insert an XLOG record having the specified RMID and info bytes, with the
 * body of the record being the data and buffer references registered earlier
 * with XLogRegister* calls.
 *
 * Returns XLOG pointer to end of record (beginning of next record).
 * This can be used as LSN for data pages affected by the logged action.
 * (LSN is the XLOG point up to which the XLOG must be flushed to disk
 * before the data page can be written out.  This implements the basic
 * WAL rule "write the log before the data".)
 */
export function XLogInsert(rmid: RmgrId, info: number): XLogRecPtr {
  let EndPos: XLogRecPtr = 0;
  // XLogBeginInsert() must have been called.
  if (!begininsert_called) {
    throw elog(21, $c, 488, 'XLogInsert')("XLogBeginInsert was not called");
  }
  // The caller can set rmgr bits, XLR_SPECIAL_REL_UPDATE and
  // XLR_CHECK_CONSISTENCY; the rest are reserved for use by me.
  if ((info & -244) !== 0) {
    throw elog(24, $c, 497, 'XLogInsert')("invalid xlog info mask %02X", info);
  }
  // In bootstrap mode, we don't actually log anything but XLOG resources;
  // return a phony record pointer.
  if (Mode === BootstrapProcessing && rmid !== RM_XLOG_ID) {
    XLogResetInsertion();
    EndPos = SizeOfXLogLongPHD; // start of 1st chkpt record
    return EndPos;
  }
  do {
    const RedoRecPtr = [0];
    const doPageWrites = [false];
    const topxid_included = [false];
    const fpw_lsn = [0];
    let rdt: XLogRecData = null;
    const num_fpi = [0];
    const fpi_bytes = [0];
    // Get values needed to decide whether to do full-page writes. Since
    // we don't yet have an insertion lock, these could change under us,
    // but XLogInsertRecord will recheck them once it has a lock.
    GetFullPageWriteInfo(RedoRecPtr, doPageWrites);
    rdt = XLogRecordAssemble(rmid, info, RedoRecPtr[0], doPageWrites[0], fpw_lsn, num_fpi, fpi_bytes, topxid_included);
    EndPos = XLogInsertRecord(rdt, fpw_lsn[0], curinsert_flags, num_fpi[0], fpi_bytes[0], topxid_included[0]);
  } while (EndPos === 0);
  XLogResetInsertion();
  return EndPos;
}

/**
 * Simple wrapper to XLogInsert to insert a WAL record with elementary
 * contents (only an int64 is supported as value currently).
 */
export function XLogSimpleInsertInt64(rmid: RmgrId, info: number, value_in: bigint): XLogRecPtr {
  const value = scalarBox("i64", value_in);
  XLogBeginInsert();
  XLogRegisterData(typed(value, "i64"), 8);
  return XLogInsert(rmid, info);
}

/**
 * XLogGetFakeLSN - get a fake LSN for an index page that isn't WAL-logged.
 *
 * Some index AMs use LSNs to detect concurrent page modifications, but not
 * all index pages are WAL-logged.  This function provides a sequence of fake
 * LSNs for that purpose.
 */
let XLogGetFakeLSN$counter: XLogRecPtr = FirstNormalUnloggedLSN;
let XLogGetFakeLSN$lastlsn: XLogRecPtr = InvalidXLogRecPtr;

export function XLogGetFakeLSN(rel: RelationData): XLogRecPtr {
  if (rel.rd_rel.relpersistence === RELPERSISTENCE_TEMP) {
    // Temporary relations are only accessible in our session, so a simple
    // backend-local counter will do.
    return XLogGetFakeLSN$counter++;
  } else if (rel.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED) {
    // Unlogged relations are accessible from other backends, and survive
    // (clean) restarts.  GetFakeLSNForUnloggedRel() handles that for us.
    return GetFakeLSNForUnloggedRel();
  } else {
    // WAL-logging on this relation will start after commit, so its LSNs
    // must be distinct numbers smaller than the LSN at the next commit.
    // Emit a dummy WAL record if insert-LSN hasn't advanced after the
    // last call.
    let currlsn: XLogRecPtr = GetXLogInsertEndRecPtr();
    // No need for an actual record if we already have a distinct LSN
    if (XLogGetFakeLSN$lastlsn !== 0 && XLogGetFakeLSN$lastlsn === currlsn) {
      currlsn = XLogAssignLSN();
    }
    XLogGetFakeLSN$lastlsn = currlsn;
    return currlsn;
  }
}

/**
 * Assemble a WAL record from the registered data and buffers into an
 * XLogRecData chain, ready for insertion with XLogInsertRecord().
 *
 * The record header fields are filled in, except for the xl_prev field. The
 * calculated CRC does not include the record header yet.
 *
 * If there are any registered buffers, and a full-page image was not taken
 * of all of them, *fpw_lsn is set to the lowest LSN among such pages. This
 * signals that the assembled record is only good for insertion on the
 * assumption that the RedoRecPtr and doPageWrites values were up-to-date.
 *
 * *topxid_included is set if the topmost transaction ID is logged with the
 * current subtransaction.
 */
let XLogRecordAssemble$bkpb: XLogRecordBlockHeader = null;
let XLogRecordAssemble$bimg: XLogRecordBlockImageHeader = null;

export function XLogRecordAssemble(rmid: RmgrId, info: number, RedoRecPtr: XLogRecPtr, doPageWrites: boolean, fpw_lsn: Arr<XLogRecPtr>, num_fpi: Arr<number>, fpi_bytes: Arr<number>, topxid_included: Arr<boolean>): XLogRecData {
  if (!wal_consistency_checking[rmid] && ((curinsert_flags & XLOG_INCLUDE_ORIGIN) === 0 || replorigin_xact_state.origin === InvalidReplOriginId) && !IsSubxactTopXidLogPending()) {
    const m = hdr_scratch.$m, dv = m.dv, u = m.u8, start = hdr_scratch.$o, first = hdr_rdt;
    let at = start + 24, total = 0, last = first, before: RelFileLocator = null, oldest = 0, plain = true;
    for (let id = 0; id < max_registered_block_id; id++) {
      const b = registered_buffer.at(registered_buffers, id);
      if (!b.in_use) {
        continue;
      }
      const flags = b.flags, len = b.rdata_len, l = b.rlocator;
      if ((flags & REGBUF_FORCE_IMAGE) !== 0) {
        plain = false;
        break;
      }
      if (doPageWrites && (flags & REGBUF_NO_IMAGE) === 0) {
        const lsn = PageGetLSN(b.page);
        if (lsn <= RedoRecPtr) {
          plain = false;
          break;
        }
        if (oldest === 0 || lsn < oldest) {
          oldest = lsn;
        }
      }
      const same = before !== null && l.relNumber === before.relNumber && l.dbOid === before.dbOid && l.spcOid === before.spcOid;
      u[at] = id;
      u[at + 1] = (b.forkno & 0xff) | ((flags & REGBUF_WILL_INIT) === REGBUF_WILL_INIT ? BKPBLOCK_WILL_INIT : 0) | (len !== 0 ? BKPBLOCK_HAS_DATA : 0) | (same ? BKPBLOCK_SAME_REL : 0);
      dv.setUint16(at + 2, len, true);
      at += 4;
      if (!same) {
        dv.setUint32(at, l.spcOid, true);
        dv.setUint32(at + 4, l.dbOid, true);
        dv.setUint32(at + 8, l.relNumber, true);
        at += 12;
      }
      dv.setUint32(at, b.block, true);
      at += 4;
      before = l;
      if (len !== 0) {
        total += len;
        last.next = b.rdata_first.next;
        last = b.rdata_tail;
      }
    }
    if (plain && total + mainrdata_len <= XLogRecordMaxSize - 1000) {
      if (mainrdata_len > 0) {
        if (mainrdata_len > 255) {
          u[at] = XLR_BLOCK_ID_DATA_LONG;
          dv.setUint32(at + 1, mainrdata_len, true);
          at += 5;
        } else {
          u[at] = XLR_BLOCK_ID_DATA_SHORT;
          u[at + 1] = mainrdata_len;
          at += 2;
        }
        last.next = mainrdata_first.next;
        last = mainrdata_last;
        total += mainrdata_len;
      }
      last.next = null;
      first.data = hdr_scratch;
      first.len = at - start;
      // the CRC of everything but the header, which comes last
      let crc = crcOf(0xffffffff, m, start + 24, at - start - 24);
      for (let r = first.next; r !== null; r = r.next) {
        crc = crcOf(crc, r.data.$m, r.data.$o, r.len);
      }
      dv.setUint32(start + 0, total + at - start, true);
      dv.setUint32(start + 4, GetCurrentTransactionIdIfAny(), true);
      dv.setFloat64(start + 8, 0, true);
      dv.setUint32(start + 16, info | rmid << 8, true);
      dv.setUint32(start + 20, crc, true);
      fpw_lsn[0] = oldest;
      return first;
    }
  }
  let rdt: XLogRecData = null;
  let total_len: number = 0;
  let block_id: number = 0;
  let rdata_crc: pg_crc32c = 0;
  let prev_regbuf: registered_buffer = null;
  let rdt_datas_last: XLogRecData = null;
  let rechdr: XLogRecord = null;
  let scratch$: Mem = memOf(hdr_scratch), scratch = offOf(hdr_scratch);
  // Note: this function can be called multiple times for the same record.
  // All the modifications we do to the rdata chains below must handle that.
  // The record begins with the fixed-size header
  rechdr = XLogRecord.of(ptrTo(scratch$, scratch));
  scratch += SizeOfXLogRecord;
  hdr_rdt.next = null;
  rdt_datas_last = hdr_rdt;
  hdr_rdt.data = hdr_scratch;
  // Enforce consistency checks for this record if user is looking for it.
  // Do this before at the beginning of this routine to give the possibility
  // for callers of XLogInsert() to pass XLR_CHECK_CONSISTENCY directly for
  // a record.
  if (wal_consistency_checking[rmid]) {
    info |= XLR_CHECK_CONSISTENCY;
  }
  // Make an rdata chain containing all the data portions of all block
  // references. This includes the data for full-page images. Also append
  // the headers for the block references in the scratch buffer.
  fpw_lsn[0] = InvalidXLogRecPtr;
  for (block_id = 0; block_id < max_registered_block_id; block_id++) {
    const regbuf: registered_buffer = registered_buffer.at(registered_buffers, block_id);
    let needs_backup: boolean = false;
    let needs_data: boolean = false;
    const bkpb = XLogRecordAssemble$bkpb ??= XLogRecordBlockHeader.alloc();
    const bimg = XLogRecordAssemble$bimg ??= XLogRecordBlockImageHeader.alloc();
    const cbimg = XLogRecordBlockCompressHeader.alloc();
    let samerel: boolean = false;
    let is_compressed: boolean = false;
    let include_image: boolean = false;
    if (!regbuf.in_use) {
      continue;
    }
    // Determine if this block needs to be backed up
    if (regbuf.flags & REGBUF_FORCE_IMAGE) {
      needs_backup = true;
    } else if (regbuf.flags & REGBUF_NO_IMAGE) {
      needs_backup = false;
    } else if (!doPageWrites) {
      needs_backup = false;
    } else {
      // We assume page LSN is first data on *every* page that can be
      // passed to XLogInsert, whether it has the standard page layout
      // or not.
      const page_lsn: XLogRecPtr = PageGetLSN(regbuf.page);
      needs_backup = page_lsn <= RedoRecPtr;
      if (!needs_backup) {
        if (fpw_lsn[0] === 0 || page_lsn < fpw_lsn[0]) {
          fpw_lsn[0] = page_lsn;
        }
      }
    }
    // Determine if the buffer data needs to included
    if (regbuf.rdata_len === 0) {
      needs_data = false;
    } else if ((regbuf.flags & REGBUF_KEEP_DATA) !== 0) {
      needs_data = true;
    } else {
      needs_data = !needs_backup;
    }
    bkpb.id = block_id & 0xff;
    bkpb.fork_flags = regbuf.forkno & 0xff;
    bkpb.data_length = 0;
    if ((regbuf.flags & REGBUF_WILL_INIT) === REGBUF_WILL_INIT) {
      bkpb.fork_flags |= BKPBLOCK_WILL_INIT;
    }
    // If needs_backup is true or WAL checking is enabled for current
    // resource manager, log a full-page write for the current block.
    //
    // Do not force an image for a REGBUF_NO_CHANGE buffer.
    if (regbuf.flags & REGBUF_NO_CHANGE) {
      include_image = needs_backup;
    } else {
      include_image = needs_backup || (info & XLR_CHECK_CONSISTENCY) !== 0;
    }
    if (include_image) {
      const page: Ptr = regbuf.page;
      const compressed_len = [0];
      // The page needs to be backed up, so calculate its hole length
      // and offset.
      if (regbuf.flags & REGBUF_STANDARD) {
        // Assume we can omit data between pd_lower and pd_upper
        const lower: number = PageHeaderData.of(page).pd_lower;
        const upper: number = PageHeaderData.of(page).pd_upper;
        if (lower >= SizeOfPageHeaderData && upper > lower && upper <= BLCKSZ) {
          bimg.hole_offset = lower;
          cbimg.hole_length = upper - lower & 0xffff;
        } else {
          // No "hole" to remove
          bimg.hole_offset = 0;
          cbimg.hole_length = 0;
        }
      } else {
        // Not a standard page header, don't try to eliminate "hole"
        bimg.hole_offset = 0;
        cbimg.hole_length = 0;
      }
      // Try to compress a block image if wal_compression is enabled
      if (wal_compression !== WAL_COMPRESSION_NONE) {
        is_compressed = XLogCompressBackupBlock(page, bimg.hole_offset, cbimg.hole_length, regbuf.compressed_page, compressed_len);
      }
      // Fill in the remaining fields in the XLogRecordBlockHeader
      // struct
      bkpb.fork_flags |= BKPBLOCK_HAS_IMAGE;
      // Report a full page image constructed for the WAL record
      num_fpi[0] += 1;
      // Construct XLogRecData entries for the page content.
      rdt_datas_last.next = regbuf.bkp_rdatas[0];
      rdt_datas_last = rdt_datas_last.next;
      bimg.bimg_info = (cbimg.hole_length === 0 ? 0 : BKPIMAGE_HAS_HOLE) & 0xff;
      // If WAL consistency checking is enabled for the resource manager
      // of this WAL record, a full-page image is included in the record
      // for the block modified. During redo, the full-page is replayed
      // only if BKPIMAGE_APPLY is set.
      if (needs_backup) {
        bimg.bimg_info |= BKPIMAGE_APPLY;
      }
      if (is_compressed) {
        // The current compression is stored in the WAL record
        bimg.length = compressed_len[0];
        // Set the compression method used for this block
        switch (wal_compression >>> 0) {
          case WAL_COMPRESSION_PGLZ:
            bimg.bimg_info |= BKPIMAGE_COMPRESS_PGLZ;
            break;
          case WAL_COMPRESSION_LZ4:
            bimg.bimg_info |= BKPIMAGE_COMPRESS_LZ4;
            break;
          case WAL_COMPRESSION_ZSTD:
            bimg.bimg_info |= BKPIMAGE_COMPRESS_ZSTD;
            break;
          case WAL_COMPRESSION_NONE: // cannot happen
            break;
        }
        // no default case, so that compiler will warn
        rdt_datas_last.data = regbuf.compressed_page;
        rdt_datas_last.len = compressed_len[0];
      } else {
        bimg.length = BLCKSZ - cbimg.hole_length & 0xffff;
        if (cbimg.hole_length === 0) {
          rdt_datas_last.data = page;
          rdt_datas_last.len = BLCKSZ;
        } else {
          // must skip the hole
          rdt_datas_last.data = page;
          rdt_datas_last.len = bimg.hole_offset;
          rdt_datas_last.next = regbuf.bkp_rdatas[1];
          rdt_datas_last = rdt_datas_last.next;
          rdt_datas_last.data = page.$add(bimg.hole_offset + cbimg.hole_length);
          rdt_datas_last.len = BLCKSZ - (bimg.hole_offset + cbimg.hole_length) >>> 0;
        }
      }
      total_len += bimg.length;
      // Track the WAL full page images in bytes
      fpi_bytes[0] += bimg.length;
    }
    if (needs_data) {
      // When copying to XLogRecordBlockHeader, the length is narrowed
      // to an uint16.  Double-check that it is still correct.
      // Link the caller-supplied rdata chain for this buffer to the
      // overall list.
      bkpb.fork_flags |= BKPBLOCK_HAS_DATA;
      bkpb.data_length = regbuf.rdata_len & 0xffff;
      total_len += regbuf.rdata_len;
      rdt_datas_last.next = regbuf.rdata_first.next;
      rdt_datas_last = regbuf.rdata_tail;
    }
    if (prev_regbuf !== null && (regbuf.rlocator.relNumber === prev_regbuf.rlocator.relNumber && regbuf.rlocator.dbOid === prev_regbuf.rlocator.dbOid && regbuf.rlocator.spcOid === prev_regbuf.rlocator.spcOid)) {
      samerel = true;
      bkpb.fork_flags |= BKPBLOCK_SAME_REL;
    } else {
      samerel = false;
    }
    prev_regbuf = regbuf;
    // Ok, copy the header to the scratch buffer
    memcpy(ptrTo(scratch$, scratch), bkpb, SizeOfXLogRecordBlockHeader);
    scratch += SizeOfXLogRecordBlockHeader;
    if (include_image) {
      memcpy(ptrTo(scratch$, scratch), bimg, SizeOfXLogRecordBlockImageHeader);
      scratch += SizeOfXLogRecordBlockImageHeader;
      if (cbimg.hole_length !== 0 && is_compressed) {
        memcpy(ptrTo(scratch$, scratch), cbimg, SizeOfXLogRecordBlockCompressHeader);
        scratch += SizeOfXLogRecordBlockCompressHeader;
      }
    }
    if (!samerel) {
      memcpy(ptrTo(scratch$, scratch), regbuf.rlocator, RelFileLocator.$size);
      scratch += RelFileLocator.$size;
    }
    poke(ptrTo(scratch$, scratch), "u32", regbuf.block);
    scratch += 4;
  }
  // followed by the record's origin, if any
  if ((curinsert_flags & XLOG_INCLUDE_ORIGIN) !== 0 && replorigin_xact_state.origin !== InvalidReplOriginId) {
    scratch$.i8[scratch++] = -3;
    poke(ptrTo(scratch$, scratch), "u16", replorigin_xact_state.origin);
    scratch += 2;
  }
  // followed by toplevel XID, if not already included in previous record
  if (IsSubxactTopXidLogPending()) {
    const xid = scalarBox("u32", GetTopTransactionIdIfAny());
    // Set the flag that the top xid is included in the WAL
    topxid_included[0] = true;
    scratch$.i8[scratch++] = -4;
    poke(ptrTo(scratch$, scratch), "u32", xid[0]);
    scratch += 4;
  }
  // followed by main data, if any
  if (mainrdata_len > 0) {
    if (mainrdata_len > 255) {
      const mainrdata_len_4b = scalarBox("u32", 0);
      if (mainrdata_len > PG_UINT32_MAX) {
        throw ereport(21, $c, 952, 'XLogRecordAssemble')(errmsg_internal("too much WAL data"), errdetail_internal("Main data length is %lu bytes for a maximum of %u bytes.", mainrdata_len, 4294967295));
      }
      mainrdata_len_4b[0] = mainrdata_len >>> 0;
      scratch$.i8[scratch++] = -2;
      poke(ptrTo(scratch$, scratch), "u32", mainrdata_len_4b[0]);
      scratch += 4;
    } else {
      scratch$.i8[scratch++] = -1;
      scratch$.i8[scratch++] = toInt8(mainrdata_len & 0xff);
    }
    rdt_datas_last.next = mainrdata_first.next;
    rdt_datas_last = mainrdata_last;
    total_len += mainrdata_len;
  }
  rdt_datas_last.next = null;
  hdr_rdt.len = scratch - hdr_scratch.$o >>> 0;
  total_len += hdr_rdt.len;
  // Calculate CRC of the data
  //
  // Note that the record header isn't added into the CRC initially since we
  // don't know the prev-link yet.  Thus, the CRC will represent the CRC of
  // the whole record in the order: rdata, then backup blocks, then record
  // header.
  rdata_crc = 0xffffffff;
  rdata_crc = pg_comp_crc32c_sb8(rdata_crc, hdr_scratch.$add(24), hdr_rdt.len - 24);
  for (rdt = hdr_rdt.next; rdt !== null; rdt = rdt.next) {
    rdata_crc = pg_comp_crc32c_sb8(rdata_crc, rdt.data, rdt.len);
  }
  // Ensure that the XLogRecord is not too large.
  //
  // XLogReader machinery is only able to handle records up to a certain
  // size (ignoring machine resource limitations), so make sure that we will
  // not emit records larger than the sizes advertised to be supported.
  if (total_len > XLogRecordMaxSize) {
    throw ereport(21, $c, 998, 'XLogRecordAssemble')(errmsg_internal("oversized WAL record"), errdetail_internal("WAL record would be %lu bytes (of maximum %u bytes); rmid %u flags %u.", total_len, 1069547520, rmid, info));
  }
  // Fill in the fields in the record header. Prev-link is filled in later,
  // once we know where in the WAL the record will be inserted. The CRC does
  // not include the record header yet.
  rechdr.xl_xid = GetCurrentTransactionIdIfAny();
  rechdr.xl_tot_len = total_len >>> 0;
  rechdr.xl_info = info;
  rechdr.xl_rmid = rmid;
  rechdr.xl_prev = InvalidXLogRecPtr;
  rechdr.xl_crc = rdata_crc;
  return hdr_rdt;
}

/**
 * Create a compressed version of a backup block image.
 *
 * Returns false if compression fails (i.e., compressed result is actually
 * bigger than original). Otherwise, returns true and sets 'dlen' to
 * the length of compressed block image.
 */
export function XLogCompressBackupBlock(page: Ptr, hole_offset: number, hole_length: number, dest: any, dlen: Arr<number>): boolean {
  const orig_len: number = BLCKSZ - hole_length;
  let len: number = -1;
  let extra_bytes: number = 0;
  let source: any = null;
  if (hole_length !== 0) {
    const tmp = PGAlignedBlock.alloc();
    // must skip the hole
    memcpy(tmp.data, page, hole_offset);
    memcpy(tmp.data.$add(hole_offset), page.$add(hole_offset + hole_length), BLCKSZ - (hole_length + hole_offset));
    source = tmp.data;
    // Extra data needs to be stored in WAL record for the compressed
    // version of block image if the hole exists.
    extra_bytes = SizeOfXLogRecordBlockCompressHeader;
  } else {
    source = page;
  }
  switch (wal_compression >>> 0) {
    case WAL_COMPRESSION_PGLZ:
      len = pglz_compress(source, orig_len, toBytes(dest), PGLZ_strategy_default);
      break;
    case WAL_COMPRESSION_LZ4:
      len = LZ4_compress_default(source, toBytes(dest), orig_len, COMPRESS_BUFSIZE);
      if (len <= 0) {
        len = -1; // failure
      }
      break;
    case WAL_COMPRESSION_ZSTD:
      len = ZSTD_compress(dest, COMPRESS_BUFSIZE, source, orig_len, ZSTD_CLEVEL_DEFAULT) | 0;
      if (ZSTD_isError(len)) {
        len = -1; // failure
      }
      break;
    case WAL_COMPRESSION_NONE: // cannot happen
      break;
  }
  // no default case, so that compiler will warn
  // We recheck the actual size even if compression reports success and see
  // if the number of bytes saved by compression is larger than the length
  // of extra data needed for the compressed version of block image.
  if (len >= 0 && len + extra_bytes < orig_len) {
    dlen[0] = len & 0xffff; // successful compression
    return true;
  }
  return false;
}

/**
 * Determine whether the buffer referenced has to be backed up.
 *
 * Since we don't yet have the insert lock, fullPageWrites and runningBackups
 * (which forces full-page writes) could change later, so the result should
 * be used for optimization purposes only.
 */
export function XLogCheckBufferNeedsBackup(buffer: Buffer): boolean {
  const RedoRecPtr = [0];
  const doPageWrites = [false];
  let page: Ptr = null;
  GetFullPageWriteInfo(RedoRecPtr, doPageWrites);
  page = BufferGetPage(buffer);
  if (doPageWrites[0] && PageGetLSN(page) <= RedoRecPtr[0]) {
    return true; // buffer requires backup
  }
  return false; // buffer does not need to be backed up
}

/**
 * Write a backup block if needed when we are setting a hint. Note that
 * this may be called for a variety of page types, not just heaps.
 *
 * Callable while holding just a share-exclusive lock on the buffer
 * content. That suffices to prevent concurrent modifications of the
 * buffer. The buffer already needs to have been marked dirty by
 * MarkBufferDirtyHint().
 *
 * We only need to do something if page has not yet been full page written in
 * this checkpoint round. The LSN of the inserted wal record is returned if we
 * had to write, InvalidXLogRecPtr otherwise.
 */
export function XLogSaveBufferForHint(buffer: Buffer, buffer_std: boolean): XLogRecPtr {
  let recptr: XLogRecPtr = InvalidXLogRecPtr;
  let lsn: XLogRecPtr = 0;
  let RedoRecPtr: XLogRecPtr = 0;
  // this also verifies that we hold an appropriate lock
  // Update RedoRecPtr so that we can make the right decision. It's possible
  // that a new checkpoint will start just after GetRedoRecPtr(), but that
  // is ok, as the buffer is already dirty, ensuring that any BufferSync()
  // started after the buffer was marked dirty cannot complete without
  // flushing this buffer.  If a checkpoint started between marking the
  // buffer dirty and this check, we will emit an unnecessary WAL record (as
  // the buffer will be written out as part of the checkpoint), but the
  // window for that is not big.
  RedoRecPtr = GetRedoRecPtr();
  // We assume page LSN is first data on *every* page that can be passed to
  // XLogInsert, whether it has the standard page layout or not.
  lsn = PageGetLSN(BufferGetPage(buffer));
  if (lsn <= RedoRecPtr) {
    let flags: number = 0;
    XLogBeginInsert();
    if (buffer_std) {
      flags |= REGBUF_STANDARD;
    }
    XLogRegisterBuffer(0, buffer, flags & 0xff);
    recptr = XLogInsert(RM_XLOG_ID, XLOG_FPI_FOR_HINT);
  }
  return recptr;
}

/**
 * Write a WAL record containing a full image of a page. Caller is responsible
 * for writing the page to disk after calling this routine.
 *
 * Note: If you're using this function, you should be building pages in private
 * memory and writing them directly to smgr.  If you're using buffers, call
 * log_newpage_buffer instead.
 *
 * If the page follows the standard page layout, with a PageHeader and unused
 * space between pd_lower and pd_upper, set 'page_std' to true. That allows
 * the unused space to be left out from the WAL record, making it smaller.
 */
export function log_newpage(rlocator: RelFileLocator, forknum: ForkNumber, blkno: BlockNumber, page: Ptr, page_std: boolean): XLogRecPtr {
  let flags: number = 0;
  let recptr: XLogRecPtr = 0;
  flags = REGBUF_FORCE_IMAGE;
  if (page_std) {
    flags |= REGBUF_STANDARD;
  }
  XLogBeginInsert();
  XLogRegisterBlock(0, rlocator, forknum, blkno, page, flags & 0xff);
  recptr = XLogInsert(RM_XLOG_ID, XLOG_FPI);
  // The page may be uninitialized. If so, we can't set the LSN because that
  // would corrupt the page.
  if (!PageIsNew(page)) {
    PageSetLSN(page, recptr);
  }
  return recptr;
}

/**
 * Like log_newpage(), but allows logging multiple pages in one operation.
 * It is more efficient than calling log_newpage() for each page separately,
 * because we can write multiple pages in a single WAL record.
 */
export function log_newpages(rlocator: RelFileLocator, forknum: ForkNumber, num_pages: number, blknos: Arr<BlockNumber>, pages: Arr<Ptr>, page_std: boolean): void {
  let flags: number = 0;
  let recptr: XLogRecPtr = 0;
  let i: number = 0;
  let j: number = 0;
  flags = REGBUF_FORCE_IMAGE;
  if (page_std) {
    flags |= REGBUF_STANDARD;
  }
  // Iterate over all the pages. They are collected into batches of
  // XLR_MAX_BLOCK_ID pages, and a single WAL-record is written for each
  // batch.
  XLogEnsureRecordSpace(XLR_MAX_BLOCK_ID - 1, 0);
  i = 0;
  while (i < num_pages) {
    const batch_start: number = i;
    let nbatch: number = 0;
    XLogBeginInsert();
    nbatch = 0;
    while (nbatch < XLR_MAX_BLOCK_ID && i < num_pages) {
      XLogRegisterBlock(nbatch & 0xff, rlocator, forknum, blknos[i], pages[i], flags & 0xff);
      i++;
      nbatch++;
    }
    recptr = XLogInsert(RM_XLOG_ID, XLOG_FPI);
    for (j = batch_start; j < i; j++) {
      // The page may be uninitialized. If so, we can't set the LSN
      // because that would corrupt the page.
      if (!PageIsNew(pages[j])) {
        PageSetLSN(pages[j], recptr);
      }
    }
  }
}

/**
 * Write a WAL record containing a full image of a page.
 *
 * Caller should initialize the buffer and mark it dirty before calling this
 * function.  This function will set the page LSN.
 *
 * If the page follows the standard page layout, with a PageHeader and unused
 * space between pd_lower and pd_upper, set 'page_std' to true. That allows
 * the unused space to be left out from the WAL record, making it smaller.
 */
export function log_newpage_buffer(buffer: Buffer, page_std: boolean): XLogRecPtr {
  const page: Ptr = BufferGetPage(buffer);
  const forknum = [0];
  const blkno = [0];
  // Shared buffers should be modified in a critical section.
  const rlocator = RelFileLocator.alloc();
  BufferGetTag(buffer, rlocator, forknum, blkno);
  return log_newpage(rlocator, forknum[0], blkno[0], page, page_std);
}

/**
 * WAL-log a range of blocks in a relation.
 *
 * An image of all pages with block numbers 'startblk' <= X < 'endblk' is
 * written to the WAL. If the range is large, this is done in multiple WAL
 * records.
 *
 * If all page follows the standard page layout, with a PageHeader and unused
 * space between pd_lower and pd_upper, set 'page_std' to true. That allows
 * the unused space to be left out from the WAL records, making them smaller.
 *
 * NOTE: This function acquires exclusive-locks on the pages. Typically, this
 * is used on a newly-built relation, and the caller is holding a
 * AccessExclusiveLock on it, so no other backend can be accessing it at the
 * same time. If that's not the case, you must ensure that this does not
 * cause a deadlock through some other means.
 */
export function log_newpage_range(rel: RelationData, forknum: ForkNumber, startblk: BlockNumber, endblk: BlockNumber, page_std: boolean): void {
  let flags: number = 0;
  let blkno: BlockNumber = 0;
  flags = REGBUF_FORCE_IMAGE;
  if (page_std) {
    flags |= REGBUF_STANDARD;
  }
  // Iterate over all the pages in the range. They are collected into
  // batches of XLR_MAX_BLOCK_ID pages, and a single WAL-record is written
  // for each batch.
  XLogEnsureRecordSpace(XLR_MAX_BLOCK_ID - 1, 0);
  blkno = startblk;
  while (blkno < endblk) {
    let recptr: XLogRecPtr = 0;
    let nbufs: number = 0;
    let i: number = 0;
    CHECK_FOR_INTERRUPTS();
    // Collect a batch of blocks.
    nbufs = 0;
    const bufpack = numbers(Int32Array, 32);
    while (nbufs < XLR_MAX_BLOCK_ID && blkno < endblk) {
      const buf: Buffer = ReadBufferExtended(rel, forknum, blkno, RBM_NORMAL, null);
      LockBuffer(buf, BUFFER_LOCK_EXCLUSIVE);
      // Completely empty pages are not WAL-logged. Writing a WAL record
      // would change the LSN, and we don't want that. We want the page
      // to stay empty.
      if (!PageIsNew(BufferGetPage(buf))) {
        bufpack[nbufs++] = buf;
      } else {
        UnlockReleaseBuffer(buf);
      }
      blkno = (blkno + 1) >>> 0;
    }
    // Nothing more to do if all remaining blocks were empty.
    if (nbufs === 0) {
      break;
    }
    // Write WAL record for this batch.
    XLogBeginInsert();
    set_CritSectionCount((CritSectionCount + 1) >>> 0);
    for (i = 0; i < nbufs; i++) {
      MarkBufferDirty(bufpack[i]);
      XLogRegisterBuffer(i & 0xff, bufpack[i], flags & 0xff);
    }
    recptr = XLogInsert(RM_XLOG_ID, XLOG_FPI);
    for (i = 0; i < nbufs; i++) {
      PageSetLSN(BufferGetPage(bufpack[i]), recptr);
    }
    set_CritSectionCount((CritSectionCount - 1) >>> 0);
    for (i = 0; i < nbufs; i++) {
      UnlockReleaseBuffer(bufpack[i]);
    }
  }
}

/** Allocate working buffers needed for WAL record construction. */
export function InitXLogInsert(): void {
  // Initialize the working areas
  if (xloginsert_cxt === null) {
    xloginsert_cxt = AllocSetContextCreateInternal(TopMemoryContext, $("WAL record construction"), 0, 8192, 8388608);
  }
  if (registered_buffers === null) {
    registered_buffers = allocObjs(registered_buffer, XLR_NORMAL_MAX_BLOCK_ID + 1);
    max_registered_buffers = XLR_NORMAL_MAX_BLOCK_ID + 1;
  }
  if (rdatas === null) {
    rdatas = allocObjs(XLogRecData, XLR_NORMAL_RDATAS);
    max_rdatas = XLR_NORMAL_RDATAS;
  }
  // Allocate a buffer to hold the header information for a WAL record.
  if (hdr_scratch === null) {
    hdr_scratch = MemoryContextAllocZero(xloginsert_cxt, HEADER_SCRATCH_SIZE);
  }
  // Extra initialization for wal_debug
}
