// fe-protocol3.c
//   functions that are specific to frontend/backend protocol version 3
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-protocol3.c
import { pg_encoding_dsplen, pg_encoding_max_length } from '../../common/wchar.ts';
import { pg_add_size_overflow } from '../../include/common/int.inline.ts';
import { PQExpBufferData } from '../../include/interfaces/libpq/pqexpbuffer.ts';
import { PG_PROTOCOL_GREASE, PG_PROTOCOL_RESERVED_31 } from '../../include/libpq/pqcomm.ts';
import { PqMsg_BackendKeyData, PqMsg_BindComplete, PqMsg_CloseComplete, PqMsg_CommandComplete, PqMsg_CopyBothResponse, PqMsg_CopyData, PqMsg_CopyDone, PqMsg_CopyInResponse, PqMsg_CopyOutResponse, PqMsg_DataRow, PqMsg_EmptyQueryResponse, PqMsg_ErrorResponse, PqMsg_FunctionCall, PqMsg_FunctionCallResponse, PqMsg_NoData, PqMsg_NoticeResponse, PqMsg_NotificationResponse, PqMsg_ParameterDescription, PqMsg_ParameterStatus, PqMsg_ParseComplete, PqMsg_ReadyForQuery, PqMsg_RowDescription, PqMsg_Sync } from '../../include/libpq/protocol.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { PG_DIAG_COLUMN_NAME, PG_DIAG_CONSTRAINT_NAME, PG_DIAG_CONTEXT, PG_DIAG_DATATYPE_NAME, PG_DIAG_INTERNAL_POSITION, PG_DIAG_INTERNAL_QUERY, PG_DIAG_MESSAGE_DETAIL, PG_DIAG_MESSAGE_HINT, PG_DIAG_MESSAGE_PRIMARY, PG_DIAG_SCHEMA_NAME, PG_DIAG_SEVERITY, PG_DIAG_SOURCE_FILE, PG_DIAG_SOURCE_FUNCTION, PG_DIAG_SOURCE_LINE, PG_DIAG_SQLSTATE, PG_DIAG_STATEMENT_POSITION, PG_DIAG_TABLE_NAME } from '../../include/postgres_ext.ts';
import { INT_MAX, SIZE_MAX } from '../../include/system.ts';
import { pqDropConnection } from './fe-connect.ts';
import { PQclear, PQgetResult, PQgetlineAsync, PQisBusy, PQmakeEmptyPGresult, PQresultErrorField, pqClearAsyncResult, pqCommandQueueAdvance, pqInternalNotice, pqPrepareAsyncResult, pqResultAlloc, pqResultStrdup, pqRowProcessor, pqSaveErrorResult, pqSaveMessageField, pqSaveParameterStatus, pqSetResultError } from './fe-exec.ts';
import { PQmblenBounded, libpq_append_conn_error, pqCheckInBufferSpace, pqFlush, pqGetInt, pqGetc, pqGetnchar, pqGets, pqParseDone, pqPutInt, pqPutMsgEnd, pqPutMsgStart, pqPutnchar, pqReadData, pqSkipnchar, pqWait } from './fe-misc.ts';
import { CONNECTION_BAD, PGRES_COMMAND_OK, PGRES_COPY_BOTH, PGRES_COPY_IN, PGRES_COPY_OUT, PGRES_EMPTY_QUERY, PGRES_FATAL_ERROR, PGRES_NONFATAL_ERROR, PGRES_PIPELINE_SYNC, PGRES_TUPLES_CHUNK, PGRES_TUPLES_OK, PGnotify, PGresAttDesc, PQArgBlock, PQERRORS_SQLSTATE, PQERRORS_TERSE, PQERRORS_VERBOSE, PQSHOW_CONTEXT_ALWAYS, PQSHOW_CONTEXT_ERRORS, PQTRANS_IDLE, PQTRANS_INERROR, PQTRANS_INTRANS, PQTRANS_UNKNOWN, PQ_PIPELINE_ABORTED, PQ_PIPELINE_OFF, PQ_PIPELINE_ON } from './libpq-fe.ts';
import { CMDSTATUS_LEN, PGASYNC_BUSY, PGASYNC_COPY_BOTH, PGASYNC_COPY_IN, PGASYNC_COPY_OUT, PGASYNC_IDLE, PGASYNC_READY, PGQUERY_CLOSE, PGQUERY_DESCRIBE, PGQUERY_PREPARE, PGQUERY_SIMPLE, PGdataValue, PGresParamDesc, PQEnvironmentOption } from './libpq-int.ts';
import { appendPQExpBuffer, appendPQExpBufferChar, appendPQExpBufferStr, initPQExpBuffer, resetPQExpBuffer, termPQExpBuffer } from './pqexpbuffer.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Ptr, allocOf, byteBox, fieldRef, memcpy, memset, numbers, poke, rawOf, reallocOf, scalarBox, toInt16, typed } from '../../runtime/c.ts';
import { atoi, free, malloc, strcpy, strdup, strlcpy, strlen, strncmp } from '../../runtime/libc.ts';
import { getenv } from '../../runtime/sys.ts';
import type { ProtocolVersion } from '../../include/libpq/pqcomm.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { ExecStatusType, PGContextVisibility, PGVerbosity } from './libpq-fe.ts';
import type { PGconn, PGresult } from './libpq-int.ts';

export const DISPLAY_SIZE = 60;
export const MIN_RIGHT_CUT = 10;

// This macro lists the backend message types that could be "long" (more
// than a couple of kilobytes).

/**
 * parseInput: if appropriate, parse input data from backend
 * until input is exhausted or a stopping state is reached.
 * Note that this function will NOT attempt to read more data from the backend.
 */
export function pqParseInput3(conn: PGconn): void {
  const id = byteBox(0);
  const msgLength = [0];
  let avail: number = 0;
  // Loop to parse successive complete messages available in the buffer.
  for (;;) {
    // Try to read a message.  First get the type code and length. Return
    // if not enough data.
    conn.inCursor = conn.inStart;
    if (pqGetc(id, conn)) {
      return;
    }
    if (pqGetInt(msgLength, 4, conn)) {
      return;
    }
    // Try to validate message type/length here.  A length less than 4 is
    // definitely broken.  Large lengths should only be believed for a few
    // message types.
    if (msgLength[0] < 4) {
      handleSyncLoss(conn, id.$m.i8[id.$o], msgLength[0]);
      return;
    }
    if (msgLength[0] > 30000 && !(id.$m.i8[id.$o] === 100 /* 'd' */ || id.$m.i8[id.$o] === 68 /* 'D' */ || id.$m.i8[id.$o] === 69 /* 'E' */ || id.$m.i8[id.$o] === 86 /* 'V' */ || id.$m.i8[id.$o] === 78 /* 'N' */ || id.$m.i8[id.$o] === 65 /* 'A' */ || id.$m.i8[id.$o] === 84 /* 'T' */ || id.$m.i8[id.$o] === 116 /* 't' */)) {
      handleSyncLoss(conn, id.$m.i8[id.$o], msgLength[0]);
      return;
    }
    // Can't process if message body isn't all here yet.
    msgLength[0] -= 4;
    avail = conn.inEnd - conn.inCursor;
    if (avail < msgLength[0]) {
      // Before returning, enlarge the input buffer if needed to hold
      // the whole message.  This is better than leaving it to
      // pqReadData because we can avoid multiple cycles of realloc()
      // when the message is large; also, we can implement a reasonable
      // recovery strategy if we are unable to make the buffer big
      // enough.
      if (pqCheckInBufferSpace(conn.inCursor + msgLength[0], conn)) {
        // Abandon the connection.  There's not much else we can
        // safely do; we can't just ignore the message or we could
        // miss important changes to the connection state.
        // pqCheckInBufferSpace() already reported the error.
        handleFatalError(conn);
      }
      return;
    }
    // NOTIFY and NOTICE messages can happen in any state; always process
    // them right away.
    //
    // Most other messages should only be processed while in BUSY state.
    // (In particular, in READY state we hold off further parsing until
    // the application collects the current PGresult.)
    //
    // However, if the state is IDLE then we got trouble; we need to deal
    // with the unexpected message somehow.
    //
    // ParameterStatus ('S') messages are a special case: in IDLE state we
    // must process 'em (this case could happen if a new value was adopted
    // from config file due to SIGHUP), but otherwise we hold off until
    // BUSY state.
    if (id.$m.i8[id.$o] === PqMsg_NotificationResponse) {
      if (getNotify(conn)) {
        return;
      }
    } else if (id.$m.i8[id.$o] === PqMsg_NoticeResponse) {
      if (pqGetErrorNotice3(conn, false)) {
        return;
      }
    } else if (conn.asyncStatus !== PGASYNC_BUSY) {
      // If not IDLE state, just wait ...
      if (conn.asyncStatus !== PGASYNC_IDLE) {
        return;
      }
      // Unexpected message in IDLE state; need to recover somehow.
      // ERROR messages are handled using the notice processor;
      // ParameterStatus is handled normally; anything else is just
      // dropped on the floor after displaying a suitable warning
      // notice.  (An ERROR is very possibly the backend telling us why
      // it is about to close the connection, so we don't want to just
      // discard it...)
      if (id.$m.i8[id.$o] === PqMsg_ErrorResponse) {
        if (pqGetErrorNotice3(conn, false)) { // treat as notice
          return;
        }
      } else if (id.$m.i8[id.$o] === PqMsg_ParameterStatus) {
        if (getParameterStatus(conn)) {
          return;
        }
      } else {
        // Any other case is unexpected and we summarily skip it
        pqInternalNotice(conn.noticeHooks, "message type 0x%02x arrived from server while idle", id.$m.i8[id.$o]);
        // Discard the unexpected message
        conn.inCursor += msgLength[0];
      }
    } else {
      // In BUSY state, we can process everything.
      switch (id.$m.i8[id.$o]) {
        case PqMsg_CommandComplete:
          if (pqGets(conn.workBuffer, conn)) {
            return;
          }
          if (!(conn.result !== null || conn.error_result)) {
            conn.result = PQmakeEmptyPGresult(conn, PGRES_COMMAND_OK);
            if (conn.result === null) {
              libpq_append_conn_error(conn, "out of memory");
              pqSaveErrorResult(conn);
            }
          }
          if (conn.result) {
            strlcpy(conn.result.cmdStatus, conn.workBuffer.data, CMDSTATUS_LEN);
          }
          conn.asyncStatus = PGASYNC_READY;
          break;
        case PqMsg_ErrorResponse:
          if (pqGetErrorNotice3(conn, true)) {
            return;
          }
          conn.asyncStatus = PGASYNC_READY;
          break;
        case PqMsg_ReadyForQuery:
          if (getReadyForQuery(conn)) {
            return;
          }
          if (conn.pipelineStatus !== PQ_PIPELINE_OFF) {
            conn.result = PQmakeEmptyPGresult(conn, PGRES_PIPELINE_SYNC);
            if (conn.result === null) {
              libpq_append_conn_error(conn, "out of memory");
              pqSaveErrorResult(conn);
            } else {
              conn.pipelineStatus = PQ_PIPELINE_ON;
              conn.asyncStatus = PGASYNC_READY;
            }
          } else {
            // Advance the command queue and set us idle
            pqCommandQueueAdvance(conn, true, false);
            conn.asyncStatus = PGASYNC_IDLE;
          }
          break;
        case PqMsg_EmptyQueryResponse:
          if (!(conn.result !== null || conn.error_result)) {
            conn.result = PQmakeEmptyPGresult(conn, PGRES_EMPTY_QUERY);
            if (conn.result === null) {
              libpq_append_conn_error(conn, "out of memory");
              pqSaveErrorResult(conn);
            }
          }
          conn.asyncStatus = PGASYNC_READY;
          break;
        case PqMsg_ParseComplete:
          // If we're doing PQprepare, we're done; else ignore
          if (conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass === PGQUERY_PREPARE) {
            if (!(conn.result !== null || conn.error_result)) {
              conn.result = PQmakeEmptyPGresult(conn, PGRES_COMMAND_OK);
              if (conn.result === null) {
                libpq_append_conn_error(conn, "out of memory");
                pqSaveErrorResult(conn);
              }
            }
            conn.asyncStatus = PGASYNC_READY;
          }
          break;
        case PqMsg_BindComplete:
          // Nothing to do for this message type
          break;
        case PqMsg_CloseComplete:
          // If we're doing PQsendClose, we're done; else ignore
          if (conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass === PGQUERY_CLOSE) {
            if (!(conn.result !== null || conn.error_result)) {
              conn.result = PQmakeEmptyPGresult(conn, PGRES_COMMAND_OK);
              if (conn.result === null) {
                libpq_append_conn_error(conn, "out of memory");
                pqSaveErrorResult(conn);
              }
            }
            conn.asyncStatus = PGASYNC_READY;
          }
          break;
        case PqMsg_ParameterStatus:
          if (getParameterStatus(conn)) {
            return;
          }
          break;
        case PqMsg_BackendKeyData:
          // This is expected only during backend startup, but it's
          // just as easy to handle it as part of the main loop.
          // Save the data and continue processing.
          if (getBackendKeyData(conn, msgLength[0])) {
            return;
          }
          break;
        case PqMsg_RowDescription:
          if (conn.error_result || conn.result !== null && conn.result.resultStatus === PGRES_FATAL_ERROR) {
            // We've already choked for some reason.  Just discard
            // the data till we get to the end of the query.
            conn.inCursor += msgLength[0];
          } else if (conn.result === null || conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass === PGQUERY_DESCRIBE) {
            // First 'T' in a query sequence
            if (getRowDescriptions(conn, msgLength[0])) {
              return;
            }
          } else {
            // A new 'T' message is treated as the start of
            // another PGresult.  (It is not clear that this is
            // really possible with the current backend.) We stop
            // parsing until the application accepts the current
            // result.
            conn.asyncStatus = PGASYNC_READY;
            return;
          }
          break;
        case PqMsg_NoData:
          // NoData indicates that we will not be seeing a
          // RowDescription message because the statement or portal
          // inquired about doesn't return rows.
          //
          // If we're doing a Describe, we have to pass something
          // back to the client, so set up a COMMAND_OK result,
          // instead of PGRES_TUPLES_OK.  Otherwise we can just
          // ignore this message.
          if (conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass === PGQUERY_DESCRIBE) {
            if (!(conn.result !== null || conn.error_result)) {
              conn.result = PQmakeEmptyPGresult(conn, PGRES_COMMAND_OK);
              if (conn.result === null) {
                libpq_append_conn_error(conn, "out of memory");
                pqSaveErrorResult(conn);
              }
            }
            conn.asyncStatus = PGASYNC_READY;
          }
          break;
        case PqMsg_ParameterDescription:
          if (getParamDescriptions(conn, msgLength[0])) {
            return;
          }
          break;
        case PqMsg_DataRow:
          if (conn.result !== null && (conn.result.resultStatus === PGRES_TUPLES_OK || conn.result.resultStatus === PGRES_TUPLES_CHUNK)) {
            // Read another tuple of a normal query response
            if (getAnotherTuple(conn, msgLength[0])) {
              return;
            }
          } else if (conn.error_result || conn.result !== null && conn.result.resultStatus === PGRES_FATAL_ERROR) {
            // We've already choked for some reason.  Just discard
            // tuples till we get to the end of the query.
            conn.inCursor += msgLength[0];
          } else {
            // Set up to report error at end of query
            libpq_append_conn_error(conn, "server sent data (\"D\" message) without prior row description (\"T\" message)");
            pqSaveErrorResult(conn);
            // Discard the unexpected message
            conn.inCursor += msgLength[0];
          }
          break;
        case PqMsg_CopyInResponse:
          if (getCopyStart(conn, PGRES_COPY_IN)) {
            return;
          }
          conn.asyncStatus = PGASYNC_COPY_IN;
          break;
        case PqMsg_CopyOutResponse:
          if (getCopyStart(conn, PGRES_COPY_OUT)) {
            return;
          }
          conn.asyncStatus = PGASYNC_COPY_OUT;
          conn.copy_already_done = 0;
          break;
        case PqMsg_CopyBothResponse:
          if (getCopyStart(conn, PGRES_COPY_BOTH)) {
            return;
          }
          conn.asyncStatus = PGASYNC_COPY_BOTH;
          conn.copy_already_done = 0;
          break;
        case PqMsg_CopyData:
          // If we see Copy Data, just silently drop it.  This would
          // only occur if application exits COPY OUT mode too
          // early.
          conn.inCursor += msgLength[0];
          break;
        case PqMsg_CopyDone:
          // If we see Copy Done, just silently drop it.  This is
          // the normal case during PQendcopy.  We will keep
          // swallowing data, expecting to see command-complete for
          // the COPY command.
          break;
        default:
          libpq_append_conn_error(conn, "unexpected response from server; first received character was \"%c\"", id.$m.i8[id.$o]);
          // build an error result holding the error message
          pqSaveErrorResult(conn);
          // not sure if we will see more, so go to ready state
          conn.asyncStatus = PGASYNC_READY;
          // Discard the unexpected message
          conn.inCursor += msgLength[0];
          break;
      }
      // switch on protocol character
    }
    // Successfully consumed this message
    if (conn.inCursor === conn.inStart + 5 + msgLength[0]) {
      // Normal case: parsing agrees with specified length
      pqParseDone(conn, conn.inCursor);
    } else if (conn.error_result && conn.status === CONNECTION_BAD) {
      // The connection was abandoned and we already reported it
      return;
    } else {
      // Trouble --- report it
      libpq_append_conn_error(conn, "message contents do not agree with length in message type \"%c\"", id.$m.i8[id.$o]);
      // build an error result holding the error message
      pqSaveErrorResult(conn);
      conn.asyncStatus = PGASYNC_READY;
      // trust the specified message length as what to skip
      conn.inStart += 5 + msgLength[0];
    }
  }
}

/**
 * handleFatalError: clean up after a nonrecoverable error
 *
 * This is for errors where we need to abandon the connection.  The caller has
 * already saved the error message in conn->errorMessage.
 */
export function handleFatalError(conn: PGconn): void {
  // build an error result holding the error message
  pqSaveErrorResult(conn);
  conn.asyncStatus = PGASYNC_READY; // drop out of PQgetResult wait loop
  // flush input data since we're giving up on processing it
  pqDropConnection(conn, true);
  conn.status = CONNECTION_BAD; // No more connection to backend
}

/**
 * handleSyncLoss: clean up after loss of message-boundary sync
 *
 * There isn't really a lot we can do here except abandon the connection.
 */
export function handleSyncLoss(conn: PGconn, id: number, msgLength: number): void {
  libpq_append_conn_error(conn, "lost synchronization with server: got message type \"%c\", length %d", id, msgLength);
  handleFatalError(conn);
}

/**
 * parseInput subroutine to read a 'T' (row descriptions) message.
 * We'll build a new PGresult structure (unless called for a Describe
 * command for a prepared statement) containing the attribute data.
 * Returns: 0 if processed message successfully, EOF to suspend parsing
 * (the latter case is not actually used currently).
 */
export function getRowDescriptions(conn: PGconn, msgLength: number): number {
  let result: PGresult = null;
  let nfields: number = 0;
  let errmsg: Ptr = null;
  let i: number = 0;
  advance_and_error: {
    // When doing Describe for a prepared statement, there'll already be a
    // PGresult created by getParamDescriptions, and we should fill data into
    // that.  Otherwise, create a new, empty PGresult.
    if (conn.cmd_queue_head === null || conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass === PGQUERY_DESCRIBE) {
      if (conn.result) {
        result = conn.result;
      } else {
        result = PQmakeEmptyPGresult(conn, PGRES_COMMAND_OK);
      }
    } else {
      result = PQmakeEmptyPGresult(conn, PGRES_TUPLES_OK);
    }
    if (result === null) {
      errmsg = null; // means "out of memory", see below
      break advance_and_error;
    }
    // parseInput already read the 'T' label and message length.
    // the next two bytes are the number of fields
    if (pqGetInt(result.numAttributes$, 2, conn)) {
      // We should not run out of data here, so complain
      errmsg = $("insufficient data in \"T\" message");
      break advance_and_error;
    }
    nfields = result.numAttributes;
    // allocate space for the attribute descriptors
    if (nfields > 0) {
      result.attDescs = PGresAttDesc.of(pqResultAlloc(result, nfields * PGresAttDesc.$size, true));
      if (result.attDescs === null) {
        errmsg = null; // means "out of memory", see below
        break advance_and_error;
      }
      memset(result.attDescs, 0, nfields * PGresAttDesc.$size);
    }
    // result->binary is true only if ALL columns are binary
    result.binary = nfields > 0 ? 1 : 0;
    // get type info
    for (i = 0; i < nfields; i++) {
      const tableid = [0];
      const columnid = [0];
      const typid = [0];
      const typlen = [0];
      const atttypmod = [0];
      const format = [0];
      if (pqGets(conn.workBuffer, conn) !== 0 || pqGetInt(tableid, 4, conn) !== 0 || pqGetInt(columnid, 2, conn) !== 0 || pqGetInt(typid, 4, conn) !== 0 || pqGetInt(typlen, 2, conn) !== 0 || pqGetInt(atttypmod, 4, conn) !== 0 || pqGetInt(format, 2, conn) !== 0) {
        // We should not run out of data here, so complain
        errmsg = $("insufficient data in \"T\" message");
        break advance_and_error;
      }
      // Since pqGetInt treats 2-byte integers as unsigned, we need to
      // coerce these results to signed form.
      columnid[0] = toInt16(columnid[0]);
      typlen[0] = toInt16(typlen[0]);
      format[0] = toInt16(format[0]);
      PGresAttDesc.at(result.attDescs, i).name = pqResultStrdup(result, conn.workBuffer.data);
      if (PGresAttDesc.at(result.attDescs, i).name === null) {
        errmsg = null; // means "out of memory", see below
        break advance_and_error;
      }
      PGresAttDesc.at(result.attDescs, i).tableid = tableid[0] >>> 0;
      PGresAttDesc.at(result.attDescs, i).columnid = columnid[0];
      PGresAttDesc.at(result.attDescs, i).format = format[0];
      PGresAttDesc.at(result.attDescs, i).typid = typid[0] >>> 0;
      PGresAttDesc.at(result.attDescs, i).typlen = typlen[0];
      PGresAttDesc.at(result.attDescs, i).atttypmod = atttypmod[0];
      if (format[0] !== 1) {
        result.binary = 0;
      }
    }
    // Success!
    conn.result = result;
    // If we're doing a Describe, we're done, and ready to pass the result
    // back to the client.
    if (conn.cmd_queue_head === null || conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass === PGQUERY_DESCRIBE) {
      conn.asyncStatus = PGASYNC_READY;
      return 0;
    }
    // We could perform additional setup for the new result set here, but for
    // now there's nothing else to do.
    // And we're done.
    return 0;
  }
  // Discard unsaved result, if any
  if (result !== null && result !== conn.result) {
    PQclear(result);
  }
  // Replace partially constructed result with an error result. First
  // discard the old result to try to win back some memory.
  pqClearAsyncResult(conn);
  // If preceding code didn't provide an error message, assume "out of
  // memory" was meant.  The advantage of having this special case is that
  // freeing the old result first greatly improves the odds that gettext()
  // will succeed in providing a translation.
  if (errmsg === null) {
    errmsg = $("out of memory for query result");
  }
  appendPQExpBuffer(conn.errorMessage, "%s\n", errmsg);
  pqSaveErrorResult(conn);
  // Show the message as fully consumed, else pqParseInput3 will overwrite
  // our error with a complaint about that.
  conn.inCursor = conn.inStart + 5 + msgLength;
  // Return zero to allow input parsing to continue.  Subsequent "D"
  // messages will be ignored until we get to end of data, since an error
  // result is already set up.
  return 0;
}

/**
 * parseInput subroutine to read a 't' (ParameterDescription) message.
 * We'll build a new PGresult structure containing the parameter data.
 * Returns: 0 if processed message successfully, EOF to suspend parsing
 * (the latter case is not actually used currently).
 */
export function getParamDescriptions(conn: PGconn, msgLength: number): number {
  let result: PGresult = null;
  let errmsg: Ptr = null;
  let nparams: number = 0;
  let i: number = 0;
  advance_and_error: {
    not_enough_data: {
      errmsg = null; // means "out of memory", see below
      result = PQmakeEmptyPGresult(conn, PGRES_COMMAND_OK);
      if (result === null) {
        break advance_and_error;
      }
      // parseInput already read the 't' label and message length.
      // the next two bytes are the number of parameters
      if (pqGetInt(result.numParameters$, 2, conn)) {
        break not_enough_data;
      }
      nparams = result.numParameters;
      // allocate space for the parameter descriptors
      if (nparams > 0) {
        result.paramDescs = PGresParamDesc.of(pqResultAlloc(result, nparams * PGresParamDesc.$size, true));
        if (result.paramDescs === null) {
          break advance_and_error;
        }
        memset(result.paramDescs, 0, nparams * PGresParamDesc.$size);
      }
      // get parameter info
      for (i = 0; i < nparams; i++) {
        const typid = [0];
        if (pqGetInt(typid, 4, conn)) {
          break not_enough_data;
        }
        PGresParamDesc.at(result.paramDescs, i).typid = typid[0] >>> 0;
      }
      // Success!
      conn.result = result;
      return 0;
    }
    errmsg = $("insufficient data in \"t\" message");
  }
  // Discard unsaved result, if any
  if (result !== null && result !== conn.result) {
    PQclear(result);
  }
  // Replace partially constructed result with an error result. First
  // discard the old result to try to win back some memory.
  pqClearAsyncResult(conn);
  // If preceding code didn't provide an error message, assume "out of
  // memory" was meant.  The advantage of having this special case is that
  // freeing the old result first greatly improves the odds that gettext()
  // will succeed in providing a translation.
  if (errmsg === null) {
    errmsg = $("out of memory");
  }
  appendPQExpBuffer(conn.errorMessage, "%s\n", errmsg);
  pqSaveErrorResult(conn);
  // Show the message as fully consumed, else pqParseInput3 will overwrite
  // our error with a complaint about that.
  conn.inCursor = conn.inStart + 5 + msgLength;
  // Return zero to allow input parsing to continue.  Essentially, we've
  // replaced the COMMAND_OK result with an error result, but since this
  // doesn't affect the protocol state, it's fine.
  return 0;
}

/**
 * parseInput subroutine to read a 'D' (row data) message.
 * We fill rowbuf with column pointers and then call the row processor.
 * Returns: 0 if processed message successfully, EOF to suspend parsing
 * (the latter case is not actually used currently).
 */
export function getAnotherTuple(conn: PGconn, msgLength: number): number {
  let result: PGresult = null;
  let nfields: number = 0;
  let errmsg = [null] as Arr<Ptr>;
  let rowbuf: PGdataValue = null;
  let tupnfields = [0];
  let vlen = [0];
  let i: number = 0;
  advance_and_error: {
    result = conn.result;
    nfields = result.numAttributes; // # fields from tuple // length of the current field value
    // Get the field count and make sure it's what we expect
    if (pqGetInt(tupnfields, 2, conn)) {
      // We should not run out of data here, so complain
      errmsg[0] = $("insufficient data in \"D\" message");
      break advance_and_error;
    }
    if (tupnfields[0] !== nfields) {
      errmsg[0] = $("unexpected field count in \"D\" message");
      break advance_and_error;
    }
    // Resize row buffer if needed
    rowbuf = conn.rowBuf;
    if (nfields > conn.rowBufLen) {
      rowbuf = reallocOf(rowbuf, PGdataValue, nfields * PGdataValue.$size);
      if (rowbuf === null) {
        errmsg[0] = null; // means "out of memory", see below
        break advance_and_error;
      }
      conn.rowBuf = rowbuf;
      conn.rowBufLen = nfields;
    }
    // Scan the fields
    for (i = 0; i < nfields; i++) {
      // get the value length
      if (pqGetInt(vlen, 4, conn)) {
        // We should not run out of data here, so complain
        errmsg[0] = $("insufficient data in \"D\" message");
        break advance_and_error;
      }
      PGdataValue.at(rowbuf, i).len = vlen[0];
      // rowbuf[i].value always points to the next address in the data
      // buffer even if the value is NULL.  This allows row processors to
      // estimate data sizes more easily.
      PGdataValue.at(rowbuf, i).value = conn.inBuffer.$add(conn.inCursor);
      // Skip over the data value
      if (vlen[0] > 0) {
        if (pqSkipnchar(vlen[0], conn)) {
          // We should not run out of data here, so complain
          errmsg[0] = $("insufficient data in \"D\" message");
          break advance_and_error;
        }
      }
    }
    // Process the collected row
    errmsg[0] = null;
    if (pqRowProcessor(conn, errmsg)) {
      return 0; // normal, successful exit
    }
  }
  // pqRowProcessor failed, fall through to report it
  // Replace partially constructed result with an error result. First
  // discard the old result to try to win back some memory.
  pqClearAsyncResult(conn);
  // If preceding code didn't provide an error message, assume "out of
  // memory" was meant.  The advantage of having this special case is that
  // freeing the old result first greatly improves the odds that gettext()
  // will succeed in providing a translation.
  if (errmsg[0] === null) {
    errmsg[0] = $("out of memory for query result");
  }
  appendPQExpBuffer(conn.errorMessage, "%s\n", errmsg[0]);
  pqSaveErrorResult(conn);
  // Show the message as fully consumed, else pqParseInput3 will overwrite
  // our error with a complaint about that.
  conn.inCursor = conn.inStart + 5 + msgLength;
  // Return zero to allow input parsing to continue.  Subsequent "D"
  // messages will be ignored until we get to end of data, since an error
  // result is already set up.
  return 0;
}

/**
 * Attempt to read an Error or Notice response message.
 * This is possible in several places, so we break it out as a subroutine.
 *
 * Entry: 'E' or 'N' message type and length have already been consumed.
 * Exit: returns 0 if successfully consumed message.
 *    returns EOF if not enough data.
 */
export function pqGetErrorNotice3(conn: PGconn, isError: boolean): number {
  let res: PGresult = null;
  let have_position: boolean = false;
  let workBuf: PQExpBufferData;
  let id = byteBox(0);
  fail: {
    res = null;
    have_position = false;
    workBuf = new PQExpBufferData();
    // If in pipeline mode, set error indicator for it
    if (isError && conn.pipelineStatus !== PQ_PIPELINE_OFF) {
      conn.pipelineStatus = PQ_PIPELINE_ABORTED;
    }
    // If this is an error message, pre-emptively clear any incomplete query
    // result we may have.  We'd just throw it away below anyway, and
    // releasing it before collecting the error might avoid out-of-memory.
    if (isError) {
      pqClearAsyncResult(conn);
    }
    // Since the fields might be pretty long, we create a temporary
    // PQExpBuffer rather than using conn->workBuffer.  workBuffer is intended
    // for stuff that is expected to be short.  We shouldn't use
    // conn->errorMessage either, since this might be only a notice.
    initPQExpBuffer(workBuf);
    // Make a PGresult to hold the accumulated fields.  We temporarily lie
    // about the result status, so that PQmakeEmptyPGresult doesn't uselessly
    // copy conn->errorMessage.
    //
    // NB: This allocation can fail, if you run out of memory. The rest of the
    // function handles that gracefully, and we still try to set the error
    // message as the connection's error message.
    res = PQmakeEmptyPGresult(conn, PGRES_EMPTY_QUERY);
    if (res) {
      res.resultStatus = (isError ? PGRES_FATAL_ERROR : PGRES_NONFATAL_ERROR) >>> 0;
    }
    // Read the fields and save into res.
    //
    // While at it, save the SQLSTATE in conn->last_sqlstate, and note whether
    // we saw a PG_DIAG_STATEMENT_POSITION field.
    for (;;) {
      if (pqGetc(id, conn)) {
        break fail;
      }
      if (id.$m.i8[id.$o] === 0 /* \x0 */) {
        break;
      }
      // terminator found
      if (pqGets(workBuf, conn)) {
        break fail;
      }
      pqSaveMessageField(res, id.$m.i8[id.$o], workBuf.data);
      if (id.$m.i8[id.$o] === PG_DIAG_SQLSTATE) {
        strlcpy(conn.last_sqlstate, workBuf.data, 6);
      } else if (id.$m.i8[id.$o] === PG_DIAG_STATEMENT_POSITION) {
        have_position = true;
      }
    }
    // Save the active query text, if any, into res as well; but only if we
    // might need it for an error cursor display, which is only true if there
    // is a PG_DIAG_STATEMENT_POSITION field.
    if (have_position && res !== null && conn.cmd_queue_head !== null && conn.cmd_queue_head.query !== null) {
      res.errQuery = pqResultStrdup(res, conn.cmd_queue_head.query);
    }
    // Now build the "overall" error message for PQresultErrorMessage.
    resetPQExpBuffer(workBuf);
    pqBuildErrorMessage3(workBuf, res, conn.verbosity, conn.show_context);
    // Either save error as current async result, or just emit the notice.
    if (isError) {
      pqClearAsyncResult(conn); // redundant, but be safe
      if (res) {
        pqSetResultError(res, workBuf, 0);
        conn.result = res;
      } else {
        // Fall back to using the internal-error processing paths
        conn.error_result = true;
      }
      if (workBuf.maxlen === 0) {
        libpq_append_conn_error(conn, "out of memory");
      } else {
        appendPQExpBufferStr(conn.errorMessage, workBuf.data);
      }
    } else {
      // if we couldn't allocate the result set, just discard the NOTICE
      if (res) {
        // We can cheat a little here and not copy the message.  But if we
        // were unlucky enough to run out of memory while filling workBuf,
        // insert "out of memory", as in pqSetResultError.
        if (workBuf.maxlen === 0) {
          res.errMsg = $("out of memory\n");
        } else {
          res.errMsg = workBuf.data;
        }
        if (res.noticeHooks.noticeRec !== null) {
          res.noticeHooks.noticeRec(res.noticeHooks.noticeRecArg, res);
        }
        PQclear(res);
      }
    }
    termPQExpBuffer(workBuf);
    return 0;
  }
  PQclear(res);
  termPQExpBuffer(workBuf);
  return -1;
}

/**
 * Construct an error message from the fields in the given PGresult,
 * appending it to the contents of "msg".
 */
export function pqBuildErrorMessage3(msg: PQExpBufferData, res: PGresult, verbosity: PGVerbosity, show_context: PGContextVisibility): void {
  let val: Ptr = null;
  let querytext: Ptr = null;
  let querypos: number = 0;
  // If we couldn't allocate a PGresult, just say "out of memory"
  if (res === null) {
    appendPQExpBufferStr(msg, $("out of memory\n"));
    return;
  }
  // If we don't have any broken-down fields, just return the base message.
  // This mainly applies if we're given a libpq-generated error result.
  if (res.errFields === null) {
    if (res.errMsg !== null && res.errMsg.$i8(0) !== 0) {
      appendPQExpBufferStr(msg, res.errMsg);
    } else {
      appendPQExpBufferStr(msg, $("no error message available\n"));
    }
    return;
  }
  // Else build error message from relevant fields
  val = PQresultErrorField(res, PG_DIAG_SEVERITY);
  if (val) {
    appendPQExpBuffer(msg, "%s:  ", val);
  }
  if (verbosity === PQERRORS_SQLSTATE) {
    // If we have a SQLSTATE, print that and nothing else.  If not (which
    // shouldn't happen for server-generated errors, but might possibly
    // happen for libpq-generated ones), fall back to TERSE format, as
    // that seems better than printing nothing at all.
    val = PQresultErrorField(res, PG_DIAG_SQLSTATE);
    if (val) {
      appendPQExpBuffer(msg, "%s\n", val);
      return;
    }
    verbosity = PQERRORS_TERSE;
  }
  if (verbosity === PQERRORS_VERBOSE) {
    val = PQresultErrorField(res, PG_DIAG_SQLSTATE);
    if (val) {
      appendPQExpBuffer(msg, "%s: ", val);
    }
  }
  val = PQresultErrorField(res, PG_DIAG_MESSAGE_PRIMARY);
  if (val) {
    appendPQExpBufferStr(msg, val);
  }
  val = PQresultErrorField(res, PG_DIAG_STATEMENT_POSITION);
  if (val) {
    if (verbosity !== PQERRORS_TERSE && res.errQuery !== null) {
      // emit position as a syntax cursor display
      querytext = res.errQuery;
      querypos = atoi(val);
    } else {
      // emit position as text addition to primary message
      // translator: %s represents a digit string
      appendPQExpBuffer(msg, " at character %s", val);
    }
  } else {
    val = PQresultErrorField(res, PG_DIAG_INTERNAL_POSITION);
    if (val) {
      querytext = PQresultErrorField(res, PG_DIAG_INTERNAL_QUERY);
      if (verbosity !== PQERRORS_TERSE && querytext !== null) {
        // emit position as a syntax cursor display
        querypos = atoi(val);
      } else {
        // emit position as text addition to primary message
        // translator: %s represents a digit string
        appendPQExpBuffer(msg, " at character %s", val);
      }
    }
  }
  appendPQExpBufferChar(msg, 10 /* \xa */);
  if (verbosity !== PQERRORS_TERSE) {
    if (querytext !== null && querypos > 0) {
      reportErrorPosition(msg, querytext, querypos, res.client_encoding);
    }
    val = PQresultErrorField(res, PG_DIAG_MESSAGE_DETAIL);
    if (val) {
      appendPQExpBuffer(msg, "DETAIL:  %s\n", val);
    }
    val = PQresultErrorField(res, PG_DIAG_MESSAGE_HINT);
    if (val) {
      appendPQExpBuffer(msg, "HINT:  %s\n", val);
    }
    val = PQresultErrorField(res, PG_DIAG_INTERNAL_QUERY);
    if (val) {
      appendPQExpBuffer(msg, "QUERY:  %s\n", val);
    }
    if (show_context === PQSHOW_CONTEXT_ALWAYS || show_context === PQSHOW_CONTEXT_ERRORS && res.resultStatus === PGRES_FATAL_ERROR) {
      val = PQresultErrorField(res, PG_DIAG_CONTEXT);
      if (val) {
        appendPQExpBuffer(msg, "CONTEXT:  %s\n", val);
      }
    }
  }
  if (verbosity === PQERRORS_VERBOSE) {
    val = PQresultErrorField(res, PG_DIAG_SCHEMA_NAME);
    if (val) {
      appendPQExpBuffer(msg, "SCHEMA NAME:  %s\n", val);
    }
    val = PQresultErrorField(res, PG_DIAG_TABLE_NAME);
    if (val) {
      appendPQExpBuffer(msg, "TABLE NAME:  %s\n", val);
    }
    val = PQresultErrorField(res, PG_DIAG_COLUMN_NAME);
    if (val) {
      appendPQExpBuffer(msg, "COLUMN NAME:  %s\n", val);
    }
    val = PQresultErrorField(res, PG_DIAG_DATATYPE_NAME);
    if (val) {
      appendPQExpBuffer(msg, "DATATYPE NAME:  %s\n", val);
    }
    val = PQresultErrorField(res, PG_DIAG_CONSTRAINT_NAME);
    if (val) {
      appendPQExpBuffer(msg, "CONSTRAINT NAME:  %s\n", val);
    }
  }
  if (verbosity === PQERRORS_VERBOSE) {
    let valf: Ptr = null;
    let vall: Ptr = null;
    valf = PQresultErrorField(res, PG_DIAG_SOURCE_FILE);
    vall = PQresultErrorField(res, PG_DIAG_SOURCE_LINE);
    val = PQresultErrorField(res, PG_DIAG_SOURCE_FUNCTION);
    if (val !== null || valf !== null || vall !== null) {
      appendPQExpBufferStr(msg, $("LOCATION:  "));
      if (val) {
        appendPQExpBuffer(msg, "%s, ", val);
      }
      if (valf !== null && vall !== null) {
        // unlikely we'd have just one
        appendPQExpBuffer(msg, "%s:%s", valf, vall);
      }
      appendPQExpBufferChar(msg, 10 /* \xa */);
    }
  }
}

/**
 * Add an error-location display to the error message under construction.
 *
 * The cursor location is measured in logical characters; the query string
 * is presumed to be in the specified encoding.
 */
export function reportErrorPosition(msg: PQExpBufferData, query: Ptr, loc: number, encoding: number): void {
  // screen width limit, in screen cols
  // try to keep this far away from EOL
  let wquery: Ptr = null;
  let slen: number = 0;
  let cno: number = 0;
  let i: number = 0;
  let qidx: Arr<number> = null;
  let scridx: Arr<number> = null;
  let qoffset: number = 0;
  let scroffset: number = 0;
  let ibeg: number = 0;
  let iend: number = 0;
  let loc_line: number = 0;
  let mb_encoding: boolean = false;
  let beg_trunc: boolean = false;
  let end_trunc: boolean = false;
  // Convert loc from 1-based to 0-based; no-op if out of range
  loc--;
  if (loc < 0) {
    return;
  }
  // Need a writable copy of the query
  wquery = strdup(query);
  if (wquery === null) {
    return; // fail silently if out of memory
  }
  // Each character might occupy multiple physical bytes in the string, and
  // in some Far Eastern character sets it might take more than one screen
  // column as well.  We compute the starting byte offset and starting
  // screen column of each logical character, and store these in qidx[] and
  // scridx[] respectively.
  // We need a safe allocation size.
  //
  // The only caller of reportErrorPosition() is pqBuildErrorMessage3(); it
  // gets its query from either a PQresultErrorField() or a PGcmdQueueEntry,
  // both of which must have fit into conn->inBuffer/outBuffer. So slen fits
  // inside an int, but we can't assume that (slen * sizeof(int)) fits
  // inside a size_t.
  slen = strlen(wquery) + 1 | 0;
  if (slen > 4611686018427387903) {
    free(wquery);
    return;
  }
  qidx = numbers(Int32Array, slen);
  if (qidx === null) {
    free(wquery);
    return;
  }
  scridx = numbers(Int32Array, slen);
  if (scridx === null) {
    free(typed(qidx, "i32"));
    free(wquery);
    return;
  }
  // We can optimize a bit if it's a single-byte encoding
  mb_encoding = pg_encoding_max_length(encoding) !== 1;
  // Within the scanning loop, cno is the current character's logical
  // number, qoffset is its offset in wquery, and scroffset is its starting
  // logical screen column (all indexed from 0).  "loc" is the logical
  // character number of the error location.  We scan to determine loc_line
  // (the 1-based line number containing loc) and ibeg/iend (first character
  // number and last+1 character number of the line containing loc). Note
  // that qidx[] and scridx[] are filled only as far as iend.
  qoffset = 0;
  scroffset = 0;
  loc_line = 1;
  ibeg = 0;
  iend = -1; // -1 means not set yet
  for (cno = 0; wquery.$m.i8[wquery.$o + qoffset] !== 0 /* \x0 */; cno++) {
    const ch: number = wquery.$m.i8[wquery.$o + qoffset];
    qidx[cno] = qoffset;
    scridx[cno] = scroffset;
    // Replace tabs with spaces in the writable copy.  (Later we might
    // want to think about coping with their variable screen width, but
    // not today.)
    if (ch === 9 /* \x9 */) {
      wquery.$m.i8[wquery.$o + qoffset] = 32 /* ' ' */;
    // If end-of-line, count lines and mark positions. Each \r or \n
    // counts as a line except when \r \n appear together.
    } else if (ch === 13 /* \xd */ || ch === 10 /* \xa */) {
      if (cno < loc) {
        if (ch === 13 /* \xd */ || cno === 0 || wquery.$m.i8[wquery.$o + qidx[cno - 1]] !== 13 /* \xd */) {
          loc_line++;
        }
        // extract beginning = last line start before loc.
        ibeg = cno + 1;
      } else {
        // set extract end.
        iend = cno;
        // done scanning.
        break;
      }
    }
    // Advance
    if (mb_encoding) {
      let w: number = 0;
      w = pg_encoding_dsplen(encoding, wquery.$add(qoffset));
      // treat any non-tab control chars as width 1
      if (w <= 0) {
        w = 1;
      }
      scroffset += w;
      qoffset += PQmblenBounded(wquery.$add(qoffset), encoding);
    } else {
      // We assume wide chars only exist in multibyte encodings
      scroffset++;
      qoffset++;
    }
  }
  // Fix up if we didn't find an end-of-line after loc
  if (iend < 0) {
    iend = cno; // query length in chars, +1
    qidx[iend] = qoffset;
    scridx[iend] = scroffset;
  }
  // Print only if loc is within computed query length
  if (loc <= cno) {
    // If the line extracted is too long, we truncate it.
    beg_trunc = false;
    end_trunc = false;
    if (scridx[iend] - scridx[ibeg] > DISPLAY_SIZE) {
      // We first truncate right if it is enough.  This code might be
      // off a space or so on enforcing MIN_RIGHT_CUT if there's a wide
      // character right there, but that should be okay.
      if (scridx[ibeg] + DISPLAY_SIZE >= scridx[loc] + MIN_RIGHT_CUT) {
        while (scridx[iend] - scridx[ibeg] > DISPLAY_SIZE) {
          iend--;
        }
        end_trunc = true;
      } else {
        // Truncate right if not too close to loc.
        while (scridx[loc] + MIN_RIGHT_CUT < scridx[iend]) {
          iend--;
          end_trunc = true;
        }
        // Truncate left if still too long.
        while (scridx[iend] - scridx[ibeg] > DISPLAY_SIZE) {
          ibeg++;
          beg_trunc = true;
        }
      }
    }
    // truncate working copy at desired endpoint
    wquery.$m.i8[wquery.$o + qidx[iend]] = 0 /* \x0 */;
    // Begin building the finished message.
    i = msg.len | 0;
    appendPQExpBuffer(msg, "LINE %d: ", loc_line);
    if (beg_trunc) {
      appendPQExpBufferStr(msg, $("..."));
    }
    // While we have the prefix in the msg buffer, compute its screen
    // width.
    scroffset = 0;
    for (; i < msg.len; i += PQmblenBounded(msg.data.$add(i), encoding)) {
      let w: number = pg_encoding_dsplen(encoding, msg.data.$add(i));
      if (w <= 0) {
        w = 1;
      }
      scroffset += w;
    }
    // Finish up the LINE message line.
    appendPQExpBufferStr(msg, wquery.$add(qidx[ibeg]));
    if (end_trunc) {
      appendPQExpBufferStr(msg, $("..."));
    }
    appendPQExpBufferChar(msg, 10 /* \xa */);
    // Now emit the cursor marker line.
    scroffset += scridx[loc] - scridx[ibeg];
    for (i = 0; i < scroffset; i++) {
      appendPQExpBufferChar(msg, 32 /* ' ' */);
    }
    appendPQExpBufferChar(msg, 94 /* '^' */);
    appendPQExpBufferChar(msg, 10 /* \xa */);
  }
  // Clean up.
  free(typed(scridx, "i32"));
  free(typed(qidx, "i32"));
  free(wquery);
}

/**
 * Attempt to read a NegotiateProtocolVersion message.  Sets conn->pversion
 * to the version that's negotiated by the server.
 *
 * Entry: 'v' message type and length have already been consumed.
 * Exit: returns 0 if successfully consumed message.
 *    returns 1 on failure. The error message is filled in.
 */
export function pqGetNegotiateProtocolVersion3(conn: PGconn): number {
  let their_version = [0];
  let num = [0];
  failure: {
    eof: {
      if (pqGetInt(their_version, 4, conn) !== 0) {
        break eof;
      }
      if (pqGetInt(num, 4, conn) !== 0) {
        break eof;
      }
      // Check the protocol version.
      //
      // PG_PROTOCOL_GREASE is intentionally unsupported and reserved. It's
      // higher than any real version, so check for that first, to get the most
      // specific error message. Then check the upper and lower bounds.
      if (their_version[0] === PG_PROTOCOL_GREASE) {
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server requested \"grease\" protocol version 3.9999");
        break failure;
      }
      if (their_version[0] >>> 0 > conn.pversion) {
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server requested downgrade to a higher-numbered version");
        break failure;
      }
      if (their_version[0] < 196608) {
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server requested downgrade to pre-3.0 protocol version");
        break failure;
      }
      // 3.1 never existed, we went straight from 3.0 to 3.2
      if (their_version[0] === PG_PROTOCOL_RESERVED_31) {
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server requested downgrade to non-existent 3.1 protocol version");
        break failure;
      }
      if (num[0] < 0) {
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server reported negative number of unsupported parameters");
        break failure;
      }
      if (their_version[0] >>> 0 === conn.pversion && num[0] === 0) {
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server negotiated but asks for no changes");
        break failure;
      }
      if (their_version[0] >>> 0 < conn.min_pversion) {
        libpq_append_conn_error(conn, "server only supports protocol version %d.%d, but \"%s\" was set to %d.%d", their_version[0] >> 16, their_version[0] & 0xffff, "min_protocol_version", conn.min_pversion >>> 16, conn.min_pversion & 0xffff);
        break failure;
      }
      // the version is acceptable
      conn.pversion = their_version[0] >>> 0;
      // We don't currently request any protocol extensions, so we don't expect
      // the server to reply with any either.
      for (let i: number = 0; i < num[0]; i++) {
        if (pqGets(conn.workBuffer, conn)) {
          break eof;
        }
        if (strncmp(conn.workBuffer.data, $("_pq_."), 5) !== 0) {
          libpq_append_conn_error(conn, "received invalid protocol negotiation message: server reported unsupported parameter name without a \"%s\" prefix (\"%s\")", "_pq_.", conn.workBuffer.data);
          break failure;
        }
        libpq_append_conn_error(conn, "received invalid protocol negotiation message: server reported an unsupported parameter that was not requested (\"%s\")", conn.workBuffer.data);
        break failure;
      }
      return 0;
    }
    libpq_append_conn_error(conn, "received invalid protocol negotiation message: message too short");
  }
  conn.asyncStatus = PGASYNC_READY;
  pqSaveErrorResult(conn);
  return 1;
}

/**
 * Attempt to read a ParameterStatus message.
 * This is possible in several places, so we break it out as a subroutine.
 *
 * Entry: 'S' message type and length have already been consumed.
 * Exit: returns 0 if successfully consumed message.
 *    returns EOF if not enough data.
 */
export function getParameterStatus(conn: PGconn): number {
  // Get the parameter name
  if (pqGets(conn.workBuffer, conn)) {
    return -1;
  }
  const valueBuf = new PQExpBufferData();
  // Get the parameter value (could be large)
  initPQExpBuffer(valueBuf);
  if (pqGets(valueBuf, conn)) {
    termPQExpBuffer(valueBuf);
    return -1;
  }
  // And save it
  if (pqSaveParameterStatus(conn, conn.workBuffer.data, valueBuf.data) === 0) {
    libpq_append_conn_error(conn, "out of memory");
    handleFatalError(conn);
  }
  termPQExpBuffer(valueBuf);
  return 0;
}

/**
 * parseInput subroutine to read a BackendKeyData message.
 * Entry: 'K' message type and length have already been consumed.
 * Exit: returns 0 if successfully consumed message.
 *    returns EOF if not enough data.
 */
export function getBackendKeyData(conn: PGconn, msgLength: number): number {
  let cancel_key_len: number = 0;
  if (conn.be_cancel_key) {
    free(conn.be_cancel_key);
    conn.be_cancel_key = null;
    conn.be_cancel_key_len = 0;
  }
  if (pqGetInt(conn.be_pid$, 4, conn)) {
    return -1;
  }
  cancel_key_len = 5 + msgLength - (conn.inCursor - conn.inStart);
  if (cancel_key_len !== 4 && conn.pversion === 196608) {
    libpq_append_conn_error(conn, "received invalid BackendKeyData message: cancel key with length %d not allowed in protocol version 3.0 (must be 4 bytes)", cancel_key_len);
    handleFatalError(conn);
    return 0;
  }
  if (cancel_key_len < 4) {
    libpq_append_conn_error(conn, "received invalid BackendKeyData message: cancel key with length %d is too short (minimum 4 bytes)", cancel_key_len);
    handleFatalError(conn);
    return 0;
  }
  if (cancel_key_len > 256) {
    libpq_append_conn_error(conn, "received invalid BackendKeyData message: cancel key with length %d is too long (maximum 256 bytes)", cancel_key_len);
    handleFatalError(conn);
    return 0;
  }
  conn.be_cancel_key = malloc(cancel_key_len);
  if (conn.be_cancel_key === null) {
    libpq_append_conn_error(conn, "out of memory");
    handleFatalError(conn);
    return 0;
  }
  if (pqGetnchar(conn.be_cancel_key, cancel_key_len, conn)) {
    free(conn.be_cancel_key);
    conn.be_cancel_key = null;
    return -1;
  }
  conn.be_cancel_key_len = cancel_key_len;
  return 0;
}

/**
 * Attempt to read a Notify response message.
 * This is possible in several places, so we break it out as a subroutine.
 *
 * Entry: 'A' message type and length have already been consumed.
 * Exit: returns 0 if successfully consumed Notify message.
 *    returns EOF if not enough data.
 */
export function getNotify(conn: PGconn): number {
  const be_pid = [0];
  let svname: Ptr = null;
  let nmlen: number = 0;
  let extralen: number = 0;
  let newNotify: PGnotify = null;
  if (pqGetInt(be_pid, 4, conn)) {
    return -1;
  }
  if (pqGets(conn.workBuffer, conn)) {
    return -1;
  }
  // must save name while getting extra string
  svname = strdup(conn.workBuffer.data);
  if (svname === null) {
    // Notify messages can arrive at any state, so we cannot associate the
    // error with any particular query.  There's no way to return back an
    // "async error", so the best we can do is drop the connection.  That
    // seems better than silently ignoring the notification.
    libpq_append_conn_error(conn, "out of memory");
    handleFatalError(conn);
    return 0;
  }
  if (pqGets(conn.workBuffer, conn)) {
    free(svname);
    return -1;
  }
  // Store the strings right after the PGnotify structure so it can all be
  // freed at once.  We don't use NAMEDATALEN because we don't want to tie
  // this interface to a specific server name length.
  nmlen = strlen(svname) | 0;
  extralen = strlen(conn.workBuffer.data) | 0;
  newNotify = allocOf(PGnotify, PGnotify.$size + nmlen + extralen + 2);
  if (newNotify === null) {
    free(svname);
    libpq_append_conn_error(conn, "out of memory");
    handleFatalError(conn);
    return 0;
  }
  newNotify.relname = rawOf(newNotify).$add(PGnotify.$size);
  strcpy(newNotify.relname, svname);
  newNotify.extra = newNotify.relname.$add(nmlen + 1);
  strcpy(newNotify.extra, conn.workBuffer.data);
  newNotify.be_pid = be_pid[0];
  newNotify.next = null;
  if (conn.notifyTail) {
    conn.notifyTail.next = newNotify;
  } else {
    conn.notifyHead = newNotify;
  }
  conn.notifyTail = newNotify;
  free(svname);
  return 0;
}

/**
 * getCopyStart - process CopyInResponse, CopyOutResponse or
 * CopyBothResponse message
 *
 * parseInput already read the message type and length.
 */
export function getCopyStart(conn: PGconn, copytype: ExecStatusType): number {
  let result: PGresult = null;
  let nfields: number = 0;
  let i: number = 0;
  failure: {
    result = PQmakeEmptyPGresult(conn, copytype);
    if (result === null) {
      break failure;
    }
    if (pqGetc(fieldRef(conn, "copy_is_binary", "i8"), conn)) {
      break failure;
    }
    result.binary = conn.copy_is_binary;
    // the next two bytes are the number of fields
    if (pqGetInt(result.numAttributes$, 2, conn)) {
      break failure;
    }
    nfields = result.numAttributes;
    // allocate space for the attribute descriptors
    if (nfields > 0) {
      result.attDescs = PGresAttDesc.of(pqResultAlloc(result, nfields * PGresAttDesc.$size, true));
      if (result.attDescs === null) {
        break failure;
      }
      memset(result.attDescs, 0, nfields * PGresAttDesc.$size);
    }
    for (i = 0; i < nfields; i++) {
      const format = [0];
      if (pqGetInt(format, 2, conn)) {
        break failure;
      }
      // Since pqGetInt treats 2-byte integers as unsigned, we need to
      // coerce these results to signed form.
      format[0] = toInt16(format[0]);
      PGresAttDesc.at(result.attDescs, i).format = format[0];
    }
    // Success!
    conn.result = result;
    return 0;
  }
  PQclear(result);
  return -1;
}

/** getReadyForQuery - process ReadyForQuery message */
export function getReadyForQuery(conn: PGconn): number {
  const xact_status = byteBox(0);
  if (pqGetc(xact_status, conn)) {
    return -1;
  }
  switch (xact_status.$m.i8[xact_status.$o]) {
    case 73 /* 'I' */:
      conn.xactStatus = PQTRANS_IDLE;
      break;
    case 84 /* 'T' */:
      conn.xactStatus = PQTRANS_INTRANS;
      break;
    case 69 /* 'E' */:
      conn.xactStatus = PQTRANS_INERROR;
      break;
    default:
      conn.xactStatus = PQTRANS_UNKNOWN;
      break;
  }
  return 0;
}

/**
 * getCopyDataMessage - fetch next CopyData message, process async messages
 *
 * Returns length word of CopyData message (> 0), or 0 if no complete
 * message available, -1 if end of copy, -2 if error.
 */
export function getCopyDataMessage(conn: PGconn): number {
  const id = byteBox(0);
  const msgLength = [0];
  let avail: number = 0;
  for (;;) {
    // Do we have the next input message?  To make life simpler for async
    // callers, we keep returning 0 until the next message is fully
    // available, even if it is not Copy Data.
    conn.inCursor = conn.inStart;
    if (pqGetc(id, conn)) {
      return 0;
    }
    if (pqGetInt(msgLength, 4, conn)) {
      return 0;
    }
    if (msgLength[0] < 4) {
      handleSyncLoss(conn, id.$m.i8[id.$o], msgLength[0]);
      return -2;
    }
    avail = conn.inEnd - conn.inCursor;
    if (avail < msgLength[0] - 4) {
      // Before returning, enlarge the input buffer if needed to hold
      // the whole message.  See notes in parseInput.
      if (pqCheckInBufferSpace(conn.inCursor + msgLength[0] - 4, conn)) {
        // Abandon the connection.  There's not much else we can
        // safely do; we can't just ignore the message or we could
        // miss important changes to the connection state.
        // pqCheckInBufferSpace() already reported the error.
        handleFatalError(conn);
        return -2;
      }
      return 0;
    }
    // If it's a legitimate async message type, process it.  (NOTIFY
    // messages are not currently possible here, but we handle them for
    // completeness.)  Otherwise, if it's anything except Copy Data,
    // report end-of-copy.
    switch (id.$m.i8[id.$o]) {
      case PqMsg_NotificationResponse:
        if (getNotify(conn)) {
          return 0;
        }
        break;
      case PqMsg_NoticeResponse:
        if (pqGetErrorNotice3(conn, false)) {
          return 0;
        }
        break;
      case PqMsg_ParameterStatus:
        if (getParameterStatus(conn)) {
          return 0;
        }
        break;
      case PqMsg_CopyData:
        return msgLength[0];
      case PqMsg_CopyDone:
        // If this is a CopyDone message, exit COPY_OUT mode and let
        // caller read status with PQgetResult().  If we're in
        // COPY_BOTH mode, return to COPY_IN mode.
        if (conn.asyncStatus === PGASYNC_COPY_BOTH) {
          conn.asyncStatus = PGASYNC_COPY_IN;
        } else {
          conn.asyncStatus = PGASYNC_BUSY;
        }
        return -1;
      default: // treat as end of copy
        // Any other message terminates either COPY_IN or COPY_BOTH
        // mode.
        conn.asyncStatus = PGASYNC_BUSY;
        return -1;
    }
    // An error may have been triggered while processing the message,
    // report it if it's the case
    if (conn.error_result && conn.status === CONNECTION_BAD) {
      return -2;
    }
    // Drop the processed message and loop around for another
    pqParseDone(conn, conn.inCursor);
  }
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
export function pqGetCopyData3(conn: PGconn, buffer: Arr<Ptr>, async: number): number {
  let msgLength: number = 0;
  for (;;) {
    // Collect the next input message.  To make life simpler for async
    // callers, we keep returning 0 until the next message is fully
    // available, even if it is not Copy Data.
    msgLength = getCopyDataMessage(conn);
    if (msgLength < 0) {
      return msgLength; // end-of-copy or error
    }
    if (msgLength === 0) {
      // Don't block if async read requested
      if (async) {
        return 0;
      }
      // Need to load more data
      if (pqWait(1, 0, conn) !== 0 || pqReadData(conn) < 0) {
        return -2;
      }
      continue;
    }
    // Drop zero-length messages (shouldn't happen anyway).  Otherwise
    // pass the data back to the caller.
    msgLength -= 4;
    if (msgLength > 0) {
      buffer[0] = malloc(msgLength + 1);
      if (buffer[0] === null) {
        libpq_append_conn_error(conn, "out of memory");
        return -2;
      }
      memcpy(buffer[0], conn.inBuffer.$add(conn.inCursor), msgLength);
      buffer[0].$put(msgLength, 0 /* \x0 */); // Add terminating null
      // Mark message consumed
      pqParseDone(conn, conn.inCursor + msgLength);
      return msgLength;
    }
    // Empty, so drop it and loop around for another
    pqParseDone(conn, conn.inCursor);
  }
}

/**
 * PQgetline - gets a newline-terminated string from the backend.
 *
 * See fe-exec.c for documentation.
 */
export function pqGetline3(conn: PGconn, s: Ptr, maxlen: number): number {
  let status: number = 0;
  if (conn.sock === PGINVALID_SOCKET || conn.asyncStatus !== PGASYNC_COPY_OUT && conn.asyncStatus !== PGASYNC_COPY_BOTH || conn.copy_is_binary !== 0) {
    libpq_append_conn_error(conn, "PQgetline: not doing text COPY OUT");
    s.$m.i8[s.$o] = 0 /* \x0 */;
    return -1;
  }
  while ((status = PQgetlineAsync(conn, s, maxlen - 1)) === 0) {
    // need to load more data
    if (pqWait(1, 0, conn) !== 0 || pqReadData(conn) < 0) {
      s.$m.i8[s.$o] = 0 /* \x0 */;
      return -1;
    }
  }
  if (status < 0) {
    // End of copy detected; gin up old-style terminator
    strcpy(s, $("\\."));
    return 0;
  }
  // Add null terminator, and strip trailing \n if present
  if (s.$m.i8[s.$o + (status - 1)] === 10 /* \xa */) {
    s.$m.i8[s.$o + (status - 1)] = 0 /* \x0 */;
    return 0;
  } else {
    s.$m.i8[s.$o + status] = 0 /* \x0 */;
    return 1;
  }
}

/**
 * PQgetlineAsync - gets a COPY data row without blocking.
 *
 * See fe-exec.c for documentation.
 */
export function pqGetlineAsync3(conn: PGconn, buffer: Ptr, bufsize: number): number {
  let msgLength: number = 0;
  let avail: number = 0;
  if (conn.asyncStatus !== PGASYNC_COPY_OUT && conn.asyncStatus !== PGASYNC_COPY_BOTH) {
    return -1; // we are not doing a copy...
  }
  // Recognize the next input message.  To make life simpler for async
  // callers, we keep returning 0 until the next message is fully available
  // even if it is not Copy Data.  This should keep PQendcopy from blocking.
  // (Note: unlike pqGetCopyData3, we do not change asyncStatus here.)
  msgLength = getCopyDataMessage(conn);
  if (msgLength < 0) {
    return -1; // end-of-copy or error
  }
  if (msgLength === 0) {
    return 0; // no data yet
  }
  // Move data from libpq's buffer to the caller's.  In the case where a
  // prior call found the caller's buffer too small, we use
  // conn->copy_already_done to remember how much of the row was already
  // returned to the caller.
  conn.inCursor += conn.copy_already_done;
  avail = msgLength - 4 - conn.copy_already_done;
  if (avail <= bufsize) {
    // Able to consume the whole message
    memcpy(buffer, conn.inBuffer.$add(conn.inCursor), avail);
    // Mark message consumed
    conn.inStart = conn.inCursor + avail;
    // Reset state for next time
    conn.copy_already_done = 0;
    return avail;
  } else {
    // We must return a partial message
    memcpy(buffer, conn.inBuffer.$add(conn.inCursor), bufsize);
    // The message is NOT consumed from libpq's buffer
    conn.copy_already_done += bufsize;
    return bufsize;
  }
}

/**
 * PQendcopy
 *
 * See fe-exec.c for documentation.
 */
export function pqEndcopy3(conn: PGconn): number {
  let result: PGresult = null;
  if (conn.asyncStatus !== PGASYNC_COPY_IN && conn.asyncStatus !== PGASYNC_COPY_OUT && conn.asyncStatus !== PGASYNC_COPY_BOTH) {
    libpq_append_conn_error(conn, "no COPY in progress");
    return 1;
  }
  // Send the CopyDone message if needed
  if (conn.asyncStatus === PGASYNC_COPY_IN || conn.asyncStatus === PGASYNC_COPY_BOTH) {
    if (pqPutMsgStart(PqMsg_CopyDone, conn) < 0 || pqPutMsgEnd(conn) < 0) {
      return 1;
    }
    // If we sent the COPY command in extended-query mode, we must issue a
    // Sync as well.
    if (conn.cmd_queue_head !== null && conn.cmd_queue_head.queryclass !== PGQUERY_SIMPLE) {
      if (pqPutMsgStart(PqMsg_Sync, conn) < 0 || pqPutMsgEnd(conn) < 0) {
        return 1;
      }
    }
  }
  // make sure no data is waiting to be sent, abort if we are non-blocking
  // and the flush fails
  if (pqFlush(conn) !== 0 && conn.nonblocking) {
    return 1;
  }
  // Return to active duty
  conn.asyncStatus = PGASYNC_BUSY;
  // Non blocking connections may have to abort at this point.  If everyone
  // played the game there should be no problem, but in error scenarios the
  // expected messages may not have arrived yet.  (We are assuming that the
  // backend's packetizing will ensure that CommandComplete arrives along
  // with the CopyDone; are there corner cases where that doesn't happen?)
  if (conn.nonblocking && PQisBusy(conn) !== 0) {
    return 1;
  }
  // Wait for the completion response
  result = PQgetResult(conn);
  // Expecting a successful result
  if (result !== null && result.resultStatus === PGRES_COMMAND_OK) {
    PQclear(result);
    return 0;
  }
  // Trouble. For backwards-compatibility reasons, we issue the error
  // message as if it were a notice (would be nice to get rid of this
  // silliness, but too many apps probably don't handle errors from
  // PQendcopy reasonably).  Note that the app can still obtain the error
  // status from the PGconn object.
  if (conn.errorMessage.len > 0) {
    // We have to strip the trailing newline ... pain in neck...
    const svLast: number = conn.errorMessage.data.$i8(conn.errorMessage.len - 1);
    if (svLast === 10 /* \xa */) {
      conn.errorMessage.data.$put(conn.errorMessage.len - 1, 0 /* \x0 */);
    }
    pqInternalNotice(conn.noticeHooks, "%s", conn.errorMessage.data);
    conn.errorMessage.data.$put(conn.errorMessage.len - 1, svLast);
  }
  PQclear(result);
  return 1;
}

/**
 * PQfn - Send a function call to the POSTGRES backend.
 *
 * See fe-exec.c for documentation.
 */
export function pqFunctionCall3(conn: PGconn, fnid: Oid, result_buf: Arr<number>, buf_size: number, actual_result_len: Arr<number>, result_is_int: number, args: PQArgBlock, nargs: number): PGresult {
  let needInput: boolean = false;
  let status: ExecStatusType = PGRES_FATAL_ERROR;
  const id = byteBox(0);
  const msgLength = [0];
  let avail: number = 0;
  let i: number = 0;
  // already validated by PQfn
  // PQfn already validated connection state
  if (pqPutMsgStart(PqMsg_FunctionCall, conn) < 0 || pqPutInt(fnid | 0, 4, conn) < 0 || pqPutInt(1, 2, conn) < 0 || pqPutInt(1, 2, conn) < 0 || pqPutInt(nargs, 2, conn) < 0) {
    // function id
    // # of format codes
    // format code: BINARY
    // # of args
    // error message should be set up already
    return null;
  }
  for (i = 0; i < nargs; ++i) {
    // len.int4 + contents
    if (pqPutInt(PQArgBlock.at(args, i).len, 4, conn)) {
      return null;
    }
    if (PQArgBlock.at(args, i).len === -1) {
      continue;
    }
    // it's NULL
    if (PQArgBlock.at(args, i).isint) {
      if (pqPutInt(PQArgBlock.at(args, i).u.integer, PQArgBlock.at(args, i).len, conn)) {
        return null;
      }
    } else {
      if (pqPutnchar(PQArgBlock.at(args, i).u.ptr, PQArgBlock.at(args, i).len, conn)) {
        return null;
      }
    }
  }
  if (pqPutInt(1, 2, conn) < 0) {
    // result format code: BINARY
    return null;
  }
  if (pqPutMsgEnd(conn) < 0 || pqFlush(conn) !== 0) {
    return null;
  }
  for (;;) {
    if (needInput) {
      // Wait for some data to arrive (or for the channel to close)
      if (pqWait(1, 0, conn) !== 0 || pqReadData(conn) < 0) {
        break;
      }
    }
    // Scan the message. If we run out of data, loop around to try again.
    needInput = true;
    conn.inCursor = conn.inStart;
    if (pqGetc(id, conn)) {
      continue;
    }
    if (pqGetInt(msgLength, 4, conn)) {
      continue;
    }
    // Try to validate message type/length here.  A length less than 4 is
    // definitely broken.  Large lengths should only be believed for a few
    // message types.
    if (msgLength[0] < 4) {
      handleSyncLoss(conn, id.$m.i8[id.$o], msgLength[0]);
      break;
    }
    if (msgLength[0] > 30000 && !(id.$m.i8[id.$o] === 100 /* 'd' */ || id.$m.i8[id.$o] === 68 /* 'D' */ || id.$m.i8[id.$o] === 69 /* 'E' */ || id.$m.i8[id.$o] === 86 /* 'V' */ || id.$m.i8[id.$o] === 78 /* 'N' */ || id.$m.i8[id.$o] === 65 /* 'A' */ || id.$m.i8[id.$o] === 84 /* 'T' */ || id.$m.i8[id.$o] === 116 /* 't' */)) {
      handleSyncLoss(conn, id.$m.i8[id.$o], msgLength[0]);
      break;
    }
    // Can't process if message body isn't all here yet.
    msgLength[0] -= 4;
    avail = conn.inEnd - conn.inCursor;
    if (avail < msgLength[0]) {
      // Before looping, enlarge the input buffer if needed to hold the
      // whole message.  See notes in parseInput.
      if (pqCheckInBufferSpace(conn.inCursor + msgLength[0], conn)) {
        // Abandon the connection.  There's not much else we can
        // safely do; we can't just ignore the message or we could
        // miss important changes to the connection state.
        // pqCheckInBufferSpace() already reported the error.
        handleFatalError(conn);
        break;
      }
      continue;
    }
    // We should see V or E response to the command, but might get N
    // and/or A notices first. We also need to swallow the final Z before
    // returning.
    switch (id.$m.i8[id.$o]) {
      case PqMsg_FunctionCallResponse:
        if (pqGetInt(actual_result_len, 4, conn)) {
          continue;
        }
        if (actual_result_len[0] !== -1) {
          if (result_is_int) {
            if (pqGetInt(result_buf, actual_result_len[0], conn)) {
              continue;
            }
          } else {
            // If the server returned too much data for the
            // buffer, something fishy is going on.  Abandon ship.
            if (buf_size !== -1 && actual_result_len[0] > buf_size) {
              libpq_append_conn_error(conn, "server returned too much data");
              handleFatalError(conn);
              return pqPrepareAsyncResult(conn);
            }
            if (pqGetnchar(typed(result_buf, "i32"), actual_result_len[0], conn)) {
              continue;
            }
          }
        }
        // correctly finished function result message
        status = PGRES_COMMAND_OK;
        break;
      case PqMsg_ErrorResponse:
        if (pqGetErrorNotice3(conn, true)) {
          continue;
        }
        status = PGRES_FATAL_ERROR;
        break;
      case PqMsg_NotificationResponse:
        // handle notify and go back to processing return values
        if (getNotify(conn)) {
          continue;
        }
        break;
      case PqMsg_NoticeResponse:
        // handle notice and go back to processing return values
        if (pqGetErrorNotice3(conn, false)) {
          continue;
        }
        break;
      case PqMsg_ReadyForQuery:
        if (getReadyForQuery(conn)) {
          continue;
        }
        // consume the message
        pqParseDone(conn, conn.inStart + 5 + msgLength[0]);
        // If we already have a result object (probably an error), use
        // that.  Otherwise, if we saw a function result message,
        // report COMMAND_OK.  Otherwise, the backend violated the
        // protocol, so complain.
        if (!(conn.result !== null || conn.error_result)) {
          if (status === PGRES_COMMAND_OK) {
            conn.result = PQmakeEmptyPGresult(conn, status);
            if (conn.result === null) {
              libpq_append_conn_error(conn, "out of memory");
              pqSaveErrorResult(conn);
            }
          } else {
            libpq_append_conn_error(conn, "protocol error: no function result");
            pqSaveErrorResult(conn);
          }
        }
        // and we're out
        return pqPrepareAsyncResult(conn);
      case PqMsg_ParameterStatus:
        if (getParameterStatus(conn)) {
          continue;
        }
        break;
      default:
        // The backend violates the protocol.
        libpq_append_conn_error(conn, "protocol error: id=0x%x", id.$m.i8[id.$o]);
        pqSaveErrorResult(conn);
        // We can't call parsing done due to the protocol violation
        // (so message tracing wouldn't work), but trust the specified
        // message length as what to skip.
        conn.inStart += 5 + msgLength[0];
        return pqPrepareAsyncResult(conn);
    }
    // An error may have been triggered while processing the message, bail
    // out
    if (conn.error_result && conn.status === CONNECTION_BAD) {
      return pqPrepareAsyncResult(conn);
    }
    // Completed parsing this message, keep going
    pqParseDone(conn, conn.inStart + 5 + msgLength[0]);
    needInput = false;
  }
  // We fall out of the loop only upon failing to read data.
  // conn->errorMessage has been set by pqWait or pqReadData. We want to
  // append it to any already-received error message.
  pqSaveErrorResult(conn);
  return pqPrepareAsyncResult(conn);
}

/**
 * Construct startup packet
 *
 * Returns a malloc'd packet buffer, or NULL if out of memory
 */
export function pqBuildStartupPacket3(conn: PGconn, packetlen: Arr<number>, options: PQEnvironmentOption): Ptr {
  let startpacket: Ptr = null;
  let len: number = 0;
  len = build_startup_packet(conn, null, options);
  if (len === 0 || len > INT_MAX) {
    return null;
  }
  packetlen[0] = len | 0;
  startpacket = malloc(packetlen[0]);
  if (startpacket === null) {
    return null;
  }
  len = build_startup_packet(conn, startpacket, options);
  return startpacket;
}

/**
 * Build a startup packet given a filled-in PGconn structure.
 *
 * We need to figure out how much space is needed, then fill it in.
 * To avoid duplicate logic, this routine is called twice: the first time
 * (with packet == NULL) just counts the space needed, the second time
 * (with packet == allocated space) fills it in.  Return value is the number
 * of bytes used, or zero in the unlikely event of size_t overflow.
 */
export function build_startup_packet(conn: PGconn, packet: Ptr, options: PQEnvironmentOption): number {
  const packet_len = [0];
  let next_eo: PQEnvironmentOption = null;
  let val: Ptr = null;
  // Protocol version comes first.
  if (packet) {
    const pv = scalarBox("u32", pg_bswap32(conn.pversion));
    poke(packet.$add(packet_len[0]), "u32", pv[0]);
  }
  packet_len[0] += 4;
  // Add user name, database name, options
  if (conn.pguser !== null && conn.pguser.$i8(0) !== 0) {
    if (packet) {
      strcpy(packet.$add(packet_len[0]), $("user"));
    }
    if (pg_add_size_overflow(packet_len[0], strlen($("user")) + 1, packet_len)) {
      return 0;
    }
    if (packet) {
      strcpy(packet.$add(packet_len[0]), conn.pguser);
    }
    if (pg_add_size_overflow(packet_len[0], strlen(conn.pguser) + 1, packet_len)) {
      return 0;
    }
  }
  if (conn.dbName !== null && conn.dbName.$i8(0) !== 0) {
    if (packet) {
      strcpy(packet.$add(packet_len[0]), $("database"));
    }
    if (pg_add_size_overflow(packet_len[0], strlen($("database")) + 1, packet_len)) {
      return 0;
    }
    if (packet) {
      strcpy(packet.$add(packet_len[0]), conn.dbName);
    }
    if (pg_add_size_overflow(packet_len[0], strlen(conn.dbName) + 1, packet_len)) {
      return 0;
    }
  }
  if (conn.replication !== null && conn.replication.$i8(0) !== 0) {
    if (packet) {
      strcpy(packet.$add(packet_len[0]), $("replication"));
    }
    if (pg_add_size_overflow(packet_len[0], strlen($("replication")) + 1, packet_len)) {
      return 0;
    }
    if (packet) {
      strcpy(packet.$add(packet_len[0]), conn.replication);
    }
    if (pg_add_size_overflow(packet_len[0], strlen(conn.replication) + 1, packet_len)) {
      return 0;
    }
  }
  if (conn.pgoptions !== null && conn.pgoptions.$i8(0) !== 0) {
    if (packet) {
      strcpy(packet.$add(packet_len[0]), $("options"));
    }
    if (pg_add_size_overflow(packet_len[0], strlen($("options")) + 1, packet_len)) {
      return 0;
    }
    if (packet) {
      strcpy(packet.$add(packet_len[0]), conn.pgoptions);
    }
    if (pg_add_size_overflow(packet_len[0], strlen(conn.pgoptions) + 1, packet_len)) {
      return 0;
    }
  }
  if (conn.send_appname) {
    // Use appname if present, otherwise use fallback
    val = conn.appname ? conn.appname : conn.fbappname;
    if (val !== null && val.$m.i8[val.$o] !== 0) {
      if (packet) {
        strcpy(packet.$add(packet_len[0]), $("application_name"));
      }
      if (pg_add_size_overflow(packet_len[0], strlen($("application_name")) + 1, packet_len)) {
        return 0;
      }
      if (packet) {
        strcpy(packet.$add(packet_len[0]), val);
      }
      if (pg_add_size_overflow(packet_len[0], strlen(val) + 1, packet_len)) {
        return 0;
      }
    }
  }
  if (conn.client_encoding_initial !== null && conn.client_encoding_initial.$i8(0) !== 0) {
    if (packet) {
      strcpy(packet.$add(packet_len[0]), $("client_encoding"));
    }
    if (pg_add_size_overflow(packet_len[0], strlen($("client_encoding")) + 1, packet_len)) {
      return 0;
    }
    if (packet) {
      strcpy(packet.$add(packet_len[0]), conn.client_encoding_initial);
    }
    if (pg_add_size_overflow(packet_len[0], strlen(conn.client_encoding_initial) + 1, packet_len)) {
      return 0;
    }
  }
  // Add any environment-driven GUC settings needed
  for (next_eo = options; next_eo.envName; next_eo = PQEnvironmentOption.at(next_eo, 1)) {
    if ((val = getenv(next_eo.envName)) !== null) {
      if (pg_strcasecmp(val, $("default")) !== 0) {
        if (packet) {
          strcpy(packet.$add(packet_len[0]), next_eo.pgName);
        }
        if (pg_add_size_overflow(packet_len[0], strlen(next_eo.pgName) + 1, packet_len)) {
          return 0;
        }
        if (packet) {
          strcpy(packet.$add(packet_len[0]), val);
        }
        if (pg_add_size_overflow(packet_len[0], strlen(val) + 1, packet_len)) {
          return 0;
        }
      }
    }
  }
  // Add trailing terminator
  if (packet) {
    packet.$m.i8[packet.$o + packet_len[0]] = 0 /* \x0 */;
  }
  if (pg_add_size_overflow(packet_len[0], 1, packet_len)) {
    return 0;
  }
  return packet_len[0];
}
