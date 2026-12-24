// aio_callback.c
//   AIO - Functionality related to callbacks that can be registered on IO
//   Handles
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/aio_callback.c
import { pgaio_ctl, pgaio_io_get_id, pgaio_io_get_state_name, pgaio_result_status_string } from './aio.ts';
import { pgaio_io_get_op_name } from './aio_io.ts';
import { pgaio_io_get_target_name } from './aio_target.ts';
import { aio_local_buffer_readv_cb, aio_shared_buffer_readv_cb } from '../buffer/bufmgr.ts';
import { aio_md_readv_cb } from '../smgr/md.ts';
import { errhidecontext, errhidestmt, errmsg_internal } from '../../utils/error/elog.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { PGAIO_HANDLE_MAX_CALLBACKS, PGAIO_HCB_INVALID, PgAioHandleCallbacks } from '../../../include/storage/aio.ts';
import { PGAIO_RS_OK, PgAioResult } from '../../../include/storage/aio_types.ts';
import { $, Arr, Layout, Ptr, Struct, elemAt, onLoad, setPlain, struct, structArray, subArr } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { PgAioHandleCallbackID } from '../../../include/storage/aio.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';
import type { PgAioTargetData } from '../../../include/storage/aio_types.ts';

export class PgAioHandleCallbacksEntry extends Struct {
  cb: PgAioHandleCallbacks = null;
  name: Ptr = null;
  $copy(s: any): void { this.cb = s.cb; this.name = s.name; }
  $clear(): void { this.cb = null; this.name = null; }
  static at(p: PgAioHandleCallbacksEntry, i: number): PgAioHandleCallbacksEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cb", 0, "ptr", 0], ["name", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'aio_callback.c';

// just to have something to put into aio_handle_cbs
export const aio_invalid_cb: PgAioHandleCallbacks = struct(PgAioHandleCallbacks, { stage: null });

// Callback definition for the callbacks that can be registered on an IO
// handle.  See PgAioHandleCallbackID's definition for an explanation for why
// callbacks are not identified by a pointer.
export let aio_handle_cbs: PgAioHandleCallbacksEntry[] = null;
onLoad(() => { aio_handle_cbs = structArray(PgAioHandleCallbacksEntry, 4, [{ cb: aio_invalid_cb, name: $("aio_invalid_cb") }, { cb: aio_md_readv_cb, name: $("aio_md_readv_cb") }, { cb: aio_shared_buffer_readv_cb, name: $("aio_shared_buffer_readv_cb") }, { cb: aio_local_buffer_readv_cb, name: $("aio_local_buffer_readv_cb") }]); });

// Public callback related functions operating on IO Handles

/**
 * Register callback for the IO handle.
 *
 * Only a limited number (PGAIO_HANDLE_MAX_CALLBACKS) of callbacks can be
 * registered for each IO.
 *
 * Callbacks need to be registered before [indirectly] calling
 * pgaio_io_start_*(), as the IO may be executed immediately.
 *
 * A callback can be passed a small bit of data, e.g. to indicate whether to
 * zero a buffer if it is invalid.
 *
 *
 * Note that callbacks are executed in critical sections.  This is necessary
 * to be able to execute IO in critical sections (consider e.g. WAL
 * logging). To perform AIO we first need to acquire a handle, which, if there
 * are no free handles, requires waiting for IOs to complete and to execute
 * their completion callbacks.
 *
 * Callbacks may be executed in the issuing backend but also in another
 * backend (because that backend is waiting for the IO) or in IO workers (if
 * io_method=worker is used).
 *
 *
 * See PgAioHandleCallbackID's definition for an explanation for why
 * callbacks are not identified by a pointer.
 */
export function pgaio_io_register_callbacks(ioh: PgAioHandle, cb_id: PgAioHandleCallbackID, cb_data: number): void {
  const ce: PgAioHandleCallbacksEntry = aio_handle_cbs[cb_id];
  if (cb_id >= 4) {
    throw elog(21, $c, 93, 'pgaio_io_register_callbacks')("callback %d is out of range", cb_id);
  }
  if (aio_handle_cbs[cb_id].cb.complete_shared === null && aio_handle_cbs[cb_id].cb.complete_local === null) {
    throw elog(21, $c, 96, 'pgaio_io_register_callbacks')("callback %d does not have a completion callback", cb_id);
  }
  if (ioh.num_callbacks >= PGAIO_HANDLE_MAX_CALLBACKS) {
    throw elog(24, $c, 98, 'pgaio_io_register_callbacks')("too many callbacks, the max is %d", 4);
  }
  ioh.callbacks$put(ioh.num_callbacks, cb_id & 0xff);
  ioh.callbacks_data$put(ioh.num_callbacks, cb_data);
  ereport(12, $c, 103, 'pgaio_io_register_callbacks')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: adding cb #%d, id %d/%s", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), ioh.num_callbacks + 1, cb_id, ce.name));
  ioh.num_callbacks = ioh.num_callbacks + 1;
}

/**
 * Associate an array of data with the Handle. This is e.g. useful to the
 * transport knowledge about which buffers a multi-block IO affects to
 * completion callbacks.
 *
 * Right now this can be done only once for each IO, even though multiple
 * callbacks can be registered. There aren't any known usecases requiring more
 * and the required amount of shared memory does add up, so it doesn't seem
 * worth multiplying memory usage by PGAIO_HANDLE_MAX_CALLBACKS.
 */
export function pgaio_io_set_handle_data_64(ioh: PgAioHandle, data: Arr<bigint>, len: number): void {
  for (let i: number = 0; i < len; i++) {
    pgaio_ctl.handle_data[(ioh.iovec_off + (i >>> 0)) >>> 0] = data[i];
  }
  ioh.handle_data_len = len;
}

/**
 * Convenience version of pgaio_io_set_handle_data_64() that converts a 32bit
 * array to a 64bit array. Without it callers would end up needing to
 * open-code equivalent code.
 */
export function pgaio_io_set_handle_data_32(ioh: PgAioHandle, data: Arr<number>, len: number): void {
  for (let i: number = 0; i < len; i++) {
    pgaio_ctl.handle_data[(ioh.iovec_off + (i >>> 0)) >>> 0] = BigInt(data[i]);
  }
  ioh.handle_data_len = len;
}

/** Return data set with pgaio_io_set_handle_data_*(). */
export function pgaio_io_get_handle_data(ioh: PgAioHandle, len: Ptr): Arr<bigint> {
  len.$m.u8[len.$o] = ioh.handle_data_len;
  return subArr(pgaio_ctl.handle_data, ioh.iovec_off);
}

/** Public IO Result related functions */
export function pgaio_result_report(result: PgAioResult, target_data: PgAioTargetData, elevel: number): void {
  const cb_id: PgAioHandleCallbackID = result.id;
  const ce: PgAioHandleCallbacksEntry = aio_handle_cbs[cb_id];
  if (ce.cb.report === null) {
    throw elog(21, $c, 182, 'pgaio_result_report')("callback %d/%s does not have report callback", result.id | 0, ce.name);
  }
  ce.cb.report(setPlain(PgAioResult.alloc(), result, 8), target_data, elevel);
}

// Internal callback related functions operating on IO Handles

/** Internal function which invokes ->stage for all the registered callbacks. */
export function pgaio_io_call_stage(ioh: PgAioHandle): void {
  for (let i: number = ioh.num_callbacks; i > 0; i--) {
    const cb_id: PgAioHandleCallbackID = ioh.callbacks$at(i - 1);
    const cb_data: number = ioh.callbacks_data$at(i - 1);
    const ce: PgAioHandleCallbacksEntry = aio_handle_cbs[cb_id];
    if (ce.cb.stage === null) {
      continue;
    }
    ereport(12, $c, 213, 'pgaio_io_call_stage')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: calling cb #%d %d/%s->stage(%u)", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), i, cb_id, ce.name, cb_data));
    ce.cb.stage(ioh, cb_data);
  }
}

/**
 * Internal function which invokes ->complete_shared for all the registered
 * callbacks.
 */
export function pgaio_io_call_complete_shared(ioh: PgAioHandle): void {
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  let result = PgAioResult.alloc();
  result.status = PGAIO_RS_OK; // low level IO is always considered OK
  result.result = ioh.result;
  result.id = PGAIO_HCB_INVALID;
  result.error_data = 0;
  // Call callbacks with the last registered (innermost) callback first.
  // Each callback can modify the result forwarded to the next callback.
  for (let i: number = ioh.num_callbacks; i > 0; i--) {
    const cb_id: PgAioHandleCallbackID = ioh.callbacks$at(i - 1);
    const cb_data: number = ioh.callbacks_data$at(i - 1);
    const ce: PgAioHandleCallbacksEntry = aio_handle_cbs[cb_id];
    if (ce.cb.complete_shared === null) {
      continue;
    }
    ereport(11, $c, 252, 'pgaio_io_call_complete_shared')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: calling cb #%d, id %d/%s->complete_shared(%u) with distilled result: (status %s, id %u, error_data %d, result %d)", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), i, cb_id, ce.name, cb_data, pgaio_result_status_string(result.status), result.id | 0, result.error_data | 0, result.result));
    setPlain(result, ce.cb.complete_shared(ioh, setPlain(PgAioResult.alloc(), result, 8), cb_data), 8);
    // the callback should never transition to unknown
  }
  setPlain(ioh.distilled_result, result, 8);
  ereport(12, $c, 266, 'pgaio_io_call_complete_shared')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: after shared completion: distilled result: (status %s, id %u, error_data: %d, result %d), raw_result: %d", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), pgaio_result_status_string(result.status), result.id | 0, result.error_data | 0, result.result, ioh.result));
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Internal function which invokes ->complete_local for all the registered
 * callbacks.
 *
 * Returns ioh->distilled_result after, possibly, being modified by local
 * callbacks.
 *
 * XXX: It'd be nice to deduplicate with pgaio_io_call_complete_shared().
 */
export function pgaio_io_call_complete_local(ioh: PgAioHandle): PgAioResult {
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  let result = PgAioResult.alloc();
  // start with distilled result from shared callback
  setPlain(result, ioh.distilled_result, 8);
  for (let i: number = ioh.num_callbacks; i > 0; i--) {
    const cb_id: PgAioHandleCallbackID = ioh.callbacks$at(i - 1);
    const cb_data: number = ioh.callbacks_data$at(i - 1);
    const ce: PgAioHandleCallbacksEntry = aio_handle_cbs[cb_id];
    if (ce.cb.complete_local === null) {
      continue;
    }
    ereport(11, $c, 307, 'pgaio_io_call_complete_local')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: calling cb #%d, id %d/%s->complete_local(%u) with distilled result: status %s, id %u, error_data %d, result %d", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), i, cb_id, ce.name, cb_data, pgaio_result_status_string(result.status), result.id | 0, result.error_data | 0, result.result));
    setPlain(result, ce.cb.complete_local(ioh, setPlain(PgAioResult.alloc(), result, 8), cb_data), 8);
    // the callback should never transition to unknown
  }
  // Note that we don't save the result in ioh->distilled_result, the local
  // callback's result should not ever matter to other waiters. However, the
  // local backend does care, so we return the result as modified by local
  // callbacks, which then can be passed to ioh->report_return->result.
  ereport(12, $c, 324, 'pgaio_io_call_complete_local')?.(errhidestmt(true), errhidecontext(true), errmsg_internal("io %-10d|op %-5s|target %-4s|state %-16s: after local completion: result: (status %s, id %u, error_data %d, result %d), raw_result: %d", pgaio_io_get_id(ioh), pgaio_io_get_op_name(ioh), pgaio_io_get_target_name(ioh), pgaio_io_get_state_name(ioh), pgaio_result_status_string(result.status), result.id | 0, result.error_data | 0, result.result, ioh.result));
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
  return result;
}
