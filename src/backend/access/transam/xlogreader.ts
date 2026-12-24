// xlogreader.c
//   Generic XLog reading facility
//
// Portions Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/access/transam/xlogreader.c
//
// NOTES
//   See xlogreader.h for more notes on this facility.
//
//   This file is compiled as both front-end and backend code, so it
//   may not use ereport, server-defined static variables, etc.
import { TransamVariables } from './varsup.ts';
import { track_wal_io_timing } from './xlog.ts';
import { pgstat_count_io_op_time, pgstat_prepare_io_time } from '../../utils/activity/pgstat_io.ts';
import { pglz_decompress } from '../../../common/pg_lzcompress.ts';
import { RM_XLOG_ID } from '../../../include/access/rmgr.ts';
import { RmgrIdIsBuiltin, RmgrIdIsCustom } from '../../../include/access/rmgr.inline.ts';
import { FullTransactionId, InvalidTransactionId } from '../../../include/access/transam.ts';
import { FullTransactionIdFromAllowableAt } from '../../../include/access/transam.inline.ts';
import { SizeOfXLogShortPHD, XLOG_PAGE_MAGIC, XLP_ALL_FLAGS, XLP_FIRST_IS_CONTRECORD, XLP_FIRST_IS_OVERWRITE_CONTRECORD, XLP_LONG_HEADER, XLogLongPageHeaderData, XLogPageHeaderData } from '../../../include/access/xlog_internal.ts';
import { XLogFileName } from '../../../include/access/xlog_internal.inline.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { DecodedBkpBlock, DecodedXLogRecord, XLREAD_FAIL, XLREAD_SUCCESS, XLREAD_WOULDBLOCK, XLogReaderRoutine, XLogReaderState } from '../../../include/access/xlogreader.ts';
import { XLogReaderHasQueuedRecordOrError } from '../../../include/access/xlogreader.inline.ts';
import { BKPBLOCK_FORK_MASK, BKPBLOCK_HAS_DATA, BKPBLOCK_HAS_IMAGE, BKPBLOCK_SAME_REL, BKPIMAGE_APPLY, BKPIMAGE_COMPRESS_LZ4, BKPIMAGE_COMPRESS_PGLZ, BKPIMAGE_COMPRESS_ZSTD, BKPIMAGE_HAS_HOLE, SizeOfXLogRecord, XLR_BLOCK_ID_DATA_LONG, XLR_BLOCK_ID_DATA_SHORT, XLR_BLOCK_ID_ORIGIN, XLR_BLOCK_ID_TOPLEVEL_XID, XLR_INFO_MASK, XLR_MAX_BLOCK_ID, XLogRecord } from '../../../include/access/xlogrecord.ts';
import { PGAlignedBlock } from '../../../include/c.ts';
import { XLOG_SWITCH } from '../../../include/catalog/pg_control.ts';
import { BLCKSZ, MAXIMUM_ALIGNOF, XLOG_BLCKSZ } from '../../../include/pg_config.ts';
import { MAXPGPATH } from '../../../include/pg_config_manual.ts';
import { IOCONTEXT_NORMAL, IOOBJECT_WAL, IOOP_READ } from '../../../include/pgstat.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { InvalidReplOriginId } from '../../../include/replication/origin.ts';
import { InvalidBuffer } from '../../../include/storage/buf.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { MCXT_ALLOC_NO_OOM } from '../../../include/utils/palloc.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_WAL_READ } from '../../../include/utils/wait_event_types.ts';
import { Arr, Layout, Mem, Ptr, Struct, VaList, addrOf, alignDown, alignPtr, allocSome, and64, asObj, assignAs, byteBox, elemAt, fieldRef, memOf, memcpy, memset, newBytes, offOf, peek, ptrTo, rawOf, samePtr, scalarBox, setPlain, shr64, sizeof, toBytes } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pread } from '../../../runtime/io.ts';
import { errno, set_errno } from '../../../runtime/libc.ts';
import { LZ4_decompress_safe } from '../../../runtime/lz4.ts';
import { palloc, palloc_extended, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_vsnprintf } from '../../../runtime/printf.ts';
import { pg_comp_crc32c_sb8 } from '../../../runtime/sums.ts';
import { ZSTD_decompress, ZSTD_isError } from '../../../runtime/zstd.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../../include/access/xlogdefs.ts';
import type { WALOpenSegment, WALReadError, WALSegmentContext, XLogPageReadResult } from '../../../include/access/xlogreader.ts';
import type { ForkNumber } from '../../../include/common/relpath.ts';
import type { pg_crc32c } from '../../../include/port/pg_crc32c.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { Buffer } from '../../../include/storage/buf.ts';

export const MAX_ERRORMSG_LEN = 1000;
export const DEFAULT_DECODE_BUFFER_SIZE = 65536;

/** For error reports. */
const $c = 'xlogreader.c';

// size of the buffer allocated for error message.

// Default size; large enough that typical users of XLogReader won't often need
// to use the 'oversized' memory allocation code path.

/**
 * Construct a string in state->errormsg_buf explaining what's wrong with
 * the current record being read.
 */
export function report_invalid_record(state_: XLogReaderState, fmt: Ptr | string, ...$args: any[]): void {
  let args: VaList = null;
  fmt = fmt;
  args = new VaList($args);
  pg_vsnprintf(state_.errormsg_buf, MAX_ERRORMSG_LEN, fmt, args);
  void 0;
  state_.errormsg_deferred = true;
}

/**
 * Set the size of the decoding buffer.  A pointer to a caller supplied memory
 * region may also be passed in, in which case non-oversized records will be
 * decoded there.
 */
export function XLogReaderSetDecodeBuffer(state_: XLogReaderState, buffer: any, size: number): void {
  state_.decode_buffer = toBytes(buffer);
  state_.decode_buffer_size = size;
  state_.decode_buffer_tail = toBytes(buffer);
  state_.decode_buffer_head = toBytes(buffer);
}

/**
 * Allocate and initialize a new XLogReader.
 *
 * Returns NULL if the xlogreader couldn't be allocated.
 */
export function XLogReaderAllocate(wal_segment_size: number, waldir: Ptr, routine: XLogReaderRoutine, private_data: any): XLogReaderState {
  let state_: XLogReaderState = null;
  state_ = new XLogReaderState();
  if (state_ === null) {
    return null;
  }
  // initialize caller-provided support functions
  assignAs(XLogReaderRoutine, state_, routine);
  // Permanently allocate readBuf.  We do it this way, rather than just
  // making a static array, for two reasons: (1) no need to waste the
  // storage in most instantiations of the backend; (2) a static char array
  // isn't guaranteed to have any particular alignment, whereas
  // palloc_extended() will provide MAXALIGN'd storage.
  state_.readBuf = palloc_extended(XLOG_BLCKSZ, MCXT_ALLOC_NO_OOM);
  if (state_.readBuf === null) {
    pfree(state_);
    return null;
  }
  // Initialize segment info.
  WALOpenSegmentInit(state_.seg, state_.segcxt, wal_segment_size, waldir);
  // system_identifier initialized to zeroes above
  state_.private_data = private_data;
  // ReadRecPtr, EndRecPtr and readLen initialized to zeroes above
  state_.errormsg_buf = palloc_extended(MAX_ERRORMSG_LEN + 1, MCXT_ALLOC_NO_OOM);
  if (state_.errormsg_buf === null) {
    pfree(state_.readBuf);
    pfree(state_);
    return null;
  }
  state_.errormsg_buf.$put(0, 0 /* \x0 */);
  // Allocate an initial readRecordBuf of minimal size, which can later be
  // enlarged if necessary.
  allocate_recordbuf(state_, 0);
  return state_;
}

export function XLogReaderFree(state_: XLogReaderState): void {
  if (state_.seg.ws_file !== -1) {
    state_.segment_close(state_);
  }
  // Release queued records before freeing the decode buffer
  ResetDecoder(state_);
  if (state_.decode_buffer !== null && state_.free_decode_buffer) {
    pfree(state_.decode_buffer);
  }
  pfree(state_.errormsg_buf);
  if (state_.readRecordBuf) {
    pfree(state_.readRecordBuf);
  }
  pfree(state_.readBuf);
  pfree(state_);
}

/**
 * Allocate readRecordBuf to fit a record of at least the given length.
 *
 * readRecordBufSize is set to the new buffer size.
 *
 * To avoid useless small increases, round its size to a multiple of
 * XLOG_BLCKSZ, and make sure it's at least 5*Max(BLCKSZ, XLOG_BLCKSZ) to start
 * with.  (That is enough for all "normal" records, but very large commit or
 * abort records might need more space.)
 *
 * Note: This routine should *never* be called for xl_tot_len until the header
 * of the record has been fully validated.
 */
export function allocate_recordbuf(state_: XLogReaderState, reclength: number): void {
  let newSize: number = reclength;
  newSize = (newSize + ((XLOG_BLCKSZ - newSize % XLOG_BLCKSZ) >>> 0)) >>> 0;
  newSize = newSize > 40960 ? newSize : 40960;
  if (state_.readRecordBuf) {
    pfree(state_.readRecordBuf);
  }
  state_.readRecordBuf = palloc(newSize);
  state_.readRecordBufSize = newSize;
}

/** Initialize the passed segment structs. */
export function WALOpenSegmentInit(seg: WALOpenSegment, segcxt: WALSegmentContext, segsize: number, waldir: Ptr): void {
  seg.ws_file = -1;
  seg.ws_segno = 0;
  seg.ws_tli = 0;
  segcxt.ws_segsize = segsize;
  if (waldir) {
    pg_snprintf(segcxt.ws_dir, MAXPGPATH, "%s", waldir);
  }
}

/**
 * Begin reading WAL at 'RecPtr'.
 *
 * 'RecPtr' should point to the beginning of a valid WAL record.  Pointing at
 * the beginning of a page is also OK, if there is a new record right after
 * the page header, i.e. not a continuation.
 *
 * This does not make any attempt to read the WAL yet, and hence cannot fail.
 * If the starting address is not correct, the first call to XLogReadRecord()
 * will error out.
 */
export function XLogBeginRead(state_: XLogReaderState, RecPtr: XLogRecPtr): void {
  ResetDecoder(state_);
  // Begin at the passed-in record pointer.
  state_.EndRecPtr = RecPtr;
  state_.NextRecPtr = RecPtr;
  state_.ReadRecPtr = InvalidXLogRecPtr;
  state_.DecodeRecPtr = InvalidXLogRecPtr;
}

/**
 * Release the last record that was returned by XLogNextRecord(), if any, to
 * free up space.  Returns the LSN past the end of the record.
 */
export function XLogReleasePreviousRecord(state_: XLogReaderState): XLogRecPtr {
  let record: DecodedXLogRecord = null;
  let next_lsn: XLogRecPtr = 0;
  if (state_.record === null) {
    return InvalidXLogRecPtr;
  }
  // Remove it from the decoded record queue.  It must be the oldest item
  // decoded, decode_queue_head.
  record = state_.record;
  next_lsn = record.next_lsn;
  state_.record = null;
  state_.decode_queue_head = record.next;
  // It might also be the newest item decoded, decode_queue_tail.
  if (state_.decode_queue_tail === record) {
    state_.decode_queue_tail = null;
  }
  // Release the space.
  if (record.oversized) {
    // It's not in the decode buffer, so free it to release space.
    dropRecord(state_, record);
  } else {
    // It must be the head (oldest) record in the decode buffer.
    // We need to update head to point to the next record that is in the
    // decode buffer, if any, being careful to skip oversized ones
    // (they're not in the decode buffer).
    record = record.next;
    while (record !== null && record.oversized) {
      record = record.next;
    }
    if (record) {
      // Adjust head to release space up to the next record.
      state_.decode_buffer_head = rawOf(record);
    } else {
      // Otherwise we might as well just reset head and tail to the
      // start of the buffer space, because we're empty.  This means
      // we'll keep overwriting the same piece of memory if we're not
      // doing any prefetching.
      state_.decode_buffer_head = state_.decode_buffer;
      state_.decode_buffer_tail = state_.decode_buffer;
    }
  }
  return next_lsn;
}

/**
 * Attempt to read an XLOG record.
 *
 * XLogBeginRead() or XLogFindNextRecord() and then XLogReadAhead() must be
 * called before the first call to XLogNextRecord().  This functions returns
 * records and errors that were put into an internal queue by XLogReadAhead().
 *
 * On success, a record is returned.
 *
 * The returned record (or *errormsg) points to an internal buffer that's
 * valid until the next call to XLogNextRecord.
 */
export function XLogNextRecord(state_: XLogReaderState, errormsg: Arr<Ptr>): DecodedXLogRecord {
  // Release the last record returned by XLogNextRecord().
  XLogReleasePreviousRecord(state_);
  if (state_.decode_queue_head === null) {
    errormsg[0] = null;
    if (state_.errormsg_deferred) {
      if (state_.errormsg_buf.$i8(0) !== 0 /* \x0 */) {
        errormsg[0] = state_.errormsg_buf;
      }
      state_.errormsg_deferred = false;
    }
    // state->EndRecPtr is expected to have been set by the last call to
    // XLogBeginRead() or XLogNextRecord(), and is the location of the
    // error.
    return null;
  }
  // Record this as the most recent record returned, so that we'll release
  // it next time.  This also exposes it to the traditional
  // XLogRecXXX(xlogreader) macros, which work with the decoder rather than
  // the record for historical reasons.
  state_.record = state_.decode_queue_head;
  // Update the pointers to the beginning and one-past-the-end of this
  // record, again for the benefit of historical code that expected the
  // decoder to track this rather than accessing these fields of the record
  // itself.
  state_.ReadRecPtr = state_.record.lsn;
  state_.EndRecPtr = state_.record.next_lsn;
  errormsg[0] = null;
  return state_.record;
}

/**
 * Attempt to read an XLOG record.
 *
 * XLogBeginRead() or XLogFindNextRecord() must be called before the first call
 * to XLogReadRecord().
 *
 * If the page_read callback fails to read the requested data, NULL is
 * returned.  The callback is expected to have reported the error; errormsg
 * is set to NULL.
 *
 * If the reading fails for some other reason, NULL is also returned, and
 * *errormsg is set to a string with details of the failure.
 *
 * The returned pointer (or *errormsg) points to an internal buffer that's
 * valid until the next call to XLogReadRecord.
 */
export function XLogReadRecord(state_: XLogReaderState, errormsg: Arr<Ptr>): XLogRecord {
  let decoded: DecodedXLogRecord = null;
  // Release last returned record, if there is one.  We need to do this so
  // that we can check for empty decode queue accurately.
  XLogReleasePreviousRecord(state_);
  // Call XLogReadAhead() in blocking mode to make sure there is something
  // in the queue, though we don't use the result.
  if (!XLogReaderHasQueuedRecordOrError(state_)) {
    XLogReadAhead(state_, false); // nonblocking
  }
  // Consume the head record or error.
  decoded = XLogNextRecord(state_, errormsg);
  if (decoded) {
    // This function returns a pointer to the record's header, not the
    // actual decoded record.  The caller will access the decoded record
    // through the XLogRecGetXXX() macros, which reach the decoded
    // recorded as xlogreader->record.
    return decoded.header;
  }
  return null;
}

/**
 * Allocate space for a decoded record.  The only member of the returned
 * object that is initialized is the 'oversized' flag, indicating that the
 * decoded record wouldn't fit in the decode buffer and must eventually be
 * freed explicitly.
 *
 * The caller is responsible for adjusting decode_buffer_tail with the real
 * size after successfully decoding a record into this space.  This way, if
 * decoding fails, then there is nothing to undo unless the 'oversized' flag
 * was set and pfree() must be called.
 *
 * Return NULL if there is no space in the decode buffer and allow_oversized
 * is false, or if memory allocation fails for an oversized buffer.
 */
export function XLogReadRecordAlloc(state_: XLogReaderState, xl_tot_len: number, allow_oversized: boolean): DecodedXLogRecord {
  const required_space: number = DecodeXLogRecordRequiredSpace(xl_tot_len), state = state_ as any;
  state_.decode_buffer_size ||= DEFAULT_DECODE_BUFFER_SIZE;
  state.$queued ??= 0;
  if (!allow_oversized && state.$queued + required_space > state_.decode_buffer_size) {
    return null;
  }
  state.$queued += required_space;
  const decoded: DecodedXLogRecord = new DecodedXLogRecord();
  decoded.$rawSize = required_space;
  decoded.blocks = [];
  decoded.oversized = true;
  return decoded;
}
/** Forget a decoded record and give its room back. */
function dropRecord(state_: XLogReaderState, record: DecodedXLogRecord): void {
  (state_ as any).$queued -= record.$rawSize;
}

export function XLogDecodeNextRecord(state_: XLogReaderState, nonblocking: boolean): XLogPageReadResult {
  let $tmp: Ptr;
  let RecPtr: XLogRecPtr = 0;
  let record: XLogRecord = null;
  let targetPagePtr: XLogRecPtr = 0;
  let randAccess: boolean = false;
  let len: number = 0;
  let total_len: number = 0;
  let targetRecOff: number = 0;
  let pageHeaderSize: number = 0;
  let assembled: boolean = false;
  let gotheader: boolean = false;
  let readOff: number = 0;
  let decoded: DecodedXLogRecord = null;
  let errormsg = [null] as Arr<Ptr>;
  // not used
  // randAccess indicates whether to verify the previous-record pointer of
  // the record we're reading.  We only do this if we're reading
  // sequentially, which is what we initially assume.
  randAccess = false;
  // reset error state
  state_.errormsg_buf.$put(0, 0 /* \x0 */);
  decoded = null;
  state_.abortedRecPtr = InvalidXLogRecPtr;
  state_.missingContrecPtr = InvalidXLogRecPtr;
  RecPtr = state_.NextRecPtr;
  if (state_.DecodeRecPtr !== 0) {
    // read the record after the one we just read
    // NextRecPtr is pointing to end+1 of the previous WAL record.  If
    // we're at a page boundary, no more records can fit on the current
    // page. We must skip over the page header, but we can't do that until
    // we've read in the page, since the header size is variable.
  } else {
    // Caller supplied a position to start at.
    //
    // In this case, NextRecPtr should already be pointing either to a
    // valid record starting position or alternatively to the beginning of
    // a page. See the header comments for XLogBeginRead.
    randAccess = true;
  }
  restart$again: for (;;) {
    err: {
      state_.nonblocking = nonblocking;
      state_.currRecPtr = RecPtr;
      assembled = false;
      targetPagePtr = RecPtr - RecPtr % XLOG_BLCKSZ;
      targetRecOff = RecPtr % XLOG_BLCKSZ >>> 0;
      // Read the page containing the record into state->readBuf. Request enough
      // byte to cover the whole record header, or at least the part of it that
      // fits on the same page.
      readOff = ReadPageInternal(state_, targetPagePtr, (targetRecOff + 24 < 8192 ? targetRecOff + 24 : 8192) | 0);
      if (readOff === XLREAD_WOULDBLOCK) {
        return 4294967294;
      } else if (readOff < 0) {
        break err;
      }
      // ReadPageInternal always returns at least the page header, so we can
      // examine it now.
      pageHeaderSize = (XLogPageHeaderData.of(state_.readBuf).xlp_info & 0x2 ? 40 : 24) >>> 0;
      if (targetRecOff === 0) {
        // At page start, so skip over page header.
        RecPtr += pageHeaderSize;
        targetRecOff = pageHeaderSize;
      } else if (targetRecOff < pageHeaderSize) {
        report_invalid_record(state_, "invalid record offset at %X/%08X: expected at least %u, got %u", shr64(RecPtr, 32) >>> 0, RecPtr >>> 0, pageHeaderSize, targetRecOff);
        break err;
      }
      if ((XLogPageHeaderData.of(state_.readBuf).xlp_info & XLP_FIRST_IS_CONTRECORD) !== 0 && targetRecOff === pageHeaderSize) {
        report_invalid_record(state_, "contrecord is requested by %X/%08X", shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
        break err;
      }
      // ReadPageInternal has verified the page header
      // Read the record length.
      //
      // NB: Even though we use an XLogRecord pointer here, the whole record
      // header might not fit on this page. xl_tot_len is the first field of the
      // struct, so it must be on this page (the records are MAXALIGNed), but we
      // cannot access any other fields until we've verified that we got the
      // whole header.
      record = XLogRecord.from(state_.readBuf, RecPtr % XLOG_BLCKSZ);
      total_len = record.xl_tot_len;
      // If the whole record header is on this page, validate it immediately.
      // Otherwise do just a basic sanity check on xl_tot_len, and validate the
      // rest of the header after reading it from the next page.  The xl_tot_len
      // check is necessary here to ensure that we enter the "Need to reassemble
      // record" code path below; otherwise we might fail to apply
      // ValidXLogRecordHeader at all.
      if (targetRecOff <= XLOG_BLCKSZ - SizeOfXLogRecord) {
        if (!ValidXLogRecordHeader(state_, RecPtr, state_.DecodeRecPtr, record, randAccess)) {
          break err;
        }
        gotheader = true;
      } else {
        // There may be no next page if it's too small.
        if (total_len < SizeOfXLogRecord) {
          report_invalid_record(state_, "invalid record length at %X/%08X: expected at least %u, got %u", shr64(RecPtr, 32) >>> 0, RecPtr >>> 0, SizeOfXLogRecord, total_len);
          break err;
        }
        // We'll validate the header once we have the next page.
        gotheader = false;
      }
      // Try to find space to decode this record, if we can do so without
      // calling palloc.  If we can't, we'll try again below after we've
      // validated that total_len isn't garbage bytes from a recycled WAL page.
      decoded = XLogReadRecordAlloc(state_, total_len, false); // allow_oversized
      if (decoded === null && nonblocking) {
        // There is no space in the circular decode buffer, and the caller is
        // only reading ahead.  The caller should consume existing records to
        // make space.
        return 4294967294;
      }
      len = XLOG_BLCKSZ - RecPtr % XLOG_BLCKSZ >>> 0;
      if (total_len > len) {
        // Need to reassemble record
        let contdata: Ptr = null;
        let pageHeader: XLogPageHeaderData = null;
        let buffer$: Mem = null, buffer = 0;
        let gotlen: number = 0;
        assembled = true;
        // We always have space for a couple of pages, enough to validate a
        // boundary-spanning record header.
        // Copy the first fragment of the record from the first page.
        memcpy(state_.readRecordBuf, state_.readBuf.$add(RecPtr % XLOG_BLCKSZ), len);
        buffer$ = memOf($tmp = state_.readRecordBuf.$add(len)), buffer = offOf($tmp);
        gotlen = len;
        do {
          // Calculate pointer to beginning of next page
          targetPagePtr += 8192;
          // Read the page header before processing the record data, so we
          // can handle the case where the previous record ended as being a
          // partial one.
          readOff = ReadPageInternal(state_, targetPagePtr, SizeOfXLogShortPHD);
          if (readOff === XLREAD_WOULDBLOCK) {
            return 4294967294;
          } else if (readOff < 0) {
            break err;
          }
          pageHeader = XLogPageHeaderData.of(state_.readBuf);
          // If we were expecting a continuation record and got an
          // "overwrite contrecord" flag, that means the continuation record
          // was overwritten with a different record.  Restart the read by
          // assuming the address to read is the location where we found
          // this flag; but keep track of the LSN of the record we were
          // reading, for later verification.
          if (pageHeader.xlp_info & XLP_FIRST_IS_OVERWRITE_CONTRECORD) {
            state_.overwrittenRecPtr = RecPtr;
            RecPtr = targetPagePtr;
            continue restart$again;
          }
          // Check that the continuation on next page looks valid
          if ((pageHeader.xlp_info & XLP_FIRST_IS_CONTRECORD) === 0) {
            report_invalid_record(state_, "there is no contrecord flag at %X/%08X", shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
            break err;
          }
          // Cross-check that xlp_rem_len agrees with how much of the record
          // we expect there to be left.
          if (pageHeader.xlp_rem_len === 0 || total_len !== (pageHeader.xlp_rem_len + gotlen) >>> 0) {
            report_invalid_record(state_, "invalid contrecord length %u (expected %lld) at %X/%08X", pageHeader.xlp_rem_len, total_len - gotlen, shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
            break err;
          }
          // Wait for the next page to become available
          readOff = ReadPageInternal(state_, targetPagePtr, (((total_len - gotlen) >>> 0) + 24 < 8192 ? ((total_len - gotlen) >>> 0) + 24 : 8192) | 0);
          if (readOff === XLREAD_WOULDBLOCK) {
            return 4294967294;
          } else if (readOff < 0) {
            break err;
          }
          // Append the continuation from this page to the buffer
          pageHeaderSize = (pageHeader.xlp_info & 0x2 ? 40 : 24) >>> 0;
          if (readOff >>> 0 < pageHeaderSize) {
            readOff = ReadPageInternal(state_, targetPagePtr, pageHeaderSize | 0);
          }
          contdata = state_.readBuf.$add(pageHeaderSize);
          len = (XLOG_BLCKSZ - pageHeaderSize) >>> 0;
          if (pageHeader.xlp_rem_len < len) {
            len = pageHeader.xlp_rem_len;
          }
          if (readOff >>> 0 < (pageHeaderSize + len) >>> 0) {
            readOff = ReadPageInternal(state_, targetPagePtr, (pageHeaderSize + len) >>> 0 | 0);
          }
          memcpy(ptrTo(buffer$, buffer), contdata, len);
          buffer += len;
          gotlen = (gotlen + len) >>> 0;
          // If we just reassembled the record header, validate it.
          if (!gotheader) {
            record = XLogRecord.of(state_.readRecordBuf);
            if (!ValidXLogRecordHeader(state_, RecPtr, state_.DecodeRecPtr, record, randAccess)) {
              break err;
            }
            gotheader = true;
          }
          // We might need a bigger buffer.  We have validated the record
          // header, in the case that it split over a page boundary.  We've
          // also cross-checked total_len against xlp_rem_len on the second
          // page, and verified xlp_pageaddr on both.
          if (total_len > state_.readRecordBufSize) {
            // Save and restore the data we already had.  It can't be more
            // than two pages.
            const save_copy = newBytes(16384);
            memcpy(save_copy, state_.readRecordBuf, gotlen);
            allocate_recordbuf(state_, total_len);
            memcpy(state_.readRecordBuf, save_copy, gotlen);
            buffer$ = memOf($tmp = state_.readRecordBuf.$add(gotlen)), buffer = offOf($tmp);
          }
        } while (gotlen < total_len);
        record = XLogRecord.of(state_.readRecordBuf);
        if (!ValidXLogRecord(state_, record, RecPtr)) {
          break err;
        }
        pageHeaderSize = (XLogPageHeaderData.of(state_.readBuf).xlp_info & 0x2 ? 40 : 24) >>> 0;
        state_.DecodeRecPtr = RecPtr;
        state_.NextRecPtr = targetPagePtr + pageHeaderSize + alignDown(pageHeader.xlp_rem_len + 7, 8);
      } else {
        // Wait for the record data to become available
        readOff = ReadPageInternal(state_, targetPagePtr, ((targetRecOff + total_len) >>> 0 < 8192 ? (targetRecOff + total_len) >>> 0 : 8192) | 0);
        if (readOff === XLREAD_WOULDBLOCK) {
          return 4294967294;
        } else if (readOff < 0) {
          break err;
        }
        // Record does not cross a page boundary
        if (!ValidXLogRecord(state_, record, RecPtr)) {
          break err;
        }
        state_.NextRecPtr = RecPtr + alignDown(total_len + 7, 8);
        state_.DecodeRecPtr = RecPtr;
      }
      // Special processing if it's an XLOG SWITCH record
      if (record.xl_rmid === RM_XLOG_ID && (record.xl_info & ~XLR_INFO_MASK) === XLOG_SWITCH) {
        // Pretend it extends to end of segment
        state_.NextRecPtr += state_.segcxt.ws_segsize - 1;
        state_.NextRecPtr -= and64(state_.NextRecPtr, state_.segcxt.ws_segsize - 1);
      }
      // If we got here without a DecodedXLogRecord, it means we needed to
      // validate total_len before trusting it, but by now we've done that.
      if (decoded === null) {
        decoded = XLogReadRecordAlloc(state_, total_len, true); // allow_oversized
        // allocation should always happen under allow_oversized
      }
      if (DecodeXLogRecord(state_, decoded, record, RecPtr, errormsg)) {
        // Record the location of the next record.
        decoded.next_lsn = state_.NextRecPtr;
        // If it's in the decode buffer, mark the decode buffer space as
        // occupied.
        if (!decoded.oversized) {
          // The new decode buffer head must be MAXALIGNed.
          if (samePtr(rawOf(decoded), state_.decode_buffer)) {
            state_.decode_buffer_tail = state_.decode_buffer.$add(decoded.size);
          } else {
            state_.decode_buffer_tail = state_.decode_buffer_tail.$add(decoded.size);
          }
        }
        // Insert it into the queue of decoded records.
        if (state_.decode_queue_tail) {
          state_.decode_queue_tail.next = decoded;
        }
        state_.decode_queue_tail = decoded;
        if (state_.decode_queue_head === null) {
          state_.decode_queue_head = decoded;
        }
        return XLREAD_SUCCESS;
      }
    }
    break;
  }
  if (assembled) {
    // We get here when a record that spans multiple pages needs to be
    // assembled, but something went wrong -- perhaps a contrecord piece
    // was lost.  If caller is WAL replay, it will know where the aborted
    // record was and where to direct followup WAL to be written, marking
    // the next piece with XLP_FIRST_IS_OVERWRITE_CONTRECORD, which will
    // in turn signal downstream WAL consumers that the broken WAL record
    // is to be ignored.
    state_.abortedRecPtr = RecPtr;
    state_.missingContrecPtr = targetPagePtr;
    // If we got here without reporting an error, make sure an error is
    // queued so that XLogPrefetcherReadRecord() doesn't bring us back a
    // second time and clobber the above state.
    state_.errormsg_deferred = true;
  }
  if (decoded !== null && decoded.oversized) {
    dropRecord(state_, decoded);
  }
  // Invalidate the read state. We might read from a different source after
  // failure.
  XLogReaderInvalReadState(state_);
  // If an error was written to errormsg_buf, it'll be returned to the
  // caller of XLogReadRecord() after all successfully decoded records from
  // the read queue.
  return 4294967295;
}

/**
 * Try to decode the next available record, and return it.  The record will
 * also be returned to XLogNextRecord(), which must be called to 'consume'
 * each record.
 *
 * If nonblocking is true, may return NULL due to lack of data or WAL decoding
 * space.
 */
export function XLogReadAhead(state_: XLogReaderState, nonblocking: boolean): DecodedXLogRecord {
  let result: XLogPageReadResult = 0;
  if (state_.errormsg_deferred) {
    return null;
  }
  result = XLogDecodeNextRecord(state_, nonblocking);
  if ((result | 0) === XLREAD_SUCCESS) {
    return state_.decode_queue_tail;
  }
  return null;
}

/**
 * Read a single xlog page including at least [pageptr, reqLen] of valid data
 * via the page_read() callback.
 *
 * Returns XLREAD_FAIL if the required page cannot be read for some
 * reason; errormsg_buf is set in that case (unless the error occurs in the
 * page_read callback).
 *
 * Returns XLREAD_WOULDBLOCK if the requested data can't be read without
 * waiting.  This can be returned only if the installed page_read callback
 * respects the state->nonblocking flag, and cannot read the requested data
 * immediately.
 *
 * We fetch the page from a reader-local cache if we know we have the required
 * data and if there hasn't been any error since caching the data.
 */
export function ReadPageInternal(state_: XLogReaderState, pageptr: XLogRecPtr, reqLen: number): number {
  let readLen: number = 0;
  let targetPageOff: number = 0;
  let targetSegNo: XLogSegNo = 0;
  let hdr: XLogPageHeaderData = null;
  err: {
    targetSegNo = Math.trunc(pageptr / state_.segcxt.ws_segsize);
    targetPageOff = and64(pageptr, state_.segcxt.ws_segsize - 1) >>> 0;
    // check whether we have all the requested data already
    if (targetSegNo === state_.seg.ws_segno && targetPageOff === state_.segoff && reqLen >>> 0 <= state_.readLen) {
      return state_.readLen | 0;
    }
    // Invalidate contents of internal buffer before read attempt.  Just set
    // the length to 0, rather than a full XLogReaderInvalReadState(), so we
    // don't forget the segment we last successfully read.
    state_.readLen = 0;
    // Data is not in our buffer.
    //
    // Every time we actually read the segment, even if we looked at parts of
    // it before, we need to do verification as the page_read callback might
    // now be rereading data from a different source.
    //
    // Whenever switching to a new WAL segment, we read the first page of the
    // file and validate its header, even if that's not where the target
    // record is.  This is so that we can check the additional identification
    // info that is present in the first page's "long" header.
    if (targetSegNo !== state_.seg.ws_segno && targetPageOff !== 0) {
      const targetSegmentPtr: XLogRecPtr = pageptr - targetPageOff;
      readLen = state_.page_read(state_, targetSegmentPtr, XLOG_BLCKSZ, state_.currRecPtr, state_.readBuf);
      if (readLen === XLREAD_WOULDBLOCK) {
        return XLREAD_WOULDBLOCK;
      } else if (readLen < 0) {
        break err;
      }
      // we can be sure to have enough WAL available, we scrolled back
      if (!XLogReaderValidatePageHeader(state_, targetSegmentPtr, state_.readBuf)) {
        break err;
      }
    }
    // First, read the requested data length, but at least a short page header
    // so that we can validate it.
    readLen = state_.page_read(state_, pageptr, (reqLen > 24 ? reqLen : 24) | 0, state_.currRecPtr, state_.readBuf);
    if (readLen === XLREAD_WOULDBLOCK) {
      return XLREAD_WOULDBLOCK;
    } else if (readLen < 0) {
      break err;
    }
    // Do we have enough data to check the header length?
    if (readLen <= SizeOfXLogShortPHD) {
      break err;
    }
    hdr = XLogPageHeaderData.of(state_.readBuf);
    // still not enough
    if (readLen < (hdr.xlp_info & 0x2 ? 40 : 24)) {
      readLen = state_.page_read(state_, pageptr, (hdr.xlp_info & 0x2 ? 40 : 24) | 0, state_.currRecPtr, state_.readBuf);
      if (readLen === XLREAD_WOULDBLOCK) {
        return XLREAD_WOULDBLOCK;
      } else if (readLen < 0) {
        break err;
      }
    }
    // Now that we know we have the full header, validate it.
    if (!XLogReaderValidatePageHeader(state_, pageptr, hdr)) {
      break err;
    }
    // update read state information
    state_.seg.ws_segno = targetSegNo;
    state_.segoff = targetPageOff;
    state_.readLen = readLen >>> 0;
    return readLen;
  }
  XLogReaderInvalReadState(state_);
  return XLREAD_FAIL;
}

/** Invalidate the xlogreader's read state to force a re-read. */
export function XLogReaderInvalReadState(state_: XLogReaderState): void {
  state_.seg.ws_segno = 0;
  state_.segoff = 0;
  state_.readLen = 0;
}

/**
 * Validate an XLOG record header.
 *
 * This is just a convenience subroutine to avoid duplicated code in
 * XLogReadRecord.  It's not intended for use from anywhere else.
 */
export function ValidXLogRecordHeader(state_: XLogReaderState, RecPtr: XLogRecPtr, PrevRecPtr: XLogRecPtr, record: XLogRecord, randAccess: boolean): boolean {
  if (record.xl_tot_len < SizeOfXLogRecord) {
    report_invalid_record(state_, "invalid record length at %X/%08X: expected at least %u, got %u", shr64(RecPtr, 32) >>> 0, RecPtr >>> 0, SizeOfXLogRecord, record.xl_tot_len);
    return false;
  }
  if (!(RmgrIdIsBuiltin(record.xl_rmid) || RmgrIdIsCustom(record.xl_rmid))) {
    report_invalid_record(state_, "invalid resource manager ID %u at %X/%08X", record.xl_rmid, shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
    return false;
  }
  if (randAccess) {
    // We can't exactly verify the prev-link, but surely it should be less
    // than the record's own address.
    if (!(record.xl_prev < RecPtr)) {
      report_invalid_record(state_, "record with incorrect prev-link %X/%08X at %X/%08X", shr64(record.xl_prev, 32) >>> 0, record.xl_prev >>> 0, shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
      return false;
    }
  } else {
    // Record's prev-link should exactly match our previous location. This
    // check guards against torn WAL pages where a stale but valid-looking
    // WAL record starts on a sector boundary.
    if (record.xl_prev !== PrevRecPtr) {
      report_invalid_record(state_, "record with incorrect prev-link %X/%08X at %X/%08X", shr64(record.xl_prev, 32) >>> 0, record.xl_prev >>> 0, shr64(RecPtr, 32) >>> 0, RecPtr >>> 0);
      return false;
    }
  }
  return true;
}

/**
 * CRC-check an XLOG record.  We do not believe the contents of an XLOG
 * record (other than to the minimal extent of computing the amount of
 * data to read in) until we've checked the CRCs.
 *
 * We assume all of the record (that is, xl_tot_len bytes) has been read
 * into memory at *record.  Also, ValidXLogRecordHeader() has accepted the
 * record's header, which means in particular that xl_tot_len is at least
 * SizeOfXLogRecord.
 */
export function ValidXLogRecord(state_: XLogReaderState, record: XLogRecord, recptr: XLogRecPtr): boolean {
  let crc: pg_crc32c = 0;
  // Calculate the CRC
  crc = 0xffffffff;
  crc = pg_comp_crc32c_sb8(crc, record.$add(24), record.xl_tot_len - 24);
  // include the record header last
  crc = pg_comp_crc32c_sb8(crc, record, 20 /* xl_crc */);
  crc = (crc ^ 0xffffffff) >>> 0;
  if (record.xl_crc !== crc) {
    report_invalid_record(state_, "incorrect resource manager data checksum in record at %X/%08X", shr64(recptr, 32) >>> 0, recptr >>> 0);
    return false;
  }
  return true;
}

/**
 * Validate a page header.
 *
 * Check if 'phdr' is valid as the header of the XLog page at position
 * 'recptr'.
 */
export function XLogReaderValidatePageHeader(state_: XLogReaderState, recptr: XLogRecPtr, phdr: Ptr): boolean {
  let segno: XLogSegNo = 0;
  let offset: number = 0;
  const hdr: XLogPageHeaderData = XLogPageHeaderData.of(phdr);
  segno = Math.trunc(recptr / state_.segcxt.ws_segsize);
  offset = and64(recptr, state_.segcxt.ws_segsize - 1) | 0;
  if (hdr.xlp_magic !== XLOG_PAGE_MAGIC) {
    const fname = newBytes(64);
    XLogFileName(fname, state_.seg.ws_tli, segno, state_.segcxt.ws_segsize);
    report_invalid_record(state_, "invalid magic number %04X in WAL segment %s, LSN %X/%08X, offset %u", hdr.xlp_magic, fname, shr64(recptr, 32) >>> 0, recptr >>> 0, offset);
    return false;
  }
  if ((hdr.xlp_info & ~XLP_ALL_FLAGS) !== 0) {
    const fname = newBytes(64);
    XLogFileName(fname, state_.seg.ws_tli, segno, state_.segcxt.ws_segsize);
    report_invalid_record(state_, "invalid info bits %04X in WAL segment %s, LSN %X/%08X, offset %u", hdr.xlp_info, fname, shr64(recptr, 32) >>> 0, recptr >>> 0, offset);
    return false;
  }
  if (hdr.xlp_info & XLP_LONG_HEADER) {
    const longhdr: XLogLongPageHeaderData = XLogLongPageHeaderData.of(hdr);
    if (state_.system_identifier !== 0n && longhdr.xlp_sysid !== state_.system_identifier) {
      report_invalid_record(state_, "WAL file is from different database system: WAL file database system identifier is %lu, pg_control database system identifier is %lu", longhdr.xlp_sysid, state_.system_identifier);
      return false;
    } else if (longhdr.xlp_seg_size !== state_.segcxt.ws_segsize >>> 0) {
      report_invalid_record(state_, "WAL file is from different database system: incorrect segment size in page header");
      return false;
    } else if (longhdr.xlp_xlog_blcksz !== XLOG_BLCKSZ) {
      report_invalid_record(state_, "WAL file is from different database system: incorrect XLOG_BLCKSZ in page header");
      return false;
    }
  } else if (offset === 0) {
    const fname = newBytes(64);
    XLogFileName(fname, state_.seg.ws_tli, segno, state_.segcxt.ws_segsize);
    // hmm, first page of file doesn't have a long header?
    report_invalid_record(state_, "invalid info bits %04X in WAL segment %s, LSN %X/%08X, offset %u", hdr.xlp_info, fname, shr64(recptr, 32) >>> 0, recptr >>> 0, offset);
    return false;
  }
  // Check that the address on the page agrees with what we expected. This
  // check typically fails when an old WAL segment is recycled, and hasn't
  // yet been overwritten with new data yet.
  if (hdr.xlp_pageaddr !== recptr) {
    const fname = newBytes(64);
    XLogFileName(fname, state_.seg.ws_tli, segno, state_.segcxt.ws_segsize);
    report_invalid_record(state_, "unexpected pageaddr %X/%08X in WAL segment %s, LSN %X/%08X, offset %u", shr64(hdr.xlp_pageaddr, 32) >>> 0, hdr.xlp_pageaddr >>> 0, fname, shr64(recptr, 32) >>> 0, recptr >>> 0, offset);
    return false;
  }
  // Since child timelines are always assigned a TLI greater than their
  // immediate parent's TLI, we should never see TLI go backwards across
  // successive pages of a consistent WAL sequence.
  //
  // Sometimes we re-read a segment that's already been (partially) read. So
  // we only verify TLIs for pages that are later than the last remembered
  // LSN.
  if (recptr > state_.latestPagePtr) {
    if (hdr.xlp_tli < state_.latestPageTLI) {
      const fname = newBytes(64);
      XLogFileName(fname, state_.seg.ws_tli, segno, state_.segcxt.ws_segsize);
      report_invalid_record(state_, "out-of-sequence timeline ID %u (after %u) in WAL segment %s, LSN %X/%08X, offset %u", hdr.xlp_tli, state_.latestPageTLI, fname, shr64(recptr, 32) >>> 0, recptr >>> 0, offset);
      return false;
    }
  }
  state_.latestPagePtr = recptr;
  state_.latestPageTLI = hdr.xlp_tli;
  return true;
}

/** Forget about an error produced by XLogReaderValidatePageHeader(). */
export function XLogReaderResetError(state_: XLogReaderState): void {
  state_.errormsg_buf.$put(0, 0 /* \x0 */);
  state_.errormsg_deferred = false;
}

/**
 * Find the first record with an lsn >= RecPtr.
 *
 * This is different from XLogBeginRead() in that RecPtr doesn't need to point
 * to a valid record boundary.  Useful for checking whether RecPtr is a valid
 * xlog address for reading, and to find the first valid address after some
 * address when dumping records for debugging purposes.
 *
 * This positions the reader, like XLogBeginRead(), so that the next call to
 * XLogReadRecord() will read the next valid record.
 *
 * On failure, InvalidXLogRecPtr is returned, and *errormsg is set to a string
 * with details of the failure.
 *
 * When set, *errormsg points to an internal buffer that's valid until the next
 * call to XLogReadRecord.
 */
export function XLogFindNextRecord(state_: XLogReaderState, RecPtr: XLogRecPtr, errormsg: Arr<Ptr>): XLogRecPtr {
  let tmpRecPtr: XLogRecPtr = 0;
  let found: XLogRecPtr = 0;
  let header: XLogPageHeaderData = null;
  err: {
    found = InvalidXLogRecPtr;
    errormsg[0] = null;
    // Make sure ReadPageInternal() can't return XLREAD_WOULDBLOCK.
    state_.nonblocking = false;
    // skip over potential continuation data, keeping in mind that it may span
    // multiple pages
    tmpRecPtr = RecPtr;
    while (true) {
      let targetPagePtr: XLogRecPtr = 0;
      let targetRecOff: number = 0;
      let pageHeaderSize: number = 0;
      let readLen: number = 0;
      // Compute targetRecOff. It should typically be equal or greater than
      // short page-header since a valid record can't start anywhere before
      // that, except when caller has explicitly specified the offset that
      // falls somewhere there or when we are skipping multi-page
      // continuation record. It doesn't matter though because
      // ReadPageInternal() is prepared to handle that and will read at
      // least short page-header worth of data
      targetRecOff = tmpRecPtr % XLOG_BLCKSZ | 0;
      // scroll back to page boundary
      targetPagePtr = tmpRecPtr - targetRecOff;
      // Read the page containing the record
      readLen = ReadPageInternal(state_, targetPagePtr, targetRecOff);
      if (readLen < 0) {
        break err;
      }
      header = XLogPageHeaderData.of(state_.readBuf);
      pageHeaderSize = (header.xlp_info & 0x2 ? 40 : 24) >>> 0;
      // make sure we have enough data for the page header
      readLen = ReadPageInternal(state_, targetPagePtr, pageHeaderSize | 0);
      if (readLen < 0) {
        break err;
      }
      // skip over potential continuation data
      if (header.xlp_info & XLP_FIRST_IS_CONTRECORD) {
        // If the length of the remaining continuation data is more than
        // what can fit in this page, the continuation record crosses over
        // this page. Read the next page and try again. xlp_rem_len in the
        // next page header will contain the remaining length of the
        // continuation data
        //
        // Note that record headers are MAXALIGN'ed
        if (alignDown(header.xlp_rem_len + 7, 8) >= (XLOG_BLCKSZ - pageHeaderSize) >>> 0) {
          tmpRecPtr = targetPagePtr + XLOG_BLCKSZ;
        } else {
          // The previous continuation record ends in this page. Set
          // tmpRecPtr to point to the first valid record
          tmpRecPtr = targetPagePtr + pageHeaderSize + alignDown(header.xlp_rem_len + 7, 8);
          break;
        }
      } else {
        tmpRecPtr = targetPagePtr + pageHeaderSize;
        break;
      }
    }
    // we know now that tmpRecPtr is an address pointing to a valid XLogRecord
    // because either we're at the first record after the beginning of a page
    // or we just jumped over the remaining data of a continuation.
    XLogBeginRead(state_, tmpRecPtr);
    while (XLogReadRecord(state_, errormsg) !== null) {
      // past the record we've found, break out
      if (RecPtr <= state_.ReadRecPtr) {
        // Rewind the reader to the beginning of the last record.
        found = state_.ReadRecPtr;
        XLogBeginRead(state_, found);
        return found;
      }
    }
  }
  XLogReaderInvalReadState(state_);
  // We may have reported errors due to invalid WAL header, propagate the
  // error message to the caller.
  if (state_.errormsg_deferred) {
    if (state_.errormsg_buf.$i8(0) !== 0 /* \x0 */) {
      errormsg[0] = state_.errormsg_buf;
    }
    state_.errormsg_deferred = false;
  }
  return InvalidXLogRecPtr;
}

/**
 * Helper function to ease writing of XLogReaderRoutine->page_read callbacks.
 * If this function is used, caller must supply a segment_open callback in
 * 'state', as that is used here.
 *
 * Read 'count' bytes into 'buf', starting at location 'startptr', from WAL
 * fetched from timeline 'tli'.
 *
 * Returns true if succeeded, false if an error occurs, in which case
 * 'errinfo' receives error details.
 */
export function WALRead(state_: XLogReaderState, buf: Ptr, startptr: XLogRecPtr, count: number, tli_in: TimeLineID, errinfo: WALReadError): boolean {
  const tli = [tli_in];
  let p$: Mem = null, p = 0;
  let recptr: XLogRecPtr = 0;
  let nbytes: number = 0;
  p$ = memOf(buf), p = offOf(buf);
  recptr = startptr;
  nbytes = count;
  let io_start = new instr_time();
  while (nbytes > 0) {
    let startoff: number = 0;
    let segbytes: number = 0;
    let readbytes: number = 0;
    startoff = and64(recptr, state_.segcxt.ws_segsize - 1) >>> 0;
    // If the data we want is not in a segment we have open, close what we
    // have (if anything) and open the next one, using the caller's
    // provided segment_open callback.
    if (state_.seg.ws_file < 0 || Math.trunc(recptr / state_.segcxt.ws_segsize) !== state_.seg.ws_segno || tli[0] !== state_.seg.ws_tli) {
      let nextSegNo: XLogSegNo = 0;
      if (state_.seg.ws_file >= 0) {
        state_.segment_close(state_);
      }
      nextSegNo = Math.trunc(recptr / state_.segcxt.ws_segsize);
      state_.segment_open(state_, nextSegNo, tli);
      // This shouldn't happen -- indicates a bug in segment_open
      // Update the current segment info.
      state_.seg.ws_tli = tli[0];
      state_.seg.ws_segno = nextSegNo;
    }
    // How many bytes are within this segment?
    if (nbytes > ((state_.segcxt.ws_segsize >>> 0) - startoff) >>> 0) {
      segbytes = ((state_.segcxt.ws_segsize >>> 0) - startoff) >>> 0 | 0;
    } else {
      segbytes = nbytes | 0;
    }
    // Measure I/O timing when reading segment
    io_start.$set(pgstat_prepare_io_time(track_wal_io_timing));
    pgstat_report_wait_start(WAIT_EVENT_WAL_READ);
    // Reset errno first; eases reporting non-errno-affecting errors
    set_errno(0);
    readbytes = pread(state_.seg.ws_file, ptrTo(p$, p), segbytes, startoff) | 0;
    pgstat_report_wait_end();
    if (readbytes <= 0) {
      errinfo.wre_errno = errno;
      errinfo.wre_req = segbytes;
      errinfo.wre_read = readbytes;
      errinfo.wre_off = startoff | 0;
      errinfo.wre_seg.$set(state_.seg);
      return false;
    }
    pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_NORMAL, IOOP_READ, io_start.$clone(), 1, readbytes);
    // Update state for read
    recptr += readbytes;
    nbytes -= readbytes;
    p += readbytes;
  }
  return true;
}

// Functions for decoding the data and block references in a record.

/** Forget all decoded records, freeing any oversized ones. */
export function ResetDecoder(state_: XLogReaderState): void {
  let r: DecodedXLogRecord = null;
  // Reset the decoded record queue, freeing any oversized records.
  while ((r = state_.decode_queue_head) !== null) {
    state_.decode_queue_head = r.next;
    if (r.oversized) {
      dropRecord(state_, r);
    }
  }
  state_.decode_queue_tail = null;
  state_.decode_queue_head = null;
  state_.record = null;
  // Reset the decode buffer to empty.
  state_.decode_buffer_tail = state_.decode_buffer;
  state_.decode_buffer_head = state_.decode_buffer;
  // Clear error state.
  state_.errormsg_buf.$put(0, 0 /* \x0 */);
  state_.errormsg_deferred = false;
}

/**
 * Compute the maximum possible amount of padding that could be required to
 * decode a record, given xl_tot_len from the record's header.  This is the
 * amount of output buffer space that we need to decode a record, though we
 * might not finish up using it all.
 *
 * This computation is pessimistic and assumes the maximum possible number of
 * blocks, due to lack of better information.
 */
export function DecodeXLogRecordRequiredSpace(xl_tot_len: number): number {
  let size: number = 0;
  // Account for the fixed size part of the decoded record struct.
  size += 88;
  // Account for the flexible blocks array of maximum possible size.
  size += 2112;
  // Account for all the raw main and block data.
  size += xl_tot_len;
  // We might insert padding before main_data.
  size += 7;
  // We might insert padding before each block's data.
  size += 231;
  // We might insert padding at the end.
  size += 7;
  return size;
}

/**
 * Decode a record.  "decoded" must point to a MAXALIGNed memory area that has
 * space for at least DecodeXLogRecordRequiredSpace(record) bytes.  On
 * success, decoded->size contains the actual space occupied by the decoded
 * record, which may turn out to be less.
 *
 * Only decoded->oversized member must be initialized already, and will not be
 * modified.  Other members will be initialized as required.
 *
 * On error, a human-readable error message is returned in *errormsg, and
 * the return value is false.
 */
export function DecodeXLogRecord(state_: XLogReaderState, decoded: DecodedXLogRecord, record: XLogRecord, lsn: XLogRecPtr, errormsg: Arr<Ptr>): boolean {
  let $tmp: Ptr;
  let ptr$: Mem = null, ptr = 0;
  let out$: Mem = null, out = 0;
  let remaining: number = 0;
  let datatotal: number = 0;
  let rlocator: RelFileLocator = null;
  let block_id = byteBox(0);
  err: {
    shortdata_err: {
      // read next _size bytes from record buffer, but check for overrun first.
      rlocator = null;
      setPlain(decoded.header, record, 24);
      decoded.lsn = lsn;
      decoded.next = null;
      decoded.record_origin = InvalidReplOriginId;
      decoded.toplevel_xid = InvalidTransactionId;
      decoded.main_data = null;
      decoded.main_data_len = 0;
      decoded.max_block_id = -1;
      ptr$ = memOf(record), ptr = offOf(record);
      ptr += SizeOfXLogRecord;
      remaining = record.xl_tot_len - SizeOfXLogRecord >>> 0;
      // Decode the headers
      datatotal = 0;
      while (remaining > datatotal) {
        if (remaining < 1) {
          break shortdata_err;
        }
        memcpy(block_id, ptrTo(ptr$, ptr), 1);
        ptr += 1;
        remaining = remaining - 1 >>> 0;
        if (block_id.$m.u8[block_id.$o] === XLR_BLOCK_ID_DATA_SHORT) {
          // XLogRecordDataHeaderShort
          const main_data_len = byteBox(0);
          if (remaining < 1) {
            break shortdata_err;
          }
          memcpy(main_data_len, ptrTo(ptr$, ptr), 1);
          ptr += 1;
          remaining = remaining - 1 >>> 0;
          decoded.main_data_len = main_data_len.$m.u8[main_data_len.$o];
          datatotal = (datatotal + main_data_len.$m.u8[main_data_len.$o]) >>> 0;
          break;
          // by convention, the main data fragment is
          // always last
        } else if (block_id.$m.u8[block_id.$o] === XLR_BLOCK_ID_DATA_LONG) {
          // XLogRecordDataHeaderLong
          const main_data_len = scalarBox("u32", 0);
          if (remaining < 4) {
            break shortdata_err;
          }
          main_data_len[0] = peek(ptrTo(ptr$, ptr), "u32");
          ptr += 4;
          remaining = remaining - 4 >>> 0;
          decoded.main_data_len = main_data_len[0];
          datatotal = (datatotal + main_data_len[0]) >>> 0;
          break;
          // by convention, the main data fragment is
          // always last
        } else if (block_id.$m.u8[block_id.$o] === XLR_BLOCK_ID_ORIGIN) {
          if (remaining < 2) {
            break shortdata_err;
          }
          decoded.record_origin = peek(ptrTo(ptr$, ptr), "u16");
          ptr += 2;
          remaining = remaining - 2 >>> 0;
        } else if (block_id.$m.u8[block_id.$o] === XLR_BLOCK_ID_TOPLEVEL_XID) {
          if (remaining < 4) {
            break shortdata_err;
          }
          decoded.toplevel_xid = peek(ptrTo(ptr$, ptr), "u32");
          ptr += 4;
          remaining = remaining - 4 >>> 0;
        } else if (block_id.$m.u8[block_id.$o] <= XLR_MAX_BLOCK_ID) {
          // XLogRecordBlockHeader
          let blk: DecodedBkpBlock = null;
          const fork_flags = byteBox(0);
          // mark any intervening block IDs as not in use
          for (let i: number = decoded.max_block_id + 1; i < block_id.$m.u8[block_id.$o]; ++i) {
            (decoded.blocks[i] ??= new DecodedBkpBlock()).in_use = false;
          }
          if (block_id.$m.u8[block_id.$o] <= decoded.max_block_id) {
            report_invalid_record(state_, "out-of-order block_id %u at %X/%08X", block_id.$m.u8[block_id.$o], shr64(lsn, 32) >>> 0, lsn >>> 0);
            break err;
          }
          decoded.max_block_id = block_id.$m.u8[block_id.$o];
          blk = decoded.blocks[block_id.$m.u8[block_id.$o]] ??= new DecodedBkpBlock();
          blk.in_use = true;
          blk.apply_image = false;
          if (remaining < 1) {
            break shortdata_err;
          }
          memcpy(fork_flags, ptrTo(ptr$, ptr), 1);
          ptr += 1;
          remaining = remaining - 1 >>> 0;
          blk.forknum = (fork_flags.$m.u8[fork_flags.$o] & BKPBLOCK_FORK_MASK) >>> 0;
          blk.flags = fork_flags.$m.u8[fork_flags.$o];
          blk.has_image = (fork_flags.$m.u8[fork_flags.$o] & BKPBLOCK_HAS_IMAGE) !== 0;
          blk.has_data = (fork_flags.$m.u8[fork_flags.$o] & BKPBLOCK_HAS_DATA) !== 0;
          blk.prefetch_buffer = InvalidBuffer;
          if (remaining < 2) {
            break shortdata_err;
          }
          blk.data_len = peek(ptrTo(ptr$, ptr), "u16");
          ptr += 2;
          remaining = remaining - 2 >>> 0;
          // cross-check that the HAS_DATA flag is set iff data_length > 0
          if (blk.has_data && blk.data_len === 0) {
            report_invalid_record(state_, "BKPBLOCK_HAS_DATA set, but no data included at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0);
            break err;
          }
          if (!blk.has_data && blk.data_len !== 0) {
            report_invalid_record(state_, "BKPBLOCK_HAS_DATA not set, but data length is %d at %X/%08X", blk.data_len, shr64(lsn, 32) >>> 0, lsn >>> 0);
            break err;
          }
          datatotal = (datatotal + blk.data_len) >>> 0;
          if (blk.has_image) {
            if (remaining < 2) {
              break shortdata_err;
            }
            blk.bimg_len = peek(ptrTo(ptr$, ptr), "u16");
            ptr += 2;
            remaining = remaining - 2 >>> 0;
            if (remaining < 2) {
              break shortdata_err;
            }
            blk.hole_offset = peek(ptrTo(ptr$, ptr), "u16");
            ptr += 2;
            remaining = remaining - 2 >>> 0;
            if (remaining < 1) {
              break shortdata_err;
            }
            memcpy(fieldRef(blk, "bimg_info", "u8"), ptrTo(ptr$, ptr), 1);
            ptr += 1;
            remaining = remaining - 1 >>> 0;
            blk.apply_image = (blk.bimg_info & BKPIMAGE_APPLY) !== 0;
            if ((blk.bimg_info & 28) !== 0) {
              if (blk.bimg_info & BKPIMAGE_HAS_HOLE) {
                if (remaining < 2) {
                  break shortdata_err;
                }
                blk.hole_length = peek(ptrTo(ptr$, ptr), "u16");
                ptr += 2;
                remaining = remaining - 2 >>> 0;
              } else {
                blk.hole_length = 0;
              }
            } else {
              blk.hole_length = BLCKSZ - blk.bimg_len & 0xffff;
            }
            datatotal = (datatotal + blk.bimg_len) >>> 0;
            // cross-check that hole_offset > 0, hole_length > 0 and
            // bimg_len < BLCKSZ if the HAS_HOLE flag is set.
            if ((blk.bimg_info & BKPIMAGE_HAS_HOLE) !== 0 && (blk.hole_offset === 0 || blk.hole_length === 0 || blk.bimg_len === BLCKSZ)) {
              report_invalid_record(state_, "BKPIMAGE_HAS_HOLE set, but hole offset %d length %d block image length %d at %X/%08X", blk.hole_offset, blk.hole_length, blk.bimg_len, shr64(lsn, 32) >>> 0, lsn >>> 0);
              break err;
            }
            // cross-check that hole_offset == 0 and hole_length == 0 if
            // the HAS_HOLE flag is not set.
            if ((blk.bimg_info & BKPIMAGE_HAS_HOLE) === 0 && (blk.hole_offset !== 0 || blk.hole_length !== 0)) {
              report_invalid_record(state_, "BKPIMAGE_HAS_HOLE not set, but hole offset %d length %d at %X/%08X", blk.hole_offset, blk.hole_length, shr64(lsn, 32) >>> 0, lsn >>> 0);
              break err;
            }
            // Cross-check that bimg_len < BLCKSZ if it is compressed.
            if ((blk.bimg_info & 28) !== 0 && blk.bimg_len === BLCKSZ) {
              report_invalid_record(state_, "BKPIMAGE_COMPRESSED set, but block image length %d at %X/%08X", blk.bimg_len, shr64(lsn, 32) >>> 0, lsn >>> 0);
              break err;
            }
            // cross-check that bimg_len = BLCKSZ if neither HAS_HOLE is
            // set nor COMPRESSED().
            if ((blk.bimg_info & BKPIMAGE_HAS_HOLE) === 0 && !((blk.bimg_info & 28) !== 0) && blk.bimg_len !== BLCKSZ) {
              report_invalid_record(state_, "neither BKPIMAGE_HAS_HOLE nor BKPIMAGE_COMPRESSED set, but block image length is %d at %X/%08X", blk.bimg_len, shr64(lsn, 32) >>> 0, lsn >>> 0);
              break err;
            }
          }
          if ((fork_flags.$m.u8[fork_flags.$o] & BKPBLOCK_SAME_REL) === 0) {
            if (remaining < RelFileLocator.$size) {
              break shortdata_err;
            }
            memcpy(blk.rlocator, ptrTo(ptr$, ptr), RelFileLocator.$size);
            ptr += RelFileLocator.$size;
            remaining = remaining - RelFileLocator.$size >>> 0;
            rlocator = blk.rlocator;
          } else {
            if (rlocator === null) {
              report_invalid_record(state_, "BKPBLOCK_SAME_REL set but no previous rel at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0);
              break err;
            }
            setPlain(blk.rlocator, rlocator, 12);
          }
          if (remaining < 4) {
            break shortdata_err;
          }
          blk.blkno = peek(ptrTo(ptr$, ptr), "u32");
          ptr += 4;
          remaining = remaining - 4 >>> 0;
        } else {
          report_invalid_record(state_, "invalid block_id %u at %X/%08X", block_id.$m.u8[block_id.$o], shr64(lsn, 32) >>> 0, lsn >>> 0);
          break err;
        }
      }
      if (remaining !== datatotal) {
        break shortdata_err;
      }
      // Ok, we've parsed the fragment headers, and verified that the total
      // length of the payload in the fragments is equal to the amount of data
      // left.  Copy the data of each fragment to contiguous space after the
      // blocks array, inserting alignment padding before the data fragments so
      // they can be cast to struct pointers by REDO routines.
      out$ = memOf($tmp = rawOf(decoded).$add((88 /* blocks */) + (DecodedBkpBlock.$size * (decoded.max_block_id + 1)))), out = offOf($tmp);
      // block data first
      for (block_id.$m.u8[block_id.$o] = 0; block_id.$m.u8[block_id.$o] <= decoded.max_block_id; block_id.$m.u8[block_id.$o]++) {
        const blk: DecodedBkpBlock = decoded.blocks[block_id.$m.u8[block_id.$o]];
        if (!blk.in_use) {
          continue;
        }
        if (blk.has_image) {
          // no need to align image
          blk.bkp_image = ptrTo(out$, out);
          memcpy(ptrTo(out$, out), ptrTo(ptr$, ptr), blk.bimg_len);
          ptr += blk.bimg_len;
          out += blk.bimg_len;
        }
        if (blk.has_data) {
          out$ = memOf($tmp = alignPtr(ptrTo(out$, out), 8)), out = offOf($tmp);
          blk.data = ptrTo(out$, out);
          memcpy(blk.data, ptrTo(ptr$, ptr), blk.data_len);
          ptr += blk.data_len;
          out += blk.data_len;
        }
      }
      // and finally, the main data
      if (decoded.main_data_len > 0) {
        out$ = memOf($tmp = alignPtr(ptrTo(out$, out), 8)), out = offOf($tmp);
        decoded.main_data = ptrTo(out$, out);
        memcpy(decoded.main_data, ptrTo(ptr$, ptr), decoded.main_data_len);
        ptr += decoded.main_data_len;
        out += decoded.main_data_len;
      }
      // Report the actual size we used.
      decoded.size = alignDown(out - rawOf(decoded).$o + 7, 8);
      return true;
    }
    report_invalid_record(state_, "record with invalid length at %X/%08X", shr64(lsn, 32) >>> 0, lsn >>> 0);
  }
  errormsg[0] = state_.errormsg_buf;
  return false;
}

/**
 * Returns information about the block that a block reference refers to.
 *
 * This is like XLogRecGetBlockTagExtended, except that the block reference
 * must exist and there's no access to prefetch_buffer.
 */
export function XLogRecGetBlockTag(record: XLogReaderState, block_id: number, rlocator: RelFileLocator, forknum: Arr<ForkNumber>, blknum: Arr<BlockNumber>): void {
  if (!XLogRecGetBlockTagExtended(record, block_id, rlocator, forknum, blknum, null)) {
    throw elog(21, $c, 2022, 'XLogRecGetBlockTag')("could not locate backup block with ID %d in WAL record", block_id);
  }
}

/**
 * Returns information about the block that a block reference refers to,
 * optionally including the buffer that the block may already be in.
 *
 * If the WAL record contains a block reference with the given ID, *rlocator,
 * *forknum, *blknum and *prefetch_buffer are filled in (if not NULL), and
 * returns true.  Otherwise returns false.
 */
export function XLogRecGetBlockTagExtended(record: XLogReaderState, block_id: number, rlocator: RelFileLocator, forknum: Arr<ForkNumber>, blknum: Arr<BlockNumber>, prefetch_buffer: Arr<Buffer>): boolean {
  let bkpb: DecodedBkpBlock = null;
  if (!(record.record.max_block_id >= block_id && record.record.blocks[block_id].in_use)) {
    return false;
  }
  bkpb = record.record.blocks[block_id];
  if (rlocator) {
    setPlain(rlocator, bkpb.rlocator, 12);
  }
  if (forknum) {
    forknum[0] = bkpb.forknum;
  }
  if (blknum) {
    blknum[0] = bkpb.blkno;
  }
  if (prefetch_buffer) {
    prefetch_buffer[0] = bkpb.prefetch_buffer;
  }
  return true;
}

/**
 * Returns the data associated with a block reference, or NULL if there is
 * no data (e.g. because a full-page image was taken instead). The returned
 * pointer points to a MAXALIGNed buffer.
 */
export function XLogRecGetBlockData(record: XLogReaderState, block_id: number, len: Arr<number>): Ptr {
  let bkpb: DecodedBkpBlock = null;
  if (block_id > record.record.max_block_id || !record.record.blocks[block_id].in_use) {
    return null;
  }
  bkpb = record.record.blocks[block_id];
  if (!bkpb.has_data) {
    if (len) {
      len[0] = 0;
    }
    return null;
  } else {
    if (len) {
      len[0] = bkpb.data_len;
    }
    return bkpb.data;
  }
}

/**
 * Restore a full-page image from a backup block attached to an XLOG record.
 *
 * Returns true if a full-page image is restored, and false on failure with
 * an error to be consumed by the caller.
 */
export function RestoreBlockImage(record: XLogReaderState, block_id: number, page: Ptr): boolean {
  let bkpb: DecodedBkpBlock = null;
  let ptr: Ptr = null;
  if (block_id > record.record.max_block_id || !record.record.blocks[block_id].in_use) {
    report_invalid_record(record, "could not restore image at %X/%08X with invalid block %d specified", shr64(record.ReadRecPtr, 32) >>> 0, record.ReadRecPtr >>> 0, block_id);
    return false;
  }
  if (!record.record.blocks[block_id].has_image) {
    report_invalid_record(record, "could not restore image at %X/%08X with invalid state, block %d", shr64(record.ReadRecPtr, 32) >>> 0, record.ReadRecPtr >>> 0, block_id);
    return false;
  }
  bkpb = record.record.blocks[block_id];
  ptr = bkpb.bkp_image;
  if ((bkpb.bimg_info & 28) !== 0) {
    // If a backup block image is compressed, decompress it
    let decomp_success: boolean = true;
    const tmp = PGAlignedBlock.alloc();
    if ((bkpb.bimg_info & BKPIMAGE_COMPRESS_PGLZ) !== 0) {
      if (pglz_decompress(ptr, bkpb.bimg_len, tmp.data, BLCKSZ - bkpb.hole_length, true) < 0) {
        decomp_success = false;
      }
    } else if ((bkpb.bimg_info & BKPIMAGE_COMPRESS_LZ4) !== 0) {
      if (LZ4_decompress_safe(ptr, tmp.data, bkpb.bimg_len, BLCKSZ - bkpb.hole_length) <= 0) {
        decomp_success = false;
      }
    } else if ((bkpb.bimg_info & BKPIMAGE_COMPRESS_ZSTD) !== 0) {
      const decomp_result: number = ZSTD_decompress(tmp.data, BLCKSZ - bkpb.hole_length, ptr, bkpb.bimg_len);
      if (ZSTD_isError(decomp_result)) {
        decomp_success = false;
      }
    } else {
      report_invalid_record(record, "could not restore image at %X/%08X compressed with unknown method, block %d", shr64(record.ReadRecPtr, 32) >>> 0, record.ReadRecPtr >>> 0, block_id);
      return false;
    }
    if (!decomp_success) {
      report_invalid_record(record, "could not decompress image at %X/%08X, block %d", shr64(record.ReadRecPtr, 32) >>> 0, record.ReadRecPtr >>> 0, block_id);
      return false;
    }
    ptr = tmp.data;
  }
  // generate page, taking into account hole if necessary
  if (bkpb.hole_length === 0) {
    memcpy(page, ptr, BLCKSZ);
  } else {
    memcpy(page, ptr, bkpb.hole_offset);
    // must zero-fill the hole
    memset(page.$add(bkpb.hole_offset), 0, bkpb.hole_length);
    memcpy(page.$add(bkpb.hole_offset + bkpb.hole_length), ptr.$add(bkpb.hole_offset), BLCKSZ - (bkpb.hole_offset + bkpb.hole_length));
  }
  return true;
}

/** Extract the FullTransactionId from a WAL record. */
export function XLogRecGetFullXid(record: XLogReaderState): FullTransactionId {
  // This function is only safe during replay, because it depends on the
  // replay state.  See AdvanceNextFullTransactionIdPastXid() for more.
  return FullTransactionIdFromAllowableAt(setPlain(FullTransactionId.alloc(), TransamVariables.nextXid, 8), record.record.header.xl_xid);
}
