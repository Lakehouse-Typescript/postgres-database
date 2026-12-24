// execAsync.c
//   Support routines for asynchronous execution
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/executor/execAsync.c
import { ExecReScan } from './execAmi.ts';
import { InstrStartNode, InstrStopNode } from './instrument.ts';
import { ExecAsyncAppendResponse } from './nodeAppend.ts';
import { ExecAsyncForeignScanConfigureWait, ExecAsyncForeignScanNotify, ExecAsyncForeignScanRequest } from './nodeForeignscan.ts';
import { T_AppendState, T_ForeignScanState } from '../../include/nodes/nodes.ts';
import { elog } from '../../runtime/error.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { AsyncRequest } from '../../include/nodes/execnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';

/** For error reports. */
const $c = 'execAsync.c';

/** Asynchronously request a tuple from a designed async-capable node. */
export function ExecAsyncRequest(areq: AsyncRequest): void {
  if (areq.requestee.chgParam !== null) {
    // something changed?
    ExecReScan(areq.requestee); // let ReScan handle this
  }
  // must provide our own instrumentation support
  if (areq.requestee.instrument) {
    InstrStartNode(areq.requestee.instrument);
  }
  switch ((areq.requestee as any as Node).type) {
    case T_ForeignScanState:
      ExecAsyncForeignScanRequest(areq);
      break;
    default:
      // If the node doesn't support async, caller messed up.
      throw elog(21, $c, 43, 'ExecAsyncRequest')("unrecognized node type: %d", (areq.requestee as any as Node).type | 0);
  }
  ExecAsyncResponse(areq);
  // must provide our own instrumentation support
  if (areq.requestee.instrument) {
    InstrStopNode(areq.requestee.instrument, areq.result === null || (areq.result.tts_flags & 2) !== 0 ? 0 : 1);
  }
}

/**
 * Give the asynchronous node a chance to configure the file descriptor event
 * for which it wishes to wait.  We expect the node-type specific callback to
 * make a single call of the following form:
 *
 * AddWaitEventToSet(set, WL_SOCKET_READABLE, fd, NULL, areq);
 */
export function ExecAsyncConfigureWait(areq: AsyncRequest): void {
  // must provide our own instrumentation support
  if (areq.requestee.instrument) {
    InstrStartNode(areq.requestee.instrument);
  }
  switch ((areq.requestee as any as Node).type) {
    case T_ForeignScanState:
      ExecAsyncForeignScanConfigureWait(areq);
      break;
    default:
      // If the node doesn't support async, caller messed up.
      throw elog(21, $c, 76, 'ExecAsyncConfigureWait')("unrecognized node type: %d", (areq.requestee as any as Node).type | 0);
  }
  // must provide our own instrumentation support
  if (areq.requestee.instrument) {
    InstrStopNode(areq.requestee.instrument, 0);
  }
}

/** Call the asynchronous node back when a relevant event has occurred. */
export function ExecAsyncNotify(areq: AsyncRequest): void {
  // must provide our own instrumentation support
  if (areq.requestee.instrument) {
    InstrStartNode(areq.requestee.instrument);
  }
  switch ((areq.requestee as any as Node).type) {
    case T_ForeignScanState:
      ExecAsyncForeignScanNotify(areq);
      break;
    default:
      // If the node doesn't support async, caller messed up.
      throw elog(21, $c, 102, 'ExecAsyncNotify')("unrecognized node type: %d", (areq.requestee as any as Node).type | 0);
  }
  ExecAsyncResponse(areq);
  // must provide our own instrumentation support
  if (areq.requestee.instrument) {
    InstrStopNode(areq.requestee.instrument, areq.result === null || (areq.result.tts_flags & 2) !== 0 ? 0 : 1);
  }
}

/** Call the requestor back when an asynchronous node has produced a result. */
export function ExecAsyncResponse(areq: AsyncRequest): void {
  switch ((areq.requestor as any as Node).type) {
    case T_AppendState:
      ExecAsyncAppendResponse(areq);
      break;
    default:
      // If the node doesn't support async, caller messed up.
      throw elog(21, $c, 127, 'ExecAsyncResponse')("unrecognized node type: %d", (areq.requestor as any as Node).type | 0);
  }
}

/**
 * A requestee node should call this function to deliver the tuple to its
 * requestor node.  The requestee node can call this from its ExecAsyncRequest
 * or ExecAsyncNotify callback.
 */
export function ExecAsyncRequestDone(areq: AsyncRequest, result: TupleTableSlot): void {
  areq.request_complete = true;
  areq.result = result;
}

/**
 * A requestee node should call this function to indicate that it is pending
 * for a callback.  The requestee node can call this from its ExecAsyncRequest
 * or ExecAsyncNotify callback.
 */
export function ExecAsyncRequestPending(areq: AsyncRequest): void {
  areq.callback_pending = true;
  areq.request_complete = false;
  areq.result = null;
}
