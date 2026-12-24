// csvlog.c
//   CSV logging
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/error/csvlog.c
import { GetTopTransactionIdIfAny } from '../../access/transam/xact.ts';
import { syslogger_setup_done, write_syslogger_file } from '../../postmaster/syslogger.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { debug_query_string } from '../../tcop/postgres.ts';
import { pgstat_get_my_query_id } from '../activity/backend_status.ts';
import { Log_error_verbosity, check_log_of_query, error_severity, get_backend_type_for_log, get_formatted_log_time, get_formatted_start_time, reset_formatted_start_time, unpack_sql_state, write_pipe_chunks } from './elog.ts';
import { MyProcPid, MyProcPort, MyStartTime } from '../init/globals.ts';
import { application_name } from '../misc/guc_tables.ts';
import { get_ps_display } from '../misc/ps_status.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { LOG_DESTINATION_CSVLOG, PGERROR_VERBOSE } from '../../../include/utils/elog.ts';
import { Mem, Ptr, memOf, offOf } from '../../../runtime/c.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ErrorData } from '../../../include/utils/elog.ts';

/**
 * append a CSV'd version of a string to a StringInfo
 * We use the PostgreSQL defaults for CSV, i.e. quote = escape = '"'
 * If it's NULL, append nothing.
 */
export function appendCSVLiteral(buf: StringInfoData, data: Ptr): void {
  let p$: Mem = memOf(data), p = offOf(data);
  let c: number = 0;
  // avoid confusing an empty string with NULL
  if (p$ === null) {
    return;
  }
  buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
  while ((c = p$.i8[p++]) !== 0 /* \x0 */) {
    if (c === 34 /* '"' */) {
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
    }
    buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, c) : (buf.data.$put(buf.len, c), buf.data.$put(++buf.len, 0 /* \x0 */));
  }
  buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 34 /* '"' */) : (buf.data.$put(buf.len, 34 /* '"' */), buf.data.$put(++buf.len, 0 /* \x0 */));
}

/**
 * write_csvlog -- Generate and write CSV log entry
 *
 * Constructs the error message, depending on the Errordata it gets, in a CSV
 * format which is described in doc/src/sgml/config.sgml.
 */
let write_csvlog$log_line_number: number = 0;
let write_csvlog$log_my_pid: number = 0;

export function write_csvlog(edata: ErrorData): void {
  let print_stmt: boolean = false;
  // static counter for line numbers
  // has counter been reset in current process?
  // This is one of the few places where we'd rather not inherit a static
  // variable's value from the postmaster.  But since we will, reset it when
  // MyProcPid changes.
  if (write_csvlog$log_my_pid !== MyProcPid) {
    write_csvlog$log_line_number = 0;
    write_csvlog$log_my_pid = MyProcPid;
    reset_formatted_start_time();
  }
  write_csvlog$log_line_number++;
  const buf = new StringInfoData();
  initStringInfo(buf);
  // timestamp with milliseconds
  appendStringInfoString(buf, get_formatted_log_time());
  appendStringInfoChar(buf, 44 /* ',' */);
  // username
  if (MyProcPort) {
    appendCSVLiteral(buf, MyProcPort.user_name);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // database name
  if (MyProcPort) {
    appendCSVLiteral(buf, MyProcPort.database_name);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // Process id
  if (MyProcPid !== 0) {
    appendStringInfo(buf, "%d", MyProcPid);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // Remote host and port
  if (MyProcPort !== null && MyProcPort.remote_host !== null) {
    appendStringInfoChar(buf, 34 /* '"' */);
    appendStringInfoString(buf, MyProcPort.remote_host);
    if (MyProcPort.remote_port !== null && MyProcPort.remote_port.$i8(0) !== 0 /* \x0 */) {
      appendStringInfoChar(buf, 58 /* ':' */);
      appendStringInfoString(buf, MyProcPort.remote_port);
    }
    appendStringInfoChar(buf, 34 /* '"' */);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // session id
  appendStringInfo(buf, "%lx.%x", MyStartTime, MyProcPid);
  appendStringInfoChar(buf, 44 /* ',' */);
  // Line number
  appendStringInfo(buf, "%ld", write_csvlog$log_line_number);
  appendStringInfoChar(buf, 44 /* ',' */);
  // PS display
  if (MyProcPort) {
    let psdisp: Ptr = null;
    const displen = [0];
    const msgbuf = new StringInfoData();
    initStringInfo(msgbuf);
    psdisp = get_ps_display(displen);
    appendBinaryStringInfo(msgbuf, psdisp, displen[0]);
    appendCSVLiteral(buf, msgbuf.data);
    pfree(msgbuf.data);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // session start timestamp
  appendStringInfoString(buf, get_formatted_start_time());
  appendStringInfoChar(buf, 44 /* ',' */);
  // Virtual transaction id
  // keep VXID format in sync with lockfuncs.c
  if (MyProc !== null && MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */) !== -1) {
    appendStringInfo(buf, "%d/%u", MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */), MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */));
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // Transaction id
  appendStringInfo(buf, "%u", GetTopTransactionIdIfAny());
  appendStringInfoChar(buf, 44 /* ',' */);
  // Error severity
  appendStringInfoString(buf, error_severity(edata.elevel));
  appendStringInfoChar(buf, 44 /* ',' */);
  // SQL state code
  appendStringInfoString(buf, unpack_sql_state(edata.sqlerrcode));
  appendStringInfoChar(buf, 44 /* ',' */);
  // errmessage
  appendCSVLiteral(buf, edata.message);
  appendStringInfoChar(buf, 44 /* ',' */);
  // errdetail or errdetail_log
  if (edata.detail_log) {
    appendCSVLiteral(buf, edata.detail_log);
  } else {
    appendCSVLiteral(buf, edata.detail);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // errhint
  appendCSVLiteral(buf, edata.hint);
  appendStringInfoChar(buf, 44 /* ',' */);
  // internal query
  appendCSVLiteral(buf, edata.internalquery);
  appendStringInfoChar(buf, 44 /* ',' */);
  // if printed internal query, print internal pos too
  if (edata.internalpos > 0 && edata.internalquery !== null) {
    appendStringInfo(buf, "%d", edata.internalpos);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // errcontext
  if (!edata.hide_ctx) {
    appendCSVLiteral(buf, edata.context);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // user query --- only reported if not disabled by the caller
  print_stmt = check_log_of_query(edata);
  if (print_stmt) {
    appendCSVLiteral(buf, debug_query_string);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  if (print_stmt && edata.cursorpos > 0) {
    appendStringInfo(buf, "%d", edata.cursorpos);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // file error location
  if (Log_error_verbosity >= PGERROR_VERBOSE) {
    const msgbuf = new StringInfoData();
    initStringInfo(msgbuf);
    if (edata.funcname !== null && edata.filename !== null) {
      appendStringInfo(msgbuf, "%s, %s:%d", edata.funcname, edata.filename, edata.lineno);
    } else if (edata.filename) {
      appendStringInfo(msgbuf, "%s:%d", edata.filename, edata.lineno);
    }
    appendCSVLiteral(buf, msgbuf.data);
    pfree(msgbuf.data);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // application name
  if (application_name) {
    appendCSVLiteral(buf, application_name);
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // backend type
  appendCSVLiteral(buf, get_backend_type_for_log());
  appendStringInfoChar(buf, 44 /* ',' */);
  // leader PID
  if (MyProc) {
    const leader: PGPROC = MyProc.lockGroupLeader;
    // Show the leader only for active parallel workers.  This leaves out
    // the leader of a parallel group.
    if (leader !== null && leader.pid !== MyProcPid) {
      appendStringInfo(buf, "%d", leader.pid);
    }
  }
  appendStringInfoChar(buf, 44 /* ',' */);
  // query id
  appendStringInfo(buf, "%ld", pgstat_get_my_query_id());
  appendStringInfoChar(buf, 10 /* \xa */);
  // If in the syslogger process, try to write messages direct to file
  if (syslogger_setup_done) {
    write_syslogger_file(buf.data, buf.len, LOG_DESTINATION_CSVLOG);
  } else {
    write_pipe_chunks(buf.data, buf.len, LOG_DESTINATION_CSVLOG);
  }
  pfree(buf.data);
}
