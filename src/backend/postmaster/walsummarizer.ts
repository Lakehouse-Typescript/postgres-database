// walsummarizer.c
//
// Background process to perform WAL summarization, if it is enabled.
// It continuously scans the write-ahead log and periodically emits a
// summary file which indicates which blocks in which relation forks
// were modified by WAL records in the LSN range covered by the summary
// file. See walsummary.c and blkreftable.c for more details on the
// naming and contents of WAL summary files.
//
// If configured to do, this background process will also remove WAL
// summary files when the file timestamp is older than a configurable
// threshold (but only if the WAL has been removed first).
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/postmaster/walsummarizer.c
import { visibilitymap_truncation_length } from '../access/heap/visibilitymap.ts';
import { ParseAbortRecord, ParseCommitRecord } from '../access/rmgrdesc/xactdesc.ts';
import { readTimeLineHistory, tliSwitchPoint } from '../access/transam/timeline.ts';
import { GetFlushRecPtr, GetRedoRecPtr, GetWALInsertionTimeLineIfSet, RecoveryInProgress, XLogGetOldestSegno, wal_segment_size } from '../access/transam/xlog.ts';
import { WALRead, XLogBeginRead, XLogFindNextRecord, XLogReadRecord, XLogReaderAllocate, XLogReaderFree, XLogRecGetBlockTagExtended } from '../access/transam/xlogreader.ts';
import { GetXLogReplayRecPtr } from '../access/transam/xlogrecovery.ts';
import { WALReadRaiseError, wal_segment_close } from '../access/transam/xlogutils.ts';
import { GetWalSummaries, RemoveWalSummaryIfOlderThan, WriteWalSummary } from '../backup/walsummary.ts';
import { UnBlockSig } from '../libpq/pqsignal.ts';
import { list_delete_nth_cell } from '../nodes/list.ts';
import { AuxiliaryProcessMainCommon } from './auxprocess.ts';
import { ConfigReloadPending, ShutdownRequestPending, SignalHandlerForConfigReload, SignalHandlerForShutdownRequest, set_ConfigReloadPending } from './interrupt.ts';
import { GetWalRcvFlushRecPtr } from '../replication/walreceiverfuncs.ts';
import { pgaio_error_cleanup } from '../storage/aio/aio.ts';
import { AtEOXact_Files, BasicOpenFile, FileClose, PathNameOpenFile, durable_rename } from '../storage/file/fd.ts';
import { on_shmem_exit, proc_exit } from '../storage/ipc/ipc.ts';
import { ResetLatch, SetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { ProcessProcSignalBarrier, procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ShmemRequestStructWithOpts } from '../storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariableTimedSleep } from '../storage/lmgr/condition_variable.ts';
import { LWLockAcquire, LWLockRelease, LWLockReleaseAll, MainLWLockArray } from '../storage/lmgr/lwlock.ts';
import { ProcGlobal } from '../storage/lmgr/proc.ts';
import { pgstat_report_wal } from '../utils/activity/pgstat_wal.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds } from '../utils/adt/timestamp.ts';
import { EmitErrorReport, FlushErrorState, errcode, errcode_for_file_access, errdetail, errmsg, errmsg_internal, errmsg_plural, set_error_context_stack } from '../utils/error/elog.ts';
import { InterruptHoldoffCount, LogMemoryContextPending, MyLatch, MyProcNumber, ProcSignalBarrierPending, set_InterruptHoldoffCount } from '../utils/init/globals.ts';
import { MyBackendType } from '../utils/init/miscinit.ts';
import { ProcessConfigFile } from '../utils/misc/guc-file.ts';
import { MemoryContextReset, ProcessLogMemoryContextInterrupt, TopMemoryContext } from '../utils/mmgr/mcxt.ts';
import { ReleaseAuxProcessResources } from '../utils/resowner/resowner.ts';
import { BlockRefTableMarkBlockModified, BlockRefTableSetLimitBlock, CreateEmptyBlockRefTable, WriteBlockRefTable } from '../../common/blkreftable.ts';
import { RM_DBASE_ID, RM_SMGR_ID, RM_XACT_ID, RM_XLOG_ID } from '../../include/access/rmgr.ts';
import { XLOG_XACT_ABORT, XLOG_XACT_ABORT_PREPARED, XLOG_XACT_COMMIT, XLOG_XACT_COMMIT_PREPARED, XLOG_XACT_OPMASK, xl_xact_abort, xl_xact_commit, xl_xact_parsed_abort, xl_xact_parsed_commit } from '../../include/access/xact.ts';
import { WAL_LEVEL_MINIMAL } from '../../include/access/xlog.ts';
import { xl_checkpoint_redo, xl_end_of_recovery, xl_parameter_change } from '../../include/access/xlog_internal.ts';
import { XLogFilePath } from '../../include/access/xlog_internal.inline.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { WALReadError, XLogReaderRoutine } from '../../include/access/xlogreader.ts';
import { XLR_INFO_MASK } from '../../include/access/xlogrecord.ts';
import { WalSummaryIO } from '../../include/backup/walsummary.ts';
import { PG_BINARY } from '../../include/c.ts';
import { CheckPoint, XLOG_CHECKPOINT_REDO, XLOG_CHECKPOINT_SHUTDOWN, XLOG_END_OF_RECOVERY, XLOG_PARAMETER_CHANGE } from '../../include/catalog/pg_control.ts';
import { SMGR_TRUNCATE_HEAP, SMGR_TRUNCATE_VM, XLOG_SMGR_CREATE, XLOG_SMGR_TRUNCATE, xl_smgr_create, xl_smgr_truncate } from '../../include/catalog/storage_xlog.ts';
import { XLOG_DBASE_CREATE_FILE_COPY, XLOG_DBASE_CREATE_WAL_LOG, XLOG_DBASE_DROP, xl_dbase_create_file_copy_rec, xl_dbase_create_wal_log_rec, xl_dbase_drop_rec } from '../../include/commands/dbcommands_xlog.ts';
import { FSM_FORKNUM, MAIN_FORKNUM, MAX_FORKNUM, VISIBILITYMAP_FORKNUM } from '../../include/common/relpath.ts';
import { HOURS_PER_DAY, MINS_PER_HOUR, SECS_PER_MINUTE } from '../../include/datatype/timestamp.ts';
import { B_WAL_SUMMARIZER } from '../../include/miscadmin.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_nth, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { XLOG_BLCKSZ } from '../../include/pg_config.ts';
import { MAXPGPATH } from '../../include/pg_config_manual.ts';
import { ConditionVariable } from '../../include/storage/condition_variable.ts';
import { LWLockPadded, LW_EXCLUSIVE, LW_SHARED } from '../../include/storage/lwlock.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { ENOENT, O_CREAT, O_RDONLY, O_TRUNC, O_WRONLY, SIGALRM, SIGCHLD, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, __jmp_buf_tag } from '../../include/system.ts';
import { ERROR } from '../../include/utils/elog.ts';
import { PGC_SIGHUP } from '../../include/utils/guc.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pgstat_report_wait_end } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_WAL_SUMMARIZER_ERROR, WAIT_EVENT_WAL_SUMMARIZER_WAL, WAIT_EVENT_WAL_SUMMARY_READY } from '../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, elemAt, firstOf, globalRef, intPtr, memcpy, newBytes, numbers, reserve, reserved, shr64, struct, typed, viewRef } from '../../runtime/c.ts';
import { caughtInMain, elog, ereport, set_PG_exception_stack } from '../../runtime/error.ts';
import { AtEOXact_HashTables } from '../../runtime/hash.ts';
import { errno } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, pqsignal_be, sigprocmask } from '../../runtime/process.ts';
import { time } from '../../runtime/sys.ts';
import type { BlockRefTable } from '../../common/blkreftable.ts';
import type { TimeLineHistoryEntry } from '../../include/access/timeline.ts';
import type { TimeLineID, XLogRecPtr, XLogSegNo } from '../../include/access/xlogdefs.ts';
import type { XLogReaderState } from '../../include/access/xlogreader.ts';
import type { XLogRecord } from '../../include/access/xlogrecord.ts';
import type { WalSummaryFile } from '../../include/backup/walsummary.ts';
import type { ForkNumber } from '../../include/common/relpath.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';

export const MS_PER_SLEEP_QUANTUM = 200;

/** Data in shared memory related to WAL summarization. */
export class WalSummarizerData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get initialized(): boolean { return this.$m.getBool(this.$o); }
  set initialized(v: boolean) { this.$m.setBool(this.$o, v); }
  get summarized_tli(): TimeLineID { return this.$m.getU32(this.$o + 4); }
  set summarized_tli(v: TimeLineID) { this.$m.setU32(this.$o + 4, v); }
  get summarized_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 8); }
  set summarized_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 8, v); }
  get lsn_is_exact(): boolean { return this.$m.getBool(this.$o + 16); }
  set lsn_is_exact(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get summarizer_pgprocno(): ProcNumber { return this.$m.getI32(this.$o + 20); }
  set summarizer_pgprocno(v: ProcNumber) { this.$m.setI32(this.$o + 20, v); }
  get pending_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 24); }
  set pending_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 24, v); }
  get summary_file_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 32); }
  set summary_file_cv(v: ConditionVariable) { this.summary_file_cv.$set(v); }
  static of(p: any): WalSummarizerData { return p === null || p.constructor === WalSummarizerData ? p : p.$m !== undefined ? new WalSummarizerData(p.$m, p.$o) : asView(WalSummarizerData, p); }
  static at(p: Ptr, i: number): WalSummarizerData { return new WalSummarizerData(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): WalSummarizerData { return new WalSummarizerData(p.$m, p.$o + n); }
  static alloc(n: number = 48): WalSummarizerData { const o = reserve(n); return new WalSummarizerData(reserved, o); }
  static palloc(n: number = 48): WalSummarizerData { const o = allocator.take(allocator.current(), n); return new WalSummarizerData(reserved, o); }
  static $size = 48;
}

/** Private data for our xlogreader's page read callback. */
export class SummarizerReadLocalXLogPrivate extends Struct {
  tli: TimeLineID = 0;
  historic: boolean = false;
  read_upto: XLogRecPtr = 0;
  end_of_wal: boolean = false;
  num_descendant_tlis: number = 0;
  descendant_tlis: Arr<TimeLineID> = null;
  $copy(s: any): void { this.tli = s.tli; this.historic = s.historic; this.read_upto = s.read_upto; this.end_of_wal = s.end_of_wal; this.num_descendant_tlis = s.num_descendant_tlis; this.descendant_tlis = s.descendant_tlis; }
  $clear(): void { this.tli = 0; this.historic = false; this.read_upto = 0; this.end_of_wal = false; this.num_descendant_tlis = 0; this.descendant_tlis = null; }
  static at(p: SummarizerReadLocalXLogPrivate, i: number): SummarizerReadLocalXLogPrivate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["tli", 0, "u32", 0], ["historic", 4, "bool", 0], ["read_upto", 8, "un64", 0], ["end_of_wal", 16, "bool", 0], ["num_descendant_tlis", 20, "i32", 0], ["descendant_tlis", 24, "ptr", 0]];
}

/** For error reports. */
const $c = 'walsummarizer.c';

// Data in shared memory related to WAL summarization.
// These fields are protected by WALSummarizerLock.
//
// Until we've discovered what summary files already exist on disk and
// stored that information in shared memory, initialized is false and the
// other fields here contain no meaningful information. After that has
// been done, initialized is true.
//
// summarized_tli and summarized_lsn indicate the last LSN and TLI at
// which the next summary file will start. Normally, these are the LSN and
// TLI at which the last file ended; in such case, lsn_is_exact is true.
// If, however, the LSN is just an approximation, then lsn_is_exact is
// false. This can happen if, for example, there are no existing WAL
// summary files at startup. In that case, we have to derive the position
// at which to start summarizing from the WAL files that exist on disk,
// and so the LSN might point to the start of the next file even though
// that might happen to be in the middle of a WAL record.
//
// summarizer_pgprocno is the proc number of the summarizer process, if
// one is running, or else INVALID_PROC_NUMBER.
//
// pending_lsn is used by the summarizer to advertise the ending LSN of a
// record it has recently read. It shouldn't ever be less than
// summarized_lsn, but might be greater, because the summarizer buffers
// data for a range of LSNs in memory before writing out a new file.
// This field handles its own synchronization.
// Private data for our xlogreader's page read callback.
// Pointer to shared memory state.
export let WalSummarizerCtl: WalSummarizerData = null;
export function set_WalSummarizerCtl(v: WalSummarizerData): WalSummarizerData { return (WalSummarizerCtl = v); }

export const WalSummarizerShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: WalSummarizerShmemRequest, init_fn: WalSummarizerShmemInit });

// When we reach end of WAL and need to read more, we sleep for a number of
// milliseconds that is an integer multiple of MS_PER_SLEEP_QUANTUM. This is
// the multiplier. It should vary between 1 and MAX_SLEEP_QUANTA, depending
// on system activity. See summarizer_wait_for_wal() for how we adjust this.
export let sleep_quanta: number = 1;
export function set_sleep_quanta(v: number): number { return (sleep_quanta = v); }

// The sleep time will always be a multiple of 200ms and will not exceed
// thirty seconds (150 * 200 = 30 * 1000). Note that the timeout here needs
// to be substantially less than the maximum amount of time for which an
// incremental backup will wait for this process to catch up. Otherwise, an
// incremental backup might time out on an idle system just because we sleep
// for too long.
// This is a count of the number of pages of WAL that we've read since the
// last time we waited for more WAL to appear.
export let pages_read_since_last_sleep: number = 0;
export function set_pages_read_since_last_sleep(v: number): number { return (pages_read_since_last_sleep = v); }

// Most recent RedoRecPtr value observed by MaybeRemoveOldWalSummaries.
export let redo_pointer_at_last_summary_removal: XLogRecPtr = InvalidXLogRecPtr;
export function set_redo_pointer_at_last_summary_removal(v: XLogRecPtr): XLogRecPtr { return (redo_pointer_at_last_summary_removal = v); }

// GUC parameters
export let summarize_wal: boolean = false;
export function set_summarize_wal(v: boolean): boolean { return (summarize_wal = v); }

export let wal_summary_keep_time: number = 10 * HOURS_PER_DAY * MINS_PER_HOUR;
export function set_wal_summary_keep_time(v: number): number { return (wal_summary_keep_time = v); }

/** Register shared memory space needed by this module. */
export function WalSummarizerShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Wal Summarizer Ctl"), size: WalSummarizerData.$size, ptr: viewRef(globalRef(() => WalSummarizerCtl, (v) => { WalSummarizerCtl = v; }, "ptr"), WalSummarizerData) }));
}

/** Initialize shared memory for this module. */
export function WalSummarizerShmemInit(arg: any): void {
  // We're just filling in dummy values here -- the real initialization will
  // happen when GetOldestUnsummarizedLSN() is called for the first time.
  WalSummarizerCtl.initialized = false;
  WalSummarizerCtl.summarized_tli = 0;
  WalSummarizerCtl.summarized_lsn = InvalidXLogRecPtr;
  WalSummarizerCtl.lsn_is_exact = false;
  WalSummarizerCtl.summarizer_pgprocno = -1;
  WalSummarizerCtl.pending_lsn = InvalidXLogRecPtr;
  ConditionVariableInit(WalSummarizerCtl.summary_file_cv);
}

/** Entry point for walsummarizer process. */
export function WalSummarizerMain(startup_data: any, startup_data_len: number): never {
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  let context: MemoryContextData = null;
  // Within this function, 'current_lsn' and 'current_tli' refer to the
  // point from which the next WAL summary file should start. 'exact' is
  // true if 'current_lsn' is known to be the start of a WAL record or WAL
  // segment, and false if it might be in the middle of a record someplace.
  //
  // 'switch_lsn', is the LSN at which we need to switch to a new timeline.
  // If not set, we either haven't figured out the answer yet or we're
  // already on the latest timeline. 'descendant_tlis' stores an array of
  // future timeline IDs to which we know we'll need to switch, and
  // 'num_descendant_tlis' is the length of that array. The first element of
  // the array is the first timeline to which we will need to switch.
  let current_lsn: XLogRecPtr = 0;
  const current_tli = [0];
  const exact = [false];
  let switch_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let num_descendant_tlis: number = 0;
  let descendant_tlis: Arr<TimeLineID> = null;
  AuxiliaryProcessMainCommon();
  ereport(14, $c, 252, 'WalSummarizerMain')?.(errmsg_internal("WAL summarizer started"));
  // Properly accept or ignore signals the postmaster might send us
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGINT, intPtr(1) as any as any); // no query to cancel
  pqsignal_be(SIGTERM, SignalHandlerForShutdownRequest);
  // SIGQUIT handler was already set up by InitPostmasterChild
  pqsignal_be(SIGALRM, intPtr(1) as any as any);
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  pqsignal_be(SIGUSR2, intPtr(1) as any as any); // not used
  // Advertise ourselves.
  on_shmem_exit(WalSummarizerShutdown, 0);
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_EXCLUSIVE);
  WalSummarizerCtl.summarizer_pgprocno = MyProcNumber;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
  // Create and switch to a memory context that we can reset on error.
  context = AllocSetContextCreateInternal(TopMemoryContext, $("Wal Summarizer"), 0, 8192, 8388608);
  MemoryContextSwitchTo(context);
  // Reset some signals that are accepted by postmaster but not here
  pqsignal_be(SIGCHLD, null);
  // If an exception is encountered, processing resumes here.
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        // Since not using PG_TRY, must reset error stack by hand
        set_error_context_stack(null);
        // Prevent interrupts while cleaning up
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        // Report the error to the server log
        EmitErrorReport();
        // Release resources we might have acquired.
        LWLockReleaseAll();
        ConditionVariableCancelSleep();
        pgstat_report_wait_end();
        pgaio_error_cleanup();
        ReleaseAuxProcessResources(false);
        AtEOXact_Files(false);
        AtEOXact_HashTables(false);
        // Now return to normal top-level context and clear ErrorContext for
        // next time.
        MemoryContextSwitchTo(context);
        FlushErrorState();
        // Flush any leaked data in the top-level context
        MemoryContextReset(context);
        // Now we can allow interrupts again
        set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
        // Sleep for 10 seconds before attempting to resume operations in
        // order to avoid excessive logging.
        //
        // Many of the likely error conditions are things that will repeat
        // every time. For example, if the WAL can't be read or the summary
        // can't be written, only administrator action will cure the problem.
        // So a really fast retry time doesn't seem to be especially
        // beneficial, and it will clutter the logs.
        WaitLatch(null, WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, 10000, WAIT_EVENT_WAL_SUMMARIZER_ERROR);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      // Unblock signals (they were blocked when the postmaster forked us)
      sigprocmask(SIG_SETMASK, UnBlockSig, null);
      // Fetch information about previous progress from shared memory, and ask
      // GetOldestUnsummarizedLSN to reset pending_lsn to summarized_lsn. We
      // might be recovering from an error, and if so, pending_lsn might have
      // advanced past summarized_lsn, but any WAL we read previously has been
      // lost and will need to be reread.
      //
      // If we discover that WAL summarization is not enabled, just exit.
      current_lsn = GetOldestUnsummarizedLSN(current_tli, exact);
      if (current_lsn === 0) {
        proc_exit(0);
      }
      // Loop forever
      for (;;) {
        let latest_lsn: XLogRecPtr = 0;
        const latest_tli = [0];
        let maximum_lsn: XLogRecPtr = 0;
        let end_of_summary_lsn: XLogRecPtr = 0;
        // Flush any leaked data in the top-level context
        MemoryContextReset(context);
        // Process any signals received recently.
        ProcessWalSummarizerInterrupts();
        // If it's time to remove any old WAL summaries, do that now.
        MaybeRemoveOldWalSummaries();
        // Find the LSN and TLI up to which we can safely summarize.
        latest_lsn = GetLatestLSN(latest_tli);
        // If we're summarizing a historic timeline and we haven't yet
        // computed the point at which to switch to the next timeline, do that
        // now.
        //
        // Note that if this is a standby, what was previously the current
        // timeline could become historic at any time.
        //
        // We could try to make this more efficient by caching the results of
        // readTimeLineHistory when latest_tli has not changed, but since we
        // only have to do this once per timeline switch, we probably wouldn't
        // save any significant amount of work in practice.
        if (current_tli[0] !== latest_tli[0] && switch_lsn === 0) {
          const tles: List = readTimeLineHistory(latest_tli[0]);
          const new_num_descendant_tlis = [0];
          const new_descendant_tlis = [null] as Arr<Arr<TimeLineID>>;
          // Make sure that the array of descendant TLIs get stored into
          // TopMemoryContext.
          MemoryContextSwitchTo(TopMemoryContext);
          switch_lsn = WalSummarizerSwitchPoint(current_tli[0], tles, new_num_descendant_tlis, new_descendant_tlis);
          MemoryContextSwitchTo(context);
          // Free any old array of descendant TLIs and install the new
          // values.
          if (descendant_tlis !== null) {
            pfree(typed(descendant_tlis, "u32"));
          }
          num_descendant_tlis = new_num_descendant_tlis[0];
          descendant_tlis = new_descendant_tlis[0];
          // Debug message.
          ereport(14, $c, 418, 'WalSummarizerMain')?.(errmsg_internal("switch point from TLI %u to TLI %u is at %X/%08X", current_tli[0], descendant_tlis[0], shr64(switch_lsn, 32) >>> 0, switch_lsn >>> 0));
        }
        // If we've reached the switch LSN, we can't summarize anything else
        // on this timeline. Switch to the next timeline and go around again,
        // backing up to the exact switch point if we passed it.
        if (switch_lsn !== 0 && current_lsn >= switch_lsn) {
          // Restart summarization from switch point.
          current_tli[0] = descendant_tlis[0];
          current_lsn = switch_lsn;
          // Switch point, if any, and future TLIs, not yet known.
          switch_lsn = InvalidXLogRecPtr;
          num_descendant_tlis = 0;
          pfree(typed(descendant_tlis, "u32"));
          descendant_tlis = null;
          // Update (really, rewind, if needed) state in shared memory.
          LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_EXCLUSIVE);
          WalSummarizerCtl.summarized_lsn = current_lsn;
          WalSummarizerCtl.summarized_tli = current_tli[0];
          WalSummarizerCtl.lsn_is_exact = true;
          WalSummarizerCtl.pending_lsn = current_lsn;
          LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
          continue;
        }
        // Summarize WAL.
        maximum_lsn = switch_lsn !== 0 ? switch_lsn : latest_lsn;
        end_of_summary_lsn = SummarizeWAL(current_tli[0], current_lsn, exact[0], switch_lsn, maximum_lsn, num_descendant_tlis, descendant_tlis);
        // Update state for next loop iteration.
        //
        // Next summary file should start from exactly where this one ended.
        current_lsn = end_of_summary_lsn;
        exact[0] = true;
        // Update state in shared memory.
        LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_EXCLUSIVE);
        WalSummarizerCtl.summarized_lsn = end_of_summary_lsn;
        WalSummarizerCtl.summarized_tli = current_tli[0];
        WalSummarizerCtl.lsn_is_exact = true;
        WalSummarizerCtl.pending_lsn = end_of_summary_lsn;
        LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
        // Wake up anyone waiting for more summary files to be written.
        ConditionVariableBroadcast(WalSummarizerCtl.summary_file_cv);
      }
      throw new Error('unreachable');
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}

/** Get information about the state of the WAL summarizer. */
export function GetWalSummarizerState(summarized_tli: Arr<TimeLineID>, summarized_lsn: Arr<XLogRecPtr>, pending_lsn: Arr<XLogRecPtr>, summarizer_pid: Arr<number>): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_SHARED);
  if (!WalSummarizerCtl.initialized) {
    // If initialized is false, the rest of the structure contents are
    // undefined.
    summarized_tli[0] = 0;
    summarized_lsn[0] = InvalidXLogRecPtr;
    pending_lsn[0] = InvalidXLogRecPtr;
    summarizer_pid[0] = -1;
  } else {
    const summarizer_pgprocno: number = WalSummarizerCtl.summarizer_pgprocno;
    summarized_tli[0] = WalSummarizerCtl.summarized_tli;
    summarized_lsn[0] = WalSummarizerCtl.summarized_lsn;
    if (summarizer_pgprocno === -1) {
      // If the summarizer has exited, the fact that it had processed
      // beyond summarized_lsn is irrelevant now.
      pending_lsn[0] = WalSummarizerCtl.summarized_lsn;
      summarizer_pid[0] = -1;
    } else {
      pending_lsn[0] = WalSummarizerCtl.pending_lsn;
      // We're not fussed about inexact answers here, since they could
      // become stale instantly, so we don't bother taking the lock, but
      // make sure that invalid PID values are normalized to -1.
      summarizer_pid[0] = PGPROC.at(ProcGlobal.allProcs, summarizer_pgprocno).pid;
      if (summarizer_pid[0] <= 0) {
        summarizer_pid[0] = -1;
      }
    }
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
}

/**
 * Get the oldest LSN in this server's timeline history that has not yet been
 * summarized, and update shared memory state as appropriate.
 *
 * If *tli != NULL, it will be set to the TLI for the LSN that is returned.
 *
 * If *lsn_is_exact != NULL, it will be set to true if the returned LSN is
 * necessarily the start of a WAL record and false if it's just the beginning
 * of a WAL segment.
 */
export function GetOldestUnsummarizedLSN(tli: Arr<TimeLineID>, lsn_is_exact: Arr<boolean>): XLogRecPtr {
  const latest_tli = [0];
  let n: number = 0;
  let tles: List = null;
  let unsummarized_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let unsummarized_tli: TimeLineID = 0;
  let should_make_exact: boolean = false;
  let existing_summaries: List = null;
  let lc: ListCell = null;
  const am_wal_summarizer: boolean = MyBackendType === B_WAL_SUMMARIZER;
  // If not summarizing WAL, do nothing.
  if (!summarize_wal) {
    return InvalidXLogRecPtr;
  }
  // If we are not the WAL summarizer process, then we normally just want to
  // read the values from shared memory. However, as an exception, if shared
  // memory hasn't been initialized yet, then we need to do that so that we
  // can read legal values and not remove any WAL too early.
  if (!am_wal_summarizer) {
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_SHARED);
    if (WalSummarizerCtl.initialized) {
      unsummarized_lsn = WalSummarizerCtl.summarized_lsn;
      if (tli !== null) {
        tli[0] = WalSummarizerCtl.summarized_tli;
      }
      if (lsn_is_exact !== null) {
        lsn_is_exact[0] = WalSummarizerCtl.lsn_is_exact;
      }
      LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
      return unsummarized_lsn;
    }
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
  }
  // Find the oldest timeline on which WAL still exists, and the earliest
  // segment for which it exists.
  //
  // Note that we do this every time the WAL summarizer process restarts or
  // recovers from an error, in case the contents of pg_wal have changed
  // under us e.g. if some files were removed, either manually - which
  // shouldn't really happen, but might - or by postgres itself, if
  // summarize_wal was turned off and then back on again.
  GetLatestLSN(latest_tli);
  tles = readTimeLineHistory(latest_tli[0]);
  for (n = list_length(tles) - 1; n >= 0; --n) {
    const tle: TimeLineHistoryEntry = list_nth(tles, n);
    let oldest_segno: XLogSegNo = 0;
    oldest_segno = XLogGetOldestSegno(tle.tli);
    if (oldest_segno !== 0) {
      // Compute oldest LSN that still exists on disk.
      unsummarized_lsn = oldest_segno * wal_segment_size + 0;
      unsummarized_tli = tle.tli;
      break;
    }
  }
  // Don't try to summarize anything older than the end LSN of the newest
  // summary file that exists for this timeline.
  existing_summaries = GetWalSummaries(unsummarized_tli, InvalidXLogRecPtr, InvalidXLogRecPtr);
  for (let lc__state = { l: existing_summaries, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ws: WalSummaryFile = lc.ptr_value;
    if (ws.end_lsn > unsummarized_lsn) {
      unsummarized_lsn = ws.end_lsn;
      should_make_exact = true;
    }
  }
  // It really should not be possible for us to find no WAL.
  if (unsummarized_tli === 0) {
    throw ereport(21, $c, 634, 'GetOldestUnsummarizedLSN')(errcode(2600), errmsg_internal("no WAL found on timeline %u", latest_tli[0]));
  }
  // If we're the WAL summarizer, we always want to store the values we just
  // computed into shared memory, because those are the values we're going
  // to use to drive our operation, and so they are the authoritative
  // values. Otherwise, we only store values into shared memory if shared
  // memory is uninitialized. Our values are not canonical in such a case,
  // but it's better to have something than nothing, to guide WAL retention.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_EXCLUSIVE);
  if (am_wal_summarizer || !WalSummarizerCtl.initialized) {
    WalSummarizerCtl.initialized = true;
    WalSummarizerCtl.summarized_lsn = unsummarized_lsn;
    WalSummarizerCtl.summarized_tli = unsummarized_tli;
    WalSummarizerCtl.lsn_is_exact = should_make_exact;
    WalSummarizerCtl.pending_lsn = unsummarized_lsn;
  } else {
    unsummarized_lsn = WalSummarizerCtl.summarized_lsn;
  }
  // Also return the to the caller as required.
  if (tli !== null) {
    tli[0] = WalSummarizerCtl.summarized_tli;
  }
  if (lsn_is_exact !== null) {
    lsn_is_exact[0] = WalSummarizerCtl.lsn_is_exact;
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
  return unsummarized_lsn;
}

/**
 * Wake up the WAL summarizer process.
 *
 * This might not work, because there's no guarantee that the WAL summarizer
 * process was successfully started, and it also might have started but
 * subsequently terminated. So, under normal circumstances, this will get the
 * latch set, but there's no guarantee.
 */
export function WakeupWalSummarizer(): void {
  let pgprocno: ProcNumber = 0;
  if (WalSummarizerCtl === null) {
    return;
  }
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_SHARED);
  pgprocno = WalSummarizerCtl.summarizer_pgprocno;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
  if (pgprocno !== -1) {
    SetLatch(PGPROC.at(ProcGlobal.allProcs, pgprocno).procLatch);
  }
}

/**
 * Wait until WAL summarization reaches the given LSN, but time out with an
 * error if the summarizer seems to be stick.
 *
 * Returns immediately if summarize_wal is turned off while we wait. Caller
 * is expected to handle this case, if necessary.
 */
export function WaitForWalSummarization(lsn: XLogRecPtr): void {
  let initial_time: TimestampTz = 0n;
  let cycle_time: TimestampTz = 0n;
  let current_time: TimestampTz = 0n;
  let prior_pending_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let deadcycles: number = 0;
  initial_time = cycle_time = GetCurrentTimestamp();
  while (true) {
    let timeout_in_ms: number = 10000;
    let summarized_lsn: XLogRecPtr = 0;
    let pending_lsn: XLogRecPtr = 0;
    CHECK_FOR_INTERRUPTS();
    // If WAL summarization is disabled while we're waiting, give up.
    if (!summarize_wal) {
      return;
    }
    // If the LSN summarized on disk has reached the target value, stop.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_SHARED);
    summarized_lsn = WalSummarizerCtl.summarized_lsn;
    pending_lsn = WalSummarizerCtl.pending_lsn;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
    // If WAL summarization has progressed sufficiently, stop waiting.
    if (summarized_lsn >= lsn) {
      break;
    }
    // Recheck current time.
    current_time = GetCurrentTimestamp();
    // Have we finished the current cycle of waiting?
    if (TimestampDifferenceMilliseconds(cycle_time, current_time) >= timeout_in_ms) {
      let elapsed_seconds: number = 0;
      // Begin new wait cycle.
      cycle_time = BigInt.asIntN(64, cycle_time + BigInt.asIntN(64, BigInt(timeout_in_ms) * 1000n));
      // Keep track of the number of cycles during which there has been
      // no progression of pending_lsn. If pending_lsn is not advancing,
      // that means that not only are no new files appearing on disk,
      // but we're not even incorporating new records into the in-memory
      // state.
      if (pending_lsn > prior_pending_lsn) {
        prior_pending_lsn = pending_lsn;
        deadcycles = 0;
      } else {
        ++deadcycles;
      }
      // If we've managed to wait for an entire minute without the WAL
      // summarizer absorbing a single WAL record, error out; probably
      // something is wrong.
      //
      // We could consider also erroring out if the summarizer is taking
      // too long to catch up, but it's not clear what rate of progress
      // would be acceptable and what would be too slow. So instead, we
      // just try to error out in the case where there's no progress at
      // all. That seems likely to catch a reasonable number of the
      // things that can go wrong in practice (e.g. the summarizer
      // process is completely hung, say because somebody hooked up a
      // debugger to it or something) without giving up too quickly when
      // the system is just slow.
      if (deadcycles >= 6) {
        throw ereport(21, $c, 778, 'WaitForWalSummarization')(errcode(325), errmsg("WAL summarization is not progressing"), errdetail("Summarization is needed through %X/%08X, but is stuck at %X/%08X on disk and %X/%08X in memory.", shr64(lsn, 32) >>> 0, lsn >>> 0, shr64(summarized_lsn, 32) >>> 0, summarized_lsn >>> 0, shr64(pending_lsn, 32) >>> 0, pending_lsn >>> 0));
      }
      // Otherwise, just let the user know what's happening.
      elapsed_seconds = Math.trunc(TimestampDifferenceMilliseconds(initial_time, current_time) / 1000);
      ereport(19, $c, 793, 'WaitForWalSummarization')?.(errcode(325), errmsg_plural($("still waiting for WAL summarization through %X/%08X after %ld second"), $("still waiting for WAL summarization through %X/%08X after %ld seconds"), elapsed_seconds, shr64(lsn, 32) >>> 0, lsn >>> 0, elapsed_seconds), errdetail("Summarization has reached %X/%08X on disk and %X/%08X in memory.", shr64(summarized_lsn, 32) >>> 0, summarized_lsn >>> 0, shr64(pending_lsn, 32) >>> 0, pending_lsn >>> 0));
    }
    // Align the wait time to prevent drift. This doesn't really matter,
    // but we'd like the warnings about how long we've been waiting to say
    // 10 seconds, 20 seconds, 30 seconds, 40 seconds ... without ever
    // drifting to something that is not a multiple of ten.
    timeout_in_ms -= TimestampDifferenceMilliseconds(cycle_time, current_time);
    // Wait and see.
    ConditionVariableTimedSleep(WalSummarizerCtl.summary_file_cv, timeout_in_ms, WAIT_EVENT_WAL_SUMMARY_READY);
  }
  ConditionVariableCancelSleep();
}

/**
 * On exit, update shared memory to make it clear that we're no longer
 * running.
 */
export function WalSummarizerShutdown(code: number, arg: Datum): void {
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_EXCLUSIVE);
  WalSummarizerCtl.summarizer_pgprocno = -1;
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
}

/**
 * Get the latest LSN that is eligible to be summarized, and set *tli to the
 * corresponding timeline.
 */
export function GetLatestLSN(tli: Arr<TimeLineID>): XLogRecPtr {
  if (!RecoveryInProgress()) {
    // Don't summarize WAL before it's flushed.
    return GetFlushRecPtr(tli);
  } else {
    let flush_lsn: XLogRecPtr = 0;
    const flush_tli = [0];
    let replay_lsn: XLogRecPtr = 0;
    const replay_tli = [0];
    let insert_tli: TimeLineID = 0;
    // After the insert TLI has been set and before the control file has
    // been updated to show the DB in production, RecoveryInProgress()
    // will return true, because it's not yet safe for all backends to
    // begin writing WAL. However, replay has already ceased, so from our
    // point of view, recovery is already over. We should summarize up to
    // where replay stopped and then prepare to resume at the start of the
    // insert timeline.
    if ((insert_tli = GetWALInsertionTimeLineIfSet()) !== 0) {
      tli[0] = insert_tli;
      return GetXLogReplayRecPtr(null);
    }
    // What we really want to know is how much WAL has been flushed to
    // disk, but the only flush position available is the one provided by
    // the walreceiver, which may not be running, because this could be
    // crash recovery or recovery via restore_command. So use either the
    // WAL receiver's flush position or the replay position, whichever is
    // further ahead, on the theory that if the WAL has been replayed then
    // it must also have been flushed to disk.
    flush_lsn = GetWalRcvFlushRecPtr(null, flush_tli);
    replay_lsn = GetXLogReplayRecPtr(replay_tli);
    if (flush_lsn > replay_lsn) {
      tli[0] = flush_tli[0];
      return flush_lsn;
    } else {
      tli[0] = replay_tli[0];
      return replay_lsn;
    }
  }
}

/**
 * Compute the LSN at which we switched from current_tli to some later timeline.
 * 'tles' must be the timeline history of the latest timeline.
 *
 * As a side effect, we set *num_descendant_tlis to the number of later TLIs that
 * appear in the timeline history, and *descendant_tlis to an array of those TLIs,
 * starting with immediate successor of current_tli.
 */
export function WalSummarizerSwitchPoint(current_tli: TimeLineID, tles: List, num_descendant_tlis: Arr<number>, descendant_tlis: Arr<Arr<TimeLineID>>): XLogRecPtr {
  let switch_lsn: XLogRecPtr = InvalidXLogRecPtr;
  let count: number = 0;
  // Find the switch point and, at the same time, count the number of TLIs
  // in this history that are descendants of that TLI.
  {
    let tle: TimeLineHistoryEntry = null;
    let tle__outerloop: TimeLineHistoryEntry = intPtr(1);
    for (; tle__outerloop; tle__outerloop = null) {
      for (let tle__state = { l: tles, i: 0 } as ForEachState; tle__state.l !== null && tle__state.i < tle__state.l.length && (tle = ListCell.at(tle__state.l.elements, tle__state.i).ptr_value, true); tle__state.i++) {
        if (tle.tli === current_tli) {
          switch_lsn = tle.end;
          break;
        }
        ++count;
      }
    }
  }
  // Sanity checks.
  if (switch_lsn === 0) {
    throw ereport(21, $c, 925, 'WalSummarizerSwitchPoint')(errmsg("requested timeline %u is not in this server's history", current_tli));
  }
  if (count === 0) {
    throw elog(21, $c, 929, 'WalSummarizerSwitchPoint')("cannot compute switch point for current TLI %u", current_tli);
  }
  // Generate an array of TLIs that are part of this history and descendants
  // of current_tli. The TLE list starts with the newest timeline and works
  // backward toward older timelines; we want the opposite ordering.
  num_descendant_tlis[0] = count;
  descendant_tlis[0] = numbers(Uint32Array, count);
  for (let i: number = 0; i < count; ++i) {
    let tle: TimeLineHistoryEntry = null;
    tle = list_nth(tles, count - i - 1);
    descendant_tlis[0][i] = tle.tli;
  }
  // Return value is the switchpoint.
  return switch_lsn;
}

/** Interrupt handler for main loop of WAL summarizer process. */
export function ProcessWalSummarizerInterrupts(): void {
  if (ProcSignalBarrierPending) {
    ProcessProcSignalBarrier();
  }
  if (ConfigReloadPending) {
    set_ConfigReloadPending(0);
    ProcessConfigFile(PGC_SIGHUP);
  }
  if (ShutdownRequestPending !== 0 || !summarize_wal) {
    ereport(14, $c, 967, 'ProcessWalSummarizerInterrupts')?.(errmsg_internal("WAL summarizer shutting down"));
    proc_exit(0);
  }
  // Perform logging of memory contexts of this process
  if (LogMemoryContextPending) {
    ProcessLogMemoryContextInterrupt();
  }
}

/**
 * Summarize a range of WAL records on a single timeline.
 *
 * 'tli' is the timeline to be summarized.
 *
 * 'start_lsn' is the point at which we should start summarizing. If this
 * value comes from the end LSN of the previous record as returned by the
 * xlogreader machinery, 'exact' should be true; otherwise, 'exact' should
 * be false, and this function will search forward for the start of a valid
 * WAL record.
 *
 * 'switch_lsn' is the point at which we should switch to a later timeline,
 * if we're summarizing a historic timeline.
 *
 * 'maximum_lsn' identifies the point beyond which we can't count on being
 * able to read any more WAL. It should be the switch point when reading a
 * historic timeline, or the most-recently-measured end of WAL when reading
 * the current timeline.
 *
 * The return value is the LSN at which the WAL summary actually ends. Most
 * often, a summary file ends because we notice that a checkpoint has
 * occurred and reach the redo pointer of that checkpoint, but sometimes
 * we stop for other reasons, such as a timeline switch.
 */
export function SummarizeWAL(tli: TimeLineID, start_lsn: XLogRecPtr, exact: boolean, switch_lsn: XLogRecPtr, maximum_lsn: XLogRecPtr, num_descendant_tlis: number, descendant_tlis: Arr<TimeLineID>): XLogRecPtr {
  let private_data: SummarizerReadLocalXLogPrivate = null;
  let xlogreader: XLogReaderState = null;
  let summary_start_lsn: XLogRecPtr = 0;
  let summary_end_lsn: XLogRecPtr = switch_lsn;
  const brtab: BlockRefTable = CreateEmptyBlockRefTable();
  let fast_forward: boolean = true;
  const errormsg = [null] as Arr<Ptr>;
  // Initialize private data for xlogreader.
  private_data = new SummarizerReadLocalXLogPrivate();
  private_data.tli = tli;
  private_data.historic = switch_lsn !== 0;
  private_data.read_upto = maximum_lsn;
  private_data.num_descendant_tlis = num_descendant_tlis;
  private_data.descendant_tlis = descendant_tlis;
  // Create xlogreader.
  xlogreader = XLogReaderAllocate(wal_segment_size, null, struct(XLogReaderRoutine, { page_read: summarizer_read_local_xlog_page, segment_open: summarizer_wal_segment_open, segment_close: wal_segment_close }), private_data);
  if (xlogreader === null) {
    throw ereport(21, $c, 1032, 'SummarizeWAL')(errcode(8389), errmsg("out of memory"), errdetail("Failed while allocating a WAL reading processor."));
  }
  // When exact = false, we're starting from an arbitrary point in the WAL
  // and must search forward for the start of the next record.
  //
  // When exact = true, start_lsn should be either the LSN where a record
  // begins, or the LSN of a page where the page header is immediately
  // followed by the start of a new record. XLogBeginRead should tolerate
  // either case.
  //
  // We need to allow for both cases because the behavior of xlogreader
  // varies. When a record spans two or more xlog pages, the ending LSN
  // reported by xlogreader will be the starting LSN of the following
  // record, but when an xlog page boundary falls between two records, the
  // end LSN for the first will be reported as the first byte of the
  // following page. We can't know until we read that page how large the
  // header will be, but we'll have to skip over it to find the next record.
  if (exact) {
    // Even if start_lsn is the beginning of a page rather than the
    // beginning of the first record on that page, we should still use it
    // as the start LSN for the summary file. That's because we detect
    // missing summary files by looking for cases where the end LSN of one
    // file is less than the start LSN of the next file. When only a page
    // header is skipped, nothing has been missed.
    XLogBeginRead(xlogreader, start_lsn);
    summary_start_lsn = start_lsn;
  } else {
    summary_start_lsn = XLogFindNextRecord(xlogreader, start_lsn, errormsg);
    if (summary_start_lsn === 0) {
      // If we hit end-of-WAL while trying to find the next valid
      // record, we must be on a historic timeline that has no valid
      // records that begin after start_lsn and before end of WAL.
      if (private_data.end_of_wal) {
        ereport(14, $c, 1079, 'SummarizeWAL')?.(errmsg_internal("could not read WAL from timeline %u at %X/%08X: end of WAL at %X/%08X", tli, shr64(start_lsn, 32) >>> 0, start_lsn >>> 0, shr64(private_data.read_upto, 32) >>> 0, private_data.read_upto >>> 0));
        // The timeline ends at or after start_lsn, without containing
        // any records. Thus, we must make sure the main loop does not
        // iterate. If start_lsn is the end of the timeline, then we
        // won't actually emit an empty summary file, but otherwise,
        // we must, to capture the fact that the LSN range in question
        // contains no interesting WAL records.
        summary_start_lsn = start_lsn;
        summary_end_lsn = private_data.read_upto;
        switch_lsn = xlogreader.EndRecPtr;
      } else {
        if (errormsg[0]) {
          throw ereport(21, $c, 1100, 'SummarizeWAL')(errmsg("could not find a valid record after %X/%08X: %s", shr64(start_lsn, 32) >>> 0, start_lsn >>> 0, errormsg[0]));
        } else {
          throw ereport(21, $c, 1104, 'SummarizeWAL')(errmsg("could not find a valid record after %X/%08X", shr64(start_lsn, 32) >>> 0, start_lsn >>> 0));
        }
      }
    }
    // We shouldn't go backward.
  }
  // Main loop: read xlog records one by one.
  while (true) {
    let block_id: number = 0;
    let record: XLogRecord = null;
    let rmid: number = 0;
    ProcessWalSummarizerInterrupts();
    // We shouldn't go backward.
    // Now read the next record.
    record = XLogReadRecord(xlogreader, errormsg);
    if (record === null) {
      if (private_data.end_of_wal) {
        // This timeline must be historic and must end before we were
        // able to read a complete record.
        ereport(14, $c, 1138, 'SummarizeWAL')?.(errmsg_internal("could not read WAL from timeline %u at %X/%08X: end of WAL at %X/%08X", tli, shr64(xlogreader.EndRecPtr, 32) >>> 0, xlogreader.EndRecPtr >>> 0, shr64(private_data.read_upto, 32) >>> 0, private_data.read_upto >>> 0));
        // Summary ends at end of WAL.
        summary_end_lsn = private_data.read_upto;
        break;
      }
      if (errormsg[0]) {
        throw ereport(21, $c, 1148, 'SummarizeWAL')(errcode_for_file_access(), errmsg("could not read WAL from timeline %u at %X/%08X: %s", tli, shr64(xlogreader.EndRecPtr, 32) >>> 0, xlogreader.EndRecPtr >>> 0, errormsg[0]));
      } else {
        throw ereport(21, $c, 1154, 'SummarizeWAL')(errcode_for_file_access(), errmsg("could not read WAL from timeline %u at %X/%08X", tli, shr64(xlogreader.EndRecPtr, 32) >>> 0, xlogreader.EndRecPtr >>> 0));
      }
    }
    // We shouldn't go backward.
    if (switch_lsn !== 0 && xlogreader.ReadRecPtr >= switch_lsn) {
      // Whoops! We've read a record that *starts* after the switch LSN,
      // contrary to our goal of reading only until we hit the first
      // record that ends at or after the switch LSN. Pretend we didn't
      // read it after all by bailing out of this loop right here,
      // before we do anything with this record.
      //
      // This can happen because the last record before the switch LSN
      // might be continued across multiple pages, and then we might
      // come to a page with XLP_FIRST_IS_OVERWRITE_CONTRECORD set. In
      // that case, the record that was continued across multiple pages
      // is incomplete and will be disregarded, and the read will
      // restart from the beginning of the page that is flagged
      // XLP_FIRST_IS_OVERWRITE_CONTRECORD.
      //
      // If this case occurs, we can fairly say that the current summary
      // file ends at the switch LSN exactly. The first record on the
      // page marked XLP_FIRST_IS_OVERWRITE_CONTRECORD will be
      // discovered when generating the next summary file.
      summary_end_lsn = switch_lsn;
      break;
    }
    // Certain types of records require special handling. Redo points and
    // shutdown checkpoints trigger creation of new summary files and can
    // also cause us to enter or exit "fast forward" mode. Other types of
    // records can require special updates to the block reference table.
    rmid = xlogreader.record.header.xl_rmid;
    if (rmid === RM_XLOG_ID) {
      const new_fast_forward = [false];
      // If we've already processed some WAL records when we hit a redo
      // point or shutdown checkpoint, then we stop summarization before
      // including this record in the current file, so that it will be
      // the first record in the next file.
      //
      // When we hit one of those record types as the first record in a
      // file, we adjust our notion of whether we're fast-forwarding.
      // Any WAL generated with wal_level=minimal must be skipped
      // without actually generating any summary file, because an
      // incremental backup that crosses such WAL would be unsafe.
      if (SummarizeXlogRecord(xlogreader, new_fast_forward)) {
        if (xlogreader.ReadRecPtr > summary_start_lsn) {
          summary_end_lsn = xlogreader.ReadRecPtr;
          break;
        } else {
          fast_forward = new_fast_forward[0];
        }
      }
    } else if (!fast_forward) {
      // This switch handles record types that require extra updates to
      // the contents of the block reference table.
      switch (rmid) {
        case RM_DBASE_ID:
          SummarizeDbaseRecord(xlogreader, brtab);
          break;
        case RM_SMGR_ID:
          SummarizeSmgrRecord(xlogreader, brtab);
          break;
        case RM_XACT_ID:
          SummarizeXactRecord(xlogreader, brtab);
          break;
      }
    }
    // If we're in fast-forward mode, we don't really need to do anything.
    // Otherwise, feed block references from xlog record to block
    // reference table.
    if (!fast_forward) {
      for (block_id = 0; block_id <= xlogreader.record.max_block_id; block_id++) {
        const forknum = [0];
        const blocknum = [0];
        const rlocator = RelFileLocator.alloc();
        if (!XLogRecGetBlockTagExtended(xlogreader, block_id & 0xff, rlocator, forknum, blocknum, null)) {
          continue;
        }
        // As we do elsewhere, ignore the FSM fork, because it's not
        // fully WAL-logged.
        if ((forknum[0] | 0) !== FSM_FORKNUM) {
          BlockRefTableMarkBlockModified(brtab, rlocator, forknum[0], blocknum[0]);
        }
      }
    }
    // Update our notion of where this summary file ends.
    summary_end_lsn = xlogreader.EndRecPtr;
    // Also update shared memory.
    LWLockAcquire(LWLockPadded.at(MainLWLockArray, 49).lock, LW_EXCLUSIVE);
    WalSummarizerCtl.pending_lsn = summary_end_lsn;
    LWLockRelease(LWLockPadded.at(MainLWLockArray, 49).lock);
    // If we have a switch LSN and have reached it, stop before reading
    // the next record.
    if (switch_lsn !== 0 && xlogreader.EndRecPtr >= switch_lsn) {
      break;
    }
  }
  // Destroy xlogreader.
  pfree(xlogreader.private_data);
  XLogReaderFree(xlogreader);
  // If a timeline switch occurs, we may fail to make any progress at all
  // before exiting the loop above. If that happens, we don't write a WAL
  // summary file at all. We can also skip writing a file if we're in
  // fast-forward mode.
  if (summary_end_lsn > summary_start_lsn && !fast_forward) {
    const temp_path = newBytes(1024);
    // Generate temporary and final path name.
    pg_snprintf(temp_path, MAXPGPATH, "pg_wal/summaries/temp.summary");
    const final_path = newBytes(1024);
    pg_snprintf(final_path, MAXPGPATH, "pg_wal/summaries/%08X%08X%08X%08X%08X.summary", tli, shr64(summary_start_lsn, 32) >>> 0, summary_start_lsn >>> 0, shr64(summary_end_lsn, 32) >>> 0, summary_end_lsn >>> 0);
    const io = new WalSummaryIO();
    // Open the temporary file for writing.
    io.filepos = 0;
    io.file = PathNameOpenFile(temp_path, O_WRONLY | O_CREAT | O_TRUNC);
    if (io.file < 0) {
      throw ereport(21, $c, 1315, 'SummarizeWAL')(errcode_for_file_access(), errmsg("could not create file \"%s\": %m", temp_path));
    }
    // Write the data.
    WriteBlockRefTable(brtab, WriteWalSummary, io);
    // Close temporary file and shut down xlogreader.
    FileClose(io.file);
    // Tell the user what we did.
    ereport(14, $c, 1326, 'SummarizeWAL')?.(errmsg_internal("summarized WAL on TLI %u from %X/%08X to %X/%08X", tli, shr64(summary_start_lsn, 32) >>> 0, summary_start_lsn >>> 0, shr64(summary_end_lsn, 32) >>> 0, summary_end_lsn >>> 0));
    // Durably rename the new summary into place.
    durable_rename(temp_path, final_path, ERROR);
  }
  // If we skipped a non-zero amount of WAL, log a debug message.
  if (summary_end_lsn > summary_start_lsn && fast_forward) {
    ereport(14, $c, 1338, 'SummarizeWAL')?.(errmsg_internal("skipped summarizing WAL on TLI %u from %X/%08X to %X/%08X", tli, shr64(summary_start_lsn, 32) >>> 0, summary_start_lsn >>> 0, shr64(summary_end_lsn, 32) >>> 0, summary_end_lsn >>> 0));
  }
  return summary_end_lsn;
}

/** Special handling for WAL records with RM_DBASE_ID. */
export function SummarizeDbaseRecord(xlogreader: XLogReaderState, brtab: BlockRefTable): void {
  const info: number = (xlogreader.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  // We use relfilenode zero for a given database OID and tablespace OID to
  // indicate that all relations with that pair of IDs have been recreated
  // if they exist at all. Effectively, we're setting a limit block of 0 for
  // all such relfilenodes.
  //
  // Technically, this special handling is only needed in the case of
  // XLOG_DBASE_CREATE_FILE_COPY, because that can create a whole bunch of
  // relation files in a directory without logging anything specific to each
  // one. If we didn't mark the whole DB OID/TS OID combination in some way,
  // then a tablespace that was dropped after the reference backup and
  // recreated using the FILE_COPY method prior to the incremental backup
  // would look just like one that was never touched at all, which would be
  // catastrophic.
  //
  // But it seems best to adopt this treatment for all records that drop or
  // create a DB OID/TS OID combination. That's similar to how we treat the
  // limit block for individual relations, and it's an extra layer of safety
  // here. We can never lose data by marking more stuff as needing to be
  // backed up in full.
  if (info === XLOG_DBASE_CREATE_FILE_COPY) {
    let xlrec: xl_dbase_create_file_copy_rec = null;
    xlrec = xl_dbase_create_file_copy_rec.of(xlogreader.record.main_data);
    const rlocator = RelFileLocator.alloc();
    rlocator.spcOid = xlrec.tablespace_id;
    rlocator.dbOid = xlrec.db_id;
    rlocator.relNumber = 0;
    BlockRefTableSetLimitBlock(brtab, rlocator, MAIN_FORKNUM, 0);
  } else if (info === XLOG_DBASE_CREATE_WAL_LOG) {
    let xlrec: xl_dbase_create_wal_log_rec = null;
    xlrec = xl_dbase_create_wal_log_rec.of(xlogreader.record.main_data);
    const rlocator = RelFileLocator.alloc();
    rlocator.spcOid = xlrec.tablespace_id;
    rlocator.dbOid = xlrec.db_id;
    rlocator.relNumber = 0;
    BlockRefTableSetLimitBlock(brtab, rlocator, MAIN_FORKNUM, 0);
  } else if (info === XLOG_DBASE_DROP) {
    let xlrec: xl_dbase_drop_rec = null;
    let i: number = 0;
    xlrec = xl_dbase_drop_rec.of(xlogreader.record.main_data);
    const rlocator = RelFileLocator.alloc();
    rlocator.dbOid = xlrec.db_id;
    rlocator.relNumber = 0;
    for (i = 0; i < xlrec.ntablespaces; ++i) {
      rlocator.spcOid = xlrec.tablespace_ids$at(i);
      BlockRefTableSetLimitBlock(brtab, rlocator, MAIN_FORKNUM, 0);
    }
  }
}

/** Special handling for WAL records with RM_SMGR_ID. */
export function SummarizeSmgrRecord(xlogreader: XLogReaderState, brtab: BlockRefTable): void {
  const info: number = (xlogreader.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  if (info === XLOG_SMGR_CREATE) {
    let xlrec: xl_smgr_create = null;
    // If a new relation fork is created on disk, there is no point
    // tracking anything about which blocks have been modified, because
    // the whole thing will be new. Hence, set the limit block for this
    // fork to 0.
    //
    // Ignore the FSM fork, which is not fully WAL-logged.
    xlrec = xl_smgr_create.of(xlogreader.record.main_data);
    if ((xlrec.forkNum | 0) !== FSM_FORKNUM) {
      BlockRefTableSetLimitBlock(brtab, xlrec, xlrec.forkNum, 0);
    }
  } else if (info === XLOG_SMGR_TRUNCATE) {
    let xlrec: xl_smgr_truncate = null;
    xlrec = xl_smgr_truncate.of(xlogreader.record.main_data);
    // If a relation fork is truncated on disk, there is no point in
    // tracking anything about block modifications beyond the truncation
    // point.
    //
    // We ignore SMGR_TRUNCATE_FSM here because the FSM isn't fully
    // WAL-logged and thus we can't track modified blocks for it anyway.
    if ((xlrec.flags & SMGR_TRUNCATE_HEAP) !== 0) {
      BlockRefTableSetLimitBlock(brtab, xlrec.rlocator, MAIN_FORKNUM, xlrec.blkno);
    }
    if ((xlrec.flags & SMGR_TRUNCATE_VM) !== 0) {
      const vmlimit: BlockNumber = visibilitymap_truncation_length(xlrec.blkno);
      BlockRefTableSetLimitBlock(brtab, xlrec.rlocator, VISIBILITYMAP_FORKNUM, vmlimit);
      // visibilitymap_prepare_truncate() may clear trailing bits in the
      // last remaining VM page without WAL-logging the page.  Mark it
      // as modified so that incremental backups include its current
      // contents. Do this even at a VM page boundary, where no bits
      // need clearing.
      if (vmlimit > 0) {
        BlockRefTableMarkBlockModified(brtab, xlrec.rlocator, VISIBILITYMAP_FORKNUM, (vmlimit - 1) >>> 0);
      }
    }
  }
}

/** Special handling for WAL records with RM_XACT_ID. */
export function SummarizeXactRecord(xlogreader: XLogReaderState, brtab: BlockRefTable): void {
  const info: number = (xlogreader.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  const xact_info: number = (info & XLOG_XACT_OPMASK) & 0xff;
  if (xact_info === XLOG_XACT_COMMIT || xact_info === XLOG_XACT_COMMIT_PREPARED) {
    const xlrec: xl_xact_commit = xl_xact_commit.of(xlogreader.record.main_data);
    let i: number = 0;
    const parsed = xl_xact_parsed_commit.alloc();
    // Don't track modified blocks for any relations that were removed on
    // commit.
    ParseCommitRecord(xlogreader.record.header.xl_info, xlrec, parsed);
    for (i = 0; i < parsed.nrels; ++i) {
      let forknum: ForkNumber = 0;
      for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; ++forknum) {
        if ((forknum | 0) !== FSM_FORKNUM) {
          BlockRefTableSetLimitBlock(brtab, RelFileLocator.at(parsed.xlocators, i), forknum, 0);
        }
      }
    }
  } else if (xact_info === XLOG_XACT_ABORT || xact_info === XLOG_XACT_ABORT_PREPARED) {
    const xlrec: xl_xact_abort = xl_xact_abort.of(xlogreader.record.main_data);
    let i: number = 0;
    const parsed = xl_xact_parsed_abort.alloc();
    // Don't track modified blocks for any relations that were removed on
    // abort.
    ParseAbortRecord(xlogreader.record.header.xl_info, xlrec, parsed);
    for (i = 0; i < parsed.nrels; ++i) {
      let forknum: ForkNumber = 0;
      for (forknum = 0; (forknum | 0) <= MAX_FORKNUM; ++forknum) {
        if ((forknum | 0) !== FSM_FORKNUM) {
          BlockRefTableSetLimitBlock(brtab, RelFileLocator.at(parsed.xlocators, i), forknum, 0);
        }
      }
    }
  }
}

/**
 * Special handling for WAL records with RM_XLOG_ID.
 *
 * The return value is true if WAL summarization should stop before this
 * record and false otherwise. When the return value is true,
 * *new_fast_forward indicates whether future processing should be done
 * in fast forward mode (i.e. read WAL without emitting summaries) or not.
 */
export function SummarizeXlogRecord(xlogreader: XLogReaderState, new_fast_forward: Arr<boolean>): boolean {
  const info: number = (xlogreader.record.header.xl_info & ~XLR_INFO_MASK) & 0xff;
  let record_wal_level: number = 0;
  if (info === XLOG_CHECKPOINT_REDO) {
    const xlrec = xl_checkpoint_redo.alloc();
    // Payload is wal_level at the time record was written.
    memcpy(xlrec, xlogreader.record.main_data, xl_checkpoint_redo.$size);
    record_wal_level = xlrec.wal_level;
  } else if (info === XLOG_CHECKPOINT_SHUTDOWN) {
    const rec_ckpt = CheckPoint.alloc();
    // Extract wal_level at time record was written from payload.
    memcpy(rec_ckpt, xlogreader.record.main_data, CheckPoint.$size);
    record_wal_level = rec_ckpt.wal_level;
  } else if (info === XLOG_PARAMETER_CHANGE) {
    const xlrec = xl_parameter_change.alloc();
    // Extract wal_level at time record was written from payload.
    memcpy(xlrec, xlogreader.record.main_data, xl_parameter_change.$size);
    record_wal_level = xlrec.wal_level;
  } else if (info === XLOG_END_OF_RECOVERY) {
    const xlrec = xl_end_of_recovery.alloc();
    // Extract wal_level at time record was written from payload.
    memcpy(xlrec, xlogreader.record.main_data, xl_end_of_recovery.$size);
    record_wal_level = xlrec.wal_level;
  } else {
    // No special handling required. Return false.
    return false;
  }
  // Redo can only begin at an XLOG_CHECKPOINT_REDO or
  // XLOG_CHECKPOINT_SHUTDOWN record, so we want WAL summarization to begin
  // at those points. Hence, when those records are encountered, return
  // true, so that we stop just before summarizing either of those records.
  //
  // We also reach here if we just saw XLOG_END_OF_RECOVERY or
  // XLOG_PARAMETER_CHANGE. These are not places where recovery can start,
  // but they're still relevant here. A new timeline can begin with
  // XLOG_END_OF_RECOVERY, so we need to confirm the WAL level at that
  // point; and a restart can provoke XLOG_PARAMETER_CHANGE after an
  // intervening change to postgresql.conf, which might force us to stop
  // summarizing.
  new_fast_forward[0] = record_wal_level === WAL_LEVEL_MINIMAL;
  return true;
}

/**
 * Similar to wal_segment_open, but checks for a file on any descendant timelines
 * known to us if no file is found on the requested timeline.
 */
export function summarizer_wal_segment_open(state_: XLogReaderState, nextSegNo: XLogSegNo, tli_p: Arr<TimeLineID>): void {
  const private_data: SummarizerReadLocalXLogPrivate = state_.private_data;
  let count: number = 0;
  let tli: TimeLineID = tli_p[0];
  const path = newBytes(1024);
  for (;;) {
    XLogFilePath(path, tli, nextSegNo, state_.segcxt.ws_segsize);
    state_.seg.ws_file = BasicOpenFile(path, O_RDONLY | PG_BINARY);
    if (state_.seg.ws_file >= 0) {
      tli_p[0] = tli;
      return;
    }
    // If the error is anything other than file-not-found, complain at
    // once.
    if (errno !== ENOENT) {
      throw ereport(21, $c, 1635, 'summarizer_wal_segment_open')(errcode_for_file_access(), errmsg("could not open file \"%s\": %m", path));
    }
    // Try other timelines, if any remain.
    if (count >= private_data.num_descendant_tlis) {
      break;
    }
    tli = private_data.descendant_tlis[count];
    ++count;
  }
  // Complain about the originally requested filename.
  XLogFilePath(path, tli_p[0], nextSegNo, state_.segcxt.ws_segsize);
  throw ereport(21, $c, 1649, 'summarizer_wal_segment_open')(errcode_for_file_access(), errmsg("requested WAL segment %s has already been removed", path));
}

/**
 * Similar to read_local_xlog_page, but limited to read from one particular
 * timeline. If the end of WAL is reached, it will wait for more if reading
 * from the current timeline, or give up if reading from a historic timeline.
 * In the latter case, it will also set private_data->end_of_wal = true.
 *
 * Caller must set private_data->tli to the TLI of interest,
 * private_data->read_upto to the lowest LSN that is not known to be safe
 * to read on that timeline, and private_data->historic to true if and only
 * if the timeline is not the current timeline. This function will update
 * private_data->read_upto and private_data->historic if more WAL appears
 * on the current timeline or if the current timeline becomes historic.
 */
export function summarizer_read_local_xlog_page(state_: XLogReaderState, targetPagePtr: XLogRecPtr, reqLen: number, targetRecPtr: XLogRecPtr, cur_page: Ptr): number {
  let count: number = 0;
  let private_data: SummarizerReadLocalXLogPrivate = null;
  ProcessWalSummarizerInterrupts();
  private_data = state_.private_data;
  while (true) {
    if (targetPagePtr + XLOG_BLCKSZ <= private_data.read_upto) {
      // more than one block available; read only that block, have
      // caller come back if they need more.
      count = XLOG_BLCKSZ;
      break;
    } else if (targetPagePtr + reqLen > private_data.read_upto) {
      // We don't seem to have enough data.
      if (private_data.historic) {
        // This is a historic timeline, so there will never be any
        // more data than we have currently.
        private_data.end_of_wal = true;
        return -1;
      } else {
        let latest_lsn: XLogRecPtr = 0;
        const latest_tli = [0];
        // This is - or at least was up until very recently - the
        // current timeline, so more data might show up.  Delay here
        // so we don't tight-loop.
        ProcessWalSummarizerInterrupts();
        summarizer_wait_for_wal();
        // Recheck end-of-WAL.
        latest_lsn = GetLatestLSN(latest_tli);
        if (private_data.tli === latest_tli[0]) {
          // Still the current timeline, update max LSN.
          private_data.read_upto = latest_lsn;
        } else {
          const tles: List = readTimeLineHistory(latest_tli[0]);
          let switchpoint: XLogRecPtr = 0;
          // The timeline we're scanning is no longer the latest
          // one. Figure out when it ended.
          private_data.historic = true;
          switchpoint = tliSwitchPoint(private_data.tli, tles, null);
          // Allow reads up to exactly the switch point.
          //
          // It's possible that this will cause read_upto to move
          // backwards, because we might have been promoted before
          // reaching the end of the previous timeline. In that
          // case, the next loop iteration will likely conclude that
          // we've reached end of WAL.
          private_data.read_upto = switchpoint;
          // Debugging output.
          ereport(14, $c, 1751, 'summarizer_read_local_xlog_page')?.(errmsg_internal("timeline %u became historic, can read up to %X/%08X", private_data.tli, shr64(private_data.read_upto, 32) >>> 0, private_data.read_upto >>> 0));
        }
        // Go around and try again.
      }
    } else {
      // enough bytes available to satisfy the request
      count = private_data.read_upto - targetPagePtr | 0;
      break;
    }
  }
  const errinfo = new WALReadError();
  if (!WALRead(state_, cur_page, targetPagePtr, count, private_data.tli, errinfo)) {
    WALReadRaiseError(errinfo);
  }
  // Track that we read a page, for sleep time calculation.
  ++pages_read_since_last_sleep;
  // number of valid bytes in the buffer
  return count;
}

/**
 * Sleep for long enough that we believe it's likely that more WAL will
 * be available afterwards.
 */
export function summarizer_wait_for_wal(): void {
  if (pages_read_since_last_sleep === 0) {
    // No pages were read since the last sleep, so double the sleep time,
    // but not beyond the maximum allowable value.
    sleep_quanta = sleep_quanta * 2 < 150 ? sleep_quanta * 2 : 150;
  } else if (pages_read_since_last_sleep > 1) {
    // Multiple pages were read since the last sleep, so reduce the sleep
    // time.
    //
    // A large burst of activity should be able to quickly reduce the
    // sleep time to the minimum, but we don't want a handful of extra WAL
    // records to provoke a strong reaction. We choose to reduce the sleep
    // time by 1 quantum for each page read beyond the first, which is a
    // fairly arbitrary way of trying to be reactive without overreacting.
    if (pages_read_since_last_sleep > sleep_quanta - 1) {
      sleep_quanta = 1;
    } else {
      sleep_quanta -= pages_read_since_last_sleep;
    }
  }
  // Report pending statistics to the cumulative stats system.
  pgstat_report_wal(false);
  // OK, now sleep.
  WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, sleep_quanta * MS_PER_SLEEP_QUANTUM, WAIT_EVENT_WAL_SUMMARIZER_WAL);
  ResetLatch(MyLatch);
  // Reset count of pages read.
  pages_read_since_last_sleep = 0;
}

/** Remove WAL summaries whose mtimes are older than wal_summary_keep_time. */
export function MaybeRemoveOldWalSummaries(): void {
  const redo_pointer: XLogRecPtr = GetRedoRecPtr();
  let wslist: List = null;
  let cutoff_time: number = 0;
  // If WAL summary removal is disabled, don't do anything.
  if (wal_summary_keep_time === 0) {
    return;
  }
  // If the redo pointer has not advanced, don't do anything.
  //
  // This has the effect that we only try to remove old WAL summary files
  // once per checkpoint cycle.
  if (redo_pointer === redo_pointer_at_last_summary_removal) {
    return;
  }
  redo_pointer_at_last_summary_removal = redo_pointer;
  // Files should only be removed if the last modification time precedes the
  // cutoff time we compute here.
  cutoff_time = time(null) - wal_summary_keep_time * SECS_PER_MINUTE;
  // Get all the summaries that currently exist.
  wslist = GetWalSummaries(0, InvalidXLogRecPtr, InvalidXLogRecPtr);
  // Loop until all summaries have been considered for removal.
  while (wslist !== null) {
    let lc: ListCell = null;
    let oldest_segno: XLogSegNo = 0;
    let oldest_lsn: XLogRecPtr = InvalidXLogRecPtr;
    let selected_tli: TimeLineID = 0;
    ProcessWalSummarizerInterrupts();
    // Pick a timeline for which some summary files still exist on disk,
    // and find the oldest LSN that still exists on disk for that
    // timeline.
    selected_tli = list_nth_cell(wslist, 0).ptr_value.tli;
    oldest_segno = XLogGetOldestSegno(selected_tli);
    if (oldest_segno !== 0) {
      oldest_lsn = oldest_segno * wal_segment_size + 0;
    }
    // Consider each WAL file on the selected timeline in turn.
    for (let lc__state = { l: wslist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const ws: WalSummaryFile = lc.ptr_value;
      ProcessWalSummarizerInterrupts();
      // If it's not on this timeline, it's not time to consider it.
      if (selected_tli !== ws.tli) {
        continue;
      }
      // If the WAL doesn't exist any more, we can remove it if the file
      // modification time is old enough.
      if (oldest_lsn === 0 || ws.end_lsn <= oldest_lsn) {
        RemoveWalSummaryIfOlderThan(ws, cutoff_time);
      }
      // Whether we removed the file or not, we need not consider it
      // again.
      wslist = lc__state.l = list_delete_nth_cell(wslist, lc__state.i--);
      pfree(ws);
    }
  }
}
