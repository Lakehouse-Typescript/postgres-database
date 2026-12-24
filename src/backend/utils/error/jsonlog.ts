// jsonlog.c
//   JSON logging
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/error/jsonlog.c
import { GetTopTransactionIdIfAny } from '../../access/transam/xact.ts';
import { syslogger_setup_done, write_syslogger_file } from '../../postmaster/syslogger.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { debug_query_string } from '../../tcop/postgres.ts';
import { pgstat_get_my_query_id } from '../activity/backend_status.ts';
import { escape_json } from '../adt/json.ts';
import { Log_error_verbosity, check_log_of_query, error_severity, get_backend_type_for_log, get_formatted_log_time, get_formatted_start_time, reset_formatted_start_time, unpack_sql_state, write_pipe_chunks } from './elog.ts';
import { MyProcPid, MyProcPort, MyStartTime } from '../init/globals.ts';
import { application_name } from '../misc/guc_tables.ts';
import { get_ps_display } from '../misc/ps_status.ts';
import { pvsnprintf } from '../../../common/psprintf.ts';
import { appendBinaryStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { LOG_DESTINATION_JSONLOG, PGERROR_VERBOSE } from '../../../include/utils/elog.ts';
import { $, Ptr, VaList } from '../../../runtime/c.ts';
import { errno, set_errno } from '../../../runtime/libc.ts';
import { palloc, pfree } from '../../../runtime/memory.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ErrorData } from '../../../include/utils/elog.ts';

/**
 * appendJSONKeyValue
 *
 * Append to a StringInfo a comma followed by a JSON key and a value.
 * The key is always escaped.  The value can be escaped optionally, that
 * is dependent on the data type of the key.
 */
export function appendJSONKeyValue(buf: StringInfoData, key: Ptr, value: Ptr, escape_value: boolean): void {
  if (value === null) {
    return;
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  escape_json(buf, key);
  appendStringInfoChar(buf, 58 /* ':' */);
  if (escape_value) {
    escape_json(buf, value);
  } else {
    appendStringInfoString(buf, value);
  }
}

/**
 * appendJSONKeyValueFmt
 *
 * Evaluate the fmt string and then invoke appendJSONKeyValue() as the
 * value of the JSON property.  Both the key and value will be escaped by
 * appendJSONKeyValue().
 */
export function appendJSONKeyValueFmt(buf: StringInfoData, key: Ptr, escape_key: boolean, fmt: Ptr | string, ...$args: any[]): void {
  const save_errno: number = errno;
  let len: number = 128; // initial assumption about buffer size
  let value: Ptr = null;
  for (;;) {
    let args: VaList = null;
    let newlen: number = 0;
    // Allocate result buffer
    value = palloc(len);
    // Try to format the data.
    set_errno(save_errno);
    args = new VaList($args);
    newlen = pvsnprintf(value, len, fmt, args);
    void 0;
    if (newlen < len) {
      break;
    }
    // success
    // Release buffer and loop around to try again with larger len.
    pfree(value);
    len = newlen;
  }
  appendJSONKeyValue(buf, key, value, escape_key);
  // Clean up
  pfree(value);
}

/** Write logs in json format. */
let write_jsonlog$log_line_number: number = 0;
let write_jsonlog$log_my_pid: number = 0;

export function write_jsonlog(edata: ErrorData): void {
  let start_time: Ptr = null;
  let log_time: Ptr = null;
  // static counter for line numbers
  // Has the counter been reset in the current process?
  // This is one of the few places where we'd rather not inherit a static
  // variable's value from the postmaster.  But since we will, reset it when
  // MyProcPid changes.
  if (write_jsonlog$log_my_pid !== MyProcPid) {
    write_jsonlog$log_line_number = 0;
    write_jsonlog$log_my_pid = MyProcPid;
    reset_formatted_start_time();
  }
  write_jsonlog$log_line_number++;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // Initialize string
  appendStringInfoChar(buf, 123 /* '{' */);
  // timestamp with milliseconds
  log_time = get_formatted_log_time();
  // First property does not use appendJSONKeyValue as it does not have
  // comma prefix.
  escape_json(buf, $("timestamp"));
  appendStringInfoChar(buf, 58 /* ':' */);
  escape_json(buf, log_time);
  // username
  if (MyProcPort) {
    appendJSONKeyValue(buf, $("user"), MyProcPort.user_name, true);
  }
  // database name
  if (MyProcPort) {
    appendJSONKeyValue(buf, $("dbname"), MyProcPort.database_name, true);
  }
  // Process ID
  if (MyProcPid !== 0) {
    appendJSONKeyValueFmt(buf, $("pid"), false, "%d", MyProcPid);
  }
  // Remote host and port
  if (MyProcPort !== null && MyProcPort.remote_host !== null) {
    appendJSONKeyValue(buf, $("remote_host"), MyProcPort.remote_host, true);
    if (MyProcPort.remote_port !== null && MyProcPort.remote_port.$i8(0) !== 0 /* \x0 */) {
      appendJSONKeyValue(buf, $("remote_port"), MyProcPort.remote_port, false);
    }
  }
  // Session id
  appendJSONKeyValueFmt(buf, $("session_id"), true, "%lx.%x", MyStartTime, MyProcPid);
  // Line number
  appendJSONKeyValueFmt(buf, $("line_num"), false, "%ld", write_jsonlog$log_line_number);
  // PS display
  if (MyProcPort) {
    let psdisp: Ptr = null;
    const displen = [0];
    const msgbuf = new StringInfoData();
    initStringInfo(msgbuf);
    psdisp = get_ps_display(displen);
    appendBinaryStringInfo(msgbuf, psdisp, displen[0]);
    appendJSONKeyValue(buf, $("ps"), msgbuf.data, true);
    pfree(msgbuf.data);
  }
  // session start timestamp
  start_time = get_formatted_start_time();
  appendJSONKeyValue(buf, $("session_start"), start_time, true);
  // Virtual transaction id
  // keep VXID format in sync with lockfuncs.c
  if (MyProc !== null && MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */) !== -1) {
    appendJSONKeyValueFmt(buf, $("vxid"), true, "%d/%u", MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */), MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */));
  }
  // Transaction id
  appendJSONKeyValueFmt(buf, $("txid"), false, "%u", GetTopTransactionIdIfAny());
  // Error severity
  if (edata.elevel) {
    appendJSONKeyValue(buf, $("error_severity"), error_severity(edata.elevel), true);
  }
  // SQL state code
  if (edata.sqlerrcode) {
    appendJSONKeyValue(buf, $("state_code"), unpack_sql_state(edata.sqlerrcode), true);
  }
  // errmessage
  appendJSONKeyValue(buf, $("message"), edata.message, true);
  // errdetail or error_detail log
  if (edata.detail_log) {
    appendJSONKeyValue(buf, $("detail"), edata.detail_log, true);
  } else {
    appendJSONKeyValue(buf, $("detail"), edata.detail, true);
  }
  // errhint
  if (edata.hint) {
    appendJSONKeyValue(buf, $("hint"), edata.hint, true);
  }
  // internal query
  if (edata.internalquery) {
    appendJSONKeyValue(buf, $("internal_query"), edata.internalquery, true);
  }
  // if printed internal query, print internal pos too
  if (edata.internalpos > 0 && edata.internalquery !== null) {
    appendJSONKeyValueFmt(buf, $("internal_position"), false, "%d", edata.internalpos);
  }
  // errcontext
  if (edata.context !== null && !edata.hide_ctx) {
    appendJSONKeyValue(buf, $("context"), edata.context, true);
  }
  // user query --- only reported if not disabled by the caller
  if (check_log_of_query(edata)) {
    appendJSONKeyValue(buf, $("statement"), debug_query_string, true);
    if (edata.cursorpos > 0) {
      appendJSONKeyValueFmt(buf, $("cursor_position"), false, "%d", edata.cursorpos);
    }
  }
  // file error location
  if (Log_error_verbosity >= PGERROR_VERBOSE) {
    if (edata.funcname) {
      appendJSONKeyValue(buf, $("func_name"), edata.funcname, true);
    }
    if (edata.filename) {
      appendJSONKeyValue(buf, $("file_name"), edata.filename, true);
      appendJSONKeyValueFmt(buf, $("file_line_num"), false, "%d", edata.lineno);
    }
  }
  // Application name
  if (application_name !== null && application_name.$m.i8[application_name.$o] !== 0 /* \x0 */) {
    appendJSONKeyValue(buf, $("application_name"), application_name, true);
  }
  // backend type
  appendJSONKeyValue(buf, $("backend_type"), get_backend_type_for_log(), true);
  // leader PID
  if (MyProc) {
    const leader: PGPROC = MyProc.lockGroupLeader;
    // Show the leader only for active parallel workers.  This leaves out
    // the leader of a parallel group.
    if (leader !== null && leader.pid !== MyProcPid) {
      appendJSONKeyValueFmt(buf, $("leader_pid"), false, "%d", leader.pid);
    }
  }
  // query id
  appendJSONKeyValueFmt(buf, $("query_id"), false, "%ld", pgstat_get_my_query_id());
  // Finish string
  appendStringInfoChar(buf, 125 /* '}' */);
  appendStringInfoChar(buf, 10 /* \xa */);
  // If in the syslogger process, try to write messages direct to file
  if (syslogger_setup_done) {
    write_syslogger_file(buf.data, buf.len, LOG_DESTINATION_JSONLOG);
  } else {
    write_pipe_chunks(buf.data, buf.len, LOG_DESTINATION_JSONLOG);
  }
  pfree(buf.data);
}
