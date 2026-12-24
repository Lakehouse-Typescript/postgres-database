// aio_init.c
//    AIO - Subsystem Initialization
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/aio_init.c
import { io_max_concurrency, pgaio_ctl, pgaio_method_ops, pgaio_shutdown, set_pgaio_ctl, set_pgaio_my_backend } from './aio.ts';
import { io_max_combine_limit } from '../buffer/bufmgr.ts';
import { before_shmem_exit } from '../ipc/ipc.ts';
import { ShmemRequestStructWithOpts } from '../ipc/shmem.ts';
import { ConditionVariableInit } from '../lmgr/condition_variable.ts';
import { MyProc } from '../lmgr/proc.ts';
import { MaxBackends, MyProcNumber, NBuffers } from '../../utils/init/globals.ts';
import { MyBackendType } from '../../utils/init/miscinit.ts';
import { SetConfigOption } from '../../utils/misc/guc.ts';
import { mul_size } from '../../utils/mmgr/mcxt.ts';
import { dclist_init, dclist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { B_IO_WORKER } from '../../../include/miscadmin.ts';
import { PGAIO_SUBMIT_BATCH_SIZE, PgAioBackend, PgAioCtl, PgAioHandle } from '../../../include/storage/aio_internal.ts';
import { PGAIO_RS_UNKNOWN } from '../../../include/storage/aio_types.ts';
import { NUM_AUXILIARY_PROCS } from '../../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { iovec } from '../../../include/system.ts';
import { PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT, PGC_S_OVERRIDE } from '../../../include/utils/guc.ts';
import { $, Arr, Ptr, arrRef, fillAs, globalRef, newBytes, struct, viewRef } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';

/** For error reports. */
const $c = 'aio_init.c';
export const AioShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: AioShmemRequest, init_fn: AioShmemInit, attach_fn: AioShmemAttach });

export let AioBackendShmemPtr: PgAioBackend = null;
export function set_AioBackendShmemPtr(v: PgAioBackend): PgAioBackend { return (AioBackendShmemPtr = v); }

export let AioHandleShmemPtr: PgAioHandle = null;
export function set_AioHandleShmemPtr(v: PgAioHandle): PgAioHandle { return (AioHandleShmemPtr = v); }

export let AioHandleIOVShmemPtr: iovec = null;
export function set_AioHandleIOVShmemPtr(v: iovec): iovec { return (AioHandleIOVShmemPtr = v); }

export let AioHandleDataShmemPtr: Arr<bigint> = null;
export function set_AioHandleDataShmemPtr(v: Arr<bigint>): Arr<bigint> { return (AioHandleDataShmemPtr = v); }

export function AioProcs(): number {
  // While AIO workers don't need their own AIO context, we can't currently
  // guarantee that nothing gets assigned to an IO worker's ProcNumber if we
  // just subtracted MAX_IO_WORKERS.
  return MaxBackends + NUM_AUXILIARY_PROCS >>> 0;
}

export function AioBackendShmemSize(): number {
  return mul_size(AioProcs(), PgAioBackend.$size);
}

export function AioHandleShmemSize(): number {
  let sz: number = 0;
  // verify AioChooseMaxConcurrency() did its thing
  // io handles
  sz = mul_size(AioProcs(), mul_size(io_max_concurrency, PgAioHandle.$size));
  return sz;
}

export function AioHandleIOVShmemSize(): number {
  // each IO handle can have up to io_max_combine_limit iovec objects
  return mul_size(16, mul_size(mul_size(io_max_combine_limit, AioProcs()), io_max_concurrency));
}

export function AioHandleDataShmemSize(): number {
  // each buffer referenced by an iovec can have associated data
  return mul_size(8, mul_size(mul_size(io_max_combine_limit, AioProcs()), io_max_concurrency));
}

/**
 * Choose a suitable value for io_max_concurrency.
 *
 * It's unlikely that we could have more IOs in flight than buffers that we
 * would be allowed to pin.
 *
 * On the upper end, apply a cap too - just because shared_buffers is large,
 * it doesn't make sense have millions of buffers undergo IO concurrently.
 */
export function AioChooseMaxConcurrency(): number {
  let max_backends: number = 0;
  let max_proportional_pins: number = 0;
  // Similar logic to LimitAdditionalPins()
  max_backends = MaxBackends + NUM_AUXILIARY_PROCS >>> 0;
  max_proportional_pins = ((NBuffers >>> 0) / max_backends) >>> 0 | 0;
  max_proportional_pins = max_proportional_pins > 1 ? max_proportional_pins : 1;
  // apply upper limit
  return max_proportional_pins < 64 ? max_proportional_pins : 64;
}

/** Register AIO subsystem's shared memory needs. */
export function AioShmemRequest(arg: any): void {
  // Resolve io_max_concurrency if not already done
  //
  // We prefer to report this value's source as PGC_S_DYNAMIC_DEFAULT.
  // However, if the DBA explicitly set io_max_concurrency = -1 in the
  // config file, then PGC_S_DYNAMIC_DEFAULT will fail to override that and
  // we must force the matter with PGC_S_OVERRIDE.
  if (io_max_concurrency === -1) {
    const buf = newBytes(32);
    pg_snprintf(buf, 32, "%d", AioChooseMaxConcurrency());
    SetConfigOption($("io_max_concurrency"), buf, PGC_POSTMASTER, PGC_S_DYNAMIC_DEFAULT);
    if (io_max_concurrency === -1) {
      // failed to apply it?
      SetConfigOption($("io_max_concurrency"), buf, PGC_POSTMASTER, PGC_S_OVERRIDE);
    }
  }
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioCtl"), size: PgAioCtl.$size, ptr: viewRef(globalRef(() => pgaio_ctl, (v) => { set_pgaio_ctl(v); }, "ptr"), PgAioCtl) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioBackend"), size: AioBackendShmemSize(), ptr: viewRef(globalRef(() => AioBackendShmemPtr, (v) => { AioBackendShmemPtr = v; }, "ptr"), PgAioBackend) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioHandle"), size: AioHandleShmemSize(), ptr: viewRef(globalRef(() => AioHandleShmemPtr, (v) => { AioHandleShmemPtr = v; }, "ptr"), PgAioHandle) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioHandleIOV"), size: AioHandleIOVShmemSize(), ptr: viewRef(globalRef(() => AioHandleIOVShmemPtr, (v) => { AioHandleIOVShmemPtr = v; }, "ptr"), iovec) }));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("AioHandleData"), size: AioHandleDataShmemSize(), ptr: arrRef(globalRef(() => AioHandleDataShmemPtr, (v) => { AioHandleDataShmemPtr = v; }, "ptr"), "u64") }));
  if (pgaio_method_ops.shmem_callbacks.request_fn) {
    pgaio_method_ops.shmem_callbacks.request_fn(pgaio_method_ops.shmem_callbacks.opaque_arg);
  }
}

/** Initialize AIO shared memory during postmaster startup. */
export function AioShmemInit(arg: any): void {
  let io_handle_off: number = 0;
  let iovec_off: number = 0;
  const per_backend_iovecs: number = io_max_concurrency * io_max_combine_limit >>> 0;
  pgaio_ctl.io_handle_count = Math.imul(AioProcs(), io_max_concurrency >>> 0) >>> 0;
  pgaio_ctl.iovec_count = Math.imul(AioProcs(), per_backend_iovecs) >>> 0;
  pgaio_ctl.backend_state = AioBackendShmemPtr;
  pgaio_ctl.io_handles = AioHandleShmemPtr;
  pgaio_ctl.iovecs = AioHandleIOVShmemPtr;
  pgaio_ctl.handle_data = AioHandleDataShmemPtr;
  for (let procno: number = 0; procno >>> 0 < AioProcs(); procno++) {
    const bs: PgAioBackend = PgAioBackend.at(pgaio_ctl.backend_state, procno);
    bs.io_handle_off = io_handle_off;
    io_handle_off = (io_handle_off + (io_max_concurrency >>> 0)) >>> 0;
    dclist_init(bs.idle_ios);
    fillAs(bs.staged_ios, "ptr", 0, 8 * PGAIO_SUBMIT_BATCH_SIZE);
    dclist_init(bs.in_flight_ios);
    // initialize per-backend IOs
    for (let i: number = 0; i < io_max_concurrency; i++) {
      const ioh: PgAioHandle = PgAioHandle.at(pgaio_ctl.io_handles, (bs.io_handle_off + (i >>> 0)) >>> 0);
      ioh.generation = 1n;
      ioh.owner_procno = procno;
      ioh.iovec_off = iovec_off;
      ioh.handle_data_len = 0;
      ioh.report_return = null;
      ioh.resowner = null;
      ioh.num_callbacks = 0;
      ioh.distilled_result.status = PGAIO_RS_UNKNOWN;
      ioh.flags = 0;
      ConditionVariableInit(ioh.cv);
      dclist_push_tail(bs.idle_ios, ioh.node);
      iovec_off = (iovec_off + (io_max_combine_limit >>> 0)) >>> 0;
    }
  }
  if (pgaio_method_ops.shmem_callbacks.init_fn) {
    pgaio_method_ops.shmem_callbacks.init_fn(pgaio_method_ops.shmem_callbacks.opaque_arg);
  }
}

export function AioShmemAttach(arg: any): void {
  if (pgaio_method_ops.shmem_callbacks.attach_fn) {
    pgaio_method_ops.shmem_callbacks.attach_fn(pgaio_method_ops.shmem_callbacks.opaque_arg);
  }
}

export function pgaio_init_backend(): void {
  // shouldn't be initialized twice
  if (MyBackendType === B_IO_WORKER) {
    return;
  }
  if (MyProc === null || MyProcNumber >>> 0 >= AioProcs()) {
    throw elog(21, $c, 247, 'pgaio_init_backend')("aio requires a normal PGPROC");
  }
  set_pgaio_my_backend(PgAioBackend.at(pgaio_ctl.backend_state, MyProcNumber));
  if (pgaio_method_ops.init_backend) {
    pgaio_method_ops.init_backend();
  }
  before_shmem_exit(pgaio_shutdown, 0);
}
