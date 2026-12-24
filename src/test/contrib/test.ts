// test.c
//   Test harness code for shared memory message queues.
//
// Copyright (c) 2013-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/test/modules/test_shm_mq/test.c
import { dsm_detach } from '../../backend/storage/ipc/dsm.ts';
import { ResetLatch, WaitLatch } from '../../backend/storage/ipc/latch.ts';
import { shm_mq_receive, shm_mq_send } from '../../backend/storage/ipc/shm_mq.ts';
import { WaitEventExtensionNew } from '../../backend/utils/activity/wait_event.ts';
import { errcode, errdetail, errmsg } from '../../backend/utils/error/elog.ts';
import { pg_detoast_datum_packed } from '../../backend/utils/fmgr/fmgr.ts';
import { MyLatch } from '../../backend/utils/init/globals.ts';
import { Pg_finfo_record, Pg_magic_struct } from '../../include/fmgr.ts';
import { SHM_MQ_DETACHED, SHM_MQ_SUCCESS } from '../../include/storage/shm_mq.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET } from '../../include/storage/waiteventset.ts';
import { $, Arr, Datum, Ptr, charArray, struct } from '../../runtime/c.ts';
import { DatumGetBool, DatumGetInt32, DatumGetInt64, DatumGetPointer, VARDATA_ANY, VARSIZE_ANY_EXHDR } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { test_shm_mq_setup } from './setup.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../../backend/storage/ipc/shm_mq.ts';
import type { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import type { shm_mq_result } from '../../include/storage/shm_mq.ts';

/** For error reports. */
const $c = 'test.c';

let Pg_magic_func$Pg_magic_data: Pg_magic_struct = struct(Pg_magic_struct, { len: Pg_magic_struct.$size, abi_fields: { version: 1900, funcmaxargs: 100, indexmaxkeys: 32, namedatalen: 64, float8byval: 1, abi_extra: charArray("PostgreSQL", 32) }, name: null });

export function Pg_magic_func(): Pg_magic_struct {
  return Pg_magic_func$Pg_magic_data;
}

let pg_finfo_test_shm_mq$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_shm_mq(): Pg_finfo_record {
  return pg_finfo_test_shm_mq$my_finfo;
}

let pg_finfo_test_shm_mq_pipelined$my_finfo: Pg_finfo_record = struct(Pg_finfo_record, { api_version: 1 });

export function pg_finfo_test_shm_mq_pipelined(): Pg_finfo_record {
  return pg_finfo_test_shm_mq_pipelined$my_finfo;
}

// value cached, fetched from shared memory
export let we_message_queue: number = 0;
export function set_we_message_queue(v: number): number { return (we_message_queue = v); }

/**
 * Simple test of the shared memory message queue infrastructure.
 *
 * We set up a ring of message queues passing through 1 or more background
 * processes and eventually looping back to ourselves.  We then send a message
 * through the ring a number of times indicated by the loop count.  At the end,
 * we check whether the final message matches the one we started with.
 */
export function test_shm_mq(fcinfo: FunctionCallInfoBaseData): Datum {
  const queue_size: bigint = DatumGetInt64(fcinfo.args[0].value);
  const message: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const message_contents: Ptr = VARDATA_ANY(message);
  const message_size: number = VARSIZE_ANY_EXHDR(message) | 0;
  let loop_count: number = DatumGetInt32(fcinfo.args[2].value);
  const nworkers: number = DatumGetInt32(fcinfo.args[3].value);
  const seg = [null] as Arr<dsm_segment>;
  const outqh = [null] as Arr<shm_mq_handle>;
  const inqh = [null] as Arr<shm_mq_handle>;
  let res: shm_mq_result = 0;
  const len = [0];
  const data = [null] as Arr<any>;
  // A negative loopcount is nonsensical.
  if (loop_count < 0) {
    throw ereport(21, $c, 62, 'test_shm_mq')(errcode(50856066), errmsg("repeat count size must be an integer value greater than or equal to zero"));
  }
  // Since this test sends data using the blocking interfaces, it cannot
  // send data to itself.  Therefore, a minimum of 1 worker is required. Of
  // course, a negative worker count is nonsensical.
  if (nworkers <= 0) {
    throw ereport(21, $c, 72, 'test_shm_mq')(errcode(50856066), errmsg("number of workers must be an integer value greater than zero"));
  }
  // Set up dynamic shared memory segment and background workers.
  test_shm_mq_setup(queue_size, nworkers, seg, outqh, inqh);
  // Send the initial message.
  res = shm_mq_send(outqh[0], message_size, message_contents, false, true);
  if (res !== SHM_MQ_SUCCESS) {
    throw ereport(21, $c, 82, 'test_shm_mq')(errcode(325), errmsg("could not send message"));
  }
  // Receive a message and send it back out again.  Do this a number of
  // times equal to the loop count.
  for (;;) {
    // Receive a message.
    res = shm_mq_receive(inqh[0], len, data, false);
    if (res !== SHM_MQ_SUCCESS) {
      throw ereport(21, $c, 95, 'test_shm_mq')(errcode(325), errmsg("could not receive message"));
    }
    // If this is supposed to be the last iteration, stop here.
    if (--loop_count <= 0) {
      break;
    }
    // Send it back out.
    res = shm_mq_send(outqh[0], len[0], data[0], false, true);
    if (res !== SHM_MQ_SUCCESS) {
      throw ereport(21, $c, 106, 'test_shm_mq')(errcode(325), errmsg("could not send message"));
    }
  }
  // Finally, check that we got back the same message from the last
  // iteration that we originally sent.
  verify_message(message_size, message_contents, len[0], data[0]);
  // Clean up.
  dsm_detach(seg[0]);
  return 0;
}

/**
 * Pipelined test of the shared memory message queue infrastructure.
 *
 * As in the basic test, we set up a ring of message queues passing through
 * 1 or more background processes and eventually looping back to ourselves.
 * Then, we send N copies of the user-specified message through the ring and
 * receive them all back.  Since this might fill up all message queues in the
 * ring and then stall, we must be prepared to begin receiving the messages
 * back before we've finished sending them.
 */
export function test_shm_mq_pipelined(fcinfo: FunctionCallInfoBaseData): Datum {
  const queue_size: bigint = DatumGetInt64(fcinfo.args[0].value);
  const message: Ptr = pg_detoast_datum_packed(DatumGetPointer(fcinfo.args[1].value));
  const message_contents: Ptr = VARDATA_ANY(message);
  const message_size: number = VARSIZE_ANY_EXHDR(message) | 0;
  const loop_count: number = DatumGetInt32(fcinfo.args[2].value);
  const nworkers: number = DatumGetInt32(fcinfo.args[3].value);
  const verify: boolean = DatumGetBool(fcinfo.args[4].value);
  let send_count: number = 0;
  let receive_count: number = 0;
  const seg = [null] as Arr<dsm_segment>;
  const outqh = [null] as Arr<shm_mq_handle>;
  const inqh = [null] as Arr<shm_mq_handle>;
  let res: shm_mq_result = 0;
  const len = [0];
  const data = [null] as Arr<any>;
  // A negative loopcount is nonsensical.
  if (loop_count < 0) {
    throw ereport(21, $c, 154, 'test_shm_mq_pipelined')(errcode(50856066), errmsg("repeat count size must be an integer value greater than or equal to zero"));
  }
  // Using the nonblocking interfaces, we can even send data to ourselves,
  // so the minimum number of workers for this test is zero.
  if (nworkers < 0) {
    throw ereport(21, $c, 163, 'test_shm_mq_pipelined')(errcode(50856066), errmsg("number of workers must be an integer value greater than or equal to zero"));
  }
  // Set up dynamic shared memory segment and background workers.
  test_shm_mq_setup(queue_size, nworkers, seg, outqh, inqh);
  // Main loop.
  for (;;) {
    let wait: boolean = true;
    // If we haven't yet sent the message the requisite number of times,
    // try again to send it now.  Note that when shm_mq_send() returns
    // SHM_MQ_WOULD_BLOCK, the next call to that function must pass the
    // same message size and contents; that's not an issue here because
    // we're sending the same message every time.
    if (send_count < loop_count) {
      res = shm_mq_send(outqh[0], message_size, message_contents, true, true);
      if (res === SHM_MQ_SUCCESS) {
        ++send_count;
        wait = false;
      } else if (res === SHM_MQ_DETACHED) {
        throw ereport(21, $c, 192, 'test_shm_mq_pipelined')(errcode(325), errmsg("could not send message"));
      }
    }
    // If we haven't yet received the message the requisite number of
    // times, try to receive it again now.
    if (receive_count < loop_count) {
      res = shm_mq_receive(inqh[0], len, data, true);
      if (res === SHM_MQ_SUCCESS) {
        ++receive_count;
        // Verifying every time is slow, so it's optional.
        if (verify) {
          verify_message(message_size, message_contents, len[0], data[0]);
        }
        wait = false;
      } else if (res === SHM_MQ_DETACHED) {
        throw ereport(21, $c, 213, 'test_shm_mq_pipelined')(errcode(325), errmsg("could not receive message"));
      }
    } else {
      // Otherwise, we've received the message enough times.  This
      // shouldn't happen unless we've also sent it enough times.
      if (send_count !== receive_count) {
        throw ereport(21, $c, 224, 'test_shm_mq_pipelined')(errcode(2600), errmsg("message sent %d times, but received %d times", send_count, receive_count));
      }
      break;
    }
    if (wait) {
      // first time, allocate or get the custom wait event
      if (we_message_queue === 0) {
        we_message_queue = WaitEventExtensionNew($("TestShmMqMessageQueue"));
      }
      // If we made no progress, wait for one of the other processes to
      // which we are connected to set our latch, indicating that they
      // have read or written data and therefore there may now be work
      // for us to do.
      WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, we_message_queue);
      ResetLatch(MyLatch);
      CHECK_FOR_INTERRUPTS();
    }
  }
  // Clean up.
  dsm_detach(seg[0]);
  return 0;
}

/** Verify that two messages are the same. */
export function verify_message(origlen: number, origdata: Ptr, newlen: number, newdata: Ptr): void {
  let i: number = 0;
  if (origlen !== newlen) {
    throw ereport(21, $c, 265, 'verify_message')(errmsg("message corrupted"), errdetail("The original message was %zu bytes but the final message is %zu bytes.", origlen, newlen));
  }
  for (i = 0; i < origlen; ++i) {
    if (origdata.$m.i8[origdata.$o + i] !== newdata.$m.i8[newdata.$o + i]) {
      throw ereport(21, $c, 272, 'verify_message')(errmsg("message corrupted"), errdetail("The new and original messages differ at byte %zu of %zu.", i, origlen));
    }
  }
}
