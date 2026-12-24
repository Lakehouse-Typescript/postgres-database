// basebackup_throttle.c
//   Basebackup sink implementing throttling. Data is forwarded to the
//   next base backup sink in the chain at a rate no greater than the
//   configured maximum.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/backup/basebackup_throttle.c
import { bbsink_forward_archive_contents, bbsink_forward_begin_archive, bbsink_forward_begin_backup, bbsink_forward_begin_manifest, bbsink_forward_cleanup, bbsink_forward_end_archive, bbsink_forward_end_backup, bbsink_forward_end_manifest, bbsink_forward_manifest_contents } from './basebackup_sink.ts';
import { ResetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { GetCurrentTimestamp } from '../utils/adt/timestamp.ts';
import { MyLatch } from '../utils/init/globals.ts';
import { bbsink, bbsink_ops } from '../../include/backup/basebackup_sink.ts';
import { USECS_PER_SEC } from '../../include/datatype/timestamp.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_TIMEOUT } from '../../include/storage/waiteventset.ts';
import { WAIT_EVENT_BASE_BACKUP_THROTTLE } from '../../include/utils/wait_event_types.ts';
import { Layout, bare, elemAt, sizeof, struct } from '../../runtime/c.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { TimeOffset, TimestampTz } from '../../include/datatype/timestamp.ts';

export const THROTTLING_FREQUENCY = 8;

export class bbsink_throttle extends bare(bbsink) {
  throttling_sample: bigint = 0n;
  throttling_counter: bigint = 0n;
  elapsed_min_unit: TimeOffset = 0n;
  throttled_last: TimestampTz = 0n;
  constructor() { super(); this.bbs_ops$v = null; this.bbs_ops$p = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  $copy(s: any): void { super.$copy(s); this.throttling_sample = s.throttling_sample; this.throttling_counter = s.throttling_counter; this.elapsed_min_unit = s.elapsed_min_unit; this.throttled_last = s.throttled_last; }
  $clear(): void { super.$clear(); this.throttling_sample = 0n; this.throttling_counter = 0n; this.elapsed_min_unit = 0n; this.throttled_last = 0n; }
  static at(p: bbsink_throttle, i: number): bbsink_throttle { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["throttling_sample", 40, "u64", 0], ["throttling_counter", 48, "i64", 0], ["elapsed_min_unit", 56, "i64", 0], ["throttled_last", 64, "i64", 0]];
}

// Common information for all types of sink.
// The actual number of bytes, transfer of which may cause sleep.
// Amount of data already transferred but not yet throttled.
// The minimum time required to transfer throttling_sample bytes.
// The last check of the transfer rate.
export const bbsink_throttle_ops: bbsink_ops = struct(bbsink_ops, { begin_backup: bbsink_throttle_begin_backup, begin_archive: bbsink_forward_begin_archive, archive_contents: bbsink_throttle_archive_contents, end_archive: bbsink_forward_end_archive, begin_manifest: bbsink_forward_begin_manifest, manifest_contents: bbsink_throttle_manifest_contents, end_manifest: bbsink_forward_end_manifest, end_backup: bbsink_forward_end_backup, cleanup: bbsink_forward_cleanup });

// How frequently to throttle, as a fraction of the specified rate-second.

/**
 * Create a new basebackup sink that performs throttling and forwards data
 * to a successor sink.
 */
export function bbsink_throttle_new(next: bbsink, maxrate: number): bbsink {
  let sink: bbsink_throttle = null;
  sink = new bbsink_throttle();
  sink.bbs_ops$[0] = bbsink_throttle_ops;
  sink.bbs_next = next;
  sink.throttling_sample = BigInt.asUintN(64, BigInt.asIntN(64, BigInt(maxrate) * 1024n) / 8n);
  // The minimum amount of time for throttling_sample bytes to be
  // transferred.
  sink.elapsed_min_unit = 125000n;
  return sink;
}

/**
 * There's no real work to do here, but we need to record the current time so
 * that it can be used for future calculations.
 */
export function bbsink_throttle_begin_backup(sink: bbsink): void {
  const mysink: bbsink_throttle = sink as any as bbsink_throttle;
  bbsink_forward_begin_backup(sink);
  // The 'real data' starts now (header was ignored).
  mysink.throttled_last = GetCurrentTimestamp();
}

/** First throttle, and then pass archive contents to next sink. */
export function bbsink_throttle_archive_contents(sink: bbsink, len: number): void {
  throttle(sink as any as bbsink_throttle, len);
  bbsink_forward_archive_contents(sink, len);
}

/** First throttle, and then pass manifest contents to next sink. */
export function bbsink_throttle_manifest_contents(sink: bbsink, len: number): void {
  throttle(sink as any as bbsink_throttle, len);
  bbsink_forward_manifest_contents(sink, len);
}

/**
 * Increment the network transfer counter by the given number of bytes,
 * and sleep if necessary to comply with the requested network transfer
 * rate.
 */
export function throttle(sink: bbsink_throttle, increment: number): void {
  let elapsed_min: TimeOffset = 0n;
  sink.throttling_counter = BigInt.asIntN(64, BigInt.asUintN(64, sink.throttling_counter + BigInt(increment)));
  if (BigInt.asUintN(64, sink.throttling_counter) < sink.throttling_sample) {
    return;
  }
  // How much time should have elapsed at minimum?
  elapsed_min = BigInt.asIntN(64, BigInt.asUintN(64, BigInt.asUintN(64, sink.elapsed_min_unit) * (BigInt.asUintN(64, sink.throttling_counter) / sink.throttling_sample)));
  // Since the latch could be set repeatedly because of concurrently WAL
  // activity, sleep in a loop to ensure enough time has passed.
  for (;;) {
    let elapsed: TimeOffset = 0n;
    let sleep: TimeOffset = 0n;
    let wait_result: number = 0;
    // Time elapsed since the last measurement (and possible wake up).
    elapsed = BigInt.asIntN(64, GetCurrentTimestamp() - sink.throttled_last);
    // sleep if the transfer is faster than it should be
    sleep = BigInt.asIntN(64, elapsed_min - elapsed);
    if (sleep <= 0n) {
      break;
    }
    ResetLatch(MyLatch);
    // We're eating a potentially set latch, so check for interrupts
    CHECK_FOR_INTERRUPTS();
    // (TAR_SEND_SIZE / throttling_sample * elapsed_min_unit) should be
    // the maximum time to sleep. Thus the cast to long is safe.
    wait_result = WaitLatch(MyLatch, WL_LATCH_SET | WL_TIMEOUT | WL_EXIT_ON_PM_DEATH, Number(sleep / 1000n), WAIT_EVENT_BASE_BACKUP_THROTTLE);
    if (wait_result & WL_LATCH_SET) {
      CHECK_FOR_INTERRUPTS();
    }
    // Done waiting?
    if (wait_result & WL_TIMEOUT) {
      break;
    }
  }
  // As we work with integers, only whole multiple of throttling_sample was
  // processed. The rest will be done during the next call of this function.
  sink.throttling_counter = BigInt.asIntN(64, sink.throttling_counter % sink.throttling_sample);
  // Time interval for the remaining amount and possible next increments
  // starts now.
  sink.throttled_last = GetCurrentTimestamp();
}
