// method_sync.c
//    AIO - perform "AIO" by executing it synchronously
//
// This method is mainly to check if AIO use causes regressions. Other IO
// methods might also fall back to the synchronous method for functionality
// they cannot provide.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/aio/method_sync.c
import { IoMethodOps } from '../../../include/storage/aio_internal.ts';
import { Arr, struct } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';

/** For error reports. */
const $c = 'method_sync.c';
export const pgaio_sync_ops: IoMethodOps = struct(IoMethodOps, { needs_synchronous_execution: pgaio_sync_needs_synchronous_execution, submit: pgaio_sync_submit });

export function pgaio_sync_needs_synchronous_execution(ioh: PgAioHandle): boolean {
  return true;
}

export function pgaio_sync_submit(num_staged_ios: number, staged_ios: Arr<PgAioHandle>): number {
  throw elog(21, $c, 44, 'pgaio_sync_submit')("IO should have been executed synchronously");
  return 0;
}
