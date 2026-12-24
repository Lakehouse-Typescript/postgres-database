// aio_io.c
//    AIO - Low Level IO Handling
//
// Functions related to associating IO operations to IO Handles and IO-method
// independent support functions for actually performing IO.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/aio_io.c
import { pgaio_ctl, pgaio_io_process_completion, pgaio_io_stage } from './aio.ts';
import { CritSectionCount, set_CritSectionCount } from '../../utils/init/globals.ts';
import { PG_IOV_MAX } from '../../../include/port/pg_iovec.ts';
import { PGAIO_OP_INVALID, PGAIO_OP_READV, PGAIO_OP_WRITEV } from '../../../include/storage/aio.ts';
import { iovec } from '../../../include/system.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { WAIT_EVENT_DATA_FILE_READ, WAIT_EVENT_DATA_FILE_WRITE } from '../../../include/utils/wait_event_types.ts';
import { $, Arr, Ptr } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_preadv, pg_pwritev } from '../../../runtime/io.ts';
import { errno } from '../../../runtime/libc.ts';
import { abort } from '../../../runtime/process.ts';
import type { PgAioOp, PgAioOpData } from '../../../include/storage/aio.ts';
import type { PgAioHandle } from '../../../include/storage/aio_internal.ts';

/** For error reports. */
const $c = 'aio_io.c';

// Public IO related functions operating on IO Handles

/**
 * Scatter/gather IO needs to associate an iovec with the Handle. To support
 * worker mode this data needs to be in shared memory.
 */
export function pgaio_io_get_iovec(ioh: PgAioHandle, iov: Arr<iovec>): number {
  iov[0] = iovec.at(pgaio_ctl.iovecs, ioh.iovec_off);
  return PG_IOV_MAX;
}

export function pgaio_io_get_op(ioh: PgAioHandle): PgAioOp {
  return ioh.op;
}

export function pgaio_io_get_op_data(ioh: PgAioHandle): PgAioOpData {
  return ioh.op_data;
}

/**
 * "Start" routines for individual IO operations
 *
 * These are called by the code actually initiating an IO, to associate the IO
 * specific data with an AIO handle.
 *
 * Each of the "start" routines first needs to call pgaio_io_before_start(),
 * then fill IO specific fields in the handle and then finally call
 * pgaio_io_stage().
 */
export function pgaio_io_start_readv(ioh: PgAioHandle, fd: number, iovcnt: number, offset: bigint): void {
  pgaio_io_before_start(ioh);
  ioh.$m.setI32(ioh.$o + 104 /* op_data.read.fd */, fd);
  ioh.$m.setU64(ioh.$o + 112 /* op_data.read.offset */, offset);
  ioh.$m.setU16(ioh.$o + 108 /* op_data.read.iov_length */, iovcnt & 0xffff);
  pgaio_io_stage(ioh, PGAIO_OP_READV);
}

export function pgaio_io_start_writev(ioh: PgAioHandle, fd: number, iovcnt: number, offset: bigint): void {
  pgaio_io_before_start(ioh);
  ioh.$m.setI32(ioh.$o + 104 /* op_data.write.fd */, fd);
  ioh.$m.setU64(ioh.$o + 112 /* op_data.write.offset */, offset);
  ioh.$m.setU16(ioh.$o + 108 /* op_data.write.iov_length */, iovcnt & 0xffff);
  pgaio_io_stage(ioh, PGAIO_OP_WRITEV);
}

// Internal IO related functions operating on IO Handles

/**
 * Execute IO operation synchronously. This is implemented here, not in
 * method_sync.c, because other IO methods also might use it / fall back to
 * it.
 */
export function pgaio_io_perform_synchronously(ioh: PgAioHandle): void {
  let result: number = 0;
  const iov: iovec = iovec.at(pgaio_ctl.iovecs, ioh.iovec_off);
  set_CritSectionCount((CritSectionCount + 1) >>> 0);
  // Perform IO.
  switch (ioh.op) {
    case PGAIO_OP_READV:
      pgstat_report_wait_start(WAIT_EVENT_DATA_FILE_READ);
      result = pg_preadv(ioh.$m.getI32(ioh.$o + 104 /* op_data.read.fd */), iov, ioh.$m.getU16(ioh.$o + 108 /* op_data.read.iov_length */), Number(ioh.$m.getU64(ioh.$o + 112 /* op_data.read.offset */)));
      pgstat_report_wait_end();
      break;
    case PGAIO_OP_WRITEV:
      pgstat_report_wait_start(WAIT_EVENT_DATA_FILE_WRITE);
      result = pg_pwritev(ioh.$m.getI32(ioh.$o + 104 /* op_data.write.fd */), iov, ioh.$m.getU16(ioh.$o + 108 /* op_data.write.iov_length */), Number(ioh.$m.getU64(ioh.$o + 112 /* op_data.write.offset */)));
      pgstat_report_wait_end();
      break;
    case PGAIO_OP_INVALID:
      throw elog(21, $c, 141, 'pgaio_io_perform_synchronously')("trying to execute invalid IO operation");
  }
  ioh.result = (result < 0 ? -errno : result) | 0;
  pgaio_io_process_completion(ioh, ioh.result);
  set_CritSectionCount((CritSectionCount - 1) >>> 0);
}

/**
 * Helper function to be called by IO operation preparation functions, before
 * any data in the handle is set.  Mostly to centralize assertions.
 */
export function pgaio_io_before_start(ioh: PgAioHandle): void {
  // Otherwise the FDs referenced by the IO could be closed due to interrupt
  // processing.
}

/**
 * Could be made part of the public interface, but it's not clear there's
 * really a use case for that.
 */
export function pgaio_io_get_op_name(ioh: PgAioHandle): Ptr {
  switch (ioh.op) {
    case PGAIO_OP_INVALID:
      return $("invalid");
    case PGAIO_OP_READV:
      return $("readv");
    case PGAIO_OP_WRITEV:
      return $("writev");
  }
  return null; // silence compiler
}

/**
 * Used to determine if an IO needs to be waited upon before the file
 * descriptor can be closed.
 */
export function pgaio_io_uses_fd(ioh: PgAioHandle, fd: number): boolean {
  switch (ioh.op) {
    case PGAIO_OP_READV:
      return ioh.$m.getI32(ioh.$o + 104 /* op_data.read.fd */) === fd;
    case PGAIO_OP_WRITEV:
      return ioh.$m.getI32(ioh.$o + 104 /* op_data.write.fd */) === fd;
    case PGAIO_OP_INVALID:
      return false;
  }
  return false; // silence compiler
}

/**
 * Return the iovec and its length. Currently only expected to be used by
 * debugging infrastructure
 */
export function pgaio_io_get_iovec_length(ioh: PgAioHandle, iov: Arr<iovec>): number {
  iov[0] = iovec.at(pgaio_ctl.iovecs, ioh.iovec_off);
  switch (ioh.op) {
    case PGAIO_OP_READV:
      return ioh.$m.getU16(ioh.$o + 108 /* op_data.read.iov_length */);
    case PGAIO_OP_WRITEV:
      return ioh.$m.getU16(ioh.$o + 108 /* op_data.write.iov_length */);
    default:
      abort();
      return 0;
  }
}
