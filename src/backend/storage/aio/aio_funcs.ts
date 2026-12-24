// aio_funcs.c
//    AIO - SQL interface for AIO
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//    src/backend/storage/aio/aio_funcs.c
import { pgaio_ctl, pgaio_io_get_id, pgaio_io_get_state_name, pgaio_result_status_string } from './aio.ts';
import { pgaio_io_get_op_name } from './aio_io.ts';
import { pgaio_io_get_target_description, pgaio_io_get_target_name } from './aio_target.ts';
import { ProcGlobal } from '../lmgr/proc.ts';
import { cstring_to_text } from '../../utils/adt/varlena.ts';
import { InitMaterializedSRF } from '../../utils/fmgr/funcapi.ts';
import { tuplestore_putvalues } from '../../utils/sort/tuplestore.ts';
import { PG_IOV_MAX } from '../../../include/port/pg_iovec.ts';
import { PGAIO_HF_BUFFERED, PGAIO_HF_REFERENCES_LOCAL, PGAIO_HF_SYNCHRONOUS, PGAIO_OP_INVALID, PGAIO_OP_READV, PGAIO_OP_WRITEV } from '../../../include/storage/aio.ts';
import { PGAIO_HS_COMPLETED_IO, PGAIO_HS_COMPLETED_LOCAL, PGAIO_HS_COMPLETED_SHARED, PGAIO_HS_HANDED_OUT, PGAIO_HS_IDLE, PgAioHandle } from '../../../include/storage/aio_internal.ts';
import { PGPROC } from '../../../include/storage/proc.ts';
import { iovec } from '../../../include/system.ts';
import { Arr, Datum, fillAs, memcpy, newArray, padArray, subArr } from '../../../runtime/c.ts';
import { BoolGetDatum, Int16GetDatum, Int32GetDatum, Int64GetDatum } from '../../../runtime/datum.ts';
import { pg_read_barrier } from '../../../runtime/process.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { PgAioHandleState } from '../../../include/storage/aio_internal.ts';
import type { ProcNumber } from '../../../include/storage/procnumber.ts';

/** Byte length of an iovec. */
export function iov_byte_length(iov: iovec, cnt: number): number {
  let len: number = 0;
  for (let i: number = 0; i < cnt; i++) {
    len += iovec.at(iov, i).iov_len;
  }
  return len;
}

export function pg_get_aios(fcinfo: FunctionCallInfoBaseData): Datum {
  let live_ioh: PgAioHandle = null;
  let ioh_id: number = 0;
  let values: Arr<Datum>;
  let nulls: Arr<boolean>;
  let owner: ProcNumber = 0;
  let owner_proc: PGPROC = null;
  let owner_pid: number = 0;
  let start_state: PgAioHandleState = 0;
  let start_generation: bigint = 0n;
  let ioh_copy: PgAioHandle;
  let iov_copy: iovec;
  const rsinfo: ReturnSetInfo = fcinfo.resultinfo as any as ReturnSetInfo;
  InitMaterializedSRF(fcinfo, 0);
  loop: for (let i: bigint = 0n; i < BigInt(pgaio_ctl.io_handle_count); i++) {
    live_ioh = PgAioHandle.at(pgaio_ctl.io_handles, Number(i));
    ioh_id = pgaio_io_get_id(live_ioh);
    values = padArray(newArray<Datum>(15, 0), [0]);
    nulls = padArray(newArray(15, false), [false]);
    ioh_copy = PgAioHandle.alloc();
    iov_copy = iovec.array(128);
    // There is no lock that could prevent the state of the IO to advance
    // concurrently - and we don't want to introduce one, as that would
    // introduce atomics into a very common path. Instead we
    //
    // 1) Determine the state + generation of the IO.
    //
    // 2) Copy the IO to local memory.
    //
    // 3) Check if state or generation of the IO changed. If the state
    // changed, retry, if the generation changed don't display the IO.
    // 1) from above
    start_generation = live_ioh.generation;
    retry$again: for (;;) {
      display: {
        // Retry at this point, so we can accept changing states, but not
        // changing generations.
        pg_read_barrier();
        start_state = live_ioh.state;
        if (start_state === PGAIO_HS_IDLE) {
          continue loop;
        }
        // 2) from above
        memcpy(ioh_copy, live_ioh, PgAioHandle.$size);
        // Safe to copy even if no iovec is used - we always reserve the
        // required space.
        memcpy(iov_copy, iovec.at(pgaio_ctl.iovecs, ioh_copy.iovec_off), PG_IOV_MAX * 16);
        // Copy information about owner before 3) below, if the process exited
        // it'd have to wait for the IO to finish first, which we would detect
        // in 3).
        owner = ioh_copy.owner_procno;
        owner_proc = PGPROC.at(ProcGlobal.allProcs, owner);
        owner_pid = owner_proc.pid;
        // 3) from above
        pg_read_barrier();
        // The IO completed and a new one was started with the same ID. Don't
        // display it - it really started after this function was called.
        // There be a risk of a livelock if we just retried endlessly, if IOs
        // complete very quickly.
        if (live_ioh.generation !== start_generation) {
          continue loop;
        }
        // The IO's state changed while we were "rendering" it. Just start
        // from scratch. There's no risk of a livelock here, as an IO has a
        // limited sets of states it can be in, and state changes go only in a
        // single direction.
        if (live_ioh.state !== start_state) {
          continue retry$again;
        }
        // Now that we have copied the IO into local memory and checked that
        // it's still in the same state, we are not allowed to access "live"
        // memory anymore. To make it slightly easier to catch such cases, set
        // the "live" pointers to NULL.
        live_ioh = null;
        owner_proc = null;
        // column: owning pid
        if (owner_pid !== 0) {
          values[0] = Int32GetDatum(owner_pid);
        } else {
          nulls[0] = true;
        }
        // column: IO's id
        values[1] = Int32GetDatum(ioh_id);
        // column: IO's generation
        values[2] = Int64GetDatum(BigInt.asIntN(64, start_generation));
        // column: IO's state
        values[3] = cstring_to_text(pgaio_io_get_state_name(ioh_copy)) ?? 0;
        // If the IO is in PGAIO_HS_HANDED_OUT state, none of the following
        // fields are valid yet (or are in the process of being set).
        // Therefore we don't want to display any other columns.
        if (start_state === PGAIO_HS_HANDED_OUT) {
          fillAs(subArr(nulls, 4), "bool", 1, 11);
          break display;
        }
        // column: IO's operation
        values[4] = cstring_to_text(pgaio_io_get_op_name(ioh_copy)) ?? 0;
        // columns: details about the IO's operation (offset, length)
        switch (ioh_copy.op) {
          case PGAIO_OP_INVALID:
            nulls[5] = true;
            nulls[6] = true;
            break;
          case PGAIO_OP_READV:
            values[5] = Int64GetDatum(BigInt.asIntN(64, ioh_copy.$m.getU64(ioh_copy.$o + 112 /* op_data.read.offset */)));
            values[6] = Int64GetDatum(BigInt(iov_byte_length(iov_copy, ioh_copy.$m.getU16(ioh_copy.$o + 108 /* op_data.read.iov_length */))));
            break;
          case PGAIO_OP_WRITEV:
            values[5] = Int64GetDatum(BigInt.asIntN(64, ioh_copy.$m.getU64(ioh_copy.$o + 112 /* op_data.write.offset */)));
            values[6] = Int64GetDatum(BigInt(iov_byte_length(iov_copy, ioh_copy.$m.getU16(ioh_copy.$o + 108 /* op_data.write.iov_length */))));
            break;
        }
        // column: IO's target
        values[7] = cstring_to_text(pgaio_io_get_target_name(ioh_copy)) ?? 0;
        // column: length of IO's data array
        values[8] = Int16GetDatum(ioh_copy.handle_data_len);
        // column: raw result (i.e. some form of syscall return value)
        if (start_state === PGAIO_HS_COMPLETED_IO || start_state === PGAIO_HS_COMPLETED_SHARED || start_state === PGAIO_HS_COMPLETED_LOCAL) {
          values[9] = Int32GetDatum(ioh_copy.result);
        } else {
          nulls[9] = true;
        }
        // column: result in the higher level representation (unknown if not
        // finished)
        values[10] = cstring_to_text(pgaio_result_status_string(ioh_copy.distilled_result.status)) ?? 0;
        // column: target description
        values[11] = cstring_to_text(pgaio_io_get_target_description(ioh_copy)) ?? 0;
        // columns: one for each flag
        values[12] = BoolGetDatum((ioh_copy.flags & PGAIO_HF_SYNCHRONOUS) !== 0);
        values[13] = BoolGetDatum((ioh_copy.flags & PGAIO_HF_REFERENCES_LOCAL) !== 0);
        values[14] = BoolGetDatum((ioh_copy.flags & PGAIO_HF_BUFFERED) !== 0);
      }
      break;
    }
    tuplestore_putvalues(rsinfo.setResult, rsinfo.setDesc, values, nulls);
  }
  return 0;
}
