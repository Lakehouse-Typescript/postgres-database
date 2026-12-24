// aio.c
//    AIO - Core Logic
//
// For documentation about how AIO works on a higher level, including a
// schematic example, see README.md.
//
//
// AIO is a complicated subsystem. To keep things navigable, it is split
// across a number of files:
//
// - method_*.c - different ways of executing AIO (e.g. worker process)
//
// - aio_target.c - IO on different kinds of targets
//
// - aio_io.c - method-independent code for specific IO ops (e.g. readv)
//
// - aio_callback.c - callbacks at IO operation lifecycle events
//
// - aio_init.c - per-server and per-backend initialization
//
// - aio.c - all other topics
//
// - read_stream.c - helper for reading buffered relation data
//
// - README.md - higher-level overview over AIO
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/aio.c
import { pgaio_io_call_complete_local, pgaio_io_call_complete_shared, pgaio_io_call_stage } from './aio_callback.ts';
import { pgaio_io_get_op_name, pgaio_io_perform_synchronously, pgaio_io_uses_fd } from './aio_io.ts';
import { pgaio_io_get_target_name } from './aio_target.ts';
import { pgaio_sync_ops } from './method_sync.ts';
import { pgaio_worker_ops } from './method_worker.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../lmgr/condition_variable.ts';
import { errdetail_internal, errhidecontext, errhidestmt, errmsg_internal, format_elog_string, pre_format_elog_string } from '../../utils/error/elog.ts';
import { CritSectionCount, InterruptHoldoffCount, MyProcNumber, set_CritSectionCount, set_InterruptHoldoffCount } from '../../utils/init/globals.ts';
import { set_GUC_check_errdetail_string } from '../../utils/misc/guc.ts';
import { InjectionPointRun } from '../../utils/misc/injection_point.ts';
import { ResourceOwnerForgetAioHandle, ResourceOwnerRememberAioHandle } from '../../utils/resowner/resowner.ts';
import { PG_UINT32_MAX } from '../../../include/c.ts';
import { dlist_iter } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from, dclist_is_empty, dclist_pop_head_node, dclist_push_head, dclist_push_tail, dlist_head_node } from '../../../include/lib/ilist.inline.ts';
import { DEFAULT_IO_METHOD, IOMETHOD_SYNC, IOMETHOD_WORKER, PGAIO_HF_SYNCHRONOUS, PGAIO_OP_INVALID, PGAIO_TID_INVALID } from '../../../include/storage/aio.ts';
import { PGAIO_HS_COMPLETED_IO, PGAIO_HS_COMPLETED_LOCAL, PGAIO_HS_COMPLETED_SHARED, PGAIO_HS_DEFINED, PGAIO_HS_HANDED_OUT, PGAIO_HS_IDLE, PGAIO_HS_STAGED, PGAIO_HS_SUBMITTED, PGAIO_SUBMIT_BATCH_SIZE, PgAioHandle } from '../../../include/storage/aio_internal.ts';
import { PGAIO_RS_ERROR, PGAIO_RS_OK, PGAIO_RS_PARTIAL, PGAIO_RS_UNKNOWN, PGAIO_RS_WARNING, PgAioResult } from '../../../include/storage/aio_types.ts';
import { config_enum_entry } from '../../../include/utils/guc.ts';
import { WAIT_EVENT_AIO_IO_COMPLETION } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, containerOf, elemAt, onLoad, samePtr, setPlain, structArray } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { errno } from '../../../runtime/libc.ts';
import { pg_read_barrier, pg_write_barrier } from '../../../runtime/process.ts';
import { testing } from '../../../runtime/testing.ts';
import type { dlist_node } from '../../../include/lib/ilist.ts';
import type { PgAioHandleFlags, PgAioOp } from '../../../include/storage/aio.ts';
import type { IoMethodOps, PgAioBackend, PgAioCtl, PgAioHandleState } from '../../../include/storage/aio_internal.ts';
import type { PgAioResultStatus, PgAioReturn, PgAioWaitRef } from '../../../include/storage/aio_types.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';
import type { GucSource } from '../../../include/utils/guc.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

/** For error reports. */
const $c = 'aio.c';

// Options for io_method.
export const io_method_options: config_enum_entry[] = structArray(config_enum_entry, 3, [{ name: $("sync"), val: IOMETHOD_SYNC, hidden: false }, { name: $("worker"), val: IOMETHOD_WORKER, hidden: false }, { name: null, val: 0, hidden: false }]);

// GUCs
export let io_method: number = DEFAULT_IO_METHOD;
export function set_io_method(v: number): number { return (io_method = v); }

export let io_max_concurrency: number = -1;
export function set_io_max_concurrency(v: number): number { return (io_max_concurrency = v); }

// global control for AIO
export let pgaio_ctl: PgAioCtl = null;
export function set_pgaio_ctl(v: PgAioCtl): PgAioCtl { return (pgaio_ctl = v); }

// current backend's per-backend state
export let pgaio_my_backend: PgAioBackend = null;
export function set_pgaio_my_backend(v: PgAioBackend): PgAioBackend { return (pgaio_my_backend = v); }

export let pgaio_method_ops_table: Arr<IoMethodOps> = null;
onLoad(() => { pgaio_method_ops_table = [pgaio_sync_ops, pgaio_worker_ops]; });

// callbacks for the configured io_method, set by assign_io_method
export let pgaio_method_ops: IoMethodOps = null;
export function set_pgaio_method_ops(v: IoMethodOps): IoMethodOps { return (pgaio_method_ops = v); }

// Public Functions related to PgAioHandle

/**
 * Acquire an AioHandle, waiting for IO completion if necessary.
 *
 * Each backend can only have one AIO handle that has been "handed out" to
 * code, but not yet submitted or released. This restriction is necessary to
 * ensure that it is possible for code to wait for an unused handle by waiting
 * for in-flight IO to complete. There is a limited number of handles in each
 * backend, if multiple handles could be handed out without being submitted,
 * waiting for all in-flight IO to complete would not guarantee that handles
 * free up.
 *
 * It is cheap to acquire an IO handle, unless all handles are in use. In that
 * case this function waits for the oldest IO to complete. If that is not
 * desirable, use pgaio_io_acquire_nb().
 *
 * If a handle was acquired but then does not turn out to be needed,
 * e.g. because pgaio_io_acquire() is called before starting an IO in a
 * critical section, the handle needs to be released with pgaio_io_release().
 *
 *
 * To react to the completion of the IO as soon as it is known to have
 * completed, callbacks can be registered with pgaio_io_register_callbacks().
 *
 * To actually execute IO using the returned handle, the pgaio_io_start_*()
 * family of functions is used. In many cases the pgaio_io_start_*() call will
 * not be done directly by code that acquired the handle, but by lower level
 * code that gets passed the handle. E.g. if code in bufmgr.c wants to perform
 * AIO, it typically will pass the handle to smgr.c, which will pass it on to
 * md.c, on to fd.c, which then finally calls pgaio_io_start_*().  This
 * forwarding allows the various layers to react to the IO's completion by
 * registering callbacks. These callbacks in turn can translate a lower
 * layer's result into a result understandable by a higher layer.
 *
 * During pgaio_io_start_*() the IO is staged (i.e. prepared for execution but
 * not submitted to the kernel). Unless in batchmode
 * (c.f. pgaio_enter_batchmode()), the IO will also get submitted for
 * execution. Note that, whether in batchmode or not, the IO might even
 * complete before the functions return.
 *
 * After pgaio_io_start_*() the AioHandle is "consumed" and may not be
 * referenced by the IO issuing code. To e.g. wait for IO, references to the
 * IO can be established with pgaio_io_get_wref() *before* pgaio_io_start_*()
 * is called.  pgaio_wref_wait() can be used to wait for the IO to complete.
 *
 *
 * To know if the IO [partially] succeeded or failed, a PgAioReturn * can be
 * passed to pgaio_io_acquire(). Once the issuing backend has called
 * pgaio_wref_wait(), the PgAioReturn contains information about whether the
 * operation succeeded and details about the first failure, if any. The error
 * can be raised / logged with pgaio_result_report().
 *
 * The lifetime of the memory pointed to be *ret needs to be at least as long
 * as the passed in resowner. If the resowner releases resources before the IO
 * completes (typically due to an error), the reference to *ret will be
 * cleared. In case of resowner cleanup *ret will not be updated with the
 * results of the IO operation.
 */
export function pgaio_io_acquire(resowner: ResourceOwnerData, ret: PgAioReturn): PgAioHandle {
  let h: PgAioHandle = null;
  while (true) {
    h = pgaio_io_acquire_nb(resowner, ret);
    if (h !== null) {
      return h;
    }
    // Evidently all handles by this backend are in use. Just wait for
    // some to complete.
    pgaio_io_wait_for_free();
  }
}

/**
 * Acquire an AioHandle, returning NULL if no handles are free.
 *
 * See pgaio_io_acquire(). The only difference is that this function will return
 * NULL if there are no idle handles, instead of blocking.
 */
export function pgaio_io_acquire_nb(resowner: ResourceOwnerData, ret: PgAioReturn): PgAioHandle {
  let ioh: PgAioHandle = null;
  if (pgaio_my_backend.num_staged_ios >= PGAIO_SUBMIT_BATCH_SIZE) {
    pgaio_submit_staged();
  }
  if (pgaio_my_backend.handed_out_io) {
    throw elog(21, $c, 199, 'pgaio_io_acquire_nb')("API violation: Only one IO can be handed out");
  }
  // Probably not needed today, as interrupts should not process this IO,
  // but...
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  if (!dclist_is_empty(pgaio_my_backend.idle_ios)) {
    const ion: dlist_node = dclist_pop_head_node(pgaio_my_backend.idle_ios);
    ioh = containerOf(ion, PgAioHandle, 24);
    pgaio_io_update_state(ioh, PGAIO_HS_HANDED_OUT);
    pgaio_my_backend.handed_out_io = ioh;
    if (resowner) {
      pgaio_io_resowner_register(ioh, resowner);
    }
    if (ret) {
      ioh.report_return = ret;
      ret.result.status = PGAIO_RS_UNKNOWN;
    }
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
  return ioh;
}

/**
 * Release IO handle that turned out to not be required.
 *
 * See pgaio_io_acquire() for more details.
 */
export function pgaio_io_release(ioh: PgAioHandle): void {
  if (samePtr(ioh, pgaio_my_backend.handed_out_io)) {
    pgaio_my_backend.handed_out_io = null;
    // Note that no interrupts are processed between the handed_out_io
    // check and the call to reclaim - that's important as otherwise an
    // interrupt could have already reclaimed the handle.
    pgaio_io_reclaim(ioh);
  } else {
    throw elog(21, $c, 258, 'pgaio_io_release')("release in unexpected state");
  }
}

/** Release IO handle during resource owner cleanup. */
export function pgaio_io_release_resowner(ioh_node: dlist_node, on_error: boolean): void {
  const ioh: PgAioHandle = containerOf(ioh_node, PgAioHandle, 48);
  // Otherwise an interrupt, in the middle of releasing the IO, could end up
  // trying to wait for the IO, leading to state confusion.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  ResourceOwnerForgetAioHandle(ioh.resowner, ioh.resowner_node);
  ioh.resowner = null;
  switch (ioh.state) {
    case PGAIO_HS_IDLE:
      throw elog(21, $c, 284, 'pgaio_io_release_resowner')("unexpected");
      break;
    case PGAIO_HS_HANDED_OUT:
      if (samePtr(ioh, pgaio_my_backend.handed_out_io)) {
        pgaio_my_backend.handed_out_io = null;
        if (!on_error) {
          elog(19, $c, 293, 'pgaio_io_release_resowner')?.("leaked AIO handle");
        }
      }
      pgaio_io_reclaim(ioh);
      break;
    case PGAIO_HS_DEFINED:
    case PGAIO_HS_STAGED:
      if (!on_error) {
        elog(19, $c, 301, 'pgaio_io_release_resowner')?.("AIO handle was not submitted");
      }
      pgaio_submit_staged();
      break;
    case PGAIO_HS_SUBMITTED:
    case PGAIO_HS_COMPLETED_IO:
    case PGAIO_HS_COMPLETED_SHARED:
    case PGAIO_HS_COMPLETED_LOCAL:
      // this is expected to happen
      break;
  }
  // Need to unregister the reporting of the IO's result, the memory it's
  // referencing likely has gone away.
  if (ioh.report_return) {
    ioh.report_return = null;
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * Add a [set of] flags to the IO.
 *
 * Note that this combines flags with already set flags, rather than set flags
 * to explicitly the passed in parameters. This is to allow multiple callsites
 * to set flags.
 */
export function pgaio_io_set_flag(ioh: PgAioHandle, flag: PgAioHandleFlags): void {
  ioh.flags |= flag;
}

/**
 * Returns an ID uniquely identifying the IO handle. This is only really
 * useful for logging, as handles are reused across multiple IOs.
 */
export function pgaio_io_get_id(ioh: PgAioHandle): number {
  return (ioh.$o - pgaio_ctl.io_handles.$o) / 144 | 0;
}

/**
 * Return the ProcNumber for the process that can use an IO handle. The
 * mapping from IO handles to PGPROCs is static, therefore this even works
 * when the corresponding PGPROC is not in use.
 */
export function pgaio_io_get_owner(ioh: PgAioHandle): ProcNumber {
  return ioh.owner_procno;
}

/**
 * Return a wait reference for the IO. Only wait references can be used to
 * wait for an IOs completion, as handles themselves can be reused after
 * completion.  See also the comment above pgaio_io_acquire().
 */
export function pgaio_io_get_wref(ioh: PgAioHandle, iow: PgAioWaitRef): void {
  iow.aio_index = (ioh.$o - pgaio_ctl.io_handles.$o) / 144 >>> 0;
  iow.generation_upper = Number(BigInt.asUintN(32, ioh.generation >> 32n));
  iow.generation_lower = Number(BigInt.asUintN(32, ioh.generation));
}

/** Internal Functions related to PgAioHandle */
export function pgaio_io_update_state(ioh: PgAioHandle, new_state: PgAioHandleState): void {
  // All callers need to have held interrupts in some form, otherwise
  // interrupt processing could wait for the IO to complete, while in an
  // intermediary state.
  ereport(10, $c, 395, 'pgaio_io_update_state')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: updating state to %s", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), pgaio_io_state_get_name(new_state)));
  // Ensure the changes signified by the new state are visible before the
  // new state becomes visible.
  pg_write_barrier();
  ioh.state = new_state & 0xff;
}

export function pgaio_io_resowner_register(ioh: PgAioHandle, resowner: ResourceOwnerData): void {
  ResourceOwnerRememberAioHandle(resowner, ioh.resowner_node);
  ioh.resowner = resowner;
}

/**
 * Stage IO for execution and, if appropriate, submit it immediately.
 *
 * Should only be called from pgaio_io_start_*().
 */
export function pgaio_io_stage(ioh: PgAioHandle, op: PgAioOp): void {
  let needs_synchronous: boolean = false;
  // Otherwise an interrupt, in the middle of staging and possibly executing
  // the IO, could end up trying to wait for the IO, leading to state
  // confusion.
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  ioh.op = op & 0xff;
  ioh.result = 0;
  pgaio_io_update_state(ioh, PGAIO_HS_DEFINED);
  // allow a new IO to be staged
  pgaio_my_backend.handed_out_io = null;
  pgaio_io_call_stage(ioh);
  pgaio_io_update_state(ioh, PGAIO_HS_STAGED);
  // Synchronous execution has to be executed, well, synchronously, so check
  // that first.
  needs_synchronous = pgaio_io_needs_synchronous_execution(ioh);
  ereport(12, $c, 457, 'pgaio_io_stage')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: staged (synchronous: %d, in_batch: %d)", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), needs_synchronous, pgaio_my_backend.in_batchmode));
  if (!needs_synchronous) {
    pgaio_my_backend.staged_ios[pgaio_my_backend.num_staged_ios++] = ioh;
    // Unless code explicitly opted into batching IOs, submit the IO
    // immediately.
    if (!pgaio_my_backend.in_batchmode) {
      pgaio_submit_staged();
    }
  } else {
    pgaio_io_prepare_submit(ioh);
    pgaio_io_perform_synchronously(ioh);
  }
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

export function pgaio_io_needs_synchronous_execution(ioh: PgAioHandle): boolean {
  // If the caller said to execute the IO synchronously, do so.
  //
  // XXX: We could optimize the logic when to execute synchronously by first
  // checking if there are other IOs in flight and only synchronously
  // executing if not. Unclear whether that'll be sufficiently common to be
  // worth worrying about.
  if (ioh.flags & PGAIO_HF_SYNCHRONOUS) {
    return true;
  }
  // Check if the IO method requires synchronous execution of IO
  if (pgaio_method_ops.needs_synchronous_execution) {
    return pgaio_method_ops.needs_synchronous_execution(ioh);
  }
  return false;
}

/**
 * Handle IO being processed by IO method.
 *
 * Should be called by IO methods / synchronous IO execution, just before the
 * IO is performed.
 */
export function pgaio_io_prepare_submit(ioh: PgAioHandle): void {
  pgaio_io_update_state(ioh, PGAIO_HS_SUBMITTED);
  dclist_push_tail(pgaio_my_backend.in_flight_ios, ioh.node);
}

/**
 * Handle IO getting completed by a method.
 *
 * Should be called by IO methods / synchronous IO execution, just after the
 * IO has been performed.
 *
 * Expects to be called in a critical section. We expect IOs to be usable for
 * WAL etc, which requires being able to execute completion callbacks in a
 * critical section.
 */
export function pgaio_io_process_completion(ioh: PgAioHandle, result: number): void {
  ioh.result = result;
  pgaio_io_update_state(ioh, PGAIO_HS_COMPLETED_IO);
  if (testing) {
    InjectionPointRun($("aio-process-completion-before-shared"), ioh);
  }
  pgaio_io_call_complete_shared(ioh);
  pgaio_io_update_state(ioh, PGAIO_HS_COMPLETED_SHARED);
  // condition variable broadcast ensures state is visible before wakeup
  ConditionVariableBroadcast(ioh.cv);
  // contains call to pgaio_io_call_complete_local()
  if (ioh.owner_procno === MyProcNumber) {
    pgaio_io_reclaim(ioh);
  }
}

/**
 * Has the IO completed and thus the IO handle been reused?
 *
 * This is useful when waiting for IO completion at a low level (e.g. in an IO
 * method's ->wait_one() callback).
 */
export function pgaio_io_was_recycled(ioh: PgAioHandle, ref_generation: bigint, state_: Arr<PgAioHandleState>): boolean {
  state_[0] = ioh.state;
  // Ensure that we don't see an earlier state of the handle than ioh->state
  // due to compiler or CPU reordering. This protects both ->generation as
  // directly used here, and other fields in the handle accessed in the
  // caller if the handle was not reused.
  pg_read_barrier();
  return ioh.generation !== ref_generation;
}

/**
 * Wait for IO to complete. External code should never use this, outside of
 * the AIO subsystem waits are only allowed via pgaio_wref_wait().
 */
export function pgaio_io_wait(ioh: PgAioHandle, ref_generation: bigint): void {
  const state_ = [0];
  let am_owner: boolean = false;
  am_owner = ioh.owner_procno === MyProcNumber;
  if (pgaio_io_was_recycled(ioh, ref_generation, state_)) {
    return;
  }
  if (am_owner) {
    if (state_[0] !== PGAIO_HS_SUBMITTED && state_[0] !== PGAIO_HS_COMPLETED_IO && state_[0] !== PGAIO_HS_COMPLETED_SHARED && state_[0] !== PGAIO_HS_COMPLETED_LOCAL) {
      throw elog(24, $c, 596, 'pgaio_io_wait')("waiting for own IO %d in wrong state: %s", pgaio_io_get_id(ioh), pgaio_io_get_state_name(ioh));
    }
  }
  while (true) {
    if (pgaio_io_was_recycled(ioh, ref_generation, state_)) {
      return;
    }
    switch (state_[0]) {
      case PGAIO_HS_IDLE:
      case PGAIO_HS_HANDED_OUT:
        throw elog(21, $c, 610, 'pgaio_io_wait')("IO in wrong state: %d", state_[0]);
        break;
      case PGAIO_HS_SUBMITTED:
        // If we need to wait via the IO method, do so now. Don't
        // check via the IO method if the issuing backend is executing
        // the IO synchronously.
        if (pgaio_method_ops.wait_one !== null && (ioh.flags & PGAIO_HF_SYNCHRONOUS) === 0) {
          pgaio_method_ops.wait_one(ioh, ref_generation);
          continue;
        }
      // waiting for owner to submit
      case PGAIO_HS_DEFINED:
      case PGAIO_HS_STAGED:
      // waiting for reaper to complete
      // fallthrough
      case PGAIO_HS_COMPLETED_IO:
        // shouldn't be able to hit this otherwise
        // ensure we're going to get woken up
        ConditionVariablePrepareToSleep(ioh.cv);
        while (!pgaio_io_was_recycled(ioh, ref_generation, state_)) {
          if (state_[0] === PGAIO_HS_COMPLETED_SHARED || state_[0] === PGAIO_HS_COMPLETED_LOCAL) {
            break;
          }
          ConditionVariableSleep(ioh.cv, WAIT_EVENT_AIO_IO_COMPLETION);
        }
        ConditionVariableCancelSleep();
        break;
      case PGAIO_HS_COMPLETED_SHARED:
      case PGAIO_HS_COMPLETED_LOCAL:
        // Note that no interrupts are processed between
        // pgaio_io_was_recycled() and this check - that's important
        // as otherwise an interrupt could have already reclaimed the
        // handle.
        if (am_owner) {
          pgaio_io_reclaim(ioh);
        }
        return;
    }
  }
}

/**
 * Make IO handle ready to be reused after IO has completed or after the
 * handle has been released without being used.
 *
 * Note that callers need to be careful about only calling this in the right
 * state and that no interrupts can be processed between the state check and
 * the call to pgaio_io_reclaim(). Otherwise interrupt processing could
 * already have reclaimed the handle.
 */
export function pgaio_io_reclaim(ioh: PgAioHandle): void {
  // This is only ok if it's our IO
  // see comment in function header
  set_InterruptHoldoffCount((InterruptHoldoffCount + 1) >>> 0);
  // It's a bit ugly, but right now the easiest place to put the execution
  // of local completion callbacks is this function, as we need to execute
  // local callbacks just before reclaiming at multiple callsites.
  if (ioh.state === PGAIO_HS_COMPLETED_SHARED) {
    let local_result = PgAioResult.alloc();
    setPlain(local_result, pgaio_io_call_complete_local(ioh), 8);
    pgaio_io_update_state(ioh, PGAIO_HS_COMPLETED_LOCAL);
    if (ioh.report_return) {
      setPlain(ioh.report_return.result, local_result, 8);
      setPlain(ioh.report_return.target_data, ioh.target_data, 24);
    }
  }
  ereport(11, $c, 703, 'pgaio_io_reclaim')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: reclaiming: distilled_result: (status %s, id %u, error_data %d), raw_result: %d", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), pgaio_result_status_string(ioh.distilled_result.status), ioh.distilled_result.id | 0, ioh.distilled_result.error_data | 0, ioh.result));
  // if the IO has been defined, it's on the in-flight list, remove
  if (ioh.state !== PGAIO_HS_HANDED_OUT) {
    dclist_delete_from(pgaio_my_backend.in_flight_ios, ioh.node);
  }
  if (ioh.resowner) {
    ResourceOwnerForgetAioHandle(ioh.resowner, ioh.resowner_node);
    ioh.resowner = null;
  }
  // Update generation & state first, before resetting the IO's fields,
  // otherwise a concurrent "viewer" could think the fields are valid, even
  // though they are being reset.  Increment the generation first, so that
  // we can assert elsewhere that we never wait for an IDLE IO.  While it's
  // a bit weird for the state to go backwards for a generation, it's OK
  // here, as there cannot be references to the "reborn" IO yet.  Can't
  // update both at once, so something has to give.
  ioh.generation++;
  pgaio_io_update_state(ioh, PGAIO_HS_IDLE);
  // ensure the state update is visible before we reset fields
  pg_write_barrier();
  ioh.op = PGAIO_OP_INVALID;
  ioh.target = PGAIO_TID_INVALID;
  ioh.flags = 0;
  ioh.num_callbacks = 0;
  ioh.handle_data_len = 0;
  ioh.report_return = null;
  ioh.result = 0;
  ioh.distilled_result.status = PGAIO_RS_UNKNOWN;
  // We push the IO to the head of the idle IO list, that seems more cache
  // efficient in cases where only a few IOs are used.
  dclist_push_head(pgaio_my_backend.idle_ios, ioh.node);
  set_InterruptHoldoffCount((InterruptHoldoffCount - 1) >>> 0);
}

/**
 * Wait for an IO handle to become usable.
 *
 * This only really is useful for pgaio_io_acquire().
 */
export function pgaio_io_wait_for_free(): void {
  let reclaimed: number = 0;
  ereport(13, $c, 765, 'pgaio_io_wait_for_free')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("waiting for free IO with %d pending, %u in-flight, %u idle IOs", pgaio_my_backend.num_staged_ios, dclist_count(pgaio_my_backend.in_flight_ios), dclist_count(pgaio_my_backend.idle_ios)));
  // First check if any of our IOs actually have completed - when using
  // worker, that'll often be the case. We could do so as part of the loop
  // below, but that'd potentially lead us to wait for some IO submitted
  // before.
  for (let i: number = 0; i < io_max_concurrency; i++) {
    const ioh: PgAioHandle = PgAioHandle.at(pgaio_ctl.io_handles, (pgaio_my_backend.io_handle_off + (i >>> 0)) >>> 0);
    if (ioh.state === PGAIO_HS_COMPLETED_SHARED) {
      // Note that no interrupts are processed between the state check
      // and the call to reclaim - that's important as otherwise an
      // interrupt could have already reclaimed the handle.
      //
      // Need to ensure that there's no reordering, in the more common
      // paths, where we wait for IO, that's done by
      // pgaio_io_was_recycled().
      pg_read_barrier();
      pgaio_io_reclaim(ioh);
      reclaimed++;
    }
  }
  if (reclaimed > 0) {
    return;
  }
  // If we have any unsubmitted IOs, submit them now. We'll start waiting in
  // a second, so it's better they're in flight. This also addresses the
  // edge-case that all IOs are unsubmitted.
  if (pgaio_my_backend.num_staged_ios > 0) {
    pgaio_submit_staged();
  }
  // possibly some IOs finished during submission
  if (!dclist_is_empty(pgaio_my_backend.idle_ios)) {
    return;
  }
  if (dclist_count(pgaio_my_backend.in_flight_ios) === 0) {
    throw ereport(21, $c, 813, 'pgaio_io_wait_for_free')(errmsg_internal("no free IOs despite no in-flight IOs"), errdetail_internal("%d pending, %u in-flight, %u idle IOs", pgaio_my_backend.num_staged_ios, dclist_count(pgaio_my_backend.in_flight_ios), dclist_count(pgaio_my_backend.idle_ios)));
  }
  {
    // Wait for the oldest in-flight IO to complete.
    //
    // XXX: Reusing the general IO wait is suboptimal, we don't need to wait
    // for that specific IO to complete, we just need *any* IO to complete.
    const ioh: PgAioHandle = containerOf(dlist_head_node(pgaio_my_backend.in_flight_ios), PgAioHandle, 24);
    const generation: bigint = ioh.generation;
    switch (ioh.state) {
      // should not be in in-flight list
      case PGAIO_HS_IDLE:
      case PGAIO_HS_DEFINED:
      case PGAIO_HS_HANDED_OUT:
      case PGAIO_HS_STAGED:
      case PGAIO_HS_COMPLETED_LOCAL:
        throw elog(21, $c, 839, 'pgaio_io_wait_for_free')("shouldn't get here with io:%d in state %d", pgaio_io_get_id(ioh), ioh.state);
        break;
      case PGAIO_HS_COMPLETED_IO:
      case PGAIO_HS_SUBMITTED:
        ereport(13, $c, 845, 'pgaio_io_wait_for_free')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: waiting for free io with %u in flight", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), dclist_count(pgaio_my_backend.in_flight_ios)));
        // In a more general case this would be racy, because the
        // generation could increase after we read ioh->state above.
        // But we are only looking at IOs by the current backend and
        // the IO can only be recycled by this backend.  Even this is
        // only OK because we get the handle's generation before
        // potentially processing interrupts, e.g. as part of
        // pgaio_debug_io().
        pgaio_io_wait(ioh, generation);
        break;
      case PGAIO_HS_COMPLETED_SHARED:
        // It's possible that another backend just finished this IO.
        //
        // Note that no interrupts are processed between the state
        // check and the call to reclaim - that's important as
        // otherwise an interrupt could have already reclaimed the
        // handle.
        //
        // Need to ensure that there's no reordering, in the more
        // common paths, where we wait for IO, that's done by
        // pgaio_io_was_recycled().
        pg_read_barrier();
        pgaio_io_reclaim(ioh);
        break;
    }
    if (dclist_count(pgaio_my_backend.idle_ios) === 0) {
      throw elog(24, $c, 881, 'pgaio_io_wait_for_free')("no idle IO after waiting for IO to terminate");
    }
    return;
  }
}

/**
 * Internal - code outside of AIO should never need this and it'd be hard for
 * such code to be safe.
 */
export function pgaio_io_from_wref(iow: PgAioWaitRef, ref_generation: Arr<bigint>): PgAioHandle {
  let ioh: PgAioHandle = null;
  ioh = PgAioHandle.at(pgaio_ctl.io_handles, iow.aio_index);
  ref_generation[0] = BigInt.asUintN(64, BigInt(iow.generation_upper) << 32n) | BigInt(iow.generation_lower);
  return ioh;
}

export function pgaio_io_state_get_name(s: PgAioHandleState): Ptr {
  switch (s) {
    case PGAIO_HS_IDLE:
      return $("IDLE");
    case PGAIO_HS_HANDED_OUT:
      return $("HANDED_OUT");
    case PGAIO_HS_DEFINED:
      return $("DEFINED");
    case PGAIO_HS_STAGED:
      return $("STAGED");
    case PGAIO_HS_SUBMITTED:
      return $("SUBMITTED");
    case PGAIO_HS_COMPLETED_IO:
      return $("COMPLETED_IO");
    case PGAIO_HS_COMPLETED_SHARED:
      return $("COMPLETED_SHARED");
    case PGAIO_HS_COMPLETED_LOCAL:
      return $("COMPLETED_LOCAL");
  }
  return null; // silence compiler
}

export function pgaio_io_get_state_name(ioh: PgAioHandle): Ptr {
  return pgaio_io_state_get_name(ioh.state);
}

export function pgaio_result_status_string(rs: PgAioResultStatus): Ptr {
  switch (rs) {
    case PGAIO_RS_UNKNOWN:
      return $("UNKNOWN");
    case PGAIO_RS_OK:
      return $("OK");
    case PGAIO_RS_WARNING:
      return $("WARNING");
    case PGAIO_RS_PARTIAL:
      return $("PARTIAL");
    case PGAIO_RS_ERROR:
      return $("ERROR");
  }
  return null; // silence compiler
}

// Functions primarily related to IO Wait References

/** Mark a wait reference as invalid */
export function pgaio_wref_clear(iow: PgAioWaitRef): void {
  iow.aio_index = PG_UINT32_MAX;
}

/** Is the wait reference valid? */
export function pgaio_wref_valid(iow: PgAioWaitRef): boolean {
  return iow.aio_index !== PG_UINT32_MAX;
}

/** Similar to pgaio_io_get_id(), just for wait references. */
export function pgaio_wref_get_id(iow: PgAioWaitRef): number {
  return iow.aio_index | 0;
}

/**
 * Wait for the IO to have completed. Can be called in any process, not just
 * in the issuing backend.
 */
export function pgaio_wref_wait(iow: PgAioWaitRef): void {
  const ref_generation = [0n];
  let ioh: PgAioHandle = null;
  ioh = pgaio_io_from_wref(iow, ref_generation);
  pgaio_io_wait(ioh, ref_generation[0]);
}

/** Check if the referenced IO completed, without blocking. */
export function pgaio_wref_check_done(iow: PgAioWaitRef): boolean {
  const ref_generation = [0n];
  const state_ = [0];
  let am_owner: boolean = false;
  let ioh: PgAioHandle = null;
  ioh = pgaio_io_from_wref(iow, ref_generation);
  if (pgaio_io_was_recycled(ioh, ref_generation[0], state_)) {
    return true;
  }
  if (state_[0] === PGAIO_HS_IDLE) {
    return true;
  }
  am_owner = ioh.owner_procno === MyProcNumber;
  // If the IO is not executing synchronously, allow the IO method to check
  // if the IO already has completed.
  if (pgaio_method_ops.check_one !== null && (ioh.flags & PGAIO_HF_SYNCHRONOUS) === 0) {
    pgaio_method_ops.check_one(ioh, ref_generation[0]);
    if (pgaio_io_was_recycled(ioh, ref_generation[0], state_)) {
      return true;
    }
    if (state_[0] === PGAIO_HS_IDLE) {
      return true;
    }
  }
  if (state_[0] === PGAIO_HS_COMPLETED_SHARED || state_[0] === PGAIO_HS_COMPLETED_LOCAL) {
    // Note that no interrupts are processed between
    // pgaio_io_was_recycled() and this check - that's important as
    // otherwise an interrupt could have already reclaimed the handle.
    if (am_owner) {
      pgaio_io_reclaim(ioh);
    }
    return true;
  }
  return false;
}

// Actions on multiple IOs.

/**
 * Submit IOs in batches going forward.
 *
 * Submitting multiple IOs at once can be substantially faster than doing so
 * one-by-one. At the same time, submitting multiple IOs at once requires more
 * care to avoid deadlocks.
 *
 * Consider backend A staging an IO for buffer 1 and then trying to start IO
 * on buffer 2, while backend B does the inverse. If A submitted the IO before
 * moving on to buffer 2, this works just fine, B will wait for the IO to
 * complete. But if batching were used, each backend will wait for IO that has
 * not yet been submitted to complete, i.e. forever.
 *
 * End batch submission mode with pgaio_exit_batchmode().  (Throwing errors is
 * allowed; error recovery will end the batch.)
 *
 * To avoid deadlocks, code needs to ensure that it will not wait for another
 * backend while there is unsubmitted IO. E.g. by using conditional lock
 * acquisition when acquiring buffer locks. To check if there currently are
 * staged IOs, call pgaio_have_staged() and to submit all staged IOs call
 * pgaio_submit_staged().
 *
 * It is not allowed to enter batchmode while already in batchmode, it's
 * unlikely to ever be needed, as code needs to be explicitly aware of being
 * called in batchmode, to avoid the deadlock risks explained above.
 *
 * Note that IOs may get submitted before pgaio_exit_batchmode() is called,
 * e.g. because too many IOs have been staged or because pgaio_submit_staged()
 * was called.
 */
export function pgaio_enter_batchmode(): void {
  if (pgaio_my_backend.in_batchmode) {
    throw elog(21, $c, 1094, 'pgaio_enter_batchmode')("starting batch while batch already in progress");
  }
  pgaio_my_backend.in_batchmode = true;
}

/** Stop submitting IOs in batches. */
export function pgaio_exit_batchmode(): void {
  pgaio_submit_staged();
  pgaio_my_backend.in_batchmode = false;
}

/**
 * Are there staged but unsubmitted IOs?
 *
 * See comment above pgaio_enter_batchmode() for why code may need to check if
 * there is IO in that state.
 */
export function pgaio_have_staged(): boolean {
  return pgaio_my_backend.num_staged_ios > 0;
}

/**
 * Submit all staged but not yet submitted IOs.
 *
 * Unless in batch mode, this never needs to be called, as IOs get submitted
 * as soon as possible. While in batchmode pgaio_submit_staged() can be called
 * before waiting on another backend, to avoid the risk of deadlocks. See
 * pgaio_enter_batchmode().
 */
export function pgaio_submit_staged(): void {
  let total_submitted: number = 0;
  let did_submit: number = 0;
  if (pgaio_my_backend.num_staged_ios === 0) {
    return;
  }
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  did_submit = pgaio_method_ops.submit(pgaio_my_backend.num_staged_ios, pgaio_my_backend.staged_ios);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  total_submitted += did_submit;
  pgaio_my_backend.num_staged_ios = 0;
  ereport(11, $c, 1155, 'pgaio_submit_staged')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("aio: submitted %d IOs", total_submitted));
}

// Other

/**
 * Perform AIO related cleanup after an error.
 *
 * This should be called early in the error recovery paths, as later steps may
 * need to issue AIO (e.g. to record a transaction abort WAL record).
 */
export function pgaio_error_cleanup(): void {
  // It is possible that code errored out after pgaio_enter_batchmode() but
  // before pgaio_exit_batchmode() was called. In that case we need to
  // submit the IO now.
  if (pgaio_my_backend.in_batchmode) {
    pgaio_my_backend.in_batchmode = false;
    pgaio_submit_staged();
  }
  // As we aren't in batchmode, there shouldn't be any unsubmitted IOs.
}

/**
 * Perform AIO related checks at (sub-)transactional boundaries.
 *
 * This should be called late during (sub-)transactional commit/abort, after
 * all steps that might need to perform AIO, so that we can verify that the
 * AIO subsystem is in a valid state at the end of a transaction.
 */
export function AtEOXact_Aio(is_commit: boolean): void {
  // We should never be in batch mode at transactional boundaries. In case
  // an error was thrown while in batch mode, pgaio_error_cleanup() should
  // have exited batchmode.
  //
  // In case we are in batchmode somehow, make sure to submit all staged
  // IOs, other backends may need them to complete to continue.
  if (pgaio_my_backend.in_batchmode) {
    pgaio_error_cleanup();
    elog(19, $c, 1216, 'AtEOXact_Aio')?.("open AIO batch at end of (sub-)transaction");
  }
  // As we aren't in batchmode, there shouldn't be any unsubmitted IOs.
}

/**
 * Need to submit staged but not yet submitted IOs using the fd, otherwise
 * the IO would end up targeting something bogus.
 */
export function pgaio_closing_fd(fd: number): void {
  // Might be called before AIO is initialized or in a subprocess that
  // doesn't use AIO.
  if (pgaio_my_backend === null) {
    return;
  }
  // For now just submit all staged IOs - we could be more selective, but
  // it's probably not worth it.
  if (pgaio_my_backend.num_staged_ios > 0) {
    ereport(13, $c, 1245, 'pgaio_closing_fd')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("submitting %d IOs before FD %d gets closed", pgaio_my_backend.num_staged_ios, fd));
    pgaio_submit_staged();
  }
  // If requested by the IO method, wait for all IOs that use the
  // to-be-closed FD.
  if (pgaio_method_ops.wait_on_fd_before_close) {
    // As waiting for one IO to complete may complete multiple IOs, we
    // can't just use a mutable list iterator. The maximum number of
    // in-flight IOs is fairly small, so just restart the loop after
    // waiting for an IO.
    while (!dclist_is_empty(pgaio_my_backend.in_flight_ios)) {
      let ioh: PgAioHandle = null;
      let generation: bigint = 0n;
      const iter = new dlist_iter();
      for (iter.end = pgaio_my_backend.in_flight_ios, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
        ioh = containerOf(iter.cur, PgAioHandle, 24);
        generation = ioh.generation;
        if (pgaio_io_uses_fd(ioh, fd)) {
          break;
        } else {
          ioh = null;
        }
      }
      if (ioh === null) {
        break;
      }
      ereport(13, $c, 1284, 'pgaio_closing_fd')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: waiting for IO before FD %d gets closed, %u in-flight IOs", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), fd, dclist_count(pgaio_my_backend.in_flight_ios)));
      // see comment in pgaio_io_wait_for_free() about raciness
      pgaio_io_wait(ioh, generation);
    }
  }
}

/** Registered as before_shmem_exit() callback in pgaio_init_backend() */
export function pgaio_shutdown(code: number, arg: Datum): void {
  // first clean up resources as we would at a transaction boundary
  AtEOXact_Aio(code === 0);
  // Before exiting, make sure that all IOs are finished. That has two main
  // purposes:
  //
  // - Some kernel-level AIO mechanisms don't deal well with the issuer of
  // an AIO exiting before IO completed
  //
  // - It'd be confusing to see partially finished IOs in stats views etc
  while (!dclist_is_empty(pgaio_my_backend.in_flight_ios)) {
    const ioh: PgAioHandle = containerOf(dlist_head_node(pgaio_my_backend.in_flight_ios), PgAioHandle, 24);
    const generation: bigint = ioh.generation;
    ereport(13, $c, 1320, 'pgaio_shutdown')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: waiting for IO to complete during shutdown, %u in-flight IOs", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), dclist_count(pgaio_my_backend.in_flight_ios)));
    // see comment in pgaio_io_wait_for_free() about raciness
    pgaio_io_wait(ioh, generation);
  }
  pgaio_my_backend = null;
}

export function assign_io_method(newval: number, extra: any): void {
  pgaio_method_ops = pgaio_method_ops_table[newval];
}

export function check_io_max_concurrency(newval: Arr<number>, extra: Arr<any>, source: GucSource): boolean {
  if (newval[0] === -1) {
    // Auto-tuning will be applied later during startup, as auto-tuning
    // depends on the value of various GUCs.
    return true;
  } else if (newval[0] === 0) {
    pre_format_elog_string(errno, null), set_GUC_check_errdetail_string(format_elog_string("Only -1 or values bigger than 0 are valid."));
    return false;
  }
  return true;
}
