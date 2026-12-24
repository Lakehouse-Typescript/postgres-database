// postgres.c
//   POSTGRES C Backend Interface
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/tcop/postgres.c
//
// NOTES
//   this is the "main" module of the postgres backend and
//   hence the main module of the "traffic cop".
import { SendRowDescriptionMessage, SetRemoteDestReceiverParams } from '../access/common/printtup.ts';
import { ParallelMessagePending, ProcessParallelMessages } from '../access/transam/parallel.ts';
import { AbortCurrentTransaction, BeginImplicitTransactionBlock, CommandCounterIncrement, CommitTransactionCommand, EndImplicitTransactionBlock, GetCurrentStatementStartTimestamp, IsAbortedTransactionBlockState, IsSubTransaction, IsTransactionOrTransactionBlock, IsTransactionState, MyXactFlags, SetCurrentStatementStartTimestamp, StartTransactionCommand, set_MyXactFlags, xact_is_sampled } from '../access/transam/xact.ts';
import { InitializeWalConsistencyChecking, LocalProcessControlFile } from '../access/transam/xlog.ts';
import { ProcessNotifyInterrupt, notifyInterruptPending } from '../commands/async.ts';
import { EventTriggerOnLogin } from '../commands/event_trigger.ts';
import { DropPreparedStatement, FetchPreparedStatement, StorePreparedStatement } from '../commands/prepare.ts';
import { ProcessRepackMessages, RepackMessagePending } from '../commands/repack.ts';
import { PqCommMethods, pq_check_connection, pq_getbyte, pq_getmessage, pq_is_reading_msg, pq_startmsgread } from '../libpq/pqcomm.ts';
import { pq_beginmessage, pq_beginmessage_reuse, pq_endmessage, pq_endmessage_reuse, pq_getmsgbyte, pq_getmsgbytes, pq_getmsgend, pq_getmsgint, pq_getmsgstring, pq_putemptymessage, pq_sendbytes } from '../libpq/pqformat.ts';
import { BlockSig, UnBlockSig } from '../libpq/pqsignal.ts';
import { parse_dispatch_option, progname } from '../main/main.ts';
import { lappend, list_free, list_make1_impl } from '../nodes/list.ts';
import { BuildParamLogString, ParamsErrorCallback, makeParamList } from '../nodes/params.ts';
import { elog_node_display } from '../nodes/print.ts';
import { planner } from '../optimizer/plan/planner.ts';
import { analyze_requires_snapshot, parse_analyze_fixedparams, parse_analyze_varparams, parse_analyze_withcb } from '../parser/analyze.ts';
import { raw_parser } from '../parser/parser.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from '../postmaster/interrupt.ts';
import { InitPostmasterChildSlots } from '../postmaster/pmchild.ts';
import { ClientAuthInProgress, MyBgworkerEntry } from '../postmaster/postmaster.ts';
import { ParallelApplyMessagePending, ProcessParallelApplyMessages } from '../replication/logical/applyparallelworker.ts';
import { IsLogicalLauncher } from '../replication/logical/launcher.ts';
import { ProcessSlotSyncMessage, SlotSyncShutdownPending } from '../replication/logical/slotsync.ts';
import { IsLogicalWorker } from '../replication/logical/worker.ts';
import { MyReplicationSlot, ReplicationSlotCleanup, ReplicationSlotRelease } from '../replication/slot.ts';
import { InitWalSender, WalSndErrorCleanup, WalSndSignals, am_walsender, exec_replication_command } from '../replication/walsender.ts';
import { QueryRewrite } from '../rewrite/rewriteHandler.ts';
import { HoldingBufferPinThatDelaysRecovery } from '../storage/buffer/bufmgr.ts';
import { set_max_safe_fds } from '../storage/file/fd.ts';
import { on_proc_exit, proc_exit, proc_exit_inprogress } from '../storage/ipc/ipc.ts';
import { CreateSharedMemoryAndSemaphores, InitializeShmemGUCs, RegisterBuiltinShmemCallbacks } from '../storage/ipc/ipci.ts';
import { SetLatch } from '../storage/ipc/latch.ts';
import { GetQuitSignalReason } from '../storage/ipc/pmsignal.ts';
import { ProcessProcSignalBarrier, procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ShmemCallRequestCallbacks } from '../storage/ipc/shmem.ts';
import { ProcessCatchupInterrupt, catchupInterruptPending } from '../storage/ipc/sinval.ts';
import { WaitEventSetCanReportClosed } from '../storage/ipc/waiteventset.ts';
import { GetAwaitedLock } from '../storage/lmgr/lock.ts';
import { CheckDeadLockAlert, IdleInTransactionSessionTimeout, IdleSessionTimeout, InitProcess, LockErrorCleanup, MyProc, StatementTimeout, TransactionTimeout } from '../storage/lmgr/proc.ts';
import { conn_timing, log_connections } from './backend_startup.ts';
import { GetCommandTagNameAndLen } from './cmdtag.ts';
import { BeginCommand, CreateDestReceiver, EndCommand, NullCommand, ReadyForQuery } from './dest.ts';
import { HandleFunctionRequest } from './fastpath.ts';
import { FetchPortalTargetList, PortalRun, PortalSetResultFormat, PortalStart } from './pquery.ts';
import { CreateCommandTag, GetCommandLogLevel } from './utility.ts';
import { pgstat_report_activity, pgstat_report_plan_id, pgstat_report_query_id } from '../utils/activity/backend_status.ts';
import { pgstat_report_stat } from '../utils/activity/pgstat.ts';
import { pgstat_report_connect, pgstat_report_recovery_conflict, set_pgStatSessionEndCause } from '../utils/activity/pgstat_database.ts';
import { GetCurrentTimestamp, TimestampDifference, set_PgStartTime } from '../utils/adt/timestamp.ts';
import { SplitIdentifierString } from '../utils/adt/varlena.ts';
import { getTypeBinaryInputInfo, getTypeInputInfo } from '../utils/cache/lsyscache.ts';
import { CachedPlanGetTargetList, CompleteCachedPlan, CreateCachedPlan, DropCachedPlan, GetCachedPlan, SaveCachedPlan } from '../utils/cache/plancache.ts';
import { EmitErrorReport, FlushErrorState, errcode, errcontext_msg, errdetail, errdetail_internal, errdetail_log, errhidestmt, errhint, errmsg, errmsg_internal, error_context_stack, format_elog_string, pre_format_elog_string, set_error_context_stack } from '../utils/error/elog.ts';
import { OidInputFunctionCall, OidReceiveFunctionCall } from '../utils/fmgr/fmgr.ts';
import { CheckClientConnectionPending, ClientConnectionLost, CritSectionCount, IdleInTransactionSessionTimeoutPending, IdleSessionTimeoutPending, IdleStatsUpdateTimeoutPending, InterruptHoldoffCount, IsUnderPostmaster, LogMemoryContextPending, MyCancelKey, MyCancelKeyLength, MyDatabaseId, MyLatch, MyProcPid, MyProcPort, MyStartTimestamp, OutputFileName, ProcDiePending, ProcDieSenderPid, ProcDieSenderUid, ProcSignalBarrierPending, QueryCancelHoldoffCount, QueryCancelPending, TransactionTimeoutPending, set_CheckClientConnectionPending, set_ClientConnectionLost, set_FrontendProtocol, set_IdleInTransactionSessionTimeoutPending, set_IdleSessionTimeoutPending, set_IdleStatsUpdateTimeoutPending, set_InterruptHoldoffCount, set_InterruptPending, set_IsBinaryUpgrade, set_MyCancelKeyLength, set_ProcDiePending, set_ProcDieSenderPid, set_ProcDieSenderUid, set_QueryCancelHoldoffCount, set_QueryCancelPending, set_TransactionTimeoutPending } from '../utils/init/globals.ts';
import { ChangeToDataDir, CreateDataDirLockFile, InitStandaloneProcess, MyBackendType, checkDataDir, process_shared_preload_libraries, process_shmem_requests, set_Mode } from '../utils/init/miscinit.ts';
import { BaseInit, InitPostgres, InitializeFastPathLocks, InitializeMaxBackends } from '../utils/init/postinit.ts';
import { pg_client_to_server } from '../utils/mb/mbutils.ts';
import { appendStringInfoStringQuoted } from '../utils/mb/stringinfo_mb.ts';
import { BeginReportingGUCOptions, InitializeGUCOptions, ParseLongOption, ReportChangedGUCOptions, SelectConfigFiles, SetConfigOption, guc_malloc, set_GUC_check_errdetail_string } from '../utils/misc/guc.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { Debug_pretty_print, Debug_print_parse, Debug_print_plan, Debug_print_raw_parse, Debug_print_rewritten, log_duration, log_executor_stats, log_min_duration_sample, log_min_duration_statement, log_parameter_max_length, log_parameter_max_length_on_error, log_parser_stats, log_planner_stats, log_statement_sample_rate, log_statement_stats } from '../utils/misc/guc_tables.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { set_ps_display_with_len } from '../utils/misc/ps_status.ts';
import { InitializeTimeouts, disable_all_timeouts, disable_timeout, enable_timeout_after, get_timeout_active, get_timeout_finish_time, get_timeout_indicator } from '../utils/misc/timeout.ts';
import { MemoryContextDelete, MemoryContextReset, MemoryContextSetParent, MessageContext, PostmasterContext, ProcessLogMemoryContextInterrupt, TopMemoryContext, pnstrdup, pstrdup, set_MessageContext, set_PostmasterContext } from '../utils/mmgr/mcxt.ts';
import { CreatePortal, GetPortalByName, PortalDefineQuery, PortalDrop, PortalErrorCleanup } from '../utils/mmgr/portalmem.ts';
import { GetTransactionSnapshot, InvalidateCatalogSnapshotConditionally, PopActiveSnapshot, PushActiveSnapshot } from '../utils/time/snapmgr.ts';
import { pg_global_prng_state, pg_prng_double } from '../../common/pg_prng.ts';
import { appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { XACT_FLAGS_NEEDIMMEDIATECOMMIT, XACT_FLAGS_PIPELINING } from '../../include/access/xact.ts';
import { UNKNOWNOID } from '../../include/catalog/pg_type_d.ts';
import { SECS_PER_HOUR, SECS_PER_MINUTE, TIMESTAMP_MINUS_INFINITY } from '../../include/datatype/timestamp.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../include/lib/stringinfo.inline.ts';
import { PQ_LARGE_MESSAGE_LIMIT, PQ_SMALL_MESSAGE_LIMIT } from '../../include/libpq/libpq.ts';
import { pq_sendint16, pq_sendint32 } from '../../include/libpq/pqformat.inline.ts';
import { PqMsg_BackendKeyData, PqMsg_Bind, PqMsg_BindComplete, PqMsg_Close, PqMsg_CloseComplete, PqMsg_CopyData, PqMsg_CopyDone, PqMsg_CopyFail, PqMsg_Describe, PqMsg_Execute, PqMsg_Flush, PqMsg_FunctionCall, PqMsg_NoData, PqMsg_ParameterDescription, PqMsg_Parse, PqMsg_ParseComplete, PqMsg_PortalSuspended, PqMsg_Query, PqMsg_Sync, PqMsg_Terminate } from '../../include/libpq/protocol.ts';
import { MAX_MULTIBYTE_CHAR_LEN } from '../../include/mb/pg_wchar.ts';
import { B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_IO_WORKER, B_WAL_RECEIVER, B_WAL_SENDER, INIT_PG_LOAD_SESSION_LIBS, NormalProcessing } from '../../include/miscadmin.ts';
import { CMD_UTILITY, T_ExecuteStmt, T_FetchStmt, T_List, T_PlannedStmt, T_TransactionStmt } from '../../include/nodes/nodes.ts';
import { PARAM_FLAG_CONST, ParamsErrorCbData } from '../../include/nodes/params.ts';
import { CURSOR_OPT_BINARY, CURSOR_OPT_PARALLEL_OK, FETCH_ALL, TRANS_STMT_COMMIT, TRANS_STMT_PREPARE, TRANS_STMT_ROLLBACK, TRANS_STMT_ROLLBACK_TO } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { PLAN_STMT_INTERNAL, PlannedStmt } from '../../include/nodes/plannodes.ts';
import { RAW_PARSE_DEFAULT } from '../../include/parser/parser.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { DISCONNECT_CLIENT_EOF, DISCONNECT_KILLED } from '../../include/pgstat.ts';
import { pg_getopt_ctx } from '../../include/port/pg_getopt_ctx.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { DISPATCH_POSTMASTER } from '../../include/postmaster/postmaster.ts';
import { PMQUIT_FOR_CRASH, PMQUIT_FOR_STOP, PMQUIT_NOT_SENT } from '../../include/storage/pmsignal.ts';
import { MAX_CANCEL_KEY_LENGTH } from '../../include/storage/procsignal.ts';
import { NUM_RECOVERY_CONFLICT_REASONS, RECOVERY_CONFLICT_BUFFERPIN, RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK, RECOVERY_CONFLICT_DATABASE, RECOVERY_CONFLICT_LOCK, RECOVERY_CONFLICT_LOGICALSLOT, RECOVERY_CONFLICT_SNAPSHOT, RECOVERY_CONFLICT_STARTUP_DEADLOCK, RECOVERY_CONFLICT_TABLESPACE } from '../../include/storage/standby.ts';
import { RUSAGE_SELF, SIGCHLD, SIGFPE, SIGHUP, SIGINT, SIGPIPE, SIGQUIT, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, __jmp_buf_tag, rusage, timeval } from '../../include/system.ts';
import { LOG_CONNECTION_SETUP_DURATIONS } from '../../include/tcop/backend_startup.ts';
import { CMDTAG_UNKNOWN, QueryCompletion } from '../../include/tcop/cmdtag.ts';
import { DestDebug, DestNone, DestRemote, DestRemoteExecute } from '../../include/tcop/dest.ts';
import { LOGSTMT_ALL, LOGSTMT_NONE, RESTRICT_RELKIND_FOREIGN_TABLE, RESTRICT_RELKIND_VIEW } from '../../include/tcop/tcopprot.ts';
import { STATE_FASTPATH, STATE_IDLE, STATE_IDLEINTRANSACTION, STATE_IDLEINTRANSACTION_ABORTED, STATE_RUNNING } from '../../include/utils/backend_status.ts';
import { ErrorContextCallback, LOG } from '../../include/utils/elog.ts';
import { PGC_POSTMASTER, PGC_SIGHUP, PGC_S_ARGV, PGC_S_CLIENT } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { set_ps_display } from '../../include/utils/ps_status.inline.ts';
import { CLIENT_CONNECTION_CHECK_TIMEOUT, IDLE_IN_TRANSACTION_SESSION_TIMEOUT, IDLE_SESSION_TIMEOUT, IDLE_STATS_UPDATE_TIMEOUT, LOCK_TIMEOUT, STATEMENT_TIMEOUT, TRANSACTION_TIMEOUT } from '../../include/utils/timeout.ts';
import { TimestampDifferenceMicroseconds } from '../../include/utils/timestamp.inline.ts';
import { pg_getopt_next, pg_getopt_start } from '../../port/pg_getopt_ctx.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { pg_atomic_fetch_and_u32, pg_atomic_fetch_or_u32, pg_atomic_read_membarrier_u32, pg_atomic_read_u32 } from '../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, asArr, elemAt, firstOf, intPtr, makeNode, newArray, newBytes, numbers, samePtr, subArr, toInt16, toInt8 } from '../../runtime/c.ts';
import { caughtInMain, elog, ereport, set_PG_exception_stack } from '../../runtime/error.ts';
import { atoi, errno, set_errno, strcmp, strdup, strlcpy } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, _exit, pqsignal_be, sigaddset, sigprocmask } from '../../runtime/process.ts';
import { fflush, getc, pg_printf, stdin, stdout } from '../../runtime/stdio.ts';
import { getrusage, gettimeofday, jit_reset_after_error, pg_strong_random } from '../../runtime/sys.ts';
import { testing } from '../../runtime/testing.ts';
import type { QueryEnvironment } from '../utils/misc/queryenvironment.ts';
import type { pg_signal_info } from '../../include/c.ts';
import type { ExplainState } from '../../include/commands/explain_state.ts';
import type { PreparedStatement } from '../../include/commands/prepare.ts';
import type { Port } from '../../include/libpq/libpq-be.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ParamListInfoData, ParserSetupHook } from '../../include/nodes/params.ts';
import type { ExecuteStmt, FetchStmt, Query, RawStmt, TransactionStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { RecoveryConflictReason } from '../../include/storage/standby.ts';
import type { CommandTag } from '../../include/tcop/cmdtag.ts';
import type { CommandDest, DestReceiver } from '../../include/tcop/dest.ts';
import type { GucContext, GucSource } from '../../include/utils/guc.ts';
import type { CachedPlan, CachedPlanSource } from '../../include/utils/plancache.ts';
import type { PortalData } from '../../include/utils/portal.ts';

/** type of argument for bind_param_error_callback */
export class BindParamCbData extends Struct {
  portalName: Ptr = null;
  /** zero-based param number, or -1 initially */
  paramno: number = 0;
  /** textual input string, if available */
  paramval: Ptr = null;
  $copy(s: any): void { this.portalName = s.portalName; this.paramno = s.paramno; this.paramval = s.paramval; }
  $clear(): void { this.portalName = null; this.paramno = 0; this.paramval = null; }
  static at(p: BindParamCbData, i: number): BindParamCbData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["portalName", 0, "ptr", 0], ["paramno", 8, "i32", 0], ["paramval", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'postgres.c';

// Set by the embedded engine: to make its connection, and to leave when there is no more input.
export let embedded_start_hook: () => void = null;
export function set_embedded_start_hook(v: () => void): () => void { return (embedded_start_hook = v); }

export let embedded_idle_hook: () => void = null;
export function set_embedded_idle_hook(v: () => void): () => void { return (embedded_idle_hook = v); }

// State of the main loop
export let send_ready_for_query: boolean = true;
export function set_send_ready_for_query(v: boolean): boolean { return (send_ready_for_query = v); }

export let idle_in_transaction_timeout_enabled: boolean = false;
export function set_idle_in_transaction_timeout_enabled(v: boolean): boolean { return (idle_in_transaction_timeout_enabled = v); }

export let idle_session_timeout_enabled: boolean = false;
export function set_idle_session_timeout_enabled(v: boolean): boolean { return (idle_session_timeout_enabled = v); }

// global variables
export let debug_query_string: Ptr = null; // client-supplied query string
export function set_debug_query_string(v: Ptr): Ptr { return (debug_query_string = v); }

// Note: whereToSendOutput is initialized for the bootstrap/standalone case
export let whereToSendOutput: CommandDest = DestDebug;
export function set_whereToSendOutput(v: CommandDest): CommandDest { return (whereToSendOutput = v); }

// flag for logging end of session
export let Log_disconnections: boolean = false;
export function set_Log_disconnections(v: boolean): boolean { return (Log_disconnections = v); }

export let log_statement: number = LOGSTMT_NONE;
export function set_log_statement(v: number): number { return (log_statement = v); }

// wait N seconds to allow attach from a debugger
export let PostAuthDelay: number = 0;
export function set_PostAuthDelay(v: number): number { return (PostAuthDelay = v); }

// Time between checks that the client is still connected.
export let client_connection_check_interval: number = 0;
export function set_client_connection_check_interval(v: number): number { return (client_connection_check_interval = v); }

// flags for non-system relation kinds to restrict use
export let restrict_nonsystem_relation_kind: number = 0;
export function set_restrict_nonsystem_relation_kind(v: number): number { return (restrict_nonsystem_relation_kind = v); }

// Include signal sender PID/UID in the server log when available
// (SA_SIGINFO). The caller must supply the already-captured pid and uid
// values.
// private typedefs etc
// type of argument for bind_param_error_callback
// zero-based param number, or -1 initially
// textual input string, if available
// private variables
// Flag to keep track of whether we have started a transaction.
// For extended query protocol this has to be remembered across messages.
export let xact_started: boolean = false;
export function set_xact_started(v: boolean): boolean { return (xact_started = v); }

// Flag to indicate that we are doing the outer loop's read-from-client,
// as opposed to any random read from client that might happen within
// commands like COPY FROM STDIN.
export let DoingCommandRead: boolean = false;
export function set_DoingCommandRead(v: boolean): boolean { return (DoingCommandRead = v); }

// Flags to implement skip-till-Sync-after-error behavior for messages of
// the extended query protocol.
export let doing_extended_query_message: boolean = false;
export function set_doing_extended_query_message(v: boolean): boolean { return (doing_extended_query_message = v); }

export let ignore_till_sync: boolean = false;
export function set_ignore_till_sync(v: boolean): boolean { return (ignore_till_sync = v); }

// If an unnamed prepared statement exists, it's stored here.
// We keep it separate from the hashtable kept by commands/prepare.c
// in order to reduce overhead for short-lived queries.
export let unnamed_stmt_psrc: CachedPlanSource = null;
export function set_unnamed_stmt_psrc(v: CachedPlanSource): CachedPlanSource { return (unnamed_stmt_psrc = v); }

// assorted command-line switches
export let userDoption: Ptr = null; // -D switch
export function set_userDoption(v: Ptr): Ptr { return (userDoption = v); }

export let EchoQuery: boolean = false; // -E switch
export function set_EchoQuery(v: boolean): boolean { return (EchoQuery = v); }

export let UseSemiNewlineNewline: boolean = false; // -j switch
export function set_UseSemiNewlineNewline(v: boolean): boolean { return (UseSemiNewlineNewline = v); }

// reused buffer to pass to SendRowDescriptionMessage()
export let row_description_context: MemoryContextData = null;
export function set_row_description_context(v: MemoryContextData): MemoryContextData { return (row_description_context = v); }

export const row_description_buf: StringInfoData = new StringInfoData();

// decls for routines only used in this file

// infrastructure for valgrind debugging

// !USE_VALGRIND

// USE_VALGRIND

// routines to obtain user input

/**
 * InteractiveBackend() is called for user interactive connections
 *
 * the string entered by the user is placed in its parameter inBuf,
 * and we act like a Q message was received.
 *
 * EOF is returned if end-of-file input is seen; time to shut down.
 */
export function InteractiveBackend(inBuf: StringInfoData): number {
  let c: number = 0; // character read from getc()
  // display a prompt and obtain input from the user
  pg_printf("backend> ");
  fflush(stdout);
  resetStringInfo(inBuf);
  // Read characters until EOF or the appropriate delimiter is seen.
  while ((c = interactive_getc()) !== -1) {
    if (c === 10 /* \xa */) {
      if (UseSemiNewlineNewline) {
        // In -j mode, semicolon followed by two newlines ends the
        // command; otherwise treat newline as regular character.
        if (inBuf.len > 1 && inBuf.data.$i8(inBuf.len - 1) === 10 /* \xa */ && inBuf.data.$i8(inBuf.len - 2) === 59 /* ';' */) {
          // might as well drop the second newline
          break;
        }
      } else {
        // In plain mode, newline ends the command unless preceded by
        // backslash.
        if (inBuf.len > 0 && inBuf.data.$i8(inBuf.len - 1) === 92 /* '\' */) {
          // discard backslash from inBuf
          inBuf.data.$put(--inBuf.len, 0 /* \x0 */);
          // discard newline too
          continue;
        } else {
          // keep the newline character, but end the command
          appendStringInfoChar(inBuf, 10 /* \xa */);
          break;
        }
      }
    }
    // Not newline, or newline treated as regular character
    appendStringInfoChar(inBuf, toInt8(c));
  }
  // No input before EOF signal means time to quit.
  if (c === -1 && inBuf.len === 0) {
    return -1;
  }
  // otherwise we have a user query so process it.
  // Add '\0' to make it look the same as message case.
  appendStringInfoChar(inBuf, 0 /* \x0 */);
  // if the query echo flag was given, print the query..
  if (EchoQuery) {
    pg_printf("statement: %s\n", inBuf.data);
  }
  fflush(stdout);
  return PqMsg_Query;
}

/**
 * interactive_getc -- collect one character from stdin
 *
 * Even though we are not reading from a "client" process, we still want to
 * respond to signals, particularly SIGTERM/SIGQUIT.
 */
export function interactive_getc(): number {
  let c: number = 0;
  // This will not process catchup interrupts or notifications while
  // reading. But those can't really be relevant for a standalone backend
  // anyway. To properly handle SIGTERM there's a hack in die() that
  // directly processes interrupts at this stage...
  CHECK_FOR_INTERRUPTS();
  c = getc(stdin);
  ProcessClientReadInterrupt(false);
  return c;
}

/**
 * SocketBackend()    Is called for frontend-backend connections
 *
 * Returns the message type code, and loads message body data into inBuf.
 *
 * EOF is returned if the connection is lost.
 */
export function SocketBackend(inBuf: StringInfoData): number {
  let qtype: number = 0;
  let maxmsglen: number = 0;
  // Get message type code from the frontend.
  set_QueryCancelHoldoffCount((QueryCancelHoldoffCount + 1) >>> 0);
  pq_startmsgread();
  qtype = pq_getbyte();
  if (qtype === -1) {
    // frontend disconnected
    if (IsTransactionState()) {
      ereport(16, $c, 380, 'SocketBackend')?.(errcode(100663808), errmsg("unexpected EOF on client connection with an open transaction"));
    } else {
      // Can't send DEBUG log messages to client at this point. Since
      // we're disconnecting right away, we don't need to restore
      // whereToSendOutput.
      whereToSendOutput = DestNone;
      ereport(14, $c, 391, 'SocketBackend')?.(errcode(50332160), errmsg_internal("unexpected EOF on client connection"));
    }
    return qtype;
  }
  // Validate message type code before trying to read body; if we have lost
  // sync, better to say "command unknown" than to run out of memory because
  // we used garbage as a length word.  We can also select a type-dependent
  // limit on what a sane length word could be.  (The limit could be chosen
  // more granularly, but it's not clear it's worth fussing over.)
  //
  // This also gives us a place to set the doing_extended_query_message flag
  // as soon as possible.
  switch (qtype) {
    case PqMsg_Query:
      maxmsglen = PQ_LARGE_MESSAGE_LIMIT;
      doing_extended_query_message = false;
      break;
    case PqMsg_FunctionCall:
      maxmsglen = PQ_LARGE_MESSAGE_LIMIT;
      doing_extended_query_message = false;
      break;
    case PqMsg_Terminate:
      maxmsglen = PQ_SMALL_MESSAGE_LIMIT;
      doing_extended_query_message = false;
      ignore_till_sync = false;
      break;
    case PqMsg_Bind:
    case PqMsg_Parse:
      maxmsglen = PQ_LARGE_MESSAGE_LIMIT;
      doing_extended_query_message = true;
      break;
    case PqMsg_Close:
    case PqMsg_Describe:
    case PqMsg_Execute:
    case PqMsg_Flush:
      maxmsglen = PQ_SMALL_MESSAGE_LIMIT;
      doing_extended_query_message = true;
      break;
    case PqMsg_Sync:
      maxmsglen = PQ_SMALL_MESSAGE_LIMIT;
      // stop any active skip-till-Sync
      ignore_till_sync = false;
      // mark not-extended, so that a new error doesn't begin skip
      doing_extended_query_message = false;
      break;
    case PqMsg_CopyData:
      maxmsglen = PQ_LARGE_MESSAGE_LIMIT;
      doing_extended_query_message = false;
      break;
    case PqMsg_CopyDone:
    case PqMsg_CopyFail:
      maxmsglen = PQ_SMALL_MESSAGE_LIMIT;
      doing_extended_query_message = false;
      break;
    default:
      // Otherwise we got garbage from the frontend.  We treat this as
      // fatal because we have probably lost message boundary sync, and
      // there's no good way to recover.
      throw ereport(22, $c, 466, 'SocketBackend')(errcode(16908800), errmsg("invalid frontend message type %d", qtype));
      maxmsglen = 0; // keep compiler quiet
      break;
  }
  // In protocol version 3, all frontend messages have a length word next
  // after the type code; we can read the message contents independently of
  // the type.
  if (pq_getmessage(inBuf, maxmsglen)) {
    return -1; // suitable message already logged
  }
  set_QueryCancelHoldoffCount((QueryCancelHoldoffCount - 1) >>> 0);
  return qtype;
}

/**
 *   ReadCommand reads a command from either the frontend or
 *   standard input, places it in inBuf, and returns the
 *   message type code (first byte of the message).
 *   EOF is returned if end of file.
 */
export function ReadCommand(inBuf: StringInfoData): number {
  let result: number = 0;
  if (whereToSendOutput === DestRemote) {
    result = SocketBackend(inBuf);
  } else {
    result = InteractiveBackend(inBuf);
  }
  return result;
}

/**
 * ProcessClientReadInterrupt() - Process interrupts specific to client reads
 *
 * This is called just before and after low-level reads.
 * 'blocked' is true if no data was available to read and we plan to retry,
 * false if about to read or done reading.
 *
 * Must preserve errno!
 */
export function ProcessClientReadInterrupt(blocked: boolean): void {
  const save_errno: number = errno;
  if (DoingCommandRead) {
    // Check for general interrupts that arrived before/while reading
    CHECK_FOR_INTERRUPTS();
    // Process sinval catchup interrupts, if any
    if (catchupInterruptPending) {
      ProcessCatchupInterrupt();
    }
    // Process notify interrupts, if any
    if (notifyInterruptPending) {
      ProcessNotifyInterrupt(true);
    }
  } else if (ProcDiePending) {
    // We're dying.  If there is no data available to read, then it's safe
    // (and sane) to handle that now.  If we haven't tried to read yet,
    // make sure the process latch is set, so that if there is no data
    // then we'll come back here and die.  If we're done reading, also
    // make sure the process latch is set, as we might've undesirably
    // cleared it while reading.
    if (blocked) {
      CHECK_FOR_INTERRUPTS();
    } else {
      SetLatch(MyLatch);
    }
  }
  set_errno(save_errno);
}

/**
 * ProcessClientWriteInterrupt() - Process interrupts specific to client writes
 *
 * This is called just before and after low-level writes.
 * 'blocked' is true if no data could be written and we plan to retry,
 * false if about to write or done writing.
 *
 * Must preserve errno!
 */
export function ProcessClientWriteInterrupt(blocked: boolean): void {
  const save_errno: number = errno;
  if (ProcDiePending) {
    // We're dying.  If it's not possible to write, then we should handle
    // that immediately, else a stuck client could indefinitely delay our
    // response to the signal.  If we haven't tried to write yet, make
    // sure the process latch is set, so that if the write would block
    // then we'll come back here and die.  If we're done writing, also
    // make sure the process latch is set, as we might've undesirably
    // cleared it while writing.
    if (blocked) {
      // Don't mess with whereToSendOutput if ProcessInterrupts wouldn't
      // service ProcDiePending.
      if (InterruptHoldoffCount === 0 && CritSectionCount === 0) {
        // We don't want to send the client the error message, as a)
        // that would possibly block again, and b) it would likely
        // lead to loss of protocol sync because we may have already
        // sent a partial protocol message.
        if (whereToSendOutput === DestRemote) {
          whereToSendOutput = DestNone;
        }
        CHECK_FOR_INTERRUPTS();
      }
    } else {
      SetLatch(MyLatch);
    }
  }
  set_errno(save_errno);
}

/**
 * Do raw parsing (only).
 *
 * A list of parsetrees (RawStmt nodes) is returned, since there might be
 * multiple commands in the given string.
 *
 * NOTE: for interactive queries, it is important to keep this routine
 * separate from the analysis & rewrite stages.  Analysis and rewriting
 * cannot be done in an aborted transaction, since they require access to
 * database tables.  So, we rely on the raw parser to determine whether
 * we've seen a COMMIT or ABORT command; when we are in abort state, other
 * commands are not processed any further than the raw parse stage.
 */
export function pg_parse_query(query_string: Ptr): List {
  let raw_parsetree_list: List = null;
  if (log_parser_stats) {
    ResetUsage();
  }
  raw_parsetree_list = raw_parser(query_string, RAW_PARSE_DEFAULT);
  if (log_parser_stats) {
    ShowUsage($("PARSER STATISTICS"));
  }
  // DEBUG_NODE_TESTS_ENABLED
  if (Debug_print_raw_parse) {
    elog_node_display(LOG, $("raw parse tree"), raw_parsetree_list, Debug_pretty_print);
  }
  return raw_parsetree_list;
}

/**
 * Given a raw parsetree (gram.y output), and optionally information about
 * types of parameter symbols ($n), perform parse analysis and rule rewriting.
 *
 * A list of Query nodes is returned, since either the analyzer or the
 * rewriter might expand one query to several.
 *
 * NOTE: for reasons mentioned above, this must be separate from raw parsing.
 */
export function pg_analyze_and_rewrite_fixedparams(parsetree: RawStmt, query_string: Ptr, paramTypes: Arr<Oid>, numParams: number, queryEnv: QueryEnvironment): List {
  let query: Query = null;
  let querytree_list: List = null;
  // (1) Perform parse analysis.
  if (log_parser_stats) {
    ResetUsage();
  }
  query = parse_analyze_fixedparams(parsetree, query_string, paramTypes, numParams, queryEnv);
  if (log_parser_stats) {
    ShowUsage($("PARSE ANALYSIS STATISTICS"));
  }
  // (2) Rewrite the queries, as necessary
  querytree_list = pg_rewrite_query(query);
  return querytree_list;
}

/**
 * Do parse analysis and rewriting.  This is the same as
 * pg_analyze_and_rewrite_fixedparams except that it's okay to deduce
 * information about $n symbol datatypes from context.
 */
export function pg_analyze_and_rewrite_varparams(parsetree: RawStmt, query_string: Ptr, paramTypes: Arr<Arr<Oid>>, numParams: Arr<number>, queryEnv: QueryEnvironment): List {
  let query: Query = null;
  let querytree_list: List = null;
  // (1) Perform parse analysis.
  if (log_parser_stats) {
    ResetUsage();
  }
  query = parse_analyze_varparams(parsetree, query_string, paramTypes, numParams, queryEnv);
  // Check all parameter types got determined.
  for (let i: number = 0; i < numParams[0]; i++) {
    const ptype: Oid = paramTypes[0][i];
    if (ptype === InvalidOid || ptype === UNKNOWNOID) {
      throw ereport(21, $c, 749, 'pg_analyze_and_rewrite_varparams')(errcode(134611076), errmsg("could not determine data type of parameter $%d", i + 1));
    }
  }
  if (log_parser_stats) {
    ShowUsage($("PARSE ANALYSIS STATISTICS"));
  }
  // (2) Rewrite the queries, as necessary
  querytree_list = pg_rewrite_query(query);
  return querytree_list;
}

/**
 * Do parse analysis and rewriting.  This is the same as
 * pg_analyze_and_rewrite_fixedparams except that, instead of a fixed list of
 * parameter datatypes, a parser callback is supplied that can do
 * external-parameter resolution and possibly other things.
 */
export function pg_analyze_and_rewrite_withcb(parsetree: RawStmt, query_string: Ptr, parserSetup: ParserSetupHook, parserSetupArg: any, queryEnv: QueryEnvironment): List {
  let query: Query = null;
  let querytree_list: List = null;
  // (1) Perform parse analysis.
  if (log_parser_stats) {
    ResetUsage();
  }
  query = parse_analyze_withcb(parsetree, query_string, parserSetup, parserSetupArg, queryEnv);
  if (log_parser_stats) {
    ShowUsage($("PARSE ANALYSIS STATISTICS"));
  }
  // (2) Rewrite the queries, as necessary
  querytree_list = pg_rewrite_query(query);
  return querytree_list;
}

/**
 * Perform rewriting of a query produced by parse analysis.
 *
 * Note: query must just have come from the parser, because we do not do
 * AcquireRewriteLocks() on it.
 */
export function pg_rewrite_query(query: Query): List {
  let querytree_list: List = null;
  if (Debug_print_parse) {
    elog_node_display(LOG, $("parse tree"), query, Debug_pretty_print);
  }
  if (log_parser_stats) {
    ResetUsage();
  }
  if (query.commandType === CMD_UTILITY) {
    // don't rewrite utilities, just dump 'em into result list
    querytree_list = list_make1_impl(T_List, list_make_ptr_cell(query));
  } else {
    // rewrite regular queries
    querytree_list = QueryRewrite(query);
  }
  if (log_parser_stats) {
    ShowUsage($("REWRITER STATISTICS"));
  }
  // DEBUG_NODE_TESTS_ENABLED
  if (Debug_print_rewritten) {
    elog_node_display(LOG, $("rewritten parse tree"), querytree_list, Debug_pretty_print);
  }
  return querytree_list;
}

/**
 * Generate a plan for a single already-rewritten query.
 * This is a thin wrapper around planner() and takes the same parameters.
 */
export function pg_plan_query(querytree: Query, query_string: Ptr, cursorOptions: number, boundParams: ParamListInfoData, es: ExplainState): PlannedStmt {
  let plan: PlannedStmt = null;
  // Utility commands have no plans.
  if (querytree.commandType === CMD_UTILITY) {
    return null;
  }
  // Planner must have a snapshot in case it calls user-defined functions.
  if (log_planner_stats) {
    ResetUsage();
  }
  // call the optimizer
  plan = planner(querytree, query_string, cursorOptions, boundParams, es);
  if (log_planner_stats) {
    ShowUsage($("PLANNER STATISTICS"));
  }
  // DEBUG_NODE_TESTS_ENABLED
  // Print plan if debugging.
  if (Debug_print_plan) {
    elog_node_display(LOG, $("plan"), plan, Debug_pretty_print);
  }
  return plan;
}

/**
 * Generate plans for a list of already-rewritten queries.
 *
 * For normal optimizable statements, invoke the planner.  For utility
 * statements, just make a wrapper PlannedStmt node.
 *
 * The result is a list of PlannedStmt nodes.
 */
export function pg_plan_queries(querytrees: List, query_string: Ptr, cursorOptions: number, boundParams: ParamListInfoData): List {
  let stmt_list: List = null;
  let query_list: ListCell = null;
  for (let query_list__state = { l: querytrees, i: 0 } as ForEachState; query_list__state.l !== null && query_list__state.i < query_list__state.l.length ? (query_list = ListCell.at(query_list__state.l.elements, query_list__state.i), 1) : (query_list = null, 0); query_list__state.i++) {
    const query: Query = query_list.ptr_value;
    let stmt: PlannedStmt = null;
    if (query.commandType === CMD_UTILITY) {
      // Utility commands require no planning.
      stmt = makeNode(PlannedStmt, T_PlannedStmt);
      stmt.commandType = CMD_UTILITY;
      stmt.canSetTag = query.canSetTag;
      stmt.utilityStmt = query.utilityStmt;
      stmt.stmt_location = query.stmt_location;
      stmt.stmt_len = query.stmt_len;
      stmt.queryId = query.queryId;
      stmt.planOrigin = PLAN_STMT_INTERNAL;
    } else {
      stmt = pg_plan_query(query, query_string, cursorOptions, boundParams, null);
    }
    stmt_list = lappend(stmt_list, stmt);
  }
  return stmt_list;
}

/**
 * exec_simple_query
 *
 * Execute a "simple Query" protocol message.
 */
export function exec_simple_query(query_string: Ptr): void {
  const dest: CommandDest = whereToSendOutput;
  let oldcontext: MemoryContextData = null;
  let parsetree_list: List = null;
  let parsetree_item: ListCell = null;
  const save_log_statement_stats: boolean = log_statement_stats;
  let was_logged: boolean = false;
  let use_implicit_block: boolean = false;
  // Report query to various monitoring facilities.
  debug_query_string = query_string;
  pgstat_report_activity(STATE_RUNNING, query_string);
  // We use save_log_statement_stats so ShowUsage doesn't report incorrect
  // results because ResetUsage wasn't called.
  if (save_log_statement_stats) {
    ResetUsage();
  }
  // Start up a transaction command.  All queries generated by the
  // query_string will be in this same command block, *unless* we find a
  // BEGIN/COMMIT/ABORT statement; we have to force a new xact command after
  // one of those, else bad things will happen in xact.c. (Note that this
  // will normally change current memory context.)
  start_xact_command();
  // Zap any pre-existing unnamed statement.  (While not strictly necessary,
  // it seems best to define simple-Query mode as if it used the unnamed
  // statement and portal; this ensures we recover any storage used by prior
  // unnamed operations.)
  drop_unnamed_stmt();
  // Switch to appropriate context for constructing parsetrees.
  oldcontext = MemoryContextSwitchTo(MessageContext);
  // Do basic parsing of the query or queries (this should be safe even if
  // we are in aborted transaction state!)
  parsetree_list = pg_parse_query(query_string);
  // Log immediately if dictated by log_statement
  if (check_log_statement(parsetree_list)) {
    ereport(15, $c, 1087, 'exec_simple_query')?.(errmsg("statement: %s", query_string), errhidestmt(true), errdetail_execute(parsetree_list));
    was_logged = true;
  }
  // Switch back to transaction context to enter the loop.
  MemoryContextSwitchTo(oldcontext);
  // For historical reasons, if multiple SQL statements are given in a
  // single "simple Query" message, we execute them as a single transaction,
  // unless explicit transaction control commands are included to make
  // portions of the list be separate transactions.  To represent this
  // behavior properly in the transaction machinery, we use an "implicit"
  // transaction block.
  use_implicit_block = list_length(parsetree_list) > 1;
  // Run through the raw parsetree(s) and process each one.
  for (let parsetree_item__state = { l: parsetree_list, i: 0 } as ForEachState; parsetree_item__state.l !== null && parsetree_item__state.i < parsetree_item__state.l.length ? (parsetree_item = ListCell.at(parsetree_item__state.l.elements, parsetree_item__state.i), 1) : (parsetree_item = null, 0); parsetree_item__state.i++) {
    const parsetree: RawStmt = parsetree_item.ptr_value;
    let snapshot_set: boolean = false;
    let commandTag: CommandTag = 0;
    let per_parsetree_context: MemoryContextData = null;
    let querytree_list: List = null;
    let plantree_list: List = null;
    let portal: PortalData = null;
    let receiver: DestReceiver = null;
    const format = [0];
    let cmdtagname: Ptr = null;
    const cmdtaglen = [0];
    pgstat_report_query_id(0n, true);
    pgstat_report_plan_id(0n, true);
    // Get the command name for use in status display (it also becomes the
    // default completion tag, in PortalDefineQuery).  Set ps_status and
    // do any special start-of-SQL-command processing needed by the
    // destination.
    commandTag = CreateCommandTag(parsetree.stmt);
    cmdtagname = GetCommandTagNameAndLen(commandTag, cmdtaglen);
    set_ps_display_with_len(cmdtagname, cmdtaglen[0]);
    BeginCommand(commandTag, dest);
    // If we are in an aborted transaction, reject all commands except
    // COMMIT/ABORT.  It is important that this test occur before we try
    // to do parse analysis, rewrite, or planning, since all those phases
    // try to do database accesses, which may fail in abort state. (It
    // might be safe to allow some additional utility commands in this
    // state, but not many...)
    if (IsAbortedTransactionBlockState() && !IsTransactionExitStmt(parsetree.stmt)) {
      throw ereport(21, $c, 1153, 'exec_simple_query')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
    }
    // Make sure we are in a transaction command
    start_xact_command();
    // If using an implicit transaction block, and we're not already in a
    // transaction block, start an implicit block to force this statement
    // to be grouped together with any following ones.  (We must do this
    // each time through the loop; otherwise, a COMMIT/ROLLBACK in the
    // list would cause later statements to not be grouped.)
    if (use_implicit_block) {
      BeginImplicitTransactionBlock();
    }
    // If we got a cancel signal in parsing or prior command, quit
    CHECK_FOR_INTERRUPTS();
    // Set up a snapshot if parse analysis/planning will need one.
    if (analyze_requires_snapshot(parsetree)) {
      PushActiveSnapshot(GetTransactionSnapshot());
      snapshot_set = true;
    }
    // OK to analyze, rewrite, and plan this query.
    //
    // Switch to appropriate context for constructing query and plan trees
    // (these can't be in the transaction context, as that will get reset
    // when the command is COMMIT/ROLLBACK).  If we have multiple
    // parsetrees, we use a separate context for each one, so that we can
    // free that memory before moving on to the next one.  But for the
    // last (or only) parsetree, just use MessageContext, which will be
    // reset shortly after completion anyway.  In event of an error, the
    // per_parsetree_context will be deleted when MessageContext is reset.
    if (lnext(parsetree_list, parsetree_item) !== null) {
      per_parsetree_context = AllocSetContextCreateInternal(MessageContext, $("per-parsetree message context"), 0, 8192, 8388608);
      oldcontext = MemoryContextSwitchTo(per_parsetree_context);
    } else {
      oldcontext = MemoryContextSwitchTo(MessageContext);
    }
    querytree_list = pg_analyze_and_rewrite_fixedparams(parsetree, query_string, null, 0, null);
    plantree_list = pg_plan_queries(querytree_list, query_string, CURSOR_OPT_PARALLEL_OK, null);
    // Done with the snapshot used for parsing/planning.
    //
    // While it looks promising to reuse the same snapshot for query
    // execution (at least for simple protocol), unfortunately it causes
    // execution to use a snapshot that has been acquired before locking
    // any of the tables mentioned in the query.  This creates user-
    // visible anomalies, so refrain.  Refer to
    // https://postgr.es/m/flat/5075D8DF.6050500@fuzzy.cz for details.
    if (snapshot_set) {
      PopActiveSnapshot();
    }
    // If we got a cancel signal in analysis or planning, quit
    CHECK_FOR_INTERRUPTS();
    // Create unnamed portal to run the query or queries in. If there
    // already is one, silently drop it.
    portal = CreatePortal($(""), true, true);
    // Don't display the portal in pg_cursors
    portal.visible = false;
    // We don't have to copy anything into the portal, because everything
    // we are passing here is in MessageContext or the
    // per_parsetree_context, and so will outlive the portal anyway.
    PortalDefineQuery(portal, null, query_string, commandTag, plantree_list, null);
    // Start the portal.  No parameters here.
    PortalStart(portal, null, 0, null);
    // Select the appropriate output format: text unless we are doing a
    // FETCH from a binary cursor.  (Pretty grotty to have to do this here
    // --- but it avoids grottiness in other places.  Ah, the joys of
    // backward compatibility...)
    format[0] = 0; // TEXT is default
    if (parsetree.stmt.type === T_FetchStmt) {
      const stmt: FetchStmt = parsetree.stmt as any as FetchStmt;
      if (!stmt.ismove) {
        const fportal: PortalData = GetPortalByName(stmt.portalname);
        if (fportal !== null && (fportal.cursorOptions & CURSOR_OPT_BINARY) !== 0) {
          format[0] = 1; // BINARY
        }
      }
    }
    PortalSetResultFormat(portal, 1, format);
    // Now we can create the destination receiver object.
    receiver = CreateDestReceiver(dest);
    if (dest === DestRemote) {
      SetRemoteDestReceiverParams(receiver, portal);
    }
    // Switch back to transaction context for execution.
    MemoryContextSwitchTo(oldcontext);
    const qc = new QueryCompletion();
    // Run the portal to completion, and then drop it (and the receiver).
    PortalRun(portal, 9223372036854775807, true, receiver, receiver, qc);
    // always top level
    receiver.rDestroy(receiver);
    PortalDrop(portal, false);
    if (lnext(parsetree_list, parsetree_item) === null) {
      // If this is the last parsetree of the query string, close down
      // transaction statement before reporting command-complete.  This
      // is so that any end-of-transaction errors are reported before
      // the command-complete message is issued, to avoid confusing
      // clients who will expect either a command-complete message or an
      // error, not one and then the other.  Also, if we're using an
      // implicit transaction block, we must close that out first.
      if (use_implicit_block) {
        EndImplicitTransactionBlock();
      }
      finish_xact_command();
    } else if (parsetree.stmt.type === T_TransactionStmt) {
      // If this was a transaction control statement, commit it. We will
      // start a new xact command for the next command.
      finish_xact_command();
    } else {
      // We had better not see XACT_FLAGS_NEEDIMMEDIATECOMMIT set if
      // we're not calling finish_xact_command().  (The implicit
      // transaction block should have prevented it from getting set.)
      // We need a CommandCounterIncrement after every query, except
      // those that start or end a transaction block.
      CommandCounterIncrement();
      // Disable statement timeout between queries of a multi-query
      // string, so that the timeout applies separately to each query.
      // (Our next loop iteration will start a fresh timeout.)
      disable_statement_timeout();
    }
    // Tell client that we're done with this query.  Note we emit exactly
    // one EndCommand report for each raw parsetree, thus one for each SQL
    // command the client sent, regardless of rewriting. (But a command
    // aborted by error will not send an EndCommand report at all.)
    EndCommand(qc, dest, false);
    // Now we may drop the per-parsetree context, if one was created.
    if (per_parsetree_context) {
      MemoryContextDelete(per_parsetree_context);
    }
  }
  // end loop over parsetrees
  // Close down transaction statement, if one is open.  (This will only do
  // something if the parsetree list was empty; otherwise the last loop
  // iteration already did it.)
  finish_xact_command();
  // If there were no parsetrees, return EmptyQueryResponse message.
  if (parsetree_list === null) {
    NullCommand(dest);
  }
  const msec_str = newBytes(32);
  // Emit duration logging if appropriate.
  switch (check_log_duration(msec_str, was_logged)) {
    case 1:
      ereport(15, $c, 1379, 'exec_simple_query')?.(errmsg("duration: %s ms", msec_str), errhidestmt(true));
      break;
    case 2:
      ereport(15, $c, 1384, 'exec_simple_query')?.(errmsg("duration: %s ms  statement: %s", msec_str, query_string), errhidestmt(true), errdetail_execute(parsetree_list));
      break;
  }
  if (save_log_statement_stats) {
    ShowUsage($("QUERY STATISTICS"));
  }
  debug_query_string = null;
}

/**
 * exec_parse_message
 *
 * Execute a "Parse" protocol message.
 */
export function exec_parse_message(query_string: Ptr, stmt_name: Ptr, paramTypes_in: Arr<Oid>, numParams_in: number): void {
  const paramTypes = [paramTypes_in];
  const numParams = [numParams_in];
  let unnamed_stmt_context: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let parsetree_list: List = null;
  let raw_parse_tree: RawStmt = null;
  let querytree_list: List = null;
  let psrc: CachedPlanSource = null;
  let is_named: boolean = false;
  const save_log_statement_stats: boolean = log_statement_stats;
  // Report query to various monitoring facilities.
  debug_query_string = query_string;
  pgstat_report_activity(STATE_RUNNING, query_string);
  set_ps_display($("PARSE"));
  if (save_log_statement_stats) {
    ResetUsage();
  }
  ereport(13, $c, 1433, 'exec_parse_message')?.(errmsg_internal("parse %s: %s", stmt_name.$m.i8[stmt_name.$o] ? stmt_name : $("<unnamed>"), query_string));
  // Start up a transaction command so we can run parse analysis etc. (Note
  // that this will normally change current memory context.) Nothing happens
  // if we are already in one.  This also arms the statement timeout if
  // necessary.
  start_xact_command();
  // Switch to appropriate context for constructing parsetrees.
  //
  // We have two strategies depending on whether the prepared statement is
  // named or not.  For a named prepared statement, we do parsing in
  // MessageContext and copy the finished trees into the prepared
  // statement's plancache entry; then the reset of MessageContext releases
  // temporary space used by parsing and rewriting. For an unnamed prepared
  // statement, we assume the statement isn't going to hang around long, so
  // getting rid of temp space quickly is probably not worth the costs of
  // copying parse trees.  So in this case, we create the plancache entry's
  // query_context here, and do all the parsing work therein.
  is_named = stmt_name.$m.i8[stmt_name.$o] !== 0 /* \x0 */;
  if (is_named) {
    // Named prepared statement --- parse in MessageContext
    oldcontext = MemoryContextSwitchTo(MessageContext);
  } else {
    // Unnamed prepared statement --- release any prior unnamed stmt
    drop_unnamed_stmt();
    // Create context for parsing
    unnamed_stmt_context = AllocSetContextCreateInternal(MessageContext, $("unnamed prepared statement"), 0, 8192, 8388608);
    oldcontext = MemoryContextSwitchTo(unnamed_stmt_context);
  }
  // Do basic parsing of the query or queries (this should be safe even if
  // we are in aborted transaction state!)
  parsetree_list = pg_parse_query(query_string);
  // We only allow a single user statement in a prepared statement. This is
  // mainly to keep the protocol simple --- otherwise we'd need to worry
  // about multiple result tupdescs and things like that.
  if (list_length(parsetree_list) > 1) {
    throw ereport(21, $c, 1489, 'exec_parse_message')(errcode(16801924), errmsg("cannot insert multiple commands into a prepared statement"));
  }
  if (parsetree_list !== null) {
    let snapshot_set: boolean = false;
    raw_parse_tree = list_nth_cell(parsetree_list, 0).ptr_value;
    // If we are in an aborted transaction, reject all commands except
    // COMMIT/ROLLBACK.  It is important that this test occur before we
    // try to do parse analysis, rewrite, or planning, since all those
    // phases try to do database accesses, which may fail in abort state.
    // (It might be safe to allow some additional utility commands in this
    // state, but not many...)
    if (IsAbortedTransactionBlockState() && !IsTransactionExitStmt(raw_parse_tree.stmt)) {
      throw ereport(21, $c, 1509, 'exec_parse_message')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
    }
    // Create the CachedPlanSource before we do parse analysis, since it
    // needs to see the unmodified raw parse tree.
    psrc = CreateCachedPlan(raw_parse_tree, query_string, CreateCommandTag(raw_parse_tree.stmt));
    // Set up a snapshot if parse analysis will need one.
    if (analyze_requires_snapshot(raw_parse_tree)) {
      PushActiveSnapshot(GetTransactionSnapshot());
      snapshot_set = true;
    }
    // Analyze and rewrite the query.  Note that the originally specified
    // parameter set is not required to be complete, so we have to use
    // pg_analyze_and_rewrite_varparams().
    querytree_list = pg_analyze_and_rewrite_varparams(raw_parse_tree, query_string, paramTypes, numParams, null);
    // Done with the snapshot used for parsing
    if (snapshot_set) {
      PopActiveSnapshot();
    }
  } else {
    // Empty input string.  This is legal.
    raw_parse_tree = null;
    psrc = CreateCachedPlan(raw_parse_tree, query_string, CMDTAG_UNKNOWN);
    querytree_list = null;
  }
  // CachedPlanSource must be a direct child of MessageContext before we
  // reparent unnamed_stmt_context under it, else we have a disconnected
  // circular subgraph.  Klugy, but less so than flipping contexts even more
  // above.
  if (unnamed_stmt_context) {
    MemoryContextSetParent(psrc.context, MessageContext);
  }
  // Finish filling in the CachedPlanSource
  CompleteCachedPlan(psrc, querytree_list, unnamed_stmt_context, paramTypes[0], numParams[0], null, null, CURSOR_OPT_PARALLEL_OK, true);
  // allow parallel mode
  // fixed result
  // If we got a cancel signal during analysis, quit
  CHECK_FOR_INTERRUPTS();
  if (is_named) {
    // Store the query as a prepared statement.
    StorePreparedStatement(stmt_name, psrc, false);
  } else {
    // We just save the CachedPlanSource into unnamed_stmt_psrc.
    SaveCachedPlan(psrc);
    unnamed_stmt_psrc = psrc;
  }
  MemoryContextSwitchTo(oldcontext);
  // We do NOT close the open transaction command here; that only happens
  // when the client sends Sync.  Instead, do CommandCounterIncrement just
  // in case something happened during parse/plan.
  CommandCounterIncrement();
  // Send ParseComplete.
  if (whereToSendOutput === DestRemote) {
    pq_putemptymessage(PqMsg_ParseComplete);
  }
  const msec_str = newBytes(32);
  // Emit duration logging if appropriate.
  switch (check_log_duration(msec_str, false)) {
    case 1:
      ereport(15, $c, 1614, 'exec_parse_message')?.(errmsg("duration: %s ms", msec_str), errhidestmt(true));
      break;
    case 2:
      ereport(15, $c, 1619, 'exec_parse_message')?.(errmsg("duration: %s ms  parse %s: %s", msec_str, stmt_name.$m.i8[stmt_name.$o] ? stmt_name : $("<unnamed>"), query_string), errhidestmt(true));
      break;
  }
  if (save_log_statement_stats) {
    ShowUsage($("PARSE MESSAGE STATISTICS"));
  }
  debug_query_string = null;
}

/**
 * exec_bind_message
 *
 * Process a "Bind" message to create a portal from a prepared statement
 */
export function exec_bind_message(input_message: StringInfoData): void {
  let portal_name: Ptr = null;
  let stmt_name: Ptr = null;
  let numPFormats: number = 0;
  let pformats: Arr<number> = null;
  let numParams: number = 0;
  let numRFormats: number = 0;
  let rformats: Arr<number> = null;
  let psrc: CachedPlanSource = null;
  let cplan: CachedPlan = null;
  let portal: PortalData = null;
  let query_string: Ptr = null;
  let saved_stmt_name: Ptr = null;
  let params: ParamListInfoData = null;
  let oldContext: MemoryContextData = null;
  const save_log_statement_stats: boolean = log_statement_stats;
  let snapshot_set: boolean = false;
  let lc: ListCell = null;
  // Get the fixed part of the message
  portal_name = pq_getmsgstring(input_message);
  stmt_name = pq_getmsgstring(input_message);
  ereport(13, $c, 1667, 'exec_bind_message')?.(errmsg_internal("bind %s to %s", portal_name.$m.i8[portal_name.$o] ? portal_name : $("<unnamed>"), stmt_name.$m.i8[stmt_name.$o] ? stmt_name : $("<unnamed>")));
  // Find prepared statement
  if (stmt_name.$m.i8[stmt_name.$o] !== 0 /* \x0 */) {
    let pstmt: PreparedStatement = null;
    pstmt = FetchPreparedStatement(stmt_name, true);
    psrc = pstmt.plansource;
  } else {
    // special-case the unnamed statement
    psrc = unnamed_stmt_psrc;
    if (psrc === null) {
      throw ereport(21, $c, 1685, 'exec_bind_message')(errcode(386), errmsg("unnamed prepared statement does not exist"));
    }
  }
  // Report query to various monitoring facilities.
  debug_query_string = psrc.query_string;
  pgstat_report_activity(STATE_RUNNING, psrc.query_string);
  for (let lc__state = { l: psrc.query_list, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const query: Query = lc.ptr_value;
    if (query.queryId !== 0n) {
      pgstat_report_query_id(query.queryId, false);
      break;
    }
  }
  set_ps_display($("BIND"));
  if (save_log_statement_stats) {
    ResetUsage();
  }
  // Start up a transaction command so we can call functions etc. (Note that
  // this will normally change current memory context.) Nothing happens if
  // we are already in one.  This also arms the statement timeout if
  // necessary.
  start_xact_command();
  // Switch back to message context
  MemoryContextSwitchTo(MessageContext);
  // Get the parameter format codes
  numPFormats = pq_getmsgint(input_message, 2) | 0;
  if (numPFormats > 0) {
    pformats = numbers(Int16Array, numPFormats);
    for (let i: number = 0; i < numPFormats; i++) {
      pformats[i] = toInt16(pq_getmsgint(input_message, 2));
    }
  }
  // Get the parameter value count
  numParams = pq_getmsgint(input_message, 2) | 0;
  if (numPFormats > 1 && numPFormats !== numParams) {
    throw ereport(21, $c, 1737, 'exec_bind_message')(errcode(16908800), errmsg("bind message has %d parameter formats but %d parameters", numPFormats, numParams));
  }
  if (numParams !== psrc.num_params) {
    throw ereport(21, $c, 1743, 'exec_bind_message')(errcode(16908800), errmsg("bind message supplies %d parameters, but prepared statement \"%s\" requires %d", numParams, stmt_name, psrc.num_params));
  }
  // If we are in aborted transaction state, the only portals we can
  // actually run are those containing COMMIT or ROLLBACK commands. We
  // disallow binding anything else to avoid problems with infrastructure
  // that expects to run inside a valid transaction.  We also disallow
  // binding any parameters, since we can't risk calling user-defined I/O
  // functions.
  if (IsAbortedTransactionBlockState() && (!(psrc.raw_parse_tree !== null && IsTransactionExitStmt(psrc.raw_parse_tree.stmt)) || numParams !== 0)) {
    throw ereport(21, $c, 1760, 'exec_bind_message')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
  }
  // Create the portal.  Allow silent replacement of an existing portal only
  // if the unnamed portal is specified.
  if (portal_name.$m.i8[portal_name.$o] === 0 /* \x0 */) {
    portal = CreatePortal(portal_name, true, true);
  } else {
    portal = CreatePortal(portal_name, false, false);
  }
  if (testing) {
    InjectionPointRun($("bind-portal-created"), null);
  }
  // Prepare to copy stuff into the portal's memory context.  We do all this
  // copying first, because it could possibly fail (out-of-memory) and we
  // don't want a failure to occur between GetCachedPlan and
  // PortalDefineQuery; that would result in leaking our plancache refcount.
  oldContext = MemoryContextSwitchTo(portal.portalContext);
  // Copy the plan's query string into the portal
  query_string = pstrdup(psrc.query_string);
  // Likewise make a copy of the statement name, unless it's unnamed
  if (stmt_name.$m.i8[stmt_name.$o]) {
    saved_stmt_name = pstrdup(stmt_name);
  } else {
    saved_stmt_name = null;
  }
  // Set a snapshot if we have parameters to fetch (since the input
  // functions might need it) or the query isn't a utility command (and
  // hence could require redoing parse analysis and planning).  We keep the
  // snapshot active till we're done, so that plancache.c doesn't have to
  // take new ones.
  if (numParams > 0 || psrc.raw_parse_tree !== null && analyze_requires_snapshot(psrc.raw_parse_tree)) {
    PushActiveSnapshot(GetTransactionSnapshot());
    snapshot_set = true;
  }
  const params_errcxt = new ErrorContextCallback();
  // Fetch parameters, if any, and store in the portal's memory context.
  if (numParams > 0) {
    let knownTextValues: Arr<Ptr> = null; // allocate on first use
    const one_param_data = new BindParamCbData();
    // Set up an error callback so that if there's an error in this phase,
    // we can report the specific parameter causing the problem.
    one_param_data.portalName = portal.name;
    one_param_data.paramno = -1;
    one_param_data.paramval = null;
    params_errcxt.previous = error_context_stack;
    params_errcxt.callback = bind_param_error_callback;
    params_errcxt.arg = one_param_data;
    set_error_context_stack(params_errcxt);
    params = makeParamList(numParams);
    for (let paramno: number = 0; paramno < numParams; paramno++) {
      const ptype: Oid = psrc.param_types[paramno];
      let plength: number = 0;
      let pval: Datum = 0;
      let isNull: boolean = false;
      let csave: number = 0;
      let pformat: number = 0;
      one_param_data.paramno = paramno;
      one_param_data.paramval = null;
      plength = pq_getmsgint(input_message, 4) | 0;
      isNull = plength === -1;
      const pbuf = new StringInfoData();
      if (!isNull) {
        let pvalue: Ptr = null;
        // Rather than copying data around, we just initialize a
        // StringInfo pointing to the correct portion of the message
        // buffer.  We assume we can scribble on the message buffer to
        // add a trailing NUL which is required for the input function
        // call.
        pvalue = pq_getmsgbytes(input_message, plength);
        csave = pvalue.$m.i8[pvalue.$o + plength];
        pvalue.$m.i8[pvalue.$o + plength] = 0 /* \x0 */;
        initReadOnlyStringInfo(pbuf, pvalue, plength);
      } else {
        pbuf.data = null; // keep compiler quiet
        csave = 0;
      }
      if (numPFormats > 1) {
        pformat = pformats[paramno];
      } else if (numPFormats > 0) {
        pformat = pformats[0];
      } else {
        pformat = 0; // default = text
      }
      if (pformat === 0) {
        // text mode
        const typinput = [0];
        const typioparam = [0];
        let pstring: Ptr = null;
        getTypeInputInfo(ptype, typinput, typioparam);
        // We have to do encoding conversion before calling the
        // typinput routine.
        if (isNull) {
          pstring = null;
        } else {
          pstring = pg_client_to_server(pbuf.data, plength);
        }
        // Now we can log the input string in case of error
        one_param_data.paramval = pstring;
        pval = OidInputFunctionCall(typinput[0], pstring, typioparam[0], -1);
        one_param_data.paramval = null;
        // If we might need to log parameters later, save a copy of
        // the converted string in MessageContext; then free the
        // result of encoding conversion, if any was done.
        if (pstring) {
          if (log_parameter_max_length_on_error !== 0) {
            let oldcxt: MemoryContextData = null;
            oldcxt = MemoryContextSwitchTo(MessageContext);
            if (knownTextValues === null) {
              knownTextValues = newArray(numParams, null);
            }
            if (log_parameter_max_length_on_error < 0) {
              knownTextValues[paramno] = pstrdup(pstring);
            } else {
              // We can trim the saved string, knowing that we
              // won't print all of it.  But we must copy at
              // least two more full characters than
              // BuildParamLogString wants to use; otherwise it
              // might fail to include the trailing ellipsis.
              knownTextValues[paramno] = pnstrdup(pstring, log_parameter_max_length_on_error + 2 * MAX_MULTIBYTE_CHAR_LEN);
            }
            MemoryContextSwitchTo(oldcxt);
          }
          if (!samePtr(pstring, pbuf.data)) {
            pfree(pstring);
          }
        }
      } else if (pformat === 1) {
        // binary mode
        const typreceive = [0];
        const typioparam = [0];
        let bufptr: StringInfoData = null;
        // Call the parameter type's binary input converter
        getTypeBinaryInputInfo(ptype, typreceive, typioparam);
        if (isNull) {
          bufptr = null;
        } else {
          bufptr = pbuf;
        }
        pval = OidReceiveFunctionCall(typreceive[0], bufptr, typioparam[0], -1);
        // Trouble if it didn't eat the whole buffer
        if (!isNull && pbuf.cursor !== pbuf.len) {
          throw ereport(21, $c, 1958, 'exec_bind_message')(errcode(50462850), errmsg("incorrect binary data format in bind parameter %d", paramno + 1));
        }
      } else {
        throw ereport(21, $c, 1965, 'exec_bind_message')(errcode(50856066), errmsg("unsupported format code: %d", pformat));
        pval = 0; // keep compiler quiet
      }
      // Restore message buffer contents
      if (!isNull) {
        pbuf.data.$put(plength, csave);
      }
      params.params[paramno].value = pval;
      params.params[paramno].isnull = isNull;
      // We mark the params as CONST.  This ensures that any custom plan
      // makes full use of the parameter values.
      params.params[paramno].pflags = PARAM_FLAG_CONST;
      params.params[paramno].ptype = ptype;
    }
    // Pop the per-parameter error callback
    set_error_context_stack(error_context_stack.previous);
    // Once all parameters have been received, prepare for printing them
    // in future errors, if configured to do so.  (This is saved in the
    // portal, so that they'll appear when the query is executed later.)
    if (log_parameter_max_length_on_error !== 0) {
      params.paramValuesStr = BuildParamLogString(params, knownTextValues, log_parameter_max_length_on_error);
    }
  } else {
    params = null;
  }
  // Done storing stuff in portal's context
  MemoryContextSwitchTo(oldContext);
  const params_data = new ParamsErrorCbData();
  // Set up another error callback so that all the parameters are logged if
  // we get an error during the rest of the BIND processing.
  params_data.portalName = portal.name;
  params_data.params = params;
  params_errcxt.previous = error_context_stack;
  params_errcxt.callback = ParamsErrorCallback;
  params_errcxt.arg = params_data;
  set_error_context_stack(params_errcxt);
  // Get the result format codes
  numRFormats = pq_getmsgint(input_message, 2) | 0;
  if (numRFormats > 0) {
    rformats = numbers(Int16Array, numRFormats);
    for (let i: number = 0; i < numRFormats; i++) {
      rformats[i] = toInt16(pq_getmsgint(input_message, 2));
    }
  }
  pq_getmsgend(input_message);
  // Obtain a plan from the CachedPlanSource.  Any cruft from (re)planning
  // will be generated in MessageContext.  The plan refcount will be
  // assigned to the Portal, so it will be released at portal destruction.
  cplan = GetCachedPlan(psrc, params, null, null);
  // Now we can define the portal.
  //
  // DO NOT put any code that could possibly throw an error between the
  // above GetCachedPlan call and here.
  PortalDefineQuery(portal, saved_stmt_name, query_string, psrc.commandTag, cplan.stmt_list, cplan);
  if (testing) {
    InjectionPointRun($("bind-portal-defined"), null);
  }
  // Portal is defined, set the plan ID based on its contents.
  for (let lc__state = { l: portal.stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plan: PlannedStmt = lc.ptr_value;
    if (plan.planId !== 0n) {
      pgstat_report_plan_id(plan.planId, false);
      break;
    }
  }
  // Done with the snapshot used for parameter I/O and parsing/planning
  if (snapshot_set) {
    PopActiveSnapshot();
  }
  // And we're ready to start portal execution.
  PortalStart(portal, params, 0, null);
  // Apply the result format requests to the portal.
  PortalSetResultFormat(portal, numRFormats, rformats);
  // Done binding; remove the parameters error callback.  Entries emitted
  // later determine independently whether to log the parameters or not.
  set_error_context_stack(error_context_stack.previous);
  // Send BindComplete.
  if (whereToSendOutput === DestRemote) {
    pq_putemptymessage(PqMsg_BindComplete);
  }
  const msec_str = newBytes(32);
  // Emit duration logging if appropriate.
  switch (check_log_duration(msec_str, false)) {
    case 1:
      ereport(15, $c, 2095, 'exec_bind_message')?.(errmsg("duration: %s ms", msec_str), errhidestmt(true));
      break;
    case 2:
      ereport(15, $c, 2100, 'exec_bind_message')?.(errmsg("duration: %s ms  bind %s%s%s: %s", msec_str, stmt_name.$m.i8[stmt_name.$o] ? stmt_name : $("<unnamed>"), portal_name.$m.i8[portal_name.$o] ? $("/") : $(""), portal_name.$m.i8[portal_name.$o] ? portal_name : $(""), psrc.query_string), errhidestmt(true), errdetail_params(params));
      break;
  }
  if (save_log_statement_stats) {
    ShowUsage($("BIND MESSAGE STATISTICS"));
  }
  debug_query_string = null;
}

/**
 * exec_execute_message
 *
 * Process an "Execute" message for a portal
 */
export function exec_execute_message(portal_name: Ptr, max_rows: number): void {
  let dest: CommandDest = 0;
  let receiver: DestReceiver = null;
  let portal: PortalData = null;
  let completed: boolean = false;
  let sourceText: Ptr = null;
  let prepStmtName: Ptr = null;
  let portalParams: ParamListInfoData = null;
  const save_log_statement_stats: boolean = log_statement_stats;
  let is_xact_command: boolean = false;
  let execute_is_fetch: boolean = false;
  let was_logged: boolean = false;
  let cmdtagname: Ptr = null;
  const cmdtaglen = [0];
  let lc: ListCell = null;
  // Adjust destination to tell printtup.c what to do
  dest = whereToSendOutput;
  if (dest === DestRemote) {
    dest = DestRemoteExecute;
  }
  portal = GetPortalByName(portal_name);
  if (portal === null) {
    throw ereport(21, $c, 2154, 'exec_execute_message')(errcode(259), errmsg("portal \"%s\" does not exist", portal_name));
  }
  // If the original query was a null string, just return
  // EmptyQueryResponse.
  if (portal.commandTag === CMDTAG_UNKNOWN) {
    NullCommand(dest);
    return;
  }
  // Does the portal contain a transaction command?
  is_xact_command = IsTransactionStmtList(portal.stmts);
  // We must copy the sourceText and prepStmtName into MessageContext in
  // case the portal is destroyed during finish_xact_command.  We do not
  // make a copy of the portalParams though, preferring to just not print
  // them in that case.
  sourceText = pstrdup(portal.sourceText);
  if (portal.prepStmtName) {
    prepStmtName = pstrdup(portal.prepStmtName);
  } else {
    prepStmtName = $("<unnamed>");
  }
  portalParams = portal.portalParams;
  // Report query to various monitoring facilities.
  debug_query_string = sourceText;
  pgstat_report_activity(STATE_RUNNING, sourceText);
  for (let lc__state = { l: portal.stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stmt: PlannedStmt = lc.ptr_value;
    if (stmt.queryId !== 0n) {
      pgstat_report_query_id(stmt.queryId, false);
      break;
    }
  }
  for (let lc__state = { l: portal.stmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stmt: PlannedStmt = lc.ptr_value;
    if (stmt.planId !== 0n) {
      pgstat_report_plan_id(stmt.planId, false);
      break;
    }
  }
  cmdtagname = GetCommandTagNameAndLen(portal.commandTag, cmdtaglen);
  set_ps_display_with_len(cmdtagname, cmdtaglen[0]);
  if (save_log_statement_stats) {
    ResetUsage();
  }
  BeginCommand(portal.commandTag, dest);
  // Create dest receiver in MessageContext (we don't want it in transaction
  // context, because that may get deleted if portal contains VACUUM).
  receiver = CreateDestReceiver(dest);
  if (dest === DestRemoteExecute) {
    SetRemoteDestReceiverParams(receiver, portal);
  }
  // Ensure we are in a transaction command (this should normally be the
  // case already due to prior BIND).
  start_xact_command();
  // If we re-issue an Execute protocol request against an existing portal,
  // then we are only fetching more rows rather than completely re-executing
  // the query from the start. atStart is never reset for a v3 portal, so we
  // are safe to use this check.
  execute_is_fetch = !portal.atStart;
  // Log immediately if dictated by log_statement
  if (check_log_statement(portal.stmts)) {
    ereport(15, $c, 2248, 'exec_execute_message')?.(errmsg("%s %s%s%s: %s", execute_is_fetch ? $("execute fetch from") : $("execute"), prepStmtName, portal_name.$m.i8[portal_name.$o] ? $("/") : $(""), portal_name.$m.i8[portal_name.$o] ? portal_name : $(""), sourceText), errhidestmt(true), errdetail_params(portalParams));
    was_logged = true;
  }
  // If we are in aborted transaction state, the only portals we can
  // actually run are those containing COMMIT or ROLLBACK commands.
  if (IsAbortedTransactionBlockState() && !IsTransactionExitStmtList(portal.stmts)) {
    throw ereport(21, $c, 2268, 'exec_execute_message')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
  }
  // Check for cancel signal before we start execution
  CHECK_FOR_INTERRUPTS();
  const params_data = new ParamsErrorCbData();
  // Okay to run the portal.  Set the error callback so that parameters are
  // logged.  The parameters must have been saved during the bind phase.
  params_data.portalName = portal.name;
  params_data.params = portalParams;
  const params_errcxt = new ErrorContextCallback();
  params_errcxt.previous = error_context_stack;
  params_errcxt.callback = ParamsErrorCallback;
  params_errcxt.arg = params_data;
  set_error_context_stack(params_errcxt);
  if (max_rows <= 0) {
    max_rows = 9223372036854775807;
  }
  const qc = new QueryCompletion();
  completed = PortalRun(portal, max_rows, true, receiver, receiver, qc);
  // always top level
  receiver.rDestroy(receiver);
  // Done executing; remove the params error callback
  set_error_context_stack(error_context_stack.previous);
  if (completed) {
    if (is_xact_command || (MyXactFlags >>> 0 & XACT_FLAGS_NEEDIMMEDIATECOMMIT) !== 0) {
      // If this was a transaction control statement, commit it.  We
      // will start a new xact command for the next command (if any).
      // Likewise if the statement required immediate commit.  Without
      // this provision, we wouldn't force commit until Sync is
      // received, which creates a hazard if the client tries to
      // pipeline immediate-commit statements.
      finish_xact_command();
      // These commands typically don't have any parameters, and even if
      // one did we couldn't print them now because the storage went
      // away during finish_xact_command.  So pretend there were none.
      portalParams = null;
    } else {
      // We need a CommandCounterIncrement after every query, except
      // those that start or end a transaction block.
      CommandCounterIncrement();
      // Set XACT_FLAGS_PIPELINING whenever we complete an Execute
      // message without immediately committing the transaction.
      set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_PIPELINING) >>> 0 | 0);
      // Disable statement timeout whenever we complete an Execute
      // message.  The next protocol message will start a fresh timeout.
      disable_statement_timeout();
    }
    // Send appropriate CommandComplete to client
    EndCommand(qc, dest, false);
  } else {
    // Portal run not complete, so send PortalSuspended
    if (whereToSendOutput === DestRemote) {
      pq_putemptymessage(PqMsg_PortalSuspended);
    }
    // Set XACT_FLAGS_PIPELINING whenever we suspend an Execute message,
    // too.
    set_MyXactFlags((MyXactFlags >>> 0 | XACT_FLAGS_PIPELINING) >>> 0 | 0);
  }
  const msec_str = newBytes(32);
  // Emit duration logging if appropriate.
  switch (check_log_duration(msec_str, was_logged)) {
    case 1:
      ereport(15, $c, 2366, 'exec_execute_message')?.(errmsg("duration: %s ms", msec_str), errhidestmt(true));
      break;
    case 2:
      ereport(15, $c, 2371, 'exec_execute_message')?.(errmsg("duration: %s ms  %s %s%s%s: %s", msec_str, execute_is_fetch ? $("execute fetch from") : $("execute"), prepStmtName, portal_name.$m.i8[portal_name.$o] ? $("/") : $(""), portal_name.$m.i8[portal_name.$o] ? portal_name : $(""), sourceText), errhidestmt(true), errdetail_params(portalParams));
      break;
  }
  if (save_log_statement_stats) {
    ShowUsage($("EXECUTE MESSAGE STATISTICS"));
  }
  debug_query_string = null;
}

/**
 * check_log_statement
 *   Determine whether command should be logged because of log_statement
 *
 * stmt_list can be either raw grammar output or a list of planned
 * statements
 */
export function check_log_statement(stmt_list: List): boolean {
  let stmt_item: ListCell = null;
  if (log_statement === LOGSTMT_NONE) {
    return false;
  }
  if (log_statement === LOGSTMT_ALL) {
    return true;
  }
  // Else we have to inspect the statement(s) to see whether to log
  for (let stmt_item__state = { l: stmt_list, i: 0 } as ForEachState; stmt_item__state.l !== null && stmt_item__state.i < stmt_item__state.l.length ? (stmt_item = ListCell.at(stmt_item__state.l.elements, stmt_item__state.i), 1) : (stmt_item = null, 0); stmt_item__state.i++) {
    const stmt: Node = stmt_item.ptr_value;
    if (GetCommandLogLevel(stmt) <= log_statement >>> 0) {
      return true;
    }
  }
  return false;
}

/**
 * check_log_duration
 *   Determine whether current command's duration should be logged
 *   We also check if this statement in this transaction must be logged
 *   (regardless of its duration).
 *
 * Returns:
 *   0 if no logging is needed
 *   1 if just the duration should be logged
 *   2 if duration and query details should be logged
 *
 * If logging is needed, the duration in msec is formatted into msec_str[],
 * which must be a 32-byte buffer.
 *
 * was_logged should be true if caller already logged query details (this
 * essentially prevents 2 from being returned).
 */
export function check_log_duration(msec_str: Ptr, was_logged: boolean): number {
  if (log_duration || log_min_duration_sample >= 0 || log_min_duration_statement >= 0 || xact_is_sampled) {
    const secs = [0];
    const usecs = [0];
    let msecs: number = 0;
    let exceeded_duration: boolean = false;
    let exceeded_sample_duration: boolean = false;
    let in_sample: boolean = false;
    TimestampDifference(GetCurrentStatementStartTimestamp(), GetCurrentTimestamp(), secs, usecs);
    msecs = Math.trunc(usecs[0] / 1000);
    // This odd-looking test for log_min_duration_* being exceeded is
    // designed to avoid integer overflow with very long durations: don't
    // compute secs * 1000 until we've verified it will fit in int.
    exceeded_duration = log_min_duration_statement === 0 || log_min_duration_statement > 0 && (secs[0] > Math.trunc(log_min_duration_statement / 1000) || secs[0] * 1000 + msecs >= log_min_duration_statement);
    exceeded_sample_duration = log_min_duration_sample === 0 || log_min_duration_sample > 0 && (secs[0] > Math.trunc(log_min_duration_sample / 1000) || secs[0] * 1000 + msecs >= log_min_duration_sample);
    // Do not log if log_statement_sample_rate = 0. Log a sample if
    // log_statement_sample_rate <= 1 and avoid unnecessary PRNG call if
    // log_statement_sample_rate = 1.
    if (exceeded_sample_duration) {
      in_sample = log_statement_sample_rate !== 0 && (log_statement_sample_rate === 1 || pg_prng_double(pg_global_prng_state) <= log_statement_sample_rate);
    }
    if (exceeded_duration || in_sample || log_duration || xact_is_sampled) {
      pg_snprintf(msec_str, 32, "%ld.%03d", secs[0] * 1000 + msecs, usecs[0] % 1000);
      if ((exceeded_duration || in_sample || xact_is_sampled) && !was_logged) {
        return 2;
      } else {
        return 1;
      }
    }
  }
  return 0;
}

/**
 * errdetail_execute
 *
 * Add an errdetail() line showing the query referenced by an EXECUTE, if any.
 * The argument is the raw parsetree list.
 */
export function errdetail_execute(raw_parsetree_list: List): number {
  let parsetree_item: ListCell = null;
  for (let parsetree_item__state = { l: raw_parsetree_list, i: 0 } as ForEachState; parsetree_item__state.l !== null && parsetree_item__state.i < parsetree_item__state.l.length ? (parsetree_item = ListCell.at(parsetree_item__state.l.elements, parsetree_item__state.i), 1) : (parsetree_item = null, 0); parsetree_item__state.i++) {
    const parsetree: RawStmt = parsetree_item.ptr_value;
    if (parsetree.stmt.type === T_ExecuteStmt) {
      const stmt: ExecuteStmt = parsetree.stmt as any as ExecuteStmt;
      let pstmt: PreparedStatement = null;
      pstmt = FetchPreparedStatement(stmt.name, false);
      if (pstmt) {
        errdetail("prepare: %s", pstmt.plansource.query_string);
        return 0;
      }
    }
  }
  return 0;
}

/**
 * errdetail_params
 *
 * Add an errdetail() line showing bind-parameter data, if available.
 * Note that this is only used for statement logging, so it is controlled
 * by log_parameter_max_length not log_parameter_max_length_on_error.
 */
export function errdetail_params(params: ParamListInfoData): number {
  if (params !== null && params.numParams > 0 && log_parameter_max_length !== 0) {
    let str: Ptr = null;
    str = BuildParamLogString(params, null, log_parameter_max_length);
    if (str !== null && str.$m.i8[str.$o] !== 0 /* \x0 */) {
      errdetail("Parameters: %s", str);
    }
  }
  return 0;
}

/**
 * errdetail_recovery_conflict
 *
 * Add an errdetail() line showing conflict source.
 */
export function errdetail_recovery_conflict(reason: RecoveryConflictReason): number {
  switch (reason) {
    case RECOVERY_CONFLICT_BUFFERPIN:
      errdetail("User was holding shared buffer pin for too long.");
      break;
    case RECOVERY_CONFLICT_LOCK:
      errdetail("User was holding a relation lock for too long.");
      break;
    case RECOVERY_CONFLICT_TABLESPACE:
      errdetail("User was or might have been using tablespace that must be dropped.");
      break;
    case RECOVERY_CONFLICT_SNAPSHOT:
      errdetail("User query might have needed to see row versions that must be removed.");
      break;
    case RECOVERY_CONFLICT_LOGICALSLOT:
      errdetail("User was using a logical replication slot that must be invalidated.");
      break;
    case RECOVERY_CONFLICT_STARTUP_DEADLOCK:
      errdetail("User transaction caused deadlock with recovery.");
      break;
    case RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK:
      errdetail("User transaction caused buffer deadlock with recovery.");
      break;
    case RECOVERY_CONFLICT_DATABASE:
      errdetail("User was connected to a database that must be dropped.");
      break;
  }
  return 0;
}

/**
 * bind_param_error_callback
 *
 * Error context callback used while parsing parameters in a Bind message
 */
export function bind_param_error_callback(arg: any): void {
  const data: BindParamCbData = arg;
  let quotedval: Ptr = null;
  if (data.paramno < 0) {
    return;
  }
  // If we have a textual value, quote it, and trim if necessary
  if (data.paramval) {
    const buf = new StringInfoData();
    initStringInfo(buf);
    appendStringInfoStringQuoted(buf, data.paramval, log_parameter_max_length_on_error);
    quotedval = buf.data;
  } else {
    quotedval = null;
  }
  if (data.portalName !== null && data.portalName.$i8(0) !== 0 /* \x0 */) {
    if (quotedval) {
      errcontext_msg("portal \"%s\" parameter $%d = %s", data.portalName, data.paramno + 1, quotedval);
    } else {
      errcontext_msg("portal \"%s\" parameter $%d", data.portalName, data.paramno + 1);
    }
  } else {
    if (quotedval) {
      errcontext_msg("unnamed portal parameter $%d = %s", data.paramno + 1, quotedval);
    } else {
      errcontext_msg("unnamed portal parameter $%d", data.paramno + 1);
    }
  }
  if (quotedval) {
    pfree(quotedval);
  }
}

/**
 * exec_describe_statement_message
 *
 * Process a "Describe" message for a prepared statement
 */
export function exec_describe_statement_message(stmt_name: Ptr): void {
  let psrc: CachedPlanSource = null;
  // Start up a transaction command. (Note that this will normally change
  // current memory context.) Nothing happens if we are already in one.
  start_xact_command();
  // Switch back to message context
  MemoryContextSwitchTo(MessageContext);
  // Find prepared statement
  if (stmt_name.$m.i8[stmt_name.$o] !== 0 /* \x0 */) {
    let pstmt: PreparedStatement = null;
    pstmt = FetchPreparedStatement(stmt_name, true);
    psrc = pstmt.plansource;
  } else {
    // special-case the unnamed statement
    psrc = unnamed_stmt_psrc;
    if (psrc === null) {
      throw ereport(21, $c, 2671, 'exec_describe_statement_message')(errcode(386), errmsg("unnamed prepared statement does not exist"));
    }
  }
  // Prepared statements shouldn't have changeable result descs
  // If we are in aborted transaction state, we can't run
  // SendRowDescriptionMessage(), because that needs catalog accesses.
  // Hence, refuse to Describe statements that return data.  (We shouldn't
  // just refuse all Describes, since that might break the ability of some
  // clients to issue COMMIT or ROLLBACK commands, if they use code that
  // blindly Describes whatever it does.)  We can Describe parameters
  // without doing anything dangerous, so we don't restrict that.
  if (IsAbortedTransactionBlockState() && psrc.resultDesc !== null) {
    throw ereport(21, $c, 2690, 'exec_describe_statement_message')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
  }
  if (whereToSendOutput !== DestRemote) {
    return; // can't actually do anything...
  }
  // First describe the parameters...
  pq_beginmessage_reuse(row_description_buf, PqMsg_ParameterDescription);
  pq_sendint16(row_description_buf, psrc.num_params & 0xffff);
  for (let i: number = 0; i < psrc.num_params; i++) {
    const ptype: Oid = psrc.param_types[i];
    pq_sendint32(row_description_buf, (ptype | 0) >>> 0);
  }
  pq_endmessage_reuse(row_description_buf);
  // Next send RowDescription or NoData to describe the result...
  if (psrc.resultDesc) {
    let tlist: List = null;
    // Get the plan's primary targetlist
    tlist = CachedPlanGetTargetList(psrc, null);
    SendRowDescriptionMessage(row_description_buf, psrc.resultDesc, tlist, null);
  } else {
    pq_putemptymessage(PqMsg_NoData);
  }
}

/**
 * exec_describe_portal_message
 *
 * Process a "Describe" message for a portal
 */
export function exec_describe_portal_message(portal_name: Ptr): void {
  let portal: PortalData = null;
  // Start up a transaction command. (Note that this will normally change
  // current memory context.) Nothing happens if we are already in one.
  start_xact_command();
  // Switch back to message context
  MemoryContextSwitchTo(MessageContext);
  portal = GetPortalByName(portal_name);
  if (portal === null) {
    throw ereport(21, $c, 2752, 'exec_describe_portal_message')(errcode(259), errmsg("portal \"%s\" does not exist", portal_name));
  }
  // If we are in aborted transaction state, we can't run
  // SendRowDescriptionMessage(), because that needs catalog accesses.
  // Hence, refuse to Describe portals that return data.  (We shouldn't just
  // refuse all Describes, since that might break the ability of some
  // clients to issue COMMIT or ROLLBACK commands, if they use code that
  // blindly Describes whatever it does.)
  if (IsAbortedTransactionBlockState() && portal.tupDesc !== null) {
    throw ereport(21, $c, 2766, 'exec_describe_portal_message')(errcode(33685826), errmsg("current transaction is aborted, commands ignored until end of transaction block"));
  }
  if (whereToSendOutput !== DestRemote) {
    return; // can't actually do anything...
  }
  if (portal.tupDesc) {
    SendRowDescriptionMessage(row_description_buf, portal.tupDesc, FetchPortalTargetList(portal), portal.formats);
  } else {
    pq_putemptymessage(PqMsg_NoData);
  }
}

/** Convenience routines for starting/committing a single command. */
export function start_xact_command(): void {
  if (!xact_started) {
    StartTransactionCommand();
    xact_started = true;
  } else if (MyXactFlags >>> 0 & XACT_FLAGS_PIPELINING) {
    // When the first Execute message is completed, following commands
    // will be done in an implicit transaction block created via
    // pipelining. The transaction state needs to be updated to an
    // implicit block if we're not already in a transaction block (like
    // one started by an explicit BEGIN).
    BeginImplicitTransactionBlock();
  }
  // Start statement timeout if necessary.  Note that this'll intentionally
  // not reset the clock on an already started timeout, to avoid the timing
  // overhead when start_xact_command() is invoked repeatedly, without an
  // interceding finish_xact_command() (e.g. parse/bind/execute).  If that's
  // not desired, the timeout has to be disabled explicitly.
  enable_statement_timeout();
  // Start timeout for checking if the client has gone away if necessary.
  if (client_connection_check_interval > 0 && IsUnderPostmaster && MyProcPort !== null && !get_timeout_active(CLIENT_CONNECTION_CHECK_TIMEOUT)) {
    enable_timeout_after(CLIENT_CONNECTION_CHECK_TIMEOUT, client_connection_check_interval);
  }
}

export function finish_xact_command(): void {
  // cancel active statement timeout after each command
  disable_statement_timeout();
  if (xact_started) {
    CommitTransactionCommand();
    xact_started = false;
  }
}

// Convenience routines for checking whether a statement is one of the
// ones that we allow in transaction-aborted state.

/** Test a bare parsetree */
export function IsTransactionExitStmt(parsetree: Node): boolean {
  if (parsetree !== null && parsetree.type === T_TransactionStmt) {
    const stmt: TransactionStmt = parsetree as any as TransactionStmt;
    if (stmt.kind === TRANS_STMT_COMMIT || stmt.kind === TRANS_STMT_PREPARE || stmt.kind === TRANS_STMT_ROLLBACK || stmt.kind === TRANS_STMT_ROLLBACK_TO) {
      return true;
    }
  }
  return false;
}

/** Test a list that contains PlannedStmt nodes */
export function IsTransactionExitStmtList(pstmts: List): boolean {
  if (list_length(pstmts) === 1) {
    const pstmt: PlannedStmt = list_nth_cell(pstmts, 0).ptr_value;
    if (pstmt.commandType === CMD_UTILITY && IsTransactionExitStmt(pstmt.utilityStmt)) {
      return true;
    }
  }
  return false;
}

/** Test a list that contains PlannedStmt nodes */
export function IsTransactionStmtList(pstmts: List): boolean {
  if (list_length(pstmts) === 1) {
    const pstmt: PlannedStmt = list_nth_cell(pstmts, 0).ptr_value;
    if (pstmt.commandType === CMD_UTILITY && pstmt.utilityStmt.type === T_TransactionStmt) {
      return true;
    }
  }
  return false;
}

/** Release any existing unnamed prepared statement */
export function drop_unnamed_stmt(): void {
  // paranoia to avoid a dangling pointer in case of error
  if (unnamed_stmt_psrc) {
    const psrc: CachedPlanSource = unnamed_stmt_psrc;
    unnamed_stmt_psrc = null;
    DropCachedPlan(psrc);
  }
}

// signal handler routines used in PostgresMain()

/**
 * quickdie() occurs when signaled SIGQUIT by the postmaster.
 *
 * Either some backend has bought the farm, or we've been told to shut down
 * "immediately"; so we need to stop what we're doing and exit.
 */
export function quickdie(postgres_signal_arg: number, pg_siginfo: pg_signal_info): never {
  sigaddset(BlockSig, SIGQUIT); // prevent nested calls
  sigprocmask(SIG_SETMASK, BlockSig, null);
  // Prevent interrupts while exiting; though we just blocked signals that
  // would queue new interrupts, one may have been pending.  We don't want a
  // quickdie() downgraded to a mere query cancel.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // If we're aborting out of client auth, don't risk trying to send
  // anything to the client; we will likely violate the protocol, not to
  // mention that we may have interrupted the guts of OpenSSL or some
  // authentication library.
  if (ClientAuthInProgress && whereToSendOutput === DestRemote) {
    whereToSendOutput = DestNone;
  }
  // Notify the client before exiting, to give a clue on what happened.
  //
  // It's dubious to call ereport() from a signal handler.  It is certainly
  // not async-signal safe.  But it seems better to try, than to disconnect
  // abruptly and leave the client wondering what happened.  It's remotely
  // possible that we crash or hang while trying to send the message, but
  // receiving a SIGQUIT is a sign that something has already gone badly
  // wrong, so there's not much to lose.  Assuming the postmaster is still
  // running, it will SIGKILL us soon if we get stuck for some reason.
  //
  // One thing we can do to make this a tad safer is to clear the error
  // context stack, so that context callbacks are not called.  That's a lot
  // less code that could be reached here, and the context info is unlikely
  // to be very relevant to a SIGQUIT report anyway.
  set_error_context_stack(null);
  // When responding to a postmaster-issued signal, we send the message only
  // to the client; sending to the server log just creates log spam, plus
  // it's more code that we need to hope will work in a signal handler.
  //
  // Ideally these should be ereport(FATAL), but then we'd not get control
  // back to force the correct type of process exit.
  switch (GetQuitSignalReason()) {
    case PMQUIT_NOT_SENT:
      // Hmm, SIGQUIT arrived out of the blue
      ereport(19, $c, 2982, 'quickdie')?.(errcode(16908741), errmsg("terminating connection because of unexpected SIGQUIT signal"));
      break;
    case PMQUIT_FOR_CRASH:
      // A crash-and-restart cycle is in progress
      ereport(20, $c, 2988, 'quickdie')?.(errcode(33685957), errmsg("terminating connection because of crash of another server process"), errdetail("The postmaster has commanded this server process to roll back the current transaction and exit, because another server process exited abnormally and possibly corrupted shared memory."), errhint("In a moment you should be able to reconnect to the database and repeat your command."));
      break;
    case PMQUIT_FOR_STOP:
      // Immediate-mode stop
      ereport(20, $c, 3000, 'quickdie')?.(errcode(16908741), errmsg("terminating connection due to immediate shutdown command"));
      break;
  }
  // We DO NOT want to run proc_exit() or atexit() callbacks -- we're here
  // because shared memory may be corrupted, so we don't want to try to
  // clean up our transaction.  Just nail the windows shut and get out of
  // town.  The callbacks wouldn't be safe to run from a signal handler,
  // anyway.
  //
  // Note we do _exit(2) not _exit(0).  This is to force the postmaster into
  // a system reset cycle if someone sends a manual SIGQUIT to a random
  // backend.  This is necessary precisely because we don't clean up our
  // shared memory state.  (The "dead man switch" mechanism in pmsignal.c
  // should ensure the postmaster sees this as a crash, too, but no harm in
  // being doubly sure.)
  _exit(2);
  throw new Error('unreachable');
}

/**
 * Shutdown signal from postmaster: abort transaction and exit
 * at soonest convenient time
 */
export function die(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  // Don't joggle the elbow of proc_exit
  if (!proc_exit_inprogress) {
    set_InterruptPending(1);
    set_ProcDiePending(1);
    // Record who sent the signal.  Will be 0 on platforms without
    // SA_SIGINFO, which is fine -- ProcessInterrupts() checks for that.
    // Only set on the first SIGTERM so we report the original sender.
    if (ProcDieSenderPid === 0) {
      set_ProcDieSenderPid(pg_siginfo.pid | 0);
      set_ProcDieSenderUid(pg_siginfo.uid | 0);
    }
  }
  // for the cumulative stats system
  set_pgStatSessionEndCause(DISCONNECT_KILLED);
  // If we're still here, waken anything waiting on the process latch
  SetLatch(MyLatch);
  // If we're in single user mode, we want to quit immediately - we can't
  // rely on latches as they wouldn't work when stdin/stdout is a file.
  // Rather ugly, but it's unlikely to be worthwhile to invest much more
  // effort just for the benefit of single user mode.
  if (DoingCommandRead && whereToSendOutput !== DestRemote) {
    ProcessInterrupts();
  }
}

/**
 * Query-cancel signal from postmaster: abort current transaction
 * at soonest convenient time
 */
export function StatementCancelHandler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  // Don't joggle the elbow of proc_exit
  if (!proc_exit_inprogress) {
    set_InterruptPending(1);
    set_QueryCancelPending(1);
  }
  // If we're still here, waken anything waiting on the process latch
  SetLatch(MyLatch);
}

/** signal handler for floating point exception */
export function FloatExceptionHandler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): never {
  // We're not returning, so no need to save errno
  throw ereport(21, $c, 3089, 'FloatExceptionHandler')(errcode(16908418), errmsg("floating-point exception"), errdetail("An invalid floating-point operation was signaled. This probably means an out-of-range result or an invalid operation, such as division by zero."));
}

/**
 * Tell the next CHECK_FOR_INTERRUPTS() to process recovery conflicts.  Runs
 * in a SIGUSR1 handler.
 */
export function HandleRecoveryConflictInterrupt(): void {
  if (pg_atomic_read_u32(MyProc.pendingRecoveryConflicts) !== 0) {
    set_InterruptPending(1);
  }
  // latch will be set by procsignal_sigusr1_handler
}

/** Check one individual conflict reason. */
export function ProcessRecoveryConflictInterrupt(reason: RecoveryConflictReason): void {
  switch (reason) {
    case RECOVERY_CONFLICT_STARTUP_DEADLOCK:
      // The startup process is waiting on a lock held by us, and has
      // requested us to check if it is a deadlock (i.e. the deadlock
      // timeout expired).
      //
      // If we aren't waiting for a lock we can never deadlock.
      if (GetAwaitedLock() === null) {
        return;
      }
      // Set the flag so that ProcSleep() will check for deadlocks.
      CheckDeadLockAlert();
      return;
    case RECOVERY_CONFLICT_BUFFERPIN_DEADLOCK:
      // The startup process is waiting on a buffer pin, and has
      // requested us to check if there is a deadlock involving the pin.
      //
      // If we're not waiting on a lock, there can be no deadlock.
      if (GetAwaitedLock() === null) {
        return;
      }
      // If we're not holding the buffer pin, also no deadlock. (The
      // startup process doesn't know who's holding the pin, and sends
      // this signal to *all* backends, so this is the common case.)
      if (!HoldingBufferPinThatDelaysRecovery()) {
        return;
      }
      // Otherwise, we probably have a deadlock.  Unfortunately the
      // normal deadlock detector doesn't know about buffer pins, so we
      // cannot perform comprehensively deadlock check.  Instead, we
      // just assume that it is a deadlock if the above two conditions
      // are met.  In principle this can lead to false positives, but
      // it's rare in practice because sessions in a hot standby server
      // rarely hold locks that can block other backends.
      report_recovery_conflict(reason);
      return;
    case RECOVERY_CONFLICT_BUFFERPIN:
      // Someone is holding a buffer pin that the startup process is
      // waiting for, and it got tired of waiting.  If that's us, error
      // out to release the pin.
      if (!HoldingBufferPinThatDelaysRecovery()) {
        return;
      }
      report_recovery_conflict(reason);
      return;
    case RECOVERY_CONFLICT_LOCK:
    case RECOVERY_CONFLICT_TABLESPACE:
    case RECOVERY_CONFLICT_SNAPSHOT:
      // If we aren't in a transaction any longer then ignore.
      if (!IsTransactionOrTransactionBlock()) {
        return;
      }
      report_recovery_conflict(reason);
      return;
    case RECOVERY_CONFLICT_LOGICALSLOT:
      report_recovery_conflict(reason);
      return;
    case RECOVERY_CONFLICT_DATABASE:
      // The database is being dropped; terminate the session
      report_recovery_conflict(reason);
      return;
  }
  throw elog(22, $c, 3200, 'ProcessRecoveryConflictInterrupt')("unrecognized conflict mode: %d", reason | 0);
}

/**
 * This transaction or session is conflicting with recovery and needs to be
 * killed.  Roll back the transaction, if that's sufficient, or terminate the
 * connection, or do nothing if we're already in an aborted state.
 */
export function report_recovery_conflict(reason: RecoveryConflictReason): void {
  let fatal: boolean = false;
  if (reason === RECOVERY_CONFLICT_DATABASE) {
    // note: no hint about reconnecting, and different errcode
    pgstat_report_recovery_conflict(reason | 0);
    throw ereport(22, $c, 3217, 'report_recovery_conflict')(errcode(67240389), errmsg("terminating connection due to conflict with recovery"), errdetail_recovery_conflict(reason));
  }
  if (reason === RECOVERY_CONFLICT_LOGICALSLOT) {
    // RECOVERY_CONFLICT_LOGICALSLOT is a special case that always throws
    // an ERROR (ie never promotes to FATAL), though it still has to
    // respect QueryCancelHoldoffCount, so it shares this code path.
    // Logical decoding slots are only acquired while performing logical
    // decoding.  During logical decoding no user controlled code is run.
    // During [sub]transaction abort, the slot is released.  Therefore
    // user controlled code cannot intercept an error before the
    // replication slot is released.
    fatal = false;
  } else {
    fatal = IsSubTransaction();
  }
  // If we're not in a subtransaction then we are OK to throw an ERROR to
  // resolve the conflict.
  //
  // XXX other times that we can throw just an ERROR *may* be
  // RECOVERY_CONFLICT_LOCK if no locks are held in parent transactions
  //
  // RECOVERY_CONFLICT_SNAPSHOT if no snapshots are held by parent
  // transactions and the transaction is not transaction-snapshot mode
  //
  // RECOVERY_CONFLICT_TABLESPACE if no temp files or cursors open in parent
  // transactions
  if (!fatal) {
    // If we already aborted then we no longer need to cancel.  We do this
    // here since we do not wish to ignore aborted subtransactions, which
    // must cause FATAL, currently.
    if (IsAbortedTransactionBlockState()) {
      return;
    }
    // If a recovery conflict happens while we are waiting for input from
    // the client, the client is presumably just sitting idle in a
    // transaction, preventing recovery from making progress.  We'll drop
    // through to the FATAL case below to dislodge it, in that case.
    if (!DoingCommandRead) {
      // Avoid losing sync in the FE/BE protocol.
      if (QueryCancelHoldoffCount !== 0) {
        // Re-arm and defer this interrupt until later.  See similar
        // code in ProcessInterrupts().
        pg_atomic_fetch_or_u32(MyProc.pendingRecoveryConflicts, 1 << reason >>> 0);
        set_InterruptPending(1);
        return;
      }
      // We are cleared to throw an ERROR.  Either it's the logical slot
      // case, or we have a top-level transaction that we can abort and
      // a conflict that isn't inherently non-retryable.
      LockErrorCleanup();
      pgstat_report_recovery_conflict(reason | 0);
      throw ereport(21, $c, 3291, 'report_recovery_conflict')(errcode(16777220), errmsg("canceling statement due to conflict with recovery"), errdetail_recovery_conflict(reason));
    }
  }
  // We couldn't resolve the conflict with ERROR, so terminate the whole
  // session.
  pgstat_report_recovery_conflict(reason | 0);
  throw ereport(22, $c, 3303, 'report_recovery_conflict')(errcode(16777220), errmsg("terminating connection due to conflict with recovery"), errdetail_recovery_conflict(reason), errhint("In a moment you should be able to reconnect to the database and repeat your command."));
}

/** Check each possible recovery conflict reason. */
export function ProcessRecoveryConflictInterrupts(): void {
  let pending: number = 0;
  // We don't need to worry about joggling the elbow of proc_exit, because
  // proc_exit_prepare() holds interrupts, so ProcessInterrupts() won't call
  // us.
  // Are any recovery conflict pending?
  pending = pg_atomic_read_membarrier_u32(MyProc.pendingRecoveryConflicts);
  if (pending === 0) {
    return;
  }
  // Check the conflicts one by one, clearing each flag only before
  // processing the particular conflict.  This ensures that if multiple
  // conflicts are pending, we come back here to process the remaining
  // conflicts, if an error is thrown during processing one of them.
  for (let reason: RecoveryConflictReason = 0; reason < NUM_RECOVERY_CONFLICT_REASONS; reason++) {
    if ((pending & 1 << reason >>> 0) >>> 0 !== 0) {
      // clear the flag
      pg_atomic_fetch_and_u32(MyProc.pendingRecoveryConflicts, ~(1 << reason) >>> 0);
      ProcessRecoveryConflictInterrupt(reason);
    }
  }
}

/**
 * ProcessInterrupts: out-of-line portion of CHECK_FOR_INTERRUPTS() macro
 *
 * If an interrupt condition is pending, and it's safe to service it,
 * then clear the flag and accept the interrupt.  Called only when
 * InterruptPending is true.
 *
 * Note: if INTERRUPTS_CAN_BE_PROCESSED() is true, then ProcessInterrupts
 * is guaranteed to clear the InterruptPending flag before returning.
 * (This is not the same as guaranteeing that it's still clear when we
 * return; another interrupt could have arrived.  But we promise that
 * any pre-existing one will have been serviced.)
 */
export function ProcessInterrupts(): void {
  // OK to accept any interrupts now?
  if (InterruptHoldoffCount !== 0 || CritSectionCount !== 0) {
    return;
  }
  set_InterruptPending(0);
  if (ProcDiePending) {
    const sender_pid: number = ProcDieSenderPid;
    const sender_uid: number = ProcDieSenderUid;
    set_ProcDiePending(0);
    set_ProcDieSenderPid(0);
    set_ProcDieSenderUid(0);
    set_QueryCancelPending(0); // ProcDie trumps QueryCancel
    LockErrorCleanup();
    // As in quickdie, don't risk sending to client during auth
    if (ClientAuthInProgress && whereToSendOutput === DestRemote) {
      whereToSendOutput = DestNone;
    }
    if (ClientAuthInProgress) {
      throw ereport(22, $c, 3387, 'ProcessInterrupts')(errcode(67371461), errmsg("canceling authentication due to timeout"));
    } else if (MyBackendType === B_AUTOVAC_WORKER) {
      throw ereport(22, $c, 3391, 'ProcessInterrupts')(errcode(16908741), errmsg("terminating autovacuum process due to administrator command"), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
    } else if (IsLogicalWorker()) {
      throw ereport(22, $c, 3396, 'ProcessInterrupts')(errcode(16908741), errmsg("terminating logical replication worker due to administrator command"), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
    } else if (IsLogicalLauncher()) {
      ereport(14, $c, 3402, 'ProcessInterrupts')?.(errmsg_internal("logical replication launcher shutting down"), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
      // The logical replication launcher can be stopped at any time.
      // Use exit status 1 so the background worker is restarted.
      proc_exit(1);
    } else if (MyBackendType === B_WAL_RECEIVER) {
      throw ereport(22, $c, 3413, 'ProcessInterrupts')(errcode(16908741), errmsg("terminating walreceiver process due to administrator command"), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
    } else if (MyBackendType === B_BG_WORKER) {
      throw ereport(22, $c, 3418, 'ProcessInterrupts')(errcode(16908741), errmsg("terminating background worker \"%s\" due to administrator command", MyBgworkerEntry.bgw_type), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
    } else if (MyBackendType === B_IO_WORKER) {
      ereport(14, $c, 3425, 'ProcessInterrupts')?.(errmsg_internal("io worker shutting down due to administrator command"), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
      proc_exit(0);
    } else {
      throw ereport(22, $c, 3432, 'ProcessInterrupts')(errcode(16908741), errmsg("terminating connection due to administrator command"), sender_pid === 0 ? 0 : errdetail_log("Signal sent by PID %d, UID %d.", sender_pid, sender_uid));
    }
  }
  if (CheckClientConnectionPending) {
    set_CheckClientConnectionPending(0);
    // Check for lost connection and re-arm, if still configured, but not
    // if we've arrived back at DoingCommandRead state.  We don't want to
    // wake up idle sessions, and they already know how to detect lost
    // connections.
    if (!DoingCommandRead && client_connection_check_interval > 0) {
      if (!pq_check_connection()) {
        set_ClientConnectionLost(1);
      } else {
        enable_timeout_after(CLIENT_CONNECTION_CHECK_TIMEOUT, client_connection_check_interval);
      }
    }
  }
  if (ClientConnectionLost) {
    set_QueryCancelPending(0); // lost connection trumps QueryCancel
    LockErrorCleanup();
    // don't send to client, we already know the connection to be dead.
    whereToSendOutput = DestNone;
    throw ereport(22, $c, 3464, 'ProcessInterrupts')(errcode(100663808), errmsg("connection to client lost"));
  }
  // Don't allow query cancel interrupts while reading input from the
  // client, because we might lose sync in the FE/BE protocol.  (Die
  // interrupts are OK, because we won't read any further messages from the
  // client in that case.)
  //
  // See similar logic in ProcessRecoveryConflictInterrupts().
  if (QueryCancelPending !== 0 && QueryCancelHoldoffCount !== 0) {
    // Re-arm InterruptPending so that we process the cancel request as
    // soon as we're done reading the message.  (XXX this is seriously
    // ugly: it complicates INTERRUPTS_CAN_BE_PROCESSED(), and it means we
    // can't use that macro directly as the initial test in this function,
    // meaning that this code also creates opportunities for other bugs to
    // appear.)
    set_InterruptPending(1);
  } else if (QueryCancelPending) {
    let lock_timeout_occurred: boolean = false;
    let stmt_timeout_occurred: boolean = false;
    set_QueryCancelPending(0);
    // If LOCK_TIMEOUT and STATEMENT_TIMEOUT indicators are both set, we
    // need to clear both, so always fetch both.
    lock_timeout_occurred = get_timeout_indicator(LOCK_TIMEOUT, true);
    stmt_timeout_occurred = get_timeout_indicator(STATEMENT_TIMEOUT, true);
    // If both were set, we want to report whichever timeout completed
    // earlier; this ensures consistent behavior if the machine is slow
    // enough that the second timeout triggers before we get here.  A tie
    // is arbitrarily broken in favor of reporting a lock timeout.
    if (lock_timeout_occurred && stmt_timeout_occurred && get_timeout_finish_time(STATEMENT_TIMEOUT) < get_timeout_finish_time(LOCK_TIMEOUT)) {
      lock_timeout_occurred = false; // report stmt timeout
    }
    if (lock_timeout_occurred) {
      LockErrorCleanup();
      throw ereport(21, $c, 3516, 'ProcessInterrupts')(errcode(50463045), errmsg("canceling statement due to lock timeout"));
    }
    if (stmt_timeout_occurred) {
      LockErrorCleanup();
      throw ereport(21, $c, 3523, 'ProcessInterrupts')(errcode(67371461), errmsg("canceling statement due to statement timeout"));
    }
    if (MyBackendType === B_AUTOVAC_WORKER) {
      LockErrorCleanup();
      throw ereport(21, $c, 3530, 'ProcessInterrupts')(errcode(67371461), errmsg("canceling autovacuum task"));
    }
    // If we are reading a command from the client, just ignore the cancel
    // request --- sending an extra error message won't accomplish
    // anything.  Otherwise, go ahead and throw the error.
    if (!DoingCommandRead) {
      LockErrorCleanup();
      throw ereport(21, $c, 3543, 'ProcessInterrupts')(errcode(67371461), errmsg("canceling statement due to user request"));
    }
  }
  if (pg_atomic_read_u32(MyProc.pendingRecoveryConflicts) !== 0) {
    ProcessRecoveryConflictInterrupts();
  }
  if (IdleInTransactionSessionTimeoutPending) {
    // If the GUC has been reset to zero, ignore the signal.  This is
    // important because the GUC update itself won't disable any pending
    // interrupt.  We need to unset the flag before the injection point,
    // otherwise we could loop in interrupts checking.
    set_IdleInTransactionSessionTimeoutPending(0);
    if (IdleInTransactionSessionTimeout > 0) {
      if (testing) {
        InjectionPointRun($("idle-in-transaction-session-timeout"), null);
      }
      throw ereport(22, $c, 3564, 'ProcessInterrupts')(errcode(50463042), errmsg("terminating connection due to idle-in-transaction timeout"));
    }
  }
  if (TransactionTimeoutPending) {
    // As above, ignore the signal if the GUC has been reset to zero.
    set_TransactionTimeoutPending(0);
    if (TransactionTimeout > 0) {
      if (testing) {
        InjectionPointRun($("transaction-timeout"), null);
      }
      throw ereport(22, $c, 3577, 'ProcessInterrupts')(errcode(67240258), errmsg("terminating connection due to transaction timeout"));
    }
  }
  if (IdleSessionTimeoutPending) {
    // As above, ignore the signal if the GUC has been reset to zero.
    set_IdleSessionTimeoutPending(0);
    if (IdleSessionTimeout > 0) {
      if (testing) {
        InjectionPointRun($("idle-session-timeout"), null);
      }
      throw ereport(22, $c, 3590, 'ProcessInterrupts')(errcode(84017605), errmsg("terminating connection due to idle-session timeout"));
    }
  }
  // If there are pending stats updates and we currently are truly idle
  // (matching the conditions in PostgresMain(), report stats now.
  if (IdleStatsUpdateTimeoutPending !== 0 && DoingCommandRead && !IsTransactionOrTransactionBlock()) {
    set_IdleStatsUpdateTimeoutPending(0);
    pgstat_report_stat(true);
  }
  if (ProcSignalBarrierPending) {
    ProcessProcSignalBarrier();
  }
  if (ParallelMessagePending) {
    ProcessParallelMessages();
  }
  if (LogMemoryContextPending) {
    ProcessLogMemoryContextInterrupt();
  }
  if (ParallelApplyMessagePending) {
    ProcessParallelApplyMessages();
  }
  if (SlotSyncShutdownPending) {
    ProcessSlotSyncMessage();
  }
  if (RepackMessagePending) {
    ProcessRepackMessages();
  }
}

/** GUC check_hook for client_connection_check_interval */
export function check_client_connection_check_interval(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  if (!WaitEventSetCanReportClosed() && newval[0] !== 0) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("\"client_connection_check_interval\" must be set to 0 on this platform."));
    return false;
  }
  return true;
}

/**
 * GUC check_hook for log_parser_stats, log_planner_stats, log_executor_stats
 *
 * This function and check_log_stats interact to prevent their variables from
 * being set in a disallowed combination.  This is a hack that doesn't really
 * work right; for example it might fail while applying pg_db_role_setting
 * values even though the final state would have been acceptable.  However,
 * since these variables are legacy settings with little production usage,
 * we tolerate that.
 */
export function check_stage_log_stats(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0] && log_statement_stats) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot enable parameter when \"log_statement_stats\" is true."));
    return false;
  }
  return true;
}

/** GUC check_hook for log_statement_stats */
export function check_log_stats(newval: Arr<boolean>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0] && (log_parser_stats || log_planner_stats || log_executor_stats)) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Cannot enable \"log_statement_stats\" when \"log_parser_stats\", \"log_planner_stats\", or \"log_executor_stats\" is true."));
    return false;
  }
  return true;
}

/** GUC assign hook for transaction_timeout */
export function assign_transaction_timeout(newval: number, extra: any): void {
  if (IsTransactionState()) {
    // If transaction_timeout GUC has changed within the transaction block
    // enable or disable the timer correspondingly.
    if (newval > 0 && !get_timeout_active(TRANSACTION_TIMEOUT)) {
      enable_timeout_after(TRANSACTION_TIMEOUT, newval);
    } else if (newval <= 0 && get_timeout_active(TRANSACTION_TIMEOUT)) {
      disable_timeout(TRANSACTION_TIMEOUT, false);
    }
  }
}

/** GUC check_hook for restrict_nonsystem_relation_kind */
export function check_restrict_nonsystem_relation_kind(newval: Arr<Ptr>, extra: Arr<any>, source: GucSource): boolean {
  let rawstring: Ptr = null;
  const elemlist = [null] as Arr<List>;
  let l: ListCell = null;
  let flags: number = 0;
  // Need a modifiable copy of string
  rawstring = pstrdup(newval[0]);
  if (!SplitIdentifierString(rawstring, 44 /* ',' */, elemlist)) {
    // syntax error in list
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("List syntax is invalid."));
    pfree(rawstring);
    list_free(elemlist[0]);
    return false;
  }
  for (let l__state = { l: elemlist[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const tok: Ptr = l.ptr_value;
    if (pg_strcasecmp(tok, $("view")) === 0) {
      flags |= RESTRICT_RELKIND_VIEW;
    } else if (pg_strcasecmp(tok, $("foreign-table")) === 0) {
      flags |= RESTRICT_RELKIND_FOREIGN_TABLE;
    } else {
      pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Unrecognized key word: \"%s\".", tok));
      pfree(rawstring);
      list_free(elemlist[0]);
      return false;
    }
  }
  pfree(rawstring);
  list_free(elemlist[0]);
  // Save the flags in *extra, for use by the assign function
  extra[0] = guc_malloc(LOG, 4);
  if (extra[0] === null) {
    return false;
  }
  asArr(extra[0], "i32")[0] = flags;
  return true;
}

/** GUC assign_hook for restrict_nonsystem_relation_kind */
export function assign_restrict_nonsystem_relation_kind(newval: Ptr, extra: any): void {
  const flags: Arr<number> = asArr(extra, "i32");
  restrict_nonsystem_relation_kind = flags[0];
}

/**
 * set_debug_options --- apply "-d N" command line option
 *
 * -d is not quite the same as setting log_min_messages because it enables
 * other output options.
 */
export function set_debug_options(debug_flag: number, context: GucContext, source: GucSource): void {
  if (debug_flag > 0) {
    const debugstr = newBytes(64);
    pg_sprintf(debugstr, "debug%d", debug_flag);
    SetConfigOption($("log_min_messages"), debugstr, context, source);
  } else {
    SetConfigOption($("log_min_messages"), $("notice"), context, source);
  }
  if (debug_flag >= 1 && context === PGC_POSTMASTER) {
    SetConfigOption($("log_connections"), $("all"), context, source);
    SetConfigOption($("log_disconnections"), $("true"), context, source);
  }
  if (debug_flag >= 2) {
    SetConfigOption($("log_statement"), $("all"), context, source);
  }
  if (debug_flag >= 3) {
    SetConfigOption($("debug_print_raw_parse"), $("true"), context, source);
    SetConfigOption($("debug_print_parse"), $("true"), context, source);
  }
  if (debug_flag >= 4) {
    SetConfigOption($("debug_print_plan"), $("true"), context, source);
  }
  if (debug_flag >= 5) {
    SetConfigOption($("debug_print_rewritten"), $("true"), context, source);
  }
}

export function set_plan_disabling_options(arg: Ptr, context: GucContext, source: GucSource): boolean {
  let tmp: Ptr = null;
  switch (arg.$m.i8[arg.$o]) {
    case 115 /* 's' */: // seqscan
      tmp = $("enable_seqscan");
      break;
    case 105 /* 'i' */: // indexscan
      tmp = $("enable_indexscan");
      break;
    case 111 /* 'o' */: // indexonlyscan
      tmp = $("enable_indexonlyscan");
      break;
    case 98 /* 'b' */: // bitmapscan
      tmp = $("enable_bitmapscan");
      break;
    case 116 /* 't' */: // tidscan
      tmp = $("enable_tidscan");
      break;
    case 110 /* 'n' */: // nestloop
      tmp = $("enable_nestloop");
      break;
    case 109 /* 'm' */: // mergejoin
      tmp = $("enable_mergejoin");
      break;
    case 104 /* 'h' */: // hashjoin
      tmp = $("enable_hashjoin");
      break;
  }
  if (tmp) {
    SetConfigOption(tmp, $("false"), context, source);
    return true;
  } else {
    return false;
  }
}

export function get_stats_option_name(arg: Ptr): Ptr {
  switch (arg.$m.i8[arg.$o]) {
    case 112 /* 'p' */:
      if (arg.$m.i8[arg.$o + 1] === 97 /* 'a' */) {
        // "parser"
        return $("log_parser_stats");
      } else if (arg.$m.i8[arg.$o + 1] === 108 /* 'l' */) {
        // "planner"
        return $("log_planner_stats");
      }
      break;
    case 101 /* 'e' */: // "executor"
      return $("log_executor_stats");
      break;
  }
  return null;
}

/**
 * process_postgres_switches
 *    Parse command line arguments for backends
 *
 * This is called twice, once for the "secure" options coming from the
 * postmaster or command line, and once for the "insecure" options coming
 * from the client's startup packet.  The latter have the same syntax but
 * may be restricted in what they can do.
 *
 * argv[0] is ignored in either case (it's assumed to be the program name).
 *
 * ctx is PGC_POSTMASTER for secure options, PGC_BACKEND for insecure options
 * coming from the client, or PGC_SU_BACKEND for insecure options coming from
 * a superuser client.
 *
 * If a database name is present in the command line arguments, it's
 * returned into *dbname (this is allowed only if *dbname is initially NULL).
 */
export function process_postgres_switches(argc: number, argv_in: Arr<Ptr>, ctx: GucContext, dbname: Arr<Ptr>): void {
  let argv$ = argv_in, argv = 0;
  const secure: boolean = ctx === PGC_POSTMASTER;
  let errs: number = 0;
  let gucsource: GucSource = 0;
  let flag: number = 0;
  if (secure) {
    gucsource = PGC_S_ARGV; // switches came from command line
    // Ignore the initial --single argument, if present
    if (argc > 1 && strcmp(argv$[argv + 1], $("--single")) === 0) {
      argv++;
      argc--;
    }
  } else {
    gucsource = PGC_S_CLIENT; // switches came from client
  }
  const optctx = new pg_getopt_ctx();
  // Parse command-line options.  CAUTION: keep this in sync with
  // postmaster/postmaster.c (the option sets should not conflict) and with
  // the common help() function in main/main.c.
  pg_getopt_start(optctx, argc, subArr(argv$, argv), $("B:bC:c:D:d:EeFf:h:ijk:lN:nOPp:r:S:sTt:v:W:-:"));
  // Turn this off because it's either printed to stderr and not the log
  // where we'd want it, or argv[0] is now "--single", which would make for
  // a weird error message.  We print our own error message below.
  optctx.opterr = 0;
  while ((flag = pg_getopt_next(optctx)) !== -1) {
    switch (flag) {
      case 66 /* 'B' */:
        SetConfigOption($("shared_buffers"), optctx.optarg, ctx, gucsource);
        break;
      case 98 /* 'b' */:
        // Undocumented flag used for binary upgrades
        if (secure) {
          set_IsBinaryUpgrade(true);
        }
        break;
      case 67 /* 'C' */:
        // ignored for consistency with the postmaster
        break;
      case 45 /* '-' */:
        // Error if the user misplaced a special must-be-first option
        // for dispatching to a subprogram.  parse_dispatch_option()
        // returns DISPATCH_POSTMASTER if it doesn't find a match, so
        // error for anything else.
        if (parse_dispatch_option(optctx.optarg) !== DISPATCH_POSTMASTER) {
          throw ereport(21, $c, 3945, 'process_postgres_switches')(errcode(16801924), errmsg("--%s must be first argument", optctx.optarg));
        }
      case 99 /* 'c' */:
        {
          const name = [null] as Arr<Ptr>;
          const value = [null] as Arr<Ptr>;
          ParseLongOption(optctx.optarg, name, value);
          if (value[0] === null) {
            if (flag === 45 /* '-' */) {
              throw ereport(21, $c, 3959, 'process_postgres_switches')(errcode(16801924), errmsg("--%s requires a value", optctx.optarg));
            } else {
              throw ereport(21, $c, 3964, 'process_postgres_switches')(errcode(16801924), errmsg("-c %s requires a value", optctx.optarg));
            }
          }
          SetConfigOption(name[0], value[0], ctx, gucsource);
          pfree(name[0]);
          pfree(value[0]);
          break;
        }
      case 68 /* 'D' */:
        if (secure) {
          userDoption = strdup(optctx.optarg);
        }
        break;
      case 100 /* 'd' */:
        set_debug_options(atoi(optctx.optarg), ctx, gucsource);
        break;
      case 69 /* 'E' */:
        if (secure) {
          EchoQuery = true;
        }
        break;
      case 101 /* 'e' */:
        SetConfigOption($("datestyle"), $("euro"), ctx, gucsource);
        break;
      case 70 /* 'F' */:
        SetConfigOption($("fsync"), $("false"), ctx, gucsource);
        break;
      case 102 /* 'f' */:
        if (!set_plan_disabling_options(optctx.optarg, ctx, gucsource)) {
          errs++;
        }
        break;
      case 104 /* 'h' */:
        SetConfigOption($("listen_addresses"), optctx.optarg, ctx, gucsource);
        break;
      case 105 /* 'i' */:
        SetConfigOption($("listen_addresses"), $("*"), ctx, gucsource);
        break;
      case 106 /* 'j' */:
        if (secure) {
          UseSemiNewlineNewline = true;
        }
        break;
      case 107 /* 'k' */:
        SetConfigOption($("unix_socket_directories"), optctx.optarg, ctx, gucsource);
        break;
      case 108 /* 'l' */:
        SetConfigOption($("ssl"), $("true"), ctx, gucsource);
        break;
      case 78 /* 'N' */:
        SetConfigOption($("max_connections"), optctx.optarg, ctx, gucsource);
        break;
      case 110 /* 'n' */:
        // ignored for consistency with postmaster
        break;
      case 79 /* 'O' */:
        SetConfigOption($("allow_system_table_mods"), $("true"), ctx, gucsource);
        break;
      case 80 /* 'P' */:
        SetConfigOption($("ignore_system_indexes"), $("true"), ctx, gucsource);
        break;
      case 112 /* 'p' */:
        SetConfigOption($("port"), optctx.optarg, ctx, gucsource);
        break;
      case 114 /* 'r' */:
        // send output (stdout and stderr) to the given file
        if (secure) {
          strlcpy(OutputFileName, optctx.optarg, MAXPGPATH);
        }
        break;
      case 83 /* 'S' */:
        SetConfigOption($("work_mem"), optctx.optarg, ctx, gucsource);
        break;
      case 115 /* 's' */:
        SetConfigOption($("log_statement_stats"), $("true"), ctx, gucsource);
        break;
      case 84 /* 'T' */:
        // ignored for consistency with the postmaster
        break;
      case 116 /* 't' */:
        {
          const tmp: Ptr = get_stats_option_name(optctx.optarg);
          if (tmp) {
            SetConfigOption(tmp, $("true"), ctx, gucsource);
          } else {
            errs++;
          }
          break;
        }
      case 118 /* 'v' */:
        // -v is no longer used in normal operation, since
        // FrontendProtocol is already set before we get here. We keep
        // the switch only for possible use in standalone operation,
        // in case we ever support using normal FE/BE protocol with a
        // standalone backend.
        if (secure) {
          set_FrontendProtocol(atoi(optctx.optarg) >>> 0);
        }
        break;
      case 87 /* 'W' */:
        SetConfigOption($("post_auth_delay"), optctx.optarg, ctx, gucsource);
        break;
      default:
        errs++;
        break;
    }
    if (errs) {
      break;
    }
  }
  // Optional database name should be there only if *dbname is NULL.
  if (errs === 0 && dbname !== null && dbname[0] === null && argc - optctx.optind >= 1) {
    dbname[0] = strdup(argv$[argv + optctx.optind++]);
  }
  if (errs !== 0 || argc !== optctx.optind) {
    if (errs) {
      optctx.optind--; // complain about the previous argument
    }
    // spell the error message a bit differently depending on context
    if (IsUnderPostmaster) {
      throw ereport(22, $c, 4111, 'process_postgres_switches')(errcode(16801924), errmsg("invalid command-line argument for server process: %s", argv$[argv + optctx.optind]), errhint("Try \"%s --help\" for more information.", progname));
    } else {
      throw ereport(22, $c, 4116, 'process_postgres_switches')(errcode(16801924), errmsg("%s: invalid command-line argument: %s", progname, argv$[argv + optctx.optind]), errhint("Try \"%s --help\" for more information.", progname));
    }
  }
}

/**
 * PostgresSingleUserMain
 *     Entry point for single user mode. argc/argv are the command line
 *     arguments to be used.
 *
 * Performs single user specific setup then calls PostgresMain() to actually
 * process queries. Single user mode specific setup should go here, rather
 * than PostgresMain() or InitPostgres() when reasonably possible.
 */
export function PostgresSingleUserMain(argc: number, argv: Arr<Ptr>, username: Ptr): never {
  const dbname = [null] as Arr<Ptr>;
  // Initialize startup process environment.
  InitStandaloneProcess(argv[0]);
  // Set default values for command-line options.
  InitializeGUCOptions();
  // Parse command-line options.
  process_postgres_switches(argc, argv, PGC_POSTMASTER, dbname);
  // Must have gotten a database name, or have a default (the username)
  if (dbname[0] === null) {
    dbname[0] = username;
    if (dbname[0] === null) {
      throw ereport(22, $c, 4160, 'PostgresSingleUserMain')(errcode(50856066), errmsg("%s: no database nor user name specified", progname));
    }
  }
  // Acquire configuration parameters
  if (!SelectConfigFiles(userDoption, progname)) {
    proc_exit(1);
  }
  // Validate we have been given a reasonable-looking DataDir and change
  // into it.
  checkDataDir();
  ChangeToDataDir();
  // Create lockfile for data directory.
  CreateDataDirLockFile(false);
  // read control file (error checking and contains config )
  LocalProcessControlFile(false);
  // Register the shared memory needs of all core subsystems.
  RegisterBuiltinShmemCallbacks();
  // process any libraries that should be preloaded at postmaster start
  process_shared_preload_libraries();
  // Initialize MaxBackends
  InitializeMaxBackends();
  // We don't need postmaster child slots in single-user mode, but
  // initialize them anyway to avoid having special handling.
  InitPostmasterChildSlots();
  // Initialize size of fast-path lock cache.
  InitializeFastPathLocks();
  // Also call any legacy shmem request hooks that might'be been installed
  // by preloaded libraries.
  //
  // Note: this must be done before ShmemCallRequestCallbacks(), because the
  // hooks may request LWLocks with RequestNamedLWLockTranche(), which in
  // turn affects the size of the LWLock array calculated in lwlock.c.
  process_shmem_requests();
  // Before computing the total size needed, give all subsystems, including
  // add-ins, a chance to chance to adjust their requested shmem sizes.
  ShmemCallRequestCallbacks();
  // Now that loadable modules have had their chance to request additional
  // shared memory, determine the value of any runtime-computed GUCs that
  // depend on the amount of shared memory required.
  InitializeShmemGUCs();
  // Now that modules have been loaded, we can process any custom resource
  // managers specified in the wal_consistency_checking GUC.
  InitializeWalConsistencyChecking();
  // Create shared memory etc.  (Nothing's really "shared" in single-user
  // mode, but we must have these data structures anyway.)
  CreateSharedMemoryAndSemaphores();
  // Estimate number of openable files.  This must happen after setting up
  // semaphores, because on some platforms semaphores count as open files.
  set_max_safe_fds();
  // Remember stand-alone backend startup time,roughly at the same point
  // during startup that postmaster does so.
  set_PgStartTime(GetCurrentTimestamp());
  // Create a per-backend PGPROC struct in shared memory. We must do this
  // before we can use LWLocks.
  InitProcess();
  if (embedded_start_hook) {
    embedded_start_hook();
  }
  // Now that sufficient infrastructure has been initialized, PostgresMain()
  // can do the rest.
  PostgresMain(dbname[0], username);
  throw new Error('unreachable');
}

/**
 * PostgresMain
 *    postgres main loop -- all backends, interactive or otherwise loop here
 *
 * dbname is the name of the database to connect to, username is the
 * PostgreSQL user name to be used for the session.
 *
 * NB: Single user mode specific setup should go to PostgresSingleUserMain()
 * if reasonably possible.
 */
export function PostgresMain(dbname: Ptr, username: Ptr): never {
  // Set up signal handlers.  (InitPostmasterChild or InitStandaloneProcess
  // has already set up BlockSig and made that the active signal mask.)
  //
  // Note that postmaster blocked all signals before forking child process,
  // so there is no race condition whereby we might receive a signal before
  // we have set up the handler.
  //
  // Also note: it's best not to use any signals that are SIG_IGNored in the
  // postmaster.  If such a signal arrives before we are able to change the
  // handler to non-SIG_IGN, it'll get dropped.  Instead, make a dummy
  // handler in the postmaster to reserve the signal. (Of course, this isn't
  // an issue for signals that are locally generated, such as SIGALRM and
  // SIGPIPE.)
  if (am_walsender) {
    WalSndSignals();
  } else {
    pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
    pqsignal_be(SIGINT, StatementCancelHandler); // cancel current query
    pqsignal_be(SIGTERM, die); // cancel current query and exit
    // In a postmaster child backend, replace SignalHandlerForCrashExit
    // with quickdie, so we can tell the client we're dying.
    //
    // In a standalone backend, SIGQUIT can be generated from the keyboard
    // easily, while SIGTERM cannot, so we make both signals do die()
    // rather than quickdie().
    if (IsUnderPostmaster) {
      pqsignal_be(SIGQUIT, quickdie); // hard crash time
    } else {
      pqsignal_be(SIGQUIT, die); // cancel current query and exit
    }
    InitializeTimeouts(); // establishes SIGALRM handler
    // Ignore failure to write to frontend. Note: if frontend closes
    // connection, we will notice it and exit cleanly when control next
    // returns to outer loop.  This seems safer than forcing exit in the
    // midst of output during who-knows-what operation...
    pqsignal_be(SIGPIPE, intPtr(1) as any as any);
    pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
    pqsignal_be(SIGUSR2, intPtr(1) as any as any);
    pqsignal_be(SIGFPE, FloatExceptionHandler);
    // Reset some signals that are accepted by postmaster but not by
    // backend
    pqsignal_be(SIGCHLD, null);
    // system() requires this on some
    // platforms
  }
  // Early initialization
  BaseInit();
  // We need to allow SIGINT, etc during the initial transaction
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // Generate a random cancel key, if this is a backend serving a
  // connection. InitPostgres() will advertise it in shared memory.
  if (whereToSendOutput === DestRemote) {
    let len: number = 0;
    len = MyProcPort === null || MyProcPort.proto >= 196610 ? MAX_CANCEL_KEY_LENGTH : 4;
    if (!pg_strong_random(MyCancelKey, len)) {
      throw ereport(21, $c, 4367, 'PostgresMain')(errcode(2600), errmsg("could not generate random cancel key"));
    }
    set_MyCancelKeyLength(len);
  }
  // General initialization.
  //
  // NOTE: if you are tempted to add code in this vicinity, consider putting
  // it inside InitPostgres() instead.  In particular, anything that
  // involves database access should be there, not here.
  //
  // Honor session_preload_libraries if not dealing with a WAL sender.
  InitPostgres(dbname, InvalidOid, username, InvalidOid, (!am_walsender ? INIT_PG_LOAD_SESSION_LIBS : 0) >>> 0, null);
  // database to connect to
  // role to connect as
  // no out_dbname
  // If the PostmasterContext is still around, recycle the space; we don't
  // need it anymore after InitPostgres completes.
  if (PostmasterContext) {
    MemoryContextDelete(PostmasterContext);
    set_PostmasterContext(null);
  }
  set_Mode(NormalProcessing);
  // Now all GUC states are fully set up.  Report them to client if
  // appropriate.
  BeginReportingGUCOptions();
  // Also set up handler to log session end; we have to wait till now to be
  // sure Log_disconnections has its final value.
  if (IsUnderPostmaster && Log_disconnections) {
    on_proc_exit(log_disconnections, 0);
  }
  pgstat_report_connect(MyDatabaseId);
  // Perform initialization specific to a WAL sender process.
  if (am_walsender) {
    InitWalSender();
  }
  // Send this backend's cancellation info to the frontend.
  if (whereToSendOutput === DestRemote) {
    const buf = new StringInfoData();
    pq_beginmessage(buf, PqMsg_BackendKeyData);
    pq_sendint32(buf, MyProcPid >>> 0);
    pq_sendbytes(buf, MyCancelKey, MyCancelKeyLength);
    pq_endmessage(buf);
    // Need not flush since ReadyForQuery will do it.
  }
  // Welcome banner for standalone case
  if (whereToSendOutput === DestDebug) {
    pg_printf("\nPostgreSQL stand-alone backend %s\n", "19.0");
  }
  // Create the memory context we will use in the main loop.
  //
  // MessageContext is reset once per iteration of the main loop, ie, upon
  // completion of processing of each command message from the client.
  set_MessageContext(AllocSetContextCreateInternal(TopMemoryContext, $("MessageContext"), 0, 8192, 8388608));
  // Create memory context and buffer used for RowDescription messages. As
  // SendRowDescriptionMessage(), via exec_describe_statement_message(), is
  // frequently executed for every single statement, we don't want to
  // allocate a separate buffer every time.
  row_description_context = AllocSetContextCreateInternal(TopMemoryContext, $("RowDescriptionContext"), 0, 8192, 8388608);
  MemoryContextSwitchTo(row_description_context);
  initStringInfo(row_description_buf);
  MemoryContextSwitchTo(TopMemoryContext);
  // Fire any defined login event triggers, if appropriate
  EventTriggerOnLogin();
  PostgresLoop(false);
  throw new Error('unreachable');
}

/**
 * The main loop. The embedded engine leaves it when it has nothing to read, and
 * calls it again, with again = true, when there is something.
 */
export function PostgresLoop(again: boolean): void {
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  // POSTGRES main processing loop begins here
  //
  // If an exception is encountered, processing resumes here so we abort the
  // current transaction and start a new one.
  //
  // You might wonder why this isn't coded as an infinite loop around a
  // PG_TRY construct.  The reason is that this is the bottom of the
  // exception stack, and so with PG_TRY there would be no exception handler
  // in force at all during the CATCH part.  By leaving the outermost setjmp
  // always active, we have at least some chance of recovering from an error
  // during error recovery.  (If we get into an infinite loop thereby, it
  // will soon be stopped by overflow of elog.c's internal state stack.)
  //
  // Note that we use sigsetjmp(..., 1), so that this function's signal mask
  // (to wit, UnBlockSig) will be restored when longjmp'ing to here.  This
  // is essential in case we longjmp'd out of a signal handler on a platform
  // where that leaves the signal blocked.  It's not redundant with the
  // unblock in AbortTransaction() because the latter is only called if we
  // were inside a transaction.
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        // NOTE: if you are tempted to add more code in this if-block,
        // consider the high probability that it should be in
        // AbortTransaction() instead.  The only stuff done directly here
        // should be stuff that is guaranteed to apply *only* for outer-level
        // error recovery, such as adjusting the FE/BE protocol status.
        // Since not using PG_TRY, must reset error stack by hand
        set_error_context_stack(null);
        // Prevent interrupts while cleaning up
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        // Forget any pending QueryCancel request, since we're returning to
        // the idle loop anyway, and cancel any active timeout requests.  (In
        // future we might want to allow some timeout requests to survive, but
        // at minimum it'd be necessary to do reschedule_timeouts(), in case
        // we got here because of a query cancel interrupting the SIGALRM
        // interrupt handler.)  Note in particular that we must clear the
        // statement and lock timeout indicators, to prevent any future plain
        // query cancels from being misreported as timeouts in case we're
        // forgetting a timeout cancel.
        disable_all_timeouts(false); // do first to avoid race condition
        set_QueryCancelPending(0);
        idle_in_transaction_timeout_enabled = false;
        idle_session_timeout_enabled = false;
        // Not reading from the client anymore.
        DoingCommandRead = false;
        // Make sure libpq is in a good state
        PqCommMethods.comm_reset();
        // Report the error to the client and/or server log
        EmitErrorReport();
        // If Valgrind noticed something during the erroneous query, print the
        // query string, assuming we have one.
        // Make sure debug_query_string gets reset before we possibly clobber
        // the storage it points at.
        debug_query_string = null;
        // Abort the current transaction in order to recover.
        AbortCurrentTransaction();
        if (am_walsender) {
          WalSndErrorCleanup();
        }
        PortalErrorCleanup();
        // We can't release replication slots inside AbortTransaction() as we
        // need to be able to start and abort transactions while having a slot
        // acquired. But we never need to hold them across top level errors,
        // so releasing here is fine. There also is a before_shmem_exit()
        // callback ensuring correct cleanup on FATAL errors.
        if (MyReplicationSlot !== null) {
          ReplicationSlotRelease();
        }
        // We also want to cleanup temporary slots on error.
        ReplicationSlotCleanup(false);
        jit_reset_after_error();
        // Now return to normal top-level context and clear ErrorContext for
        // next time.
        MemoryContextSwitchTo(MessageContext);
        FlushErrorState();
        // If we were handling an extended-query-protocol message, initiate
        // skip till next Sync.  This also causes us not to issue
        // ReadyForQuery (until we get Sync).
        if (doing_extended_query_message) {
          ignore_till_sync = true;
        }
        // We don't have a transaction command open anymore
        xact_started = false;
        // If an error occurred while we were reading a message from the
        // client, we have potentially lost track of where the previous
        // message ends and the next one begins.  Even though we have
        // otherwise recovered from the error, we cannot safely read any more
        // messages from the client, so there isn't much we can do with the
        // connection anymore.
        if (pq_is_reading_msg()) {
          throw ereport(22, $c, 4592, 'PostgresLoop')(errcode(16908800), errmsg("terminating connection because protocol synchronization was lost"));
        }
        // Now we can allow interrupts again
        set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      if (!ignore_till_sync && !again) {
        send_ready_for_query = true; // initially, or after error
      }
      again = false;
      // Non-error queries loop here.
      for (;;) {
        let firstchar: number = 0;
        // At top of loop, reset extended-query-message flag, so that any
        // errors encountered in "idle" state don't provoke skip.
        doing_extended_query_message = false;
        // For valgrind reporting purposes, the "current query" begins here.
        // Release storage left over from prior query cycle, and create a new
        // query input buffer in the cleared MessageContext.
        MemoryContextSwitchTo(MessageContext);
        MemoryContextReset(MessageContext);
        const input_message = new StringInfoData();
        initStringInfo(input_message);
        // Also consider releasing our catalog snapshot if any, so that it's
        // not preventing advance of global xmin while we wait for the client.
        InvalidateCatalogSnapshotConditionally();
        // (1) If we've reached idle state, tell the frontend we're ready for
        // a new query.
        //
        // Note: this includes fflush()'ing the last of the prior output.
        //
        // This is also a good time to flush out collected statistics to the
        // cumulative stats system, and to update the PS stats display.  We
        // avoid doing those every time through the message loop because it'd
        // slow down processing of batched messages, and because we don't want
        // to report uncommitted updates (that confuses autovacuum).  The
        // notification processor wants a call too, if we are not in a
        // transaction block.
        //
        // Also, if an idle timeout is enabled, start the timer for that.
        if (send_ready_for_query) {
          if (IsAbortedTransactionBlockState()) {
            set_ps_display($("idle in transaction (aborted)"));
            pgstat_report_activity(STATE_IDLEINTRANSACTION_ABORTED, null);
            // Start the idle-in-transaction timer
            if (IdleInTransactionSessionTimeout > 0 && (IdleInTransactionSessionTimeout < TransactionTimeout || TransactionTimeout === 0)) {
              idle_in_transaction_timeout_enabled = true;
              enable_timeout_after(IDLE_IN_TRANSACTION_SESSION_TIMEOUT, IdleInTransactionSessionTimeout);
            }
          } else if (IsTransactionOrTransactionBlock()) {
            set_ps_display($("idle in transaction"));
            pgstat_report_activity(STATE_IDLEINTRANSACTION, null);
            // Start the idle-in-transaction timer
            if (IdleInTransactionSessionTimeout > 0 && (IdleInTransactionSessionTimeout < TransactionTimeout || TransactionTimeout === 0)) {
              idle_in_transaction_timeout_enabled = true;
              enable_timeout_after(IDLE_IN_TRANSACTION_SESSION_TIMEOUT, IdleInTransactionSessionTimeout);
            }
          } else {
            let stats_timeout: number = 0;
            // Process incoming notifies (including self-notifies), if
            // any, and send relevant messages to the client.  Doing it
            // here helps ensure stable behavior in tests: if any notifies
            // were received during the just-finished transaction, they'll
            // be seen by the client before ReadyForQuery is.
            if (notifyInterruptPending) {
              ProcessNotifyInterrupt(false);
            }
            // Check if we need to report stats. If pgstat_report_stat()
            // decides it's too soon to flush out pending stats / lock
            // contention prevented reporting, it'll tell us when we
            // should try to report stats again (so that stats updates
            // aren't unduly delayed if the connection goes idle for a
            // long time). We only enable the timeout if we don't already
            // have a timeout in progress, because we don't disable the
            // timeout below. enable_timeout_after() needs to determine
            // the current timestamp, which can have a negative
            // performance impact. That's OK because pgstat_report_stat()
            // won't have us wake up sooner than a prior call.
            stats_timeout = pgstat_report_stat(false);
            if (stats_timeout > 0) {
              if (!get_timeout_active(IDLE_STATS_UPDATE_TIMEOUT)) {
                enable_timeout_after(IDLE_STATS_UPDATE_TIMEOUT, stats_timeout | 0);
              }
            } else {
              // all stats flushed, no need for the timeout
              if (get_timeout_active(IDLE_STATS_UPDATE_TIMEOUT)) {
                disable_timeout(IDLE_STATS_UPDATE_TIMEOUT, false);
              }
            }
            set_ps_display($("idle"));
            pgstat_report_activity(STATE_IDLE, null);
            // Start the idle-session timer
            if (IdleSessionTimeout > 0) {
              idle_session_timeout_enabled = true;
              enable_timeout_after(IDLE_SESSION_TIMEOUT, IdleSessionTimeout);
            }
          }
          // Report any recently-changed GUC options
          ReportChangedGUCOptions();
          // The first time this backend is ready for query, log the
          // durations of the different components of connection
          // establishment and setup.
          if (conn_timing.ready_for_use === TIMESTAMP_MINUS_INFINITY && (log_connections & LOG_CONNECTION_SETUP_DURATIONS) !== 0 && (MyBackendType === B_BACKEND || MyBackendType === B_WAL_SENDER)) {
            let total_duration: bigint = 0n;
            let fork_duration: bigint = 0n;
            let auth_duration: bigint = 0n;
            conn_timing.ready_for_use = GetCurrentTimestamp();
            total_duration = TimestampDifferenceMicroseconds(conn_timing.socket_create, conn_timing.ready_for_use);
            fork_duration = TimestampDifferenceMicroseconds(conn_timing.fork_start, conn_timing.fork_end);
            auth_duration = TimestampDifferenceMicroseconds(conn_timing.auth_start, conn_timing.auth_end);
            ereport(15, $c, 4770, 'PostgresLoop')?.(errmsg("connection ready: setup total=%.3f ms, fork=%.3f ms, authentication=%.3f ms", Number(total_duration) / 1000, Number(fork_duration) / 1000, Number(auth_duration) / 1000));
          }
          ReadyForQuery(whereToSendOutput);
          send_ready_for_query = false;
        }
        if (embedded_idle_hook) {
          embedded_idle_hook();
        }
        // (2) Allow asynchronous signals to be executed immediately if they
        // come in while we are waiting for client input. (This must be
        // conditional since we don't want, say, reads on behalf of COPY FROM
        // STDIN doing the same thing.)
        DoingCommandRead = true;
        // (3) read a command (loop blocks here)
        firstchar = ReadCommand(input_message);
        // (4) turn off the idle-in-transaction and idle-session timeouts if
        // active.  We do this before step (5) so that any last-moment timeout
        // is certain to be detected in step (5).
        //
        // At most one of these timeouts will be active, so there's no need to
        // worry about combining the timeout.c calls into one.
        if (idle_in_transaction_timeout_enabled) {
          disable_timeout(IDLE_IN_TRANSACTION_SESSION_TIMEOUT, false);
          idle_in_transaction_timeout_enabled = false;
        }
        if (idle_session_timeout_enabled) {
          disable_timeout(IDLE_SESSION_TIMEOUT, false);
          idle_session_timeout_enabled = false;
        }
        // (5) disable async signal conditions again.
        //
        // Query cancel is supposed to be a no-op when there is no query in
        // progress, so if a query cancel arrived while we were idle, just
        // reset QueryCancelPending. ProcessInterrupts() has that effect when
        // it's called when DoingCommandRead is set, so check for interrupts
        // before resetting DoingCommandRead.
        CHECK_FOR_INTERRUPTS();
        DoingCommandRead = false;
        // (6) check for any other interesting events that happened while we
        // slept.
        if (ConfigReloadPending) {
          set_ConfigReloadPending(0);
          ProcessConfigFile(PGC_SIGHUP);
        }
        // (7) process the command.  But ignore it if we're skipping till
        // Sync.
        if (ignore_till_sync && firstchar !== -1) {
          continue;
        }
        switch (firstchar) {
          case PqMsg_Query:
            {
              let query_string: Ptr = null;
              // Set statement_timestamp()
              SetCurrentStatementStartTimestamp();
              query_string = pq_getmsgstring(input_message);
              pq_getmsgend(input_message);
              if (am_walsender) {
                if (!exec_replication_command(query_string)) {
                  exec_simple_query(query_string);
                }
              } else {
                exec_simple_query(query_string);
              }
              send_ready_for_query = true;
            }
            break;
          case PqMsg_Parse:
            {
              let stmt_name: Ptr = null;
              let query_string: Ptr = null;
              let numParams: number = 0;
              let paramTypes: Arr<Oid> = null;
              forbidden_in_wal_sender(toInt8(firstchar));
              // Set statement_timestamp()
              SetCurrentStatementStartTimestamp();
              stmt_name = pq_getmsgstring(input_message);
              query_string = pq_getmsgstring(input_message);
              numParams = pq_getmsgint(input_message, 2) | 0;
              if (numParams > 0) {
                paramTypes = numbers(Uint32Array, numParams);
                for (let i: number = 0; i < numParams; i++) {
                  paramTypes[i] = pq_getmsgint(input_message, 4);
                }
              }
              pq_getmsgend(input_message);
              exec_parse_message(query_string, stmt_name, paramTypes, numParams);
            }
            break;
          case PqMsg_Bind:
            forbidden_in_wal_sender(toInt8(firstchar));
            // Set statement_timestamp()
            SetCurrentStatementStartTimestamp();
            // this message is complex enough that it seems best to put
            // the field extraction out-of-line
            exec_bind_message(input_message);
            // exec_bind_message does valgrind_report_error_query
            break;
          case PqMsg_Execute:
            {
              let portal_name: Ptr = null;
              let max_rows: number = 0;
              forbidden_in_wal_sender(toInt8(firstchar));
              // Set statement_timestamp()
              SetCurrentStatementStartTimestamp();
              portal_name = pq_getmsgstring(input_message);
              max_rows = pq_getmsgint(input_message, 4) | 0;
              pq_getmsgend(input_message);
              exec_execute_message(portal_name, max_rows);
              // exec_execute_message does valgrind_report_error_query
            }
            break;
          case PqMsg_FunctionCall:
            forbidden_in_wal_sender(toInt8(firstchar));
            // Set statement_timestamp()
            SetCurrentStatementStartTimestamp();
            // Report query to various monitoring facilities.
            pgstat_report_activity(STATE_FASTPATH, null);
            set_ps_display($("<FASTPATH>"));
            // start an xact for this function invocation
            start_xact_command();
            // Note: we may at this point be inside an aborted
            // transaction.  We can't throw error for that until we've
            // finished reading the function-call message, so
            // HandleFunctionRequest() must check for it after doing so.
            // Be careful not to do anything that assumes we're inside a
            // valid transaction here.
            // switch back to message context
            MemoryContextSwitchTo(MessageContext);
            HandleFunctionRequest(input_message);
            // commit the function-invocation transaction
            finish_xact_command();
            send_ready_for_query = true;
            break;
          case PqMsg_Close:
            {
              let close_type: number = 0;
              let close_target: Ptr = null;
              forbidden_in_wal_sender(toInt8(firstchar));
              close_type = pq_getmsgbyte(input_message);
              close_target = pq_getmsgstring(input_message);
              pq_getmsgend(input_message);
              switch (close_type) {
                case 83 /* 'S' */:
                  if (close_target.$m.i8[close_target.$o] !== 0 /* \x0 */) {
                    DropPreparedStatement(close_target, false);
                  } else {
                    // special-case the unnamed statement
                    drop_unnamed_stmt();
                  }
                  break;
                case 80 /* 'P' */:
                  {
                    let portal: PortalData = null;
                    portal = GetPortalByName(close_target);
                    if (portal !== null) {
                      PortalDrop(portal, false);
                    }
                  }
                  break;
                default:
                  throw ereport(21, $c, 5000, 'PostgresLoop')(errcode(16908800), errmsg("invalid CLOSE message subtype %d", close_type));
                  break;
              }
              if (whereToSendOutput === DestRemote) {
                pq_putemptymessage(PqMsg_CloseComplete);
              }
            }
            break;
          case PqMsg_Describe:
            {
              let describe_type: number = 0;
              let describe_target: Ptr = null;
              forbidden_in_wal_sender(toInt8(firstchar));
              // Set statement_timestamp() (needed for xact)
              SetCurrentStatementStartTimestamp();
              describe_type = pq_getmsgbyte(input_message);
              describe_target = pq_getmsgstring(input_message);
              pq_getmsgend(input_message);
              switch (describe_type) {
                case 83 /* 'S' */:
                  exec_describe_statement_message(describe_target);
                  break;
                case 80 /* 'P' */:
                  exec_describe_portal_message(describe_target);
                  break;
                default:
                  throw ereport(21, $c, 5037, 'PostgresLoop')(errcode(16908800), errmsg("invalid DESCRIBE message subtype %d", describe_type));
                  break;
              }
            }
            break;
          case PqMsg_Flush:
            pq_getmsgend(input_message);
            if (whereToSendOutput === DestRemote) {
              PqCommMethods.flush();
            }
            break;
          case PqMsg_Sync:
            pq_getmsgend(input_message);
            // If pipelining was used, we may be in an implicit
            // transaction block. Close it before calling
            // finish_xact_command.
            EndImplicitTransactionBlock();
            finish_xact_command();
            send_ready_for_query = true;
            break;
          // PqMsg_Terminate means that the frontend is closing down the
          // socket. EOF means unexpected loss of frontend connection.
          // Either way, perform normal shutdown.
          case -1:
            // for the cumulative statistics system
            set_pgStatSessionEndCause(DISCONNECT_CLIENT_EOF);
          case PqMsg_Terminate:
            // Reset whereToSendOutput to prevent ereport from attempting
            // to send any more messages to client.
            if (whereToSendOutput === DestRemote) {
              whereToSendOutput = DestNone;
            }
            // NOTE: if you are tempted to add more code here, DON'T!
            // Whatever you had in mind to do should be set up as an
            // on_proc_exit or on_shmem_exit callback, instead. Otherwise
            // it will fail to be called during other backend-shutdown
            // scenarios.
            proc_exit(0);
          case PqMsg_CopyData:
          case PqMsg_CopyDone:
          case PqMsg_CopyFail:
            // Accept but ignore these messages, per protocol spec; we
            // probably got here because a COPY failed, and the frontend
            // is still sending data.
            break;
          default:
            throw ereport(22, $c, 5110, 'PostgresLoop')(errcode(16908800), errmsg("invalid frontend message type %d", firstchar));
        }
      }
      return;
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
  // end of input-reading loop
}

/**
 * Throw an error if we're a WAL sender process.
 *
 * This is used to forbid anything else than simple query protocol messages
 * in a WAL sender process.  'firstchar' specifies what kind of a forbidden
 * message was received, and is used to construct the error message.
 */
export function forbidden_in_wal_sender(firstchar: number): void {
  if (am_walsender) {
    if (firstchar === PqMsg_FunctionCall) {
      throw ereport(21, $c, 5131, 'forbidden_in_wal_sender')(errcode(16908800), errmsg("fastpath function calls not supported in a replication connection"));
    } else {
      throw ereport(21, $c, 5135, 'forbidden_in_wal_sender')(errcode(16908800), errmsg("extended query protocol not supported in a replication connection"));
    }
  }
}

export const Save_r: rusage = new rusage();
export const Save_t: timeval = new timeval();

export function ResetUsage(): void {
  getrusage(RUSAGE_SELF, Save_r);
  gettimeofday(Save_t, null);
}

export function ShowUsage(title: Ptr): void {
  const r = new rusage();
  getrusage(RUSAGE_SELF, r);
  const elapse_t = new timeval();
  gettimeofday(elapse_t, null);
  const user = new timeval();
  user.$set(r);
  const sys = new timeval();
  sys.$set(r.ru_stime);
  if (elapse_t.tv_usec < Save_t.tv_usec) {
    elapse_t.tv_sec--;
    elapse_t.tv_usec += 1000000;
  }
  if (r.tv_usec < Save_r.tv_usec) {
    r.tv_sec--;
    r.tv_usec += 1000000;
  }
  if (r.ru_stime.tv_usec < Save_r.ru_stime.tv_usec) {
    r.ru_stime.tv_sec--;
    r.ru_stime.tv_usec += 1000000;
  }
  const str = new StringInfoData();
  // The only stats we don't show here are ixrss, idrss, isrss.  It takes
  // some work to interpret them, and most platforms don't fill them in.
  initStringInfo(str);
  appendStringInfoString(str, $("! system usage stats:\n"));
  appendStringInfo(str, "!\t%ld.%06ld s user, %ld.%06ld s system, %ld.%06ld s elapsed\n", r.tv_sec - Save_r.tv_sec, r.tv_usec - Save_r.tv_usec, r.ru_stime.tv_sec - Save_r.ru_stime.tv_sec, r.ru_stime.tv_usec - Save_r.ru_stime.tv_usec, elapse_t.tv_sec - Save_t.tv_sec, elapse_t.tv_usec - Save_t.tv_usec);
  appendStringInfo(str, "!\t[%ld.%06ld s user, %ld.%06ld s system total]\n", user.tv_sec, user.tv_usec, sys.tv_sec, sys.tv_usec);
  // The following rusage fields are not defined by POSIX, but they're
  // present on all current Unix-like systems so we use them without any
  // special checks.  Some of these could be provided in our Windows
  // emulation in src/port/win32getrusage.c with more work.
  appendStringInfo(str, "!\t%ld kB max resident size\n", r.ru_maxrss);
  // in kilobytes on most other platforms
  appendStringInfo(str, "!\t%ld/%ld [%ld/%ld] filesystem blocks in/out\n", r.ru_inblock - Save_r.ru_inblock, r.ru_oublock - Save_r.ru_oublock, r.ru_inblock, r.ru_oublock);
  // they only drink coffee at dec
  appendStringInfo(str, "!\t%ld/%ld [%ld/%ld] page faults/reclaims, %ld [%ld] swaps\n", r.ru_majflt - Save_r.ru_majflt, r.ru_minflt - Save_r.ru_minflt, r.ru_majflt, r.ru_minflt, r.ru_nswap - Save_r.ru_nswap, r.ru_nswap);
  appendStringInfo(str, "!\t%ld [%ld] signals rcvd, %ld/%ld [%ld/%ld] messages rcvd/sent\n", r.ru_nsignals - Save_r.ru_nsignals, r.ru_nsignals, r.ru_msgrcv - Save_r.ru_msgrcv, r.ru_msgsnd - Save_r.ru_msgsnd, r.ru_msgrcv, r.ru_msgsnd);
  appendStringInfo(str, "!\t%ld/%ld [%ld/%ld] voluntary/involuntary context switches\n", r.ru_nvcsw - Save_r.ru_nvcsw, r.ru_nivcsw - Save_r.ru_nivcsw, r.ru_nvcsw, r.ru_nivcsw);
  // !WIN32
  // remove trailing newline
  if (str.data.$i8(str.len - 1) === 10 /* \xa */) {
    str.data.$put(--str.len, 0 /* \x0 */);
  }
  ereport(15, $c, 5251, 'ShowUsage')?.(errmsg_internal("%s", title), errdetail_internal("%s", str.data));
  pfree(str.data);
}

/** on_proc_exit handler to log end of session */
export function log_disconnections(code: number, arg: Datum): void {
  const port: Port = MyProcPort;
  const secs = [0];
  const usecs = [0];
  let msecs: number = 0;
  let hours: number = 0;
  let minutes: number = 0;
  let seconds: number = 0;
  TimestampDifference(MyStartTimestamp, GetCurrentTimestamp(), secs, usecs);
  msecs = Math.trunc(usecs[0] / 1000);
  hours = Math.trunc(secs[0] / SECS_PER_HOUR) | 0;
  secs[0] = secs[0] % SECS_PER_HOUR;
  minutes = Math.trunc(secs[0] / SECS_PER_MINUTE) | 0;
  seconds = secs[0] % SECS_PER_MINUTE | 0;
  ereport(15, $c, 5282, 'log_disconnections')?.(errmsg("disconnection: session time: %d:%02d:%02d.%03d user=%s database=%s host=%s%s%s", hours, minutes, seconds, msecs, port.user_name, port.database_name, port.remote_host, port.remote_port.$i8(0) ? $(" port=") : $(""), port.remote_port));
}

/**
 * Start statement timeout timer, if enabled.
 *
 * If there's already a timeout running, don't restart the timer.  That
 * enables compromises between accuracy of timeouts and cost of starting a
 * timeout.
 */
export function enable_statement_timeout(): void {
  // must be within an xact
  if (StatementTimeout > 0 && (StatementTimeout < TransactionTimeout || TransactionTimeout === 0)) {
    if (!get_timeout_active(STATEMENT_TIMEOUT)) {
      enable_timeout_after(STATEMENT_TIMEOUT, StatementTimeout);
    }
  } else {
    if (get_timeout_active(STATEMENT_TIMEOUT)) {
      disable_timeout(STATEMENT_TIMEOUT, false);
    }
  }
}

/** Disable statement timeout, if active. */
export function disable_statement_timeout(): void {
  if (get_timeout_active(STATEMENT_TIMEOUT)) {
    disable_timeout(STATEMENT_TIMEOUT, false);
  }
}
