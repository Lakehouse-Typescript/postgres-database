// ipc.c
//   POSTGRES inter-process communication definitions.
//
// This file is misnamed, as it no longer has much of anything directly
// to do with IPC.  The functionality here is concerned with managing
// exit-time cleanup for either a postmaster or a backend.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/storage/ipc/ipc.c
import { dsm_backend_shutdown, reset_on_dsm_detach } from './dsm.ts';
import { LWLockReleaseAll } from '../lmgr/lwlock.ts';
import { set_debug_query_string } from '../../tcop/postgres.ts';
import { errcode, errmsg_internal, set_error_context_stack } from '../../utils/error/elog.ts';
import { MyProcPid, set_CritSectionCount, set_InterruptHoldoffCount, set_InterruptPending, set_ProcDiePending, set_QueryCancelPending } from '../../utils/init/globals.ts';
import { Datum, Layout, Struct, allocArray, elemAt } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { atexit, exit, getpid } from '../../../runtime/process.ts';
import type { pg_on_exit_callback } from '../../../include/storage/ipc.ts';

export const MAX_ON_EXITS = 20;

export class ONEXIT extends Struct {
  function: pg_on_exit_callback = null;
  arg: Datum = 0;
  $copy(s: any): void { this.function = s.function; this.arg = s.arg; }
  $clear(): void { this.function = null; this.arg = 0; }
  static at(p: ONEXIT, i: number): ONEXIT { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["function", 0, "ptr", 0], ["arg", 8, "datum", 0]];
}

/** For error reports. */
const $c = 'ipc.c';

// This flag is set during proc_exit() to change ereport()'s behavior,
// so that an ereport() from an on_proc_exit routine cannot get us out
// of the exit procedure.  We do NOT want to go back to the idle loop...
export let proc_exit_inprogress: boolean = false;
export function set_proc_exit_inprogress(v: boolean): boolean { return (proc_exit_inprogress = v); }

// Set when shmem_exit() is in progress.
export let shmem_exit_inprogress: boolean = false;
export function set_shmem_exit_inprogress(v: boolean): boolean { return (shmem_exit_inprogress = v); }

// This flag tracks whether we've called atexit() in the current process
// (or in the parent postmaster).
export let atexit_callback_setup: boolean = false;
export function set_atexit_callback_setup(v: boolean): boolean { return (atexit_callback_setup = v); }

// local functions
//           exit() handling stuff
//
// These functions are in generally the same spirit as atexit(),
// but provide some additional features we need --- in particular,
// we want to register callbacks to invoke when we are disconnecting
// from a broken shared-memory context but not exiting the postmaster.
//
// Callback functions can take zero, one, or two args: the first passed
// arg is the integer exitcode, the second is the Datum supplied when
// the callback was registered.
export const on_proc_exit_list: ONEXIT[] = allocArray(ONEXIT, 20);
export const on_shmem_exit_list: ONEXIT[] = allocArray(ONEXIT, 20);
export const before_shmem_exit_list: ONEXIT[] = allocArray(ONEXIT, 20);

export let on_proc_exit_index: number = 0;
export function set_on_proc_exit_index(v: number): number { return (on_proc_exit_index = v); }

export let on_shmem_exit_index: number = 0;
export function set_on_shmem_exit_index(v: number): number { return (on_shmem_exit_index = v); }

export let before_shmem_exit_index: number = 0;
export function set_before_shmem_exit_index(v: number): number { return (before_shmem_exit_index = v); }

/**
 *   proc_exit
 *
 *   this function calls all the callbacks registered
 *   for it (to free resources) and then calls exit.
 *
 *   This should be the only function to call exit().
 *   -cim 2/6/90
 *
 *   Unfortunately, we can't really guarantee that add-on code
 *   obeys the rule of not calling exit() directly.  So, while
 *   this is the preferred way out of the system, we also register
 *   an atexit callback that will make sure cleanup happens.
 */
export function proc_exit(code: number): never {
  // not safe if forked by system(), etc.
  if (MyProcPid !== getpid()) {
    throw elog(24, $c, 109, 'proc_exit')("proc_exit() called in child process");
  }
  // Clean up everything that must be cleaned up
  proc_exit_prepare(code);
  elog(12, $c, 155, 'proc_exit')?.("exit(%d)", code);
  exit(code);
  throw new Error('unreachable');
}

/**
 * Code shared between proc_exit and the atexit handler.  Note that in
 * normal exit through proc_exit, this will actually be called twice ...
 * but the second call will have nothing to do.
 */
export function proc_exit_prepare(code: number): void {
  // Once we set this flag, we are committed to exit.  Any ereport() will
  // NOT send control back to the main loop, but right back here.
  proc_exit_inprogress = true;
  // Forget any pending cancel or die requests; we're doing our best to
  // close up shop already.  Note that the signal handlers will not set
  // these flags again, now that proc_exit_inprogress is set.
  set_InterruptPending(0);
  set_ProcDiePending(0);
  set_QueryCancelPending(0);
  set_InterruptHoldoffCount(1);
  set_CritSectionCount(0);
  // Also clear the error context stack, to prevent error callbacks from
  // being invoked by any elog/ereport calls made during proc_exit. Whatever
  // context they might want to offer is probably not relevant, and in any
  // case they are likely to fail outright after we've done things like
  // aborting any open transaction.  (In normal exit scenarios the context
  // stack should be empty anyway, but it might not be in the case of
  // elog(FATAL) for example.)
  set_error_context_stack(null);
  // For the same reason, reset debug_query_string before it's clobbered
  set_debug_query_string(null);
  // do our shared memory exits first
  shmem_exit(code);
  elog(12, $c, 201, 'proc_exit_prepare')?.("proc_exit(%d): %d callbacks to make", code, on_proc_exit_index);
  // call all the registered callbacks.
  //
  // Note that since we decrement on_proc_exit_index each time, if a
  // callback calls ereport(ERROR) or ereport(FATAL) then it won't be
  // invoked again when control comes back here (nor will the
  // previously-completed callbacks).  So, an infinite loop should not be
  // possible.
  while (--on_proc_exit_index >= 0) {
    on_proc_exit_list[on_proc_exit_index].function(code, on_proc_exit_list[on_proc_exit_index].arg);
  }
  on_proc_exit_index = 0;
}

/**
 * Run all of the on_shmem_exit routines --- but don't actually exit.
 * This is used by the postmaster to re-initialize shared memory and
 * semaphores after a backend dies horribly.  As with proc_exit(), we
 * remove each callback from the list before calling it, to avoid
 * infinite loop in case of error.
 */
export function shmem_exit(code: number): void {
  shmem_exit_inprogress = true;
  // Release any LWLocks we might be holding before callbacks run. This
  // prevents accessing locks in detached DSM segments and allows callbacks
  // to acquire new locks.
  LWLockReleaseAll();
  // Call before_shmem_exit callbacks.
  //
  // These should be things that need most of the system to still be up and
  // working, such as cleanup of temp relations, which requires catalog
  // access.
  elog(12, $c, 247, 'shmem_exit')?.("shmem_exit(%d): %d before_shmem_exit callbacks to make", code, before_shmem_exit_index);
  while (--before_shmem_exit_index >= 0) {
    before_shmem_exit_list[before_shmem_exit_index].function(code, before_shmem_exit_list[before_shmem_exit_index].arg);
  }
  before_shmem_exit_index = 0;
  // Call dynamic shared memory callbacks.
  //
  // These serve the same purpose as late callbacks, but for dynamic shared
  // memory segments rather than the main shared memory segment.
  // dsm_backend_shutdown() has the same kind of progressive logic we use
  // for the main shared memory segment; namely, it unregisters each
  // callback before invoking it, so that we don't get stuck in an infinite
  // loop if one of those callbacks itself throws an ERROR or FATAL.
  //
  // Note that explicitly calling this function here is quite different from
  // registering it as an on_shmem_exit callback for precisely this reason:
  // if one dynamic shared memory callback errors out, the remaining
  // callbacks will still be invoked.  Thus, hard-coding this call puts it
  // equal footing with callbacks for the main shared memory segment.
  dsm_backend_shutdown();
  // Call on_shmem_exit callbacks.
  //
  // These are generally releasing low-level shared memory resources.  In
  // some cases, this is a backstop against the possibility that the early
  // callbacks might themselves fail, leading to re-entry to this routine;
  // in other cases, it's cleanup that only happens at process exit.
  elog(12, $c, 280, 'shmem_exit')?.("shmem_exit(%d): %d on_shmem_exit callbacks to make", code, on_shmem_exit_index);
  while (--on_shmem_exit_index >= 0) {
    on_shmem_exit_list[on_shmem_exit_index].function(code, on_shmem_exit_list[on_shmem_exit_index].arg);
  }
  on_shmem_exit_index = 0;
  shmem_exit_inprogress = false;
}

/**
 *   atexit_callback
 *
 *   Backstop to ensure that direct calls of exit() don't mess us up.
 *
 * Somebody who was being really uncooperative could call _exit(),
 * but for that case we have a "dead man switch" that will make the
 * postmaster treat it as a crash --- see pmsignal.c.
 */
export function atexit_callback(): void {
  // Clean up everything that must be cleaned up
  // ... too bad we don't know the real exit code ...
  proc_exit_prepare(-1);
}

/**
 *   on_proc_exit
 *
 *   this function adds a callback function to the list of
 *   functions invoked by proc_exit().   -cim 2/6/90
 */
export function on_proc_exit(function_: pg_on_exit_callback, arg: Datum): void {
  if (on_proc_exit_index >= MAX_ON_EXITS) {
    throw ereport(22, $c, 319, 'on_proc_exit')(errcode(261), errmsg_internal("out of on_proc_exit slots"));
  }
  on_proc_exit_list[on_proc_exit_index].function = function_;
  on_proc_exit_list[on_proc_exit_index].arg = arg;
  ++on_proc_exit_index;
  if (!atexit_callback_setup) {
    atexit(atexit_callback);
    atexit_callback_setup = true;
  }
}

/**
 *   before_shmem_exit
 *
 *   Register early callback to perform user-level cleanup,
 *   e.g. transaction abort, before we begin shutting down
 *   low-level subsystems.
 */
export function before_shmem_exit(function_: pg_on_exit_callback, arg: Datum): void {
  if (before_shmem_exit_index >= MAX_ON_EXITS) {
    throw ereport(22, $c, 347, 'before_shmem_exit')(errcode(261), errmsg_internal("out of before_shmem_exit slots"));
  }
  before_shmem_exit_list[before_shmem_exit_index].function = function_;
  before_shmem_exit_list[before_shmem_exit_index].arg = arg;
  ++before_shmem_exit_index;
  if (!atexit_callback_setup) {
    atexit(atexit_callback);
    atexit_callback_setup = true;
  }
}

/**
 *   on_shmem_exit
 *
 *   Register ordinary callback to perform low-level shutdown
 *   (e.g. releasing our PGPROC); run after before_shmem_exit
 *   callbacks and before on_proc_exit callbacks.
 */
export function on_shmem_exit(function_: pg_on_exit_callback, arg: Datum): void {
  if (on_shmem_exit_index >= MAX_ON_EXITS) {
    throw ereport(22, $c, 375, 'on_shmem_exit')(errcode(261), errmsg_internal("out of on_shmem_exit slots"));
  }
  on_shmem_exit_list[on_shmem_exit_index].function = function_;
  on_shmem_exit_list[on_shmem_exit_index].arg = arg;
  ++on_shmem_exit_index;
  if (!atexit_callback_setup) {
    atexit(atexit_callback);
    atexit_callback_setup = true;
  }
}

/**
 *   cancel_before_shmem_exit
 *
 *   this function removes a previously-registered before_shmem_exit
 *   callback.  We only look at the latest entry for removal, as we
 *     expect callers to add and remove temporary before_shmem_exit
 *     callbacks in strict LIFO order.
 */
export function cancel_before_shmem_exit(function_: pg_on_exit_callback, arg: Datum): void {
  if (before_shmem_exit_index > 0 && before_shmem_exit_list[before_shmem_exit_index - 1].function === function_ && before_shmem_exit_list[before_shmem_exit_index - 1].arg === arg) {
    --before_shmem_exit_index;
  } else {
    throw elog(21, $c, 409, 'cancel_before_shmem_exit')("before_shmem_exit callback (%p,0x%lx) is not the latest entry", function_, arg);
  }
}

/**
 *   on_exit_reset
 *
 *   this function clears all on_proc_exit() and on_shmem_exit()
 *   registered functions.  This is used just after forking a backend,
 *   so that the backend doesn't believe it should call the postmaster's
 *   on-exit routines when it exits...
 */
export function on_exit_reset(): void {
  before_shmem_exit_index = 0;
  on_shmem_exit_index = 0;
  on_proc_exit_index = 0;
  reset_on_dsm_detach();
}

/**
 *   check_on_shmem_exit_lists_are_empty
 *
 *   Debugging check that no shmem cleanup handlers have been registered
 *   prematurely in the current process.
 */
export function check_on_shmem_exit_lists_are_empty(): void {
  if (before_shmem_exit_index) {
    throw elog(22, $c, 442, 'check_on_shmem_exit_lists_are_empty')("before_shmem_exit has been called prematurely");
  }
  if (on_shmem_exit_index) {
    throw elog(22, $c, 444, 'check_on_shmem_exit_lists_are_empty')("on_shmem_exit has been called prematurely");
  }
  // Checking DSM detach state seems unnecessary given the above
}
