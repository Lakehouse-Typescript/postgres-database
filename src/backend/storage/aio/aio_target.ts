// aio_target.c
//   AIO - Functionality related to executing IO for different targets
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/aio_target.c
import { aio_smgr_target_info } from '../smgr/smgr.ts';
import { PGAIO_TID_INVALID, PgAioTargetInfo } from '../../../include/storage/aio.ts';
import { $, Arr, Ptr, onLoad, struct } from '../../../runtime/c.ts';
import type { PgAioTargetID } from '../../../include/storage/aio.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';
import type { PgAioTargetData } from '../../../include/storage/aio_types.ts';

// Registry for entities that can be the target of AIO.
export let pgaio_target_info: Arr<PgAioTargetInfo> = null;
onLoad(() => { pgaio_target_info = [struct(PgAioTargetInfo, { name: $("invalid") }), aio_smgr_target_info]; });

/** Public target related functions operating on IO Handles */
export function pgaio_io_has_target(ioh: PgAioHandle): boolean {
  return ioh.target !== PGAIO_TID_INVALID;
}

/**
 * Return the name for the target associated with the IO. Mostly useful for
 * debugging/logging.
 */
export function pgaio_io_get_target_name(ioh: PgAioHandle): Ptr {
  // explicitly allow INVALID here, function used by debug messages
  return pgaio_target_info[ioh.target].name;
}

/**
 * Assign a target to the IO.
 *
 * This has to be called exactly once before pgaio_io_start_*() is called.
 */
export function pgaio_io_set_target(ioh: PgAioHandle, targetid: PgAioTargetID): void {
  ioh.target = targetid & 0xff;
}

export function pgaio_io_get_target_data(ioh: PgAioHandle): PgAioTargetData {
  return ioh.target_data;
}

/**
 * Return a stringified description of the IO's target.
 *
 * The string is localized and allocated in the current memory context.
 */
export function pgaio_io_get_target_description(ioh: PgAioHandle): Ptr {
  // disallow INVALID, there wouldn't be a description
  return pgaio_target_info[ioh.target].describe_identity(ioh.target_data);
}

// Internal target related functions operating on IO Handles

/** Internal: Check if pgaio_io_reopen() is available for the IO. */
export function pgaio_io_can_reopen(ioh: PgAioHandle): boolean {
  return pgaio_target_info[ioh.target].reopen !== null;
}

/**
 * Internal: Before executing an IO outside of the context of the process the
 * IO has been staged in, the file descriptor has to be reopened - any FD
 * referenced in the IO itself, won't be valid in the separate process.
 */
export function pgaio_io_reopen(ioh: PgAioHandle): void {
  pgaio_target_info[ioh.target].reopen(ioh);
}
