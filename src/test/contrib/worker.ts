// worker.c
//   Code for sample worker making use of shared memory message queues.
//   Our test worker simply reads messages from one message queue and
//   writes them back out to another message queue.  In a real
//   application, you'd presumably want the worker to do some more
//   complex calculation rather than simply returning the input,
//   but it should be possible to use much of the control logic just
//   as presented here.
//
// Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_shm_mq/worker.c
import { BackgroundWorkerUnblockSignals } from '../../backend/postmaster/bgworker.ts';
import { MyBgworkerEntry } from '../../backend/postmaster/postmaster.ts';
import { dsm_attach, dsm_detach, dsm_segment_address } from '../../backend/storage/ipc/dsm.ts';
import { proc_exit } from '../../backend/storage/ipc/ipc.ts';
import { SetLatch } from '../../backend/storage/ipc/latch.ts';
import { BackendPidGetProc } from '../../backend/storage/ipc/procarray.ts';
import { shm_mq, shm_mq_attach, shm_mq_receive, shm_mq_send, shm_mq_set_receiver, shm_mq_set_sender } from '../../backend/storage/ipc/shm_mq.ts';
import { shm_toc_attach, shm_toc_lookup } from '../../backend/storage/ipc/shm_toc.ts';
import { MyProc } from '../../backend/storage/lmgr/proc.ts';
import { errcode, errmsg } from '../../backend/utils/error/elog.ts';
import { SHM_MQ_SUCCESS } from '../../include/storage/shm_mq.ts';
import { Arr, Datum, refAt } from '../../runtime/c.ts';
import { DatumGetUInt32 } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS, spinOff, spinOn } from '../../runtime/process.ts';
import { PG_TEST_SHM_MQ_MAGIC, test_shm_mq_header } from './test_shm_mq.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../../backend/storage/ipc/shm_mq.ts';
import type { shm_toc } from '../../backend/storage/ipc/shm_toc.ts';
import type { PGPROC } from '../../include/storage/proc.ts';
import type { shm_mq_result } from '../../include/storage/shm_mq.ts';

/** For error reports. */
const $c = 'worker.c';

/**
 * Background worker entrypoint.
 *
 * This is intended to demonstrate how a background worker can be used to
 * facilitate a parallel computation.  Most of the logic here is fairly
 * boilerplate stuff, designed to attach to the shared memory segment,
 * notify the user backend that we're alive, and so on.  The
 * application-specific bits of logic that you'd replace for your own worker
 * are attach_to_queues() and copy_messages().
 */
export function test_shm_mq_main(main_arg: Datum): never {
  let seg: dsm_segment = null;
  let toc: shm_toc = null;
  const inqh = [null] as Arr<shm_mq_handle>;
  const outqh = [null] as Arr<shm_mq_handle>;
  let hdr: test_shm_mq_header = null;
  let myworkernumber: number = 0;
  let registrant: PGPROC = null;
  // Unblock signals.  The standard signal handlers are OK for us.
  BackgroundWorkerUnblockSignals();
  // Connect to the dynamic shared memory segment.
  //
  // The backend that registered this worker passed us the ID of a shared
  // memory segment to which we must attach for further instructions.  Once
  // we've mapped the segment in our address space, attach to the table of
  // contents so we can locate the various data structures we'll need to
  // find within the segment.
  //
  // Note: at this point, we have not created any ResourceOwner in this
  // process.  This will result in our DSM mapping surviving until process
  // exit, which is fine.  If there were a ResourceOwner, it would acquire
  // ownership of the mapping, but we have no need for that.
  seg = dsm_attach(DatumGetUInt32(main_arg));
  if (seg === null) {
    throw ereport(21, $c, 78, 'test_shm_mq_main')(errcode(325), errmsg("unable to map dynamic shared memory segment"));
  }
  toc = shm_toc_attach(2046501959n, dsm_segment_address(seg));
  if (toc === null) {
    throw ereport(21, $c, 83, 'test_shm_mq_main')(errcode(325), errmsg("bad magic number in dynamic shared memory segment"));
  }
  // Acquire a worker number.
  //
  // By convention, the process registering this background worker should
  // have stored the control structure at key 0.  We look up that key to
  // find it.  Our worker number gives our identity: there may be just one
  // worker involved in this parallel operation, or there may be many.
  hdr = test_shm_mq_header.of(shm_toc_lookup(toc, 0n, false));
  spinOn(hdr.$m, hdr.$o);
  myworkernumber = ++hdr.workers_attached;
  spinOff(hdr.$m, hdr.$o);
  if (myworkernumber > hdr.workers_total) {
    throw ereport(21, $c, 100, 'test_shm_mq_main')(errcode(325), errmsg("too many message queue testing workers already"));
  }
  // Attach to the appropriate message queues.
  attach_to_queues(seg, toc, myworkernumber, inqh, outqh);
  // Indicate that we're fully initialized and ready to begin the main part
  // of the parallel operation.
  //
  // Once we signal that we're ready, the user backend is entitled to assume
  // that our on_dsm_detach callbacks will fire before we disconnect from
  // the shared memory segment and exit.  Generally, that means we must have
  // attached to all relevant dynamic shared memory data structures by now.
  spinOn(hdr.$m, hdr.$o);
  ++hdr.workers_ready;
  spinOff(hdr.$m, hdr.$o);
  registrant = BackendPidGetProc(MyBgworkerEntry.bgw_notify_pid);
  if (registrant === null) {
    elog(14, $c, 124, 'test_shm_mq_main')?.("registrant backend has exited prematurely");
    proc_exit(1);
  }
  SetLatch(registrant.procLatch);
  // Do the work.
  copy_messages(inqh[0], outqh[0]);
  // We're done.  For cleanliness, explicitly detach from the shared memory
  // segment (that would happen anyway during process exit, though).
  dsm_detach(seg);
  proc_exit(1);
  throw new Error('unreachable');
}

/**
 * Attach to shared memory message queues.
 *
 * We use our worker number to determine to which queue we should attach.
 * The queues are registered at keys 1..<number-of-workers>.  The user backend
 * writes to queue #1 and reads from queue #<number-of-workers>; each worker
 * reads from the queue whose number is equal to its worker number and writes
 * to the next higher-numbered queue.
 */
export function attach_to_queues(seg: dsm_segment, toc: shm_toc, myworkernumber: number, inqhp: Arr<shm_mq_handle>, outqhp: Arr<shm_mq_handle>): void {
  let inq: shm_mq = null;
  let outq: shm_mq = null;
  inq = shm_mq.of(shm_toc_lookup(toc, BigInt.asUintN(64, BigInt(myworkernumber)), false));
  shm_mq_set_receiver(inq, MyProc);
  inqhp[0] = shm_mq_attach(inq, seg, null);
  outq = shm_mq.of(shm_toc_lookup(toc, BigInt.asUintN(64, BigInt(myworkernumber + 1)), false));
  shm_mq_set_sender(outq, MyProc);
  outqhp[0] = shm_mq_attach(outq, seg, null);
}

/**
 * Loop, receiving and sending messages, until the connection is broken.
 *
 * This is the "real work" performed by this worker process.  Everything that
 * happens before this is initialization of one form or another, and everything
 * after this point is cleanup.
 */
export function copy_messages(inqh: shm_mq_handle, outqh: shm_mq_handle): void {
  const len = [0];
  const data = [null] as Arr<any>;
  let res: shm_mq_result = 0;
  for (;;) {
    // Notice any interrupts that have occurred.
    CHECK_FOR_INTERRUPTS();
    // Receive a message.
    res = shm_mq_receive(inqh, len, data, false);
    if (res !== SHM_MQ_SUCCESS) {
      break;
    }
    // Send it back out.
    res = shm_mq_send(outqh, len[0], data[0], false, true);
    if (res !== SHM_MQ_SUCCESS) {
      break;
    }
  }
}
