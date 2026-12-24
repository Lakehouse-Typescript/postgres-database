// walwriter.c
//
// The WAL writer background process is new as of Postgres 8.3.  It attempts
// to keep regular backends from having to write out (and fsync) WAL pages.
// Also, it guarantees that transaction commit records that weren't synced
// to disk immediately upon commit (ie, were "asynchronously committed")
// will reach disk within a knowable time --- which, as it happens, is at
// most three times the wal_writer_delay cycle time.
//
// Note that as with the bgwriter for shared buffers, regular backends are
// still empowered to issue WAL writes and fsyncs when the walwriter doesn't
// keep up. This means that the WALWriter is not an essential process and
// can shutdown quickly when requested.
//
// Because the walwriter's cycle is directly linked to the maximum delay
// before async-commit transactions are guaranteed committed, it's probably
// unwise to load additional functionality onto it.  For instance, if you've
// got a yen to create xlog segments further in advance, that'd be better done
// in bgwriter than in walwriter.
//
// The walwriter is started by the postmaster as soon as the startup subprocess
// finishes.  It remains alive until the postmaster commands it to terminate.
// Normal termination is by SIGTERM, which instructs the walwriter to exit(0).
// Emergency termination is by SIGQUIT; like any backend, the walwriter will
// simply abort and exit on SIGQUIT.
//
// If the walwriter exits unexpectedly, the postmaster treats that the same
// as a backend crash: shared memory may be corrupted, so remaining backends
// should be killed by SIGQUIT and then a recovery cycle started.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/postmaster/walwriter.c
import { SetWalWriterSleeping, XLogBackgroundFlush } from '../access/transam/xlog.ts';
import { UnBlockSig } from '../libpq/pqsignal.ts';
import { AuxiliaryProcessMainCommon } from './auxprocess.ts';
import { ProcessMainLoopInterrupts, SignalHandlerForConfigReload, SignalHandlerForShutdownRequest } from './interrupt.ts';
import { pgaio_error_cleanup } from '../storage/aio/aio.ts';
import { AtEOXact_Buffers, UnlockBuffers } from '../storage/buffer/bufmgr.ts';
import { AtEOXact_Files } from '../storage/file/fd.ts';
import { ResetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { procsignal_sigusr1_handler } from '../storage/ipc/procsignal.ts';
import { ConditionVariableCancelSleep } from '../storage/lmgr/condition_variable.ts';
import { LWLockReleaseAll } from '../storage/lmgr/lwlock.ts';
import { ProcGlobal } from '../storage/lmgr/proc.ts';
import { AtEOXact_SMgr } from '../storage/smgr/smgr.ts';
import { pgstat_report_wal } from '../utils/activity/pgstat_wal.ts';
import { EmitErrorReport, FlushErrorState, set_error_context_stack } from '../utils/error/elog.ts';
import { InterruptHoldoffCount, MyLatch, MyProcNumber, set_InterruptHoldoffCount } from '../utils/init/globals.ts';
import { InjectionPointRun } from '../utils/misc/injection_point.ts';
import { MemoryContextReset, TopMemoryContext } from '../utils/mmgr/mcxt.ts';
import { ReleaseAuxProcessResources } from '../utils/resowner/resowner.ts';
import { DEFAULT_WAL_WRITER_FLUSH_AFTER } from '../../include/postmaster/walwriter.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { SIGALRM, SIGCHLD, SIGHUP, SIGINT, SIGPIPE, SIGTERM, SIGUSR1, SIGUSR2, SIG_SETMASK, __jmp_buf_tag } from '../../include/system.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { pgstat_report_wait_end } from '../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_WAL_WRITER_MAIN } from '../../include/utils/wait_event_types.ts';
import { $, allocArray, firstOf, intPtr } from '../../runtime/c.ts';
import { caughtInMain, set_PG_exception_stack } from '../../runtime/error.ts';
import { AtEOXact_HashTables } from '../../runtime/hash.ts';
import { AllocSetContextCreateInternal } from '../../runtime/memory.ts';
import { pg_usleep, pqsignal_be, sigprocmask } from '../../runtime/process.ts';
import { testing } from '../../runtime/testing.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';

export const LOOPS_UNTIL_HIBERNATE = 50;
export const HIBERNATE_FACTOR = 25;

// GUC parameters
export let WalWriterDelay: number = 200;
export function set_WalWriterDelay(v: number): number { return (WalWriterDelay = v); }

export let WalWriterFlushAfter: number = DEFAULT_WAL_WRITER_FLUSH_AFTER;
export function set_WalWriterFlushAfter(v: number): number { return (WalWriterFlushAfter = v); }

// Number of do-nothing loops before lengthening the delay time, and the
// multiplier to apply to WalWriterDelay when we do decide to hibernate.
// (Perhaps these need to be configurable?)

/**
 * Main entry point for walwriter process
 *
 * This is invoked from AuxiliaryProcessMain, which has already created the
 * basic execution environment, but not enabled signals yet.
 */
export function WalWriterMain(startup_data: any, startup_data_len: number): never {
  const local_sigjmp_buf = allocArray(__jmp_buf_tag, 1);
  let walwriter_context: MemoryContextData = null;
  let left_till_hibernate: number = 0;
  let hibernating: boolean = false;
  AuxiliaryProcessMainCommon();
  // Properly accept or ignore signals the postmaster might send us
  pqsignal_be(SIGHUP, SignalHandlerForConfigReload);
  pqsignal_be(SIGINT, intPtr(1) as any as any); // no query to cancel
  pqsignal_be(SIGTERM, SignalHandlerForShutdownRequest);
  // SIGQUIT handler was already set up by InitPostmasterChild
  pqsignal_be(SIGALRM, intPtr(1) as any as any);
  pqsignal_be(SIGPIPE, intPtr(1) as any as any);
  pqsignal_be(SIGUSR1, procsignal_sigusr1_handler);
  pqsignal_be(SIGUSR2, intPtr(1) as any as any); // not used
  // Reset some signals that are accepted by postmaster but not here
  pqsignal_be(SIGCHLD, null);
  // Create a memory context that we will do all our work in.  We do this so
  // that we can reset the context during error recovery and thereby avoid
  // possible memory leaks.  Formerly this code just ran in
  // TopMemoryContext, but resetting that would be a really bad idea.
  walwriter_context = AllocSetContextCreateInternal(TopMemoryContext, $("Wal Writer"), 0, 8192, 8388608);
  MemoryContextSwitchTo(walwriter_context);
  // If an exception is encountered, processing resumes here.
  //
  // You might wonder why this isn't coded as an infinite loop around a
  // PG_TRY construct.  The reason is that this is the bottom of the
  // exception stack, and so with PG_TRY there would be no exception handler
  // in force at all during the CATCH part.  By leaving the outermost setjmp
  // always active, we have at least some chance of recovering from an error
  // during error recovery.  (If we get into an infinite loop thereby, it
  // will soon be stopped by overflow of elog.c's internal state stack.)
  //
  // Note that we use sigsetjmp(..., 1), so that the prevailing signal mask
  // (to wit, BlockSig) will be restored when longjmp'ing to here.  Thus,
  // signals other than SIGQUIT will be blocked until we complete error
  // recovery.  It might seem that this policy makes the HOLD_INTERRUPTS()
  // call redundant, but it is not since InterruptPending might be set
  // already.
  for (let $failed = false; ; ) {
    try {
      if ($failed) {
        // Since not using PG_TRY, must reset error stack by hand
        set_error_context_stack(null);
        // Prevent interrupts while cleaning up
        set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
        // Report the error to the server log
        EmitErrorReport();
        // These operations are really just a minimal subset of
        // AbortTransaction().  We don't have very many resources to worry
        // about in walwriter, but we do have LWLocks, and perhaps buffers?
        LWLockReleaseAll();
        ConditionVariableCancelSleep();
        pgstat_report_wait_end();
        pgaio_error_cleanup();
        UnlockBuffers();
        ReleaseAuxProcessResources(false);
        AtEOXact_Buffers(false);
        AtEOXact_SMgr();
        AtEOXact_Files(false);
        AtEOXact_HashTables(false);
        // Now return to normal top-level context and clear ErrorContext for
        // next time.
        MemoryContextSwitchTo(walwriter_context);
        FlushErrorState();
        // Flush any leaked data in the top-level context
        MemoryContextReset(walwriter_context);
        // Now we can allow interrupts again
        set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
        // Sleep at least 1 second after any error.  A write error is likely
        // to be repeated, and we don't want to be filling the error logs as
        // fast as we can.
        pg_usleep(1000000);
      }
      // We can now handle ereport(ERROR)
      set_PG_exception_stack(firstOf(local_sigjmp_buf));
      // Unblock signals (they were blocked when the postmaster forked us)
      sigprocmask(SIG_SETMASK, UnBlockSig, null);
      // Reset hibernation state after any error.
      left_till_hibernate = LOOPS_UNTIL_HIBERNATE;
      hibernating = false;
      SetWalWriterSleeping(false);
      // Advertise our proc number that backends can use to wake us up while
      // we're sleeping.
      ProcGlobal.walwriterProc = MyProcNumber;
      // Loop forever
      for (;;) {
        let cur_timeout: number = 0;
        // Advertise whether we might hibernate in this cycle.  We do this
        // before resetting the latch to ensure that any async commits will
        // see the flag set if they might possibly need to wake us up, and
        // that we won't miss any signal they send us.  (If we discover work
        // to do in the last cycle before we would hibernate, the global flag
        // will be set unnecessarily, but little harm is done.)  But avoid
        // touching the global flag if it doesn't need to change.
        if (hibernating !== left_till_hibernate <= 1) {
          hibernating = left_till_hibernate <= 1;
          SetWalWriterSleeping(hibernating);
        }
        // Clear any already-pending wakeups
        ResetLatch(MyLatch);
        // Process any signals received recently
        ProcessMainLoopInterrupts();
        if (testing) {
          InjectionPointRun($("walwriter-before-background-flush"), null);
        }
        // Do what we're here for; then, if XLogBackgroundFlush() found useful
        // work to do, reset hibernation counter.
        if (XLogBackgroundFlush()) {
          left_till_hibernate = LOOPS_UNTIL_HIBERNATE;
        } else if (left_till_hibernate > 0) {
          left_till_hibernate--;
        }
        // report pending statistics to the cumulative stats system
        pgstat_report_wal(false);
        // Sleep until we are signaled or WalWriterDelay has elapsed.  If we
        // haven't done anything useful for quite some time, lengthen the
        // sleep time so as to reduce the server's idle power consumption.
        if (left_till_hibernate > 0) {
          cur_timeout = WalWriterDelay; // in ms
        } else {
          cur_timeout = WalWriterDelay * HIBERNATE_FACTOR;
        }
        WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, cur_timeout, WAIT_EVENT_WAL_WRITER_MAIN);
      }
      throw new Error('unreachable');
    } catch ($e) {
      caughtInMain($e);
      $failed = true;
    }
  }
}
