// fe-trace.c
//   functions for libpq protocol tracing
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/interfaces/libpq/fe-trace.c
import { CANCEL_REQUEST_CODE, NEGOTIATE_GSS_CODE, NEGOTIATE_SSL_CODE } from '../../include/libpq/pqcomm.ts';
import { AUTH_REQ_GSS, AUTH_REQ_GSS_CONT, AUTH_REQ_MD5, AUTH_REQ_OK, AUTH_REQ_PASSWORD, AUTH_REQ_SASL, AUTH_REQ_SASL_CONT, AUTH_REQ_SASL_FIN, AUTH_REQ_SSPI, PqMsg_AuthenticationRequest, PqMsg_BackendKeyData, PqMsg_Bind, PqMsg_BindComplete, PqMsg_CloseComplete, PqMsg_CommandComplete, PqMsg_CopyBothResponse, PqMsg_CopyData, PqMsg_CopyDone, PqMsg_CopyFail, PqMsg_CopyInResponse, PqMsg_Describe, PqMsg_EmptyQueryResponse, PqMsg_ErrorResponse, PqMsg_Execute, PqMsg_Flush, PqMsg_FunctionCall, PqMsg_FunctionCallResponse, PqMsg_GSSResponse, PqMsg_NegotiateProtocolVersion, PqMsg_NoData, PqMsg_NoticeResponse, PqMsg_NotificationResponse, PqMsg_ParameterDescription, PqMsg_Parse, PqMsg_ParseComplete, PqMsg_PortalSuspended, PqMsg_Query, PqMsg_ReadyForQuery, PqMsg_RowDescription, PqMsg_Sync, PqMsg_Terminate } from '../../include/libpq/protocol.ts';
import { pg_bswap16, pg_bswap32 } from '../../include/port/pg_bswap.inline.ts';
import { _ISprint, timeval, tm_ } from '../../include/system.ts';
import { PQTRACE_REGRESS_MODE, PQTRACE_SUPPRESS_TIMESTAMPS } from './libpq-fe.ts';
import { AUTH_RESPONSE_GSS, AUTH_RESPONSE_PASSWORD, AUTH_RESPONSE_SASL, AUTH_RESPONSE_SASL_INITIAL } from './libpq-int.ts';
import { $, Arr, Ptr, newBytes, peek, scalarBox } from '../../runtime/c.ts';
import { __ctype_b_loc, strlen } from '../../runtime/libc.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { fflush, fputc, fwrite, pg_fprintf } from '../../runtime/stdio.ts';
import { gettimeofday, localtime_r, strftime } from '../../runtime/sys.ts';
import type { PGconn } from './libpq-int.ts';
import type { FILE } from '../../runtime/stdio.ts';

/** Enable tracing */
export function PQtrace(conn: PGconn, debug_port: FILE): void {
  if (conn === null) {
    return;
  }
  PQuntrace(conn);
  if (debug_port === null) {
    return;
  }
  conn.Pfdebug = debug_port;
  conn.traceFlags = 0;
}

/** Disable tracing */
export function PQuntrace(conn: PGconn): void {
  if (conn === null) {
    return;
  }
  if (conn.Pfdebug) {
    fflush(conn.Pfdebug);
    conn.Pfdebug = null;
  }
  conn.traceFlags = 0;
}

/** Set flags for current tracing session */
export function PQsetTraceFlags(conn: PGconn, flags: number): void {
  if (conn === null) {
    return;
  }
  // If PQtrace() failed, do nothing.
  if (conn.Pfdebug === null) {
    return;
  }
  conn.traceFlags = flags;
}

/**
 * Print the current time, with microseconds, into a caller-supplied
 * buffer.
 * Cribbed from get_formatted_log_time, but much simpler.
 */
export function pqTraceFormatTimestamp(timestr: Ptr, ts_len: number): void {
  const now = [0];
  const tval = new timeval();
  gettimeofday(tval, null);
  // MSVC's implementation of timeval uses a long for tv_sec, however,
  // localtime() expects a time_t pointer.  Here we'll assign tv_sec to a
  // local time_t variable so that we pass localtime() the correct pointer
  // type.
  now[0] = tval.tv_sec;
  const tmbuf = new tm_();
  strftime(timestr, ts_len, $("%Y-%m-%d %H:%M:%S"), localtime_r(now, tmbuf));
  // append microseconds
  pg_snprintf(timestr.$add(strlen(timestr)), ts_len - strlen(timestr), ".%06u", tval.tv_usec >>> 0);
}

/** pqTraceOutputByte1: output a 1-char message to the log */
export function pqTraceOutputByte1(pfdebug: FILE, data: Ptr, cursor: Arr<number>): void {
  const v: Ptr = data.$add(cursor[0]);
  // Show non-printable data in hex format, including the terminating \0
  // that completes ErrorResponse and NoticeResponse messages.
  if ((__ctype_b_loc()[0][v.$m.i8[v.$o] & 0xff] & _ISprint) === 0) {
    pg_fprintf(pfdebug, " \\x%02x", v.$m.i8[v.$o] & 0xff);
  } else {
    pg_fprintf(pfdebug, " %c", v.$m.i8[v.$o]);
  }
  cursor[0] += 1;
}

/** pqTraceOutputInt16: output a 2-byte integer message to the log */
export function pqTraceOutputInt16(pfdebug: FILE, data: Ptr, cursor: Arr<number>): number {
  const tmp = scalarBox("u16", 0);
  let result: number = 0;
  tmp[0] = peek(data.$add(cursor[0]), "u16");
  cursor[0] += 2;
  result = pg_bswap16(tmp[0]);
  pg_fprintf(pfdebug, " %d", result);
  return result;
}

/**
 *   pqTraceOutputInt32: output a 4-byte integer message to the log
 *
 * If 'suppress' is true, print a literal NNNN instead of the actual number.
 */
export function pqTraceOutputInt32(pfdebug: FILE, data: Ptr, cursor: Arr<number>, suppress: boolean): number {
  const result = scalarBox("i32", 0);
  result[0] = peek(data.$add(cursor[0]), "i32");
  cursor[0] += 4;
  result[0] = pg_bswap32(result[0] >>> 0) | 0;
  if (suppress) {
    pg_fprintf(pfdebug, " NNNN");
  } else {
    pg_fprintf(pfdebug, " %d", result[0]);
  }
  return result[0];
}

/**
 *   pqTraceOutputString: output a string message to the log
 *
 * If 'suppress' is true, print a literal "SSSS" instead of the actual string.
 */
export function pqTraceOutputString(pfdebug: FILE, data: Ptr, cursor: Arr<number>, suppress: boolean): void {
  let len: number = 0;
  if (suppress) {
    pg_fprintf(pfdebug, " \"SSSS\"");
    cursor[0] = cursor[0] + (strlen(data.$add(cursor[0])) + 1) | 0;
  } else {
    len = pg_fprintf(pfdebug, " \"%s\"", data.$add(cursor[0]));
    // This is a null-terminated string. So add 1 after subtracting 3
    // which is the double quotes and space length from len.
    cursor[0] += len - 3 + 1;
  }
}

/**
 * pqTraceOutputNchar: output a string of exactly len bytes message to the log
 *
 * If 'suppress' is true, print a literal 'BBBB' instead of the actual bytes.
 */
export function pqTraceOutputNchar(pfdebug: FILE, len: number, data: Ptr, cursor: Arr<number>, suppress: boolean): void {
  let i: number = 0;
  let next: number = 0; // first char not yet printed
  const v: Ptr = data.$add(cursor[0]);
  if (suppress) {
    pg_fprintf(pfdebug, " 'BBBB'");
    cursor[0] += len;
    return;
  }
  pg_fprintf(pfdebug, " '");
  for (next = i = 0; i < len; ++i) {
    if (__ctype_b_loc()[0][v.$m.i8[v.$o + i] & 0xff] & _ISprint) {
      continue;
    } else {
      fwrite(v.$add(next), 1, i - next, pfdebug);
      pg_fprintf(pfdebug, "\\x%02x", v.$m.i8[v.$o + i] & 0xff);
      next = i + 1;
    }
  }
  if (next < len) {
    fwrite(v.$add(next), 1, len - next, pfdebug);
  }
  pg_fprintf(pfdebug, "'");
  cursor[0] += len;
}

/** Output functions by protocol message type */
export function pqTraceOutput_NotificationResponse(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  pg_fprintf(f, "NotificationResponse\t");
  pqTraceOutputInt32(f, message, cursor, regress);
  pqTraceOutputString(f, message, cursor, false);
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_Bind(f: FILE, message: Ptr, cursor: Arr<number>): void {
  let nparams: number = 0;
  pg_fprintf(f, "Bind\t");
  pqTraceOutputString(f, message, cursor, false);
  pqTraceOutputString(f, message, cursor, false);
  nparams = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nparams; i++) {
    pqTraceOutputInt16(f, message, cursor);
  }
  nparams = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nparams; i++) {
    let nbytes: number = 0;
    nbytes = pqTraceOutputInt32(f, message, cursor, false);
    if (nbytes === -1) {
      continue;
    }
    pqTraceOutputNchar(f, nbytes, message, cursor, false);
  }
  nparams = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nparams; i++) {
    pqTraceOutputInt16(f, message, cursor);
  }
}

export function pqTraceOutput_Close(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "Close\t");
  pqTraceOutputByte1(f, message, cursor);
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_CommandComplete(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "CommandComplete\t");
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_CopyData(f: FILE, message: Ptr, cursor: Arr<number>, length: number, suppress: boolean): void {
  pg_fprintf(f, "CopyData\t");
  pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, suppress);
}

export function pqTraceOutput_DataRow(f: FILE, message: Ptr, cursor: Arr<number>): void {
  let nfields: number = 0;
  let len: number = 0;
  let i: number = 0;
  pg_fprintf(f, "DataRow\t");
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (i = 0; i < nfields; i++) {
    len = pqTraceOutputInt32(f, message, cursor, false);
    if (len === -1) {
      continue;
    }
    pqTraceOutputNchar(f, len, message, cursor, false);
  }
}

export function pqTraceOutput_Describe(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "Describe\t");
  pqTraceOutputByte1(f, message, cursor);
  pqTraceOutputString(f, message, cursor, false);
}

/** shared code NoticeResponse / ErrorResponse */
export function pqTraceOutputNR(f: FILE, type: Ptr, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  pg_fprintf(f, "%s\t", type);
  for (;;) {
    let field: number = 0;
    let suppress: boolean = false;
    pqTraceOutputByte1(f, message, cursor);
    field = message.$m.i8[message.$o + (cursor[0] - 1)];
    if (field === 0 /* \x0 */) {
      break;
    }
    suppress = regress && (field === 76 /* 'L' */ || field === 70 /* 'F' */ || field === 82 /* 'R' */);
    pqTraceOutputString(f, message, cursor, suppress);
  }
}

export function pqTraceOutput_ErrorResponse(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  pqTraceOutputNR(f, $("ErrorResponse"), message, cursor, regress);
}

export function pqTraceOutput_NoticeResponse(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  pqTraceOutputNR(f, $("NoticeResponse"), message, cursor, regress);
}

export function pqTraceOutput_Execute(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  pg_fprintf(f, "Execute\t");
  pqTraceOutputString(f, message, cursor, false);
  pqTraceOutputInt32(f, message, cursor, false);
}

export function pqTraceOutput_CopyFail(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "CopyFail\t");
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_GSSResponse(f: FILE, message: Ptr, cursor: Arr<number>, length: number, regress: boolean): void {
  pg_fprintf(f, "GSSResponse\t");
  pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, regress);
}

export function pqTraceOutput_PasswordMessage(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "PasswordMessage\t");
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_SASLInitialResponse(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  let initialResponse: number = 0;
  pg_fprintf(f, "SASLInitialResponse\t");
  pqTraceOutputString(f, message, cursor, false);
  initialResponse = pqTraceOutputInt32(f, message, cursor, false);
  if (initialResponse !== -1) {
    pqTraceOutputNchar(f, initialResponse, message, cursor, regress);
  }
}

export function pqTraceOutput_SASLResponse(f: FILE, message: Ptr, cursor: Arr<number>, length: number, regress: boolean): void {
  pg_fprintf(f, "SASLResponse\t");
  pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, regress);
}

export function pqTraceOutput_FunctionCall(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  let nfields: number = 0;
  let nbytes: number = 0;
  pg_fprintf(f, "FunctionCall\t");
  pqTraceOutputInt32(f, message, cursor, regress);
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nfields; i++) {
    pqTraceOutputInt16(f, message, cursor);
  }
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nfields; i++) {
    nbytes = pqTraceOutputInt32(f, message, cursor, false);
    if (nbytes === -1) {
      continue;
    }
    pqTraceOutputNchar(f, nbytes, message, cursor, false);
  }
  pqTraceOutputInt16(f, message, cursor);
}

export function pqTraceOutput_CopyInResponse(f: FILE, message: Ptr, cursor: Arr<number>): void {
  let nfields: number = 0;
  pg_fprintf(f, "CopyInResponse\t");
  pqTraceOutputByte1(f, message, cursor);
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nfields; i++) {
    pqTraceOutputInt16(f, message, cursor);
  }
}

export function pqTraceOutput_CopyOutResponse(f: FILE, message: Ptr, cursor: Arr<number>): void {
  let nfields: number = 0;
  pg_fprintf(f, "CopyOutResponse\t");
  pqTraceOutputByte1(f, message, cursor);
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nfields; i++) {
    pqTraceOutputInt16(f, message, cursor);
  }
}

export function pqTraceOutput_BackendKeyData(f: FILE, message: Ptr, cursor: Arr<number>, length: number, regress: boolean): void {
  pg_fprintf(f, "BackendKeyData\t");
  pqTraceOutputInt32(f, message, cursor, regress);
  pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, regress);
}

export function pqTraceOutput_Parse(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  let nparams: number = 0;
  pg_fprintf(f, "Parse\t");
  pqTraceOutputString(f, message, cursor, false);
  pqTraceOutputString(f, message, cursor, false);
  nparams = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nparams; i++) {
    pqTraceOutputInt32(f, message, cursor, regress);
  }
}

export function pqTraceOutput_Query(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "Query\t");
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_Authentication(f: FILE, message: Ptr, cursor: Arr<number>, length: number, suppress: boolean): void {
  const authType = scalarBox("i32", 0);
  authType[0] = peek(message.$add(cursor[0]), "i32");
  authType[0] = pg_bswap32(authType[0] >>> 0) | 0;
  cursor[0] += 4;
  switch (authType[0]) {
    case AUTH_REQ_OK:
      pg_fprintf(f, "AuthenticationOk");
      break;
    // AUTH_REQ_KRB4 not supported
    // AUTH_REQ_KRB5 not supported
    case AUTH_REQ_PASSWORD:
      pg_fprintf(f, "AuthenticationCleartextPassword");
      break;
    // AUTH_REQ_CRYPT not supported
    case AUTH_REQ_MD5:
      pg_fprintf(f, "AuthenticationMD5Password");
      break;
    case AUTH_REQ_GSS:
      pg_fprintf(f, "AuthenticationGSS");
      break;
    case AUTH_REQ_GSS_CONT:
      pg_fprintf(f, "AuthenticationGSSContinue\t");
      pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, suppress);
      break;
    case AUTH_REQ_SSPI:
      pg_fprintf(f, "AuthenticationSSPI");
      break;
    case AUTH_REQ_SASL:
      pg_fprintf(f, "AuthenticationSASL\t");
      while (message.$m.i8[message.$o + cursor[0]] !== 0 /* \x0 */) {
        pqTraceOutputString(f, message, cursor, false);
      }
      pqTraceOutputString(f, message, cursor, false);
      break;
    case AUTH_REQ_SASL_CONT:
      pg_fprintf(f, "AuthenticationSASLContinue\t");
      pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, suppress);
      break;
    case AUTH_REQ_SASL_FIN:
      pg_fprintf(f, "AuthenticationSASLFinal\t");
      pqTraceOutputNchar(f, length - cursor[0] + 1, message, cursor, suppress);
      break;
    default:
      pg_fprintf(f, "Unknown authentication message %d", authType[0]);
  }
}

export function pqTraceOutput_ParameterStatus(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "ParameterStatus\t");
  pqTraceOutputString(f, message, cursor, false);
  pqTraceOutputString(f, message, cursor, false);
}

export function pqTraceOutput_ParameterDescription(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  let nfields: number = 0;
  pg_fprintf(f, "ParameterDescription\t");
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nfields; i++) {
    pqTraceOutputInt32(f, message, cursor, regress);
  }
}

export function pqTraceOutput_RowDescription(f: FILE, message: Ptr, cursor: Arr<number>, regress: boolean): void {
  let nfields: number = 0;
  pg_fprintf(f, "RowDescription\t");
  nfields = pqTraceOutputInt16(f, message, cursor);
  for (let i: number = 0; i < nfields; i++) {
    pqTraceOutputString(f, message, cursor, false);
    pqTraceOutputInt32(f, message, cursor, regress);
    pqTraceOutputInt16(f, message, cursor);
    pqTraceOutputInt32(f, message, cursor, regress);
    pqTraceOutputInt16(f, message, cursor);
    pqTraceOutputInt32(f, message, cursor, false);
    pqTraceOutputInt16(f, message, cursor);
  }
}

export function pqTraceOutput_NegotiateProtocolVersion(f: FILE, message: Ptr, cursor: Arr<number>): void {
  let nparams: number = 0;
  pg_fprintf(f, "NegotiateProtocolVersion\t");
  pqTraceOutputInt32(f, message, cursor, false);
  nparams = pqTraceOutputInt32(f, message, cursor, false);
  for (let i: number = 0; i < nparams; i++) {
    pqTraceOutputString(f, message, cursor, false);
  }
}

export function pqTraceOutput_FunctionCallResponse(f: FILE, message: Ptr, cursor: Arr<number>): void {
  let len: number = 0;
  pg_fprintf(f, "FunctionCallResponse\t");
  len = pqTraceOutputInt32(f, message, cursor, false);
  if (len !== -1) {
    pqTraceOutputNchar(f, len, message, cursor, false);
  }
}

export function pqTraceOutput_CopyBothResponse(f: FILE, message: Ptr, cursor: Arr<number>, length: number): void {
  pg_fprintf(f, "CopyBothResponse\t");
  pqTraceOutputByte1(f, message, cursor);
  while (length > cursor[0]) {
    pqTraceOutputInt16(f, message, cursor);
  }
}

export function pqTraceOutput_ReadyForQuery(f: FILE, message: Ptr, cursor: Arr<number>): void {
  pg_fprintf(f, "ReadyForQuery\t");
  pqTraceOutputByte1(f, message, cursor);
}

/** Print the given message to the trace output stream. */
export function pqTraceOutputMessage(conn: PGconn, message: Ptr, toServer: boolean): void {
  let id: number = 0;
  const length = scalarBox("i32", 0);
  const prefix: Ptr = toServer ? $("F") : $("B");
  const logCursor = [0];
  let regress: boolean = false;
  if ((conn.traceFlags & PQTRACE_SUPPRESS_TIMESTAMPS) === 0) {
    const timestr = newBytes(128);
    pqTraceFormatTimestamp(timestr, 128);
    pg_fprintf(conn.Pfdebug, "%s\t", timestr);
  }
  regress = (conn.traceFlags & PQTRACE_REGRESS_MODE) !== 0;
  id = message.$m.i8[message.$o + logCursor[0]++];
  length[0] = peek(message.$add(logCursor[0]), "i32");
  length[0] = pg_bswap32(length[0] >>> 0) | 0;
  logCursor[0] += 4;
  // In regress mode, suppress the length of ErrorResponse and
  // NoticeResponse.  The F (file name), L (line number) and R (routine
  // name) fields can change as server code is modified, and if their
  // lengths differ from the originals, that would break tests.
  if (regress && !toServer && (id === PqMsg_ErrorResponse || id === PqMsg_NoticeResponse)) {
    pg_fprintf(conn.Pfdebug, "%s\tNN\t", prefix);
  } else {
    pg_fprintf(conn.Pfdebug, "%s\t%d\t", prefix, length[0]);
  }
  switch (id) {
    case PqMsg_ParseComplete:
      pg_fprintf(conn.Pfdebug, "ParseComplete");
      // No message content
      break;
    case PqMsg_BindComplete:
      pg_fprintf(conn.Pfdebug, "BindComplete");
      // No message content
      break;
    case PqMsg_CloseComplete:
      pg_fprintf(conn.Pfdebug, "CloseComplete");
      // No message content
      break;
    case PqMsg_NotificationResponse:
      pqTraceOutput_NotificationResponse(conn.Pfdebug, message, logCursor, regress);
      break;
    case PqMsg_Bind:
      pqTraceOutput_Bind(conn.Pfdebug, message, logCursor);
      break;
    case PqMsg_CopyDone:
      pg_fprintf(conn.Pfdebug, "CopyDone");
      // No message content
      break;
    case PqMsg_CommandComplete:
      // Close(F) and CommandComplete(B) use the same identifier.
      if (toServer) {
        pqTraceOutput_Close(conn.Pfdebug, message, logCursor);
      } else {
        pqTraceOutput_CommandComplete(conn.Pfdebug, message, logCursor);
      }
      break;
    case PqMsg_CopyData:
      pqTraceOutput_CopyData(conn.Pfdebug, message, logCursor, length[0], regress);
      break;
    case PqMsg_Describe:
      // Describe(F) and DataRow(B) use the same identifier.
      if (toServer) {
        pqTraceOutput_Describe(conn.Pfdebug, message, logCursor);
      } else {
        pqTraceOutput_DataRow(conn.Pfdebug, message, logCursor);
      }
      break;
    case PqMsg_Execute:
      // Execute(F) and ErrorResponse(B) use the same identifier.
      if (toServer) {
        pqTraceOutput_Execute(conn.Pfdebug, message, logCursor, regress);
      } else {
        pqTraceOutput_ErrorResponse(conn.Pfdebug, message, logCursor, regress);
      }
      break;
    case PqMsg_CopyFail:
      pqTraceOutput_CopyFail(conn.Pfdebug, message, logCursor);
      break;
    case PqMsg_GSSResponse:
      // These messages share a common type byte, so we discriminate by
      // having the code store the auth type separately.
      switch (conn.current_auth_response) {
        case AUTH_RESPONSE_GSS:
          pqTraceOutput_GSSResponse(conn.Pfdebug, message, logCursor, length[0], regress);
          break;
        case AUTH_RESPONSE_PASSWORD:
          pqTraceOutput_PasswordMessage(conn.Pfdebug, message, logCursor);
          break;
        case AUTH_RESPONSE_SASL_INITIAL:
          pqTraceOutput_SASLInitialResponse(conn.Pfdebug, message, logCursor, regress);
          break;
        case AUTH_RESPONSE_SASL:
          pqTraceOutput_SASLResponse(conn.Pfdebug, message, logCursor, length[0], regress);
          break;
        default:
          pg_fprintf(conn.Pfdebug, "UnknownAuthenticationResponse");
          break;
      }
      conn.current_auth_response = 0 /* \x0 */;
      break;
    case PqMsg_FunctionCall:
      pqTraceOutput_FunctionCall(conn.Pfdebug, message, logCursor, regress);
      break;
    case PqMsg_CopyInResponse:
      pqTraceOutput_CopyInResponse(conn.Pfdebug, message, logCursor);
      break;
    case PqMsg_Flush:
      // Flush(F) and CopyOutResponse(B) use the same identifier
      if (toServer) {
        pg_fprintf(conn.Pfdebug, "Flush"); // no message content
      } else {
        pqTraceOutput_CopyOutResponse(conn.Pfdebug, message, logCursor);
      }
      break;
    case PqMsg_EmptyQueryResponse:
      pg_fprintf(conn.Pfdebug, "EmptyQueryResponse");
      // No message content
      break;
    case PqMsg_BackendKeyData:
      pqTraceOutput_BackendKeyData(conn.Pfdebug, message, logCursor, length[0], regress);
      break;
    case PqMsg_NoData:
      pg_fprintf(conn.Pfdebug, "NoData");
      // No message content
      break;
    case PqMsg_NoticeResponse:
      pqTraceOutput_NoticeResponse(conn.Pfdebug, message, logCursor, regress);
      break;
    case PqMsg_Parse:
      pqTraceOutput_Parse(conn.Pfdebug, message, logCursor, regress);
      break;
    case PqMsg_Query:
      pqTraceOutput_Query(conn.Pfdebug, message, logCursor);
      break;
    case PqMsg_AuthenticationRequest:
      pqTraceOutput_Authentication(conn.Pfdebug, message, logCursor, length[0], regress);
      break;
    case PqMsg_PortalSuspended:
      pg_fprintf(conn.Pfdebug, "PortalSuspended");
      // No message content
      break;
    case PqMsg_Sync:
      // ParameterStatus(B) and Sync(F) use the same identifier
      if (toServer) {
        pg_fprintf(conn.Pfdebug, "Sync"); // no message content
      } else {
        pqTraceOutput_ParameterStatus(conn.Pfdebug, message, logCursor);
      }
      break;
    case PqMsg_ParameterDescription:
      pqTraceOutput_ParameterDescription(conn.Pfdebug, message, logCursor, regress);
      break;
    case PqMsg_RowDescription:
      pqTraceOutput_RowDescription(conn.Pfdebug, message, logCursor, regress);
      break;
    case PqMsg_NegotiateProtocolVersion:
      pqTraceOutput_NegotiateProtocolVersion(conn.Pfdebug, message, logCursor);
      break;
    case PqMsg_FunctionCallResponse:
      pqTraceOutput_FunctionCallResponse(conn.Pfdebug, message, logCursor);
      break;
    case PqMsg_CopyBothResponse:
      pqTraceOutput_CopyBothResponse(conn.Pfdebug, message, logCursor, length[0]);
      break;
    case PqMsg_Terminate:
      pg_fprintf(conn.Pfdebug, "Terminate");
      // No message content
      break;
    case PqMsg_ReadyForQuery:
      pqTraceOutput_ReadyForQuery(conn.Pfdebug, message, logCursor);
      break;
    default:
      pg_fprintf(conn.Pfdebug, "Unknown message: %02x", id);
      break;
  }
  fputc(10 /* \xa */, conn.Pfdebug);
  // Verify the printing routine did it right.  Note that the one-byte
  // message identifier is not included in the length, but our cursor does
  // include it.
  if (logCursor[0] - 1 !== length[0]) {
    pg_fprintf(conn.Pfdebug, "mismatched message length: consumed %d, expected %d\n", logCursor[0] - 1, length[0]);
  }
}

/**
 * Print special messages (those containing no type byte) to the trace output
 * stream.
 */
export function pqTraceOutputNoTypeByteMessage(conn: PGconn, message: Ptr): void {
  const length = scalarBox("i32", 0);
  const version = scalarBox("i32", 0);
  let regress: boolean = false;
  const logCursor = [0];
  regress = (conn.traceFlags & PQTRACE_REGRESS_MODE) !== 0;
  if ((conn.traceFlags & PQTRACE_SUPPRESS_TIMESTAMPS) === 0) {
    const timestr = newBytes(128);
    pqTraceFormatTimestamp(timestr, 128);
    pg_fprintf(conn.Pfdebug, "%s\t", timestr);
  }
  length[0] = peek(message.$add(logCursor[0]), "i32");
  length[0] = pg_bswap32(length[0] >>> 0) | 0;
  logCursor[0] += 4;
  pg_fprintf(conn.Pfdebug, "F\t%d\t", length[0]);
  if (length[0] < 8) {
    pg_fprintf(conn.Pfdebug, "Unknown message\n");
    return;
  }
  version[0] = peek(message.$add(logCursor[0]), "i32");
  version[0] = pg_bswap32(version[0] >>> 0) | 0;
  if (version[0] === CANCEL_REQUEST_CODE && length[0] >= 16) {
    pg_fprintf(conn.Pfdebug, "CancelRequest\t");
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
    pqTraceOutputInt32(conn.Pfdebug, message, logCursor, regress);
    pqTraceOutputNchar(conn.Pfdebug, length[0] - logCursor[0], message, logCursor, regress);
  } else if (version[0] === NEGOTIATE_SSL_CODE) {
    pg_fprintf(conn.Pfdebug, "SSLRequest\t");
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
  } else if (version[0] === NEGOTIATE_GSS_CODE) {
    pg_fprintf(conn.Pfdebug, "GSSENCRequest\t");
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
  } else {
    pg_fprintf(conn.Pfdebug, "StartupMessage\t");
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
    pqTraceOutputInt16(conn.Pfdebug, message, logCursor);
    while (message.$m.i8[message.$o + logCursor[0]] !== 0 /* \x0 */) {
      // XXX should we suppress anything in regress mode?
      pqTraceOutputString(conn.Pfdebug, message, logCursor, false);
      pqTraceOutputString(conn.Pfdebug, message, logCursor, false);
    }
  }
  fputc(10 /* \xa */, conn.Pfdebug);
}

/**
 * Trace a single-byte backend response received for a known request
 * type the frontend previously sent.  Only useful for the simplest of
 * FE/BE interaction workflows such as SSL/GSS encryption requests.
 */
export function pqTraceOutputCharResponse(conn: PGconn, responseType: Ptr, response: number): void {
  if ((conn.traceFlags & PQTRACE_SUPPRESS_TIMESTAMPS) === 0) {
    const timestr = newBytes(128);
    pqTraceFormatTimestamp(timestr, 128);
    pg_fprintf(conn.Pfdebug, "%s\t", timestr);
  }
  pg_fprintf(conn.Pfdebug, "B\t1\t%s\t %c\n", responseType, response);
}
