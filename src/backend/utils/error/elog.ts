// elog.c
//   error logging and reporting
//
// Because of the extremely high rate at which log messages can be generated,
// we need to be mindful of the performance cost of obtaining any information
// that may be logged.  Also, it's important to keep in mind that this code may
// get called from within an aborted transaction, in which case operations
// such as syscache lookups are unsafe.
//
// Some notes about recursion and errors during error processing:
//
// We need to be robust about recursive-error scenarios --- for example,
// if we run out of memory, it's important to be able to report that fact.
// There are a number of considerations that go into this.
//
// First, distinguish between re-entrant use and actual recursion.  It
// is possible for an error or warning message to be emitted while the
// parameters for an error message are being computed.  In this case
// errstart has been called for the outer message, and some field values
// may have already been saved, but we are not actually recursing.  We handle
// this by providing a (small) stack of ErrorData records.  The inner message
// can be computed and sent without disturbing the state of the outer message.
// (If the inner message is actually an error, this isn't very interesting
// because control won't come back to the outer message generator ... but
// if the inner message is only debug or log data, this is critical.)
//
// Second, actual recursion will occur if an error is reported by one of
// the elog.c routines or something they call.  By far the most probable
// scenario of this sort is "out of memory"; and it's also the nastiest
// to handle because we'd likely also run out of memory while trying to
// report this error!  Our escape hatch for this case is to reset the
// ErrorContext to empty before trying to process the inner error.  Since
// ErrorContext is guaranteed to have at least 8K of space in it (see mcxt.c),
// we should be able to process an "out of memory" message successfully.
// Since we lose the prior error state due to the reset, we won't be able
// to return to processing the original error, but we wouldn't have anyway.
// (NOTE: the escape hatch is not used for recursive situations where the
// inner message is of less than ERROR severity; in that case we just
// try to process it and return normally.  Usually this will work, but if
// it ends up in infinite recursion, we will PANIC due to error stack
// overflow.)
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/error/elog.c
import { GetTopTransactionIdIfAny } from '../../access/transam/xact.ts';
import { PqCommMethods, pq_putmessage_v2 } from '../../libpq/pqcomm.ts';
import { pq_beginmessage, pq_endmessage, pq_send_ascii_string, pq_sendstring } from '../../libpq/pqformat.ts';
import { list_free, list_sort } from '../../nodes/list.ts';
import { ClientAuthInProgress, MyBgworkerEntry, redirection_done } from '../../postmaster/postmaster.ts';
import { syslogger_setup_done, write_syslogger_file } from '../../postmaster/syslogger.ts';
import { proc_exit, proc_exit_inprogress } from '../../storage/ipc/ipc.ts';
import { MyProc } from '../../storage/lmgr/proc.ts';
import { debug_query_string, set_debug_query_string, set_whereToSendOutput, whereToSendOutput } from '../../tcop/postgres.ts';
import { pgstat_get_my_query_id } from '../activity/backend_status.ts';
import { pgStatSessionEndCause, set_pgStatSessionEndCause } from '../activity/pgstat_database.ts';
import { SplitGUCList, SplitIdentifierString } from '../adt/varlena.ts';
import { ExceptionalCondition } from './assert.ts';
import { write_csvlog } from './csvlog.ts';
import { write_jsonlog } from './jsonlog.ts';
import { CritSectionCount, ExitOnAnyError, FrontendProtocol, IsUnderPostmaster, MyProcPid, MyProcPort, MyStartTime, OutputFileName, PostmasterPid, set_CritSectionCount, set_InterruptHoldoffCount, set_QueryCancelHoldoffCount } from '../init/globals.ts';
import { GetBackendTypeDesc, MyBackendType } from '../init/miscinit.ts';
import { guc_free, guc_malloc, guc_strdup, set_GUC_check_errdetail_string } from '../misc/guc.ts';
import { application_name, backtrace_functions, client_min_messages, log_min_error_statement, log_min_messages, server_message_level_options } from '../misc/guc_tables.ts';
import { get_ps_display } from '../misc/ps_status.ts';
import { CurrentMemoryContext, ErrorContext, MemoryContextReset, MemoryContextStrdup, pstrdup } from '../mmgr/mcxt.ts';
import { pg_getnameinfo_all } from '../../../common/ip.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoSpaces, appendStringInfoString, appendStringInfoVA, enlargeStringInfo, initStringInfo, initStringInfoExt } from '../../../common/stringinfo.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { pq_sendbyte } from '../../../include/libpq/pqformat.inline.ts';
import { PqMsg_ErrorResponse, PqMsg_NoticeResponse } from '../../../include/libpq/protocol.ts';
import { BACKEND_NUM_TYPES, B_BG_WORKER, B_LOGGER } from '../../../include/miscadmin.ts';
import { T_ErrorSaveContext } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { DISCONNECT_FATAL, DISCONNECT_NORMAL } from '../../../include/pgstat.ts';
import { PG_DIAG_COLUMN_NAME, PG_DIAG_CONSTRAINT_NAME, PG_DIAG_CONTEXT, PG_DIAG_DATATYPE_NAME, PG_DIAG_INTERNAL_POSITION, PG_DIAG_INTERNAL_QUERY, PG_DIAG_MESSAGE_DETAIL, PG_DIAG_MESSAGE_HINT, PG_DIAG_MESSAGE_PRIMARY, PG_DIAG_SCHEMA_NAME, PG_DIAG_SEVERITY, PG_DIAG_SEVERITY_NONLOCALIZED, PG_DIAG_SOURCE_FILE, PG_DIAG_SOURCE_FUNCTION, PG_DIAG_SOURCE_LINE, PG_DIAG_SQLSTATE, PG_DIAG_STATEMENT_POSITION, PG_DIAG_TABLE_NAME } from '../../../include/postgres_ext.ts';
import { PIPE_HEADER_SIZE, PIPE_MAX_PAYLOAD, PIPE_PROTO_DEST_CSVLOG, PIPE_PROTO_DEST_JSONLOG, PIPE_PROTO_DEST_STDERR, PIPE_PROTO_IS_LAST, PipeProtoChunk } from '../../../include/postmaster/syslogger.ts';
import { EACCES, EEXIST, EIO, EISDIR, EMFILE, ENAMETOOLONG, ENFILE, ENOENT, ENOMEM, ENOSPC, ENOTDIR, ENOTEMPTY, EPERM, EROFS, NI_NUMERICHOST, NI_NUMERICSERV, O_APPEND, O_CREAT, O_WRONLY, timeval } from '../../../include/system.ts';
import { DestDebug, DestNone, DestRemote } from '../../../include/tcop/dest.ts';
import { DEBUG1, DEBUG2, DEBUG3, DEBUG4, DEBUG5, ERROR, ErrorData, FATAL, FATAL_CLIENT_ONLY, INFO, LOG, LOG_DESTINATION_CSVLOG, LOG_DESTINATION_JSONLOG, LOG_DESTINATION_STDERR, LOG_SERVER_ONLY, NOTICE, PANIC, PGERROR_DEFAULT, PGERROR_VERBOSE, WARNING, WARNING_CLIENT_ONLY } from '../../../include/utils/elog.ts';
import { ERRCODE_CONNECTION_FAILURE, ERRCODE_DISK_FULL, ERRCODE_DUPLICATE_FILE, ERRCODE_FILE_NAME_TOO_LONG, ERRCODE_INSUFFICIENT_PRIVILEGE, ERRCODE_INSUFFICIENT_RESOURCES, ERRCODE_INTERNAL_ERROR, ERRCODE_IO_ERROR, ERRCODE_OUT_OF_MEMORY, ERRCODE_SUCCESSFUL_COMPLETION, ERRCODE_UNDEFINED_FILE, ERRCODE_WARNING, ERRCODE_WRONG_OBJECT_TYPE } from '../../../include/utils/errcodes.ts';
import { config_enum_entry } from '../../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { pg_strcasecmp } from '../../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Mem, Ptr, VaList, allocArray, asArr, copyAs, firstOf, intPtr, memOf, memcpy, newArray, newBytes, numbers, offOf, padArray, ptrTo, toBytes, toInt8, typed } from '../../../runtime/c.ts';
import { PG_exception_stack, elog, ereport, rethrow, siglongjmp } from '../../../runtime/error.ts';
import { close, isatty, open, write } from '../../../runtime/io.ts';
import { errno, set_errno, strchr, strcmp, strlen, strrchr, strspn } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, abort, exit } from '../../../runtime/process.ts';
import { fflush, fileno, freopen, pg_vfprintf, stderr, stdout } from '../../../runtime/stdio.ts';
import { gettimeofday, time } from '../../../runtime/sys.ts';
import { pg_localtime } from '../../../timezone/localtime.ts';
import { log_timezone } from '../../../timezone/pgtz.ts';
import { pg_strftime } from '../../../timezone/strftime.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ErrorSaveContext } from '../../../include/nodes/miscnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { pg_time_t } from '../../../include/pgtime.ts';
import type { PGPROC } from '../../../include/storage/proc.ts';
import type { ErrorContextCallback, emit_log_hook_type } from '../../../include/utils/elog.ts';
import type { GucSource } from '../../../include/utils/guc.ts';

export const FORMATTED_TS_LEN = 128;

/** For error reports. */
const $c = 'elog.c';

// In this module, access gettext() via err_gettext()
// Global variables
export let error_context_stack: ErrorContextCallback = null;
export function set_error_context_stack(v: ErrorContextCallback): ErrorContextCallback { return (error_context_stack = v); }

// Hook for intercepting messages before they are sent to the server log.
// Note that the hook will not get called for messages that are suppressed
// by log_min_messages.  Also note that logging hooks implemented in preload
// libraries will miss any log messages that are generated before the
// library is loaded.
export let emit_log_hook: emit_log_hook_type = null;
export function set_emit_log_hook(v: emit_log_hook_type): emit_log_hook_type { return (emit_log_hook = v); }

// GUC parameters
export let Log_error_verbosity: number = PGERROR_DEFAULT;
export function set_Log_error_verbosity(v: number): number { return (Log_error_verbosity = v); }

export let Log_line_prefix: Ptr = null; // format for extra log line info
export function set_Log_line_prefix(v: Ptr): Ptr { return (Log_line_prefix = v); }

export let Log_destination: number = LOG_DESTINATION_STDERR;
export function set_Log_destination(v: number): number { return (Log_destination = v); }

export let Log_destination_string: Ptr = null;
export function set_Log_destination_string(v: Ptr): Ptr { return (Log_destination_string = v); }

export let syslog_sequence_numbers: boolean = true;
export function set_syslog_sequence_numbers(v: boolean): boolean { return (syslog_sequence_numbers = v); }

export let syslog_split_messages: boolean = true;
export function set_syslog_split_messages(v: boolean): boolean { return (syslog_split_messages = v); }

// Processed form of backtrace_functions GUC
export let backtrace_function_list: Ptr = null;
export function set_backtrace_function_list(v: Ptr): Ptr { return (backtrace_function_list = v); }

// We provide a small stack of ErrorData records for re-entrant cases
export const errordata: ErrorData[] = allocArray(ErrorData, 5);

// These flags should migrate into ErrorData, but for now keep them here
export const errordata_complete: Arr<boolean> = newArray(5, false);

export let errordata_stack_depth: number = -1; // index of topmost active frame
export function set_errordata_stack_depth(v: number): number { return (errordata_stack_depth = v); }

export let recursion_depth: number = 0; // to detect actual recursion
export function set_recursion_depth(v: number): number { return (recursion_depth = v); }

// Saved timeval and buffers for formatted timestamps that might be used by
// log_line_prefix, csv logs and JSON logs.
export const saved_timeval: timeval = new timeval();

export let saved_timeval_set: boolean = false;
export function set_saved_timeval_set(v: boolean): boolean { return (saved_timeval_set = v); }

export const formatted_start_time: Ptr = newBytes(128);
export const formatted_log_time: Ptr = newBytes(128);

// Macro for checking errordata_stack_depth is reasonable

/**
 * is_log_level_output -- is elevel logically >= log_min_level?
 *
 * We use this for tests that should consider LOG to sort out-of-order,
 * between ERROR and FATAL.  Generally this is the right thing for testing
 * whether a message should go to the postmaster log, whereas a simple >=
 * test is correct for testing whether the message should go to the client.
 */
export function is_log_level_output(elevel: number, log_min_level: number): boolean {
  if (elevel === LOG || elevel === LOG_SERVER_ONLY) {
    if (log_min_level === LOG || log_min_level <= ERROR) {
      return true;
    }
  } else if (elevel === WARNING_CLIENT_ONLY || elevel === FATAL_CLIENT_ONLY) {
    // never sent to log, regardless of log_min_level
    return false;
  } else if (log_min_level === LOG) {
    // elevel != LOG
    if (elevel >= FATAL) {
      return true;
    }
  // Neither is LOG
  } else if (elevel >= log_min_level) {
    return true;
  }
  return false;
}

// Policy-setting subroutines.  These are fairly simple, but it seems wise
// to have the code in just one place.

/** should_output_to_server --- should message of given elevel go to the log? */
export function should_output_to_server(elevel: number): boolean {
  return is_log_level_output(elevel, log_min_messages[MyBackendType]);
}

/** should_output_to_client --- should message of given elevel go to the client? */
export function should_output_to_client(elevel: number): boolean {
  if (whereToSendOutput === DestRemote && elevel !== LOG_SERVER_ONLY) {
    // client_min_messages is honored only after we complete the
    // authentication handshake.  This is required both for security
    // reasons and because many clients can't handle NOTICE messages
    // during authentication.
    if (ClientAuthInProgress) {
      return elevel >= ERROR;
    } else {
      return elevel >= client_min_messages || elevel === INFO;
    }
  }
  return false;
}

/**
 * message_level_is_interesting --- would ereport/elog do anything?
 *
 * Returns true if ereport/elog with this elevel will not be a no-op.
 * This is useful to short-circuit any expensive preparatory work that
 * might be needed for a logging message.  There is no point in
 * prepending this to a bare ereport/elog call, however.
 */
export function message_level_is_interesting(elevel: number): boolean {
  // Keep this in sync with the decision-making in errstart().
  if (elevel >= ERROR || should_output_to_server(elevel) || should_output_to_client(elevel)) {
    return true;
  }
  return false;
}

/**
 * in_error_recursion_trouble --- are we at risk of infinite error recursion?
 *
 * This function exists to provide common control of various fallback steps
 * that we take if we think we are facing infinite error recursion.  See the
 * callers for details.
 */
export function in_error_recursion_trouble(): boolean {
  // Pull the plug if recurse more than once
  return recursion_depth > 2;
}

/**
 * One of those fallback steps is to stop trying to localize the error
 * message, since there's a significant probability that that's exactly
 * what's causing the recursion.
 */
export function err_gettext(str: Ptr): Ptr {
  return str;
}

/**
 * errstart_cold
 *   A simple wrapper around errstart, but hinted to be "cold".  Supporting
 *   compilers are more likely to move code for branches containing this
 *   function into an area away from the calling function's code.  This can
 *   result in more commonly executed code being more compact and fitting
 *   on fewer cache lines.
 */
export function errstart_cold(elevel: number, domain: Ptr): boolean {
  return errstart(elevel, domain);
}

/**
 * errstart --- begin an error-reporting cycle
 *
 * Create and initialize error stack entry.  Subsequently, errmsg() and
 * perhaps other routines will be called to further populate the stack entry.
 * Finally, errfinish() will be called to actually process the error report.
 *
 * Returns true in normal case.  Returns false to short-circuit the error
 * report (if it's a warning or lower and not to be reported anywhere).
 */
export function errstart(elevel: number, domain: Ptr): boolean {
  let edata: ErrorData = null;
  let output_to_server: boolean = false;
  let output_to_client: boolean = false;
  let i: number = 0;
  // Check some cases in which we want to promote an error into a more
  // severe error.  None of this logic applies for non-error messages.
  if (elevel >= ERROR) {
    // If we are inside a critical section, all errors become PANIC
    // errors.  See miscadmin.h.
    if (CritSectionCount > 0) {
      elevel = PANIC;
    }
    // Check reasons for treating ERROR as FATAL:
    //
    // 1. we have no handler to pass the error to (implies we are in the
    // postmaster or in backend startup).
    //
    // 2. ExitOnAnyError mode switch is set (initdb uses this).
    //
    // 3. the error occurred after proc_exit has begun to run.  (It's
    // proc_exit's responsibility to see that this doesn't turn into
    // infinite recursion!)
    if (elevel === ERROR) {
      if (PG_exception_stack === null || ExitOnAnyError || proc_exit_inprogress) {
        elevel = FATAL;
      }
    }
    // If the error level is ERROR or more, errfinish is not going to
    // return to caller; therefore, if there is any stacked error already
    // in progress it will be lost.  This is more or less okay, except we
    // do not want to have a FATAL or PANIC error downgraded because the
    // reporting process was interrupted by a lower-grade error.  So check
    // the stack and make sure we panic if panic is warranted.
    for (i = 0; i <= errordata_stack_depth; i++) {
      elevel = elevel > errordata[i].elevel ? elevel : errordata[i].elevel;
    }
  }
  // Now decide whether we need to process this report at all; if it's
  // warning or less and not enabled for logging, just return false without
  // starting up any error logging machinery.
  output_to_server = should_output_to_server(elevel);
  output_to_client = should_output_to_client(elevel);
  if (elevel < ERROR && !output_to_server && !output_to_client) {
    return false;
  }
  // We need to do some actual work.  Make sure that memory context
  // initialization has finished, else we can't do anything useful.
  if (ErrorContext === null) {
    // Oops, hard crash time; very little we can do safely here
    write_stderr("error occurred before error message processing is available\n");
    exit(2);
  }
  // Okay, crank up a stack entry to store the info in.
  if (recursion_depth++ > 0 && elevel >= ERROR) {
    // Oops, error during error processing.  Clear ErrorContext as
    // discussed at top of file.  We will not return to the original
    // error's reporter or handler, so we don't need it.
    MemoryContextReset(ErrorContext);
    // Infinite error recursion might be due to something broken in a
    // context traceback routine.  Abandon them too.  We also abandon
    // attempting to print the error statement (which, if long, could
    // itself be the source of the recursive failure).
    if (in_error_recursion_trouble()) {
      error_context_stack = null;
      set_debug_query_string(null);
    }
  }
  // Initialize data for this error frame
  edata = get_error_stack_entry();
  edata.elevel = elevel;
  edata.output_to_server = output_to_server;
  edata.output_to_client = output_to_client;
  set_stack_entry_domain(edata, domain);
  // Select default errcode based on elevel
  if (elevel >= ERROR) {
    edata.sqlerrcode = ERRCODE_INTERNAL_ERROR;
  } else if (elevel >= WARNING) {
    edata.sqlerrcode = ERRCODE_WARNING;
  } else {
    edata.sqlerrcode = ERRCODE_SUCCESSFUL_COMPLETION;
  }
  // Any allocations for this error state level should go into ErrorContext
  edata.assoc_context = ErrorContext;
  recursion_depth--;
  return true;
}

/**
 * errfinish --- end an error-reporting cycle
 *
 * Produce the appropriate error report(s) and pop the error stack.
 *
 * If elevel, as passed to errstart(), is ERROR or worse, control does not
 * return to the caller.  See elog.h for the error level definitions.
 */
export function errfinish(filename: Ptr, lineno: number, funcname: Ptr): void {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let elevel: number = 0;
  let oldcontext: MemoryContextData = null;
  let econtext: ErrorContextCallback = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 497, 'errfinish')(errmsg_internal("errstart was not called"));
  }
  // Save the last few bits of error state into the stack entry
  set_stack_entry_location(edata, filename, lineno, funcname);
  elevel = edata.elevel;
  // Do processing in ErrorContext, which we hope has enough reserved space
  // to report an error.
  oldcontext = MemoryContextSwitchTo(ErrorContext);
  // Collect backtrace, if enabled and we didn't already
  if (edata.backtrace === null && edata.funcname !== null && backtrace_functions !== null && matches_backtrace_functions(edata.funcname)) {
    set_backtrace(edata, 2);
  }
  // Call any context callback functions.  Errors occurring in callback
  // functions will be treated as recursive errors --- this ensures we will
  // avoid infinite recursion (see errstart).
  for (econtext = error_context_stack; econtext !== null; econtext = econtext.previous) {
    econtext.callback(econtext.arg);
  }
  // The data about this error is now fully collected
  errordata_complete[errordata_stack_depth] = true;
  // If ERROR (not more nor less) we pass it off to the current handler.
  // Printing it and popping the stack is the responsibility of the handler.
  if (elevel === ERROR) {
    // We do some minimal cleanup before longjmp'ing so that handlers can
    // execute in a reasonably sane state.
    //
    // Reset InterruptHoldoffCount in case we ereport'd from inside an
    // interrupt holdoff section.  (We assume here that no handler will
    // itself be inside a holdoff section.  If necessary, such a handler
    // could save and restore InterruptHoldoffCount for itself, but this
    // should make life easier for most.)
    set_InterruptHoldoffCount(0);
    set_QueryCancelHoldoffCount(0);
    set_CritSectionCount(0); // should be unnecessary, but...
    // Note that we leave CurrentMemoryContext set to ErrorContext. The
    // handler should reset it to something else soon.
    recursion_depth--;
    throw rethrow();
  }
  // Emit the message to the right places
  EmitErrorReport();
  // If this is the outermost recursion level, we can clean up by resetting
  // ErrorContext altogether (compare FlushErrorState), which is good
  // because it cleans up any random leakages that might have occurred in
  // places such as context callback functions.  If we're nested, we can
  // only safely remove the subsidiary data of the current stack entry.
  if (errordata_stack_depth === 0 && recursion_depth === 1) {
    MemoryContextReset(ErrorContext);
  } else {
    FreeErrorDataContents(edata);
  }
  // Release stack entry and exit error-handling context
  errordata_stack_depth--;
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  // Perform error recovery action as specified by elevel.
  if (elevel === FATAL || elevel === FATAL_CLIENT_ONLY) {
    // For a FATAL error, we let proc_exit clean up and exit.
    //
    // If we just reported a startup failure, the client will disconnect
    // on receiving it, so don't send any more to the client.
    if (PG_exception_stack === null && whereToSendOutput === DestRemote) {
      set_whereToSendOutput(DestNone);
    }
    // fflush here is just to improve the odds that we get to see the
    // error message, in case things are so hosed that proc_exit crashes.
    // Any other code you might be tempted to add here should probably be
    // in an on_proc_exit or on_shmem_exit callback instead.
    fflush(null);
    // Let the cumulative stats system know. Only mark the session as
    // terminated by fatal error if there is no other known cause.
    if (pgStatSessionEndCause === DISCONNECT_NORMAL) {
      set_pgStatSessionEndCause(DISCONNECT_FATAL);
    }
    // Do normal process-exit cleanup, then return exit code 1 to indicate
    // FATAL termination.  The postmaster may or may not consider this
    // worthy of panic, depending on which subprocess returns it.
    proc_exit(1);
  }
  if (elevel >= PANIC) {
    // Serious crash time. Postmaster will observe SIGABRT process exit
    // status and kill the other backends too.
    //
    // XXX: what if we are *in* the postmaster?  abort() won't kill our
    // children...
    fflush(null);
    abort();
  }
  // Check for cancel/die interrupt first --- this is so that the user can
  // stop a query emitting tons of notice or warning messages, even if it's
  // in a loop that otherwise fails to check for interrupts.
  CHECK_FOR_INTERRUPTS();
}

/**
 * errsave_start --- begin a "soft" error-reporting cycle
 *
 * If "context" isn't an ErrorSaveContext node, this behaves as
 * errstart(ERROR, domain), and the errsave() macro ends up acting
 * exactly like ereport(ERROR, ...).
 *
 * If "context" is an ErrorSaveContext node, but the node creator only wants
 * notification of the fact of a soft error without any details, we just set
 * the error_occurred flag in the ErrorSaveContext node and return false,
 * which will cause us to skip the remaining error processing steps.
 *
 * Otherwise, create and initialize error stack entry and return true.
 * Subsequently, errmsg() and perhaps other routines will be called to further
 * populate the stack entry.  Finally, errsave_finish() will be called to
 * tidy up.
 */
export function errsave_start(context: Node, domain: Ptr): boolean {
  let escontext: ErrorSaveContext = null;
  let edata: ErrorData = null;
  // Do we have a context for soft error reporting?  If not, just punt to
  // errstart().
  if (context === null || context.type !== T_ErrorSaveContext) {
    return errstart(ERROR, domain);
  }
  // Report that a soft error was detected
  escontext = context as any as ErrorSaveContext;
  escontext.error_occurred = true;
  // Nothing else to do if caller wants no further details
  if (!escontext.details_wanted) {
    return false;
  }
  // Okay, crank up a stack entry to store the info in.
  recursion_depth++;
  // Initialize data for this error frame
  edata = get_error_stack_entry();
  edata.elevel = LOG; // signal all is well to errsave_finish
  set_stack_entry_domain(edata, domain);
  // Select default errcode based on the assumed elevel of ERROR
  edata.sqlerrcode = ERRCODE_INTERNAL_ERROR;
  // Any allocations for this error state level should go into the caller's
  // context.  We don't need to pollute ErrorContext, or even require it to
  // exist, in this code path.
  edata.assoc_context = CurrentMemoryContext;
  recursion_depth--;
  return true;
}

/**
 * errsave_finish --- end a "soft" error-reporting cycle
 *
 * If errsave_start() decided this was a regular error, behave as
 * errfinish().  Otherwise, package up the error details and save
 * them in the ErrorSaveContext node.
 */
export function errsave_finish(context: Node, filename: Ptr, lineno: number, funcname: Ptr): void {
  const escontext: ErrorSaveContext = context as any as ErrorSaveContext;
  const edata: ErrorData = errordata[errordata_stack_depth];
  // verify stack depth before accessing *edata
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 716, 'errsave_finish')(errmsg_internal("errstart was not called"));
  }
  // If errsave_start punted to errstart, then elevel will be ERROR or
  // perhaps even PANIC.  Punt likewise to errfinish.
  if (edata.elevel >= ERROR) {
    errfinish(filename, lineno, funcname);
    abort();
  }
  // Else, we should package up the stack entry contents and deliver them to
  // the caller.
  recursion_depth++;
  // Save the last few bits of error state into the stack entry
  set_stack_entry_location(edata, filename, lineno, funcname);
  // Replace the LOG value that errsave_start inserted
  edata.elevel = ERROR;
  // We skip calling backtrace and context functions, which are more likely
  // to cause trouble than provide useful context; they might act on the
  // assumption that a transaction abort is about to occur.
  // Make a copy of the error info for the caller.  All the subsidiary
  // strings are already in the caller's context, so it's sufficient to
  // flat-copy the stack entry.
  escontext.error_data = new ErrorData();
  escontext.error_data.$set(edata);
  // Exit error-handling context
  errordata_stack_depth--;
  recursion_depth--;
}

/**
 * get_error_stack_entry --- allocate and initialize a new stack entry
 *
 * The entry should be freed, when we're done with it, by calling
 * FreeErrorDataContents() and then decrementing errordata_stack_depth.
 *
 * Returning the entry's address is just a notational convenience,
 * since it had better be errordata[errordata_stack_depth].
 *
 * Although the error stack is not large, we don't expect to run out of space.
 * Using more than one entry implies a new error report during error recovery,
 * which is possible but already suggests we're in trouble.  If we exhaust the
 * stack, almost certainly we are in an infinite loop of errors during error
 * recovery, so we give up and PANIC.
 *
 * (Note that this is distinct from the recursion_depth checks, which
 * guard against recursion while handling a single stack entry.)
 */
export function get_error_stack_entry(): ErrorData {
  let edata: ErrorData = null;
  // Allocate error frame
  errordata_stack_depth++;
  if (errordata_stack_depth >= 5) {
    // Wups, stack not big enough
    errordata_stack_depth = -1; // make room on stack
    throw ereport(24, $c, 789, 'get_error_stack_entry')(errmsg_internal("ERRORDATA_STACK_SIZE exceeded"));
  }
  // Initialize error frame to all zeroes/NULLs
  edata = errordata[errordata_stack_depth];
  edata.$zero();
  errordata_complete[errordata_stack_depth] = false;
  // Save errno immediately to ensure error parameter eval can't change it
  edata.saved_errno = errno;
  return edata;
}

/** set_stack_entry_domain --- fill in the internationalization domain */
export function set_stack_entry_domain(edata: ErrorData, domain: Ptr): void {
  // the default text domain is the backend's
  edata.domain = domain ? domain : $("postgres-19");
  // initialize context_domain the same way (see set_errcontext_domain())
  edata.context_domain = edata.domain;
}

/**
 * set_stack_entry_location --- fill in code-location details
 *
 * Store the values of __FILE__, __LINE__, and __func__ from the call site.
 * We make an effort to normalize __FILE__, since compilers are inconsistent
 * about how much of the path they'll include, and we'd prefer that the
 * behavior not depend on that (especially, that it not vary with build path).
 */
export function set_stack_entry_location(edata: ErrorData, filename: Ptr, lineno: number, funcname: Ptr): void {
  if (filename) {
    let slash: Ptr = null;
    // keep only base name, useful especially for vpath builds
    slash = strrchr(filename, 47 /* \x2f */);
    if (slash) {
      filename = slash.$add(1);
    }
    // Some Windows compilers use backslashes in __FILE__ strings
    slash = strrchr(filename, 92 /* '\' */);
    if (slash) {
      filename = slash.$add(1);
    }
  }
  edata.filename = filename;
  edata.lineno = lineno;
  edata.funcname = funcname;
}

/**
 * matches_backtrace_functions --- checks whether the given funcname matches
 * backtrace_functions
 *
 * See check_backtrace_functions.
 */
export function matches_backtrace_functions(funcname: Ptr): boolean {
  let p$: Mem = null, p = 0;
  if (backtrace_function_list === null || funcname === null || funcname.$m.i8[funcname.$o] === 0 /* \x0 */) {
    return false;
  }
  p$ = memOf(backtrace_function_list), p = offOf(backtrace_function_list);
  for (;;) {
    if (p$.i8[p] === 0 /* \x0 */) {
      // end of backtrace_function_list
      break;
    }
    if (strcmp(funcname, ptrTo(p$, p)) === 0) {
      return true;
    }
    p += strlen(ptrTo(p$, p)) + 1;
  }
  return false;
}

/**
 * errcode --- add SQLSTATE error code to the current error
 *
 * The code is expected to be represented as per MAKE_SQLSTATE().
 */
export function errcode(sqlerrcode: number): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 887, 'errcode')(errmsg_internal("errstart was not called"));
  }
  edata.sqlerrcode = sqlerrcode;
  return 0; // return value does not matter
}

/**
 * errcode_for_file_access --- add SQLSTATE error code to the current error
 *
 * The SQLSTATE code is chosen based on the saved errno value.  We assume
 * that the failing operation was some type of disk file access.
 *
 * NOTE: the primary error message string should generally include %m
 * when this is used.
 */
export function errcode_for_file_access(): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 910, 'errcode_for_file_access')(errmsg_internal("errstart was not called"));
  }
  switch (edata.saved_errno) {
    // Permission-denied failures
    case EPERM: // Not super-user
    case EACCES: // Permission denied
    case EROFS: // Read only file system
      edata.sqlerrcode = ERRCODE_INSUFFICIENT_PRIVILEGE;
      break;
    // File not found
    case ENOENT: // No such file or directory
      edata.sqlerrcode = ERRCODE_UNDEFINED_FILE;
      break;
    // Duplicate file
    case EEXIST: // File exists
      edata.sqlerrcode = ERRCODE_DUPLICATE_FILE;
      break;
    // Wrong object type or state
    case ENOTDIR: // Not a directory
    case EISDIR: // Is a directory
    // same code on AIX
    case ENOTEMPTY: // Directory not empty
      edata.sqlerrcode = ERRCODE_WRONG_OBJECT_TYPE;
      break;
    // Insufficient resources
    case ENOSPC: // No space left on device
      edata.sqlerrcode = ERRCODE_DISK_FULL;
      break;
    case ENOMEM: // Out of memory
      edata.sqlerrcode = ERRCODE_OUT_OF_MEMORY;
      break;
    case ENFILE: // File table overflow
    case EMFILE: // Too many open files
      edata.sqlerrcode = ERRCODE_INSUFFICIENT_RESOURCES;
      break;
    // Hardware failure
    case EIO: // I/O error
      edata.sqlerrcode = ERRCODE_IO_ERROR;
      break;
    case ENAMETOOLONG: // File name too long
      edata.sqlerrcode = ERRCODE_FILE_NAME_TOO_LONG;
      break;
    // All else is classified as internal errors
    default:
      edata.sqlerrcode = ERRCODE_INTERNAL_ERROR;
      break;
  }
  return 0; // return value does not matter
}

/**
 * errcode_for_socket_access --- add SQLSTATE error code to the current error
 *
 * The SQLSTATE code is chosen based on the saved errno value.  We assume
 * that the failing operation was some type of socket access.
 *
 * NOTE: the primary error message string should generally include %m
 * when this is used.
 */
export function errcode_for_socket_access(): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 989, 'errcode_for_socket_access')(errmsg_internal("errstart was not called"));
  }
  switch (edata.saved_errno) {
    // Loss of connection
    case 32:
    case 104:
    case 103:
    case 112:
    case 113:
    case 100:
    case 102:
    case 101:
    case 110:
      edata.sqlerrcode = ERRCODE_CONNECTION_FAILURE;
      break;
    // All else is classified as internal errors
    default:
      edata.sqlerrcode = ERRCODE_INTERNAL_ERROR;
      break;
  }
  return 0; // return value does not matter
}

// This macro handles expansion of a format string and associated parameters;
// it's common code for errmsg(), errdetail(), etc.  Must be called inside
// a routine that is declared like "const char *fmt, ..." and has an edata
// pointer set up.  The message is assigned to edata->targetfield, or
// appended to it if appendval is true.  The message is subject to translation
// if translateit is true.
//
// Note: we pstrdup the buffer rather than just transferring its storage
// to the edata field because the buffer might be considerably larger than
// really necessary.

// Internationalize the error format string

// Generate actual output --- have to use appendStringInfoVA

// Save the completed message into the stack item

// Same as above, except for pluralized error messages.  The calling routine
// must be declared like "const char *fmt_singular, const char *fmt_plural,
// unsigned long n, ...".  Translation is assumed always wanted.

// Internationalize the error format string

// Generate actual output --- have to use appendStringInfoVA

// Save the completed message into the stack item

/**
 * errmsg --- add a primary error message text to the current error
 *
 * In addition to the usual %-escapes recognized by printf, "%m" in
 * fmt is replaced by the error message for the caller's value of errno.
 *
 * Note: no newline is needed at the end of the fmt string, since
 * ereport will provide one for the output methods that need it.
 */
export function errmsg(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1107, 'errmsg')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  edata.message_id = typeof fmt === 'string' ? $(fmt) : fmt;
  {
    if (!in_error_recursion_trouble()) {
      fmt = fmt;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.message) {
      pfree(edata.message);
    }
    edata.message = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * Add a backtrace to the containing ereport() call.  This is intended to be
 * added temporarily during debugging.
 */
export function errbacktrace(): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1129, 'errbacktrace')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  set_backtrace(edata, 1);
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0;
}

/**
 * Compute backtrace data and add it to the supplied ErrorData.  num_skip
 * specifies how many inner frames to skip.  Use this to avoid showing the
 * internal backtrace support functions in the backtrace.  This requires that
 * this and related functions are not inlined.
 *
 * The implementation is, unsurprisingly, platform-specific:
 * - GNU libc and copycats: Uses backtrace() and backtrace_symbols()
 * - Windows: Uses CaptureStackBackTrace() with DbgHelp for symbol resolution
 *    (requires PDB files; falls back to exported functions/raw addresses if
 *    unavailable)
 * - Others (musl libc): unsupported
 */
export function set_backtrace(edata: ErrorData, num_skip: number): void {
  const errtrace = new StringInfoData();
  initStringInfo(errtrace);
  appendStringInfoString(errtrace, $("backtrace generation is not supported by this installation"));
  edata.backtrace = errtrace.data;
}

/** Cleanup function for set_backtrace(). */
export function backtrace_cleanup(code: number, arg: Datum): void {

}

/**
 * errmsg_internal --- add a primary error message text to the current error
 *
 * This is exactly like errmsg() except that strings passed to errmsg_internal
 * are not translated, and are customarily left out of the
 * internationalization message dictionary.  This should be used for "can't
 * happen" cases that are probably not worth spending translation effort on.
 * We also use this for certain cases where we *must* not try to translate
 * the message because the translation would fail and result in infinite
 * error recursion.
 */
export function errmsg_internal(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1362, 'errmsg_internal')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  edata.message_id = typeof fmt === 'string' ? $(fmt) : fmt;
  {
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.message) {
      pfree(edata.message);
    }
    edata.message = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errmsg_plural --- add a primary error message text to the current error,
 * with support for pluralization of the message text
 */
export function errmsg_plural(fmt_singular: Ptr, fmt_plural: Ptr, n: number, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1386, 'errmsg_plural')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  edata.message_id = typeof fmt_singular === 'string' ? $(fmt_singular) : fmt_singular;
  {
    let fmt: Ptr = null;
    if (!in_error_recursion_trouble()) {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    } else {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.message) {
      pfree(edata.message);
    }
    edata.message = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/** errdetail --- add a detail error message text to the current error */
export function errdetail(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1408, 'errdetail')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    if (!in_error_recursion_trouble()) {
      fmt = fmt;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.detail) {
      pfree(edata.detail);
    }
    edata.detail = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errdetail_internal --- add a detail error message text to the current error
 *
 * This is exactly like errdetail() except that strings passed to
 * errdetail_internal are not translated, and are customarily left out of the
 * internationalization message dictionary.  This should be used for detail
 * messages that seem not worth translating for one reason or another
 * (typically, that they don't seem to be useful to average users).
 */
export function errdetail_internal(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1435, 'errdetail_internal')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.detail) {
      pfree(edata.detail);
    }
    edata.detail = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/** errdetail_log --- add a detail_log error message text to the current error */
export function errdetail_log(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1456, 'errdetail_log')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    if (!in_error_recursion_trouble()) {
      fmt = fmt;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.detail_log) {
      pfree(edata.detail_log);
    }
    edata.detail_log = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errdetail_log_plural --- add a detail_log error message text to the current error
 * with support for pluralization of the message text
 */
export function errdetail_log_plural(fmt_singular: Ptr, fmt_plural: Ptr, n: number, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1478, 'errdetail_log_plural')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    let fmt: Ptr = null;
    if (!in_error_recursion_trouble()) {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    } else {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.detail_log) {
      pfree(edata.detail_log);
    }
    edata.detail_log = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errdetail_plural --- add a detail error message text to the current error,
 * with support for pluralization of the message text
 */
export function errdetail_plural(fmt_singular: Ptr, fmt_plural: Ptr, n: number, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1501, 'errdetail_plural')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    let fmt: Ptr = null;
    if (!in_error_recursion_trouble()) {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    } else {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.detail) {
      pfree(edata.detail);
    }
    edata.detail = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/** errhint --- add a hint error message text to the current error */
export function errhint(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1522, 'errhint')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    if (!in_error_recursion_trouble()) {
      fmt = fmt;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.hint) {
      pfree(edata.hint);
    }
    edata.hint = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errhint_internal --- add a hint error message text to the current error
 *
 * Non-translated version of errhint(), see also errmsg_internal().
 */
export function errhint_internal(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1544, 'errhint_internal')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.hint) {
      pfree(edata.hint);
    }
    edata.hint = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errhint_plural --- add a hint error message text to the current error,
 * with support for pluralization of the message text
 */
export function errhint_plural(fmt_singular: Ptr, fmt_plural: Ptr, n: number, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1566, 'errhint_plural')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    let fmt: Ptr = null;
    if (!in_error_recursion_trouble()) {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    } else {
      fmt = n === 1 ? fmt_singular : fmt_plural;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.hint) {
      pfree(edata.hint);
    }
    edata.hint = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * errcontext_msg --- add a context error message text to the current error
 *
 * Unlike other cases, multiple calls are allowed to build up a stack of
 * context information.  We assume earlier calls represent more-closely-nested
 * states.
 */
export function errcontext_msg(fmt: Ptr | string, ...$args: any[]): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1591, 'errcontext_msg')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  {
    if (!in_error_recursion_trouble()) {
      fmt = fmt;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    if (edata.context !== null) {
      appendStringInfoString(buf, edata.context);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.context) {
      pfree(edata.context);
    }
    edata.context = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  return 0; // return value does not matter
}

/**
 * set_errcontext_domain --- set message domain to be used by errcontext()
 *
 * errcontext_msg() can be called from a different module than the original
 * ereport(), so we cannot use the message domain passed in errstart() to
 * translate it.  Instead, each errcontext_msg() call should be preceded by
 * a set_errcontext_domain() call to specify the domain.  This is usually
 * done transparently by the errcontext() macro.
 */
export function set_errcontext_domain(domain: Ptr): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1616, 'set_errcontext_domain')(errmsg_internal("errstart was not called"));
  }
  // the default text domain is the backend's
  edata.context_domain = domain ? domain : $("postgres-19");
  return 0; // return value does not matter
}

/**
 * errhidestmt --- optionally suppress STATEMENT: field of log entry
 *
 * This should be called if the message text already includes the statement.
 */
export function errhidestmt(hide_stmt: boolean): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1636, 'errhidestmt')(errmsg_internal("errstart was not called"));
  }
  edata.hide_stmt = hide_stmt;
  return 0; // return value does not matter
}

/**
 * errhidecontext --- optionally suppress CONTEXT: field of log entry
 *
 * This should only be used for verbose debugging messages where the repeated
 * inclusion of context would bloat the log volume too much.
 */
export function errhidecontext(hide_ctx: boolean): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1655, 'errhidecontext')(errmsg_internal("errstart was not called"));
  }
  edata.hide_ctx = hide_ctx;
  return 0; // return value does not matter
}

/** errposition --- add cursor position to the current error */
export function errposition(cursorpos: number): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1671, 'errposition')(errmsg_internal("errstart was not called"));
  }
  edata.cursorpos = cursorpos;
  return 0; // return value does not matter
}

/** internalerrposition --- add internal cursor position to the current error */
export function internalerrposition(cursorpos: number): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1687, 'internalerrposition')(errmsg_internal("errstart was not called"));
  }
  edata.internalpos = cursorpos;
  return 0; // return value does not matter
}

/**
 * internalerrquery --- add internal query text to the current error
 *
 * Can also pass NULL to drop the internal query text entry.  This case
 * is intended for use in error callback subroutines that are editorializing
 * on the layout of the error report.
 */
export function internalerrquery(query: Ptr): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1707, 'internalerrquery')(errmsg_internal("errstart was not called"));
  }
  if (edata.internalquery) {
    pfree(edata.internalquery);
    edata.internalquery = null;
  }
  if (query) {
    edata.internalquery = MemoryContextStrdup(edata.assoc_context, query);
  }
  return 0; // return value does not matter
}

/**
 * err_generic_string -- used to set individual ErrorData string fields
 * identified by PG_DIAG_xxx codes.
 *
 * This intentionally only supports fields that don't use localized strings,
 * so that there are no translation considerations.
 *
 * Most potential callers should not use this directly, but instead prefer
 * higher-level abstractions, such as errtablecol() (see relcache.c).
 */
export function err_generic_string(field: number, str: Ptr): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1737, 'err_generic_string')(errmsg_internal("errstart was not called"));
  }
  switch (field) {
    case PG_DIAG_SCHEMA_NAME:
      set_errdata_field(edata.assoc_context, edata.schema_name$, str);
      break;
    case PG_DIAG_TABLE_NAME:
      set_errdata_field(edata.assoc_context, edata.table_name$, str);
      break;
    case PG_DIAG_COLUMN_NAME:
      set_errdata_field(edata.assoc_context, edata.column_name$, str);
      break;
    case PG_DIAG_DATATYPE_NAME:
      set_errdata_field(edata.assoc_context, edata.datatype_name$, str);
      break;
    case PG_DIAG_CONSTRAINT_NAME:
      set_errdata_field(edata.assoc_context, edata.constraint_name$, str);
      break;
    default:
      throw elog(21, $c, 1757, 'err_generic_string')("unsupported ErrorData field id: %d", field);
      break;
  }
  return 0; // return value does not matter
}

/** set_errdata_field --- set an ErrorData string field */
export function set_errdata_field(cxt: MemoryContextData, ptr: Arr<Ptr>, str: Ptr): void {
  ptr[0] = MemoryContextStrdup(cxt, str);
}

/**
 * geterrcode --- return the currently set SQLSTATE error code
 *
 * This is only intended for use in error callback subroutines, since there
 * is no other place outside elog.c where the concept is meaningful.
 */
export function geterrcode(): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1786, 'geterrcode')(errmsg_internal("errstart was not called"));
  }
  return edata.sqlerrcode;
}

/**
 * geterrposition --- return the currently set error position (0 if none)
 *
 * This is only intended for use in error callback subroutines, since there
 * is no other place outside elog.c where the concept is meaningful.
 */
export function geterrposition(): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1803, 'geterrposition')(errmsg_internal("errstart was not called"));
  }
  return edata.cursorpos;
}

/**
 * getinternalerrposition --- same for internal error position
 *
 * This is only intended for use in error callback subroutines, since there
 * is no other place outside elog.c where the concept is meaningful.
 */
export function getinternalerrposition(): number {
  const edata: ErrorData = errordata[errordata_stack_depth];
  // we don't bother incrementing recursion_depth
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1820, 'getinternalerrposition')(errmsg_internal("errstart was not called"));
  }
  return edata.internalpos;
}

// Functions to allow construction of error message strings separately from
// the ereport() call itself.
//
// The expected calling convention is
//
// pre_format_elog_string(errno, domain), var = format_elog_string(format,...)
//
// which can be hidden behind a macro such as GUC_check_errdetail().  We
// assume that any functions called in the arguments of format_elog_string()
// cannot result in re-entrant use of these functions --- otherwise the wrong
// text domain might be used, or the wrong errno substituted for %m.  This is
// okay for the current usage with GUC check hooks, but might need further
// effort someday.
//
// The result of format_elog_string() is stored in ErrorContext, and will
// therefore survive until FlushErrorState() is called.
export let save_format_errnumber: number = 0;
export function set_save_format_errnumber(v: number): number { return (save_format_errnumber = v); }

export let save_format_domain: Ptr = null;
export function set_save_format_domain(v: Ptr): Ptr { return (save_format_domain = v); }

export function pre_format_elog_string(errnumber: number, domain: Ptr): void {
  // Save errno before evaluation of argument functions can change it
  save_format_errnumber = errnumber;
  // Save caller's text domain
  save_format_domain = domain;
}

export function format_elog_string(fmt: Ptr | string, ...$args: any[]): Ptr {
  let edata: ErrorData = null;
  let oldcontext: MemoryContextData = null;
  const errdata = new ErrorData();
  // Initialize a mostly-dummy error frame
  edata = errdata;
  edata.$zero();
  // the default text domain is the backend's
  edata.domain = save_format_domain ? save_format_domain : $("postgres-19");
  // set the errno to be used to interpret %m
  edata.saved_errno = save_format_errnumber;
  oldcontext = MemoryContextSwitchTo(ErrorContext);
  edata.message_id = typeof fmt === 'string' ? $(fmt) : fmt;
  {
    if (!in_error_recursion_trouble()) {
      fmt = fmt;
    }
    const buf = new StringInfoData();
    initStringInfo(buf);
    for (;;) {
      let args: VaList = null;
      let needed: number = 0;
      set_errno(edata.saved_errno);
      args = new VaList($args);
      needed = appendStringInfoVA(buf, fmt, args);
      void 0;
      if (needed === 0) {
        break;
      }
      enlargeStringInfo(buf, needed);
    }
    if (edata.message) {
      pfree(edata.message);
    }
    edata.message = pstrdup(buf.data);
    pfree(buf.data);
  }
  MemoryContextSwitchTo(oldcontext);
  return edata.message;
}

/**
 * Actual output of the top-of-stack error message
 *
 * In the ereport(ERROR) case this is called from PostgresMain (or not at all,
 * if the error is caught by somebody).  For all other severity levels this
 * is called by errfinish.
 */
export function EmitErrorReport(): void {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let oldcontext: MemoryContextData = null;
  recursion_depth++;
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1896, 'EmitErrorReport')(errmsg_internal("errstart was not called"));
  }
  oldcontext = MemoryContextSwitchTo(edata.assoc_context);
  // Reset the formatted timestamp fields before emitting any logs.  This
  // includes all the log destinations and emit_log_hook, as the latter
  // could use log_line_prefix or the formatted timestamps.
  saved_timeval_set = false;
  formatted_log_time.$m.i8[formatted_log_time.$o] = 0 /* \x0 */;
  // Call hook before sending message to log.  The hook function is allowed
  // to turn off edata->output_to_server, so we must recheck that afterward.
  // Making any other change in the content of edata is not considered
  // supported.
  //
  // Note: the reason why the hook can only turn off output_to_server, and
  // not turn it on, is that it'd be unreliable: we will never get here at
  // all if errstart() deems the message uninteresting.  A hook that could
  // make decisions in that direction would have to hook into errstart(),
  // where it would have much less information available.  emit_log_hook is
  // intended for custom log filtering and custom log message transmission
  // mechanisms.
  //
  // The log hook has access to both the translated and original English
  // error message text, which is passed through to allow it to be used as a
  // message identifier. Note that the original text is not available for
  // detail, detail_log, hint and context text elements.
  if (edata.output_to_server && emit_log_hook !== null) {
    emit_log_hook(edata);
  }
  // Send to server log, if enabled
  if (edata.output_to_server) {
    send_message_to_server_log(edata);
  }
  // Send to client, if enabled
  if (edata.output_to_client) {
    send_message_to_frontend(edata);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
}

/**
 * CopyErrorData --- obtain a copy of the topmost error stack entry
 *
 * This is only for use in error handler code.  The data is copied into the
 * current memory context, so callers should always switch away from
 * ErrorContext first; otherwise it will be lost when FlushErrorState is done.
 */
export function CopyErrorData(): ErrorData {
  const edata: ErrorData = errordata[errordata_stack_depth];
  let newedata: ErrorData = null;
  // we don't increment recursion_depth because out-of-memory here does not
  // indicate a problem within the error subsystem.
  if (errordata_stack_depth < 0) {
    errordata_stack_depth = -1;
    throw ereport(21, $c, 1958, 'CopyErrorData')(errmsg_internal("errstart was not called"));
  }
  // Copy the struct itself
  newedata = new ErrorData();
  newedata.$set(edata);
  // Make copies of separately-allocated strings.  Note that we copy even
  // theoretically-constant strings such as filename.  This is because those
  // could point into JIT-created code segments that might get unloaded at
  // transaction cleanup.  In some cases we need the copied ErrorData to
  // survive transaction boundaries, so we'd better copy those strings too.
  if (newedata.filename) {
    newedata.filename = pstrdup(newedata.filename);
  }
  if (newedata.funcname) {
    newedata.funcname = pstrdup(newedata.funcname);
  }
  if (newedata.domain) {
    newedata.domain = pstrdup(newedata.domain);
  }
  if (newedata.context_domain) {
    newedata.context_domain = pstrdup(newedata.context_domain);
  }
  if (newedata.message) {
    newedata.message = pstrdup(newedata.message);
  }
  if (newedata.detail) {
    newedata.detail = pstrdup(newedata.detail);
  }
  if (newedata.detail_log) {
    newedata.detail_log = pstrdup(newedata.detail_log);
  }
  if (newedata.hint) {
    newedata.hint = pstrdup(newedata.hint);
  }
  if (newedata.context) {
    newedata.context = pstrdup(newedata.context);
  }
  if (newedata.backtrace) {
    newedata.backtrace = pstrdup(newedata.backtrace);
  }
  if (newedata.message_id) {
    newedata.message_id = pstrdup(newedata.message_id);
  }
  if (newedata.schema_name) {
    newedata.schema_name = pstrdup(newedata.schema_name);
  }
  if (newedata.table_name) {
    newedata.table_name = pstrdup(newedata.table_name);
  }
  if (newedata.column_name) {
    newedata.column_name = pstrdup(newedata.column_name);
  }
  if (newedata.datatype_name) {
    newedata.datatype_name = pstrdup(newedata.datatype_name);
  }
  if (newedata.constraint_name) {
    newedata.constraint_name = pstrdup(newedata.constraint_name);
  }
  if (newedata.internalquery) {
    newedata.internalquery = pstrdup(newedata.internalquery);
  }
  // Use the calling context for string allocation
  newedata.assoc_context = CurrentMemoryContext;
  return newedata;
}

/**
 * FreeErrorData --- free the structure returned by CopyErrorData.
 *
 * Error handlers should use this in preference to assuming they know all
 * the separately-allocated fields.
 */
export function FreeErrorData(edata: ErrorData): void {
  FreeErrorDataContents(edata);
  pfree(edata);
}

/**
 * FreeErrorDataContents --- free the subsidiary data of an ErrorData.
 *
 * This can be used on either an error stack entry or a copied ErrorData.
 */
export function FreeErrorDataContents(edata: ErrorData): void {
  if (edata.message) {
    pfree(edata.message);
  }
  if (edata.detail) {
    pfree(edata.detail);
  }
  if (edata.detail_log) {
    pfree(edata.detail_log);
  }
  if (edata.hint) {
    pfree(edata.hint);
  }
  if (edata.context) {
    pfree(edata.context);
  }
  if (edata.backtrace) {
    pfree(edata.backtrace);
  }
  if (edata.schema_name) {
    pfree(edata.schema_name);
  }
  if (edata.table_name) {
    pfree(edata.table_name);
  }
  if (edata.column_name) {
    pfree(edata.column_name);
  }
  if (edata.datatype_name) {
    pfree(edata.datatype_name);
  }
  if (edata.constraint_name) {
    pfree(edata.constraint_name);
  }
  if (edata.internalquery) {
    pfree(edata.internalquery);
  }
}

/**
 * FlushErrorState --- flush the error state after error recovery
 *
 * This should be called by an error handler after it's done processing
 * the error; or as soon as it's done CopyErrorData, if it intends to
 * do stuff that is likely to provoke another error.  You are not "out" of
 * the error subsystem until you have done this.
 */
export function FlushErrorState(): void {
  // Reset stack to empty.  The only case where it would be more than one
  // deep is if we serviced an error that interrupted construction of
  // another message.  We assume control escaped out of that message
  // construction and won't ever go back.
  errordata_stack_depth = -1;
  recursion_depth = 0;
  // Delete all data in ErrorContext
  MemoryContextReset(ErrorContext);
}

/**
 * ThrowErrorData --- report an error described by an ErrorData structure
 *
 * This function should be called on an ErrorData structure that isn't stored
 * on the errordata stack and hasn't been processed yet. It will call
 * errstart() and errfinish() as needed, so those should not have already been
 * called.
 *
 * ThrowErrorData() is useful for handling soft errors. It's also useful for
 * re-reporting errors originally reported by background worker processes and
 * then propagated (with or without modification) to the backend responsible
 * for them.
 */
export function ThrowErrorData(edata: ErrorData): void {
  let newedata: ErrorData = null;
  let oldcontext: MemoryContextData = null;
  if (!errstart(edata.elevel, edata.domain)) {
    return; // error is not to be reported at all
  }
  newedata = errordata[errordata_stack_depth];
  recursion_depth++;
  oldcontext = MemoryContextSwitchTo(newedata.assoc_context);
  // Copy the supplied fields to the error stack entry.
  if (edata.sqlerrcode !== 0) {
    newedata.sqlerrcode = edata.sqlerrcode;
  }
  if (edata.message) {
    newedata.message = pstrdup(edata.message);
  }
  if (edata.detail) {
    newedata.detail = pstrdup(edata.detail);
  }
  if (edata.detail_log) {
    newedata.detail_log = pstrdup(edata.detail_log);
  }
  if (edata.hint) {
    newedata.hint = pstrdup(edata.hint);
  }
  if (edata.context) {
    newedata.context = pstrdup(edata.context);
  }
  if (edata.backtrace) {
    newedata.backtrace = pstrdup(edata.backtrace);
  }
  // assume message_id is not available
  if (edata.schema_name) {
    newedata.schema_name = pstrdup(edata.schema_name);
  }
  if (edata.table_name) {
    newedata.table_name = pstrdup(edata.table_name);
  }
  if (edata.column_name) {
    newedata.column_name = pstrdup(edata.column_name);
  }
  if (edata.datatype_name) {
    newedata.datatype_name = pstrdup(edata.datatype_name);
  }
  if (edata.constraint_name) {
    newedata.constraint_name = pstrdup(edata.constraint_name);
  }
  newedata.cursorpos = edata.cursorpos;
  newedata.internalpos = edata.internalpos;
  if (edata.internalquery) {
    newedata.internalquery = pstrdup(edata.internalquery);
  }
  MemoryContextSwitchTo(oldcontext);
  recursion_depth--;
  // Process the error.
  errfinish(edata.filename, edata.lineno, edata.funcname);
}

/**
 * ReThrowError --- re-throw a previously copied error
 *
 * A handler can do CopyErrorData/FlushErrorState to get out of the error
 * subsystem, then do some processing, and finally ReThrowError to re-throw
 * the original error.  This is slower than just PG_RE_THROW() but should
 * be used if the "some processing" is likely to incur another error.
 */
export function ReThrowError(edata: ErrorData): never {
  let newedata: ErrorData = null;
  // Push the data back into the error context
  recursion_depth++;
  MemoryContextSwitchTo(ErrorContext);
  newedata = get_error_stack_entry();
  newedata.$set(edata);
  // Make copies of separately-allocated fields
  if (newedata.message) {
    newedata.message = pstrdup(newedata.message);
  }
  if (newedata.detail) {
    newedata.detail = pstrdup(newedata.detail);
  }
  if (newedata.detail_log) {
    newedata.detail_log = pstrdup(newedata.detail_log);
  }
  if (newedata.hint) {
    newedata.hint = pstrdup(newedata.hint);
  }
  if (newedata.context) {
    newedata.context = pstrdup(newedata.context);
  }
  if (newedata.backtrace) {
    newedata.backtrace = pstrdup(newedata.backtrace);
  }
  if (newedata.schema_name) {
    newedata.schema_name = pstrdup(newedata.schema_name);
  }
  if (newedata.table_name) {
    newedata.table_name = pstrdup(newedata.table_name);
  }
  if (newedata.column_name) {
    newedata.column_name = pstrdup(newedata.column_name);
  }
  if (newedata.datatype_name) {
    newedata.datatype_name = pstrdup(newedata.datatype_name);
  }
  if (newedata.constraint_name) {
    newedata.constraint_name = pstrdup(newedata.constraint_name);
  }
  if (newedata.internalquery) {
    newedata.internalquery = pstrdup(newedata.internalquery);
  }
  // Reset the assoc_context to be ErrorContext
  newedata.assoc_context = ErrorContext;
  // Mark the entry finished, assuming that it was so before throwing
  errordata_complete[errordata_stack_depth] = true;
  recursion_depth--;
  throw rethrow();
}

/** pg_re_throw --- out-of-line implementation of PG_RE_THROW() macro */
export function pg_re_throw(): never {
  // If possible, throw the error to the next outer setjmp handler
  if (PG_exception_stack !== null) {
    siglongjmp(firstOf(PG_exception_stack[0]), 1);
  } else {
    // If we get here, elog(ERROR) was thrown inside a PG_TRY block, which
    // we have now exited only to discover that there is no outer setjmp
    // handler to pass the error to.  Had the error been thrown outside
    // the block to begin with, we'd have promoted the error to FATAL, so
    // the correct behavior is to make it FATAL now; that is, emit it and
    // then call proc_exit.
    const edata: ErrorData = errordata[errordata_stack_depth];
    edata.elevel = FATAL;
    // At least in principle, the increase in severity could have changed
    // where-to-output decisions, so recalculate.
    edata.output_to_server = should_output_to_server(FATAL);
    edata.output_to_client = should_output_to_client(FATAL);
    // We can use errfinish() for the rest, but we don't want it to call
    // any error context routines a second time.  Since we know we are
    // about to exit, it should be OK to just clear the context stack.
    error_context_stack = null;
    errfinish(edata.filename, edata.lineno, edata.funcname);
  }
  // Doesn't return ...
  ExceptionalCondition($("pg_re_throw tried to return"), $("src/backend/utils/error/elog.c"), 2249);
  throw new Error('unreachable');
}

/**
 * GetErrorContextStack - Return the context stack, for display/diags
 *
 * Returns a pstrdup'd string in the caller's context which includes the PG
 * error call stack.  It is the caller's responsibility to ensure this string
 * is pfree'd (or its context cleaned up) when done.
 *
 * This information is collected by traversing the error contexts and calling
 * each context's callback function, each of which is expected to call
 * errcontext() to return a string which can be presented to the user.
 */
export function GetErrorContextStack(): Ptr {
  let edata: ErrorData = null;
  let econtext: ErrorContextCallback = null;
  // Crank up a stack entry to store the info in.
  recursion_depth++;
  edata = get_error_stack_entry();
  // Set up assoc_context to be the caller's context, so any allocations
  // done (which will include edata->context) will use their context.
  edata.assoc_context = CurrentMemoryContext;
  // Call any context callback functions to collect the context information
  // into edata->context.
  //
  // Errors occurring in callback functions should go through the regular
  // error handling code which should handle any recursive errors, though we
  // double-check above, just in case.
  for (econtext = error_context_stack; econtext !== null; econtext = econtext.previous) {
    econtext.callback(econtext.arg);
  }
  // Clean ourselves off the stack, any allocations done should have been
  // using edata->assoc_context, which we set up earlier to be the caller's
  // context, so we're free to just remove our entry off the stack and
  // decrement recursion depth and exit.
  errordata_stack_depth--;
  recursion_depth--;
  // Return a pointer to the string the caller asked for, which should have
  // been allocated in their context.
  return edata.context;
}

/** HaveCompleteError --- do we have a complete error that's being reported? */
export function HaveCompleteError(): boolean {
  if (errordata_stack_depth >= 0) {
    return errordata_complete[errordata_stack_depth];
  }
  return false;
}

/** Initialization of error output file */
export function DebugFileOpen(): void {
  let fd: number = 0;
  let istty: number = 0;
  if (OutputFileName.$m.i8[OutputFileName.$o]) {
    // A debug-output file name was given.
    //
    // Make sure we can write the file, and find out if it's a tty.
    if ((fd = open(OutputFileName, O_CREAT | O_APPEND | O_WRONLY, 438)) < 0) {
      throw ereport(22, $c, 2343, 'DebugFileOpen')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", OutputFileName));
    }
    istty = isatty(fd);
    close(fd);
    // Redirect our stderr to the debug output file.
    if (freopen(OutputFileName, $("a"), stderr) === null) {
      throw ereport(22, $c, 2353, 'DebugFileOpen')(errcode_for_file_access(), errmsg("could not reopen file \"%s\" as stderr: %m", OutputFileName));
    }
    // If the file is a tty and we're running under the postmaster, try to
    // send stdout there as well (if it isn't a tty then stderr will block
    // out stdout, so we may as well let stdout go wherever it was going
    // before).
    if (istty !== 0 && IsUnderPostmaster) {
      if (freopen(OutputFileName, $("a"), stdout) === null) {
        throw ereport(22, $c, 2366, 'DebugFileOpen')(errcode_for_file_access(), errmsg("could not reopen file \"%s\" as stdout: %m", OutputFileName));
      }
    }
  }
}

/**
 * GUC check_hook for log_min_messages
 *
 * This value is parsed as a comma-separated list of zero or more TYPE:LEVEL
 * elements.  For each element, TYPE corresponds to a bkcategory value (see
 * postmaster/proctypelist.h); LEVEL is one of server_message_level_options.
 *
 * In addition, there must be a single LEVEL element (with no TYPE part)
 * which sets the default level for process types that aren't specified.
 */
export function check_log_min_messages(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let sep: Ptr = null;
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let result: Ptr = null;
  let defaultlevel: number = -1; // -1 means not assigned
  // Need a modifiable copy of string.
  rawstring = guc_strdup(LOG, newval[0]);
  if (rawstring === null) {
    return false;
  }
  // Parse the string into a list.
  if (!SplitGUCList(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    list_free(elemlist[0]);
    guc_free(rawstring);
    return false;
  }
  const process_types: Arr<Ptr> = [$("postmaster"), $("backend"), $("backend"), $("autovacuum"), $("autovacuum"), $("bgworker"), $("walsender"), $("slotsyncworker"), $("backend"), $("archiver"), $("bgwriter"), $("checkpointer"), $("ioworker"), $("startup"), $("walreceiver"), $("walsummarizer"), $("walwriter"), $("syslogger")];
  const assigned = padArray(newArray(18, false), [false]);
  const newlevel = numbers(Int32Array, 18);
  // Validate and assign log level and process type.
  {
    let elem: Ptr = null;
    let elem__outerloop: Ptr = intPtr(1);
    for (; elem__outerloop; elem__outerloop = null) {
      for (let elem__state = { l: elemlist[0], i: 0 } as ForEachState; elem__state.l !== null && elem__state.i < elem__state.l.length && (elem = ListCell.at(elem__state.l.elements, elem__state.i).ptr_value, true); elem__state.i++) {
        lmm_fail: {
          sep = strchr(elem, 58 /* ':' */);
          // If there's no ':' separator in the entry, this is the default log
          // level.  Otherwise it's a process type-specific entry.
          if (sep === null) {
            let entry: config_enum_entry = null;
            let found: boolean = false;
            // Reject duplicates for default log level.
            if (defaultlevel !== -1) {
              pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Redundant specification of default log level."));
              break lmm_fail;
            }
            // Validate the log level
            found = false;
            for (entry = firstOf(server_message_level_options); entry !== null && entry.name !== null; entry = config_enum_entry.at(entry, 1)) {
              if (pg_strcasecmp(entry.name, elem) === 0) {
                defaultlevel = entry.val;
                found = true;
                break;
              }
            }
            if (!found) {
              pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized log level: \"%s\".", elem));
              break lmm_fail;
            }
          } else {
            const loglevel: Ptr = sep.$add(1);
            const ptype: Ptr = elem;
            let found: boolean = false;
            let level: number = 0;
            let entry: config_enum_entry = null;
            // Temporarily clobber the ':' with a string terminator, so that
            // we can validate it.  We restore this at the bottom.
            sep.$m.i8[sep.$o] = 0 /* \x0 */;
            // Validate the log level
            found = false;
            for (entry = firstOf(server_message_level_options); entry !== null && entry.name !== null; entry = config_enum_entry.at(entry, 1)) {
              if (pg_strcasecmp(entry.name, loglevel) === 0) {
                level = entry.val;
                found = true;
                break;
              }
            }
            if (!found) {
              pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized log level for process type \"%s\": \"%s\".", ptype, loglevel));
              break lmm_fail;
            }
            // Is the process type name valid and unique?
            found = false;
            for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
              if (pg_strcasecmp(process_types[i], ptype) === 0) {
                // Reject duplicates for a process type.
                if (assigned[i]) {
                  pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Redundant log level specification for process type \"%s\".", ptype));
                  break lmm_fail;
                }
                newlevel[i] = level;
                assigned[i] = true;
                found = true;
                // note: we must keep looking! some process types appear
                // multiple times in proctypelist.h.
              }
            }
            if (!found) {
              pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized process type \"%s\".", ptype));
              break lmm_fail;
            }
            // Put the separator back in place
            sep.$m.i8[sep.$o] = 58 /* ':' */;
          }
          // all good
          continue;
        }
        guc_free(rawstring);
        list_free(elemlist[0]);
        return false;
      }
    }
  }
  // The default log level must be specified. It is the fallback value.
  if (defaultlevel === -1) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Default log level was not defined."));
    guc_free(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  // Apply the default log level to all processes not listed.
  for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
    if (!assigned[i]) {
      newlevel[i] = defaultlevel;
    }
  }
  // Save an ordered representation of the user-specified string, for the
  // show_hook.
  list_sort(elemlist[0], log_min_messages_cmp);
  const buf = new StringInfoData();
  initStringInfoExt(buf, strlen(rawstring) + 1 | 0);
  {
    let elem: Ptr = null;
    let elem__outerloop: Ptr = intPtr(1);
    for (; elem__outerloop; elem__outerloop = null) {
      for (let elem__state = { l: elemlist[0], i: 0 } as ForEachState; elem__state.l !== null && elem__state.i < elem__state.l.length && (elem = ListCell.at(elem__state.l.elements, elem__state.i).ptr_value, true); elem__state.i++) {
        if (elem__state.i === 0) {
          appendStringInfoString(buf, elem);
        } else {
          appendStringInfo(buf, ", %s", elem);
        }
      }
    }
  }
  result = guc_strdup(LOG, buf.data);
  if (result === null) {
    pfree(buf.data);
    return false;
  }
  guc_free(newval[0]);
  newval[0] = result;
  guc_free(rawstring);
  list_free(elemlist[0]);
  pfree(buf.data);
  // Pass back data for assign_log_min_messages to use.
  extra[0] = guc_malloc(LOG, BACKEND_NUM_TYPES * 4);
  if (extra[0] === null) {
    return false;
  }
  copyAs(extra[0], "any", newlevel, "i32", BACKEND_NUM_TYPES * 4);
  return true;
}

/**
 * list_sort() callback for check_log_min_messages.  The default element
 * goes first; the rest are ordered by strcmp() of the process type.
 */
export function log_min_messages_cmp(a: ListCell, b: ListCell): number {
  const s: Ptr = a.ptr_value;
  const t: Ptr = b.ptr_value;
  if (strchr(s, 58 /* ':' */) === null) {
    return -1;
  } else if (strchr(t, 58 /* ':' */) === null) {
    return 1;
  } else {
    return strcmp(s, t);
  }
}

/** GUC assign_hook for log_min_messages */
export function assign_log_min_messages(newval: Ptr, extra: any): void {
  for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
    log_min_messages[i] = asArr(extra, "i32")[i];
  }
}

/**
 * GUC check_hook for backtrace_functions
 *
 * We split the input string, where commas separate function names
 * and certain whitespace chars are ignored, into a \0-separated (and
 * \0\0-terminated) list of function names.  This formulation allows
 * easy scanning when an error is thrown while avoiding the use of
 * non-reentrant strtok(), as well as keeping the output data in a
 * single palloc() chunk.
 */
export function check_backtrace_functions(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  const newvallen: number = strlen(newval[0]) | 0;
  let someval: Ptr = null;
  let validlen: number = 0;
  let i: number = 0;
  let j: number = 0;
  // Allow characters that can be C identifiers and commas as separators, as
  // well as some whitespace for readability.
  validlen = strspn(newval[0], $("0123456789_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ, \n\t")) | 0;
  if (validlen !== newvallen) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Invalid character."));
    return false;
  }
  if (newval[0].$i8(0) === 0 /* \x0 */) {
    extra[0] = null;
    return true;
  }
  // Allocate space for the output and create the copy.  We could discount
  // whitespace chars to save some memory, but it doesn't seem worth the
  // trouble.
  someval = guc_malloc(LOG, newvallen + 1 + 1);
  if (someval === null) {
    return false;
  }
  for (i = 0, j = 0; i < newvallen; i++) {
    if (newval[0].$i8(i) === 44 /* ',' */) {
      someval.$m.i8[someval.$o + j++] = 0 /* \x0 */; // next item
    } else if (newval[0].$i8(i) === 32 /* ' ' */ || newval[0].$i8(i) === 10 /* \xa */ || newval[0].$i8(i) === 9 /* \x9 */) {
    } else {
      // ignore these
      someval.$m.i8[someval.$o + j++] = newval[0].$i8(i); // copy anything else
    }
  }
  // two \0s end the setting
  someval.$m.i8[someval.$o + j] = 0 /* \x0 */;
  someval.$m.i8[someval.$o + (j + 1)] = 0 /* \x0 */;
  extra[0] = someval;
  return true;
}

/** GUC assign_hook for backtrace_functions */
export function assign_backtrace_functions(newval: Ptr, extra: any): void {
  backtrace_function_list = toBytes(extra);
}

/** GUC check_hook for log_destination */
export function check_log_destination(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  let newlogdest: number = 0;
  let myextra: Arr<number> = null;
  // Need a modifiable copy of string
  rawstring = pstrdup(newval[0]);
  // Parse string into list of identifiers
  if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tok: Ptr = l.ptr_value;
    if (pg_strcasecmp(tok, $("stderr")) === 0) {
      newlogdest |= LOG_DESTINATION_STDERR;
    } else if (pg_strcasecmp(tok, $("csvlog")) === 0) {
      newlogdest |= LOG_DESTINATION_CSVLOG;
    } else if (pg_strcasecmp(tok, $("jsonlog")) === 0) {
      newlogdest |= LOG_DESTINATION_JSONLOG;
    } else {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized key word: \"%s\".", tok));
      pfree(rawstring);
      list_free(elemlist[0]);
      return false;
    }
  }
  pfree(rawstring);
  list_free(elemlist[0]);
  myextra = numbers(Int32Array, 1);
  if (myextra === null) {
    return false;
  }
  myextra[0] = newlogdest;
  extra[0] = typed(myextra, "i32");
  return true;
}

/** GUC assign_hook for log_destination */
export function assign_log_destination(newval: Ptr, extra: any): void {
  Log_destination = asArr(extra, "i32")[0];
}

/** GUC assign_hook for syslog_ident */
export function assign_syslog_ident(newval: Ptr, extra: any): void {
  // Without syslog support, just ignore it
}

/** GUC assign_hook for syslog_facility */
export function assign_syslog_facility(newval: number, extra: any): void {
  // Without syslog support, just ignore it
}

// HAVE_SYSLOG

/** WIN32 */
export function write_console(line: Ptr, len: number): void {
  let rc: number = 0;
  // Conversion on non-win32 platforms is not implemented yet. It requires
  // non-throw version of pg_do_encoding_conversion(), that converts
  // unconvertible characters to '?' without errors.
  //
  // XXX: We have a no-throw version now. It doesn't convert to '?' though.
  // We ignore any error from write() here.  We have no useful way to report
  // it ... certainly whining on stderr isn't likely to be productive.
  rc = write(fileno(stderr), line, len) | 0;
}

/**
 * get_formatted_log_time -- compute and get the log timestamp.
 *
 * The timestamp is computed if not set yet, so as it is kept consistent
 * among all the log destinations that require it to be consistent.  Note
 * that the computed timestamp is returned in a static buffer, not
 * palloc()'d.
 */
export function get_formatted_log_time(): Ptr {
  const stamp_time = [0];
  // leave if already computed
  if (formatted_log_time.$m.i8[formatted_log_time.$o] !== 0 /* \x0 */) {
    return formatted_log_time;
  }
  if (!saved_timeval_set) {
    gettimeofday(saved_timeval, null);
    saved_timeval_set = true;
  }
  stamp_time[0] = saved_timeval.tv_sec;
  // Note: we expect that guc.c will ensure that log_timezone is set up (at
  // least with a minimal GMT value) before Log_line_prefix can become
  // nonempty or CSV/JSON mode can be selected.
  pg_strftime(formatted_log_time, FORMATTED_TS_LEN, $("%Y-%m-%d %H:%M:%S     %Z"), pg_localtime(stamp_time, log_timezone));
  const msbuf = newBytes(13);
  // leave room for milliseconds...
  // 'paste' milliseconds into place...
  pg_sprintf(msbuf, ".%03d", Math.trunc(saved_timeval.tv_usec / 1000) | 0);
  memcpy(formatted_log_time.$add(19), msbuf, 4);
  return formatted_log_time;
}

/** reset_formatted_start_time -- reset the start timestamp */
export function reset_formatted_start_time(): void {
  formatted_start_time.$m.i8[formatted_start_time.$o] = 0 /* \x0 */;
}

/**
 * get_formatted_start_time -- compute and get the start timestamp.
 *
 * The timestamp is computed if not set yet.  Note that the computed
 * timestamp is returned in a static buffer, not palloc()'d.
 */
export function get_formatted_start_time(): Ptr {
  const stamp_time = [MyStartTime];
  // leave if already computed
  if (formatted_start_time.$m.i8[formatted_start_time.$o] !== 0 /* \x0 */) {
    return formatted_start_time;
  }
  // Note: we expect that guc.c will ensure that log_timezone is set up (at
  // least with a minimal GMT value) before Log_line_prefix can become
  // nonempty or CSV/JSON mode can be selected.
  pg_strftime(formatted_start_time, FORMATTED_TS_LEN, $("%Y-%m-%d %H:%M:%S %Z"), pg_localtime(stamp_time, log_timezone));
  return formatted_start_time;
}

/** check_log_of_query -- check if a query can be logged */
export function check_log_of_query(edata: ErrorData): boolean {
  // log required?
  if (!is_log_level_output(edata.elevel, log_min_error_statement)) {
    return false;
  }
  // query log wanted?
  if (edata.hide_stmt) {
    return false;
  }
  // query string available?
  if (debug_query_string === null) {
    return false;
  }
  return true;
}

/**
 * get_backend_type_for_log -- backend type for log entries
 *
 * Returns a pointer to a static buffer, not palloc()'d.
 */
export function get_backend_type_for_log(): Ptr {
  let backend_type_str: Ptr = null;
  if (MyProcPid === PostmasterPid) {
    backend_type_str = $("postmaster");
  } else if (MyBackendType === B_BG_WORKER) {
    if (MyBgworkerEntry) {
      backend_type_str = MyBgworkerEntry.bgw_type;
    } else {
      backend_type_str = $("early bgworker");
    }
  } else {
    backend_type_str = GetBackendTypeDesc(MyBackendType);
  }
  return backend_type_str;
}

/**
 * process_log_prefix_padding --- helper function for processing the format
 * string in log_line_prefix
 *
 * Note: This function returns NULL if it finds something which
 * it deems invalid in the format string.
 */
export function process_log_prefix_padding(p_in: Ptr, ppadding: Arr<number>): Ptr {
  let p$ = memOf(p_in), p = offOf(p_in);
  let paddingsign: number = 1;
  let padding: number = 0;
  if (p$.i8[p] === 45 /* '-' */) {
    p++;
    if (p$.i8[p] === 0 /* \x0 */) {
      // Did the buf end in %- ?
      return null;
    }
    paddingsign = -1;
  }
  // generate an int version of the numerical string
  while (p$.i8[p] >= 48 /* '0' */ && p$.i8[p] <= 57 /* '9' */) {
    padding = padding * 10 + (p$.i8[p++] - 48 /* '0' */);
  }
  // format is invalid if it ends with the padding number
  if (p$.i8[p] === 0 /* \x0 */) {
    return null;
  }
  padding = padding * paddingsign;
  ppadding[0] = padding;
  return ptrTo(p$, p);
}

/** Format log status information using Log_line_prefix. */
export function log_line_prefix(buf: StringInfoData, edata: ErrorData): void {
  log_status_format(buf, Log_line_prefix, edata);
}

/** Format log status info; append to the provided buffer. */
let log_status_format$log_line_number: number = 0;
let log_status_format$log_my_pid: number = 0;

export function log_status_format(buf: StringInfoData, format: Ptr, edata: ErrorData): void {
  let $tmp: Ptr;
  // static counter for line numbers
  // has counter been reset in current process?
  const padding = [0];
  let p$: Mem = null, p = 0;
  // This is one of the few places where we'd rather not inherit a static
  // variable's value from the postmaster.  But since we will, reset it when
  // MyProcPid changes. MyStartTime also changes when MyProcPid does, so
  // reset the formatted start timestamp too.
  if (log_status_format$log_my_pid !== MyProcPid) {
    log_status_format$log_line_number = 0;
    log_status_format$log_my_pid = MyProcPid;
    reset_formatted_start_time();
  }
  log_status_format$log_line_number++;
  if (format === null) {
    return; // in case guc hasn't run yet
  }
  for (p$ = memOf(format), p = offOf(format); p$.i8[p] !== 0 /* \x0 */; ptrTo(p$, p++)) {
    if (p$.i8[p] !== 37 /* '%' */) {
      // literal char, just copy
      appendStringInfoChar(buf, p$.i8[p]);
      continue;
    }
    // must be a '%', so skip to the next char
    p++;
    if (p$.i8[p] === 0 /* \x0 */) {
      break;
    // format error - ignore it
    } else if (p$.i8[p] === 37 /* '%' */) {
      // string contains %%
      appendStringInfoChar(buf, 37 /* '%' */);
      continue;
    }
    // Process any formatting which may exist after the '%'.  Note that
    // process_log_prefix_padding moves p past the padding number if it
    // exists.
    //
    // Note: Since only '-', '0' to '9' are valid formatting characters we
    // can do a quick check here to pre-check for formatting. If the char
    // is not formatting then we can skip a useless function call.
    //
    // Further note: At least on some platforms, passing %*s rather than
    // %s to appendStringInfo() is substantially slower, so many of the
    // cases below avoid doing that unless non-zero padding is in fact
    // specified.
    if (p$.i8[p] > 57 /* '9' */) {
      padding[0] = 0;
    } else if ((p$ = memOf($tmp = process_log_prefix_padding(ptrTo(p$, p), padding)), p = offOf($tmp), $tmp) === null) {
      break;
    }
    // process the option
    switch (p$.i8[p]) {
      case 97 /* 'a' */:
        if (MyProcPort) {
          let appname: Ptr = application_name;
          if (appname === null || appname.$m.i8[appname.$o] === 0 /* \x0 */) {
            appname = err_gettext($("[unknown]"));
          }
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], appname);
          } else {
            appendStringInfoString(buf, appname);
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 98 /* 'b' */:
        {
          const backend_type_str: Ptr = get_backend_type_for_log();
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], backend_type_str);
          } else {
            appendStringInfoString(buf, backend_type_str);
          }
          break;
        }
      case 117 /* 'u' */:
        if (MyProcPort) {
          let username: Ptr = MyProcPort.user_name;
          if (username === null || username.$m.i8[username.$o] === 0 /* \x0 */) {
            username = err_gettext($("[unknown]"));
          }
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], username);
          } else {
            appendStringInfoString(buf, username);
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 100 /* 'd' */:
        if (MyProcPort) {
          let dbname: Ptr = MyProcPort.database_name;
          if (dbname === null || dbname.$m.i8[dbname.$o] === 0 /* \x0 */) {
            dbname = err_gettext($("[unknown]"));
          }
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], dbname);
          } else {
            appendStringInfoString(buf, dbname);
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 99 /* 'c' */:
        if (padding[0] !== 0) {
          const strfbuf = newBytes(128);
          pg_snprintf(strfbuf, 127, "%lx.%x", MyStartTime, MyProcPid);
          appendStringInfo(buf, "%*s", padding[0], strfbuf);
        } else {
          appendStringInfo(buf, "%lx.%x", MyStartTime, MyProcPid);
        }
        break;
      case 112 /* 'p' */:
        if (padding[0] !== 0) {
          appendStringInfo(buf, "%*d", padding[0], MyProcPid);
        } else {
          appendStringInfo(buf, "%d", MyProcPid);
        }
        break;
      case 80 /* 'P' */:
        if (MyProc) {
          const leader: PGPROC = MyProc.lockGroupLeader;
          // Show the leader only for active parallel workers. This
          // leaves out the leader of a parallel group.
          if (leader === null || leader.pid === MyProcPid) {
            appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
          } else if (padding[0] !== 0) {
            appendStringInfo(buf, "%*d", padding[0], leader.pid);
          } else {
            appendStringInfo(buf, "%d", leader.pid);
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 108 /* 'l' */:
        if (padding[0] !== 0) {
          appendStringInfo(buf, "%*ld", padding[0], log_status_format$log_line_number);
        } else {
          appendStringInfo(buf, "%ld", log_status_format$log_line_number);
        }
        break;
      case 109 /* 'm' */:
        // force a log timestamp reset
        formatted_log_time.$m.i8[formatted_log_time.$o] = 0 /* \x0 */;
        get_formatted_log_time();
        if (padding[0] !== 0) {
          appendStringInfo(buf, "%*s", padding[0], formatted_log_time);
        } else {
          appendStringInfoString(buf, formatted_log_time);
        }
        break;
      case 116 /* 't' */:
        {
          const stamp_time = [time(null)];
          const strfbuf = newBytes(128);
          pg_strftime(strfbuf, 128, $("%Y-%m-%d %H:%M:%S %Z"), pg_localtime(stamp_time, log_timezone));
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], strfbuf);
          } else {
            appendStringInfoString(buf, strfbuf);
          }
        }
        break;
      case 110 /* 'n' */:
        {
          if (!saved_timeval_set) {
            gettimeofday(saved_timeval, null);
            saved_timeval_set = true;
          }
          const strfbuf = newBytes(128);
          pg_snprintf(strfbuf, 128, "%ld.%03d", saved_timeval.tv_sec, Math.trunc(saved_timeval.tv_usec / 1000) | 0);
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], strfbuf);
          } else {
            appendStringInfoString(buf, strfbuf);
          }
        }
        break;
      case 115 /* 's' */:
        {
          const start_time: Ptr = get_formatted_start_time();
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], start_time);
          } else {
            appendStringInfoString(buf, start_time);
          }
        }
        break;
      case 105 /* 'i' */:
        if (MyProcPort) {
          let psdisp: Ptr = null;
          const displen = [0];
          psdisp = get_ps_display(displen);
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], psdisp);
          } else {
            appendBinaryStringInfo(buf, psdisp, displen[0]);
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 76 /* 'L' */:
        {
          let local_host: Ptr = null;
          if (MyProcPort) {
            if (MyProcPort.local_host.$i8(0) === 0 /* \x0 */) {
              // First time through: cache the lookup, since it
              // might not have trivial cost.
              pg_getnameinfo_all(MyProcPort.laddr, MyProcPort.laddr.salen | 0, MyProcPort.local_host, 64, null, 0, NI_NUMERICHOST | NI_NUMERICSERV);
            }
            local_host = MyProcPort.local_host;
          } else {
            // Background process, or connection not yet made
            local_host = $("[none]");
          }
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], local_host);
          } else {
            appendStringInfoString(buf, local_host);
          }
        }
        break;
      case 114 /* 'r' */:
        if (MyProcPort !== null && MyProcPort.remote_host !== null) {
          if (padding[0] !== 0) {
            if (MyProcPort.remote_port !== null && MyProcPort.remote_port.$i8(0) !== 0 /* \x0 */) {
              // This option is slightly special as the port
              // number may be appended onto the end. Here we
              // need to build 1 string which contains the
              // remote_host and optionally the remote_port (if
              // set) so we can properly align the string.
              let hostport: Ptr = null;
              hostport = psprintf("%s(%s)", MyProcPort.remote_host, MyProcPort.remote_port);
              appendStringInfo(buf, "%*s", padding[0], hostport);
              pfree(hostport);
            } else {
              appendStringInfo(buf, "%*s", padding[0], MyProcPort.remote_host);
            }
          } else {
            // padding is 0, so we don't need a temp buffer
            appendStringInfoString(buf, MyProcPort.remote_host);
            if (MyProcPort.remote_port !== null && MyProcPort.remote_port.$i8(0) !== 0 /* \x0 */) {
              appendStringInfo(buf, "(%s)", MyProcPort.remote_port);
            }
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 104 /* 'h' */:
        if (MyProcPort !== null && MyProcPort.remote_host !== null) {
          if (padding[0] !== 0) {
            appendStringInfo(buf, "%*s", padding[0], MyProcPort.remote_host);
          } else {
            appendStringInfoString(buf, MyProcPort.remote_host);
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 113 /* 'q' */:
        // in postmaster and friends, stop if %q is seen
        // in a backend, just ignore
        if (MyProcPort === null) {
          return;
        }
        break;
      case 118 /* 'v' */:
        // keep VXID format in sync with lockfuncs.c
        if (MyProc !== null && MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */) !== -1) {
          if (padding[0] !== 0) {
            const strfbuf = newBytes(128);
            pg_snprintf(strfbuf, 127, "%d/%u", MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */), MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */));
            appendStringInfo(buf, "%*s", padding[0], strfbuf);
          } else {
            appendStringInfo(buf, "%d/%u", MyProc.$m.getI32(MyProc.$o + 52 /* vxid.procNumber */), MyProc.$m.getU32(MyProc.$o + 56 /* vxid.lxid */));
          }
        } else if (padding[0] !== 0) {
          appendStringInfoSpaces(buf, padding[0] > 0 ? padding[0] : -padding[0]);
        }
        break;
      case 120 /* 'x' */:
        if (padding[0] !== 0) {
          appendStringInfo(buf, "%*u", padding[0], GetTopTransactionIdIfAny());
        } else {
          appendStringInfo(buf, "%u", GetTopTransactionIdIfAny());
        }
        break;
      case 101 /* 'e' */:
        if (padding[0] !== 0) {
          appendStringInfo(buf, "%*s", padding[0], unpack_sql_state(edata.sqlerrcode));
        } else {
          appendStringInfoString(buf, unpack_sql_state(edata.sqlerrcode));
        }
        break;
      case 81 /* 'Q' */:
        if (padding[0] !== 0) {
          appendStringInfo(buf, "%*ld", padding[0], pgstat_get_my_query_id());
        } else {
          appendStringInfo(buf, "%ld", pgstat_get_my_query_id());
        }
        break;
      default:
        // format error - ignore it
        break;
    }
  }
}

/**
 * Unpack MAKE_SQLSTATE code. Note that this returns a pointer to a
 * static buffer.
 */
let unpack_sql_state$buf: Ptr = newBytes(12);

export function unpack_sql_state(sql_state: number): Ptr {
  let i: number = 0;
  for (i = 0; i < 5; i++) {
    unpack_sql_state$buf.$m.i8[unpack_sql_state$buf.$o + i] = toInt8((sql_state & 0x3f) + 48 /* '0' */);
    sql_state >>= 6;
  }
  unpack_sql_state$buf.$m.i8[unpack_sql_state$buf.$o + i] = 0 /* \x0 */;
  return unpack_sql_state$buf;
}

/** Write error report to server's log */
export function send_message_to_server_log(edata: ErrorData): void {
  let fallback_to_stderr: boolean = false;
  const buf = new StringInfoData();
  initStringInfo(buf);
  log_line_prefix(buf, edata);
  appendStringInfo(buf, "%s:  ", err_gettext(error_severity(edata.elevel)));
  if (Log_error_verbosity >= PGERROR_VERBOSE) {
    appendStringInfo(buf, "%s: ", unpack_sql_state(edata.sqlerrcode));
  }
  if (edata.message) {
    append_with_tabs(buf, edata.message);
  } else {
    append_with_tabs(buf, err_gettext($("missing error text")));
  }
  if (edata.cursorpos > 0) {
    appendStringInfo(buf, err_gettext($(" at character %d")), edata.cursorpos);
  } else if (edata.internalpos > 0) {
    appendStringInfo(buf, err_gettext($(" at character %d")), edata.internalpos);
  }
  appendStringInfoChar(buf, 10 /* \xa */);
  if (Log_error_verbosity >= PGERROR_DEFAULT) {
    if (edata.detail_log) {
      log_line_prefix(buf, edata);
      appendStringInfoString(buf, err_gettext($("DETAIL:  ")));
      append_with_tabs(buf, edata.detail_log);
      appendStringInfoChar(buf, 10 /* \xa */);
    } else if (edata.detail) {
      log_line_prefix(buf, edata);
      appendStringInfoString(buf, err_gettext($("DETAIL:  ")));
      append_with_tabs(buf, edata.detail);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
    if (edata.hint) {
      log_line_prefix(buf, edata);
      appendStringInfoString(buf, err_gettext($("HINT:  ")));
      append_with_tabs(buf, edata.hint);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
    if (edata.internalquery) {
      log_line_prefix(buf, edata);
      appendStringInfoString(buf, err_gettext($("QUERY:  ")));
      append_with_tabs(buf, edata.internalquery);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
    if (edata.context !== null && !edata.hide_ctx) {
      log_line_prefix(buf, edata);
      appendStringInfoString(buf, err_gettext($("CONTEXT:  ")));
      append_with_tabs(buf, edata.context);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
    if (Log_error_verbosity >= PGERROR_VERBOSE) {
      // assume no newlines in funcname or filename...
      if (edata.funcname !== null && edata.filename !== null) {
        log_line_prefix(buf, edata);
        appendStringInfo(buf, err_gettext($("LOCATION:  %s, %s:%d\n")), edata.funcname, edata.filename, edata.lineno);
      } else if (edata.filename) {
        log_line_prefix(buf, edata);
        appendStringInfo(buf, err_gettext($("LOCATION:  %s:%d\n")), edata.filename, edata.lineno);
      }
    }
    if (edata.backtrace) {
      log_line_prefix(buf, edata);
      appendStringInfoString(buf, err_gettext($("BACKTRACE:  ")));
      append_with_tabs(buf, edata.backtrace);
      appendStringInfoChar(buf, 10 /* \xa */);
    }
  }
  // If the user wants the query that generated this error logged, do it.
  if (check_log_of_query(edata)) {
    log_line_prefix(buf, edata);
    appendStringInfoString(buf, err_gettext($("STATEMENT:  ")));
    append_with_tabs(buf, debug_query_string);
    appendStringInfoChar(buf, 10 /* \xa */);
  }
  // HAVE_SYSLOG
  // WIN32
  // Write to csvlog, if enabled
  if (Log_destination & LOG_DESTINATION_CSVLOG) {
    // Send CSV data if it's safe to do so (syslogger doesn't need the
    // pipe).  If this is not possible, fallback to an entry written to
    // stderr.
    if (redirection_done || syslogger_setup_done) {
      write_csvlog(edata);
    } else {
      fallback_to_stderr = true;
    }
  }
  // Write to JSON log, if enabled
  if (Log_destination & LOG_DESTINATION_JSONLOG) {
    // Send JSON data if it's safe to do so (syslogger doesn't need the
    // pipe).  If this is not possible, fallback to an entry written to
    // stderr.
    if (redirection_done || syslogger_setup_done) {
      write_jsonlog(edata);
    } else {
      fallback_to_stderr = true;
    }
  }
  // Write to stderr, if enabled or if required because of a previous
  // limitation.
  if ((Log_destination & LOG_DESTINATION_STDERR) !== 0 || whereToSendOutput === DestDebug || fallback_to_stderr) {
    // Use the chunking protocol if we know the syslogger should be
    // catching stderr output, and we are not ourselves the syslogger.
    // Otherwise, just do a vanilla write to stderr.
    if (redirection_done && MyBackendType !== B_LOGGER) {
      write_pipe_chunks(buf.data, buf.len, LOG_DESTINATION_STDERR);
    } else {
      write_console(buf.data, buf.len);
    }
  }
  // If in the syslogger process, try to write messages direct to file
  if (syslogger_setup_done) {
    write_syslogger_file(buf.data, buf.len, LOG_DESTINATION_STDERR);
  }
  // No more need of the message formatted for stderr
  pfree(buf.data);
}

/**
 * Send data to the syslogger using the chunked protocol
 *
 * Note: when there are multiple backends writing into the syslogger pipe,
 * it's critical that each write go into the pipe indivisibly, and not
 * get interleaved with data from other processes.  Fortunately, the POSIX
 * spec requires that writes to pipes be atomic so long as they are not
 * more than PIPE_BUF bytes long.  So we divide long messages into chunks
 * that are no more than that length, and send one chunk per write() call.
 * The collector process knows how to reassemble the chunks.
 *
 * Because of the atomic write requirement, there are only two possible
 * results from write() here: -1 for failure, or the requested number of
 * bytes.  There is not really anything we can do about a failure; retry would
 * probably be an infinite loop, and we can't even report the error usefully.
 * (There is noplace else we could send it!)  So we might as well just ignore
 * the result from write().  However, on some platforms you get a compiler
 * warning from ignoring write()'s result, so do a little dance with casting
 * rc to void to shut up the compiler.
 */
export function write_pipe_chunks(data_in: Ptr, len: number, dest: number): void {
  let data$ = memOf(data_in), data = offOf(data_in);
  const fd: number = fileno(stderr);
  let rc: number = 0;
  const p = PipeProtoChunk.alloc();
  p.proto.nuls$put(0, p.proto.nuls$put(1, 0 /* \x0 */));
  p.$m.setI32(p.$o + 4 /* proto.pid */, MyProcPid);
  p.$m.setU8(p.$o + 8 /* proto.flags */, 0);
  if (dest === LOG_DESTINATION_STDERR) {
    p.$m.setU8(p.$o + 8 /* proto.flags */, (p.$m.getU8(p.$o + 8 /* proto.flags */) | PIPE_PROTO_DEST_STDERR) & 0xff);
  } else if (dest === LOG_DESTINATION_CSVLOG) {
    p.$m.setU8(p.$o + 8 /* proto.flags */, (p.$m.getU8(p.$o + 8 /* proto.flags */) | PIPE_PROTO_DEST_CSVLOG) & 0xff);
  } else if (dest === LOG_DESTINATION_JSONLOG) {
    p.$m.setU8(p.$o + 8 /* proto.flags */, (p.$m.getU8(p.$o + 8 /* proto.flags */) | PIPE_PROTO_DEST_JSONLOG) & 0xff);
  }
  // write all but the last chunk
  while (len > PIPE_MAX_PAYLOAD) {
    // no need to set PIPE_PROTO_IS_LAST yet
    p.$m.setU16(p.$o + 2 /* proto.len */, PIPE_MAX_PAYLOAD);
    memcpy(p.proto.data, ptrTo(data$, data), PIPE_MAX_PAYLOAD);
    rc = write(fd, p, PIPE_HEADER_SIZE + PIPE_MAX_PAYLOAD) | 0;
    data += PIPE_MAX_PAYLOAD;
    len -= PIPE_MAX_PAYLOAD;
  }
  // write the last chunk
  p.$m.setU8(p.$o + 8 /* proto.flags */, (p.$m.getU8(p.$o + 8 /* proto.flags */) | PIPE_PROTO_IS_LAST) & 0xff);
  p.$m.setU16(p.$o + 2 /* proto.len */, len & 0xffff);
  memcpy(p.proto.data, ptrTo(data$, data), len);
  rc = write(fd, p, PIPE_HEADER_SIZE + len) | 0;
}

/**
 * Append a text string to the error report being built for the client.
 *
 * This is ordinarily identical to pq_sendstring(), but if we are in
 * error recursion trouble we skip encoding conversion, because of the
 * possibility that the problem is a failure in the encoding conversion
 * subsystem itself.  Code elsewhere should ensure that the passed-in
 * strings will be plain 7-bit ASCII, and thus not in need of conversion,
 * in such cases.  (In particular, we disable localization of error messages
 * to help ensure that's true.)
 */
export function err_sendstring(buf: StringInfoData, str: Ptr): void {
  if (in_error_recursion_trouble()) {
    pq_send_ascii_string(buf, str);
  } else {
    pq_sendstring(buf, str);
  }
}

/** Write error report to client */
export function send_message_to_frontend(edata: ErrorData): void {
  // We no longer support pre-3.0 FE/BE protocol, except here.  If a client
  // tries to connect using an older protocol version, it's nice to send the
  // "protocol version not supported" error in a format the client
  // understands.  If protocol hasn't been set yet, early in backend
  // startup, assume modern protocol.
  if (FrontendProtocol >>> 16 >= 3 || FrontendProtocol === 0) {
    // New style with separate fields
    let sev: Ptr = null;
    const msgbuf = new StringInfoData();
    // 'N' (Notice) is for nonfatal conditions, 'E' is for errors
    if (edata.elevel < ERROR) {
      pq_beginmessage(msgbuf, PqMsg_NoticeResponse);
    } else {
      pq_beginmessage(msgbuf, PqMsg_ErrorResponse);
    }
    sev = error_severity(edata.elevel);
    pq_sendbyte(msgbuf, PG_DIAG_SEVERITY);
    err_sendstring(msgbuf, err_gettext(sev));
    pq_sendbyte(msgbuf, PG_DIAG_SEVERITY_NONLOCALIZED);
    err_sendstring(msgbuf, sev);
    pq_sendbyte(msgbuf, PG_DIAG_SQLSTATE);
    err_sendstring(msgbuf, unpack_sql_state(edata.sqlerrcode));
    // M field is required per protocol, so always send something
    pq_sendbyte(msgbuf, PG_DIAG_MESSAGE_PRIMARY);
    if (edata.message) {
      err_sendstring(msgbuf, edata.message);
    } else {
      err_sendstring(msgbuf, err_gettext($("missing error text")));
    }
    if (edata.detail) {
      pq_sendbyte(msgbuf, PG_DIAG_MESSAGE_DETAIL);
      err_sendstring(msgbuf, edata.detail);
    }
    // detail_log is intentionally not used here
    if (edata.hint) {
      pq_sendbyte(msgbuf, PG_DIAG_MESSAGE_HINT);
      err_sendstring(msgbuf, edata.hint);
    }
    if (edata.context) {
      pq_sendbyte(msgbuf, PG_DIAG_CONTEXT);
      err_sendstring(msgbuf, edata.context);
    }
    if (edata.schema_name) {
      pq_sendbyte(msgbuf, PG_DIAG_SCHEMA_NAME);
      err_sendstring(msgbuf, edata.schema_name);
    }
    if (edata.table_name) {
      pq_sendbyte(msgbuf, PG_DIAG_TABLE_NAME);
      err_sendstring(msgbuf, edata.table_name);
    }
    if (edata.column_name) {
      pq_sendbyte(msgbuf, PG_DIAG_COLUMN_NAME);
      err_sendstring(msgbuf, edata.column_name);
    }
    if (edata.datatype_name) {
      pq_sendbyte(msgbuf, PG_DIAG_DATATYPE_NAME);
      err_sendstring(msgbuf, edata.datatype_name);
    }
    if (edata.constraint_name) {
      pq_sendbyte(msgbuf, PG_DIAG_CONSTRAINT_NAME);
      err_sendstring(msgbuf, edata.constraint_name);
    }
    const tbuf = newBytes(12);
    if (edata.cursorpos > 0) {
      pg_snprintf(tbuf, 12, "%d", edata.cursorpos);
      pq_sendbyte(msgbuf, PG_DIAG_STATEMENT_POSITION);
      err_sendstring(msgbuf, tbuf);
    }
    if (edata.internalpos > 0) {
      pg_snprintf(tbuf, 12, "%d", edata.internalpos);
      pq_sendbyte(msgbuf, PG_DIAG_INTERNAL_POSITION);
      err_sendstring(msgbuf, tbuf);
    }
    if (edata.internalquery) {
      pq_sendbyte(msgbuf, PG_DIAG_INTERNAL_QUERY);
      err_sendstring(msgbuf, edata.internalquery);
    }
    if (edata.filename) {
      pq_sendbyte(msgbuf, PG_DIAG_SOURCE_FILE);
      err_sendstring(msgbuf, edata.filename);
    }
    if (edata.lineno > 0) {
      pg_snprintf(tbuf, 12, "%d", edata.lineno);
      pq_sendbyte(msgbuf, PG_DIAG_SOURCE_LINE);
      err_sendstring(msgbuf, tbuf);
    }
    if (edata.funcname) {
      pq_sendbyte(msgbuf, PG_DIAG_SOURCE_FUNCTION);
      err_sendstring(msgbuf, edata.funcname);
    }
    pq_sendbyte(msgbuf, 0 /* \x0 */); // terminator
    pq_endmessage(msgbuf);
  } else {
    // Old style --- gin up a backwards-compatible message
    const buf = new StringInfoData();
    initStringInfo(buf);
    appendStringInfo(buf, "%s:  ", err_gettext(error_severity(edata.elevel)));
    if (edata.message) {
      appendStringInfoString(buf, edata.message);
    } else {
      appendStringInfoString(buf, err_gettext($("missing error text")));
    }
    appendStringInfoChar(buf, 10 /* \xa */);
    // 'N' (Notice) is for nonfatal conditions, 'E' is for errors
    pq_putmessage_v2(toInt8(edata.elevel < ERROR ? 78 /* 'N' */ : 69 /* 'E' */), buf.data, buf.len + 1);
    pfree(buf.data);
  }
  // This flush is normally not necessary, since postgres.c will flush out
  // waiting data when control returns to the main loop. But it seems best
  // to leave it here, so that the client has some clue what happened if the
  // backend dies before getting back to the main loop ... error/notice
  // messages should not be a performance-critical path anyway, so an extra
  // flush won't hurt much ...
  PqCommMethods.flush();
}

// Support routines for formatting error messages.

/**
 * error_severity --- get string representing elevel
 *
 * The string is not localized here, but we mark the strings for translation
 * so that callers can invoke _() on the result.
 */
export function error_severity(elevel: number): Ptr {
  let prefix: Ptr = null;
  switch (elevel) {
    case DEBUG1:
    case DEBUG2:
    case DEBUG3:
    case DEBUG4:
    case DEBUG5:
      prefix = $("DEBUG");
      break;
    case LOG:
    case LOG_SERVER_ONLY:
      prefix = $("LOG");
      break;
    case INFO:
      prefix = $("INFO");
      break;
    case NOTICE:
      prefix = $("NOTICE");
      break;
    case WARNING:
    case WARNING_CLIENT_ONLY:
      prefix = $("WARNING");
      break;
    case ERROR:
      prefix = $("ERROR");
      break;
    case FATAL:
    case FATAL_CLIENT_ONLY:
      prefix = $("FATAL");
      break;
    case PANIC:
      prefix = $("PANIC");
      break;
    default:
      prefix = $("???");
      break;
  }
  return prefix;
}

/**
 * append_with_tabs
 *
 * Append the string to the StringInfo buffer, inserting a tab after any
 * newline.
 */
export function append_with_tabs(buf: StringInfoData, str_in: Ptr): void {
  let str$ = memOf(str_in), str = offOf(str_in);
  let ch: number = 0;
  while ((ch = str$.i8[str++]) !== 0 /* \x0 */) {
    buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, ch) : (buf.data.$put(buf.len, ch), buf.data.$put(++buf.len, 0 /* \x0 */));
    if (ch === 10 /* \xa */) {
      buf.len + 1 >= buf.maxlen ? appendStringInfoChar(buf, 9 /* \x9 */) : (buf.data.$put(buf.len, 9 /* \x9 */), buf.data.$put(++buf.len, 0 /* \x0 */));
    }
  }
}

/**
 * Write errors to stderr (or by equal means when stderr is
 * not available). Used before ereport/elog can be used
 * safely (memory context, GUC load etc)
 */
export function write_stderr(fmt: Ptr | string, ...$args: any[]): void {
  let ap: VaList = null;
  ap = new VaList($args);
  vwrite_stderr(fmt, ap);
  void 0;
}

/**
 * Write errors to stderr (or by equal means when stderr is
 * not available) - va_list version
 */
export function vwrite_stderr(fmt: Ptr | string, ap: VaList): void {
  fmt = err_gettext(fmt as Ptr);
  // On Unix, we just fprintf to stderr
  pg_vfprintf(stderr, fmt, ap);
  fflush(stderr);
}
