// setup.c
//   Code to set up a dynamic shared memory segments and a specified
//   number of background workers for shared memory message queue
//   testing.
//
// Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_shm_mq/setup.c
import { GetBackgroundWorkerPid, RegisterDynamicBackgroundWorker, TerminateBackgroundWorker } from '../../backend/postmaster/bgworker.ts';
import { cancel_on_dsm_detach, dsm_create, dsm_segment_address, dsm_segment_handle, on_dsm_detach } from '../../backend/storage/ipc/dsm.ts';
import { ResetLatch, WaitLatch } from '../../backend/storage/ipc/latch.ts';
import { shm_mq_attach, shm_mq_create, shm_mq_minimum_size, shm_mq_set_receiver, shm_mq_set_sender } from '../../backend/storage/ipc/shm_mq.ts';
import { shm_toc_allocate, shm_toc_create, shm_toc_estimate, shm_toc_insert } from '../../backend/storage/ipc/shm_toc.ts';
import { MyProc } from '../../backend/storage/lmgr/proc.ts';
import { WaitEventExtensionNew } from '../../backend/utils/activity/wait_event.ts';
import { errcode, errhint, errmsg } from '../../backend/utils/error/elog.ts';
import { MyLatch, MyProcPid } from '../../backend/utils/init/globals.ts';
import { CurTransactionContext, TopTransactionContext, add_size } from '../../backend/utils/mmgr/mcxt.ts';
import { BGWH_POSTMASTER_DIED, BGWH_STOPPED, BGWORKER_SHMEM_ACCESS, BGW_MAXLEN, BGW_NEVER_RESTART, BackgroundWorker, BgWorkerStart_ConsistentState } from '../../include/postmaster/bgworker.ts';
import { shm_toc_estimator } from '../../include/storage/shm_toc.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET } from '../../include/storage/waiteventset.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { $, Arr, Datum, Layout, Struct, alignDown, allocOf, elemAt, memset, refAt, subArr } from '../../runtime/c.ts';
import { DatumGetPointer, UInt32GetDatum } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS, SpinLockInit, spinOff, spinOn } from '../../runtime/process.ts';
import { PG_TEST_SHM_MQ_MAGIC, test_shm_mq_header } from './test_shm_mq.ts';
import type { BackgroundWorkerHandle } from '../../backend/postmaster/bgworker.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { shm_mq, shm_mq_handle } from '../../backend/storage/ipc/shm_mq.ts';
import type { shm_toc } from '../../backend/storage/ipc/shm_toc.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { BgwHandleStatus } from '../../include/postmaster/bgworker.ts';

export class worker_state extends Struct {
  nworkers: number = 0;
  handle: Arr<BackgroundWorkerHandle> = null;
  $copy(s: any): void { this.nworkers = s.nworkers; }
  $clear(): void { this.nworkers = 0; }
  static at(p: worker_state, i: number): worker_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["nworkers", 0, "i32", 0], ["handle", 8, "ptr[]", -1]];
}

/** For error reports. */
const $c = 'setup.c';

// value cached, fetched from shared memory
export let we_bgworker_startup: number = 0;
export function set_we_bgworker_startup(v: number): number { return (we_bgworker_startup = v); }

/**
 * Set up a dynamic shared memory segment and zero or more background workers
 * for a test run.
 */
export function test_shm_mq_setup(queue_size: bigint, nworkers: number, segp: Arr<dsm_segment>, output: Arr<shm_mq_handle>, input: Arr<shm_mq_handle>): void {
  const seg = [null] as Arr<dsm_segment>;
  const hdr = [null] as Arr<test_shm_mq_header>;
  const outq = [null] as Arr<shm_mq>; // placate compiler
  const inq = [null] as Arr<shm_mq>; // placate compiler
  let wstate: worker_state = null;
  // Set up a dynamic shared memory segment.
  setup_dynamic_shared_memory(queue_size, nworkers, seg, hdr, outq, inq);
  segp[0] = seg[0];
  // Register background workers.
  wstate = setup_background_workers(nworkers, seg[0]);
  // Attach the queues.
  output[0] = shm_mq_attach(outq[0], seg[0], wstate.handle[0]);
  input[0] = shm_mq_attach(inq[0], seg[0], wstate.handle[nworkers - 1]);
  // Wait for workers to become ready.
  wait_for_workers_to_become_ready(wstate, hdr[0]);
  // Once we reach this point, all workers are ready.  We no longer need to
  // kill them if we die; they'll die on their own as the message queues
  // shut down.
  cancel_on_dsm_detach(seg[0], cleanup_background_workers, wstate ?? 0);
  pfree(wstate);
}

/**
 * Set up a dynamic shared memory segment.
 *
 * We set up a small control region that contains only a test_shm_mq_header,
 * plus one region per message queue.  There are as many message queues as
 * the number of workers, plus one.
 */
export function setup_dynamic_shared_memory(queue_size: bigint, nworkers: number, segp: Arr<dsm_segment>, hdrp: Arr<test_shm_mq_header>, outp: Arr<shm_mq>, inp: Arr<shm_mq>): void {
  let i: number = 0;
  let segsize: number = 0;
  let seg: dsm_segment = null;
  let toc: shm_toc = null;
  let hdr: test_shm_mq_header = null;
  // Ensure a valid queue size.
  if (queue_size < 0n || BigInt.asUintN(64, queue_size) < BigInt(shm_mq_minimum_size)) {
    throw ereport(21, $c, 106, 'setup_dynamic_shared_memory')(errcode(50856066), errmsg("queue size must be at least %zu bytes", shm_mq_minimum_size));
  }
  if (Number(queue_size) !== Number(queue_size)) {
    throw ereport(21, $c, 111, 'setup_dynamic_shared_memory')(errcode(50856066), errmsg("queue size overflows size_t"));
  }
  const e = shm_toc_estimator.alloc();
  // Estimate how much shared memory we need.
  //
  // Because the TOC machinery may choose to insert padding of oddly-sized
  // requests, we must estimate each chunk separately.
  //
  // We need one key to register the location of the header, and we need
  // nworkers + 1 keys to track the locations of the message queues.
  e.space_for_chunks = 0, e.number_of_keys = 0;
  e.space_for_chunks = add_size(e.space_for_chunks, 32);
  for (i = 0; i <= nworkers; ++i) {
    e.space_for_chunks = add_size(e.space_for_chunks, alignDown(Number(queue_size) + 31, 32));
  }
  e.number_of_keys = add_size(e.number_of_keys, 2 + nworkers);
  segsize = shm_toc_estimate(e);
  // Create the shared memory segment and establish a table of contents.
  seg = dsm_create(shm_toc_estimate(e), 0);
  toc = shm_toc_create(2046501959n, dsm_segment_address(seg), segsize);
  // Set up the header region.
  hdr = test_shm_mq_header.of(shm_toc_allocate(toc, test_shm_mq_header.$size));
  SpinLockInit(refAt(hdr, 0, "i32"));
  hdr.workers_total = nworkers;
  hdr.workers_attached = 0;
  hdr.workers_ready = 0;
  shm_toc_insert(toc, 0n, hdr);
  // Set up one message queue per worker, plus one.
  for (i = 0; i <= nworkers; ++i) {
    let mq: shm_mq = null;
    mq = shm_mq_create(shm_toc_allocate(toc, Number(queue_size)), Number(queue_size));
    shm_toc_insert(toc, BigInt.asUintN(64, BigInt(i + 1)), mq);
    if (i === 0) {
      // We send messages to the first queue.
      shm_mq_set_sender(mq, MyProc);
      outp[0] = mq;
    }
    if (i === nworkers) {
      // We receive messages from the last queue.
      shm_mq_set_receiver(mq, MyProc);
      inp[0] = mq;
    }
  }
  // Return results to caller.
  segp[0] = seg;
  hdrp[0] = hdr;
}

/** Register background workers. */
export function setup_background_workers(nworkers: number, seg: dsm_segment): worker_state {
  let oldcontext: MemoryContextData = null;
  let wstate: worker_state = null;
  let i: number = 0;
  // We need the worker_state object and the background worker handles to
  // which it points to be allocated in CurTransactionContext rather than
  // ExprContext; otherwise, they'll be destroyed before the on_dsm_detach
  // hooks run.
  oldcontext = MemoryContextSwitchTo(CurTransactionContext);
  // Create worker state object.
  wstate = allocOf(worker_state, 8 /* handle */ + 8 * nworkers);
  wstate.nworkers = 0;
  // Arrange to kill all the workers if we abort before all workers are
  // finished hooking themselves up to the dynamic shared memory segment.
  //
  // If we die after all the workers have finished hooking themselves up to
  // the dynamic shared memory segment, we'll mark the two queues to which
  // we're directly connected as detached, and the worker(s) connected to
  // those queues will exit, marking any other queues to which they are
  // connected as detached.  This will cause any as-yet-unaware workers
  // connected to those queues to exit in their turn, and so on, until
  // everybody exits.
  //
  // But suppose the workers which are supposed to connect to the queues to
  // which we're directly attached exit due to some error before they
  // actually attach the queues.  The remaining workers will have no way of
  // knowing this.  From their perspective, they're still waiting for those
  // workers to start, when in fact they've already died.
  on_dsm_detach(seg, cleanup_background_workers, wstate ?? 0);
  const worker = BackgroundWorker.alloc();
  // Configure a worker.
  memset(worker, 0, BackgroundWorker.$size);
  worker.bgw_flags = BGWORKER_SHMEM_ACCESS;
  worker.bgw_start_time = BgWorkerStart_ConsistentState;
  worker.bgw_restart_time = BGW_NEVER_RESTART;
  pg_sprintf(worker.bgw_library_name, "test_shm_mq");
  pg_sprintf(worker.bgw_function_name, "test_shm_mq_main");
  pg_snprintf(worker.bgw_type, BGW_MAXLEN, "test_shm_mq");
  worker.bgw_main_arg = UInt32GetDatum(dsm_segment_handle(seg));
  // set bgw_notify_pid, so we can detect if the worker stops
  worker.bgw_notify_pid = MyProcPid;
  // Register the workers.
  for (i = 0; i < nworkers; ++i) {
    pg_snprintf(worker.bgw_name, BGW_MAXLEN, "test_shm_mq worker %d", i + 1);
    if (!RegisterDynamicBackgroundWorker(worker, subArr(wstate.handle, i))) {
      throw ereport(21, $c, 235, 'setup_background_workers')(errcode(197), errmsg("could not register background process"), errhint("You may need to increase \"max_worker_processes\"."));
    }
    ++wstate.nworkers;
  }
  // All done.
  MemoryContextSwitchTo(oldcontext);
  return wstate;
}

export function cleanup_background_workers(seg: dsm_segment, arg: Datum): void {
  const wstate: worker_state = DatumGetPointer(arg);
  while (wstate.nworkers > 0) {
    --wstate.nworkers;
    TerminateBackgroundWorker(wstate.handle[wstate.nworkers]);
  }
}

export function wait_for_workers_to_become_ready(wstate: worker_state, hdr: test_shm_mq_header): void {
  let result: boolean = false;
  for (;;) {
    let workers_ready: number = 0;
    // If all the workers are ready, we have succeeded.
    spinOn(hdr.$m, hdr.$o);
    workers_ready = hdr.workers_ready;
    spinOff(hdr.$m, hdr.$o);
    if (workers_ready >= wstate.nworkers) {
      result = true;
      break;
    }
    // If any workers (or the postmaster) have died, we have failed.
    if (!check_worker_status(wstate)) {
      result = false;
      break;
    }
    // first time, allocate or get the custom wait event
    if (we_bgworker_startup === 0) {
      we_bgworker_startup = WaitEventExtensionNew($("TestShmMqBgWorkerStartup"));
    }
    // Wait to be signaled.
    WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, we_bgworker_startup);
    // Reset the latch so we don't spin.
    ResetLatch(MyLatch);
    // An interrupt may have occurred while we were waiting.
    CHECK_FOR_INTERRUPTS();
  }
  if (!result) {
    throw ereport(21, $c, 302, 'wait_for_workers_to_become_ready')(errcode(197), errmsg("one or more background workers failed to start"));
  }
}

export function check_worker_status(wstate: worker_state): boolean {
  let n: number = 0;
  // If any workers (or the postmaster) have died, we have failed.
  for (n = 0; n < wstate.nworkers; ++n) {
    let status: BgwHandleStatus = 0;
    const pid = [0];
    status = GetBackgroundWorkerPid(wstate.handle[n], pid);
    if (status === BGWH_STOPPED || status === BGWH_POSTMASTER_DIED) {
      return false;
    }
  }
  // Otherwise, things still look OK.
  return true;
}
