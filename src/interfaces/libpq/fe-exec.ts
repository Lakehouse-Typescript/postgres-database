// fe-exec.c
//   functions related to sending a query down to the backend
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-exec.c
import { pg_char_to_encoding_private } from '../../common/encnames.ts';
import { pg_encoding_mblen, pg_encoding_mblen_or_incomplete, pg_encoding_set_invalid, pg_encoding_verifymbchar, pg_encoding_verifymbstr } from '../../common/wchar.ts';
import { pg_add_size_overflow } from '../../include/common/int.inline.ts';
import { PGEVT_RESULTCOPY, PGEVT_RESULTDESTROY, PGEventResultCopy, PGEventResultDestroy } from '../../include/interfaces/libpq/libpq-events.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { PqMsg_Bind, PqMsg_Close, PqMsg_CopyData, PqMsg_CopyDone, PqMsg_CopyFail, PqMsg_Describe, PqMsg_Execute, PqMsg_Flush, PqMsg_Parse, PqMsg_Query, PqMsg_Sync } from '../../include/libpq/protocol.ts';
import { PG_SQL_ASCII } from '../../include/mb/pg_wchar.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { InvalidOid, PG_DIAG_MESSAGE_PRIMARY, PG_DIAG_SEVERITY, PG_DIAG_SEVERITY_NONLOCALIZED } from '../../include/postgres_ext.ts';
import { INT_MAX, SIZE_MAX, _ISdigit } from '../../include/system.ts';
import { libpq_append_conn_error, pqCheckOutBufferSpace, pqFlush, pqPutInt, pqPutMsgEnd, pqPutMsgStart, pqPutc, pqPutnchar, pqPuts, pqReadData, pqWait } from './fe-misc.ts';
import { pqBuildErrorMessage3, pqEndcopy3, pqFunctionCall3, pqGetCopyData3, pqGetline3, pqGetlineAsync3, pqParseInput3 } from './fe-protocol3.ts';
import { PQfireResultCreateEvents } from './libpq-events.ts';
import { CONNECTION_BAD, CONNECTION_OK, PGRES_COMMAND_OK, PGRES_COPY_BOTH, PGRES_COPY_IN, PGRES_COPY_OUT, PGRES_EMPTY_QUERY, PGRES_FATAL_ERROR, PGRES_NONFATAL_ERROR, PGRES_PIPELINE_ABORTED, PGRES_PIPELINE_SYNC, PGRES_SINGLE_TUPLE, PGRES_TUPLES_CHUNK, PGRES_TUPLES_OK, PG_COPYRES_ATTRS, PG_COPYRES_EVENTS, PG_COPYRES_NOTICEHOOKS, PG_COPYRES_TUPLES, PGresAttDesc, PQ_PIPELINE_ABORTED, PQ_PIPELINE_OFF, PQ_PIPELINE_ON, PQ_QUERY_PARAM_MAX_LIMIT } from './libpq-fe.ts';
import { NULL_LEN, OUTBUFFER_THRESHOLD, PGASYNC_BUSY, PGASYNC_COPY_BOTH, PGASYNC_COPY_IN, PGASYNC_COPY_OUT, PGASYNC_IDLE, PGASYNC_PIPELINE_IDLE, PGASYNC_READY, PGASYNC_READY_MORE, PGEvent, PGMessageField, PGQUERY_CLOSE, PGQUERY_DESCRIBE, PGQUERY_EXTENDED, PGQUERY_PREPARE, PGQUERY_SIMPLE, PGQUERY_SYNC, PG_BOOL_NO, PG_BOOL_YES, PGcmdQueueEntry, PGdataValue, PGresAttValue, PGresParamDesc, PGresult, PGresult_data, pgParameterStatus } from './libpq-int.ts';
import { appendPQExpBufferStr, initPQExpBuffer, resetPQExpBuffer, termPQExpBuffer } from './pqexpbuffer.ts';
import { pg_tolower } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Layout, Mem, Ptr, Struct, VaList, allocOf, allocSome, byteArray, charArray, elemAt, memOf, memcpy, newArray, newBytes, offOf, ptrTo, rawOf, reallocArr, struct, toInt8 } from '../../runtime/c.ts';
import { __ctype_b_loc, atoi, free, malloc, realloc, strcmp, strcpy, strdup, strlen, strncmp, strnlen, strspn, strtoul } from '../../runtime/libc.ts';
import { pg_sprintf, pg_vsnprintf, sscanf } from '../../runtime/printf.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ExecStatusType, PGContextVisibility, PGVerbosity, PGnotify, PQArgBlock } from './libpq-fe.ts';
import type { PGNoticeHooks, PGconn } from './libpq-int.ts';

export const PGRESULT_ALIGN_BOUNDARY = 8;
export const PGRESULT_SEP_ALLOC_THRESHOLD = 1024;
export const PGRESULT_BLOCK_OVERHEAD = 8;
export const PGRESULT_DATA_BLOCKSIZE = 2048;

// keep this in same order as ExecStatusType in libpq-fe.h
export const pgresStatus: Arr<Ptr> = [$("PGRES_EMPTY_QUERY"), $("PGRES_COMMAND_OK"), $("PGRES_TUPLES_OK"), $("PGRES_COPY_OUT"), $("PGRES_COPY_IN"), $("PGRES_BAD_RESPONSE"), $("PGRES_NONFATAL_ERROR"), $("PGRES_FATAL_ERROR"), $("PGRES_COPY_BOTH"), $("PGRES_SINGLE_TUPLE"), $("PGRES_PIPELINE_SYNC"), $("PGRES_PIPELINE_ABORTED"), $("PGRES_TUPLES_CHUNK")];

// We return this if we're unable to make a PGresult at all
export const OOM_result: PGresult = struct(PGresult, { resultStatus: PGRES_FATAL_ERROR, client_encoding: PG_SQL_ASCII, errMsg: $("out of memory\n") });

// static state needed by PQescapeString and PQescapeBytea; initialize to
// values that result in backward-compatible behavior
export let static_client_encoding: number = PG_SQL_ASCII;
export function set_static_client_encoding(v: number): number { return (static_client_encoding = v); }

export let static_std_strings: boolean = false;
export function set_static_std_strings(v: boolean): boolean { return (static_std_strings = v); }

// Space management for PGresult.
//
// Formerly, libpq did a separate malloc() for each field of each tuple
// returned by a query.  This was remarkably expensive --- malloc/free
// consumed a sizable part of the application's runtime.  And there is
// no real need to keep track of the fields separately, since they will
// all be freed together when the PGresult is released.  So now, we grab
// large blocks of storage from malloc and allocate space for query data
// within these blocks, using a trivially simple allocator.  This reduces
// the number of malloc/free calls dramatically, and it also avoids
// fragmentation of the malloc storage arena.
// The PGresult structure itself is still malloc'd separately.  We could
// combine it with the first allocation block, but that would waste space
// for the common case that no extra storage is actually needed (that is,
// the SQL command did not return tuples).
//
// We also malloc the top-level array of tuple pointers separately, because
// we need to be able to enlarge it via realloc, and our trivial space
// allocator doesn't handle that effectively.  (Too bad the FE/BE protocol
// doesn't tell us up front how many tuples will be returned.)
// All other subsidiary storage for a PGresult is kept in PGresult_data blocks
// of size PGRESULT_DATA_BLOCKSIZE.  The overhead at the start of each block
// is just a link to the next one, if any.  Free-space management info is
// kept in the owning PGresult.
// A query returning a small amount of data will thus require three malloc
// calls: one for the PGresult, one for the tuples pointer array, and one
// PGresult_data block.
//
// Only the most recently allocated PGresult_data block is a candidate to
// have more stuff added to it --- any extra space left over in older blocks
// is wasted.  We could be smarter and search the whole chain, but the point
// here is to be simple and fast.  Typical applications do not keep a PGresult
// around very long anyway, so some wasted space within one is not a problem.
//
// Tuning constants for the space allocator are:
// PGRESULT_DATA_BLOCKSIZE: size of a standard allocation block, in bytes
// PGRESULT_ALIGN_BOUNDARY: assumed alignment requirement for binary data
// PGRESULT_SEP_ALLOC_THRESHOLD: objects bigger than this are given separate
//  blocks, instead of being crammed into a regular allocation block.
// Requirements for correct function are:
// PGRESULT_ALIGN_BOUNDARY must be a multiple of the alignment requirements
//   of all machine data types.  (Currently this is set from configure
//   tests, so it should be OK automatically.)
// PGRESULT_SEP_ALLOC_THRESHOLD + PGRESULT_BLOCK_OVERHEAD <=
//     PGRESULT_DATA_BLOCKSIZE
//   pqResultAlloc assumes an object smaller than the threshold will fit
//   in a new block.
// The amount of space wasted at the end of a block could be as much as
// PGRESULT_SEP_ALLOC_THRESHOLD, so it doesn't pay to make that too large.

// from configure

/**
 * PQmakeEmptyPGresult
 *  returns a newly allocated, initialized PGresult with given status.
 *  If conn is not NULL and status indicates an error, the conn's
 *  errorMessage is copied.  Also, any PGEvents are copied from the conn.
 *
 * Note: the logic to copy the conn's errorMessage is now vestigial;
 * no internal caller uses it.  However, that behavior is documented for
 * outside callers, so we'd better keep it.
 */
export function PQmakeEmptyPGresult(conn: PGconn, status: ExecStatusType): PGresult {
  let result: PGresult = null;
  result = new PGresult();
  if (result === null) {
    return null;
  }
  result.ntups = 0;
  result.numAttributes = 0;
  result.attDescs = null;
  result.tuples = null;
  result.tupArrSize = 0;
  result.numParameters = 0;
  result.paramDescs = null;
  result.resultStatus = status;
  result.cmdStatus.$put(0, 0 /* \x0 */);
  result.binary = 0;
  result.events = null;
  result.nEvents = 0;
  result.errMsg = null;
  result.errFields = null;
  result.errQuery = null;
  result.null_field.$put(0, 0 /* \x0 */);
  result.curBlock = null;
  result.curOffset = 0;
  result.spaceLeft = 0;
  result.memorySize = PGresult.$size;
  if (conn) {
    // copy connection data we might need for operations on PGresult
    result.noticeHooks.$set(conn.noticeHooks);
    result.client_encoding = conn.client_encoding;
    // consider copying conn's errorMessage
    switch (status) {
      case PGRES_EMPTY_QUERY:
      case PGRES_COMMAND_OK:
      case PGRES_TUPLES_OK:
      case PGRES_COPY_OUT:
      case PGRES_COPY_IN:
      case PGRES_COPY_BOTH:
      case PGRES_SINGLE_TUPLE:
      case PGRES_TUPLES_CHUNK:
        // non-error cases
        break;
      default:
        // we intentionally do not use or modify errorReported here
        pqSetResultError(result, conn.errorMessage, 0);
        break;
    }
    // copy events last; result must be valid if we need to PQclear
    if (conn.nEvents > 0) {
      result.events = dupEvents(conn.events, conn.nEvents, result.memorySize$);
      if (result.events === null) {
        PQclear(result);
        return null;
      }
      result.nEvents = conn.nEvents;
    }
  } else {
    // defaults...
    result.noticeHooks.noticeRec = null;
    result.noticeHooks.noticeRecArg = null;
    result.noticeHooks.noticeProc = null;
    result.noticeHooks.noticeProcArg = null;
    result.client_encoding = PG_SQL_ASCII;
  }
  return result;
}

/**
 * PQsetResultAttrs
 *
 * Set the attributes for a given result.  This function fails if there are
 * already attributes contained in the provided result.  The call is
 * ignored if numAttributes is zero or attDescs is NULL.  If the
 * function fails, it returns zero.  If the function succeeds, it
 * returns a non-zero value.
 */
export function PQsetResultAttrs(res: PGresult, numAttributes: number, attDescs: PGresAttDesc): number {
  let i: number = 0;
  // Fail if argument is NULL or OOM_result
  if (res === null || res === OOM_result) {
    return 0;
  }
  // If attrs already exist, they cannot be overwritten.
  if (res.numAttributes > 0) {
    return 0;
  }
  // ignore no-op request
  if (numAttributes <= 0 || attDescs === null) {
    return 1;
  }
  res.attDescs = PGresAttDesc.of(PQresultAlloc(res, numAttributes * PGresAttDesc.$size));
  if (res.attDescs === null) {
    return 0;
  }
  res.numAttributes = numAttributes;
  memcpy(res.attDescs, attDescs, numAttributes * PGresAttDesc.$size);
  // deep-copy the attribute names, and determine format
  res.binary = 1;
  for (i = 0; i < res.numAttributes; i++) {
    if (PGresAttDesc.at(res.attDescs, i).name) {
      PGresAttDesc.at(res.attDescs, i).name = pqResultStrdup(res, PGresAttDesc.at(res.attDescs, i).name);
    } else {
      PGresAttDesc.at(res.attDescs, i).name = res.null_field;
    }
    if (PGresAttDesc.at(res.attDescs, i).name === null) {
      return 0;
    }
    if (PGresAttDesc.at(res.attDescs, i).format === 0) {
      res.binary = 0;
    }
  }
  return 1;
}

/**
 * PQcopyResult
 *
 * Returns a deep copy of the provided 'src' PGresult, which cannot be NULL.
 * The 'flags' argument controls which portions of the result will or will
 * NOT be copied.  The created result is always put into the
 * PGRES_TUPLES_OK status.  The source result error message is not copied,
 * although cmdStatus is.
 *
 * To set custom attributes, use PQsetResultAttrs.  That function requires
 * that there are no attrs contained in the result, so to use that
 * function you cannot use the PG_COPYRES_ATTRS or PG_COPYRES_TUPLES
 * options with this function.
 *
 * Options:
 *  PG_COPYRES_ATTRS - Copy the source result's attributes
 *
 *  PG_COPYRES_TUPLES - Copy the source result's tuples.  This implies
 *  copying the attrs, seeing how the attrs are needed by the tuples.
 *
 *  PG_COPYRES_EVENTS - Copy the source result's events.
 *
 *  PG_COPYRES_NOTICEHOOKS - Copy the source result's notice hooks.
 */
export function PQcopyResult(src: PGresult, flags: number): PGresult {
  let dest: PGresult = null;
  let i: number = 0;
  if (src === null) {
    return null;
  }
  dest = PQmakeEmptyPGresult(null, PGRES_TUPLES_OK);
  if (dest === null) {
    return null;
  }
  // Always copy these over.  Is cmdStatus really useful here?
  dest.client_encoding = src.client_encoding;
  strcpy(dest.cmdStatus, src.cmdStatus);
  // Wants attrs?
  if (flags & (PG_COPYRES_ATTRS | PG_COPYRES_TUPLES)) {
    if (PQsetResultAttrs(dest, src.numAttributes, src.attDescs) === 0) {
      PQclear(dest);
      return null;
    }
  }
  // Wants to copy tuples?
  if (flags & PG_COPYRES_TUPLES) {
    let tup: number = 0;
    let field: number = 0;
    for (tup = 0; tup < src.ntups; tup++) {
      for (field = 0; field < src.numAttributes; field++) {
        if (PQsetvalue(dest, tup, field, PGresAttValue.at(src.tuples[tup], field).value, PGresAttValue.at(src.tuples[tup], field).len) === 0) {
          PQclear(dest);
          return null;
        }
      }
    }
  }
  // Wants to copy notice hooks?
  if (flags & PG_COPYRES_NOTICEHOOKS) {
    dest.noticeHooks.$set(src.noticeHooks);
  }
  // Wants to copy PGEvents?
  if ((flags & PG_COPYRES_EVENTS) !== 0 && src.nEvents > 0) {
    dest.events = dupEvents(src.events, src.nEvents, dest.memorySize$);
    if (dest.events === null) {
      PQclear(dest);
      return null;
    }
    dest.nEvents = src.nEvents;
  }
  // Okay, trigger PGEVT_RESULTCOPY event
  for (i = 0; i < dest.nEvents; i++) {
    // We don't fire events that had some previous failure
    if (PGEvent.at(src.events, i).resultInitialized) {
      const evt = new PGEventResultCopy();
      evt.src = src;
      evt.dest = dest;
      if (PGEvent.at(dest.events, i).proc(PGEVT_RESULTCOPY, evt, PGEvent.at(dest.events, i).passThrough)) {
        PGEvent.at(dest.events, i).resultInitialized = true;
      }
    }
  }
  return dest;
}

/**
 * Copy an array of PGEvents (with no extra space for more).
 * Does not duplicate the event instance data, sets this to NULL.
 * Also, the resultInitialized flags are all cleared.
 * The total space allocated is added to *memSize.
 */
export function dupEvents(events: PGEvent, count: number, memSize: Arr<number>): PGEvent {
  let newEvents: PGEvent = null;
  let msize: number = 0;
  let i: number = 0;
  if (events === null || count <= 0) {
    return null;
  }
  msize = count * PGEvent.$size;
  newEvents = allocSome(PGEvent, msize);
  if (newEvents === null) {
    return null;
  }
  for (i = 0; i < count; i++) {
    PGEvent.at(newEvents, i).proc = PGEvent.at(events, i).proc;
    PGEvent.at(newEvents, i).passThrough = PGEvent.at(events, i).passThrough;
    PGEvent.at(newEvents, i).data = null;
    PGEvent.at(newEvents, i).resultInitialized = false;
    PGEvent.at(newEvents, i).name = strdup(PGEvent.at(events, i).name);
    if (PGEvent.at(newEvents, i).name === null) {
      while (--i >= 0) {
        free(PGEvent.at(newEvents, i).name);
      }
      free(newEvents);
      return null;
    }
    msize += strlen(PGEvent.at(events, i).name) + 1;
  }
  memSize[0] += msize;
  return newEvents;
}

/**
 * Sets the value for a tuple field.  The tup_num must be less than or
 * equal to PQntuples(res).  If it is equal, a new tuple is created and
 * added to the result.
 * Returns a non-zero value for success and zero for failure.
 * (On failure, we report the specific problem via pqInternalNotice.)
 */
export function PQsetvalue(res: PGresult, tup_num: number, field_num: number, value: Ptr, len: number): number {
  let attval: PGresAttValue = null;
  let errmsg = [null] as Arr<Ptr>;
  fail: {
    errmsg[0] = null;
    // Fail if argument is NULL or OOM_result
    if (res === null || res === OOM_result) {
      return 0;
    }
    // Invalid field_num?
    if (check_field_number(res, field_num) === 0) {
      return 0;
    }
    // Invalid tup_num, must be <= ntups
    if (tup_num < 0 || tup_num > res.ntups) {
      pqInternalNotice(res.noticeHooks, "row number %d is out of range 0..%d", tup_num, res.ntups);
      return 0;
    }
    // need to allocate a new tuple?
    if (tup_num === res.ntups) {
      let tup: PGresAttValue = null;
      let i: number = 0;
      tup = PGresAttValue.of(pqResultAlloc(res, res.numAttributes * PGresAttValue.$size, true));
      if (tup === null) {
        break fail;
      }
      // initialize each column to NULL
      for (i = 0; i < res.numAttributes; i++) {
        PGresAttValue.at(tup, i).len = NULL_LEN;
        PGresAttValue.at(tup, i).value = res.null_field;
      }
      // add it to the array
      if (!pqAddTuple(res, tup, errmsg)) {
        break fail;
      }
    }
    attval = PGresAttValue.at(res.tuples[tup_num], field_num);
    // treat either NULL_LEN or NULL value pointer as a NULL field
    if (len === NULL_LEN || value === null) {
      attval.len = NULL_LEN;
      attval.value = res.null_field;
    } else if (len <= 0) {
      attval.len = 0;
      attval.value = res.null_field;
    } else {
      attval.value = pqResultAlloc(res, len + 1, true);
      if (attval.value === null) {
        break fail;
      }
      attval.len = len;
      memcpy(attval.value, value, len);
      attval.value.$put(len, 0 /* \x0 */);
    }
    return 1;
  }
  // Report failure via pqInternalNotice.  If preceding code didn't provide
  // an error message, assume "out of memory" was meant.
  if (errmsg[0] === null) {
    errmsg[0] = $("out of memory");
  }
  pqInternalNotice(res.noticeHooks, "%s", errmsg[0]);
  return 0;
}

/**
 * pqResultAlloc - exported routine to allocate local storage in a PGresult.
 *
 * We force all such allocations to be maxaligned, since we don't know
 * whether the value might be binary.
 */
export function PQresultAlloc(res: PGresult, nBytes: number): any {
  // Fail if argument is NULL or OOM_result
  if (res === null || res === OOM_result) {
    return null;
  }
  return pqResultAlloc(res, nBytes, true);
}

/**
 * pqResultAlloc -
 *   Allocate subsidiary storage for a PGresult.
 *
 * nBytes is the amount of space needed for the object.
 * If isBinary is true, we assume that we need to align the object on
 * a machine allocation boundary.
 * If isBinary is false, we assume the object is a char string and can
 * be allocated on any byte boundary.
 */
export function pqResultAlloc(res: PGresult, nBytes: number, isBinary: boolean): any {
  let space: Ptr = null;
  let block: PGresult_data = null;
  if (res === null) {
    return null;
  }
  if (nBytes <= 0) {
    return res.null_field;
  }
  // If alignment is needed, round up the current position to an alignment
  // boundary.
  if (isBinary) {
    const offset: number = res.curOffset % PGRESULT_ALIGN_BOUNDARY;
    if (offset) {
      res.curOffset += PGRESULT_ALIGN_BOUNDARY - offset;
      res.spaceLeft -= PGRESULT_ALIGN_BOUNDARY - offset;
    }
  }
  // If there's enough space in the current block, no problem.
  if (nBytes <= res.spaceLeft) {
    space = res.curBlock.space.$add(res.curOffset);
    res.curOffset = res.curOffset + nBytes | 0;
    res.spaceLeft = res.spaceLeft - nBytes | 0;
    return space;
  }
  // If the requested object is very large, give it its own block; this
  // avoids wasting what might be most of the current block to start a new
  // block.  (We'd have to special-case requests bigger than the block size
  // anyway.)  The object is always given binary alignment in this case.
  if (nBytes >= PGRESULT_SEP_ALLOC_THRESHOLD) {
    let alloc_size: number = 0;
    // Don't wrap around with overly large requests.
    if (nBytes > 18446744073709551607) {
      return null;
    }
    alloc_size = nBytes + PGRESULT_BLOCK_OVERHEAD;
    block = PGresult_data.alloc(alloc_size);
    if (block === null) {
      return null;
    }
    res.memorySize += alloc_size;
    space = block.space.$add(PGRESULT_BLOCK_OVERHEAD);
    if (res.curBlock) {
      // Tuck special block below the active block, so that we don't
      // have to waste the free space in the active block.
      block.next = res.curBlock.next;
      res.curBlock.next = block;
    } else {
      // Must set up the new block as the first active block.
      block.next = null;
      res.curBlock = block;
      res.spaceLeft = 0; // be sure it's marked full
    }
    return space;
  }
  // Otherwise, start a new block.
  block = PGresult_data.alloc(PGRESULT_DATA_BLOCKSIZE);
  if (block === null) {
    return null;
  }
  res.memorySize += 2048;
  block.next = res.curBlock;
  res.curBlock = block;
  if (isBinary) {
    // object needs full alignment
    res.curOffset = PGRESULT_BLOCK_OVERHEAD;
    res.spaceLeft = PGRESULT_DATA_BLOCKSIZE - PGRESULT_BLOCK_OVERHEAD;
  } else {
    // we can cram it right after the overhead pointer
    res.curOffset = PGresult_data.$size;
    res.spaceLeft = PGRESULT_DATA_BLOCKSIZE - PGresult_data.$size;
  }
  space = block.space.$add(res.curOffset);
  res.curOffset = res.curOffset + nBytes | 0;
  res.spaceLeft = res.spaceLeft - nBytes | 0;
  return space;
}

/**
 * PQresultMemorySize -
 *   Returns total space allocated for the PGresult.
 */
export function PQresultMemorySize(res: PGresult): number {
  if (res === null) {
    return 0;
  }
  return res.memorySize;
}

/**
 * pqResultStrdup -
 *   Like strdup, but the space is subsidiary PGresult space.
 */
export function pqResultStrdup(res: PGresult, str: Ptr): Ptr {
  const space: Ptr = pqResultAlloc(res, strlen(str) + 1, false);
  if (space) {
    strcpy(space, str);
  }
  return space;
}

/**
 * pqSetResultError -
 *   assign a new error message to a PGresult
 *
 * Copy text from errorMessage buffer beginning at given offset
 * (it's caller's responsibility that offset is valid)
 */
export function pqSetResultError(res: PGresult, errorMessage: PQExpBufferData, offset: number): void {
  let msg: Ptr = null;
  if (res === null) {
    return;
  }
  // We handle two OOM scenarios here.  The errorMessage buffer might be
  // marked "broken" due to having previously failed to allocate enough
  // memory for the message, or it might be fine but pqResultStrdup fails
  // and returns NULL.  In either case, just make res->errMsg point directly
  // at a constant "out of memory" string.
  if (!(errorMessage === null || errorMessage.maxlen === 0)) {
    msg = pqResultStrdup(res, errorMessage.data.$add(offset));
  } else {
    msg = null;
  }
  if (msg) {
    res.errMsg = msg;
  } else {
    res.errMsg = $("out of memory\n");
  }
}

/**
 * PQclear -
 *   free's the memory associated with a PGresult
 */
export function PQclear(res: PGresult): void {
  let block: PGresult_data = null;
  let i: number = 0;
  // As a convenience, do nothing for a NULL pointer
  if (res === null) {
    return;
  }
  // Also, do nothing if the argument is OOM_result
  if (res === OOM_result) {
    return;
  }
  // Close down any events we may have
  for (i = 0; i < res.nEvents; i++) {
    // only send DESTROY to successfully-initialized event procs
    if (PGEvent.at(res.events, i).resultInitialized) {
      const evt = new PGEventResultDestroy();
      evt.result = res;
      PGEvent.at(res.events, i).proc(PGEVT_RESULTDESTROY, evt, PGEvent.at(res.events, i).passThrough);
    }
    free(PGEvent.at(res.events, i).name);
  }
  free(res.events);
  // Free all the subsidiary blocks
  while ((block = res.curBlock) !== null) {
    res.curBlock = block.next;
    free(block);
  }
  // Free the top-level tuple pointer array
  free(res.tuples);
  // zero out the pointer fields to catch programming errors
  res.attDescs = null;
  res.tuples = null;
  res.paramDescs = null;
  res.errFields = null;
  res.events = null;
  res.nEvents = 0;
  // res->curBlock was zeroed out earlier
  // Free the PGresult structure itself
  free(res);
}

/**
 * Handy subroutine to deallocate any partially constructed async result.
 *
 * Any "saved" result gets cleared too.
 */
export function pqClearAsyncResult(conn: PGconn): void {
  PQclear(conn.result);
  conn.result = null;
  conn.error_result = false;
  PQclear(conn.saved_result);
  conn.saved_result = null;
}

/**
 * pqSaveErrorResult -
 *   remember that we have an error condition
 *
 * In much of libpq, reporting an error just requires appending text to
 * conn->errorMessage and returning a failure code to one's caller.
 * Where returning a failure code is impractical, instead call this
 * function to remember that an error needs to be reported.
 *
 * (It might seem that appending text to conn->errorMessage should be
 * sufficient, but we can't rely on that working under out-of-memory
 * conditions.  The OOM hazard is also why we don't try to make a new
 * PGresult right here.)
 */
export function pqSaveErrorResult(conn: PGconn): void {
  // Drop any pending result ...
  pqClearAsyncResult(conn);
  // ... and set flag to remember to make an error result later
  conn.error_result = true;
}

/**
 * pqSaveWriteError -
 *   report a write failure
 *
 * As above, after appending conn->write_err_msg to whatever other error we
 * have.  This is used when we've detected a write failure and have exhausted
 * our chances of reporting something else instead.
 */
export function pqSaveWriteError(conn: PGconn): void {
  // If write_err_msg is null because of previous strdup failure, do what we
  // can.  (It's likely our machinations here will get OOM failures as well,
  // but might as well try.)
  if (conn.write_err_msg) {
    appendPQExpBufferStr(conn.errorMessage, conn.write_err_msg);
    // Avoid possibly appending the same message twice
    conn.write_err_msg.$put(0, 0 /* \x0 */);
  } else {
    libpq_append_conn_error(conn, "write to server failed");
  }
  pqSaveErrorResult(conn);
}

/**
 * pqPrepareAsyncResult -
 *   prepare the current async result object for return to the caller
 *
 * If there is not already an async result object, build an error object
 * using whatever is in conn->errorMessage.  In any case, clear the async
 * result storage, and update our notion of how much error text has been
 * returned to the application.
 *
 * Note that in no case (not even OOM) do we return NULL.
 */
export function pqPrepareAsyncResult(conn: PGconn): PGresult {
  let res: PGresult = null;
  res = conn.result;
  if (res) {
    // If the pre-existing result is an ERROR (presumably something
    // received from the server), assume that it represents whatever is in
    // conn->errorMessage, and advance errorReported.
    if (res.resultStatus === PGRES_FATAL_ERROR) {
      conn.errorReported = conn.errorMessage.len | 0;
    }
  } else {
    // We get here after internal-to-libpq errors.  We should probably
    // always have error_result = true, but if we don't, gin up some error
    // text.
    if (!conn.error_result) {
      libpq_append_conn_error(conn, "no error text available");
    }
    // Paranoia: be sure errorReported offset is sane
    if (conn.errorReported < 0 || conn.errorReported >= conn.errorMessage.len) {
      conn.errorReported = 0;
    }
    // Make a PGresult struct for the error.  We temporarily lie about the
    // result status, so that PQmakeEmptyPGresult doesn't uselessly copy
    // all of conn->errorMessage.
    res = PQmakeEmptyPGresult(conn, PGRES_EMPTY_QUERY);
    if (res) {
      // Report whatever new error text we have, and advance
      // errorReported.
      res.resultStatus = PGRES_FATAL_ERROR;
      pqSetResultError(res, conn.errorMessage, conn.errorReported);
      conn.errorReported = conn.errorMessage.len | 0;
    } else {
      // Ouch, not enough memory for a PGresult.  Fortunately, we have a
      // card up our sleeve: we can use the static OOM_result.  Casting
      // away const here is a bit ugly, but it seems best to declare
      // OOM_result as const, in hopes it will be allocated in read-only
      // storage.
      res = OOM_result;
      // Don't advance errorReported.  Perhaps we'll be able to report
      // the text later.
    }
  }
  // Replace conn->result with saved_result, if any.  In the normal case
  // there isn't a saved result and we're just dropping ownership of the
  // current result.  In partial-result mode this restores the situation to
  // what it was before we created the current partial result.
  conn.result = conn.saved_result;
  conn.error_result = false; // saved_result is never an error
  conn.saved_result = null;
  return res;
}

/**
 * pqInternalNotice - produce an internally-generated notice message
 *
 * A format string and optional arguments can be passed.  Note that we do
 * libpq_gettext() here, so callers need not.
 *
 * The supplied text is taken as primary message (ie., it should not include
 * a trailing newline, and should not be more than one line).
 */
export function pqInternalNotice(hooks: PGNoticeHooks, fmt: Ptr | string, ...$args: any[]): void {
  let args: VaList = null;
  let res: PGresult = null;
  if (hooks.noticeRec === null) {
    return; // nobody home to receive notice?
  }
  // Format the message
  args = new VaList($args);
  const msgBuf = newBytes(1024);
  pg_vsnprintf(msgBuf, 1024, fmt, args);
  void 0;
  msgBuf.$m.i8[msgBuf.$o + 1023] = 0 /* \x0 */; // make real sure it's terminated
  // Make a PGresult to pass to the notice receiver
  res = PQmakeEmptyPGresult(null, PGRES_NONFATAL_ERROR);
  if (res === null) {
    return;
  }
  res.noticeHooks.$set(hooks);
  // Set up fields of notice.
  pqSaveMessageField(res, PG_DIAG_MESSAGE_PRIMARY, msgBuf);
  pqSaveMessageField(res, PG_DIAG_SEVERITY, $("NOTICE"));
  pqSaveMessageField(res, PG_DIAG_SEVERITY_NONLOCALIZED, $("NOTICE"));
  // XXX should provide a SQLSTATE too?
  // Result text is always just the primary message + newline.  If we can't
  // allocate it, substitute "out of memory", as in pqSetResultError.
  res.errMsg = pqResultAlloc(res, strlen(msgBuf) + 2, false);
  if (res.errMsg) {
    pg_sprintf(res.errMsg, "%s\n", msgBuf);
  } else {
    res.errMsg = $("out of memory\n");
  }
  // Pass to receiver, then free it.
  res.noticeHooks.noticeRec(res.noticeHooks.noticeRecArg, res);
  PQclear(res);
}

/**
 * pqAddTuple
 *   add a row pointer to the PGresult structure, growing it if necessary
 *   Returns true if OK, false if an error prevented adding the row
 *
 * On error, *errmsgp can be set to an error string to be returned.
 * If it is left NULL, the error is presumed to be "out of memory".
 */
export function pqAddTuple(res: PGresult, tup: PGresAttValue, errmsgp: Arr<Ptr>): boolean {
  if (res.ntups >= res.tupArrSize) {
    // Try to grow the array.
    //
    // We can use realloc because shallow copying of the structure is
    // okay. Note that the first time through, res->tuples is NULL. While
    // ANSI says that realloc() should act like malloc() in that case,
    // some old C libraries (like SunOS 4.1.x) coredump instead. On
    // failure realloc is supposed to return NULL without damaging the
    // existing allocation. Note that the positions beyond res->ntups are
    // garbage, not necessarily NULL.
    let newSize: number = 0;
    let newTuples: Arr<PGresAttValue> = null;
    // Since we use integers for row numbers, we can't support more than
    // INT_MAX rows.  Make sure we allow that many, though.
    if (res.tupArrSize <= Math.trunc(INT_MAX / 2)) {
      newSize = res.tupArrSize > 0 ? res.tupArrSize * 2 : 128;
    } else if (res.tupArrSize < INT_MAX) {
      newSize = INT_MAX;
    } else {
      errmsgp[0] = $("PGresult cannot support more than INT_MAX tuples");
      return false;
    }
    // Also, on 32-bit platforms we could, in theory, overflow size_t even
    // before newSize gets to INT_MAX.  (In practice we'd doubtless hit
    // OOM long before that, but let's check.)
    if (res.tuples === null) {
      newTuples = newArray(newSize, null);
    } else {
      newTuples = reallocArr(res.tuples, "ptr", newSize * 8);
    }
    if (newTuples === null) {
      return false; // malloc or realloc failed
    }
    res.memorySize += (newSize - res.tupArrSize) * 8;
    res.tupArrSize = newSize;
    res.tuples = newTuples;
  }
  res.tuples[res.ntups] = tup;
  res.ntups++;
  return true;
}

/** pqSaveMessageField - save one field of an error or notice message */
export function pqSaveMessageField(res: PGresult, code: number, value: Ptr): void {
  let pfield: PGMessageField = null;
  pfield = PGMessageField.of(pqResultAlloc(res, 9 /* contents */ + strlen(value) + 1, true));
  if (pfield === null) {
    return; // out of memory?
  }
  pfield.code = code;
  strcpy(pfield.contents, value);
  pfield.next = res.errFields;
  res.errFields = pfield;
}

/**
 * pqSaveParameterStatus - remember parameter status sent by backend
 *
 * Returns 1 on success, 0 on out-of-memory.  (Note that on out-of-memory, we
 * have already released the old value of the parameter, if any.  The only
 * really safe way to recover is to terminate the connection.)
 */
export function pqSaveParameterStatus(conn: PGconn, name: Ptr, value: Ptr): number {
  let $tmp: Ptr;
  let pstatus: pgParameterStatus = null;
  let prev: pgParameterStatus = null;
  // Forget any old information about the parameter
  for (pstatus = conn.pstatus, prev = null; pstatus !== null; prev = pstatus, pstatus = pstatus.next) {
    if (strcmp(pstatus.name, name) === 0) {
      if (prev) {
        prev.next = pstatus.next;
      } else {
        conn.pstatus = pstatus.next;
      }
      free(pstatus); // frees name and value strings too
      break;
    }
  }
  // Store new info as a single malloc block
  pstatus = allocOf(pgParameterStatus, pgParameterStatus.$size + strlen(name) + strlen(value) + 2);
  if (pstatus) {
    let ptr$: Mem = null, ptr = 0;
    ptr$ = memOf($tmp = rawOf(pstatus).$add(pgParameterStatus.$size)), ptr = offOf($tmp);
    pstatus.name = ptrTo(ptr$, ptr);
    strcpy(ptrTo(ptr$, ptr), name);
    ptr += strlen(name) + 1;
    pstatus.value = ptrTo(ptr$, ptr);
    strcpy(ptrTo(ptr$, ptr), value);
    pstatus.next = conn.pstatus;
    conn.pstatus = pstatus;
  } else {
    // out of memory
    return 0;
  }
  // Save values of settings that are of interest to libpq in fields of the
  // PGconn object.  We keep client_encoding and standard_conforming_strings
  // in static variables as well, so that PQescapeString and PQescapeBytea
  // can behave somewhat sanely (at least in single-connection-using
  // programs).
  if (strcmp(name, $("client_encoding")) === 0) {
    conn.client_encoding = pg_char_to_encoding_private(value);
    // if we don't recognize the encoding name, fall back to SQL_ASCII
    if (conn.client_encoding < 0) {
      conn.client_encoding = PG_SQL_ASCII;
    }
    static_client_encoding = conn.client_encoding;
  } else if (strcmp(name, $("standard_conforming_strings")) === 0) {
    conn.std_strings = strcmp(value, $("on")) === 0;
    static_std_strings = conn.std_strings;
  } else if (strcmp(name, $("server_version")) === 0) {
    // We convert the server version to numeric form.
    let cnt: number = 0;
    const vmaj = [0];
    const vmin = [0];
    const vrev = [0];
    cnt = sscanf(value, "%d.%d.%d", vmaj, vmin, vrev);
    if (cnt === 3) {
      // old style, e.g. 9.6.1
      conn.sversion = (100 * vmaj[0] + vmin[0]) * 100 + vrev[0];
    } else if (cnt === 2) {
      if (vmaj[0] >= 10) {
        // new style, e.g. 10.1
        conn.sversion = 10000 * vmaj[0] + vmin[0];
      } else {
        // old style without minor version, e.g. 9.6devel
        conn.sversion = (100 * vmaj[0] + vmin[0]) * 100;
      }
    } else if (cnt === 1) {
      // new style without minor version, e.g. 10devel
      conn.sversion = 10000 * vmaj[0];
    } else {
      conn.sversion = 0; // unknown
    }
  } else if (strcmp(name, $("default_transaction_read_only")) === 0) {
    conn.default_transaction_read_only = (strcmp(value, $("on")) === 0 ? PG_BOOL_YES : PG_BOOL_NO) >>> 0;
  } else if (strcmp(name, $("in_hot_standby")) === 0) {
    conn.in_hot_standby = (strcmp(value, $("on")) === 0 ? PG_BOOL_YES : PG_BOOL_NO) >>> 0;
  } else if (strcmp(name, $("scram_iterations")) === 0) {
    conn.scram_sha_256_iterations = atoi(value);
  }
  return 1;
}

/**
 * pqRowProcessor
 *   Add the received row to the current async result (conn->result).
 *   Returns 1 if OK, 0 if error occurred.
 *
 * On error, *errmsgp can be set to an error string to be returned.
 * (Such a string should already be translated via libpq_gettext().)
 * If it is left NULL, the error is presumed to be "out of memory".
 */
export function pqRowProcessor(conn: PGconn, errmsgp: Arr<Ptr>): number {
  let res: PGresult = conn.result;
  const nfields: number = res.numAttributes;
  const columns: PGdataValue = conn.rowBuf;
  let tup: PGresAttValue = null;
  let i: number = 0;
  // In partial-result mode, if we don't already have a partial PGresult
  // then make one by cloning conn->result (which should hold the correct
  // result metadata by now).  Then the original conn->result is moved over
  // to saved_result so that we can re-use it as a reference for future
  // partial results.  The saved result will become active again after
  // pqPrepareAsyncResult() returns the partial result to the application.
  if (conn.partialResMode && conn.saved_result === null) {
    // Copy everything that should be in the result at this point
    res = PQcopyResult(res, PG_COPYRES_ATTRS | PG_COPYRES_EVENTS | PG_COPYRES_NOTICEHOOKS);
    if (res === null) {
      return 0;
    }
    // Change result status to appropriate special value
    res.resultStatus = (conn.singleRowMode ? PGRES_SINGLE_TUPLE : PGRES_TUPLES_CHUNK) >>> 0;
    // And stash it as the active result
    conn.saved_result = conn.result;
    conn.result = res;
  }
  // Basically we just allocate space in the PGresult for each field and
  // copy the data over.
  //
  // Note: on malloc failure, we return 0 leaving *errmsgp still NULL, which
  // caller will take to mean "out of memory".  This is preferable to trying
  // to set up such a message here, because evidently there's not enough
  // memory for gettext() to do anything.
  tup = PGresAttValue.of(pqResultAlloc(res, nfields * PGresAttValue.$size, true));
  if (tup === null) {
    return 0;
  }
  for (i = 0; i < nfields; i++) {
    const clen: number = PGdataValue.at(columns, i).len;
    if (clen < 0) {
      // null field
      PGresAttValue.at(tup, i).len = NULL_LEN;
      PGresAttValue.at(tup, i).value = res.null_field;
    } else {
      const isbinary: boolean = PGresAttDesc.at(res.attDescs, i).format !== 0;
      let val: Ptr = null;
      val = pqResultAlloc(res, clen + 1, isbinary);
      if (val === null) {
        return 0;
      }
      // copy and zero-terminate the data (even if it's binary)
      memcpy(val, PGdataValue.at(columns, i).value, clen);
      val.$m.i8[val.$o + clen] = 0 /* \x0 */;
      PGresAttValue.at(tup, i).len = clen;
      PGresAttValue.at(tup, i).value = val;
    }
  }
  // And add the tuple to the PGresult's tuple array
  if (!pqAddTuple(res, tup, errmsgp)) {
    return 0;
  }
  // Success.  In partial-result mode, if we have enough rows then make the
  // result available to the client immediately.
  if (conn.partialResMode && res.ntups >= conn.maxChunkSize) {
    conn.asyncStatus = PGASYNC_READY_MORE;
  }
  return 1;
}

/**
 * pqAllocCmdQueueEntry
 *   Get a command queue entry for caller to fill.
 *
 * If the recycle queue has a free element, that is returned; if not, a
 * fresh one is allocated.  Caller is responsible for adding it to the
 * command queue (pqAppendCmdQueueEntry) once the struct is filled in, or
 * releasing the memory (pqRecycleCmdQueueEntry) if an error occurs.
 *
 * If allocation fails, sets the error message and returns NULL.
 */
export function pqAllocCmdQueueEntry(conn: PGconn): PGcmdQueueEntry {
  let entry: PGcmdQueueEntry = null;
  if (conn.cmd_queue_recycle === null) {
    entry = new PGcmdQueueEntry();
    if (entry === null) {
      libpq_append_conn_error(conn, "out of memory");
      return null;
    }
  } else {
    entry = conn.cmd_queue_recycle;
    conn.cmd_queue_recycle = entry.next;
  }
  entry.next = null;
  entry.query = null;
  return entry;
}

/**
 * pqAppendCmdQueueEntry
 *   Append a caller-allocated entry to the command queue, and update
 *   conn->asyncStatus to account for it.
 *
 * The query itself must already have been put in the output buffer by the
 * caller.
 */
export function pqAppendCmdQueueEntry(conn: PGconn, entry: PGcmdQueueEntry): void {
  if (conn.cmd_queue_head === null) {
    conn.cmd_queue_head = entry;
  } else {
    conn.cmd_queue_tail.next = entry;
  }
  conn.cmd_queue_tail = entry;
  switch (conn.pipelineStatus) {
    case PQ_PIPELINE_OFF:
    case PQ_PIPELINE_ON:
      // When not in pipeline aborted state, if there's a result ready
      // to be consumed, let it be so (that is, don't change away from
      // READY or READY_MORE); otherwise set us busy to wait for
      // something to arrive from the server.
      if (conn.asyncStatus === PGASYNC_IDLE) {
        conn.asyncStatus = PGASYNC_BUSY;
      }
      break;
    case PQ_PIPELINE_ABORTED:
      // In aborted pipeline state, we don't expect anything from the
      // server (since we don't send any queries that are queued).
      // Therefore, if IDLE then do what PQgetResult would do to let
      // itself consume commands from the queue; if we're in any other
      // state, we don't have to do anything.
      if (conn.asyncStatus === PGASYNC_IDLE || conn.asyncStatus === PGASYNC_PIPELINE_IDLE) {
        pqPipelineProcessQueue(conn);
      }
      break;
  }
}

/**
 * pqRecycleCmdQueueEntry
 *   Push a command queue entry onto the freelist.
 */
export function pqRecycleCmdQueueEntry(conn: PGconn, entry: PGcmdQueueEntry): void {
  if (entry === null) {
    return;
  }
  // recyclable entries should not have a follow-on command
  if (entry.query) {
    free(entry.query);
    entry.query = null;
  }
  entry.next = conn.cmd_queue_recycle;
  conn.cmd_queue_recycle = entry;
}

/**
 * PQsendQuery
 *  Submit a query, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 *
 * PQsendQueryContinue is a non-exported version that behaves identically
 * except that it doesn't reset conn->errorMessage.
 */
export function PQsendQuery(conn: PGconn, query: Ptr): number {
  return PQsendQueryInternal(conn, query, true);
}

export function PQsendQueryContinue(conn: PGconn, query: Ptr): number {
  return PQsendQueryInternal(conn, query, false);
}

export function PQsendQueryInternal(conn: PGconn, query: Ptr, newQuery: boolean): number {
  let entry: PGcmdQueueEntry = null;
  sendFailed: {
    entry = null;
    if (!PQsendQueryStart(conn, newQuery)) {
      return 0;
    }
    // check the argument
    if (query === null) {
      libpq_append_conn_error(conn, "command string is a null pointer");
      return 0;
    }
    if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
      libpq_append_conn_error(conn, "%s not allowed in pipeline mode", "PQsendQuery");
      return 0;
    }
    entry = pqAllocCmdQueueEntry(conn);
    if (entry === null) {
      return 0; // error msg already set
    }
    // Send the query message(s)
    // construct the outgoing Query message
    if (pqPutMsgStart(PqMsg_Query, conn) < 0 || pqPuts(query, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      // error message should be set up already
      pqRecycleCmdQueueEntry(conn, entry);
      return 0;
    }
    // remember we are using simple query protocol
    entry.queryclass = PGQUERY_SIMPLE;
    // and remember the query text too, if possible
    entry.query = strdup(query);
    // Give the data a push.  In nonblock mode, don't complain if we're unable
    // to send it all; PQgetResult() will do any additional flushing needed.
    if (pqFlush(conn) < 0) {
      break sendFailed;
    }
    // OK, it's launched!
    pqAppendCmdQueueEntry(conn, entry);
    return 1;
  }
  pqRecycleCmdQueueEntry(conn, entry);
  // error message should be set up already
  return 0;
}

/**
 * PQsendQueryParams
 *   Like PQsendQuery, but use extended query protocol so we can pass parameters
 */
export function PQsendQueryParams(conn: PGconn, command: Ptr, nParams: number, paramTypes: Arr<Oid>, paramValues: Arr<Ptr>, paramLengths: Arr<number>, paramFormats: Arr<number>, resultFormat: number): number {
  if (!PQsendQueryStart(conn, true)) {
    return 0;
  }
  // check the arguments
  if (command === null) {
    libpq_append_conn_error(conn, "command string is a null pointer");
    return 0;
  }
  if (nParams < 0 || nParams > PQ_QUERY_PARAM_MAX_LIMIT) {
    libpq_append_conn_error(conn, "number of parameters must be between 0 and %d", PQ_QUERY_PARAM_MAX_LIMIT);
    return 0;
  }
  return PQsendQueryGuts(conn, command, $(""), nParams, paramTypes, paramValues, paramLengths, paramFormats, resultFormat);
  // use unnamed statement
}

/**
 * PQsendPrepare
 *  Submit a Parse message, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 */
export function PQsendPrepare(conn: PGconn, stmtName: Ptr, query: Ptr, nParams: number, paramTypes: Arr<Oid>): number {
  let entry: PGcmdQueueEntry = null;
  sendFailed: {
    entry = null;
    if (!PQsendQueryStart(conn, true)) {
      return 0;
    }
    // check the arguments
    if (stmtName === null) {
      libpq_append_conn_error(conn, "statement name is a null pointer");
      return 0;
    }
    if (query === null) {
      libpq_append_conn_error(conn, "command string is a null pointer");
      return 0;
    }
    if (nParams < 0 || nParams > PQ_QUERY_PARAM_MAX_LIMIT) {
      libpq_append_conn_error(conn, "number of parameters must be between 0 and %d", PQ_QUERY_PARAM_MAX_LIMIT);
      return 0;
    }
    entry = pqAllocCmdQueueEntry(conn);
    if (entry === null) {
      return 0; // error msg already set
    }
    // construct the Parse message
    if (pqPutMsgStart(PqMsg_Parse, conn) < 0 || pqPuts(stmtName, conn) < 0 || pqPuts(query, conn) < 0) {
      break sendFailed;
    }
    if (nParams > 0 && paramTypes !== null) {
      let i: number = 0;
      if (pqPutInt(nParams, 2, conn) < 0) {
        break sendFailed;
      }
      for (i = 0; i < nParams; i++) {
        if (pqPutInt(paramTypes[i] | 0, 4, conn) < 0) {
          break sendFailed;
        }
      }
    } else {
      if (pqPutInt(0, 2, conn) < 0) {
        break sendFailed;
      }
    }
    if (pqPutMsgEnd(conn) < 0) {
      break sendFailed;
    }
    // Add a Sync, unless in pipeline mode.
    if (conn.pipelineStatus === PQ_PIPELINE_OFF) {
      if (pqPutMsgStart(PqMsg_Sync, conn) < 0 || pqPutMsgEnd(conn) < 0) {
        break sendFailed;
      }
    }
    // remember we are doing just a Parse
    entry.queryclass = PGQUERY_PREPARE;
    // and remember the query text too, if possible
    // if insufficient memory, query just winds up NULL
    entry.query = strdup(query);
    // Give the data a push (in pipeline mode, only if we're past the size
    // threshold).  In nonblock mode, don't complain if we're unable to send
    // it all; PQgetResult() will do any additional flushing needed.
    if (pqPipelineFlush(conn) < 0) {
      break sendFailed;
    }
    // OK, it's launched!
    pqAppendCmdQueueEntry(conn, entry);
    return 1;
  }
  pqRecycleCmdQueueEntry(conn, entry);
  // error message should be set up already
  return 0;
}

/**
 * PQsendQueryPrepared
 *   Like PQsendQuery, but execute a previously prepared statement,
 *   using extended query protocol so we can pass parameters
 */
export function PQsendQueryPrepared(conn: PGconn, stmtName: Ptr, nParams: number, paramValues: Arr<Ptr>, paramLengths: Arr<number>, paramFormats: Arr<number>, resultFormat: number): number {
  if (!PQsendQueryStart(conn, true)) {
    return 0;
  }
  // check the arguments
  if (stmtName === null) {
    libpq_append_conn_error(conn, "statement name is a null pointer");
    return 0;
  }
  if (nParams < 0 || nParams > PQ_QUERY_PARAM_MAX_LIMIT) {
    libpq_append_conn_error(conn, "number of parameters must be between 0 and %d", PQ_QUERY_PARAM_MAX_LIMIT);
    return 0;
  }
  return PQsendQueryGuts(conn, null, stmtName, nParams, null, paramValues, paramLengths, paramFormats, resultFormat);
  // no command to parse
  // no param types
}

/**
 * PQsendQueryStart
 * Common startup code for PQsendQuery and sibling routines
 */
export function PQsendQueryStart(conn: PGconn, newQuery: boolean): boolean {
  if (conn === null) {
    return false;
  }
  // If this is the beginning of a query cycle, reset the error state.
  // However, in pipeline mode with something already queued, the error
  // buffer belongs to that command and we shouldn't clear it.
  if (newQuery && conn.cmd_queue_head === null) {
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  }
  // Don't try to send if we know there's no live connection.
  if (conn.status !== CONNECTION_OK) {
    libpq_append_conn_error(conn, "no connection to the server");
    return false;
  }
  // Can't send while already busy, either, unless enqueuing for later
  if (conn.asyncStatus !== PGASYNC_IDLE && conn.pipelineStatus === PQ_PIPELINE_OFF) {
    libpq_append_conn_error(conn, "another command is already in progress");
    return false;
  }
  if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
    // When enqueuing commands we don't change much of the connection
    // state since it's already in use for the current command. The
    // connection state will get updated when pqPipelineProcessQueue()
    // advances to start processing the queued message.
    //
    // Just make sure we can safely enqueue given the current connection
    // state. We can enqueue behind another queue item, or behind a
    // non-queue command (one that sends its own sync), but we can't
    // enqueue if the connection is in a copy state.
    switch (conn.asyncStatus) {
      case PGASYNC_IDLE:
      case PGASYNC_PIPELINE_IDLE:
      case PGASYNC_READY:
      case PGASYNC_READY_MORE:
      case PGASYNC_BUSY:
        // ok to queue
        break;
      case PGASYNC_COPY_IN:
      case PGASYNC_COPY_OUT:
      case PGASYNC_COPY_BOTH:
        libpq_append_conn_error(conn, "cannot queue commands during COPY");
        return false;
    }
  } else {
    // This command's results will come in immediately. Initialize async
    // result-accumulation state
    pqClearAsyncResult(conn);
    // reset partial-result mode
    conn.partialResMode = false;
    conn.singleRowMode = false;
    conn.maxChunkSize = 0;
  }
  // ready to send command message
  return true;
}

/**
 * PQsendQueryGuts
 *   Common code for sending a query with extended query protocol
 *   PQsendQueryStart should be done already
 *
 * command may be NULL to indicate we use an already-prepared statement
 */
export function PQsendQueryGuts(conn: PGconn, command: Ptr, stmtName: Ptr, nParams: number, paramTypes: Arr<Oid>, paramValues: Arr<Ptr>, paramLengths: Arr<number>, paramFormats: Arr<number>, resultFormat: number): number {
  let i: number = 0;
  let entry: PGcmdQueueEntry = null;
  sendFailed: {
    entry = pqAllocCmdQueueEntry(conn);
    if (entry === null) {
      return 0; // error msg already set
    }
    // We will send Parse (if needed), Bind, Describe Portal, Execute, Sync
    // (if not in pipeline mode), using specified statement name and the
    // unnamed portal.
    if (command) {
      // construct the Parse message
      if (pqPutMsgStart(PqMsg_Parse, conn) < 0 || pqPuts(stmtName, conn) < 0 || pqPuts(command, conn) < 0) {
        break sendFailed;
      }
      if (nParams > 0 && paramTypes !== null) {
        if (pqPutInt(nParams, 2, conn) < 0) {
          break sendFailed;
        }
        for (i = 0; i < nParams; i++) {
          if (pqPutInt(paramTypes[i] | 0, 4, conn) < 0) {
            break sendFailed;
          }
        }
      } else {
        if (pqPutInt(0, 2, conn) < 0) {
          break sendFailed;
        }
      }
      if (pqPutMsgEnd(conn) < 0) {
        break sendFailed;
      }
    }
    // Construct the Bind message
    if (pqPutMsgStart(PqMsg_Bind, conn) < 0 || pqPuts($(""), conn) < 0 || pqPuts(stmtName, conn) < 0) {
      break sendFailed;
    }
    // Send parameter formats
    if (nParams > 0 && paramFormats !== null) {
      if (pqPutInt(nParams, 2, conn) < 0) {
        break sendFailed;
      }
      for (i = 0; i < nParams; i++) {
        if (pqPutInt(paramFormats[i], 2, conn) < 0) {
          break sendFailed;
        }
      }
    } else {
      if (pqPutInt(0, 2, conn) < 0) {
        break sendFailed;
      }
    }
    if (pqPutInt(nParams, 2, conn) < 0) {
      break sendFailed;
    }
    // Send parameters
    for (i = 0; i < nParams; i++) {
      if (paramValues !== null && paramValues[i] !== null) {
        let nbytes: number = 0;
        if (paramFormats !== null && paramFormats[i] !== 0) {
          // binary parameter
          if (paramLengths) {
            nbytes = paramLengths[i];
          } else {
            libpq_append_conn_error(conn, "length must be given for binary parameter");
            break sendFailed;
          }
        } else {
          // text parameter, do not use paramLengths
          nbytes = strlen(paramValues[i]) | 0;
        }
        if (pqPutInt(nbytes, 4, conn) < 0 || pqPutnchar(paramValues[i], nbytes, conn) < 0) {
          break sendFailed;
        }
      } else {
        // take the param as NULL
        if (pqPutInt(-1, 4, conn) < 0) {
          break sendFailed;
        }
      }
    }
    if (pqPutInt(1, 2, conn) < 0 || pqPutInt(resultFormat, 2, conn) !== 0) {
      break sendFailed;
    }
    if (pqPutMsgEnd(conn) < 0) {
      break sendFailed;
    }
    // construct the Describe Portal message
    if (pqPutMsgStart(PqMsg_Describe, conn) < 0 || pqPutc(80 /* 'P' */, conn) < 0 || pqPuts($(""), conn) < 0 || pqPutMsgEnd(conn) < 0) {
      break sendFailed;
    }
    // construct the Execute message
    if (pqPutMsgStart(PqMsg_Execute, conn) < 0 || pqPuts($(""), conn) < 0 || pqPutInt(0, 4, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      break sendFailed;
    }
    // construct the Sync message if not in pipeline mode
    if (conn.pipelineStatus === PQ_PIPELINE_OFF) {
      if (pqPutMsgStart(PqMsg_Sync, conn) < 0 || pqPutMsgEnd(conn) < 0) {
        break sendFailed;
      }
    }
    // remember we are using extended query protocol
    entry.queryclass = PGQUERY_EXTENDED;
    // and remember the query text too, if possible
    // if insufficient memory, query just winds up NULL
    if (command) {
      entry.query = strdup(command);
    }
    // Give the data a push (in pipeline mode, only if we're past the size
    // threshold).  In nonblock mode, don't complain if we're unable to send
    // it all; PQgetResult() will do any additional flushing needed.
    if (pqPipelineFlush(conn) < 0) {
      break sendFailed;
    }
    // OK, it's launched!
    pqAppendCmdQueueEntry(conn, entry);
    return 1;
  }
  pqRecycleCmdQueueEntry(conn, entry);
  // error message should be set up already
  return 0;
}

/** Is it OK to change partial-result mode now? */
export function canChangeResultMode(conn: PGconn): boolean {
  // Only allow changing the mode when we have launched a query and not yet
  // received any results.
  if (conn === null) {
    return false;
  }
  if (conn.asyncStatus !== PGASYNC_BUSY) {
    return false;
  }
  if (conn.cmd_queue_head === null || conn.cmd_queue_head.queryclass !== PGQUERY_SIMPLE && conn.cmd_queue_head.queryclass !== PGQUERY_EXTENDED) {
    return false;
  }
  if (conn.result !== null || conn.error_result) {
    return false;
  }
  return true;
}

/** Select row-by-row processing mode */
export function PQsetSingleRowMode(conn: PGconn): number {
  if (canChangeResultMode(conn)) {
    conn.partialResMode = true;
    conn.singleRowMode = true;
    conn.maxChunkSize = 1;
    return 1;
  } else {
    return 0;
  }
}

/** Select chunked results processing mode */
export function PQsetChunkedRowsMode(conn: PGconn, chunkSize: number): number {
  if (chunkSize > 0 && canChangeResultMode(conn)) {
    conn.partialResMode = true;
    conn.singleRowMode = false;
    conn.maxChunkSize = chunkSize;
    return 1;
  } else {
    return 0;
  }
}

/**
 * Consume any available input from the backend
 * 0 return: some kind of trouble
 * 1 return: no problem
 */
export function PQconsumeInput(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  // for non-blocking connections try to flush the send-queue, otherwise we
  // may never get a response for something that may not have already been
  // sent because it's in our write buffer!
  if (conn.nonblocking) {
    if (pqFlush(conn) < 0) {
      return 0;
    }
  }
  // Load more data, if available. We do this no matter what state we are
  // in, since we are probably getting called because the application wants
  // to get rid of a read-select condition. Note that we will NOT block
  // waiting for more input.
  if (pqReadData(conn) < 0) {
    return 0;
  }
  // Parsing of the data waits till later.
  return 1;
}

/**
 * parseInput: if appropriate, parse input data from backend
 * until input is exhausted or a stopping state is reached.
 * Note that this function will NOT attempt to read more data from the backend.
 */
export function parseInput(conn: PGconn): void {
  pqParseInput3(conn);
}

/**
 * PQisBusy
 *  Return true if PQgetResult would block waiting for input.
 */
export function PQisBusy(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  // Parse any available data, if our state permits.
  parseInput(conn);
  // PQgetResult will return immediately in all states except BUSY.  Also,
  // if we've detected read EOF and dropped the connection, we can expect
  // that PQgetResult will fail immediately.  Note that we do *not* check
  // conn->write_failed here --- once that's become set, we know we have
  // trouble, but we need to keep trying to read until we have a complete
  // server message or detect read EOF.
  return +(conn.asyncStatus === PGASYNC_BUSY && conn.status !== CONNECTION_BAD);
}

/**
 * PQgetResult
 *   Get the next PGresult produced by a query.  Returns NULL if no
 *   query work remains or an error has occurred (e.g. out of
 *   memory).
 *
 *   In pipeline mode, once all the result of a query have been returned,
 *   PQgetResult returns NULL to let the user know that the next
 *   query is being processed.  At the end of the pipeline, returns a
 *   result with PQresultStatus(result) == PGRES_PIPELINE_SYNC.
 */
export function PQgetResult(conn: PGconn): PGresult {
  let res: PGresult = null;
  if (conn === null) {
    return null;
  }
  // Parse any available data, if our state permits.
  parseInput(conn);
  // If not ready to return something, block until we are.
  while (conn.asyncStatus === PGASYNC_BUSY) {
    let flushResult: number = 0;
    // If data remains unsent, send it.  Else we might be waiting for the
    // result of a command the backend hasn't even got yet.
    while ((flushResult = pqFlush(conn)) > 0) {
      if (pqWait(0, 1, conn)) {
        flushResult = -1;
        break;
      }
    }
    // Wait for some more data, and load it.  (Note: if the connection has
    // been lost, pqWait should return immediately because the socket
    // should be read-ready, either with the last server data or with an
    // EOF indication.  We expect therefore that this won't result in any
    // undue delay in reporting a previous write failure.)
    if (flushResult !== 0 || pqWait(1, 0, conn) !== 0 || pqReadData(conn) < 0) {
      // Report the error saved by pqWait or pqReadData
      pqSaveErrorResult(conn);
      conn.asyncStatus = PGASYNC_IDLE;
      return pqPrepareAsyncResult(conn);
    }
    // Parse it.
    parseInput(conn);
    // If we had a write error, but nothing above obtained a query result
    // or detected a read error, report the write error.
    if (conn.write_failed && conn.asyncStatus === PGASYNC_BUSY) {
      pqSaveWriteError(conn);
      conn.asyncStatus = PGASYNC_IDLE;
      return pqPrepareAsyncResult(conn);
    }
  }
  // Return the appropriate thing.
  switch (conn.asyncStatus) {
    case PGASYNC_IDLE:
      res = null; // query is complete
      break;
    case PGASYNC_PIPELINE_IDLE:
      // We're about to return the NULL that terminates the round of
      // results from the current query; prepare to send the results of
      // the next query, if any, when we're called next.  If there's no
      // next element in the command queue, this gets us in IDLE state.
      pqPipelineProcessQueue(conn);
      res = null; // query is complete
      break;
    case PGASYNC_READY:
      res = pqPrepareAsyncResult(conn);
      // Normally pqPrepareAsyncResult will have left conn->result
      // empty.  Otherwise, "res" must be a not-full PGRES_TUPLES_CHUNK
      // result, which we want to return to the caller while staying in
      // PGASYNC_READY state.  Then the next call here will return the
      // empty PGRES_TUPLES_OK result that was restored from
      // saved_result, after which we can proceed.
      if (conn.result) {
        break;
      }
      // Advance the queue as appropriate
      pqCommandQueueAdvance(conn, false, res.resultStatus === PGRES_PIPELINE_SYNC);
      if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
        // We're about to send the results of the current query.  Set
        // us idle now, and ...
        conn.asyncStatus = PGASYNC_PIPELINE_IDLE;
        // ... in cases when we're sending a pipeline-sync result,
        // move queue processing forwards immediately, so that next
        // time we're called, we're prepared to return the next result
        // received from the server.  In all other cases, leave the
        // queue state change for next time, so that a terminating
        // NULL result is sent.
        //
        // (In other words: we don't return a NULL after a pipeline
        // sync.)
        if (res.resultStatus === PGRES_PIPELINE_SYNC) {
          pqPipelineProcessQueue(conn);
        }
      } else {
        // Set the state back to BUSY, allowing parsing to proceed.
        conn.asyncStatus = PGASYNC_BUSY;
      }
      break;
    case PGASYNC_READY_MORE:
      res = pqPrepareAsyncResult(conn);
      // Set the state back to BUSY, allowing parsing to proceed.
      conn.asyncStatus = PGASYNC_BUSY;
      break;
    case PGASYNC_COPY_IN:
      res = getCopyResult(conn, PGRES_COPY_IN);
      break;
    case PGASYNC_COPY_OUT:
      res = getCopyResult(conn, PGRES_COPY_OUT);
      break;
    case PGASYNC_COPY_BOTH:
      res = getCopyResult(conn, PGRES_COPY_BOTH);
      break;
    default:
      libpq_append_conn_error(conn, "unexpected asyncStatus: %d", conn.asyncStatus | 0);
      pqSaveErrorResult(conn);
      conn.asyncStatus = PGASYNC_IDLE; // try to restore valid state
      res = pqPrepareAsyncResult(conn);
      break;
  }
  // Time to fire PGEVT_RESULTCREATE events, if there are any
  if (res !== null && res.nEvents > 0) {
    PQfireResultCreateEvents(conn, res);
  }
  return res;
}

/**
 * getCopyResult
 *   Helper for PQgetResult: generate result for COPY-in-progress cases
 */
export function getCopyResult(conn: PGconn, copytype: ExecStatusType): PGresult {
  // If the server connection has been lost, don't pretend everything is
  // hunky-dory; instead return a PGRES_FATAL_ERROR result, and reset the
  // asyncStatus to idle (corresponding to what we'd do if we'd detected I/O
  // error in the earlier steps in PQgetResult).  The text returned in the
  // result is whatever is in conn->errorMessage; we hope that was filled
  // with something relevant when the lost connection was detected.
  if (conn.status !== CONNECTION_OK) {
    pqSaveErrorResult(conn);
    conn.asyncStatus = PGASYNC_IDLE;
    return pqPrepareAsyncResult(conn);
  }
  // If we have an async result for the COPY, return that
  if (conn.result !== null && conn.result.resultStatus === copytype) {
    return pqPrepareAsyncResult(conn);
  }
  // Otherwise, invent a suitable PGresult
  return PQmakeEmptyPGresult(conn, copytype);
}

/**
 * PQexec
 *   send a query to the backend and package up the result in a PGresult
 *
 * If the query was not even sent, return NULL; conn->errorMessage is set to
 * a relevant message.
 * If the query was sent, a new PGresult is returned (which could indicate
 * either success or failure).
 * The user is responsible for freeing the PGresult via PQclear()
 * when done with it.
 */
export function PQexec(conn: PGconn, query: Ptr): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendQuery(conn, query) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQexecParams
 *   Like PQexec, but use extended query protocol so we can pass parameters
 */
export function PQexecParams(conn: PGconn, command: Ptr, nParams: number, paramTypes: Arr<Oid>, paramValues: Arr<Ptr>, paramLengths: Arr<number>, paramFormats: Arr<number>, resultFormat: number): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendQueryParams(conn, command, nParams, paramTypes, paramValues, paramLengths, paramFormats, resultFormat) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQprepare
 *   Creates a prepared statement by issuing a Parse message.
 *
 * If the query was not even sent, return NULL; conn->errorMessage is set to
 * a relevant message.
 * If the query was sent, a new PGresult is returned (which could indicate
 * either success or failure).
 * The user is responsible for freeing the PGresult via PQclear()
 * when done with it.
 */
export function PQprepare(conn: PGconn, stmtName: Ptr, query: Ptr, nParams: number, paramTypes: Arr<Oid>): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendPrepare(conn, stmtName, query, nParams, paramTypes) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQexecPrepared
 *   Like PQexec, but execute a previously prepared statement,
 *   using extended query protocol so we can pass parameters
 */
export function PQexecPrepared(conn: PGconn, stmtName: Ptr, nParams: number, paramValues: Arr<Ptr>, paramLengths: Arr<number>, paramFormats: Arr<number>, resultFormat: number): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendQueryPrepared(conn, stmtName, nParams, paramValues, paramLengths, paramFormats, resultFormat) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/** Common code for PQexec and sibling routines: prepare to send command */
export function PQexecStart(conn: PGconn): boolean {
  let result: PGresult = null;
  if (conn === null) {
    return false;
  }
  // Since this is the beginning of a query cycle, reset the error state.
  // However, in pipeline mode with something already queued, the error
  // buffer belongs to that command and we shouldn't clear it.
  if (conn.cmd_queue_head === null) {
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  }
  if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
    libpq_append_conn_error(conn, "synchronous command execution functions are not allowed in pipeline mode");
    return false;
  }
  // Silently discard any prior query result that application didn't eat.
  // This is probably poor design, but it's here for backward compatibility.
  while ((result = PQgetResult(conn)) !== null) {
    const resultStatus: ExecStatusType = result.resultStatus;
    PQclear(result); // only need its status
    if (resultStatus === PGRES_COPY_IN) {
      // get out of a COPY IN state
      if (PQputCopyEnd(conn, $("COPY terminated by new PQexec")) < 0) {
        return false;
      }
      // keep waiting to swallow the copy's failure message
    } else if (resultStatus === PGRES_COPY_OUT) {
      // Get out of a COPY OUT state: we just switch back to BUSY and
      // allow the remaining COPY data to be dropped on the floor.
      conn.asyncStatus = PGASYNC_BUSY;
      // keep waiting to swallow the copy's completion message
    } else if (resultStatus === PGRES_COPY_BOTH) {
      // We don't allow PQexec during COPY BOTH
      libpq_append_conn_error(conn, "PQexec not allowed during COPY BOTH");
      return false;
    }
    // check for loss of connection, too
    if (conn.status === CONNECTION_BAD) {
      return false;
    }
  }
  // OK to send a command
  return true;
}

/** Common code for PQexec and sibling routines: wait for command result */
export function PQexecFinish(conn: PGconn): PGresult {
  let result: PGresult = null;
  let lastResult: PGresult = null;
  // For backwards compatibility, return the last result if there are more
  // than one.  (We used to have logic here to concatenate successive error
  // messages, but now that happens automatically, since conn->errorMessage
  // will continue to accumulate errors throughout this loop.)
  //
  // We have to stop if we see copy in/out/both, however. We will resume
  // parsing after application performs the data transfer.
  //
  // Also stop if the connection is lost (else we'll loop infinitely).
  lastResult = null;
  while ((result = PQgetResult(conn)) !== null) {
    PQclear(lastResult);
    lastResult = result;
    if (result.resultStatus === PGRES_COPY_IN || result.resultStatus === PGRES_COPY_OUT || result.resultStatus === PGRES_COPY_BOTH || conn.status === CONNECTION_BAD) {
      break;
    }
  }
  return lastResult;
}

/**
 * PQdescribePrepared
 *   Obtain information about a previously prepared statement
 *
 * If the query was not even sent, return NULL; conn->errorMessage is set to
 * a relevant message.
 * If the query was sent, a new PGresult is returned (which could indicate
 * either success or failure).  On success, the PGresult contains status
 * PGRES_COMMAND_OK, and its parameter and column-heading fields describe
 * the statement's inputs and outputs respectively.
 * The user is responsible for freeing the PGresult via PQclear()
 * when done with it.
 */
export function PQdescribePrepared(conn: PGconn, stmt: Ptr): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendTypedCommand(conn, PqMsg_Describe, 83 /* 'S' */, stmt) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQdescribePortal
 *   Obtain information about a previously created portal
 *
 * This is much like PQdescribePrepared, except that no parameter info is
 * returned.  Note that at the moment, libpq doesn't really expose portals
 * to the client; but this can be used with a portal created by a SQL
 * DECLARE CURSOR command.
 */
export function PQdescribePortal(conn: PGconn, portal: Ptr): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendTypedCommand(conn, PqMsg_Describe, 80 /* 'P' */, portal) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQsendDescribePrepared
 *  Submit a Describe Statement command, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 */
export function PQsendDescribePrepared(conn: PGconn, stmt: Ptr): number {
  return PQsendTypedCommand(conn, PqMsg_Describe, 83 /* 'S' */, stmt);
}

/**
 * PQsendDescribePortal
 *  Submit a Describe Portal command, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 */
export function PQsendDescribePortal(conn: PGconn, portal: Ptr): number {
  return PQsendTypedCommand(conn, PqMsg_Describe, 80 /* 'P' */, portal);
}

/**
 * PQclosePrepared
 *   Close a previously prepared statement
 *
 * If the query was not even sent, return NULL; conn->errorMessage is set to
 * a relevant message.
 * If the query was sent, a new PGresult is returned (which could indicate
 * either success or failure).  On success, the PGresult contains status
 * PGRES_COMMAND_OK. The user is responsible for freeing the PGresult via
 * PQclear() when done with it.
 */
export function PQclosePrepared(conn: PGconn, stmt: Ptr): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendTypedCommand(conn, PqMsg_Close, 83 /* 'S' */, stmt) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQclosePortal
 *   Close a previously created portal
 *
 * This is exactly like PQclosePrepared, but for portals.  Note that at the
 * moment, libpq doesn't really expose portals to the client; but this can be
 * used with a portal created by a SQL DECLARE CURSOR command.
 */
export function PQclosePortal(conn: PGconn, portal: Ptr): PGresult {
  if (!PQexecStart(conn)) {
    return null;
  }
  if (PQsendTypedCommand(conn, PqMsg_Close, 80 /* 'P' */, portal) === 0) {
    return null;
  }
  return PQexecFinish(conn);
}

/**
 * PQsendClosePrepared
 *  Submit a Close Statement command, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 */
export function PQsendClosePrepared(conn: PGconn, stmt: Ptr): number {
  return PQsendTypedCommand(conn, PqMsg_Close, 83 /* 'S' */, stmt);
}

/**
 * PQsendClosePortal
 *  Submit a Close Portal command, but don't wait for it to finish
 *
 * Returns: 1 if successfully submitted
 *     0 if error (conn->errorMessage is set)
 */
export function PQsendClosePortal(conn: PGconn, portal: Ptr): number {
  return PQsendTypedCommand(conn, PqMsg_Close, 80 /* 'P' */, portal);
}

/**
 * PQsendTypedCommand
 *  Common code to send a Describe or Close command
 *
 * Available options for "command" are
 *  PqMsg_Close for Close; or
 *  PqMsg_Describe for Describe.
 *
 * Available options for "type" are
 *  'S' to run a command on a prepared statement; or
 *  'P' to run a command on a portal.
 *
 * Returns 1 on success and 0 on failure.
 */
export function PQsendTypedCommand(conn: PGconn, command: number, type: number, target: Ptr): number {
  let entry: PGcmdQueueEntry = null;
  sendFailed: {
    entry = null;
    // Treat null target as empty string
    if (target === null) {
      target = $("");
    }
    if (!PQsendQueryStart(conn, true)) {
      return 0;
    }
    entry = pqAllocCmdQueueEntry(conn);
    if (entry === null) {
      return 0; // error msg already set
    }
    // construct the Close message
    if (pqPutMsgStart(command, conn) < 0 || pqPutc(type, conn) < 0 || pqPuts(target, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      break sendFailed;
    }
    // construct the Sync message
    if (conn.pipelineStatus === PQ_PIPELINE_OFF) {
      if (pqPutMsgStart(PqMsg_Sync, conn) < 0 || pqPutMsgEnd(conn) < 0) {
        break sendFailed;
      }
    }
    // remember if we are doing a Close or a Describe
    if (command === PqMsg_Close) {
      entry.queryclass = PGQUERY_CLOSE;
    } else if (command === PqMsg_Describe) {
      entry.queryclass = PGQUERY_DESCRIBE;
    } else {
      libpq_append_conn_error(conn, "unrecognized message type \"%c\"", command);
      break sendFailed;
    }
    // Give the data a push (in pipeline mode, only if we're past the size
    // threshold).  In nonblock mode, don't complain if we're unable to send
    // it all; PQgetResult() will do any additional flushing needed.
    if (pqPipelineFlush(conn) < 0) {
      break sendFailed;
    }
    // OK, it's launched!
    pqAppendCmdQueueEntry(conn, entry);
    return 1;
  }
  pqRecycleCmdQueueEntry(conn, entry);
  // error message should be set up already
  return 0;
}

/**
 * PQnotifies
 *   returns a PGnotify* structure of the latest async notification
 * that has not yet been handled
 *
 * returns NULL, if there is currently
 * no unhandled async notification from the backend
 *
 * the CALLER is responsible for FREE'ing the structure returned
 *
 * Note that this function does not read any new data from the socket;
 * so usually, caller should call PQconsumeInput() first.
 */
export function PQnotifies(conn: PGconn): PGnotify {
  let event: PGnotify = null;
  if (conn === null) {
    return null;
  }
  // Parse any available data to see if we can extract NOTIFY messages.
  parseInput(conn);
  event = conn.notifyHead;
  if (event) {
    conn.notifyHead = event.next;
    if (conn.notifyHead === null) {
      conn.notifyTail = null;
    }
    event.next = null; // don't let app see the internal state
  }
  return event;
}

/**
 * PQputCopyData - send some data to the backend during COPY IN or COPY BOTH
 *
 * Returns 1 if successful, 0 if data could not be sent (only possible
 * in nonblock mode), or -1 if an error occurs.
 */
export function PQputCopyData(conn: PGconn, buffer: Ptr, nbytes: number): number {
  if (conn === null) {
    return -1;
  }
  if (conn.asyncStatus !== PGASYNC_COPY_IN && conn.asyncStatus !== PGASYNC_COPY_BOTH) {
    libpq_append_conn_error(conn, "no COPY in progress");
    return -1;
  }
  // Process any NOTICE or NOTIFY messages that might be pending in the
  // input buffer.  Since the server might generate many notices during the
  // COPY, we want to clean those out reasonably promptly to prevent
  // indefinite expansion of the input buffer.  (Note: the actual read of
  // input data into the input buffer happens down inside pqSendSome, but
  // it's not authorized to get rid of the data again.)
  parseInput(conn);
  if (nbytes > 0) {
    // Try to flush any previously sent data in preference to growing the
    // output buffer.  If we can't enlarge the buffer enough to hold the
    // data, return 0 in the nonblock case, else hard error. (For
    // simplicity, always assume 5 bytes of overhead.)
    if (conn.outBufSize - conn.outCount - 5 < nbytes) {
      if (pqFlush(conn) < 0) {
        return -1;
      }
      if (pqCheckOutBufferSpace(conn.outCount + 5 + nbytes, conn)) {
        return conn.nonblocking ? 0 : -1;
      }
    }
    // Send the data (too simple to delegate to fe-protocol files)
    if (pqPutMsgStart(PqMsg_CopyData, conn) < 0 || pqPutnchar(buffer, nbytes, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      return -1;
    }
  }
  return 1;
}

/**
 * PQputCopyEnd - send EOF indication to the backend during COPY IN
 *
 * After calling this, use PQgetResult() to check command completion status.
 *
 * Returns 1 if successful, or -1 if an error occurs.
 */
export function PQputCopyEnd(conn: PGconn, errormsg: Ptr): number {
  if (conn === null) {
    return -1;
  }
  if (conn.asyncStatus !== PGASYNC_COPY_IN && conn.asyncStatus !== PGASYNC_COPY_BOTH) {
    libpq_append_conn_error(conn, "no COPY in progress");
    return -1;
  }
  // Send the COPY END indicator.  This is simple enough that we don't
  // bother delegating it to the fe-protocol files.
  if (errormsg) {
    // Send COPY FAIL
    if (pqPutMsgStart(PqMsg_CopyFail, conn) < 0 || pqPuts(errormsg, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      return -1;
    }
  } else {
    // Send COPY DONE
    if (pqPutMsgStart(PqMsg_CopyDone, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      return -1;
    }
  }
  // If we sent the COPY command in extended-query mode, we must issue a
  // Sync as well.
  if (conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass !== PGQUERY_SIMPLE) {
    if (pqPutMsgStart(PqMsg_Sync, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      return -1;
    }
  }
  // Return to active duty
  if (conn.asyncStatus === PGASYNC_COPY_BOTH) {
    conn.asyncStatus = PGASYNC_COPY_OUT;
  } else {
    conn.asyncStatus = PGASYNC_BUSY;
  }
  // Try to flush data
  if (pqFlush(conn) < 0) {
    return -1;
  }
  return 1;
}

/**
 * PQgetCopyData - read a row of data from the backend during COPY OUT
 * or COPY BOTH
 *
 * If successful, sets *buffer to point to a malloc'd row of data, and
 * returns row length (always > 0) as result.
 * Returns 0 if no row available yet (only possible if async is true),
 * -1 if end of copy (consult PQgetResult), or -2 if error (consult
 * PQerrorMessage).
 */
export function PQgetCopyData(conn: PGconn, buffer: Arr<Ptr>, async: number): number {
  buffer[0] = null; // for all failure cases
  if (conn === null) {
    return -2;
  }
  if (conn.asyncStatus !== PGASYNC_COPY_OUT && conn.asyncStatus !== PGASYNC_COPY_BOTH) {
    libpq_append_conn_error(conn, "no COPY in progress");
    return -2;
  }
  return pqGetCopyData3(conn, buffer, async);
}

/**
 * PQgetline - gets a newline-terminated string from the backend.
 *
 * Chiefly here so that applications can use "COPY <rel> to stdout"
 * and read the output string.  Returns a null-terminated string in `buffer`.
 *
 * XXX this routine is now deprecated, because it can't handle binary data.
 * If called during a COPY BINARY we return EOF.
 *
 * PQgetline reads up to `length`-1 characters (like fgets(3)) but strips
 * the terminating \n (like gets(3)).
 *
 * CAUTION: the caller is responsible for detecting the end-of-copy signal
 * (a line containing just "\.") when using this routine.
 *
 * RETURNS:
 *   EOF if error (eg, invalid arguments are given)
 *   0 if EOL is reached (i.e., \n has been read)
 *       (this is required for backward-compatibility -- this
 *        routine used to always return EOF or 0, assuming that
 *        the line ended within `length` bytes.)
 *   1 in other cases (i.e., the buffer was filled before \n is reached)
 */
export function PQgetline(conn: PGconn, buffer: Ptr, length: number): number {
  if (buffer === null || length <= 0) {
    return -1;
  }
  buffer.$m.i8[buffer.$o] = 0 /* \x0 */;
  // length must be at least 3 to hold the \. terminator!
  if (length < 3) {
    return -1;
  }
  if (conn === null) {
    return -1;
  }
  return pqGetline3(conn, buffer, length);
}

/**
 * PQgetlineAsync - gets a COPY data row without blocking.
 *
 * This routine is for applications that want to do "COPY <rel> to stdout"
 * asynchronously, that is without blocking.  Having issued the COPY command
 * and gotten a PGRES_COPY_OUT response, the app should call PQconsumeInput
 * and this routine until the end-of-data signal is detected.  Unlike
 * PQgetline, this routine takes responsibility for detecting end-of-data.
 *
 * On each call, PQgetlineAsync will return data if a complete data row
 * is available in libpq's input buffer.  Otherwise, no data is returned
 * until the rest of the row arrives.
 *
 * If -1 is returned, the end-of-data signal has been recognized (and removed
 * from libpq's input buffer).  The caller *must* next call PQendcopy and
 * then return to normal processing.
 *
 * RETURNS:
 *  -1    if the end-of-copy-data marker has been recognized
 *  0     if no data is available
 *  >0    the number of bytes returned.
 *
 * The data returned will not extend beyond a data-row boundary.  If possible
 * a whole row will be returned at one time.  But if the buffer offered by
 * the caller is too small to hold a row sent by the backend, then a partial
 * data row will be returned.  In text mode this can be detected by testing
 * whether the last returned byte is '\n' or not.
 *
 * The returned data is *not* null-terminated.
 */
export function PQgetlineAsync(conn: PGconn, buffer: Ptr, bufsize: number): number {
  if (conn === null) {
    return -1;
  }
  return pqGetlineAsync3(conn, buffer, bufsize);
}

/**
 * PQputline -- sends a string to the backend during COPY IN.
 * Returns 0 if OK, EOF if not.
 *
 * This is deprecated primarily because the return convention doesn't allow
 * caller to tell the difference between a hard error and a nonblock-mode
 * send failure.
 */
export function PQputline(conn: PGconn, string: Ptr): number {
  return PQputnbytes(conn, string, strlen(string) | 0);
}

/**
 * PQputnbytes -- like PQputline, but buffer need not be null-terminated.
 * Returns 0 if OK, EOF if not.
 */
export function PQputnbytes(conn: PGconn, buffer: Ptr, nbytes: number): number {
  if (PQputCopyData(conn, buffer, nbytes) > 0) {
    return 0;
  } else {
    return -1;
  }
}

/**
 * PQendcopy
 *   After completing the data transfer portion of a copy in/out,
 *   the application must call this routine to finish the command protocol.
 *
 * This is deprecated; it's cleaner to use PQgetResult to get the transfer
 * status.
 *
 * RETURNS:
 *   0 on success
 *   1 on failure
 */
export function PQendcopy(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  return pqEndcopy3(conn);
}

/**
 *   PQfn -  Send a function call to the POSTGRES backend.
 *
 *   conn      : backend connection
 *   fnid      : OID of function to be called
 *   result_buf    : pointer to result buffer
 *   result_len    : actual length of result is returned here
 *   result_is_int  : If the result is an integer, this must be 1,
 *             otherwise this should be 0
 *   args      : pointer to an array of function arguments
 *             (each has length, if integer, and value/pointer)
 *   nargs      : # of arguments in args array.
 *
 * RETURNS
 *   PGresult with status = PGRES_COMMAND_OK if successful.
 *     *result_len is > 0 if there is a return value, 0 if not.
 *   PGresult with status = PGRES_FATAL_ERROR if backend returns an error.
 *   NULL on communications failure.  conn->errorMessage will be set.
 */
export function PQfn(conn: PGconn, fnid: number, result_buf: Arr<number>, result_len: Arr<number>, result_is_int: number, args: PQArgBlock, nargs: number): PGresult {
  return PQnfn(conn, fnid, result_buf, -1, result_len, result_is_int, args, nargs);
}

/**
 * PQnfn
 *   Private version of PQfn() with verification that returned data fits in
 *   result_buf when result_is_int == 0.  Setting buf_size to -1 disables
 *   this verification.
 */
export function PQnfn(conn: PGconn, fnid: number, result_buf: Arr<number>, buf_size: number, result_len: Arr<number>, result_is_int: number, args: PQArgBlock, nargs: number): PGresult {
  result_len[0] = 0;
  if (conn === null) {
    return null;
  }
  // Since this is the beginning of a query cycle, reset the error state.
  // However, in pipeline mode with something already queued, the error
  // buffer belongs to that command and we shouldn't clear it.
  if (conn.cmd_queue_head === null) {
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  }
  if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
    libpq_append_conn_error(conn, "%s not allowed in pipeline mode", "PQfn");
    return null;
  }
  if (conn.sock === PGINVALID_SOCKET || conn.asyncStatus !== PGASYNC_IDLE || (conn.result !== null || conn.error_result)) {
    libpq_append_conn_error(conn, "connection in wrong state");
    return null;
  }
  return pqFunctionCall3(conn, fnid >>> 0, result_buf, buf_size, result_len, result_is_int, args, nargs);
}

// ====== Pipeline mode support ========

/**
 * PQenterPipelineMode
 *   Put an idle connection in pipeline mode.
 *
 * Returns 1 on success. On failure, errorMessage is set and 0 is returned.
 *
 * Commands submitted after this can be pipelined on the connection;
 * there's no requirement to wait for one to finish before the next is
 * dispatched.
 *
 * Queuing of a new query or syncing during COPY is not allowed.
 *
 * A set of commands is terminated by a PQpipelineSync.  Multiple sync
 * points can be established while in pipeline mode.  Pipeline mode can
 * be exited by calling PQexitPipelineMode() once all results are processed.
 *
 * This doesn't actually send anything on the wire, it just puts libpq
 * into a state where it can pipeline work.
 */
export function PQenterPipelineMode(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  // succeed with no action if already in pipeline mode
  if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
    return 1;
  }
  if (conn.asyncStatus !== PGASYNC_IDLE) {
    libpq_append_conn_error(conn, "cannot enter pipeline mode, connection not idle");
    return 0;
  }
  conn.pipelineStatus = PQ_PIPELINE_ON;
  return 1;
}

/**
 * PQexitPipelineMode
 *   End pipeline mode and return to normal command mode.
 *
 * Returns 1 in success (pipeline mode successfully ended, or not in pipeline
 * mode).
 *
 * Returns 0 if in pipeline mode and cannot be ended yet.  Error message will
 * be set.
 */
export function PQexitPipelineMode(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  if (conn.pipelineStatus === PQ_PIPELINE_OFF && (conn.asyncStatus === PGASYNC_IDLE || conn.asyncStatus === PGASYNC_PIPELINE_IDLE) && conn.cmd_queue_head === null) {
    return 1;
  }
  switch (conn.asyncStatus) {
    case PGASYNC_READY:
    case PGASYNC_READY_MORE:
      // there are some uncollected results
      libpq_append_conn_error(conn, "cannot exit pipeline mode with uncollected results");
      return 0;
    case PGASYNC_BUSY:
      libpq_append_conn_error(conn, "cannot exit pipeline mode while busy");
      return 0;
    case PGASYNC_IDLE:
    case PGASYNC_PIPELINE_IDLE:
      // OK
      break;
    case PGASYNC_COPY_IN:
    case PGASYNC_COPY_OUT:
    case PGASYNC_COPY_BOTH:
      libpq_append_conn_error(conn, "cannot exit pipeline mode while in COPY");
  }
  // still work to process
  if (conn.cmd_queue_head !== null) {
    libpq_append_conn_error(conn, "cannot exit pipeline mode with uncollected results");
    return 0;
  }
  conn.pipelineStatus = PQ_PIPELINE_OFF;
  conn.asyncStatus = PGASYNC_IDLE;
  // Flush any pending data in out buffer
  if (pqFlush(conn) < 0) {
    return 0; // error message is setup already
  }
  return 1;
}

/**
 * pqCommandQueueAdvance
 *   Remove one query from the command queue, if appropriate.
 *
 * If we have received all results corresponding to the head element
 * in the command queue, remove it.
 *
 * In simple query protocol we must not advance the command queue until the
 * ReadyForQuery message has been received.  This is because in simple mode a
 * command can have multiple queries, and we must process result for all of
 * them before moving on to the next command.
 *
 * Another consideration is synchronization during error processing in
 * extended query protocol: we refuse to advance the queue past a SYNC queue
 * element, unless the result we've received is also a SYNC.  In particular
 * this protects us from advancing when an error is received at an
 * inappropriate moment.
 */
export function pqCommandQueueAdvance(conn: PGconn, isReadyForQuery: boolean, gotSync: boolean): void {
  let prevquery: PGcmdQueueEntry = null;
  if (conn.cmd_queue_head === null) {
    return;
  }
  // If processing a query of simple query protocol, we only advance the
  // queue when we receive the ReadyForQuery message for it.
  if (conn.cmd_queue_head.queryclass === PGQUERY_SIMPLE && !isReadyForQuery) {
    return;
  }
  // If we're waiting for a SYNC, don't advance the queue until we get one.
  if (conn.cmd_queue_head.queryclass === PGQUERY_SYNC && !gotSync) {
    return;
  }
  // delink element from queue
  prevquery = conn.cmd_queue_head;
  conn.cmd_queue_head = conn.cmd_queue_head.next;
  // If the queue is now empty, reset the tail too
  if (conn.cmd_queue_head === null) {
    conn.cmd_queue_tail = null;
  }
  // and make the queue element recyclable
  prevquery.next = null;
  pqRecycleCmdQueueEntry(conn, prevquery);
}

/**
 * pqPipelineProcessQueue: subroutine for PQgetResult
 *   In pipeline mode, start processing the results of the next query in the queue.
 */
export function pqPipelineProcessQueue(conn: PGconn): void {
  switch (conn.asyncStatus) {
    case PGASYNC_COPY_IN:
    case PGASYNC_COPY_OUT:
    case PGASYNC_COPY_BOTH:
    case PGASYNC_READY:
    case PGASYNC_READY_MORE:
    case PGASYNC_BUSY:
      // client still has to process current query or results
      return;
    case PGASYNC_IDLE:
      // If we're in IDLE mode and there's some command in the queue,
      // get us into PIPELINE_IDLE mode and process normally.  Otherwise
      // there's nothing for us to do.
      if (conn.cmd_queue_head !== null) {
        conn.asyncStatus = PGASYNC_PIPELINE_IDLE;
        break;
      }
      return;
    case PGASYNC_PIPELINE_IDLE:
      // next query please
      break;
  }
  // Reset partial-result mode.  (Client has to set it up for each query, if
  // desired.)
  conn.partialResMode = false;
  conn.singleRowMode = false;
  conn.maxChunkSize = 0;
  // If there are no further commands to process in the queue, get us in
  // "real idle" mode now.
  if (conn.cmd_queue_head === null) {
    conn.asyncStatus = PGASYNC_IDLE;
    return;
  }
  // Reset the error state.  This and the next couple of steps correspond to
  // what PQsendQueryStart didn't do for this query.
  resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  // Initialize async result-accumulation state
  pqClearAsyncResult(conn);
  if (conn.pipelineStatus === PQ_PIPELINE_ABORTED && conn.cmd_queue_head.queryclass !== PGQUERY_SYNC) {
    // In an aborted pipeline we don't get anything from the server for
    // each result; we're just discarding commands from the queue until we
    // get to the next sync from the server.
    //
    // The PGRES_PIPELINE_ABORTED results tell the client that its queries
    // got aborted.
    conn.result = PQmakeEmptyPGresult(conn, PGRES_PIPELINE_ABORTED);
    if (conn.result === null) {
      libpq_append_conn_error(conn, "out of memory");
      pqSaveErrorResult(conn);
      return;
    }
    conn.asyncStatus = PGASYNC_READY;
  } else {
    // allow parsing to continue
    conn.asyncStatus = PGASYNC_BUSY;
  }
}

/**
 * PQpipelineSync
 *   Send a Sync message as part of a pipeline, and flush to server
 */
export function PQpipelineSync(conn: PGconn): number {
  return pqPipelineSyncInternal(conn, true);
}

/**
 * PQsendPipelineSync
 *   Send a Sync message as part of a pipeline, without flushing to server
 */
export function PQsendPipelineSync(conn: PGconn): number {
  return pqPipelineSyncInternal(conn, false);
}

/**
 * Workhorse function for PQpipelineSync and PQsendPipelineSync.
 *
 * immediate_flush controls if the flush happens immediately after sending the
 * Sync message or not.
 */
export function pqPipelineSyncInternal(conn: PGconn, immediate_flush: boolean): number {
  let entry: PGcmdQueueEntry = null;
  sendFailed: {
    if (conn === null) {
      return 0;
    }
    if (conn.pipelineStatus === PQ_PIPELINE_OFF) {
      libpq_append_conn_error(conn, "cannot send pipeline when not in pipeline mode");
      return 0;
    }
    switch (conn.asyncStatus) {
      case PGASYNC_COPY_IN:
      case PGASYNC_COPY_OUT:
      case PGASYNC_COPY_BOTH:
        // should be unreachable
        appendPQExpBufferStr(conn.errorMessage, $("internal error: cannot send pipeline while in COPY\n"));
        return 0;
      case PGASYNC_READY:
      case PGASYNC_READY_MORE:
      case PGASYNC_BUSY:
      case PGASYNC_IDLE:
      case PGASYNC_PIPELINE_IDLE:
        // OK to send sync
        break;
    }
    entry = pqAllocCmdQueueEntry(conn);
    if (entry === null) {
      return 0; // error msg already set
    }
    entry.queryclass = PGQUERY_SYNC;
    entry.query = null;
    // construct the Sync message
    if (pqPutMsgStart(PqMsg_Sync, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      break sendFailed;
    }
    // Give the data a push.  In nonblock mode, don't complain if we're unable
    // to send it all; PQgetResult() will do any additional flushing needed.
    // If immediate_flush is disabled, the data is pushed if we are past the
    // size threshold.
    if (immediate_flush) {
      if (pqFlush(conn) < 0) {
        break sendFailed;
      }
    } else {
      if (pqPipelineFlush(conn) < 0) {
        break sendFailed;
      }
    }
    // OK, it's launched!
    pqAppendCmdQueueEntry(conn, entry);
    return 1;
  }
  pqRecycleCmdQueueEntry(conn, entry);
  // error message should be set up already
  return 0;
}

/**
 * PQsendFlushRequest
 *   Send request for server to flush its buffer.  Useful in pipeline
 *   mode when a sync point is not desired.
 */
export function PQsendFlushRequest(conn: PGconn): number {
  if (conn === null) {
    return 0;
  }
  // Don't try to send if we know there's no live connection.
  if (conn.status !== CONNECTION_OK) {
    libpq_append_conn_error(conn, "no connection to the server");
    return 0;
  }
  // Can't send while already busy, either, unless enqueuing for later
  if (conn.asyncStatus !== PGASYNC_IDLE && conn.pipelineStatus === PQ_PIPELINE_OFF) {
    libpq_append_conn_error(conn, "another command is already in progress");
    return 0;
  }
  if (pqPutMsgStart(PqMsg_Flush, conn) < 0 || pqPutMsgEnd(conn) < 0) {
    return 0;
  }
  // Give the data a push (in pipeline mode, only if we're past the size
  // threshold).  In nonblock mode, don't complain if we're unable to send
  // it all; PQgetResult() will do any additional flushing needed.
  if (pqPipelineFlush(conn) < 0) {
    return 0;
  }
  return 1;
}

/** ====== accessor funcs for PGresult ======== */
export function PQresultStatus(res: PGresult): ExecStatusType {
  if (res === null) {
    return PGRES_FATAL_ERROR;
  }
  return res.resultStatus;
}

export function PQresStatus(status: ExecStatusType): Ptr {
  if (status >= 13) {
    return $("invalid ExecStatusType code");
  }
  return pgresStatus[status];
}

export function PQresultErrorMessage(res: PGresult): Ptr {
  if (res === null || res.errMsg === null) {
    return $("");
  }
  return res.errMsg;
}

export function PQresultVerboseErrorMessage(res: PGresult, verbosity: PGVerbosity, show_context: PGContextVisibility): Ptr {
  // Because the caller is expected to free the result string, we must
  // strdup any constant result.  We use plain strdup and document that
  // callers should expect NULL if out-of-memory.
  if (res === null || res.resultStatus !== PGRES_FATAL_ERROR && res.resultStatus !== PGRES_NONFATAL_ERROR) {
    return strdup($("PGresult is not an error result\n"));
  }
  const workBuf = new PQExpBufferData();
  initPQExpBuffer(workBuf);
  pqBuildErrorMessage3(workBuf, res, verbosity, show_context);
  // If insufficient memory to format the message, fail cleanly
  if (workBuf.maxlen === 0) {
    termPQExpBuffer(workBuf);
    return strdup($("out of memory\n"));
  }
  return workBuf.data;
}

export function PQresultErrorField(res: PGresult, fieldcode: number): Ptr {
  let pfield: PGMessageField = null;
  if (res === null) {
    return null;
  }
  for (pfield = res.errFields; pfield !== null; pfield = pfield.next) {
    if (pfield.code === fieldcode) {
      return pfield.contents;
    }
  }
  return null;
}

export function PQntuples(res: PGresult): number {
  if (res === null) {
    return 0;
  }
  return res.ntups;
}

export function PQnfields(res: PGresult): number {
  if (res === null) {
    return 0;
  }
  return res.numAttributes;
}

export function PQbinaryTuples(res: PGresult): number {
  if (res === null) {
    return 0;
  }
  return res.binary;
}

/**
 * Helper routines to range-check field numbers and tuple numbers.
 * Return true if OK, false if not
 */
export function check_field_number(res: PGresult, field_num: number): number {
  if (res === null) {
    return 0; // no way to display error message...
  }
  if (field_num < 0 || field_num >= res.numAttributes) {
    pqInternalNotice(res.noticeHooks, "column number %d is out of range 0..%d", field_num, res.numAttributes - 1);
    return 0;
  }
  return 1;
}

export function check_tuple_field_number(res: PGresult, tup_num: number, field_num: number): number {
  if (res === null) {
    return 0; // no way to display error message...
  }
  if (tup_num < 0 || tup_num >= res.ntups) {
    pqInternalNotice(res.noticeHooks, "row number %d is out of range 0..%d", tup_num, res.ntups - 1);
    return 0;
  }
  if (field_num < 0 || field_num >= res.numAttributes) {
    pqInternalNotice(res.noticeHooks, "column number %d is out of range 0..%d", field_num, res.numAttributes - 1);
    return 0;
  }
  return 1;
}

export function check_param_number(res: PGresult, param_num: number): number {
  if (res === null) {
    return 0; // no way to display error message...
  }
  if (param_num < 0 || param_num >= res.numParameters) {
    pqInternalNotice(res.noticeHooks, "parameter number %d is out of range 0..%d", param_num, res.numParameters - 1);
    return 0;
  }
  return 1;
}

/** returns NULL if the field_num is invalid */
export function PQfname(res: PGresult, field_num: number): Ptr {
  if (check_field_number(res, field_num) === 0) {
    return null;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).name;
  } else {
    return null;
  }
}

/**
 * PQfnumber: find column number given column name
 *
 * The column name is parsed as if it were in a SQL statement, including
 * case-folding and double-quote processing.  But note a possible gotcha:
 * downcasing in the frontend might follow different locale rules than
 * downcasing in the backend...
 *
 * Returns -1 if no match.  In the present backend it is also possible
 * to have multiple matches, in which case the first one is found.
 */
export function PQfnumber(res: PGresult, field_name: Ptr): number {
  let field_case: Ptr = null;
  let in_quotes: boolean = false;
  let all_lower: boolean = true;
  let iptr$: Mem = null, iptr = 0;
  let optr$: Mem = null, optr = 0;
  let i: number = 0;
  if (res === null) {
    return -1;
  }
  // Note: it is correct to reject a zero-length input string; the proper
  // input to match a zero-length field name would be "".
  if (field_name === null || field_name.$m.i8[field_name.$o] === 0 /* \x0 */ || res.attDescs === null) {
    return -1;
  }
  // Check if we can avoid the strdup() and related work because the
  // passed-in string wouldn't be changed before we do the check anyway.
  for (iptr$ = memOf(field_name), iptr = offOf(field_name); iptr$.i8[iptr]; ptrTo(iptr$, iptr++)) {
    const c: number = iptr$.i8[iptr];
    if (c === 34 /* '"' */ || c !== pg_tolower(c & 0xff)) {
      all_lower = false;
      break;
    }
  }
  if (all_lower) {
    for (i = 0; i < res.numAttributes; i++) {
      if (strcmp(field_name, PGresAttDesc.at(res.attDescs, i).name) === 0) {
        return i;
      }
    }
  }
  // Fall through to the normal check if that didn't work out.
  // Note: this code will not reject partially quoted strings, eg
  // foo"BAR"foo will become fooBARfoo when it probably ought to be an error
  // condition.
  field_case = strdup(field_name);
  if (field_case === null) {
    return -1; // grotty
  }
  in_quotes = false;
  optr$ = memOf(field_case), optr = offOf(field_case);
  for (iptr$ = memOf(field_case), iptr = offOf(field_case); iptr$.i8[iptr]; ptrTo(iptr$, iptr++)) {
    let c: number = iptr$.i8[iptr];
    if (in_quotes) {
      if (c === 34 /* '"' */) {
        if (iptr$.i8[iptr + 1] === 34 /* '"' */) {
          // doubled quotes become a single quote
          optr$.i8[optr++] = 34 /* '"' */;
          iptr++;
        } else {
          in_quotes = false;
        }
      } else {
        optr$.i8[optr++] = c;
      }
    } else if (c === 34 /* '"' */) {
      in_quotes = true;
    } else {
      c = toInt8(pg_tolower(c & 0xff));
      optr$.i8[optr++] = c;
    }
  }
  optr$.i8[optr] = 0 /* \x0 */;
  for (i = 0; i < res.numAttributes; i++) {
    if (strcmp(field_case, PGresAttDesc.at(res.attDescs, i).name) === 0) {
      free(field_case);
      return i;
    }
  }
  free(field_case);
  return -1;
}

export function PQftable(res: PGresult, field_num: number): Oid {
  if (check_field_number(res, field_num) === 0) {
    return InvalidOid;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).tableid;
  } else {
    return InvalidOid;
  }
}

export function PQftablecol(res: PGresult, field_num: number): number {
  if (check_field_number(res, field_num) === 0) {
    return 0;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).columnid;
  } else {
    return 0;
  }
}

export function PQfformat(res: PGresult, field_num: number): number {
  if (check_field_number(res, field_num) === 0) {
    return 0;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).format;
  } else {
    return 0;
  }
}

export function PQftype(res: PGresult, field_num: number): Oid {
  if (check_field_number(res, field_num) === 0) {
    return InvalidOid;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).typid;
  } else {
    return InvalidOid;
  }
}

export function PQfsize(res: PGresult, field_num: number): number {
  if (check_field_number(res, field_num) === 0) {
    return 0;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).typlen;
  } else {
    return 0;
  }
}

export function PQfmod(res: PGresult, field_num: number): number {
  if (check_field_number(res, field_num) === 0) {
    return 0;
  }
  if (res.attDescs) {
    return PGresAttDesc.at(res.attDescs, field_num).atttypmod;
  } else {
    return 0;
  }
}

export function PQcmdStatus(res: PGresult): Ptr {
  if (res === null) {
    return null;
  }
  return res.cmdStatus;
}

/**
 * PQoidStatus -
 * if the last command was an INSERT, return the oid string
 * if not, return ""
 */
let PQoidStatus$buf: Ptr = newBytes(24);

export function PQoidStatus(res: PGresult): Ptr {
  // This must be enough to hold the result. Don't laugh, this is better
  // than what this function used to do.
  let len: number = 0;
  if (res === null || strncmp(res.cmdStatus, $("INSERT "), 7) !== 0) {
    return $("");
  }
  len = strspn(res.cmdStatus.$add(7), $("0123456789"));
  if (len > 23) {
    len = 23;
  }
  memcpy(PQoidStatus$buf, res.cmdStatus.$add(7), len);
  PQoidStatus$buf.$m.i8[PQoidStatus$buf.$o + len] = 0 /* \x0 */;
  return PQoidStatus$buf;
}

/**
 * PQoidValue -
 * a perhaps preferable form of the above which just returns
 * an Oid type
 */
export function PQoidValue(res: PGresult): Oid {
  const endptr = [null] as Arr<Ptr>;
  let result: number = 0;
  if (res === null || strncmp(res.cmdStatus, $("INSERT "), 7) !== 0 || res.cmdStatus.$i8(7) < 48 /* '0' */ || res.cmdStatus.$i8(7) > 57 /* '9' */) {
    return InvalidOid;
  }
  result = strtoul(res.cmdStatus.$add(7), endptr, 10);
  if (endptr[0] === null || endptr[0].$i8(0) !== 32 /* ' ' */ && endptr[0].$i8(0) !== 0 /* \x0 */) {
    return InvalidOid;
  } else {
    return result >>> 0;
  }
}

/**
 * PQcmdTuples -
 * If the last command was INSERT/UPDATE/DELETE/MERGE/MOVE/FETCH/COPY,
 * return a string containing the number of inserted/affected tuples.
 * If not, return "".
 *
 * XXX: this should probably return an int
 */
export function PQcmdTuples(res: PGresult): Ptr {
  let $tmp: Ptr;
  let p$: Mem = null, p = 0;
  let c$: Mem = null, c = 0;
  interpret_error: {
    if (res === null) {
      return $("");
    }
    if (strncmp(res.cmdStatus, $("INSERT "), 7) === 0) {
      p$ = memOf($tmp = res.cmdStatus.$add(7)), p = offOf($tmp);
      // INSERT: skip oid and space
      while (p$.i8[p] !== 0 && p$.i8[p] !== 32 /* ' ' */) {
        p++;
      }
      if (p$.i8[p] === 0) {
        break interpret_error;
      }
      // no space?
      p++;
    } else if (strncmp(res.cmdStatus, $("SELECT "), 7) === 0 || strncmp(res.cmdStatus, $("DELETE "), 7) === 0 || strncmp(res.cmdStatus, $("UPDATE "), 7) === 0) {
      p$ = memOf($tmp = res.cmdStatus.$add(7)), p = offOf($tmp);
    } else if (strncmp(res.cmdStatus, $("FETCH "), 6) === 0 || strncmp(res.cmdStatus, $("MERGE "), 6) === 0) {
      p$ = memOf($tmp = res.cmdStatus.$add(6)), p = offOf($tmp);
    } else if (strncmp(res.cmdStatus, $("MOVE "), 5) === 0 || strncmp(res.cmdStatus, $("COPY "), 5) === 0) {
      p$ = memOf($tmp = res.cmdStatus.$add(5)), p = offOf($tmp);
    } else {
      return $("");
    }
    // check that we have an integer (at least one digit, nothing else)
    for (c$ = p$, c = p; c$.i8[c]; ptrTo(c$, c++)) {
      if ((__ctype_b_loc()[0][c$.i8[c] & 0xff] & _ISdigit) === 0) {
        break interpret_error;
      }
    }
    if (c === p) {
      break interpret_error;
    }
    return ptrTo(p$, p);
  }
  pqInternalNotice(res.noticeHooks, "could not interpret result from server: %s", res.cmdStatus);
  return $("");
}

/**
 * PQgetvalue:
 * return the value of field 'field_num' of row 'tup_num'
 */
export function PQgetvalue(res: PGresult, tup_num: number, field_num: number): Ptr {
  if (check_tuple_field_number(res, tup_num, field_num) === 0) {
    return null;
  }
  return PGresAttValue.at(res.tuples[tup_num], field_num).value;
}

/**
 * PQgetlength:
 * returns the actual length of a field value in bytes.
 */
export function PQgetlength(res: PGresult, tup_num: number, field_num: number): number {
  if (check_tuple_field_number(res, tup_num, field_num) === 0) {
    return 0;
  }
  if (PGresAttValue.at(res.tuples[tup_num], field_num).len !== NULL_LEN) {
    return PGresAttValue.at(res.tuples[tup_num], field_num).len;
  } else {
    return 0;
  }
}

/**
 * PQgetisnull:
 * returns the null status of a field value.
 */
export function PQgetisnull(res: PGresult, tup_num: number, field_num: number): number {
  if (check_tuple_field_number(res, tup_num, field_num) === 0) {
    return 1; // pretend it is null
  }
  if (PGresAttValue.at(res.tuples[tup_num], field_num).len === NULL_LEN) {
    return 1;
  } else {
    return 0;
  }
}

/**
 * PQnparams:
 * returns the number of input parameters of a prepared statement.
 */
export function PQnparams(res: PGresult): number {
  if (res === null) {
    return 0;
  }
  return res.numParameters;
}

/**
 * PQparamtype:
 * returns type Oid of the specified statement parameter.
 */
export function PQparamtype(res: PGresult, param_num: number): Oid {
  if (check_param_number(res, param_num) === 0) {
    return InvalidOid;
  }
  if (res.paramDescs) {
    return PGresParamDesc.at(res.paramDescs, param_num).typid;
  } else {
    return InvalidOid;
  }
}

/**
 * PQsetnonblocking:
 * sets the PGconn's database connection non-blocking if the arg is true
 * or makes it blocking if the arg is false, this will not protect
 * you from PQexec(), you'll only be safe when using the non-blocking API.
 * Needs to be called only on a connected database connection.
 */
export function PQsetnonblocking(conn: PGconn, arg: number): number {
  let barg: boolean = false;
  if (conn === null || conn.status === CONNECTION_BAD) {
    return -1;
  }
  barg = arg ? true : false;
  // early out if the socket is already in the state requested
  if (barg === conn.nonblocking) {
    return 0;
  }
  // to guarantee constancy for flushing/query/result-polling behavior we
  // need to flush the send queue at this point in order to guarantee proper
  // behavior. this is ok because either they are making a transition _from_
  // or _to_ blocking mode, either way we can block them.
  //
  // Clear error state in case pqFlush adds to it, unless we're actively
  // pipelining, in which case it seems best not to.
  if (conn.cmd_queue_head === null) {
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  }
  // if we are going from blocking to non-blocking flush here
  if (pqFlush(conn)) {
    return -1;
  }
  conn.nonblocking = barg;
  return 0;
}

/**
 * return the blocking status of the database connection
 *   true == nonblocking, false == blocking
 */
export function PQisnonblocking(conn: PGconn): number {
  if (conn === null || conn.status === CONNECTION_BAD) {
    return 0;
  }
  return +conn.nonblocking;
}

/** libpq is thread-safe? */
export function PQisthreadsafe(): number {
  return 1;
}

/** try to force data out, really only useful for non-blocking users */
export function PQflush(conn: PGconn): number {
  if (conn === null || conn.status === CONNECTION_BAD) {
    return -1;
  }
  return pqFlush(conn);
}

/**
 * pqPipelineFlush
 *
 * In pipeline mode, data will be flushed only when the out buffer reaches the
 * threshold value.  In non-pipeline mode, it behaves as stock pqFlush.
 *
 * Returns 0 on success.
 */
export function pqPipelineFlush(conn: PGconn): number {
  if (conn.pipelineStatus !== PQ_PIPELINE_ON || conn.outCount >= OUTBUFFER_THRESHOLD) {
    return pqFlush(conn);
  }
  return 0;
}

/**
 *   PQfreemem - safely frees memory allocated
 *
 * Needed mostly by Win32, unless multithreaded DLL (/MD in VC6)
 * Used for freeing memory from PQescapeBytea()/PQunescapeBytea()
 */
export function PQfreemem(ptr: any): void {
  free(ptr);
}

/**
 * PQfreeNotify - free's the memory associated with a PGnotify
 *
 * This function is here only for binary backward compatibility.
 * New code should use PQfreemem().  A macro will automatically map
 * calls to PQfreemem.  It should be removed in the future.  bjm 2003-03-24
 */
export function PQfreeNotify(notify: PGnotify): void {
  PQfreemem(notify);
}

/**
 * Escaping arbitrary strings to get valid SQL literal strings.
 *
 * Replaces "'" with "''", and if not std_strings, replaces "\" with "\\".
 *
 * length is the length of the source string.  (Note: if a terminating NUL
 * is encountered sooner, PQescapeString stops short of "length"; the behavior
 * is thus rather like strncpy.)
 *
 * For safety the buffer at "to" must be at least 2*length + 1 bytes long.
 * A terminating NUL character is added to the output string, whether the
 * input is NUL-terminated or not.
 *
 * Returns the actual length of the output (not counting the terminating NUL).
 */
export function PQescapeStringInternal(conn: PGconn, to: Ptr, from: Ptr, length: number, error: Arr<number>, encoding: number, std_strings: boolean): number {
  let source$: Mem = memOf(from), source = offOf(from);
  let target$: Mem = memOf(to), target = offOf(to);
  let remaining: number = strnlen(from, length);
  let already_complained: boolean = false;
  if (error) {
    error[0] = 0;
  }
  while (remaining > 0) {
    const c: number = source$.i8[source];
    let charlen: number = 0;
    let i: number = 0;
    // Fast path for plain ASCII
    if ((c & 0xff & 0x80) === 0) {
      // Apply quoting if needed
      if (c === 39 /* ''' */ || c === 92 /* '\' */ && !std_strings) {
        target$.i8[target++] = c;
      }
      // Copy the character
      target$.i8[target++] = c;
      source++;
      remaining--;
      continue;
    }
    // Slow path for possible multibyte characters
    charlen = pg_encoding_mblen_or_incomplete(encoding, ptrTo(source$, source), remaining);
    if (remaining < charlen || pg_encoding_verifymbchar(encoding, ptrTo(source$, source), charlen) === -1) {
      // Multibyte character is invalid.  It's important to verify that
      // as invalid multibyte characters could e.g. be used to "skip"
      // over quote characters, e.g. when parsing
      // character-by-character.
      //
      // Report an error if possible, and replace the character's first
      // byte with an invalid sequence. The invalid sequence ensures
      // that the escaped string will trigger an error on the
      // server-side, even if we can't directly report an error here.
      //
      // This isn't *that* crucial when we can report an error to the
      // caller; but if we can't or the caller ignores it, the caller
      // will use this string unmodified and it needs to be safe for
      // parsing.
      //
      // We know there's enough space for the invalid sequence because
      // the "to" buffer needs to be at least 2 * length + 1 long, and
      // at worst we're replacing a single input byte with two invalid
      // bytes.
      //
      // It would be a bit faster to verify the whole string the first
      // time we encounter a set highbit, but this way we can replace
      // just the invalid data, which probably makes it easier for users
      // to find the invalidly encoded portion of a larger string.
      if (error) {
        error[0] = 1;
      }
      if (conn !== null && !already_complained) {
        if (remaining < charlen) {
          libpq_append_conn_error(conn, "incomplete multibyte character");
        } else {
          libpq_append_conn_error(conn, "invalid multibyte character");
        }
        // Issue a complaint only once per string
        already_complained = true;
      }
      pg_encoding_set_invalid(encoding, ptrTo(target$, target));
      target += 2;
      // Handle the following bytes as if this byte didn't exist. That's
      // safer in case the subsequent bytes contain important characters
      // for the caller (e.g. '>' in html).
      source++;
      remaining--;
    } else {
      // Copy the character
      for (i = 0; i < charlen; i++) {
        target$.i8[target++] = source$.i8[source++];
        remaining--;
      }
    }
  }
  // Write the terminating NUL character.
  target$.i8[target] = 0 /* \x0 */;
  return target - to.$o;
}

export function PQescapeStringConn(conn: PGconn, to: Ptr, from: Ptr, length: number, error: Arr<number>): number {
  if (conn === null) {
    // force empty-string result
    to.$m.i8[to.$o] = 0 /* \x0 */;
    if (error) {
      error[0] = 1;
    }
    return 0;
  }
  if (conn.cmd_queue_head === null) {
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  }
  return PQescapeStringInternal(conn, to, from, length, error, conn.client_encoding, conn.std_strings);
}

export function PQescapeString(to: Ptr, from: Ptr, length: number): number {
  return PQescapeStringInternal(null, to, from, length, null, static_client_encoding, static_std_strings);
}

/**
 * Escape arbitrary strings.  If as_ident is true, we escape the result
 * as an identifier; if false, as a literal.  The result is returned in
 * a newly allocated buffer.  If we fail due to an encoding violation or out
 * of memory condition, we return NULL, storing an error message into conn.
 */
export function PQescapeInternal(conn: PGconn, str: Ptr, len: number, as_ident: boolean): Ptr {
  let $tmp: Ptr;
  let s$: Mem = null, s = 0;
  let result: Ptr = null;
  let rp$: Mem = null, rp = 0;
  let num_quotes: number = 0;
  let num_backslashes: number = 0;
  let input_len: number = 0;
  let result_size = [0];
  let quote_char: number = 0;
  let validated_mb: boolean = false;
  overflow: {
    num_quotes = 0; // single or double, depending on as_ident
    num_backslashes = 0;
    input_len = strnlen(str, len);
    quote_char = toInt8(as_ident ? 34 /* '"' */ : 39 /* ''' */);
    validated_mb = false;
    // We must have a connection, else fail immediately.
    if (conn === null) {
      return null;
    }
    if (conn.cmd_queue_head === null) {
      resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
    }
    // Scan the string for characters that must be escaped and for invalidly
    // encoded data.
    s$ = memOf(str), s = offOf(str);
    for (let remaining: number = input_len; remaining > 0; remaining--, s++) {
      if (s$.i8[s] === quote_char) {
        ++num_quotes;
      } else if (s$.i8[s] === 92 /* '\' */) {
        ++num_backslashes;
      } else if (s$.i8[s] & 0xff & 0x80) {
        let charlen: number = 0;
        // Slow path for possible multibyte characters
        charlen = pg_encoding_mblen_or_incomplete(conn.client_encoding, ptrTo(s$, s), remaining);
        if (charlen > remaining) {
          // Multibyte character overruns allowable length.
          libpq_append_conn_error(conn, "incomplete multibyte character");
          return null;
        }
        // If we haven't already, check that multibyte characters are
        // valid. It's important to verify that as invalid multi-byte
        // characters could e.g. be used to "skip" over quote characters,
        // e.g. when parsing character-by-character.
        //
        // We check validity once, for the whole remainder of the string,
        // when we first encounter any multi-byte character. Some
        // encodings have optimized implementations for longer strings.
        if (!validated_mb) {
          if (pg_encoding_verifymbstr(conn.client_encoding, ptrTo(s$, s), remaining | 0) !== remaining) {
            libpq_append_conn_error(conn, "invalid multibyte character");
            return null;
          }
          validated_mb = true;
        }
        // Adjust s, bearing in mind that for loop will increment it.
        s += charlen - 1;
        remaining -= charlen - 1;
      }
    }
    // Allocate output buffer. Protect against overflow, in case the caller
    // has allocated a large fraction of the available size_t.
    if (pg_add_size_overflow(input_len, num_quotes, result_size) || pg_add_size_overflow(result_size[0], 3, result_size)) {
      // two quotes plus a NUL
      break overflow;
    }
    if (!as_ident && num_backslashes > 0) {
      if (pg_add_size_overflow(result_size[0], num_backslashes, result_size) || pg_add_size_overflow(result_size[0], 2, result_size)) {
        // for " E" prefix
        break overflow;
      }
    }
    result = (rp$ = memOf($tmp = malloc(result_size[0])), rp = offOf($tmp), $tmp);
    if (rp$ === null) {
      libpq_append_conn_error(conn, "out of memory");
      return null;
    }
    // If we are escaping a literal that contains backslashes, we use the
    // escape string syntax so that the result is correct under either value
    // of standard_conforming_strings.  We also emit a leading space in this
    // case, to guard against the possibility that the result might be
    // interpolated immediately following an identifier.
    if (!as_ident && num_backslashes > 0) {
      rp$.i8[rp++] = 32 /* ' ' */;
      rp$.i8[rp++] = 69 /* 'E' */;
    }
    // Opening quote.
    rp$.i8[rp++] = quote_char;
    // Use fast path if possible.
    //
    // We've already verified that the input string is well-formed in the
    // current encoding.  If it contains no quotes and, in the case of
    // literal-escaping, no backslashes, then we can just copy it directly to
    // the output buffer, adding the necessary quotes.
    //
    // If not, we must rescan the input and process each character
    // individually.
    if (num_quotes === 0 && (num_backslashes === 0 || as_ident)) {
      memcpy(ptrTo(rp$, rp), str, input_len);
      rp += input_len;
    } else {
      s$ = memOf(str), s = offOf(str);
      for (let remaining: number = input_len; remaining > 0; remaining--, s++) {
        if (s$.i8[s] === quote_char || !as_ident && s$.i8[s] === 92 /* '\' */) {
          rp$.i8[rp++] = s$.i8[s];
          rp$.i8[rp++] = s$.i8[s];
        } else if ((s$.i8[s] & 0xff & 0x80) === 0) {
          rp$.i8[rp++] = s$.i8[s];
        } else {
          let i: number = pg_encoding_mblen(conn.client_encoding, ptrTo(s$, s));
          while (true) {
            rp$.i8[rp++] = s$.i8[s];
            if (--i === 0) {
              break;
            }
            remaining--;
            ++s; // for loop will provide the final increment
          }
        }
      }
    }
    // Closing quote and terminating NUL.
    rp$.i8[rp++] = quote_char;
    rp$.i8[rp] = 0 /* \x0 */;
    return result;
  }
  libpq_append_conn_error(conn, "escaped string size exceeds the maximum allowed (%zu)", SIZE_MAX);
  return null;
}

export function PQescapeLiteral(conn: PGconn, str: Ptr, len: number): Ptr {
  return PQescapeInternal(conn, str, len, false);
}

export function PQescapeIdentifier(conn: PGconn, str: Ptr, len: number): Ptr {
  return PQescapeInternal(conn, str, len, true);
}

// HEX encoding support for bytea
export const hextbl: Ptr = charArray("0123456789abcdef", 17);
export const hexlookup: Ptr = byteArray([-1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 10, 11, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], 128);

export function get_hex(c: number): number {
  let res: number = -1;
  if (c > 0 && c < 127) {
    res = hexlookup.$m.i8[hexlookup.$o + (c & 0xff)];
  }
  return toInt8(res);
}

/**
 *   PQescapeBytea  - converts from binary string to the
 *   minimal encoding necessary to include the string in an SQL
 *   INSERT statement with a bytea type column as the target.
 *
 *   We can use either hex or escape (traditional) encoding.
 *   In escape mode, the following transformations are applied:
 *   '\0' == ASCII  0 == \000
 *   '\'' == ASCII 39 == ''
 *   '\\' == ASCII 92 == \\
 *   anything < 0x20, or > 0x7e ---> \ooo
 *                   (where ooo is an octal expression)
 *
 *   If not std_strings, all backslashes sent to the output are doubled.
 */
export function PQescapeByteaInternal(conn: PGconn, from: Ptr, from_length: number, to_length: Arr<number>, std_strings: boolean, use_hex: boolean): Ptr {
  let $tmp: Ptr;
  let vp$: Mem = null, vp = 0;
  let rp$: Mem = null, rp = 0;
  let result: Ptr = null;
  let i: number = 0;
  let len = [0];
  let bslash_len: number = 0;
  overflow: {
    bslash_len = std_strings ? 1 : 2;
    // Calculate the escaped length, watching for overflow as we do with
    // PQescapeInternal(). The following code relies on a small constant
    // bslash_len so that small additions and multiplications don't need their
    // own overflow checks.
    //
    // Start with the empty string, which has 1 char ('\0').
    len[0] = 1;
    if (use_hex) {
      // We prepend "\x" and double each input character.
      if (pg_add_size_overflow(len[0], bslash_len + 1, len) || pg_add_size_overflow(len[0], from_length, len) || pg_add_size_overflow(len[0], from_length, len)) {
        break overflow;
      }
    } else {
      vp$ = memOf(from), vp = offOf(from);
      for (i = from_length; i > 0; i--, vp++) {
        if (vp$.u8[vp] < 0x20 || vp$.u8[vp] > 0x7e) {
          if (pg_add_size_overflow(len[0], bslash_len + 3, len)) { // octal "\ooo"
            break overflow;
          }
        } else if (vp$.u8[vp] === 39 /* ''' */) {
          if (pg_add_size_overflow(len[0], 2, len)) { // double each quote
            break overflow;
          }
        } else if (vp$.u8[vp] === 92 /* '\' */) {
          if (pg_add_size_overflow(len[0], bslash_len * 2, len)) { // double each backslash
            break overflow;
          }
        } else {
          if (pg_add_size_overflow(len[0], 1, len)) {
            break overflow;
          }
        }
      }
    }
    to_length[0] = len[0];
    rp$ = memOf($tmp = result = malloc(len[0])), rp = offOf($tmp);
    if (rp$ === null) {
      if (conn) {
        libpq_append_conn_error(conn, "out of memory");
      }
      return null;
    }
    if (use_hex) {
      if (!std_strings) {
        rp$.u8[rp++] = 92 /* '\' */;
      }
      rp$.u8[rp++] = 92 /* '\' */;
      rp$.u8[rp++] = 120 /* 'x' */;
    }
    vp$ = memOf(from), vp = offOf(from);
    for (i = from_length; i > 0; i--, vp++) {
      const c: number = vp$.u8[vp];
      if (use_hex) {
        rp$.u8[rp++] = hextbl.$m.i8[hextbl.$o + (c >> 4 & 0xf)] & 0xff;
        rp$.u8[rp++] = hextbl.$m.i8[hextbl.$o + (c & 0xf)] & 0xff;
      } else if (c < 0x20 || c > 0x7e) {
        if (!std_strings) {
          rp$.u8[rp++] = 92 /* '\' */;
        }
        rp$.u8[rp++] = 92 /* '\' */;
        rp$.u8[rp++] = (c >> 6) + 48 /* '0' */ & 0xff;
        rp$.u8[rp++] = (c >> 3 & 7) + 48 /* '0' */ & 0xff;
        rp$.u8[rp++] = (c & 7) + 48 /* '0' */ & 0xff;
      } else if (c === 39 /* ''' */) {
        rp$.u8[rp++] = 39 /* ''' */;
        rp$.u8[rp++] = 39 /* ''' */;
      } else if (c === 92 /* '\' */) {
        if (!std_strings) {
          rp$.u8[rp++] = 92 /* '\' */;
          rp$.u8[rp++] = 92 /* '\' */;
        }
        rp$.u8[rp++] = 92 /* '\' */;
        rp$.u8[rp++] = 92 /* '\' */;
      } else {
        rp$.u8[rp++] = c;
      }
    }
    rp$.u8[rp] = 0 /* \x0 */;
    return result;
  }
  if (conn) {
    libpq_append_conn_error(conn, "escaped bytea size exceeds the maximum allowed (%zu)", SIZE_MAX);
  }
  return null;
}

export function PQescapeByteaConn(conn: PGconn, from: Ptr, from_length: number, to_length: Arr<number>): Ptr {
  if (conn === null) {
    return null;
  }
  if (conn.cmd_queue_head === null) {
    resetPQExpBuffer(conn.errorMessage), conn.errorReported = 0;
  }
  return PQescapeByteaInternal(conn, from, from_length, to_length, conn.std_strings, conn.sversion >= 90000);
}

export function PQescapeBytea(from: Ptr, from_length: number, to_length: Arr<number>): Ptr {
  return PQescapeByteaInternal(null, from, from_length, to_length, static_std_strings, false); // can't use hex
}

/**
 *   PQunescapeBytea - converts the null terminated string representation
 *   of a bytea, strtext, into binary, filling a buffer. It returns a
 *   pointer to the buffer (or NULL on error), and the size of the
 *   buffer in retbuflen. The pointer may subsequently be used as an
 *   argument to the function PQfreemem.
 *
 *   The following transformations are made:
 *   \\   == ASCII 92 == \
 *   \ooo == a byte whose value = ooo (ooo is an octal number)
 *   \x   == x (x is any character not matched by the above transformations)
 */
export function PQunescapeBytea(strtext: Ptr, retbuflen: Arr<number>): Ptr {
  let $tmp: Ptr;
  let strtextlen: number = 0;
  let buflen: number = 0;
  let buffer: Ptr = null;
  let tmpbuf: Ptr = null;
  let i: number = 0;
  let j: number = 0;
  if (strtext === null) {
    return null;
  }
  strtextlen = strlen(strtext);
  if (strtext.$m.u8[strtext.$o] === 92 /* '\' */ && strtext.$m.u8[strtext.$o + 1] === 120 /* 'x' */) {
    let s$: Mem = null, s = 0;
    let p$: Mem = null, p = 0;
    buflen = Math.trunc((strtextlen - 2) / 2);
    // Avoid unportable malloc(0)
    buffer = malloc(buflen > 0 ? buflen : 1);
    if (buffer === null) {
      return null;
    }
    s$ = memOf($tmp = strtext.$add(2)), s = offOf($tmp);
    p$ = memOf(buffer), p = offOf(buffer);
    while (s$.u8[s]) {
      let v1: number = 0;
      let v2: number = 0;
      // Bad input is silently ignored.  Note that this includes
      // whitespace between hex pairs, which is allowed by byteain.
      v1 = get_hex(toInt8(s$.u8[s++]));
      if (s$.u8[s] === 0 || v1 === -1) {
        continue;
      }
      v2 = get_hex(toInt8(s$.u8[s++]));
      if (v2 !== -1) {
        p$.u8[p++] = (v1 << 4 | v2) & 0xff;
      }
    }
    buflen = p - buffer.$o;
  } else {
    // Length of input is max length of output, but add one to avoid
    // unportable malloc(0) if input is zero-length.
    buffer = malloc(strtextlen + 1);
    if (buffer === null) {
      return null;
    }
    for (i = j = 0; i < strtextlen; ) {
      switch (strtext.$m.u8[strtext.$o + i]) {
        case 92 /* '\' */:
          i++;
          if (strtext.$m.u8[strtext.$o + i] === 92 /* '\' */) {
            buffer.$m.u8[buffer.$o + j++] = strtext.$m.u8[strtext.$o + i++];
          } else {
            if (strtext.$m.u8[strtext.$o + i] >= 48 /* '0' */ && strtext.$m.u8[strtext.$o + i] <= 51 /* '3' */ && (strtext.$m.u8[strtext.$o + (i + 1)] >= 48 /* '0' */ && strtext.$m.u8[strtext.$o + (i + 1)] <= 55 /* '7' */) && (strtext.$m.u8[strtext.$o + (i + 2)] >= 48 /* '0' */ && strtext.$m.u8[strtext.$o + (i + 2)] <= 55 /* '7' */)) {
              let byte: number = 0;
              byte = strtext.$m.u8[strtext.$o + i++] - 48 /* '0' */;
              byte = (byte << 3) + (strtext.$m.u8[strtext.$o + i++] - 48 /* '0' */);
              byte = (byte << 3) + (strtext.$m.u8[strtext.$o + i++] - 48 /* '0' */);
              buffer.$m.u8[buffer.$o + j++] = byte & 0xff;
            }
          }
          // Note: if we see '\' followed by something that isn't a
          // recognized escape sequence, we loop around having done
          // nothing except advance i.  Therefore the something will
          // be emitted as ordinary data on the next cycle. Corner
          // case: '\' at end of string will just be discarded.
          break;
        default:
          buffer.$m.u8[buffer.$o + j++] = strtext.$m.u8[strtext.$o + i++];
          break;
      }
    }
    buflen = j; // buflen is the length of the dequoted data
  }
  // Shrink the buffer to be no larger than necessary
  // +1 avoids unportable behavior when buflen==0
  tmpbuf = realloc(buffer, buflen + 1);
  // It would only be a very brain-dead realloc that could fail, but...
  if (tmpbuf === null) {
    free(buffer);
    return null;
  }
  retbuflen[0] = buflen;
  return tmpbuf;
}
