// tqueue.c
//   Use shm_mq to send & receive tuples between parallel backends
//
// A DestReceiver of type DestTupleQueue, which is a TQueueDestReceiver
// under the hood, writes tuples from the executor to a shm_mq.
//
// A TupleQueueReader reads tuples from a shm_mq and returns the tuples.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/tqueue.c
import { ExecFetchSlotMinimalTuple } from './execTuples.ts';
import { shm_mq_detach, shm_mq_receive, shm_mq_send } from '../storage/ipc/shm_mq.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { MinimalTupleData } from '../../include/access/htup_details.ts';
import { SHM_MQ_DETACHED, SHM_MQ_SUCCESS, SHM_MQ_WOULD_BLOCK } from '../../include/storage/shm_mq.ts';
import { DestReceiver, DestTupleQueue } from '../../include/tcop/dest.ts';
import { Arr, Layout, Struct, bare, elemAt, sizeof } from '../../runtime/c.ts';
import { ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { shm_mq_handle } from '../storage/ipc/shm_mq.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { shm_mq_result } from '../../include/storage/shm_mq.ts';

/**
 * DestReceiver object's private contents
 *
 * queue is a pointer to data supplied by DestReceiver's caller.
 */
export class TQueueDestReceiver extends bare(DestReceiver) {
  /** shm_mq to send to */
  queue: shm_mq_handle = null;
  constructor() { super(); this.receiveSlot = null; this.rStartup = null; this.rShutdown = null; this.rDestroy = null; this.mydest = 0; }
  $copy(s: any): void { super.$copy(s); this.queue = s.queue; }
  $clear(): void { super.$clear(); this.queue = null; }
  static at(p: TQueueDestReceiver, i: number): TQueueDestReceiver { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["queue", 40, "ptr", 0]];
}

/**
 * TupleQueueReader object's private contents
 *
 * queue is a pointer to data supplied by reader's caller.
 *
 * "typedef struct TupleQueueReader TupleQueueReader" is in tqueue.h
 */
export class TupleQueueReader extends Struct {
  /** shm_mq to receive from */
  queue: shm_mq_handle = null;
  $copy(s: any): void { this.queue = s.queue; }
  $clear(): void { this.queue = null; }
  static at(p: TupleQueueReader, i: number): TupleQueueReader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["queue", 0, "ptr", 0]];
}

/** For error reports. */
const $c = 'tqueue.c';

// DestReceiver object's private contents
//
// queue is a pointer to data supplied by DestReceiver's caller.

// public fields

// shm_mq to send to

// TupleQueueReader object's private contents
//
// queue is a pointer to data supplied by reader's caller.
//
// "typedef struct TupleQueueReader TupleQueueReader" is in tqueue.h

// shm_mq to receive from

/**
 * Receive a tuple from a query, and send it to the designated shm_mq.
 *
 * Returns true if successful, false if shm_mq has been detached.
 */
export function tqueueReceiveSlot(slot: TupleTableSlot, self: DestReceiver): boolean {
  const tqueue: TQueueDestReceiver = self as any as TQueueDestReceiver;
  let tuple: MinimalTupleData = null;
  let result: shm_mq_result = 0;
  const should_free = [false];
  // Send the tuple itself.
  tuple = ExecFetchSlotMinimalTuple(slot, should_free);
  result = shm_mq_send(tqueue.queue, tuple.t_len, tuple, false, false);
  if (should_free[0]) {
    pfree(tuple);
  }
  // Check for failure.
  if (result === SHM_MQ_DETACHED) {
    return false;
  } else if (result !== SHM_MQ_SUCCESS) {
    throw ereport(21, $c, 72, 'tqueueReceiveSlot')(errcode(325), errmsg("could not send tuple to shared-memory queue"));
  }
  return true;
}

/** Prepare to receive tuples from executor. */
export function tqueueStartupReceiver(self: DestReceiver, operation: number, typeinfo: TupleDescData): void {
  // do nothing
}

/** Clean up at end of an executor run */
export function tqueueShutdownReceiver(self: DestReceiver): void {
  const tqueue: TQueueDestReceiver = self as any as TQueueDestReceiver;
  if (tqueue.queue !== null) {
    shm_mq_detach(tqueue.queue);
  }
  tqueue.queue = null;
}

/** Destroy receiver when done with it */
export function tqueueDestroyReceiver(self: DestReceiver): void {
  const tqueue: TQueueDestReceiver = self as any as TQueueDestReceiver;
  // We probably already detached from queue, but let's be sure
  if (tqueue.queue !== null) {
    shm_mq_detach(tqueue.queue);
  }
  pfree(self);
}

/** Create a DestReceiver that writes tuples to a tuple queue. */
export function CreateTupleQueueDestReceiver(handle: shm_mq_handle): DestReceiver {
  let self: TQueueDestReceiver = null;
  self = new TQueueDestReceiver();
  self.receiveSlot = tqueueReceiveSlot;
  self.rStartup = tqueueStartupReceiver;
  self.rShutdown = tqueueShutdownReceiver;
  self.rDestroy = tqueueDestroyReceiver;
  self.mydest = DestTupleQueue;
  self.queue = handle;
  return self;
}

/** Create a tuple queue reader. */
export function CreateTupleQueueReader(handle: shm_mq_handle): TupleQueueReader {
  const reader: TupleQueueReader = new TupleQueueReader();
  reader.queue = handle;
  return reader;
}

/**
 * Destroy a tuple queue reader.
 *
 * Note: cleaning up the underlying shm_mq is the caller's responsibility.
 * We won't access it here, as it may be detached already.
 */
export function DestroyTupleQueueReader(reader: TupleQueueReader): void {
  pfree(reader);
}

/**
 * Fetch a tuple from a tuple queue reader.
 *
 * The return value is NULL if there are no remaining tuples or if
 * nowait = true and no tuple is ready to return.  *done, if not NULL,
 * is set to true when there are no remaining tuples and otherwise to false.
 *
 * The returned tuple, if any, is either in shared memory or a private buffer
 * and should not be freed.  The pointer is invalid after the next call to
 * TupleQueueReaderNext().
 *
 * Even when shm_mq_receive() returns SHM_MQ_WOULD_BLOCK, this can still
 * accumulate bytes from a partially-read message, so it's useful to call
 * this with nowait = true even if nothing is returned.
 */
export function TupleQueueReaderNext(reader: TupleQueueReader, nowait: boolean, done: Arr<boolean>): MinimalTupleData {
  let tuple: MinimalTupleData = null;
  let result: shm_mq_result = 0;
  const nbytes = [0];
  const data = [null] as Arr<any>;
  if (done !== null) {
    done[0] = false;
  }
  // Attempt to read a message.
  result = shm_mq_receive(reader.queue, nbytes, data, nowait);
  // If queue is detached, set *done and return NULL.
  if (result === SHM_MQ_DETACHED) {
    if (done !== null) {
      done[0] = true;
    }
    return null;
  }
  // In non-blocking mode, bail out if no message ready yet.
  if (result === SHM_MQ_WOULD_BLOCK) {
    return null;
  }
  // Return a pointer to the queue memory directly (which had better be
  // sufficiently aligned).
  tuple = MinimalTupleData.of(data[0]);
  return tuple;
}
