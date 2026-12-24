// pqmq.c
//   Use the frontend/backend protocol for communication over a shm_mq
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// src/backend/libpq/pqmq.c
import { AmRepackWorker } from '../commands/repack_worker.ts';
import { set_PqCommMethods } from './pqcomm.ts';
import { pq_getmsgbyte, pq_getmsgend, pq_getmsgrawstring } from './pqformat.ts';
import { IsLogicalParallelApplyWorker } from '../replication/logical/worker.ts';
import { on_dsm_detach } from '../storage/ipc/dsm.ts';
import { ResetLatch, WaitLatch } from '../storage/ipc/latch.ts';
import { SendProcSignal } from '../storage/ipc/procsignal.ts';
import { shm_mq_detach, shm_mq_sendv } from '../storage/ipc/shm_mq.ts';
import { set_whereToSendOutput } from '../tcop/postgres.ts';
import { pg_strtoint32 } from '../utils/adt/numutils.ts';
import { MyLatch, set_FrontendProtocol } from '../utils/init/globals.ts';
import { CurrentMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { PQcommMethods } from '../../include/libpq/libpq.ts';
import { PG_PROTOCOL_LATEST } from '../../include/libpq/pqcomm.ts';
import { PG_DIAG_COLUMN_NAME, PG_DIAG_CONSTRAINT_NAME, PG_DIAG_CONTEXT, PG_DIAG_DATATYPE_NAME, PG_DIAG_INTERNAL_POSITION, PG_DIAG_INTERNAL_QUERY, PG_DIAG_MESSAGE_DETAIL, PG_DIAG_MESSAGE_HINT, PG_DIAG_MESSAGE_PRIMARY, PG_DIAG_SCHEMA_NAME, PG_DIAG_SEVERITY, PG_DIAG_SEVERITY_NONLOCALIZED, PG_DIAG_SOURCE_FILE, PG_DIAG_SOURCE_FUNCTION, PG_DIAG_SOURCE_LINE, PG_DIAG_SQLSTATE, PG_DIAG_STATEMENT_POSITION, PG_DIAG_TABLE_NAME } from '../../include/postgres_ext.ts';
import { PROCSIG_PARALLEL_APPLY_MESSAGE, PROCSIG_PARALLEL_MESSAGE, PROCSIG_REPACK_MESSAGE } from '../../include/storage/procsignal.ts';
import { SHM_MQ_SUCCESS, SHM_MQ_WOULD_BLOCK, shm_mq_iovec } from '../../include/storage/shm_mq.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET } from '../../include/storage/waiteventset.ts';
import { DestNone, DestRemote } from '../../include/tcop/dest.ts';
import { DEBUG1, ERROR, ErrorData, FATAL, INFO, LOG, NOTICE, PANIC, WARNING } from '../../include/utils/elog.ts';
import { WAIT_EVENT_MESSAGE_QUEUE_PUT_MESSAGE } from '../../include/utils/wait_event_types.ts';
import { $, Datum, Ptr, allocArray, byteBox, firstOf, struct, toInt8 } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { strcmp, strlen } from '../../runtime/libc.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { dsm_segment } from '../storage/ipc/dsm.ts';
import type { shm_mq_handle } from '../storage/ipc/shm_mq.ts';
import type { StringInfoData } from '../../include/lib/stringinfo.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';
import type { shm_mq_result } from '../../include/storage/shm_mq.ts';

/** For error reports. */
const $c = 'pqmq.c';

export let pq_mq_handle: shm_mq_handle = null;
export function set_pq_mq_handle(v: shm_mq_handle): shm_mq_handle { return (pq_mq_handle = v); }

export let pq_mq_busy: boolean = false;
export function set_pq_mq_busy(v: boolean): boolean { return (pq_mq_busy = v); }

export let pq_mq_parallel_leader_pid: number = 0;
export function set_pq_mq_parallel_leader_pid(v: number): number { return (pq_mq_parallel_leader_pid = v); }

export let pq_mq_parallel_leader_proc_number: ProcNumber = -1;
export function set_pq_mq_parallel_leader_proc_number(v: ProcNumber): ProcNumber { return (pq_mq_parallel_leader_proc_number = v); }

export const PqCommMqMethods: PQcommMethods = struct(PQcommMethods, { comm_reset: mq_comm_reset, flush: mq_flush, flush_if_writable: mq_flush_if_writable, is_send_pending: mq_is_send_pending, putmessage: mq_putmessage, putmessage_noblock: mq_putmessage_noblock });

/**
 * Arrange to redirect frontend/backend protocol messages to a shared-memory
 * message queue.
 */
export function pq_redirect_to_shm_mq(seg: dsm_segment, mqh: shm_mq_handle): void {
  set_PqCommMethods(PqCommMqMethods);
  pq_mq_handle = mqh;
  set_whereToSendOutput(DestRemote);
  set_FrontendProtocol(PG_PROTOCOL_LATEST);
  on_dsm_detach(seg, pq_cleanup_redirect_to_shm_mq, 0);
}

/**
 * When the DSM that contains our shm_mq goes away, we need to stop sending
 * messages to it.
 */
export function pq_cleanup_redirect_to_shm_mq(seg: dsm_segment, arg: Datum): void {
  if (pq_mq_handle !== null) {
    pfree(pq_mq_handle);
    pq_mq_handle = null;
  }
  set_whereToSendOutput(DestNone);
}

/**
 * Arrange to SendProcSignal() to the parallel leader each time we transmit
 * message data via the shm_mq.
 */
export function pq_set_parallel_leader(pid: number, procNumber: ProcNumber): void {
  pq_mq_parallel_leader_pid = pid;
  pq_mq_parallel_leader_proc_number = procNumber;
}

export function mq_comm_reset(): void {
  // Nothing to do.
}

export function mq_flush(): number {
  // Nothing to do.
  return 0;
}

export function mq_flush_if_writable(): number {
  // Nothing to do.
  return 0;
}

export function mq_is_send_pending(): boolean {
  // There's never anything pending.
  return false;
}

/**
 * Transmit a libpq protocol message to the shared memory message queue
 * selected via pq_mq_handle.  We don't include a length word, because the
 * receiver will know the length of the message from shm_mq_receive().
 */
export function mq_putmessage(msgtype_in: number, s: Ptr, len: number): number {
  const msgtype = byteBox(msgtype_in);
  let result: shm_mq_result = 0;
  // If we're sending a message, and we have to wait because the queue is
  // full, and then we get interrupted, and that interrupt results in trying
  // to send another message, we respond by detaching the queue.  There's no
  // way to return to the original context, but even if there were, just
  // queueing the message would amount to indefinitely postponing the
  // response to the interrupt.  So we do this instead.
  if (pq_mq_busy) {
    if (pq_mq_handle !== null) {
      shm_mq_detach(pq_mq_handle);
      pq_mq_handle = null;
    }
    return -1;
  }
  // If the message queue is already gone, just ignore the message. This
  // doesn't necessarily indicate a problem; for example, DEBUG messages can
  // be generated late in the shutdown sequence, after all DSMs have already
  // been detached.
  if (pq_mq_handle === null) {
    return 0;
  }
  pq_mq_busy = true;
  const iov = allocArray(shm_mq_iovec, 2);
  iov[0].data = msgtype;
  iov[0].len = 1;
  iov[1].data = s;
  iov[1].len = len;
  for (;;) {
    // Immediately notify the receiver by passing force_flush as true so
    // that the shared memory value is updated before we send the parallel
    // message signal right after this.
    result = shm_mq_sendv(pq_mq_handle, firstOf(iov), 2, true, true);
    if (pq_mq_parallel_leader_pid !== 0) {
      if (IsLogicalParallelApplyWorker()) {
        SendProcSignal(pq_mq_parallel_leader_pid, PROCSIG_PARALLEL_APPLY_MESSAGE, pq_mq_parallel_leader_proc_number);
      } else if (AmRepackWorker()) {
        SendProcSignal(pq_mq_parallel_leader_pid, PROCSIG_REPACK_MESSAGE, pq_mq_parallel_leader_proc_number);
      } else {
        SendProcSignal(pq_mq_parallel_leader_pid, PROCSIG_PARALLEL_MESSAGE, pq_mq_parallel_leader_proc_number);
      }
    }
    if (result !== SHM_MQ_WOULD_BLOCK) {
      break;
    }
    WaitLatch(MyLatch, WL_LATCH_SET | WL_EXIT_ON_PM_DEATH, 0, WAIT_EVENT_MESSAGE_QUEUE_PUT_MESSAGE);
    ResetLatch(MyLatch);
    CHECK_FOR_INTERRUPTS();
  }
  pq_mq_busy = false;
  if (result !== SHM_MQ_SUCCESS) {
    return -1;
  }
  return 0;
}

export function mq_putmessage_noblock(msgtype: number, s: Ptr, len: number): void {
  // While the shm_mq machinery does support sending a message in
  // non-blocking mode, there's currently no way to try sending beginning to
  // send the message that doesn't also commit us to completing the
  // transmission.  This could be improved in the future, but for now we
  // don't need it.
  throw elog(21, $c, 220, 'mq_putmessage_noblock')("not currently supported");
}

/**
 * Parse an ErrorResponse or NoticeResponse payload and populate an ErrorData
 * structure with the results.
 */
export function pq_parse_errornotice(msg: StringInfoData, edata: ErrorData): void {
  // Initialize edata with reasonable defaults.
  edata.$zero();
  edata.elevel = ERROR;
  edata.assoc_context = CurrentMemoryContext;
  // Loop over fields and extract each one.
  for (;;) {
    const code: number = toInt8(pq_getmsgbyte(msg));
    let value: Ptr = null;
    if (code === 0 /* \x0 */) {
      pq_getmsgend(msg);
      break;
    }
    value = pq_getmsgrawstring(msg);
    switch (code) {
      case PG_DIAG_SEVERITY:
        // ignore, trusting we'll get a nonlocalized version
        break;
      case PG_DIAG_SEVERITY_NONLOCALIZED:
        if (strcmp(value, $("DEBUG")) === 0) {
          // We can't reconstruct the exact DEBUG level, but
          // presumably it was >= client_min_messages, so select
          // DEBUG1 to ensure we'll pass it on to the client.
          edata.elevel = DEBUG1;
        } else if (strcmp(value, $("LOG")) === 0) {
          // It can't be LOG_SERVER_ONLY, or the worker wouldn't
          // have sent it to us; so LOG is the correct value.
          edata.elevel = LOG;
        } else if (strcmp(value, $("INFO")) === 0) {
          edata.elevel = INFO;
        } else if (strcmp(value, $("NOTICE")) === 0) {
          edata.elevel = NOTICE;
        } else if (strcmp(value, $("WARNING")) === 0) {
          edata.elevel = WARNING;
        } else if (strcmp(value, $("ERROR")) === 0) {
          edata.elevel = ERROR;
        } else if (strcmp(value, $("FATAL")) === 0) {
          edata.elevel = FATAL;
        } else if (strcmp(value, $("PANIC")) === 0) {
          edata.elevel = PANIC;
        } else {
          throw elog(21, $c, 284, 'pq_parse_errornotice')("unrecognized error severity: \"%s\"", value);
        }
        break;
      case PG_DIAG_SQLSTATE:
        if (strlen(value) !== 5) {
          throw elog(21, $c, 288, 'pq_parse_errornotice')("invalid SQLSTATE: \"%s\"", value);
        }
        edata.sqlerrcode = (value.$m.i8[value.$o] - 48 /* '0' */ & 0x3f) + ((value.$m.i8[value.$o + 1] - 48 /* '0' */ & 0x3f) << 6) + ((value.$m.i8[value.$o + 2] - 48 /* '0' */ & 0x3f) << 12) + ((value.$m.i8[value.$o + 3] - 48 /* '0' */ & 0x3f) << 18) + ((value.$m.i8[value.$o + 4] - 48 /* '0' */ & 0x3f) << 24);
        break;
      case PG_DIAG_MESSAGE_PRIMARY:
        edata.message = pstrdup(value);
        break;
      case PG_DIAG_MESSAGE_DETAIL:
        edata.detail = pstrdup(value);
        break;
      case PG_DIAG_MESSAGE_HINT:
        edata.hint = pstrdup(value);
        break;
      case PG_DIAG_STATEMENT_POSITION:
        edata.cursorpos = pg_strtoint32(value);
        break;
      case PG_DIAG_INTERNAL_POSITION:
        edata.internalpos = pg_strtoint32(value);
        break;
      case PG_DIAG_INTERNAL_QUERY:
        edata.internalquery = pstrdup(value);
        break;
      case PG_DIAG_CONTEXT:
        edata.context = pstrdup(value);
        break;
      case PG_DIAG_SCHEMA_NAME:
        edata.schema_name = pstrdup(value);
        break;
      case PG_DIAG_TABLE_NAME:
        edata.table_name = pstrdup(value);
        break;
      case PG_DIAG_COLUMN_NAME:
        edata.column_name = pstrdup(value);
        break;
      case PG_DIAG_DATATYPE_NAME:
        edata.datatype_name = pstrdup(value);
        break;
      case PG_DIAG_CONSTRAINT_NAME:
        edata.constraint_name = pstrdup(value);
        break;
      case PG_DIAG_SOURCE_FILE:
        edata.filename = pstrdup(value);
        break;
      case PG_DIAG_SOURCE_LINE:
        edata.lineno = pg_strtoint32(value);
        break;
      case PG_DIAG_SOURCE_FUNCTION:
        edata.funcname = pstrdup(value);
        break;
      default:
        throw elog(21, $c, 338, 'pq_parse_errornotice')("unrecognized error field code: %d", code);
        break;
    }
  }
}
