// copyfromparse.c
//   Parse CSV/text/binary format for COPY FROM.
//
// This file contains routines to parse the text, CSV and binary input
// formats.  The main entry point is NextCopyFrom(), which parses the
// next input line and returns it as Datums.
//
// In text/CSV mode, the parsing happens in multiple stages:
//
// [data source] --> raw_buf --> input_buf --> line_buf --> attribute_buf
//                1.          2.            3.           4.
//
// 1. CopyLoadRawBuf() reads raw data from the input file or client, and
//    places it into 'raw_buf'.
//
// 2. CopyConvertBuf() calls the encoding conversion function to convert
//    the data in 'raw_buf' from client to server encoding, placing the
//    converted result in 'input_buf'.
//
// 3. CopyReadLine() parses the data in 'input_buf', one line at a time.
//    It is responsible for finding the next newline marker, taking quote and
//    escape characters into account according to the COPY options.  The line
//    is copied into 'line_buf', with quotes and escape characters still
//    intact.
//
// 4. CopyReadAttributesText/CSV() function takes the input line from
//    'line_buf', and splits it into fields, unescaping the data as required.
//    The fields are stored in 'attribute_buf', and 'raw_fields' array holds
//    pointers to each field.
//
// If encoding conversion is not required, a shortcut is taken in step 2 to
// avoid copying the data unnecessarily.  The 'input_buf' pointer is set to
// point directly to 'raw_buf', so that CopyLoadRawBuf() loads the raw data
// directly into 'input_buf'.  CopyConvertBuf() then merely validates that
// the data is valid in the current encoding.
//
// In binary mode, the pipeline is much simpler.  Input is loaded into
// 'raw_buf', and encoding conversion is done in the datatype-specific
// receive functions, if required.  'input_buf' and 'line_buf' are not used,
// but 'attribute_buf' is used as a temporary buffer to hold one attribute's
// data when it's passed the receive function.
//
// 'raw_buf' is always 64 kB in size (RAW_BUF_SIZE).  'input_buf' is also
// 64 kB (INPUT_BUF_SIZE), if encoding conversion is required.  'line_buf'
// and 'attribute_buf' are expanded on demand, to hold the longest line
// encountered so far.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/copyfromparse.c
import { CopyLimitPrintoutLength } from './copyfrom.ts';
import { PqCommMethods, pq_getbyte, pq_getmessage, pq_startmsgread } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_copymsgbytes, pq_endmessage, pq_getmsgstring } from '../libpq/pqformat.ts';
import { pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { errdatatype } from '../utils/adt/domains.ts';
import { format_type_be } from '../utils/adt/format_type.ts';
import { namestrcmp } from '../utils/adt/name.ts';
import { errcode, errcode_for_file_access, errdetail, errhint, errmsg } from '../utils/error/elog.ts';
import { InputFunctionCallSafe, ReceiveFunctionCall } from '../utils/fmgr/fmgr.ts';
import { QueryCancelHoldoffCount, set_QueryCancelHoldoffCount } from '../utils/init/globals.ts';
import { GetDatabaseEncoding, pg_do_encoding_conversion_buf, pg_verifymbstr, report_invalid_encoding } from '../utils/mb/mbutils.ts';
import { appendBinaryStringInfo, enlargeStringInfo, makeStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { pg_encoding_max_length, pg_encoding_verifymbstr } from '../../common/wchar.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { COPY_FORMAT_BINARY, COPY_FORMAT_CSV, COPY_FORMAT_TEXT, COPY_HEADER_FALSE, COPY_HEADER_MATCH, COPY_LOG_VERBOSITY_VERBOSE, COPY_ON_ERROR_IGNORE, COPY_ON_ERROR_SET_NULL } from '../../include/commands/copy.ts';
import { COPY_CALLBACK, COPY_FILE, COPY_FRONTEND, EOL_CR, EOL_CRNL, EOL_NL, EOL_UNKNOWN, INPUT_BUF_SIZE, RAW_BUF_SIZE } from '../../include/commands/copyfrom_internal.ts';
import { PROGRESS_COPY_BYTES_PROCESSED } from '../../include/commands/progress.ts';
import { ExecEvalExpr } from '../../include/executor/executor.inline.ts';
import { FmgrInfo } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { PQ_LARGE_MESSAGE_LIMIT, PQ_SMALL_MESSAGE_LIMIT } from '../../include/libpq/libpq.ts';
import { pq_sendbyte, pq_sendint16 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_CopyData, PqMsg_CopyDone, PqMsg_CopyFail, PqMsg_CopyInResponse, PqMsg_Flush, PqMsg_Sync } from '../../include/libpq/protocol.ts';
import { MAX_CONVERSION_INPUT_LENGTH } from '../../include/mb/pg_wchar.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth_int } from '../../include/nodes/pg_list.inline.ts';
import { pg_ascii_tolower } from '../../include/port.inline.ts';
import { pg_bswap16, pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { _ISdigit, _ISxdigit } from '../../include/system.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_COPY_FROM_READ } from '../../include/utils/wait_event_types.ts';
import { Arr, Datum, Mem, Ptr, byteBox, bytesOf, charArray, fillAs, memOf, memcmp, memcpy, memmove, newBytes, offOf, ptrTo, reallocArr, samePtr, scalarBox, subArr, toInt16, toInt8 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { __ctype_b_loc, memchr, strcmp, strlen, strncmp } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { ferror, fread } from '../../runtime/stdio.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { FormData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import type { CopyFromStateData } from '../../include/commands/copyfrom_internal.ts';
import type { ExprContext, ExprState } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'copyfromparse.c';

// These macros centralize code used to process line_buf and input_buf buffers.
// They are macros because they often do continue/break control and to avoid
// function call overhead in tight COPY loops.
//
// We must use "if (1)" because the usual "do {...} while(0)" wrapper would
// prevent the continue/break processing from working.  We end the "if (1)"
// with "else ((void) 0)" to ensure the "if" does not unintentionally match
// any "else" in the calling code, and to avoid any compiler warnings about
// empty statements.  See http://www.cit.gu.edu.au/~anthony/info/C/C.macros.
// This keeps the character read at the top of the loop in the buffer
// even if there is more than one read-ahead.
// undo fetch
// This consumes the remainder of the buffer and breaks
// consume the partial character
// backslash just before EOF, treat as data char
// Transfer any approved data to line_buf; must do this to be sure
// there is some room in input_buf.
// NOTE: there's a copy of this in copyto.c
export const BinarySignature: Ptr = charArray("PGCOPY\nÿ\r\n\u0000", 11);

// non-export function prototypes

/** Low-level communications functions */
export function ReceiveCopyBegin(cstate: CopyFromStateData): void {
  const natts: number = list_length(cstate.attnumlist);
  const format: number = toInt16(cstate.opts.format === COPY_FORMAT_BINARY ? 1 : 0);
  let i: number = 0;
  const buf = new StringInfoData();
  pq_beginmessage(buf, PqMsg_CopyInResponse);
  pq_sendbyte(buf, format & 0xff); // overall format
  pq_sendint16(buf, natts & 0xffff);
  for (i = 0; i < natts; i++) {
    pq_sendint16(buf, format & 0xffff); // per-column formats
  }
  pq_endmessage(buf);
  cstate.copy_src = COPY_FRONTEND;
  cstate.fe_msgbuf = makeStringInfo();
  // We *must* flush here to ensure FE knows it can send.
  PqCommMethods.flush();
}

export function ReceiveCopyBinaryHeader(cstate: CopyFromStateData): void {
  const tmp = [0];
  const readSig = newBytes(11);
  // Signature
  if (CopyReadBinaryData(cstate, readSig, 11) !== 11 || memcmp(readSig, BinarySignature, 11) !== 0) {
    throw ereport(21, $c, 202, 'ReceiveCopyBinaryHeader')(errcode(67240066), errmsg("COPY file signature not recognized"));
  }
  // Flags field
  if (!CopyGetInt32(cstate, tmp)) {
    throw ereport(21, $c, 207, 'ReceiveCopyBinaryHeader')(errcode(67240066), errmsg("invalid COPY file header (missing flags)"));
  }
  if ((tmp[0] & 65536) !== 0) {
    throw ereport(21, $c, 211, 'ReceiveCopyBinaryHeader')(errcode(67240066), errmsg("invalid COPY file header (WITH OIDS)"));
  }
  tmp[0] &= -65537;
  if (tmp[0] >> 16 !== 0) {
    throw ereport(21, $c, 216, 'ReceiveCopyBinaryHeader')(errcode(67240066), errmsg("unrecognized critical flags in COPY file header"));
  }
  // Header extension length
  if (!CopyGetInt32(cstate, tmp) || tmp[0] < 0) {
    throw ereport(21, $c, 222, 'ReceiveCopyBinaryHeader')(errcode(67240066), errmsg("invalid COPY file header (missing length)"));
  }
  // Skip extension header, if present
  while (tmp[0]-- > 0) {
    if (CopyReadBinaryData(cstate, readSig, 1) !== 1) {
      throw ereport(21, $c, 229, 'ReceiveCopyBinaryHeader')(errcode(67240066), errmsg("invalid COPY file header (wrong length)"));
    }
  }
}

/**
 * CopyGetData reads data from the source (file or frontend)
 *
 * We attempt to read at least minread, and at most maxread, bytes from
 * the source.  The actual number of bytes read is returned; if this is
 * less than minread, EOF was detected.
 *
 * Note: when copying from the frontend, we expect a proper EOF mark per
 * protocol; if the frontend simply drops the connection, we raise error.
 * It seems unwise to allow the COPY IN to complete normally in that case.
 *
 * NB: no data conversion is applied here.
 */
export function CopyGetData(cstate: CopyFromStateData, databuf: any, minread: number, maxread: number): number {
  let mtype: number = 0;
  let maxmsglen: number = 0;
  let bytesread: number = 0;
  switch (cstate.copy_src) {
    case COPY_FILE:
      pgstat_report_wait_start(WAIT_EVENT_COPY_FROM_READ);
      bytesread = fread(databuf, 1, maxread, cstate.copy_file) | 0;
      pgstat_report_wait_end();
      if (ferror(cstate.copy_file)) {
        throw ereport(21, $c, 260, 'CopyGetData')(errcode_for_file_access(), errmsg("could not read from COPY file: %m"));
      }
      if (bytesread === 0) {
        cstate.raw_reached_eof = true;
      }
      break;
    case COPY_FRONTEND:
      while (maxread > 0 && bytesread < minread && !cstate.raw_reached_eof) {
        let avail: number = 0;
        while (cstate.fe_msgbuf.cursor >= cstate.fe_msgbuf.len) {
          // Try to receive another message
          readmessage$again: for (;;) {
            set_QueryCancelHoldoffCount((QueryCancelHoldoffCount + 1) >>> 0);
            pq_startmsgread();
            mtype = pq_getbyte();
            if (mtype === -1) {
              throw ereport(21, $c, 282, 'CopyGetData')(errcode(100663808), errmsg("unexpected EOF on client connection with an open transaction"));
            }
            // Validate message type and set packet size limit
            switch (mtype) {
              case PqMsg_CopyData:
                maxmsglen = PQ_LARGE_MESSAGE_LIMIT;
                break;
              case PqMsg_CopyDone:
              case PqMsg_CopyFail:
              case PqMsg_Flush:
              case PqMsg_Sync:
                maxmsglen = PQ_SMALL_MESSAGE_LIMIT;
                break;
              default:
                throw ereport(21, $c, 298, 'CopyGetData')(errcode(16908800), errmsg("unexpected message type 0x%02X during COPY from stdin", mtype));
                maxmsglen = 0; // keep compiler quiet
                break;
            }
            // Now collect the message body
            if (pq_getmessage(cstate.fe_msgbuf, maxmsglen)) {
              throw ereport(21, $c, 307, 'CopyGetData')(errcode(100663808), errmsg("unexpected EOF on client connection with an open transaction"));
            }
            set_QueryCancelHoldoffCount((QueryCancelHoldoffCount - 1) >>> 0);
            // ... and process it
            switch (mtype) {
              case PqMsg_CopyData:
                break;
              case PqMsg_CopyDone:
                // COPY IN correctly terminated by frontend
                cstate.raw_reached_eof = true;
                return bytesread;
              case PqMsg_CopyFail:
                throw ereport(21, $c, 321, 'CopyGetData')(errcode(67371461), errmsg("COPY from stdin failed: %s", pq_getmsgstring(cstate.fe_msgbuf)));
                break;
              case PqMsg_Flush:
              case PqMsg_Sync:
                // Ignore Flush/Sync for the convenience of client
                // libraries (such as libpq) that may send those
                // without noticing that the command they just
                // sent was COPY.
                continue readmessage$again;
              default: // NOT REACHED
            }
            break;
          }
        }
        avail = cstate.fe_msgbuf.len - cstate.fe_msgbuf.cursor;
        if (avail > maxread) {
          avail = maxread;
        }
        pq_copymsgbytes(cstate.fe_msgbuf, databuf, avail);
        databuf = databuf.$add(avail);
        maxread -= avail;
        bytesread += avail;
      }
      break;
    case COPY_CALLBACK:
      bytesread = cstate.data_source_cb(databuf, minread, maxread);
      break;
  }
  return bytesread;
}

// These functions do apply some data conversion

/**
 * CopyGetInt32 reads an int32 that appears in network byte order
 *
 * Returns true if OK, false if EOF
 */
export function CopyGetInt32(cstate: CopyFromStateData, val: Arr<number>): boolean {
  const buf = scalarBox("u32", 0);
  if (CopyReadBinaryData(cstate, bytesOf(buf, "u32"), 4) !== 4) {
    val[0] = 0; // suppress compiler warning
    return false;
  }
  val[0] = pg_bswap32(buf[0]) | 0;
  return true;
}

/** CopyGetInt16 reads an int16 that appears in network byte order */
export function CopyGetInt16(cstate: CopyFromStateData, val: Arr<number>): boolean {
  const buf = scalarBox("u16", 0);
  if (CopyReadBinaryData(cstate, bytesOf(buf, "u16"), 2) !== 2) {
    val[0] = 0; // suppress compiler warning
    return false;
  }
  val[0] = toInt16(pg_bswap16(buf[0]));
  return true;
}

/**
 * Perform encoding conversion on data in 'raw_buf', writing the converted
 * data into 'input_buf'.
 *
 * On entry, there must be some data to convert in 'raw_buf'.
 */
export function CopyConvertBuf(cstate: CopyFromStateData): void {
  // If the file and server encoding are the same, no encoding conversion is
  // required.  However, we still need to verify that the input is valid for
  // the encoding.
  if (!cstate.need_transcoding) {
    // When conversion is not required, input_buf and raw_buf are the
    // same.  raw_buf_len is the total number of bytes in the buffer, and
    // input_buf_len tracks how many of those bytes have already been
    // verified.
    const preverifiedlen: number = cstate.input_buf_len;
    const unverifiedlen: number = cstate.raw_buf_len - cstate.input_buf_len;
    let nverified: number = 0;
    if (unverifiedlen === 0) {
      // If no more raw data is coming, report the EOF to the caller.
      if (cstate.raw_reached_eof) {
        cstate.input_reached_eof = true;
      }
      return;
    }
    // Verify the new data, including any residual unverified bytes from
    // previous round.
    nverified = pg_encoding_verifymbstr(cstate.file_encoding, cstate.raw_buf.$add(preverifiedlen), unverifiedlen);
    if (nverified === 0) {
      // Could not verify anything.
      //
      // If there is no more raw input data coming, it means that there
      // was an incomplete multi-byte sequence at the end.  Also, if
      // there's "enough" input left, we should be able to verify at
      // least one character, and a failure to do so means that we've
      // hit an invalid byte sequence.
      if (cstate.raw_reached_eof || unverifiedlen >= pg_encoding_max_length(cstate.file_encoding)) {
        cstate.input_reached_error = true;
      }
      return;
    }
    cstate.input_buf_len += nverified;
  } else {
    // Encoding conversion is needed.
    let nbytes: number = 0;
    let src: Ptr = null;
    let srclen: number = 0;
    let dst: Ptr = null;
    let dstlen: number = 0;
    let convertedlen: number = 0;
    if (cstate.raw_buf_len - cstate.raw_buf_index === 0) {
      // If no more raw data is coming, report the EOF to the caller.
      if (cstate.raw_reached_eof) {
        cstate.input_reached_eof = true;
      }
      return;
    }
    // First, copy down any unprocessed data.
    nbytes = cstate.input_buf_len - cstate.input_buf_index;
    if (nbytes > 0 && cstate.input_buf_index > 0) {
      memmove(cstate.input_buf, cstate.input_buf.$add(cstate.input_buf_index), nbytes);
    }
    cstate.input_buf_index = 0;
    cstate.input_buf_len = nbytes;
    cstate.input_buf.$put(nbytes, 0 /* \x0 */);
    src = cstate.raw_buf.$add(cstate.raw_buf_index);
    srclen = cstate.raw_buf_len - cstate.raw_buf_index;
    dst = cstate.input_buf.$add(cstate.input_buf_len);
    dstlen = INPUT_BUF_SIZE - cstate.input_buf_len + 1;
    // Do the conversion.  This might stop short, if there is an invalid
    // byte sequence in the input.  We'll convert as much as we can in
    // that case.
    //
    // Note: Even if we hit an invalid byte sequence, we don't report the
    // error until all the valid bytes have been consumed.  The input
    // might contain an end-of-input marker (\.), and we don't want to
    // report an error if the invalid byte sequence is after the
    // end-of-input marker.  We might unnecessarily convert some data
    // after the end-of-input marker as long as it's valid for the
    // encoding, but that's harmless.
    convertedlen = pg_do_encoding_conversion_buf(cstate.conversion_proc, cstate.file_encoding, GetDatabaseEncoding(), src, srclen, dst, dstlen, true);
    if (convertedlen === 0) {
      // Could not convert anything.  If there is no more raw input data
      // coming, it means that there was an incomplete multi-byte
      // sequence at the end.  Also, if there is plenty of input left,
      // we should be able to convert at least one character, so a
      // failure to do so must mean that we've hit a byte sequence
      // that's invalid.
      if (cstate.raw_reached_eof || srclen >= MAX_CONVERSION_INPUT_LENGTH) {
        cstate.input_reached_error = true;
      }
      return;
    }
    cstate.raw_buf_index += convertedlen;
    cstate.input_buf_len = cstate.input_buf_len + strlen(dst) | 0;
  }
}

/** Report an encoding or conversion error. */
export function CopyConversionError(cstate: CopyFromStateData): void {
  if (!cstate.need_transcoding) {
    // Everything up to input_buf_len was successfully verified, and
    // input_buf_len points to the invalid or incomplete character.
    report_invalid_encoding(cstate.file_encoding, cstate.raw_buf.$add(cstate.input_buf_len), cstate.raw_buf_len - cstate.input_buf_len);
  } else {
    // raw_buf_index points to the invalid or untranslatable character. We
    // let the conversion routine report the error, because it can provide
    // a more specific error message than we could here.  An earlier call
    // to the conversion routine in CopyConvertBuf() detected that there
    // is an error, now we call the conversion routine again with
    // noError=false, to have it throw the error.
    let src: Ptr = null;
    let srclen: number = 0;
    let dst: Ptr = null;
    let dstlen: number = 0;
    src = cstate.raw_buf.$add(cstate.raw_buf_index);
    srclen = cstate.raw_buf_len - cstate.raw_buf_index;
    dst = cstate.input_buf.$add(cstate.input_buf_len);
    dstlen = INPUT_BUF_SIZE - cstate.input_buf_len + 1;
    pg_do_encoding_conversion_buf(cstate.conversion_proc, cstate.file_encoding, GetDatabaseEncoding(), src, srclen, dst, dstlen, false);
    // The conversion routine should have reported an error, so this
    // should not be reached.
    throw elog(21, $c, 585, 'CopyConversionError')("encoding conversion failed without error");
  }
}

/**
 * Load more data from data source to raw_buf.
 *
 * If RAW_BUF_BYTES(cstate) > 0, the unprocessed bytes are moved to the
 * beginning of the buffer, and we load new data after that.
 */
export function CopyLoadRawBuf(cstate: CopyFromStateData): void {
  let nbytes: number = 0;
  let inbytes: number = 0;
  // In text mode, if encoding conversion is not required, raw_buf and
  // input_buf point to the same buffer.  Their len/index better agree, too.
  if (samePtr(cstate.raw_buf, cstate.input_buf)) {
  }
  // Copy down the unprocessed data if any.
  nbytes = cstate.raw_buf_len - cstate.raw_buf_index;
  if (nbytes > 0 && cstate.raw_buf_index > 0) {
    memmove(cstate.raw_buf, cstate.raw_buf.$add(cstate.raw_buf_index), nbytes);
  }
  cstate.raw_buf_len -= cstate.raw_buf_index;
  cstate.raw_buf_index = 0;
  // If raw_buf and input_buf are in fact the same buffer, adjust the
  // input_buf variables, too.
  if (samePtr(cstate.raw_buf, cstate.input_buf)) {
    cstate.input_buf_len -= cstate.input_buf_index;
    cstate.input_buf_index = 0;
  }
  // Load more data
  inbytes = CopyGetData(cstate, cstate.raw_buf.$add(cstate.raw_buf_len), 1, RAW_BUF_SIZE - cstate.raw_buf_len);
  nbytes += inbytes;
  cstate.raw_buf.$put(nbytes, 0 /* \x0 */);
  cstate.raw_buf_len = nbytes;
  cstate.bytes_processed = BigInt.asUintN(64, cstate.bytes_processed + BigInt.asUintN(64, BigInt(inbytes)));
  pgstat_progress_update_param(PROGRESS_COPY_BYTES_PROCESSED, BigInt.asIntN(64, cstate.bytes_processed));
  if (inbytes === 0) {
    cstate.raw_reached_eof = true;
  }
}

/**
 * CopyLoadInputBuf loads some more data into input_buf
 *
 * On return, at least one more input character is loaded into
 * input_buf, or input_reached_eof is set.
 *
 * If INPUT_BUF_BYTES(cstate) > 0, the unprocessed bytes are moved to the start
 * of the buffer and then we load more data after that.
 *
 * If "speculative" is true, this function skips reporting any encoding or
 * conversion errors, provided there are still data for the caller to process.
 * It also won't read past a backslash in text mode, since that might begin an
 * end-of-copy marker (in which case there's no point in waiting for more data,
 * which might not materialize anyway).  Such callers must be prepared for this
 * function to return without loading anything.
 */
export function CopyLoadInputBuf(cstate: CopyFromStateData, speculative: boolean): void {
  const nbytes: number = cstate.input_buf_len - cstate.input_buf_index;
  // If "speculative" is true and we're in text mode, refuse to wait for
  // more input if there's a backslash in the buffer that the caller still
  // needs to process.  That might be the start of an end-of-copy marker. If
  // it _is_ an end-of-copy marker, we don't need any more data, and more
  // data might not show up, anyway (e.g., from a pipe that was left open).
  if (speculative && cstate.opts.format === COPY_FORMAT_TEXT && memchr(cstate.input_buf.$add(cstate.input_buf_index), 92 /* '\' */, nbytes) !== null) {
    return;
  }
  // The caller has updated input_buf_index to indicate how much of the
  // input has been consumed and isn't needed anymore.  If input_buf is the
  // same physical area as raw_buf, update raw_buf_index accordingly.
  if (samePtr(cstate.raw_buf, cstate.input_buf)) {
    cstate.raw_buf_index = cstate.input_buf_index;
  }
  for (;;) {
    // If we now have some unconverted data, try to convert it
    CopyConvertBuf(cstate);
    // If we now have some more input bytes ready, return them
    if (cstate.input_buf_len - cstate.input_buf_index > nbytes) {
      return;
    }
    // If we reached an invalid byte sequence, or we're at an incomplete
    // multi-byte character but there is no more raw input data, report
    // conversion error.  As an exception, if "speculative" is true and
    // there are still data for the caller to process, just return
    // instead.
    if (cstate.input_reached_error) {
      if (speculative && cstate.input_buf_len - cstate.input_buf_index > 0) {
        return;
      }
      CopyConversionError(cstate);
    }
    // no more input, and everything has been converted
    if (cstate.input_reached_eof) {
      break;
    }
    // Try to load more raw data
    CopyLoadRawBuf(cstate);
  }
}

/**
 * CopyReadBinaryData
 *
 * Reads up to 'nbytes' bytes from cstate->copy_file via cstate->raw_buf
 * and writes them to 'dest'.  Returns the number of bytes read (which
 * would be less than 'nbytes' only if we reach EOF).
 */
export function CopyReadBinaryData(cstate: CopyFromStateData, dest_in: Ptr, nbytes: number): number {
  let dest$ = memOf(dest_in), dest = offOf(dest_in);
  let copied_bytes: number = 0;
  if (cstate.raw_buf_len - cstate.raw_buf_index >= nbytes) {
    // Enough bytes are present in the buffer.
    memcpy(ptrTo(dest$, dest), cstate.raw_buf.$add(cstate.raw_buf_index), nbytes);
    cstate.raw_buf_index += nbytes;
    copied_bytes = nbytes;
  } else {
    // Not enough bytes in the buffer, so must read from the file.  Need
    // to loop since 'nbytes' could be larger than the buffer size.
    do {
      let copy_bytes: number = 0;
      // Load more data if buffer is empty.
      if (cstate.raw_buf_len - cstate.raw_buf_index === 0) {
        CopyLoadRawBuf(cstate);
        if (cstate.raw_reached_eof) {
          break;
        }
        // EOF
      }
      // Transfer some bytes.
      copy_bytes = nbytes - copied_bytes < cstate.raw_buf_len - cstate.raw_buf_index ? nbytes - copied_bytes : cstate.raw_buf_len - cstate.raw_buf_index;
      memcpy(ptrTo(dest$, dest), cstate.raw_buf.$add(cstate.raw_buf_index), copy_bytes);
      cstate.raw_buf_index += copy_bytes;
      dest += copy_bytes;
      copied_bytes += copy_bytes;
    } while (copied_bytes < nbytes);
  }
  return copied_bytes;
}

/**
 * This function is exposed for use by extensions that read raw fields in the
 * next line. See NextCopyFromRawFieldsInternal() for details.
 */
export function NextCopyFromRawFields(cstate: CopyFromStateData, fields: Arr<Arr<Ptr>>, nfields: Arr<number>): boolean {
  return NextCopyFromRawFieldsInternal(cstate, fields, nfields, cstate.opts.format === COPY_FORMAT_CSV);
}

/**
 * Workhorse for NextCopyFromRawFields().
 *
 * Read raw fields in the next line for COPY FROM in text or csv mode. Return
 * false if no more lines.
 *
 * An internal temporary buffer is returned via 'fields'. It is valid until
 * the next call of the function. Since the function returns all raw fields
 * in the input file, 'nfields' could be different from the number of columns
 * in the relation.
 *
 * NOTE: force_not_null option are not applied to the returned fields.
 *
 * We use pg_always_inline to reduce function call overhead
 * and to help compilers to optimize away the 'is_csv' condition when called
 * by internal functions such as CopyFromTextLikeOneRow().
 */
export function NextCopyFromRawFieldsInternal(cstate: CopyFromStateData, fields: Arr<Arr<Ptr>>, nfields: Arr<number>, is_csv: boolean): boolean {
  let fldct: number = 0;
  let done: boolean = false;
  // only available for text or csv input
  // on input check that the header line is correct if needed
  if (cstate.cur_lineno === 0n && cstate.opts.header_line !== COPY_HEADER_FALSE) {
    let cur: ListCell = null;
    let tupDesc: TupleDescData = null;
    let lines_to_skip: number = cstate.opts.header_line;
    // If set to "match", one header line is skipped
    if (cstate.opts.header_line === COPY_HEADER_MATCH) {
      lines_to_skip = 1;
    }
    tupDesc = cstate.rel.rd_att;
    for (let i: number = 0; i < lines_to_skip; i++) {
      cstate.cur_lineno++;
      if (done = CopyReadLine(cstate, is_csv)) {
        break;
      }
    }
    if (cstate.opts.header_line === COPY_HEADER_MATCH) {
      let fldnum: number = 0;
      if (is_csv) {
        fldct = CopyReadAttributesCSV(cstate);
      } else {
        fldct = CopyReadAttributesText(cstate);
      }
      if (fldct !== list_length(cstate.attnumlist)) {
        throw ereport(21, $c, 841, 'NextCopyFromRawFieldsInternal')(errcode(67240066), errmsg("wrong number of fields in header line: got %d, expected %d", fldct, list_length(cstate.attnumlist)));
      }
      fldnum = 0;
      for (let cur__state = { l: cstate.attnumlist, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
        const attnum: number = cur.int_value;
        let colName: Ptr = null;
        const attr: FormData_pg_attribute = TupleDescAttr(tupDesc, attnum - 1);
        colName = cstate.raw_fields[fldnum++];
        if (colName === null) {
          throw ereport(21, $c, 857, 'NextCopyFromRawFieldsInternal')(errcode(67240066), errmsg("column name mismatch in header line field %d: got null value (\"%s\"), expected \"%s\"", fldnum, cstate.opts.null_print, attr.attname.data));
        }
        if (namestrcmp(attr.attname, colName) !== 0) {
          throw ereport(21, $c, 864, 'NextCopyFromRawFieldsInternal')(errcode(67240066), errmsg("column name mismatch in header line field %d: got \"%s\", expected \"%s\"", fldnum, colName, attr.attname.data));
        }
      }
    }
    if (done) {
      return false;
    }
  }
  cstate.cur_lineno++;
  // Actually read the line into memory here
  done = CopyReadLine(cstate, is_csv);
  // EOF at start of line means we're done.  If we see EOF after some
  // characters, we act as though it was newline followed by EOF, ie,
  // process the line and then exit loop on next iteration.
  if (done && cstate.line_buf.len === 0) {
    return false;
  }
  // Parse the line into de-escaped field values
  if (is_csv) {
    fldct = CopyReadAttributesCSV(cstate);
  } else {
    fldct = CopyReadAttributesText(cstate);
  }
  fields[0] = cstate.raw_fields;
  nfields[0] = fldct;
  return true;
}

/**
 * Read next tuple from file for COPY FROM. Return false if no more tuples.
 *
 * 'econtext' is used to evaluate default expression for each column that is
 * either not read from the file or is using the DEFAULT option of COPY FROM.
 * It can be NULL when no default values are used, i.e. when all columns are
 * read from the file, and DEFAULT option is unset.
 *
 * 'values' and 'nulls' arrays must be the same length as columns of the
 * relation passed to BeginCopyFrom. This function fills the arrays.
 */
export function NextCopyFrom(cstate: CopyFromStateData, econtext: ExprContext, values: Arr<Datum>, nulls: Arr<boolean>): boolean {
  let tupDesc: TupleDescData = null;
  let num_phys_attrs: AttrNumber = 0;
  const num_defaults: AttrNumber = cstate.num_defaults;
  let i: number = 0;
  const defmap: Arr<number> = cstate.defmap;
  const defexprs: Arr<ExprState> = cstate.defexprs;
  tupDesc = cstate.rel.rd_att;
  num_phys_attrs = toInt16(tupDesc.natts);
  // Initialize all values for row to NULL
  fillAs(values, "datum", 0, num_phys_attrs * 8);
  fillAs(nulls, "bool", 1, num_phys_attrs * 1);
  fillAs(cstate.defaults, "bool", 0, num_phys_attrs * 1);
  // Get one row from source
  if (!cstate.routine.CopyFromOneRow(cstate, econtext, values, nulls)) {
    return false;
  }
  // Now compute and insert any defaults available for the columns not
  // provided by the input data.  Anything not processed here or above will
  // remain NULL.
  for (i = 0; i < num_defaults; i++) {
    // The caller must supply econtext and have switched into the
    // per-tuple memory context in it.
    values[defmap[i]] = ExecEvalExpr(defexprs[defmap[i]], econtext, subArr(nulls, defmap[i]));
  }
  return true;
}

/** Implementation of the per-row callback for text format */
export function CopyFromTextOneRow(cstate: CopyFromStateData, econtext: ExprContext, values: Arr<Datum>, nulls: Arr<boolean>): boolean {
  return CopyFromTextLikeOneRow(cstate, econtext, values, nulls, false);
}

/** Implementation of the per-row callback for CSV format */
export function CopyFromCSVOneRow(cstate: CopyFromStateData, econtext: ExprContext, values: Arr<Datum>, nulls: Arr<boolean>): boolean {
  return CopyFromTextLikeOneRow(cstate, econtext, values, nulls, true);
}

/**
 * Workhorse for CopyFromTextOneRow() and CopyFromCSVOneRow().
 *
 * We use pg_always_inline to reduce function call overhead
 * and to help compilers to optimize away the 'is_csv' condition.
 */
export function CopyFromTextLikeOneRow(cstate: CopyFromStateData, econtext: ExprContext, values: Arr<Datum>, nulls: Arr<boolean>, is_csv: boolean): boolean {
  let tupDesc: TupleDescData = null;
  let attr_count: AttrNumber = 0;
  const in_functions: FmgrInfo = cstate.in_functions;
  const typioparams: Arr<Oid> = cstate.typioparams;
  const defexprs: Arr<ExprState> = cstate.defexprs;
  const field_strings = [null] as Arr<Arr<Ptr>>;
  let cur: ListCell = null;
  const fldct = [0];
  let fieldno: number = 0;
  let string: Ptr = null;
  let current_row_erroneous: boolean = false;
  tupDesc = cstate.rel.rd_att;
  attr_count = toInt16(list_length(cstate.attnumlist));
  // read raw fields in the next line
  if (!NextCopyFromRawFieldsInternal(cstate, field_strings, fldct, is_csv)) {
    return false;
  }
  // check for overflowing fields
  if (attr_count > 0 && fldct[0] > attr_count) {
    throw ereport(21, $c, 1002, 'CopyFromTextLikeOneRow')(errcode(67240066), errmsg("extra data after last expected column"));
  }
  fieldno = 0;
  // Loop to read the user attributes on the line.
  for (let cur__state = { l: cstate.attnumlist, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
    const attnum: number = cur.int_value;
    const m: number = attnum - 1;
    const att: FormData_pg_attribute = TupleDescAttr(tupDesc, m);
    if (fieldno >= fldct[0]) {
      throw ereport(21, $c, 1016, 'CopyFromTextLikeOneRow')(errcode(67240066), errmsg("missing data for column \"%s\"", att.attname.data));
    }
    string = field_strings[0][fieldno++];
    if (cstate.convert_select_flags !== null && !cstate.convert_select_flags[m]) {
      // ignore input field, leaving column as NULL
      continue;
    }
    if (is_csv) {
      if (string === null && cstate.opts.force_notnull_flags[m]) {
        // FORCE_NOT_NULL option is set and column is NULL - convert
        // it to the NULL string.
        string = cstate.opts.null_print;
      } else if (string !== null && cstate.opts.force_null_flags[m] && strcmp(string, cstate.opts.null_print) === 0) {
        // FORCE_NULL option is set and column matches the NULL
        // string. It must have been quoted, or otherwise the string
        // would already have been set to NULL. Convert it to NULL as
        // specified.
        string = null;
      }
    }
    cstate.cur_attname = att.attname.data;
    cstate.cur_attval = string;
    if (string !== null) {
      nulls[m] = false;
    }
    if (cstate.defaults[m]) {
      // We must have switched into the per-tuple memory context
      values[m] = ExecEvalExpr(defexprs[m], econtext, subArr(nulls, m));
    // If ON_ERROR is specified, handle the different options
    } else if (!InputFunctionCallSafe(FmgrInfo.at(in_functions, m), string, typioparams[m], att.atttypmod, cstate.escontext as any as Node, subArr(values, m))) {
      if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE) {
        cstate.num_errors++;
      } else if (cstate.opts.on_error === COPY_ON_ERROR_SET_NULL) {
        // Reset error state so the subsequent InputFunctionCallSafe
        // call (for domain constraint check) can properly report
        // whether it succeeded or failed.
        cstate.escontext.error_occurred = false;
        // For constrained domains, we need an additional
        // InputFunctionCallSafe() to ensure that an error is thrown
        // if the domain constraint rejects null values.
        if (!cstate.domain_with_constraint[m] || InputFunctionCallSafe(FmgrInfo.at(in_functions, m), null, typioparams[m], att.atttypmod, cstate.escontext as any as Node, subArr(values, m))) {
          nulls[m] = true;
          values[m] = 0;
        } else {
          throw ereport(21, $c, 1110, 'CopyFromTextLikeOneRow')(errcode(33575106), errmsg("domain %s does not allow null values", format_type_be(typioparams[m])), errdetail("ON_ERROR SET_NULL cannot be applied because column \"%s\" (domain %s) does not accept null values.", cstate.cur_attname, format_type_be(typioparams[m])), errdatatype(typioparams[m]));
        }
        // We count only the number of rows (not fields) where
        // ON_ERROR SET_NULL was applied.
        if (!current_row_erroneous) {
          current_row_erroneous = true;
          cstate.num_errors++;
        }
      }
      if ((cstate.opts.log_verbosity | 0) === COPY_LOG_VERBOSITY_VERBOSE) {
        // Since we emit line number and column info in the below
        // notice message, we suppress error context information other
        // than the relation name.
        cstate.relname_only = true;
        if (cstate.cur_attval) {
          let attval: Ptr = null;
          attval = CopyLimitPrintoutLength(cstate.cur_attval);
          if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE) {
            ereport(18, $c, 1147, 'CopyFromTextLikeOneRow')?.(errmsg("skipping row due to data type incompatibility at line %lu for column \"%s\": \"%s\"", cstate.cur_lineno, cstate.cur_attname, attval));
          } else if (cstate.opts.on_error === COPY_ON_ERROR_SET_NULL) {
            ereport(18, $c, 1153, 'CopyFromTextLikeOneRow')?.(errmsg("setting to null due to data type incompatibility at line %lu for column \"%s\": \"%s\"", cstate.cur_lineno, cstate.cur_attname, attval));
          }
          pfree(attval);
        } else {
          if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE) {
            ereport(18, $c, 1163, 'CopyFromTextLikeOneRow')?.(errmsg("skipping row due to data type incompatibility at line %lu for column \"%s\": null input", cstate.cur_lineno, cstate.cur_attname));
          }
        }
        // reset relname_only
        cstate.relname_only = false;
      }
      if (cstate.opts.on_error === COPY_ON_ERROR_IGNORE) {
        // The return below skips the clear at the bottom of the loop
        cstate.cur_attname = null;
        cstate.cur_attval = null;
        return true;
      }
      // SET_NULL falls through to the clear at the bottom of the loop
    }
    cstate.cur_attname = null;
    cstate.cur_attval = null;
  }
  return true;
}

/** Implementation of the per-row callback for binary format */
export function CopyFromBinaryOneRow(cstate: CopyFromStateData, econtext: ExprContext, values: Arr<Datum>, nulls: Arr<boolean>): boolean {
  let tupDesc: TupleDescData = null;
  let attr_count: AttrNumber = 0;
  const in_functions: FmgrInfo = cstate.in_functions;
  const typioparams: Arr<Oid> = cstate.typioparams;
  const fld_count = [0];
  let cur: ListCell = null;
  tupDesc = cstate.rel.rd_att;
  attr_count = toInt16(list_length(cstate.attnumlist));
  cstate.cur_lineno++;
  if (!CopyGetInt16(cstate, fld_count)) {
    // EOF detected (end of file, or protocol-level EOF)
    return false;
  }
  if (fld_count[0] === -1) {
    // Received EOF marker.  Wait for the protocol-level EOF, and complain
    // if it doesn't come immediately.  In COPY FROM STDIN, this ensures
    // that we correctly handle CopyFail, if client chooses to send that
    // now.  When copying from file, we could ignore the rest of the file
    // like in text mode, but we choose to be consistent with the COPY
    // FROM STDIN case.
    const dummy = byteBox(0);
    if (CopyReadBinaryData(cstate, dummy, 1) > 0) {
      throw ereport(21, $c, 1229, 'CopyFromBinaryOneRow')(errcode(67240066), errmsg("received copy data after EOF marker"));
    }
    return false;
  }
  if (fld_count[0] !== attr_count) {
    throw ereport(21, $c, 1236, 'CopyFromBinaryOneRow')(errcode(67240066), errmsg("row field count is %d, expected %d", fld_count[0], attr_count));
  }
  for (let cur__state = { l: cstate.attnumlist, i: 0 } as ForEachState; cur__state.l !== null && cur__state.i < cur__state.l.length ? (cur = ListCell.at(cur__state.l.elements, cur__state.i), 1) : (cur = null, 0); cur__state.i++) {
    const attnum: number = cur.int_value;
    const m: number = attnum - 1;
    const att: FormData_pg_attribute = TupleDescAttr(tupDesc, m);
    cstate.cur_attname = att.attname.data;
    values[m] = CopyReadBinaryAttribute(cstate, FmgrInfo.at(in_functions, m), typioparams[m], att.atttypmod, subArr(nulls, m));
    cstate.cur_attname = null;
  }
  return true;
}

/**
 * Read the next input line and stash it in line_buf.
 *
 * Result is true if read was terminated by EOF, false if terminated
 * by newline.  The terminating newline or EOF marker is not included
 * in the final value of line_buf.
 */
export function CopyReadLine(cstate: CopyFromStateData, is_csv: boolean): boolean {
  let result: boolean = false;
  resetStringInfo(cstate.line_buf);
  cstate.line_buf_valid = false;
  // Parse data and transfer into line_buf.
  //
  // Because this is performance critical, we inline CopyReadLineText() and
  // pass the boolean parameters as constants to allow the compiler to emit
  // specialized code with fewer branches.
  if (is_csv) {
    result = CopyReadLineText(cstate, true);
  } else {
    result = CopyReadLineText(cstate, false);
  }
  if (result) {
    // Reached EOF.  In protocol version 3, we should ignore anything
    // after \. up to the protocol end of copy data.  (XXX maybe better
    // not to treat \. as special?)
    if (cstate.copy_src === COPY_FRONTEND) {
      let inbytes: number = 0;
      do {
        inbytes = CopyGetData(cstate, cstate.input_buf, 1, INPUT_BUF_SIZE);
      } while (inbytes > 0);
      cstate.input_buf_index = 0;
      cstate.input_buf_len = 0;
      cstate.raw_buf_index = 0;
      cstate.raw_buf_len = 0;
    }
  } else {
    // If we didn't hit EOF, then we must have transferred the EOL marker
    // to line_buf along with the data.  Get rid of it.
    switch (cstate.eol_type) {
      case EOL_NL:
        cstate.line_buf.len--;
        cstate.line_buf.data.$put(cstate.line_buf.len, 0 /* \x0 */);
        break;
      case EOL_CR:
        cstate.line_buf.len--;
        cstate.line_buf.data.$put(cstate.line_buf.len, 0 /* \x0 */);
        break;
      case EOL_CRNL:
        cstate.line_buf.len -= 2;
        cstate.line_buf.data.$put(cstate.line_buf.len, 0 /* \x0 */);
        break;
      case EOL_UNKNOWN:
        // shouldn't get here
        break;
    }
  }
  // Now it's safe to use the buffer in error messages
  cstate.line_buf_valid = true;
  return result;
}

// ! USE_NO_SIMD

/** CopyReadLineText - inner loop of CopyReadLine for text mode */
export function CopyReadLineText(cstate: CopyFromStateData, is_csv: boolean): boolean {
  let copy_input_buf: Ptr = null;
  let input_buf_ptr: number = 0;
  let copy_buf_len: number = 0;
  let need_data: boolean = false;
  let hit_eof: boolean = false;
  let result: boolean = false;
  // CSV variables
  let in_quote: boolean = false;
  let last_was_esc: boolean = false;
  let quotec: number = 0 /* \x0 */;
  let escapec: number = 0 /* \x0 */;
  if (is_csv) {
    quotec = cstate.opts.quote.$i8(0);
    escapec = cstate.opts.escape.$i8(0);
    // ignore special escape processing if it's the same as quotec
    if (quotec === escapec) {
      escapec = 0 /* \x0 */;
    }
  }
  // The objective of this loop is to transfer the entire next input line
  // into line_buf.  Hence, we only care for detecting newlines (\r and/or
  // \n) and the end-of-copy marker (\.).
  //
  // In CSV mode, \r and \n inside a quoted field are just part of the data
  // value and are put in line_buf.  We keep just enough state to know if we
  // are currently in a quoted field or not.
  //
  // The input has already been converted to the database encoding.  All
  // supported server encodings have the property that all bytes in a
  // multi-byte sequence have the high bit set, so a multibyte character
  // cannot contain any newline or escape characters embedded in the
  // multibyte sequence.  Therefore, we can process the input byte-by-byte,
  // regardless of the encoding.
  //
  // For speed, we try to move data from input_buf to line_buf in chunks
  // rather than one character at a time.  input_buf_ptr points to the next
  // character to examine; any characters from input_buf_index to
  // input_buf_ptr have been determined to be part of the line, but not yet
  // transferred to line_buf.
  //
  // For a little extra speed within the loop, we copy some state
  // information into local variables.  input_buf_ptr could be changed in
  // the SIMD path, so we must set that one before it.  The others are set
  // afterwards.
  input_buf_ptr = cstate.input_buf_index;
  // We first try to use SIMD for the task described above, falling back to
  // the scalar path (i.e., the loop below) if needed.
  // ! USE_NO_SIMD
  copy_input_buf = cstate.input_buf;
  copy_buf_len = cstate.input_buf_len;
  for (;;) {
    let prev_raw_ptr: number = 0;
    let c: number = 0;
    // Load more data if needed.
    //
    // TODO: We could just force four bytes of read-ahead and avoid the
    // many calls to IF_NEED_REFILL_AND_NOT_EOF_CONTINUE().  That was
    // unsafe with the old v2 COPY protocol, but we don't support that
    // anymore.
    if (input_buf_ptr >= copy_buf_len || need_data) {
      {
        if (input_buf_ptr > cstate.input_buf_index) {
          appendBinaryStringInfo(cstate.line_buf, cstate.input_buf.$add(cstate.input_buf_index), input_buf_ptr - cstate.input_buf_index);
          cstate.input_buf_index = input_buf_ptr;
        }
      }
      CopyLoadInputBuf(cstate, false);
      // update our local variables
      hit_eof = cstate.input_reached_eof;
      input_buf_ptr = cstate.input_buf_index;
      copy_buf_len = cstate.input_buf_len;
      // If we are completely out of data, break out of the loop,
      // reporting EOF.
      if (cstate.input_buf_len - cstate.input_buf_index <= 0) {
        result = true;
        break;
      }
      need_data = false;
    }
    // OK to fetch a character
    prev_raw_ptr = input_buf_ptr;
    c = copy_input_buf.$m.i8[copy_input_buf.$o + input_buf_ptr++];
    if (is_csv) {
      // If character is '\r', we may need to look ahead below.  Force
      // fetch of the next character if we don't already have it.  We
      // need to do this before changing CSV state, in case '\r' is also
      // the quote or escape character.
      if (c === 13 /* \xd */) {
        {
          if (input_buf_ptr + 0 >= copy_buf_len && !hit_eof) {
            input_buf_ptr = prev_raw_ptr;
            need_data = true;
            continue;
          }
        }
      }
      // Dealing with quotes and escapes here is mildly tricky. If the
      // quote char is also the escape char, there's no problem - we
      // just use the char as a toggle. If they are different, we need
      // to ensure that we only take account of an escape inside a
      // quoted field and immediately preceding a quote char, and not
      // the second in an escape-escape sequence.
      if (in_quote && c === escapec) {
        last_was_esc = !last_was_esc;
      }
      if (c === quotec && !last_was_esc) {
        in_quote = !in_quote;
      }
      if (c !== escapec) {
        last_was_esc = false;
      }
      // Updating the line count for embedded CR and/or LF chars is
      // necessarily a little fragile - this test is probably about the
      // best we can do.  (XXX it's arguable whether we should do this
      // at all --- is cur_lineno a physical or logical count?)
      if (in_quote && c === (cstate.eol_type === EOL_NL ? 10 /* \xa */ : 13 /* \xd */)) {
        cstate.cur_lineno++;
      }
    }
    // Process \r
    if (c === 13 /* \xd */ && (!is_csv || !in_quote)) {
      // Check for \r\n on first line, _and_ handle \r\n.
      if (cstate.eol_type === EOL_UNKNOWN || cstate.eol_type === EOL_CRNL) {
        // If need more data, go back to loop top to load it.
        //
        // Note that if we are at EOF, c will wind up as '\0' because
        // of the guaranteed pad of input_buf.
        {
          if (input_buf_ptr + 0 >= copy_buf_len && !hit_eof) {
            input_buf_ptr = prev_raw_ptr;
            need_data = true;
            continue;
          }
        }
        // get next char
        c = copy_input_buf.$m.i8[copy_input_buf.$o + input_buf_ptr];
        if (c === 10 /* \xa */) {
          input_buf_ptr++; // eat newline
          cstate.eol_type = EOL_CRNL; // in case not set yet
        } else {
          // found \r, but no \n
          if (cstate.eol_type === EOL_CRNL) {
            throw ereport(21, $c, 1687, 'CopyReadLineText')(errcode(67240066), !is_csv ? errmsg("literal carriage return found in data") : errmsg("unquoted carriage return found in data"), !is_csv ? errhint("Use \"\\r\" to represent carriage return.") : errhint("Use quoted CSV field to represent carriage return."));
          }
          // if we got here, it is the first line and we didn't find
          // \n, so don't consume the peeked character
          cstate.eol_type = EOL_CR;
        }
      } else if (cstate.eol_type === EOL_NL) {
        throw ereport(21, $c, 1704, 'CopyReadLineText')(errcode(67240066), !is_csv ? errmsg("literal carriage return found in data") : errmsg("unquoted carriage return found in data"), !is_csv ? errhint("Use \"\\r\" to represent carriage return.") : errhint("Use quoted CSV field to represent carriage return."));
      }
      // If reach here, we have found the line terminator
      break;
    }
    // Process \n
    if (c === 10 /* \xa */ && (!is_csv || !in_quote)) {
      if (cstate.eol_type === EOL_CR || cstate.eol_type === EOL_CRNL) {
        throw ereport(21, $c, 1720, 'CopyReadLineText')(errcode(67240066), !is_csv ? errmsg("literal newline found in data") : errmsg("unquoted newline found in data"), !is_csv ? errhint("Use \"\\n\" to represent newline.") : errhint("Use quoted CSV field to represent newline."));
      }
      cstate.eol_type = EOL_NL; // in case not set yet
      // If reach here, we have found the line terminator
      break;
    }
    // Process backslash, except in CSV mode where backslash is a normal
    // character.
    if (c === 92 /* '\' */ && !is_csv) {
      let c2: number = 0;
      {
        if (input_buf_ptr + 0 >= copy_buf_len && !hit_eof) {
          input_buf_ptr = prev_raw_ptr;
          need_data = true;
          continue;
        }
      }
      {
        if (input_buf_ptr + 0 >= copy_buf_len && hit_eof) {
          result = true;
          break;
        }
      }
      // get next character
      // Note: we do not change c so if it isn't \., we can fall
      // through and continue processing.
      c2 = copy_input_buf.$m.i8[copy_input_buf.$o + input_buf_ptr];
      if (c2 === 46 /* '.' */) {
        input_buf_ptr++; // consume the '.'
        if (cstate.eol_type === EOL_CRNL) {
          // Get the next character
          {
            if (input_buf_ptr + 0 >= copy_buf_len && !hit_eof) {
              input_buf_ptr = prev_raw_ptr;
              need_data = true;
              continue;
            }
          }
          // if hit_eof, c2 will become '\0'
          c2 = copy_input_buf.$m.i8[copy_input_buf.$o + input_buf_ptr++];
          if (c2 === 10 /* \xa */) {
            throw ereport(21, $c, 1763, 'CopyReadLineText')(errcode(67240066), errmsg("end-of-copy marker does not match previous newline style"));
          } else if (c2 !== 13 /* \xd */) {
            throw ereport(21, $c, 1767, 'CopyReadLineText')(errcode(67240066), errmsg("end-of-copy marker is not alone on its line"));
          }
        }
        // Get the next character
        {
          if (input_buf_ptr + 0 >= copy_buf_len && !hit_eof) {
            input_buf_ptr = prev_raw_ptr;
            need_data = true;
            continue;
          }
        }
        // if hit_eof, c2 will become '\0'
        c2 = copy_input_buf.$m.i8[copy_input_buf.$o + input_buf_ptr++];
        if (c2 !== 13 /* \xd */ && c2 !== 10 /* \xa */) {
          throw ereport(21, $c, 1778, 'CopyReadLineText')(errcode(67240066), errmsg("end-of-copy marker is not alone on its line"));
        }
        if (cstate.eol_type === EOL_NL && c2 !== 10 /* \xa */ || cstate.eol_type === EOL_CRNL && c2 !== 10 /* \xa */ || cstate.eol_type === EOL_CR && c2 !== 13 /* \xd */) {
          throw ereport(21, $c, 1785, 'CopyReadLineText')(errcode(67240066), errmsg("end-of-copy marker does not match previous newline style"));
        }
        // If there is any data on this line before the \., complain.
        if (cstate.line_buf.len > 0 || prev_raw_ptr > cstate.input_buf_index) {
          throw ereport(21, $c, 1794, 'CopyReadLineText')(errcode(67240066), errmsg("end-of-copy marker is not alone on its line"));
        }
        // Discard the \. and newline, then report EOF.
        cstate.input_buf_index = input_buf_ptr;
        result = true; // report EOF
        break;
      } else {
        // If we are here, it means we found a backslash followed by
        // something other than a period.  In non-CSV mode, anything
        // after a backslash is special, so we skip over that second
        // character too.  If we didn't do that \\. would be
        // considered an eof-of copy, while in non-CSV mode it is a
        // literal backslash followed by a period.
        input_buf_ptr++;
      }
    }
  }
  // end of outer loop
  // Transfer any still-uncopied data to line_buf.
  {
    if (input_buf_ptr > cstate.input_buf_index) {
      appendBinaryStringInfo(cstate.line_buf, cstate.input_buf.$add(cstate.input_buf_index), input_buf_ptr - cstate.input_buf_index);
      cstate.input_buf_index = input_buf_ptr;
    }
  }
  return result;
}

/** Return decimal value for a hexadecimal digit */
export function GetDecimalFromHex(hex: number): number {
  if (__ctype_b_loc()[0][hex & 0xff] & _ISdigit) {
    return hex - 48 /* '0' */;
  } else {
    return pg_ascii_tolower(hex & 0xff) - 97 /* 'a' */ + 10;
  }
}

/**
 * Parse the current line into separate attributes (fields),
 * performing de-escaping as needed.
 *
 * The input is in line_buf.  We use attribute_buf to hold the result
 * strings.  cstate->raw_fields[k] is set to point to the k'th attribute
 * string, or NULL when the input matches the null marker string.
 * This array is expanded as necessary.
 *
 * (Note that the caller cannot check for nulls since the returned
 * string would be the post-de-escaping equivalent, which may look
 * the same as some valid data string.)
 *
 * delim is the column delimiter string (must be just one byte for now).
 * null_print is the null marker string.  Note that this is compared to
 * the pre-de-escaped input string.
 *
 * The return value is the number of fields actually read.
 */
export function CopyReadAttributesText(cstate: CopyFromStateData): number {
  let $tmp: Ptr;
  const delimc: number = cstate.opts.delim.$i8(0);
  let fieldno: number = 0;
  let output_ptr$: Mem = null, output_ptr = 0;
  let cur_ptr$: Mem = null, cur_ptr = 0;
  let line_end_ptr: Ptr = null;
  // We need a special case for zero-column tables: check that the input
  // line is empty, and return.
  if (cstate.max_fields <= 0) {
    if (cstate.line_buf.len !== 0) {
      throw ereport(21, $c, 1875, 'CopyReadAttributesText')(errcode(67240066), errmsg("extra data after last expected column"));
    }
    return 0;
  }
  resetStringInfo(cstate.attribute_buf);
  // The de-escaped attributes will certainly not be longer than the input
  // data line, so we can just force attribute_buf to be large enough and
  // then transfer data without any checks for enough space.  We need to do
  // it this way because enlarging attribute_buf mid-stream would invalidate
  // pointers already stored into cstate->raw_fields[].
  if (cstate.attribute_buf.maxlen <= cstate.line_buf.len) {
    enlargeStringInfo(cstate.attribute_buf, cstate.line_buf.len);
  }
  output_ptr$ = memOf($tmp = cstate.attribute_buf.data), output_ptr = offOf($tmp);
  // set pointer variables for loop
  cur_ptr$ = memOf($tmp = cstate.line_buf.data), cur_ptr = offOf($tmp);
  line_end_ptr = cstate.line_buf.data.$add(cstate.line_buf.len);
  // Outer loop iterates over fields
  fieldno = 0;
  for (;;) {
    let found_delim: boolean = false;
    let start_ptr: Ptr = null;
    let end_ptr: Ptr = null;
    let input_len: number = 0;
    let saw_non_ascii: boolean = false;
    // Make sure there is enough space for the next value
    if (fieldno >= cstate.max_fields) {
      cstate.max_fields = cstate.max_fields * 2;
      cstate.raw_fields = reallocArr(cstate.raw_fields, "ptr", cstate.max_fields * 8);
    }
    // Remember start of field on both input and output sides
    start_ptr = ptrTo(cur_ptr$, cur_ptr);
    cstate.raw_fields[fieldno] = ptrTo(output_ptr$, output_ptr);
    // Scan data for field.
    //
    // Note that in this loop, we are scanning to locate the end of field
    // and also speculatively performing de-escaping.  Once we find the
    // end-of-field, we can match the raw field contents against the null
    // marker string.  Only after that comparison fails do we know that
    // de-escaping is actually the right thing to do; therefore we *must
    // not* throw any syntax errors before we've done the null-marker
    // check.
    for (;;) {
      let c: number = 0;
      end_ptr = ptrTo(cur_ptr$, cur_ptr);
      if (cur_ptr >= line_end_ptr.$o) {
        break;
      }
      c = cur_ptr$.i8[cur_ptr++];
      if (c === delimc) {
        found_delim = true;
        break;
      }
      if (c === 92 /* '\' */) {
        if (cur_ptr >= line_end_ptr.$o) {
          break;
        }
        c = cur_ptr$.i8[cur_ptr++];
        switch (c) {
          case 48 /* '0' */:
          case 49 /* '1' */:
          case 50 /* '2' */:
          case 51 /* '3' */:
          case 52 /* '4' */:
          case 53 /* '5' */:
          case 54 /* '6' */:
          case 55 /* '7' */:
            {
              // handle \013
              let val: number = 0;
              val = c - 48 /* '0' */;
              if (cur_ptr < line_end_ptr.$o) {
                c = cur_ptr$.i8[cur_ptr];
                if (c >= 48 /* '0' */ && c <= 55 /* '7' */) {
                  cur_ptr++;
                  val = (val << 3) + (c - 48 /* '0' */);
                  if (cur_ptr < line_end_ptr.$o) {
                    c = cur_ptr$.i8[cur_ptr];
                    if (c >= 48 /* '0' */ && c <= 55 /* '7' */) {
                      cur_ptr++;
                      val = (val << 3) + (c - 48 /* '0' */);
                    }
                  }
                }
              }
              c = toInt8(val & 255);
              if (c === 0 /* \x0 */ || (c & 0xff & 0x80) !== 0) {
                saw_non_ascii = true;
              }
            }
            break;
          case 120 /* 'x' */:
            // Handle \x3F
            if (cur_ptr < line_end_ptr.$o) {
              let hexchar: number = cur_ptr$.i8[cur_ptr];
              if (__ctype_b_loc()[0][hexchar & 0xff] & _ISxdigit) {
                let val: number = GetDecimalFromHex(hexchar);
                cur_ptr++;
                if (cur_ptr < line_end_ptr.$o) {
                  hexchar = cur_ptr$.i8[cur_ptr];
                  if (__ctype_b_loc()[0][hexchar & 0xff] & _ISxdigit) {
                    cur_ptr++;
                    val = (val << 4) + GetDecimalFromHex(hexchar);
                  }
                }
                c = toInt8(val & 0xff);
                if (c === 0 /* \x0 */ || (c & 0xff & 0x80) !== 0) {
                  saw_non_ascii = true;
                }
              }
            }
            break;
          case 98 /* 'b' */:
            c = 8 /* \x8 */;
            break;
          case 102 /* 'f' */:
            c = 12 /* \xc */;
            break;
          case 110 /* 'n' */:
            c = 10 /* \xa */;
            break;
          case 114 /* 'r' */:
            c = 13 /* \xd */;
            break;
          case 116 /* 't' */:
            c = 9 /* \x9 */;
            break;
          case 118 /* 'v' */:
            c = 11 /* \xb */;
            break;
        }
        // in all other cases, take the char after '\'
        // literally
      }
      // Add c to output string
      output_ptr$.i8[output_ptr++] = c;
    }
    // Check whether raw input matched null marker
    input_len = end_ptr.$o - start_ptr.$o | 0;
    if (input_len === cstate.opts.null_print_len && strncmp(start_ptr, cstate.opts.null_print, input_len) === 0) {
      cstate.raw_fields[fieldno] = null;
    // Check whether raw input matched default marker
    } else if (fieldno < list_length(cstate.attnumlist) && cstate.opts.default_print !== null && input_len === cstate.opts.default_print_len && strncmp(start_ptr, cstate.opts.default_print, input_len) === 0) {
      // fieldno is 0-indexed and attnum is 1-indexed
      const m: number = list_nth_int(cstate.attnumlist, fieldno) - 1;
      if (cstate.defexprs[m] !== null) {
        // defaults contain entries for all physical attributes
        cstate.defaults[m] = true;
      } else {
        const tupDesc: TupleDescData = cstate.rel.rd_att;
        const att: FormData_pg_attribute = TupleDescAttr(tupDesc, m);
        throw ereport(21, $c, 2067, 'CopyReadAttributesText')(errcode(67240066), errmsg("unexpected default marker in COPY data"), errdetail("Column \"%s\" has no default value.", att.attname.data));
      }
    } else {
      // At this point we know the field is supposed to contain data.
      //
      // If we de-escaped any non-7-bit-ASCII chars, make sure the
      // resulting string is valid data for the db encoding.
      if (saw_non_ascii) {
        const fld: Ptr = cstate.raw_fields[fieldno];
        pg_verifymbstr(fld, output_ptr - fld.$o | 0, false);
      }
    }
    // Terminate attribute value in output area
    output_ptr$.i8[output_ptr++] = 0 /* \x0 */;
    fieldno++;
    // Done if we hit EOL instead of a delim
    if (!found_delim) {
      break;
    }
  }
  // Clean up state of attribute_buf
  output_ptr--;
  cstate.attribute_buf.len = output_ptr - cstate.attribute_buf.data.$o | 0;
  return fieldno;
}

/**
 * Parse the current line into separate attributes (fields),
 * performing de-escaping as needed.  This has exactly the same API as
 * CopyReadAttributesText, except we parse the fields according to
 * "standard" (i.e. common) CSV usage.
 */
export function CopyReadAttributesCSV(cstate: CopyFromStateData): number {
  let $tmp: Ptr;
  let found_delim: boolean = false;
  let saw_quote: boolean = false;
  let start_ptr: Ptr = null;
  let end_ptr: Ptr = null;
  let input_len: number = 0;
  const delimc: number = cstate.opts.delim.$i8(0);
  const quotec: number = cstate.opts.quote.$i8(0);
  const escapec: number = cstate.opts.escape.$i8(0);
  let fieldno: number = 0;
  let output_ptr$: Mem = null, output_ptr = 0;
  let cur_ptr$: Mem = null, cur_ptr = 0;
  let line_end_ptr: Ptr = null;
  // We need a special case for zero-column tables: check that the input
  // line is empty, and return.
  if (cstate.max_fields <= 0) {
    if (cstate.line_buf.len !== 0) {
      throw ereport(21, $c, 2131, 'CopyReadAttributesCSV')(errcode(67240066), errmsg("extra data after last expected column"));
    }
    return 0;
  }
  resetStringInfo(cstate.attribute_buf);
  // The de-escaped attributes will certainly not be longer than the input
  // data line, so we can just force attribute_buf to be large enough and
  // then transfer data without any checks for enough space.  We need to do
  // it this way because enlarging attribute_buf mid-stream would invalidate
  // pointers already stored into cstate->raw_fields[].
  if (cstate.attribute_buf.maxlen <= cstate.line_buf.len) {
    enlargeStringInfo(cstate.attribute_buf, cstate.line_buf.len);
  }
  output_ptr$ = memOf($tmp = cstate.attribute_buf.data), output_ptr = offOf($tmp);
  // set pointer variables for loop
  cur_ptr$ = memOf($tmp = cstate.line_buf.data), cur_ptr = offOf($tmp);
  line_end_ptr = cstate.line_buf.data.$add(cstate.line_buf.len);
  // Outer loop iterates over fields
  fieldno = 0;
  for (;;) {
    endfield: {
      found_delim = false;
      saw_quote = false;
      // Make sure there is enough space for the next value
      if (fieldno >= cstate.max_fields) {
        cstate.max_fields = cstate.max_fields * 2;
        cstate.raw_fields = reallocArr(cstate.raw_fields, "ptr", cstate.max_fields * 8);
      }
      // Remember start of field on both input and output sides
      start_ptr = ptrTo(cur_ptr$, cur_ptr);
      cstate.raw_fields[fieldno] = ptrTo(output_ptr$, output_ptr);
      // Scan data for field,
      //
      // The loop starts in "not quote" mode and then toggles between that
      // and "in quote" mode. The loop exits normally if it is in "not
      // quote" mode and a delimiter or line end is seen.
      for (;;) {
        let c: number = 0;
        // Not in quote
        for (;;) {
          end_ptr = ptrTo(cur_ptr$, cur_ptr);
          if (cur_ptr >= line_end_ptr.$o) {
            break endfield;
          }
          c = cur_ptr$.i8[cur_ptr++];
          // unquoted field delimiter
          if (c === delimc) {
            found_delim = true;
            break endfield;
          }
          // start of quoted field (or part of field)
          if (c === quotec) {
            saw_quote = true;
            break;
          }
          // Add c to output string
          output_ptr$.i8[output_ptr++] = c;
        }
        // In quote
        for (;;) {
          end_ptr = ptrTo(cur_ptr$, cur_ptr);
          if (cur_ptr >= line_end_ptr.$o) {
            throw ereport(21, $c, 2215, 'CopyReadAttributesCSV')(errcode(67240066), errmsg("unterminated CSV quoted field"));
          }
          c = cur_ptr$.i8[cur_ptr++];
          // escape within a quoted field
          if (c === escapec) {
            // peek at the next char if available, and escape it if it
            // is an escape char or a quote char
            if (cur_ptr < line_end_ptr.$o) {
              const nextc: number = cur_ptr$.i8[cur_ptr];
              if (nextc === escapec || nextc === quotec) {
                output_ptr$.i8[output_ptr++] = nextc;
                cur_ptr++;
                continue;
              }
            }
          }
          // end of quoted field. Must do this test after testing for
          // escape in case quote char and escape char are the same
          // (which is the common case).
          if (c === quotec) {
            break;
          }
          // Add c to output string
          output_ptr$.i8[output_ptr++] = c;
        }
      }
    }
    // Terminate attribute value in output area
    output_ptr$.i8[output_ptr++] = 0 /* \x0 */;
    // Check whether raw input matched null marker
    input_len = end_ptr.$o - start_ptr.$o | 0;
    if (!saw_quote && input_len === cstate.opts.null_print_len && strncmp(start_ptr, cstate.opts.null_print, input_len) === 0) {
      cstate.raw_fields[fieldno] = null;
    // Check whether raw input matched default marker
    } else if (fieldno < list_length(cstate.attnumlist) && cstate.opts.default_print !== null && input_len === cstate.opts.default_print_len && strncmp(start_ptr, cstate.opts.default_print, input_len) === 0) {
      // fieldno is 0-index and attnum is 1-index
      const m: number = list_nth_int(cstate.attnumlist, fieldno) - 1;
      if (cstate.defexprs[m] !== null) {
        // defaults contain entries for all physical attributes
        cstate.defaults[m] = true;
      } else {
        const tupDesc: TupleDescData = cstate.rel.rd_att;
        const att: FormData_pg_attribute = TupleDescAttr(tupDesc, m);
        throw ereport(21, $c, 2282, 'CopyReadAttributesCSV')(errcode(67240066), errmsg("unexpected default marker in COPY data"), errdetail("Column \"%s\" has no default value.", att.attname.data));
      }
    }
    fieldno++;
    // Done if we hit EOL instead of a delim
    if (!found_delim) {
      break;
    }
  }
  // Clean up state of attribute_buf
  output_ptr--;
  cstate.attribute_buf.len = output_ptr - cstate.attribute_buf.data.$o | 0;
  return fieldno;
}

/** Read a binary attribute */
export function CopyReadBinaryAttribute(cstate: CopyFromStateData, flinfo: FmgrInfo, typioparam: Oid, typmod: number, isnull: Arr<boolean>): Datum {
  const fld_size = [0];
  let result: Datum = 0;
  if (!CopyGetInt32(cstate, fld_size)) {
    throw ereport(21, $c, 2317, 'CopyReadBinaryAttribute')(errcode(67240066), errmsg("unexpected EOF in COPY data"));
  }
  if (fld_size[0] === -1) {
    isnull[0] = true;
    return ReceiveFunctionCall(flinfo, null, typioparam, typmod);
  }
  if (fld_size[0] < 0) {
    throw ereport(21, $c, 2326, 'CopyReadBinaryAttribute')(errcode(67240066), errmsg("invalid field size"));
  }
  // reset attribute_buf to empty, and load raw data in it
  resetStringInfo(cstate.attribute_buf);
  enlargeStringInfo(cstate.attribute_buf, fld_size[0]);
  if (CopyReadBinaryData(cstate, cstate.attribute_buf.data, fld_size[0]) !== fld_size[0]) {
    throw ereport(21, $c, 2336, 'CopyReadBinaryAttribute')(errcode(67240066), errmsg("unexpected EOF in COPY data"));
  }
  cstate.attribute_buf.len = fld_size[0];
  cstate.attribute_buf.data.$put(fld_size[0], 0 /* \x0 */);
  // Call the column type's binary input converter
  result = ReceiveFunctionCall(flinfo, cstate.attribute_buf, typioparam, typmod);
  // Trouble if it didn't eat the whole buffer
  if (cstate.attribute_buf.cursor !== cstate.attribute_buf.len) {
    throw ereport(21, $c, 2349, 'CopyReadBinaryAttribute')(errcode(50462850), errmsg("incorrect binary data format"));
  }
  isnull[0] = false;
  return result;
}
