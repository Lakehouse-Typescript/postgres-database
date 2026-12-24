// walreceiver.c
//
// The WAL receiver process (walreceiver) is new as of Postgres 9.0. It
// is the process in the standby server that takes charge of receiving
// XLOG records from a primary server during streaming replication.
//
// When the startup process determines that it's time to start streaming,
// it instructs postmaster to start walreceiver. Walreceiver first connects
// to the primary server (it will be served by a walsender process
// in the primary server), and then keeps receiving XLOG records and
// writing them to the disk as long as the connection is alive. As XLOG
// records are received and flushed to disk, it updates the
// WalRcv->flushedUpto variable in shared memory, to inform the startup
// process of how far it can proceed with XLOG replay.
//
// A WAL receiver cannot directly load GUC parameters used when establishing
// its connection to the primary. Instead it relies on parameter values
// that are passed down by the startup process when streaming is requested.
// This applies, for example, to the replication slot and the connection
// string to be used for the connection with the primary.
//
// If the primary server ends streaming, but doesn't disconnect, walreceiver
// goes into "waiting" mode, and waits for the startup process to give new
// instructions. The startup process will treat that the same as
// disconnection, and will rescan the archive/pg_wal directory. But when the
// startup process wants to try streaming replication again, it will just
// nudge the existing walreceiver process that's waiting, instead of launching
// a new one.
//
// Normal termination is by SIGTERM, which instructs the walreceiver to
// ereport(FATAL). Emergency termination is by SIGQUIT; like any postmaster
// child process, the walreceiver will simply abort and exit on SIGQUIT. A
// close of the connection and a FATAL error are treated not as a crash but as
// normal operation.
//
// This file contains the server-facing parts of walreceiver. The libpq-
// specific parts are in the libpqwalreceiver module. It's loaded
// dynamically to avoid linking the server with libpq.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/replication/walreceiver.c
import { heap_form_tuple } from '../access/common/heaptuple.ts';
import { existsTimeLineHistory, writeTimeLineHistoryFile } from '../access/transam/timeline.ts';
import { ReadNextFullTransactionId } from '../access/transam/varsup.ts';
import { EnableHotStandby, GetSystemIdentifier, RecoveryInProgress, XLogArchiveMode, XLogFileInit, issue_xlog_fsync, track_wal_io_timing, wal_retrieve_retry_interval, wal_segment_size } from '../access/transam/xlog.ts';
import { XLogArchiveForceDone, XLogArchiveNotify } from '../access/transam/xlogarchive.ts';
import { GetXLogReplayRecPtr, HotStandbyActive, WakeupRecovery } from '../access/transam/xlogrecovery.ts';
import { WaitLSNWakeup } from '../access/transam/xlogwait.ts';
import { pq_getmsgbyte, pq_getmsgint64 } from '../libpq/pqformat.ts';
import { UnBlockSig } from '../libpq/pqsignal.ts';
import { AuxiliaryProcessMainCommon } from '../postmaster/auxprocess.ts';
import { ConfigReloadPending, SignalHandlerForConfigReload, set_ConfigReloadPending } from '../postmaster/interrupt.ts';
import { GetReplicationApplyDelay, GetReplicationTransferLatency, WalRcv } from './walreceiverfuncs.ts';
import { WalSndWakeup, max_wal_senders } from './walsender.ts';
import { on_shmem_exit, proc_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch, WaitLatchOrSocket } from '../storage/ipc/latch.ts';
import { GetReplicationHorizons } from '../storage/ipc/procarray.ts';
import { procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ConditionVariableBroadcast } from '../storage/lmgr/condition_variable.ts';
import { ProcGlobal } from '../storage/lmgr/proc.ts';
import { die } from '../tcop/postgres.ts';
import { pgstat_count_io_op_time, pgstat_prepare_io_time } from '../utils/activity/pgstat_io.ts';
import { pgstat_report_wal } from '../utils/activity/pgstat_wal.ts';
import { has_privs_of_role } from '../utils/adt/acl.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds, timestamptz_to_str } from '../utils/adt/timestamp.ts';
import { cstring_to_text } from '../utils/adt/varlena.ts';
import { errcode, errcode_for_file_access, errdetail, errmsg, errmsg_internal, message_level_is_interesting } from '../utils/error/elog.ts';
import { load_file } from '../utils/fmgr/dfmgr.ts';
import { get_call_result_type } from '../utils/fmgr/funcapi.ts';
import { MyLatch, MyProcNumber, MyProcPid } from '../utils/init/globals.ts';
import { GetUserId } from '../utils/init/miscinit.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { cluster_name } from '../utils/misc/guc_tables.ts';
import { update_process_title } from '../utils/misc/ps_status.ts';
import { pstrdup } from '../utils/mmgr/mcxt.ts';
import { initStringInfo, resetStringInfo } from '../../common/stringinfo.ts';
import { FullTransactionId, InvalidTransactionId } from '../../include/access/transam.ts';
import { ARCHIVE_MODE_ALWAYS } from '../../include/access/xlog.ts';
import { TLHistoryFileName, XLogFileName } from '../../include/access/xlog_internal.inline.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { WAIT_LSN_TYPE_STANDBY_FLUSH, WAIT_LSN_TYPE_STANDBY_WRITE } from '../../include/access/xlogwait.ts';
import { ROLE_PG_READ_ALL_STATS } from '../../include/catalog/pg_authid_d.ts';
import { TIMESTAMP_INFINITY } from '../../include/datatype/timestamp.ts';
import { TYPEFUNC_COMPOSITE } from '../../include/funcapi.ts';
import { HeapTupleGetDatum } from '../../include/funcapi.inline.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { initReadOnlyStringInfo } from '../../include/lib/stringinfo.inline.ts';
import { pq_sendbyte, pq_sendint32, pq_sendint64 } from '../../include/libpq/pqformat.inline.ts';
import { PqReplMsg_HotStandbyFeedback, PqReplMsg_Keepalive, PqReplMsg_StandbyStatusUpdate, PqReplMsg_WALData } from '../../include/libpq/protocol.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { IOCONTEXT_NORMAL, IOOBJECT_WAL, IOOP_WRITE } from '../../include/pgstat.ts';
import { PGINVALID_SOCKET } from '../../include/port.ts';
import { instr_time } from '../../include/portability/instr_time.ts';
import { MAXCONNINFO, WALRCV_CONNECTING, WALRCV_RESTARTING, WALRCV_STARTING, WALRCV_STOPPED, WALRCV_STOPPING, WALRCV_STREAMING, WALRCV_WAITING, WalRcvStreamOptions } from '../../include/replication/walreceiver.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_SOCKET_READABLE, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { ENOSPC, NI_MAXHOST, SIGALRM, SIGCHLD, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK } from '../../include/system.ts';
import { DEBUG2 } from '../../include/utils/elog.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { LSNGetDatum } from '../../include/utils/pg_lsn.inline.ts';
import { set_ps_display } from '../../include/utils/ps_status.inline.ts';
import { TimestampTzGetDatum } from '../../include/utils/timestamp.inline.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_WAL_RECEIVER_MAIN, WAIT_EVENT_WAL_RECEIVER_UPSTREAM_CATCHUP, WAIT_EVENT_WAL_RECEIVER_WAIT_START, WAIT_EVENT_WAL_WRITE } from '../../include/utils/wait_event_types.ts';
import { pg_atomic_read_u64, pg_atomic_write_membarrier_u64 } from '../../runtime/atomics.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, and64, asArr, elemAt, fillAs, intPtr, memOf, memset, newArray, newBytes, offOf, ptrTo, refAt, setPlain, shr64, subArr } from '../../runtime/c.ts';
import { DatumGetPointer, Int32GetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { close, pwrite } from '../../runtime/io.ts';
import { errno, set_errno, strcmp, strlcpy } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pg_memory_barrier, pqsignal_be, sigprocmask, spinOff, spinOn } from '../../runtime/process.ts';
import type { WalReceiverConn } from './libpqwalreceiver/libpqwalreceiver.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../include/access/xlogdefs.ts';
import type { TransactionId } from '../../include/c.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { pgsocket } from '../../include/port.ts';
import type { WalRcvData, WalRcvState, WalReceiverFunctionsType } from '../../include/replication/walreceiver.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';

export const NUM_WALRCV_WAKEUPS = 4;

/** Reasons to wake up and perform periodic tasks. */

export const WALRCV_WAKEUP_TERMINATE: number = 0;
export const WALRCV_WAKEUP_PING: number = 1;
export const WALRCV_WAKEUP_REPLY: number = 2;
export const WALRCV_WAKEUP_HSFEEDBACK: number = 3;

export type WalRcvWakeupReason = number;

/**
 * LogstreamResult indicates the byte positions that we have already
 * written/fsynced.
 */
export class Anon_walreceiver_c_112 extends Struct {
  /** last byte + 1 written out in the standby */
  Write: XLogRecPtr = 0;
  /** last byte + 1 flushed in the standby */
  Flush: XLogRecPtr = 0;
  $copy(s: any): void { this.Write = s.Write; this.Flush = s.Flush; }
  $clear(): void { this.Write = 0; this.Flush = 0; }
  static at(p: Anon_walreceiver_c_112, i: number): Anon_walreceiver_c_112 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["Write", 0, "un64", 0], ["Flush", 8, "un64", 0]];
}

/** For error reports. */
const $c = 'walreceiver.c';

// GUC variables.  (Other variables that affect walreceiver are in xlog.c
// because they're passed down from the startup process, for better
// synchronization.)
export let wal_receiver_status_interval: number = 0;
export function set_wal_receiver_status_interval(v: number): number { return (wal_receiver_status_interval = v); }

export let wal_receiver_timeout: number = 0;
export function set_wal_receiver_timeout_var(v: number): number { return (wal_receiver_timeout = v); }

export let hot_standby_feedback: boolean = false;
export function set_hot_standby_feedback(v: boolean): boolean { return (hot_standby_feedback = v); }

// libpqwalreceiver connection
export let wrconn: WalReceiverConn = null;
export function set_wrconn(v: WalReceiverConn): WalReceiverConn { return (wrconn = v); }

export let WalReceiverFunctions: WalReceiverFunctionsType = null;
export function set_WalReceiverFunctions(v: WalReceiverFunctionsType): WalReceiverFunctionsType { return (WalReceiverFunctions = v); }

// These variables are used similarly to openLogFile/SegNo,
// but for walreceiver to write the XLOG. recvFileTLI is the TimeLineID
// corresponding the filename of recvFile.
export let recvFile: number = -1;
export function set_recvFile(v: number): number { return (recvFile = v); }

export let recvFileTLI: TimeLineID = 0;
export function set_recvFileTLI(v: TimeLineID): TimeLineID { return (recvFileTLI = v); }

export let recvSegNo: XLogSegNo = 0;
export function set_recvSegNo(v: XLogSegNo): XLogSegNo { return (recvSegNo = v); }

// LogstreamResult indicates the byte positions that we have already
// written/fsynced.
// last byte + 1 written out in the standby
// last byte + 1 flushed in the standby
export const LogstreamResult: Anon_walreceiver_c_112 = new Anon_walreceiver_c_112();

// Reasons to wake up and perform periodic tasks.
// Wake up times for periodic tasks.
export const wakeup: Arr<TimestampTz> = new BigInt64Array(4);
export const reply_message: StringInfoData = new StringInfoData();

// Prototypes for private functions

/** Main entry point for walreceiver process */
export function WalReceiverMain(startup_data: any, startup_data_len: number): never {
  let tmp_conninfo: Ptr = null;
  let is_temp_slot: boolean = false;
  let temp_slot_created: boolean = false;
  const startpoint = [0];
  const startpointTLI = [0];
  const primaryTLI = [0];
  let first_stream: boolean = false;
  let upstream_catchup_logged: boolean = false;
  let upstream_catchup_deadline: TimestampTz = 0n;
  let walrcv: WalRcvData = null;
  let now: TimestampTz = 0n;
  const err = [null] as Arr<Ptr>;
  const sender_host = [null] as Arr<Ptr>;
  const sender_port = [0];
  let appname: Ptr = null;
  AuxiliaryProcessMainCommon();
  // WalRcv should be set up already (if we are a backend, we inherit this
  // by fork() or EXEC_BACKEND mechanism from the postmaster).
  walrcv = WalRcv;
  // Mark walreceiver as running in shared memory.
  //
  // Do this as early as possible, so that if we fail later on, we'll set
  // state to STOPPED. If we die before this, the startup process will keep
  // waiting for us to start up, until it times out.
  spinOn(walrcv.$m, walrcv.$o + 2228);
  switch (walrcv.walRcvState) {
    case WALRCV_STOPPING:
      // If we've already been requested to stop, don't start up.
      walrcv.walRcvState = WALRCV_STOPPED;
    case WALRCV_STOPPED:
      spinOff(walrcv.$m, walrcv.$o + 2228);
      ConditionVariableBroadcast(walrcv.walRcvStoppedCV);
      proc_exit(1);
      break;
    case WALRCV_STARTING:
      // The usual case
      break;
    case WALRCV_CONNECTING:
    case WALRCV_WAITING:
    case WALRCV_STREAMING:
    case WALRCV_RESTARTING:
    default:
      // Shouldn't happen
      spinOff(walrcv.$m, walrcv.$o + 2228);
      throw elog(24, $c, 219, 'WalReceiverMain')("walreceiver still running according to shared memory state");
  }
  // Advertise our PID so that the startup process can kill us
  walrcv.pid = MyProcPid;
  walrcv.walRcvState = WALRCV_CONNECTING;
  // Fetch information required to start streaming
  walrcv.ready_to_display = false;
  const conninfo = newBytes(1024);
  strlcpy(conninfo, walrcv.conninfo, MAXCONNINFO);
  const slotname = newBytes(64);
  strlcpy(slotname, walrcv.slotname, NAMEDATALEN);
  is_temp_slot = walrcv.is_temp_slot;
  startpoint[0] = walrcv.receiveStart;
  startpointTLI[0] = walrcv.receiveStartTLI;
  // At most one of is_temp_slot and slotname can be set; otherwise,
  // RequestXLogStreaming messed up.
  // Initialise to a sanish value
  now = GetCurrentTimestamp();
  walrcv.lastMsgSendTime = walrcv.lastMsgReceiptTime = walrcv.latestWalEndTime = now;
  // Report our proc number so that others can wake us up
  walrcv.procno = MyProcNumber;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  // Arrange to clean up at walreceiver exit
  on_shmem_exit(WalRcvDie, startpointTLI ?? 0);
  // Properly accept or ignore signals the postmaster might send us
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  // set flag to read config
  // file
  pqsignal_be(SIGINT, intPtr(1) as any as any);
  pqsignal_be(SIGTERM, die); // request shutdown
  // SIGQUIT handler was already set up by InitPostmasterChild
  pqsignal_be(SIGALRM, intPtr(1) as any as any);
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  pqsignal_be(SIGUSR2, intPtr(1) as any as any);
  // Reset some signals that are accepted by postmaster but not here
  pqsignal_be(SIGCHLD, null);
  // Load the libpq-specific functions
  load_file($("libpqwalreceiver"), false);
  if (WalReceiverFunctions === null) {
    throw elog(21, $c, 269, 'WalReceiverMain')("libpqwalreceiver didn't initialize correctly");
  }
  // Unblock signals (they were blocked when the postmaster forked us)
  sigprocmask(SIG_SETMASK, UnBlockSig, null);
  // Switch the WAL receiver state as ready for display before doing a
  // connection attempt, so as its connecting state is visible before
  // attempting to contact the primary server.  Note that this resets the
  // original conninfo, sender_port and sender_host, for security.  These
  // fields are filled once the connection is fully established.
  spinOn(walrcv.$m, walrcv.$o + 2228);
  memset(walrcv.conninfo, 0, MAXCONNINFO);
  memset(walrcv.sender_host, 0, NI_MAXHOST);
  walrcv.sender_port = 0;
  walrcv.ready_to_display = true;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  // Establish the connection to the primary for XLOG streaming
  appname = cluster_name.$m.i8[cluster_name.$o] ? cluster_name : $("walreceiver");
  wrconn = WalReceiverFunctions.walrcv_connect(conninfo, true, false, false, appname, err);
  if (wrconn === null) {
    throw ereport(21, $c, 292, 'WalReceiverMain')(errcode(100663808), errmsg("streaming replication receiver \"%s\" could not connect to the primary server: %s", appname, err[0]));
  }
  // Save user-visible connection string, now that the connection has been
  // achieved.
  tmp_conninfo = WalReceiverFunctions.walrcv_get_conninfo(wrconn);
  WalReceiverFunctions.walrcv_get_senderinfo(wrconn, sender_host, sender_port);
  spinOn(walrcv.$m, walrcv.$o + 2228);
  if (tmp_conninfo) {
    strlcpy(walrcv.conninfo, tmp_conninfo, MAXCONNINFO);
  }
  if (sender_host[0]) {
    strlcpy(walrcv.sender_host, sender_host[0], NI_MAXHOST);
  }
  walrcv.sender_port = sender_port[0];
  spinOff(walrcv.$m, walrcv.$o + 2228);
  if (tmp_conninfo) {
    pfree(tmp_conninfo);
  }
  if (sender_host[0]) {
    pfree(sender_host[0]);
  }
  // Initialize buffers for processing messages
  initStringInfo(reply_message);
  first_stream = true;
  for (;;) {
    let primary_sysid: Ptr = null;
    const primaryFlushPtr = [0];
    // Check that we're connected to a valid server using the
    // IDENTIFY_SYSTEM replication command.
    primary_sysid = WalReceiverFunctions.walrcv_identify_system(wrconn, primaryTLI, primaryFlushPtr);
    const standby_sysid = newBytes(32);
    pg_snprintf(standby_sysid, 32, "%lu", GetSystemIdentifier());
    if (strcmp(primary_sysid, standby_sysid) !== 0) {
      throw ereport(21, $c, 339, 'WalReceiverMain')(errcode(325), errmsg("database system identifier differs between the primary and standby"), errdetail("The primary's identifier is %s, the standby's identifier is %s.", primary_sysid, standby_sysid));
    }
    pfree(primary_sysid);
    // Confirm that the current timeline of the primary is the same or
    // ahead of ours.
    if (primaryTLI[0] < startpointTLI[0]) {
      throw ereport(21, $c, 352, 'WalReceiverMain')(errcode(325), errmsg("highest timeline %u of the primary is behind recovery timeline %u", primaryTLI[0], startpointTLI[0]));
    }
    // If our requested startpoint is ahead of the upstream server's
    // current WAL flush position, we cannot start streaming yet.  (We say
    // "upstream" here and not "primary" because this condition can only
    // happen on a cascading standby.)  This can happen when such a
    // cascading standby has advanced past the upstream via archive
    // recovery but the intermediate standby has not caught up with that
    // yet.  In this case, wait for the upstream to catch up before
    // attempting START_REPLICATION, because that would fail with
    // "requested starting point is ahead of the WAL flush position".
    //
    // We only perform this check when we're on the same timeline as the
    // primary; when timelines differ, let START_REPLICATION handle the
    // timeline negotiation.
    //
    // We also only wait if the gap is within one WAL segment.  This is
    // the expected case because archive recovery processes whole segment
    // files: the cascade's next read position lands at the start of the
    // following segment while the upstream's flush position is still
    // inside the just-replayed one, producing at most a sub-segment gap.
    // A larger gap means the upstream is genuinely behind, so we let
    // START_REPLICATION fail normally and allow the startup process to
    // fall back to other WAL sources.
    //
    // Honor wal_receiver_timeout so the walreceiver doesn't wait
    // indefinitely: if the upstream hasn't caught up within the timeout,
    // exit and let the startup process retry normally.
    if (startpointTLI[0] === primaryTLI[0] && startpoint[0] > primaryFlushPtr[0] && startpoint[0] - primaryFlushPtr[0] <= wal_segment_size) {
      // Set deadline on first iteration
      if (!upstream_catchup_logged && wal_receiver_timeout > 0) {
        upstream_catchup_deadline = BigInt.asIntN(64, GetCurrentTimestamp() + BigInt.asIntN(64, BigInt(wal_receiver_timeout) * 1000n));
      }
      ereport(upstream_catchup_logged ? 14 : 15, $c, 395, 'WalReceiverMain')?.(errmsg("walreceiver requested start point %X/%08X on timeline %u is ahead of the upstream server's flush position %X/%08X, waiting", shr64(startpoint[0], 32) >>> 0, startpoint[0] >>> 0, startpointTLI[0], shr64(primaryFlushPtr[0], 32) >>> 0, primaryFlushPtr[0] >>> 0));
      upstream_catchup_logged = true;
      WaitLatch(MyLatch, WL_EXIT_ON_PM_DEATH | WL_TIMEOUT | WL_LATCH_SET, wal_retrieve_retry_interval, WAIT_EVENT_WAL_RECEIVER_UPSTREAM_CATCHUP);
      ResetLatch(MyLatch);
      if (upstream_catchup_deadline > 0n && GetCurrentTimestamp() >= upstream_catchup_deadline) {
        throw ereport(21, $c, 409, 'WalReceiverMain')(errcode(100663808), errmsg("terminating walreceiver due to timeout while waiting for upstream to catch up"));
      }
      CHECK_FOR_INTERRUPTS();
      continue;
    } else {
      upstream_catchup_logged = false;
      upstream_catchup_deadline = 0n;
    }
    // Get any missing history files. We do this always, even when we're
    // not interested in that timeline, so that if we're promoted to
    // become the primary later on, we don't select the same timeline that
    // was already used in the current primary. This isn't bullet-proof -
    // you'll need some external software to manage your cluster if you
    // need to ensure that a unique timeline id is chosen in every case,
    // but let's avoid the confusion of timeline id collisions where we
    // can.
    WalRcvFetchTimeLineHistoryFiles(startpointTLI[0], primaryTLI[0]);
    // Create a temporary replication slot if requested.  This only needs
    // to be done for the first streaming attempt on this connection
    // because the slot remains available while this connection is reused
    // for later streaming attempts.  Update the slot name in shared
    // memory each time because RequestXLogStreaming() clears it when
    // restarting streaming.
    if (is_temp_slot) {
      if (!temp_slot_created) {
        pg_snprintf(slotname, 64, "pg_walreceiver_%lld", WalReceiverFunctions.walrcv_get_backend_pid(wrconn));
        WalReceiverFunctions.walrcv_create_slot(wrconn, slotname, true, false, false, 0, null);
        temp_slot_created = true;
      }
      spinOn(walrcv.$m, walrcv.$o + 2228);
      strlcpy(walrcv.slotname, slotname, NAMEDATALEN);
      spinOff(walrcv.$m, walrcv.$o + 2228);
    }
    const options = new WalRcvStreamOptions();
    // Start streaming.
    //
    // We'll try to start at the requested starting point and timeline,
    // even if it's different from the server's latest timeline. In case
    // we've already reached the end of the old timeline, the server will
    // finish the streaming immediately, and we will go back to await
    // orders from the startup process. If recovery_target_timeline is
    // 'latest', the startup process will scan pg_wal and find the new
    // history file, bump recovery target timeline, and ask us to restart
    // on the new timeline.
    options.logical = false;
    options.startpoint = startpoint[0];
    options.slotname = slotname.$m.i8[slotname.$o] !== 0 /* \x0 */ ? slotname : null;
    options.proto.physical.startpointTLI = startpointTLI[0];
    if (WalReceiverFunctions.walrcv_startstreaming(wrconn, options)) {
      if (first_stream) {
        ereport(15, $c, 479, 'WalReceiverMain')?.(errmsg("started streaming WAL from primary at %X/%08X on timeline %u", shr64(startpoint[0], 32) >>> 0, startpoint[0] >>> 0, startpointTLI[0]));
      } else {
        ereport(15, $c, 483, 'WalReceiverMain')?.(errmsg("restarted WAL streaming at %X/%08X on timeline %u", shr64(startpoint[0], 32) >>> 0, startpoint[0] >>> 0, startpointTLI[0]));
      }
      first_stream = false;
      // Switch to STREAMING after a successful connection if current
      // state is CONNECTING.  This switch happens after an initial
      // startup, or after a restart as determined by
      // WalRcvWaitForStartPosition().
      spinOn(walrcv.$m, walrcv.$o + 2228);
      if (walrcv.walRcvState === WALRCV_CONNECTING) {
        walrcv.walRcvState = WALRCV_STREAMING;
      }
      spinOff(walrcv.$m, walrcv.$o + 2228);
      // Initialize LogstreamResult for processing messages
      LogstreamResult.Write = LogstreamResult.Flush = GetXLogReplayRecPtr(null);
      // Initialize nap wakeup times.
      now = GetCurrentTimestamp();
      for (let i: number = 0; i < NUM_WALRCV_WAKEUPS; ++i) {
        WalRcvComputeNextWakeup(i >>> 0, now);
      }
      // Send initial reply/feedback messages.
      XLogWalRcvSendReply(true, false, false);
      XLogWalRcvSendHSFeedback(true);
      // Loop until end-of-streaming or error
      for (;;) {
        const buf = [null] as Arr<Ptr>;
        let len: number = 0;
        let endofwal: boolean = false;
        const wait_fd = [PGINVALID_SOCKET];
        let rc: number = 0;
        let nextWakeup: TimestampTz = 0n;
        let nap: number = 0;
        // Exit walreceiver if we're not in recovery. This should not
        // happen, but cross-check the status here.
        if (!RecoveryInProgress()) {
          throw ereport(22, $c, 527, 'WalReceiverMain')(errcode(325), errmsg("cannot continue WAL streaming, recovery has already ended"));
        }
        // Process any requests or signals received recently
        CHECK_FOR_INTERRUPTS();
        if (ConfigReloadPending) {
          set_ConfigReloadPending(0);
          ProcessConfigFile(PGC_SIGHUP);
          // recompute wakeup times
          now = GetCurrentTimestamp();
          for (let i: number = 0; i < NUM_WALRCV_WAKEUPS; ++i) {
            WalRcvComputeNextWakeup(i >>> 0, now);
          }
          XLogWalRcvSendHSFeedback(true);
        }
        // See if we can read data immediately
        len = WalReceiverFunctions.walrcv_receive(wrconn, buf, wait_fd);
        if (len !== 0) {
          // Process the received data, and any subsequent data we
          // can read without blocking.
          for (;;) {
            if (len > 0) {
              // Something was received from primary, so adjust
              // the ping and terminate wakeup times.
              now = GetCurrentTimestamp();
              WalRcvComputeNextWakeup(WALRCV_WAKEUP_TERMINATE, now);
              WalRcvComputeNextWakeup(WALRCV_WAKEUP_PING, now);
              XLogWalRcvProcessMsg(buf[0].$i8(0) & 0xff, buf[0].$add(1), len - 1, startpointTLI[0]);
            } else if (len === 0) {
              break;
            } else if (len < 0) {
              ereport(15, $c, 572, 'WalReceiverMain')?.(errmsg("replication terminated by primary server"), errdetail("End of WAL reached on timeline %u at %X/%08X.", startpointTLI[0], shr64(LogstreamResult.Write, 32) >>> 0, LogstreamResult.Write >>> 0));
              endofwal = true;
              break;
            }
            len = WalReceiverFunctions.walrcv_receive(wrconn, buf, wait_fd);
          }
          // Let the primary know that we received some data.
          XLogWalRcvSendReply(false, false, false);
          // If we've written some records, flush them to disk and
          // let the startup process and primary server know about
          // them.
          XLogWalRcvFlush(false, startpointTLI[0]);
        }
        // Check if we need to exit the streaming loop.
        if (endofwal) {
          break;
        }
        // Find the soonest wakeup time, to limit our nap.
        nextWakeup = TIMESTAMP_INFINITY;
        for (let i: number = 0; i < NUM_WALRCV_WAKEUPS; ++i) {
          nextWakeup = wakeup[i] < nextWakeup ? wakeup[i] : nextWakeup;
        }
        // Calculate the nap time, clamping as necessary.
        now = GetCurrentTimestamp();
        nap = TimestampDifferenceMilliseconds(now, nextWakeup);
        // Ideally we would reuse a WaitEventSet object repeatedly
        // here to avoid the overheads of WaitLatchOrSocket on epoll
        // systems, but we can't be sure that libpq (or any other
        // walreceiver implementation) has the same socket (even if
        // the fd is the same number, it may have been closed and
        // reopened since the last time).  In future, if there is a
        // function for removing sockets from WaitEventSet, then we
        // could add and remove just the socket each time, potentially
        // avoiding some system calls.
        rc = WaitLatchOrSocket(MyLatch, WL_EXIT_ON_PM_DEATH | WL_SOCKET_READABLE | WL_TIMEOUT | WL_LATCH_SET, wait_fd[0], nap, WAIT_EVENT_WAL_RECEIVER_MAIN);
        if (rc & WL_LATCH_SET) {
          ResetLatch(MyLatch);
          CHECK_FOR_INTERRUPTS();
          if (walrcv.apply_reply_requested) {
            // The recovery process has asked us to send apply
            // feedback now.  Make sure the flag is really set to
            // false in shared memory before sending the reply, so
            // we don't miss a new request for a reply.
            walrcv.apply_reply_requested = 0;
            pg_memory_barrier();
            XLogWalRcvSendReply(false, false, true);
          }
        }
        if (rc & WL_TIMEOUT) {
          // We didn't receive anything new. If we haven't heard
          // anything from the server for more than
          // wal_receiver_timeout / 2, ping the server. Also, if
          // it's been longer than wal_receiver_status_interval
          // since the last update we sent, send a status update to
          // the primary anyway, to report any progress in applying
          // WAL.
          let requestReply: boolean = false;
          // Report pending statistics to the cumulative stats
          // system.  This location is useful for the report as it
          // is not within a tight loop in the WAL receiver, to
          // avoid bloating pgstats with requests, while also making
          // sure that the reports happen each time a status update
          // is sent.
          pgstat_report_wal(false);
          // Check if time since last receive from primary has
          // reached the configured limit.
          now = GetCurrentTimestamp();
          if (now >= wakeup[WALRCV_WAKEUP_TERMINATE]) {
            throw ereport(21, $c, 672, 'WalReceiverMain')(errcode(100663808), errmsg("terminating walreceiver due to timeout"));
          }
          // If we didn't receive anything new for half of receiver
          // replication timeout, then ping the server.
          if (now >= wakeup[WALRCV_WAKEUP_PING]) {
            requestReply = true;
            wakeup[WALRCV_WAKEUP_PING] = TIMESTAMP_INFINITY;
          }
          XLogWalRcvSendReply(requestReply, requestReply, false);
          XLogWalRcvSendHSFeedback(false);
        }
      }
      // The backend finished streaming. Exit streaming COPY-mode from
      // our side, too.
      WalReceiverFunctions.walrcv_endstreaming(wrconn, primaryTLI);
      // If the server had switched to a new timeline that we didn't
      // know about when we began streaming, fetch its timeline history
      // file now.
      WalRcvFetchTimeLineHistoryFiles(startpointTLI[0], primaryTLI[0]);
    } else {
      ereport(15, $c, 705, 'WalReceiverMain')?.(errmsg("primary server contains no more WAL on requested timeline %u", startpointTLI[0]));
    }
    // End of WAL reached on the requested timeline. Close the last
    // segment, and await for new orders from the startup process.
    if (recvFile >= 0) {
      XLogWalRcvFlush(false, startpointTLI[0]);
      const xlogfname = newBytes(64);
      XLogFileName(xlogfname, recvFileTLI, recvSegNo, wal_segment_size);
      if (close(recvFile) !== 0) {
        throw ereport(24, $c, 720, 'WalReceiverMain')(errcode_for_file_access(), errmsg("could not close WAL segment %s: %m", xlogfname));
      }
      // Create .done file forcibly to prevent the streamed segment from
      // being archived later.
      if (XLogArchiveMode !== ARCHIVE_MODE_ALWAYS) {
        XLogArchiveForceDone(xlogfname);
      } else {
        XLogArchiveNotify(xlogfname);
      }
    }
    recvFile = -1;
    elog(14, $c, 736, 'WalReceiverMain')?.("walreceiver ended streaming and awaits new instructions");
    WalRcvWaitForStartPosition(startpoint, startpointTLI);
  }
  // not reached
}

/** Wait for startup process to set receiveStart and receiveStartTLI. */
export function WalRcvWaitForStartPosition(startpoint: Arr<XLogRecPtr>, startpointTLI: Arr<TimeLineID>): void {
  const walrcv: WalRcvData = WalRcv;
  let state_: number = 0;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  state_ = walrcv.walRcvState | 0;
  if (state_ !== WALRCV_STREAMING && state_ !== WALRCV_CONNECTING) {
    spinOff(walrcv.$m, walrcv.$o + 2228);
    if (state_ === WALRCV_STOPPING) {
      proc_exit(0);
    } else {
      throw elog(22, $c, 759, 'WalRcvWaitForStartPosition')("unexpected walreceiver state");
    }
  }
  walrcv.walRcvState = WALRCV_WAITING;
  walrcv.receiveStart = InvalidXLogRecPtr;
  walrcv.receiveStartTLI = 0;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  set_ps_display($("idle"));
  // nudge startup process to notice that we've stopped streaming and are
  // now waiting for instructions.
  WakeupRecovery();
  for (;;) {
    ResetLatch(MyLatch);
    CHECK_FOR_INTERRUPTS();
    spinOn(walrcv.$m, walrcv.$o + 2228);
    if (walrcv.walRcvState === WALRCV_RESTARTING) {
      // No need to handle changes in primary_conninfo or
      // primary_slot_name here. Startup process will signal us to
      // terminate in case those change.
      startpoint[0] = walrcv.receiveStart;
      startpointTLI[0] = walrcv.receiveStartTLI;
      walrcv.walRcvState = WALRCV_CONNECTING;
      spinOff(walrcv.$m, walrcv.$o + 2228);
      break;
    }
    if (walrcv.walRcvState === WALRCV_STOPPING) {
      // We should've received SIGTERM if the startup process wants us
      // to die, but might as well check it here too.
      spinOff(walrcv.$m, walrcv.$o + 2228);
      proc_exit(1);
    }
    spinOff(walrcv.$m, walrcv.$o + 2228);
    WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, WAIT_EVENT_WAL_RECEIVER_WAIT_START);
  }
  if (update_process_title) {
    const activitymsg = newBytes(50);
    pg_snprintf(activitymsg, 50, "restarting at %X/%08X", shr64(startpoint[0], 32) >>> 0, startpoint[0] >>> 0);
    set_ps_display(activitymsg);
  }
}

/**
 * Fetch any missing timeline history files between 'first' and 'last'
 * (inclusive) from the server.
 */
export function WalRcvFetchTimeLineHistoryFiles(first: TimeLineID, last: TimeLineID): void {
  let tli: TimeLineID = 0;
  for (tli = first; tli <= last; tli++) {
    // there's no history file for timeline 1
    if (tli !== 1 && !existsTimeLineHistory(tli)) {
      const fname = [null] as Arr<Ptr>;
      const content = [null] as Arr<Ptr>;
      const len = [0];
      ereport(15, $c, 840, 'WalRcvFetchTimeLineHistoryFiles')?.(errmsg("fetching timeline history file for timeline %u from primary server", tli));
      WalReceiverFunctions.walrcv_readtimelinehistoryfile(wrconn, tli, fname, content, len);
      const expectedfname = newBytes(64);
      // Check that the filename on the primary matches what we
      // calculated ourselves. This is just a sanity check, it should
      // always match.
      TLHistoryFileName(expectedfname, tli);
      if (strcmp(fname[0], expectedfname) !== 0) {
        throw ereport(21, $c, 853, 'WalRcvFetchTimeLineHistoryFiles')(errcode(16908800), errmsg_internal("primary reported unexpected file name for timeline history file of timeline %u", tli));
      }
      // Write the file to pg_wal.
      writeTimeLineHistoryFile(tli, content[0], len[0]);
      // Mark the streamed history file as ready for archiving if
      // archive_mode is always.
      if (XLogArchiveMode !== ARCHIVE_MODE_ALWAYS) {
        XLogArchiveForceDone(fname[0]);
      } else {
        XLogArchiveNotify(fname[0]);
      }
      pfree(fname[0]);
      pfree(content[0]);
    }
  }
}

/** Mark us as STOPPED in shared memory at exit. */
export function WalRcvDie(code: number, arg: Datum): void {
  const walrcv: WalRcvData = WalRcv;
  const startpointTLI_p: Arr<TimeLineID> = asArr(DatumGetPointer(arg), "u32");
  // Ensure that all WAL records received are flushed to disk
  XLogWalRcvFlush(true, startpointTLI_p[0]);
  // Mark ourselves inactive in shared memory
  spinOn(walrcv.$m, walrcv.$o + 2228);
  walrcv.walRcvState = WALRCV_STOPPED;
  walrcv.pid = 0;
  walrcv.procno = -1;
  walrcv.ready_to_display = false;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  ConditionVariableBroadcast(walrcv.walRcvStoppedCV);
  // Terminate the connection gracefully.
  if (wrconn !== null) {
    WalReceiverFunctions.walrcv_disconnect(wrconn);
  }
  // Wake up the startup process to notice promptly that we're gone
  WakeupRecovery();
}

/** Accept the message from XLOG stream, and process it. */
export function XLogWalRcvProcessMsg(type: number, buf_in: Ptr, len: number, tli: TimeLineID): void {
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  let hdrlen: number = 0;
  let dataStart: XLogRecPtr = 0;
  let walEnd: XLogRecPtr = 0;
  let sendTime: TimestampTz = 0n;
  let replyRequested: boolean = false;
  switch (type) {
    case PqReplMsg_WALData:
      {
        hdrlen = 24;
        if (len < hdrlen) {
          throw ereport(21, $c, 937, 'XLogWalRcvProcessMsg')(errcode(16908800), errmsg_internal("invalid WAL message received from primary"));
        }
        const incoming_message = new StringInfoData();
        // initialize a StringInfo with the given buffer
        initReadOnlyStringInfo(incoming_message, ptrTo(buf$, buf), hdrlen);
        // read the fields
        dataStart = Number(BigInt.asUintN(64, pq_getmsgint64(incoming_message)));
        walEnd = Number(BigInt.asUintN(64, pq_getmsgint64(incoming_message)));
        sendTime = pq_getmsgint64(incoming_message);
        ProcessWalSndrMessage(walEnd, sendTime);
        buf += hdrlen;
        len -= hdrlen;
        XLogWalRcvWrite(ptrTo(buf$, buf), len, dataStart, tli);
        break;
      }
    case PqReplMsg_Keepalive:
      {
        hdrlen = 17;
        if (len !== hdrlen) {
          throw ereport(21, $c, 961, 'XLogWalRcvProcessMsg')(errcode(16908800), errmsg_internal("invalid keepalive message received from primary"));
        }
        const incoming_message = new StringInfoData();
        // initialize a StringInfo with the given buffer
        initReadOnlyStringInfo(incoming_message, ptrTo(buf$, buf), hdrlen);
        // read the fields
        walEnd = Number(BigInt.asUintN(64, pq_getmsgint64(incoming_message)));
        sendTime = pq_getmsgint64(incoming_message);
        replyRequested = pq_getmsgbyte(incoming_message) !== 0;
        ProcessWalSndrMessage(walEnd, sendTime);
        // If the primary requested a reply, send one immediately
        if (replyRequested) {
          XLogWalRcvSendReply(true, false, false);
        }
        break;
      }
    default:
      throw ereport(21, $c, 981, 'XLogWalRcvProcessMsg')(errcode(16908800), errmsg_internal("invalid replication message type %d", type));
  }
}

/** Write XLOG data to disk. */
export function XLogWalRcvWrite(buf_in: Ptr, nbytes: number, recptr: XLogRecPtr, tli: TimeLineID): void {
  let buf$ = memOf(buf_in), buf = offOf(buf_in);
  let startoff: number = 0;
  let byteswritten: number = 0;
  let start = new instr_time();
  while (nbytes > 0) {
    let segbytes: number = 0;
    // Close the current segment if it's completed
    if (recvFile >= 0 && Math.trunc(recptr / wal_segment_size) !== recvSegNo) {
      XLogWalRcvClose(recptr, tli);
    }
    if (recvFile < 0) {
      // Create/use new log file
      recvSegNo = Math.trunc(recptr / wal_segment_size);
      recvFile = XLogFileInit(recvSegNo, tli);
      recvFileTLI = tli;
    }
    // Calculate the start offset of the received logs
    startoff = and64(recptr, wal_segment_size - 1) | 0;
    if (startoff + nbytes > wal_segment_size) {
      segbytes = wal_segment_size - startoff;
    } else {
      segbytes = nbytes | 0;
    }
    // OK to write the logs
    set_errno(0);
    // Measure I/O timing to write WAL data, for pg_stat_io.
    start.$set(pgstat_prepare_io_time(track_wal_io_timing));
    pgstat_report_wait_start(WAIT_EVENT_WAL_WRITE);
    byteswritten = pwrite(recvFile, ptrTo(buf$, buf), segbytes, startoff) | 0;
    pgstat_report_wait_end();
    if (byteswritten <= 0) {
      let save_errno: number = 0;
      // if write didn't set errno, assume no disk space
      if (errno === 0) {
        set_errno(ENOSPC);
      }
      save_errno = errno;
      const xlogfname = newBytes(64);
      XLogFileName(xlogfname, recvFileTLI, recvSegNo, wal_segment_size);
      set_errno(save_errno);
      throw ereport(24, $c, 1048, 'XLogWalRcvWrite')(errcode_for_file_access(), errmsg("could not write to WAL segment %s at offset %d, length %d: %m", xlogfname, startoff, segbytes));
    }
    pgstat_count_io_op_time(IOOBJECT_WAL, IOCONTEXT_NORMAL, IOOP_WRITE, start.$clone(), 1, byteswritten);
    // Update state for write
    recptr += byteswritten;
    nbytes -= byteswritten;
    buf += byteswritten;
    LogstreamResult.Write = recptr;
  }
  // Update shared-memory status
  pg_atomic_write_membarrier_u64(WalRcv.writtenUpto, BigInt(LogstreamResult.Write));
  // Wake up processes waiting for standby write LSN to reach current write
  // position.
  WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_WRITE, LogstreamResult.Write);
  // Close the current segment if it's fully written up in the last cycle of
  // the loop, to create its archive notification file soon. Otherwise WAL
  // archiving of the segment will be delayed until any data in the next
  // segment is received and written.
  if (recvFile >= 0 && Math.trunc(recptr / wal_segment_size) !== recvSegNo) {
    XLogWalRcvClose(recptr, tli);
  }
}

/**
 * Flush the log to disk.
 *
 * If we're in the midst of dying, it's unwise to do anything that might throw
 * an error, so we skip sending a reply in that case.
 */
export function XLogWalRcvFlush(dying: boolean, tli: TimeLineID): void {
  if (LogstreamResult.Flush < LogstreamResult.Write) {
    const walrcv: WalRcvData = WalRcv;
    issue_xlog_fsync(recvFile, recvSegNo, tli);
    LogstreamResult.Flush = LogstreamResult.Write;
    // Update shared-memory status
    spinOn(walrcv.$m, walrcv.$o + 2228);
    if (walrcv.flushedUpto < LogstreamResult.Flush) {
      walrcv.latestChunkStart = walrcv.flushedUpto;
      walrcv.flushedUpto = LogstreamResult.Flush;
      walrcv.receivedTLI = tli;
    }
    spinOff(walrcv.$m, walrcv.$o + 2228);
    // Wake up processes waiting for standby flush LSN to reach current
    // flush position.
    WaitLSNWakeup(WAIT_LSN_TYPE_STANDBY_FLUSH, LogstreamResult.Flush);
    // Signal the startup process and walsender that new WAL has arrived
    WakeupRecovery();
    if (EnableHotStandby && max_wal_senders > 0) {
      WalSndWakeup(true, false);
    }
    // Report XLOG streaming progress in PS display
    if (update_process_title) {
      const activitymsg = newBytes(50);
      pg_snprintf(activitymsg, 50, "streaming %X/%08X", shr64(LogstreamResult.Write, 32) >>> 0, LogstreamResult.Write >>> 0);
      set_ps_display(activitymsg);
    }
    // Also let the primary know that we made some progress
    if (!dying) {
      XLogWalRcvSendReply(false, false, false);
      XLogWalRcvSendHSFeedback(false);
    }
  }
}

/**
 * Close the current segment.
 *
 * Flush the segment to disk before closing it. Otherwise we have to
 * reopen and fsync it later.
 *
 * Create an archive notification file since the segment is known completed.
 */
export function XLogWalRcvClose(recptr: XLogRecPtr, tli: TimeLineID): void {
  // fsync() and close current file before we switch to next one. We would
  // otherwise have to reopen this file to fsync it later
  XLogWalRcvFlush(false, tli);
  const xlogfname = newBytes(64);
  XLogFileName(xlogfname, recvFileTLI, recvSegNo, wal_segment_size);
  // XLOG segment files will be re-read by recovery in startup process soon,
  // so we don't advise the OS to release cache pages associated with the
  // file like XLogFileClose() does.
  if (close(recvFile) !== 0) {
    throw ereport(24, $c, 1175, 'XLogWalRcvClose')(errcode_for_file_access(), errmsg("could not close WAL segment %s: %m", xlogfname));
  }
  // Create .done file forcibly to prevent the streamed segment from being
  // archived later.
  if (XLogArchiveMode !== ARCHIVE_MODE_ALWAYS) {
    XLogArchiveForceDone(xlogfname);
  } else {
    XLogArchiveNotify(xlogfname);
  }
  recvFile = -1;
}

/**
 * Send reply message to primary, indicating our current WAL locations and
 * time.
 *
 * The message is sent if 'force' is set, if enough time has passed since the
 * last update to reach wal_receiver_status_interval, or if WAL locations have
 * advanced since the previous status update. If wal_receiver_status_interval
 * is disabled and neither 'force' nor 'checkApply' is set, this function does
 * nothing. Set 'force' to send the message unconditionally.
 *
 * Whether WAL locations are considered "advanced" depends on 'checkApply'.
 * If 'checkApply' is false, only the write and flush locations are checked.
 * This should be used when the call is triggered by write/flush activity
 * (e.g., after walreceiver writes or flushes WAL), and avoids the
 * apply-location check, which requires a spinlock. If 'checkApply' is true,
 * the apply location is also considered. This should be used when the apply
 * location is expected to advance (e.g., when the startup process requests
 * an apply notification).
 *
 * If 'requestReply' is true, requests the server to reply immediately upon
 * receiving this message. This is used for heartbeats, when approaching
 * wal_receiver_timeout.
 */
let XLogWalRcvSendReply$writePtr: XLogRecPtr = InvalidXLogRecPtr;
let XLogWalRcvSendReply$flushPtr: XLogRecPtr = InvalidXLogRecPtr;
let XLogWalRcvSendReply$applyPtr: XLogRecPtr = InvalidXLogRecPtr;

export function XLogWalRcvSendReply(force: boolean, requestReply: boolean, checkApply: boolean): void {
  let latestApplyPtr: XLogRecPtr = InvalidXLogRecPtr;
  let now: TimestampTz = 0n;
  // If status reporting is disabled, skip non-forced replies unless the
  // startup process has requested an apply notification.  Backends waiting
  // with synchronous_commit = remote_apply depend on these notifications.
  if (!force && !checkApply && wal_receiver_status_interval <= 0) {
    return;
  }
  // Get current timestamp.
  now = GetCurrentTimestamp();
  // We can compare the write and flush positions to the last message we
  // sent without taking any lock, but the apply position requires a spin
  // lock, so we don't check that unless it is expected to advance since the
  // previous update, i.e., when 'checkApply' is true.
  if (!force && now < wakeup[WALRCV_WAKEUP_REPLY]) {
    if (checkApply) {
      latestApplyPtr = GetXLogReplayRecPtr(null);
    }
    if (XLogWalRcvSendReply$writePtr === LogstreamResult.Write && XLogWalRcvSendReply$flushPtr === LogstreamResult.Flush && (!checkApply || XLogWalRcvSendReply$applyPtr === latestApplyPtr)) {
      return;
    }
  }
  // Make sure we wake up when it's time to send another reply.
  WalRcvComputeNextWakeup(WALRCV_WAKEUP_REPLY, now);
  // Construct a new message
  XLogWalRcvSendReply$writePtr = LogstreamResult.Write;
  XLogWalRcvSendReply$flushPtr = LogstreamResult.Flush;
  XLogWalRcvSendReply$applyPtr = latestApplyPtr !== 0 ? latestApplyPtr : GetXLogReplayRecPtr(null);
  resetStringInfo(reply_message);
  pq_sendbyte(reply_message, PqReplMsg_StandbyStatusUpdate);
  pq_sendint64(reply_message, BigInt(XLogWalRcvSendReply$writePtr));
  pq_sendint64(reply_message, BigInt(XLogWalRcvSendReply$flushPtr));
  pq_sendint64(reply_message, BigInt(XLogWalRcvSendReply$applyPtr));
  pq_sendint64(reply_message, BigInt.asUintN(64, GetCurrentTimestamp()));
  pq_sendbyte(reply_message, (requestReply ? 1 : 0) & 0xff);
  // Send it
  elog(13, $c, 1270, 'XLogWalRcvSendReply')?.("sending write %X/%08X flush %X/%08X apply %X/%08X%s", shr64(XLogWalRcvSendReply$writePtr, 32) >>> 0, XLogWalRcvSendReply$writePtr >>> 0, shr64(XLogWalRcvSendReply$flushPtr, 32) >>> 0, XLogWalRcvSendReply$flushPtr >>> 0, shr64(XLogWalRcvSendReply$applyPtr, 32) >>> 0, XLogWalRcvSendReply$applyPtr >>> 0, requestReply ? $(" (reply requested)") : $(""));
  WalReceiverFunctions.walrcv_send(wrconn, reply_message.data, reply_message.len);
}

/**
 * Send hot standby feedback message to primary, plus the current time,
 * in case they don't have a watch.
 *
 * If the user disables feedback, send one final message to tell sender
 * to forget about the xmin on this standby. We also send this message
 * on first connect because a previous connection might have set xmin
 * on a replication slot. (If we're not using a slot it's harmless to
 * send a feedback message explicitly setting InvalidTransactionId).
 */
let XLogWalRcvSendHSFeedback$primary_has_standby_xmin: boolean = true;

export function XLogWalRcvSendHSFeedback(immed: boolean): void {
  let now: TimestampTz = 0n;
  let nextXid: TransactionId = 0;
  let xmin_epoch: number = 0;
  let catalog_xmin_epoch: number = 0;
  const xmin = [0];
  const catalog_xmin = [0];
  // initially true so we always send at least one feedback message
  // If the user doesn't want status to be reported to the primary, be sure
  // to exit before doing anything at all.
  if ((wal_receiver_status_interval <= 0 || !hot_standby_feedback) && !XLogWalRcvSendHSFeedback$primary_has_standby_xmin) {
    return;
  }
  // Get current timestamp.
  now = GetCurrentTimestamp();
  // Send feedback at most once per wal_receiver_status_interval.
  if (!immed && now < wakeup[WALRCV_WAKEUP_HSFEEDBACK]) {
    return;
  }
  // Make sure we wake up when it's time to send feedback again.
  WalRcvComputeNextWakeup(WALRCV_WAKEUP_HSFEEDBACK, now);
  // If Hot Standby is not yet accepting connections there is nothing to
  // send. Check this after the interval has expired to reduce number of
  // calls.
  //
  // Bailing out here also ensures that we don't send feedback until we've
  // read our own replication slot state, so we don't tell the primary to
  // discard needed xmin or catalog_xmin from any slots that may exist on
  // this replica.
  if (!HotStandbyActive()) {
    return;
  }
  // Make the expensive call to get the oldest xmin once we are certain
  // everything else has been checked.
  if (hot_standby_feedback) {
    GetReplicationHorizons(xmin, catalog_xmin);
  } else {
    xmin[0] = InvalidTransactionId;
    catalog_xmin[0] = InvalidTransactionId;
  }
  let nextFullXid = FullTransactionId.alloc();
  // Get epoch and adjust if nextXid and oldestXmin are different sides of
  // the epoch boundary.
  setPlain(nextFullXid, ReadNextFullTransactionId(), 8);
  nextXid = Number(BigInt.asUintN(32, nextFullXid.value));
  xmin_epoch = Number(BigInt.asUintN(32, nextFullXid.value >> 32n));
  catalog_xmin_epoch = xmin_epoch;
  if (nextXid < xmin[0]) {
    xmin_epoch = (xmin_epoch - 1) >>> 0;
  }
  if (nextXid < catalog_xmin[0]) {
    catalog_xmin_epoch = (catalog_xmin_epoch - 1) >>> 0;
  }
  elog(13, $c, 1361, 'XLogWalRcvSendHSFeedback')?.("sending hot standby feedback xmin %u epoch %u catalog_xmin %u catalog_xmin_epoch %u", xmin[0], xmin_epoch, catalog_xmin[0], catalog_xmin_epoch);
  // Construct the message and send it.
  resetStringInfo(reply_message);
  pq_sendbyte(reply_message, PqReplMsg_HotStandbyFeedback);
  pq_sendint64(reply_message, BigInt.asUintN(64, GetCurrentTimestamp()));
  pq_sendint32(reply_message, xmin[0]);
  pq_sendint32(reply_message, xmin_epoch);
  pq_sendint32(reply_message, catalog_xmin[0]);
  pq_sendint32(reply_message, catalog_xmin_epoch);
  WalReceiverFunctions.walrcv_send(wrconn, reply_message.data, reply_message.len);
  if (xmin[0] !== 0 || catalog_xmin[0] !== 0) {
    XLogWalRcvSendHSFeedback$primary_has_standby_xmin = true;
  } else {
    XLogWalRcvSendHSFeedback$primary_has_standby_xmin = false;
  }
}

/**
 * Update shared memory status upon receiving a message from primary.
 *
 * 'walEnd' and 'sendTime' are the end-of-WAL and timestamp of the latest
 * message, reported by primary.
 */
export function ProcessWalSndrMessage(walEnd: XLogRecPtr, sendTime: TimestampTz): void {
  const walrcv: WalRcvData = WalRcv;
  const lastMsgReceiptTime: TimestampTz = GetCurrentTimestamp();
  // Update shared-memory status
  spinOn(walrcv.$m, walrcv.$o + 2228);
  if (walrcv.latestWalEnd < walEnd) {
    walrcv.latestWalEndTime = sendTime;
  }
  walrcv.latestWalEnd = walEnd;
  walrcv.lastMsgSendTime = sendTime;
  walrcv.lastMsgReceiptTime = lastMsgReceiptTime;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  if (message_level_is_interesting(DEBUG2)) {
    let sendtime: Ptr = null;
    let receipttime: Ptr = null;
    let applyDelay: number = 0;
    // Copy because timestamptz_to_str returns a static buffer
    sendtime = pstrdup(timestamptz_to_str(sendTime));
    receipttime = pstrdup(timestamptz_to_str(lastMsgReceiptTime));
    applyDelay = GetReplicationApplyDelay();
    // apply delay is not available
    if (applyDelay === -1) {
      elog(13, $c, 1413, 'ProcessWalSndrMessage')?.("sendtime %s receipttime %s replication apply delay (N/A) transfer latency %d ms", sendtime, receipttime, GetReplicationTransferLatency());
    } else {
      elog(13, $c, 1418, 'ProcessWalSndrMessage')?.("sendtime %s receipttime %s replication apply delay %d ms transfer latency %d ms", sendtime, receipttime, applyDelay, GetReplicationTransferLatency());
    }
    pfree(sendtime);
    pfree(receipttime);
  }
}

/**
 * Compute the next wakeup time for a given wakeup reason.  Can be called to
 * initialize a wakeup time, to adjust it for the next wakeup, or to
 * reinitialize it when GUCs have changed.  We ask the caller to pass in the
 * value of "now" because this frequently avoids multiple calls of
 * GetCurrentTimestamp().  It had better be a reasonably up-to-date value
 * though.
 */
export function WalRcvComputeNextWakeup(reason: number, now: TimestampTz): void {
  switch (reason) {
    case WALRCV_WAKEUP_TERMINATE:
      if (wal_receiver_timeout <= 0) {
        wakeup[reason] = TIMESTAMP_INFINITY;
      } else {
        wakeup[reason] = BigInt.asIntN(64, now + BigInt.asIntN(64, BigInt(wal_receiver_timeout) * 1000n));
      }
      break;
    case WALRCV_WAKEUP_PING:
      if (wal_receiver_timeout <= 0) {
        wakeup[reason] = TIMESTAMP_INFINITY;
      } else {
        wakeup[reason] = BigInt.asIntN(64, now + BigInt.asIntN(64, BigInt(Math.trunc(wal_receiver_timeout / 2)) * 1000n));
      }
      break;
    case WALRCV_WAKEUP_HSFEEDBACK:
      if (!hot_standby_feedback || wal_receiver_status_interval <= 0) {
        wakeup[reason] = TIMESTAMP_INFINITY;
      } else {
        wakeup[reason] = BigInt.asIntN(64, now + BigInt.asIntN(64, BigInt(wal_receiver_status_interval) * 1000000n));
      }
      break;
    case WALRCV_WAKEUP_REPLY:
      if (wal_receiver_status_interval <= 0) {
        wakeup[reason] = TIMESTAMP_INFINITY;
      } else {
        wakeup[reason] = BigInt.asIntN(64, now + BigInt.asIntN(64, BigInt(wal_receiver_status_interval) * 1000000n));
      }
      break;
  }
  // there's intentionally no default: here
}

/**
 * Wake up the walreceiver main loop.
 *
 * This is called by the startup process whenever interesting xlog records
 * are applied, so that walreceiver can check if it needs to send an apply
 * notification back to the primary which may be waiting in a COMMIT with
 * synchronous_commit = remote_apply.
 */
export function WalRcvRequestApplyReply(): void {
  let procno: ProcNumber = 0;
  WalRcv.apply_reply_requested = 1;
  // fetching the proc number is probably atomic, but don't rely on it
  spinOn(WalRcv.$m, WalRcv.$o + 2228);
  procno = WalRcv.procno;
  spinOff(WalRcv.$m, WalRcv.$o + 2228);
  if (procno !== -1) {
    SetLatch(PGPROC.at(ProcGlobal.allProcs, procno).procLatch);
  }
}

/**
 * Return a string constant representing the state. This is used
 * in system functions and views, and should *not* be translated.
 */
export function WalRcvGetStateString(state_: WalRcvState): Ptr {
  switch (state_) {
    case WALRCV_STOPPED:
      return $("stopped");
    case WALRCV_STARTING:
      return $("starting");
    case WALRCV_CONNECTING:
      return $("connecting");
    case WALRCV_STREAMING:
      return $("streaming");
    case WALRCV_WAITING:
      return $("waiting");
    case WALRCV_RESTARTING:
      return $("restarting");
    case WALRCV_STOPPING:
      return $("stopping");
  }
  return $("UNKNOWN");
}

/**
 * Returns activity of WAL receiver, including pid, state and xlog locations
 * received from the WAL sender of another server.
 */
export function pg_stat_get_wal_receiver(fcinfo: FunctionCallInfoBaseData): Datum {
  const tupdesc = [null] as Arr<TupleDescData>;
  let values: Arr<Datum> = null;
  let nulls: Arr<boolean> = null;
  let pid: number = 0;
  let ready_to_display: boolean = false;
  let state_: WalRcvState = 0;
  let receive_start_lsn: XLogRecPtr = 0;
  let receive_start_tli: TimeLineID = 0;
  let written_lsn: XLogRecPtr = 0;
  let flushed_lsn: XLogRecPtr = 0;
  let received_tli: TimeLineID = 0;
  let last_send_time: TimestampTz = 0n;
  let last_receipt_time: TimestampTz = 0n;
  let latest_end_lsn: XLogRecPtr = 0;
  let latest_end_time: TimestampTz = 0n;
  let sender_port: number = 0;
  // Take a lock to ensure value consistency
  spinOn(WalRcv.$m, WalRcv.$o + 2228);
  pid = WalRcv.pid;
  ready_to_display = WalRcv.ready_to_display;
  state_ = WalRcv.walRcvState;
  receive_start_lsn = WalRcv.receiveStart;
  receive_start_tli = WalRcv.receiveStartTLI;
  flushed_lsn = WalRcv.flushedUpto;
  received_tli = WalRcv.receivedTLI;
  last_send_time = WalRcv.lastMsgSendTime;
  last_receipt_time = WalRcv.lastMsgReceiptTime;
  latest_end_lsn = WalRcv.latestWalEnd;
  latest_end_time = WalRcv.latestWalEndTime;
  const slotname = newBytes(64);
  strlcpy(slotname, WalRcv.slotname, 64);
  const sender_host = newBytes(1025);
  strlcpy(sender_host, WalRcv.sender_host, 1025);
  sender_port = WalRcv.sender_port;
  const conninfo = newBytes(1024);
  strlcpy(conninfo, WalRcv.conninfo, 1024);
  spinOff(WalRcv.$m, WalRcv.$o + 2228);
  // No WAL receiver (or not ready yet), just return a tuple with NULL
  // values
  if (pid === 0 || !ready_to_display) {
    fcinfo.isnull = true;
    return 0;
  }
  // Read "writtenUpto" without holding a spinlock.  Note that it may not be
  // consistent with the other shared variables of the WAL receiver
  // protected by a spinlock, but this should not be used for data integrity
  // checks.
  written_lsn = Number(pg_atomic_read_u64(WalRcv.writtenUpto));
  // determine result type
  if (get_call_result_type(fcinfo, null, tupdesc) !== TYPEFUNC_COMPOSITE) {
    throw elog(21, $c, 1582, 'pg_stat_get_wal_receiver')("return type must be a row type");
  }
  values = newArray<Datum>(tupdesc[0].natts, 0);
  nulls = newArray(tupdesc[0].natts, false);
  // Fetch values
  values[0] = Int32GetDatum(pid);
  if (!has_privs_of_role(GetUserId(), ROLE_PG_READ_ALL_STATS)) {
    // Only superusers and roles with privileges of pg_read_all_stats can
    // see details. Other users only get the pid value to know whether it
    // is a WAL receiver, but no details.
    fillAs(subArr(nulls, 1), "bool", 1, 1 * (tupdesc[0].natts - 1));
  } else {
    values[1] = cstring_to_text(WalRcvGetStateString(state_)) ?? 0;
    if (receive_start_lsn === 0) {
      nulls[2] = true;
    } else {
      values[2] = LSNGetDatum(receive_start_lsn);
    }
    values[3] = Int32GetDatum(receive_start_tli | 0);
    if (written_lsn === 0) {
      nulls[4] = true;
    } else {
      values[4] = LSNGetDatum(written_lsn);
    }
    if (flushed_lsn === 0) {
      nulls[5] = true;
    } else {
      values[5] = LSNGetDatum(flushed_lsn);
    }
    values[6] = Int32GetDatum(received_tli | 0);
    if (last_send_time === 0n) {
      nulls[7] = true;
    } else {
      values[7] = TimestampTzGetDatum(last_send_time);
    }
    if (last_receipt_time === 0n) {
      nulls[8] = true;
    } else {
      values[8] = TimestampTzGetDatum(last_receipt_time);
    }
    if (latest_end_lsn === 0) {
      nulls[9] = true;
    } else {
      values[9] = LSNGetDatum(latest_end_lsn);
    }
    if (latest_end_time === 0n) {
      nulls[10] = true;
    } else {
      values[10] = TimestampTzGetDatum(latest_end_time);
    }
    if (slotname.$m.i8[slotname.$o] === 0 /* \x0 */) {
      nulls[11] = true;
    } else {
      values[11] = cstring_to_text(slotname) ?? 0;
    }
    if (sender_host.$m.i8[sender_host.$o] === 0 /* \x0 */) {
      nulls[12] = true;
    } else {
      values[12] = cstring_to_text(sender_host) ?? 0;
    }
    if (sender_port === 0) {
      nulls[13] = true;
    } else {
      values[13] = Int32GetDatum(sender_port);
    }
    if (conninfo.$m.i8[conninfo.$o] === 0 /* \x0 */) {
      nulls[14] = true;
    } else {
      values[14] = cstring_to_text(conninfo) ?? 0;
    }
  }
  // Returns the record as Datum
  return HeapTupleGetDatum(heap_form_tuple(tupdesc[0], values, nulls));
}
