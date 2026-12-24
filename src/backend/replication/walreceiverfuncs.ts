// walreceiverfuncs.c
//
// This file contains functions used by the startup process to communicate
// with the walreceiver process. Functions implementing walreceiver itself
// are in walreceiver.c.
//
// Portions Copyright (c) 2010-2026, PostgreSQL Global Development Group
//
//
// IDENTIFICATION
//   src/backend/replication/walreceiverfuncs.c
import { wal_segment_size } from '../access/transam/xlog.ts';
import { GetCurrentChunkReplayStartTime, GetXLogReplayRecPtr } from '../access/transam/xlogrecovery.ts';
import { SetLatch } from '../storage/ipc/latch.ts';
import { SendPostmasterSignal } from '../storage/ipc/pmsignal.ts';
import { ShmemRequestStructWithOpts } from '../storage/ipc/shmem.ts';
import { ConditionVariableBroadcast, ConditionVariableCancelSleep, ConditionVariableInit, ConditionVariablePrepareToSleep, ConditionVariableSleep } from '../storage/lmgr/condition_variable.ts';
import { ProcGlobal } from '../storage/lmgr/proc.ts';
import { GetCurrentTimestamp, TimestampDifferenceMilliseconds } from '../utils/adt/timestamp.ts';
import { NAMEDATALEN } from '../../include/pg_config_manual.ts';
import { MAXCONNINFO, WALRCV_CONNECTING, WALRCV_RESTARTING, WALRCV_STARTING, WALRCV_STOPPED, WALRCV_STOPPING, WALRCV_STREAMING, WALRCV_WAITING, WalRcvData } from '../../include/replication/walreceiver.ts';
import { PMSIGNAL_START_WALRECEIVER } from '../../include/storage/pmsignal.ts';
import { PGPROC } from '../../include/storage/proc.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../include/storage/shmem.ts';
import { SIGTERM } from '../../include/system.ts';
import { WAIT_EVENT_WAL_RECEIVER_EXIT } from '../../include/utils/wait_event_types.ts';
import { pg_atomic_init_u64, pg_atomic_read_membarrier_u64, pg_atomic_write_membarrier_u64 } from '../../runtime/atomics.ts';
import { $, Arr, Ptr, and64, globalRef, memset, refAt, struct, viewRef } from '../../runtime/c.ts';
import { strlcpy } from '../../runtime/libc.ts';
import { SpinLockInit, kill, spinOff, spinOn } from '../../runtime/process.ts';
import { time } from '../../runtime/sys.ts';
import type { TimeLineID, XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { TimestampTz } from '../../include/datatype/timestamp.ts';
import type { pg_time_t } from '../../include/pgtime.ts';
import type { WalRcvState } from '../../include/replication/walreceiver.ts';
import type { ProcNumber } from '../../include/storage/procnumber.ts';

export const WALRCV_STARTUP_TIMEOUT = 10;

export let WalRcv: WalRcvData = null;
export function set_WalRcv(v: WalRcvData): WalRcvData { return (WalRcv = v); }

export const WalRcvShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: WalRcvShmemRequest, init_fn: WalRcvShmemInit });

// How long to wait for walreceiver to start up after requesting
// postmaster to launch it. In seconds.

/** Register shared memory space needed by walreceiver */
export function WalRcvShmemRequest(arg: any): void {
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("Wal Receiver Ctl"), size: WalRcvData.$size, ptr: viewRef(globalRef(() => WalRcv, (v) => { WalRcv = v; }, "ptr"), WalRcvData) }));
}

/** Initialize walreceiver-related shared memory */
export function WalRcvShmemInit(arg: any): void {
  memset(WalRcv, 0, WalRcvData.$size);
  WalRcv.walRcvState = WALRCV_STOPPED;
  ConditionVariableInit(WalRcv.walRcvStoppedCV);
  SpinLockInit(refAt(WalRcv, 2228, "i32"));
  pg_atomic_init_u64(WalRcv.writtenUpto, 0n);
  WalRcv.procno = -1;
}

/** Is walreceiver running (or starting up)? */
export function WalRcvRunning(): boolean {
  const walrcv: WalRcvData = WalRcv;
  let state_: WalRcvState = 0;
  let startTime: pg_time_t = 0;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  state_ = walrcv.walRcvState;
  startTime = walrcv.startTime;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  // If it has taken too long for walreceiver to start up, give up. Setting
  // the state to STOPPED ensures that if walreceiver later does start up
  // after all, it will see that it's not supposed to be running and die
  // without doing anything.
  if (state_ === WALRCV_STARTING) {
    const now: pg_time_t = time(null);
    if (now - startTime > WALRCV_STARTUP_TIMEOUT) {
      let stopped: boolean = false;
      spinOn(walrcv.$m, walrcv.$o + 2228);
      if (walrcv.walRcvState === WALRCV_STARTING) {
        state_ = walrcv.walRcvState = WALRCV_STOPPED;
        stopped = true;
      }
      spinOff(walrcv.$m, walrcv.$o + 2228);
      if (stopped) {
        ConditionVariableBroadcast(walrcv.walRcvStoppedCV);
      }
    }
  }
  if (state_ !== WALRCV_STOPPED) {
    return true;
  } else {
    return false;
  }
}

/** Return the state of the walreceiver. */
export function WalRcvGetState(): WalRcvState {
  const walrcv: WalRcvData = WalRcv;
  let state_: WalRcvState = 0;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  state_ = walrcv.walRcvState;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  return state_;
}

/**
 * Is walreceiver running and streaming (or at least attempting to connect,
 * or starting up)?
 */
export function WalRcvStreaming(): boolean {
  const walrcv: WalRcvData = WalRcv;
  let state_: WalRcvState = 0;
  let startTime: pg_time_t = 0;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  state_ = walrcv.walRcvState;
  startTime = walrcv.startTime;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  // If it has taken too long for walreceiver to start up, give up. Setting
  // the state to STOPPED ensures that if walreceiver later does start up
  // after all, it will see that it's not supposed to be running and die
  // without doing anything.
  if (state_ === WALRCV_STARTING) {
    const now: pg_time_t = time(null);
    if (now - startTime > WALRCV_STARTUP_TIMEOUT) {
      let stopped: boolean = false;
      spinOn(walrcv.$m, walrcv.$o + 2228);
      if (walrcv.walRcvState === WALRCV_STARTING) {
        state_ = walrcv.walRcvState = WALRCV_STOPPED;
        stopped = true;
      }
      spinOff(walrcv.$m, walrcv.$o + 2228);
      if (stopped) {
        ConditionVariableBroadcast(walrcv.walRcvStoppedCV);
      }
    }
  }
  if (state_ === WALRCV_STREAMING || state_ === WALRCV_STARTING || state_ === WALRCV_CONNECTING || state_ === WALRCV_RESTARTING) {
    return true;
  } else {
    return false;
  }
}

/**
 * Stop walreceiver (if running) and wait for it to die.
 * Executed by the Startup process.
 */
export function ShutdownWalRcv(): void {
  const walrcv: WalRcvData = WalRcv;
  let walrcvpid: number = 0;
  let stopped: boolean = false;
  // Request walreceiver to stop. Walreceiver will switch to WALRCV_STOPPED
  // mode once it's finished, and will also request postmaster to not
  // restart itself.
  spinOn(walrcv.$m, walrcv.$o + 2228);
  switch (walrcv.walRcvState) {
    case WALRCV_STOPPED:
      break;
    case WALRCV_STARTING:
      walrcv.walRcvState = WALRCV_STOPPED;
      stopped = true;
      break;
    case WALRCV_CONNECTING:
    case WALRCV_STREAMING:
    case WALRCV_WAITING:
    case WALRCV_RESTARTING:
      walrcv.walRcvState = WALRCV_STOPPING;
    case WALRCV_STOPPING:
      walrcvpid = walrcv.pid;
      break;
  }
  spinOff(walrcv.$m, walrcv.$o + 2228);
  // Unnecessary but consistent.
  if (stopped) {
    ConditionVariableBroadcast(walrcv.walRcvStoppedCV);
  }
  // Signal walreceiver process if it was still running.
  if (walrcvpid !== 0) {
    kill(walrcvpid, SIGTERM);
  }
  // Wait for walreceiver to acknowledge its death by setting state to
  // WALRCV_STOPPED.
  ConditionVariablePrepareToSleep(walrcv.walRcvStoppedCV);
  while (WalRcvRunning()) {
    ConditionVariableSleep(walrcv.walRcvStoppedCV, WAIT_EVENT_WAL_RECEIVER_EXIT);
  }
  ConditionVariableCancelSleep();
}

/**
 * Request postmaster to start walreceiver.
 *
 * "recptr" indicates the position where streaming should begin.  "conninfo"
 * is a libpq connection string to use.  "slotname" is, optionally, the name
 * of a replication slot to acquire.  "create_temp_slot" indicates to create
 * a temporary slot when no "slotname" is given.
 *
 * WAL receivers do not directly load GUC parameters used for the connection
 * to the primary, and rely on the values passed down by the caller of this
 * routine instead.  Hence, the addition of any new parameters should happen
 * through this code path.
 */
export function RequestXLogStreaming(tli: TimeLineID, recptr: XLogRecPtr, conninfo: Ptr, slotname: Ptr, create_temp_slot: boolean): void {
  const walrcv: WalRcvData = WalRcv;
  let launch: boolean = false;
  const now: pg_time_t = time(null);
  let walrcv_proc: ProcNumber = 0;
  // We always start at the beginning of the segment. That prevents a broken
  // segment (i.e., with no records in the first half of a segment) from
  // being created by XLOG streaming, which might cause trouble later on if
  // the segment is e.g archived.
  if (and64(recptr, wal_segment_size - 1) !== 0) {
    recptr -= and64(recptr, wal_segment_size - 1);
  }
  spinOn(walrcv.$m, walrcv.$o + 2228);
  // It better be stopped if we try to restart it
  // Use configured replication slot if present, and ignore the value of
  // create_temp_slot as the slot name should be persistent.  Otherwise, use
  // create_temp_slot to determine whether this WAL receiver should create a
  // temporary slot by itself and use it, or not.
  if (slotname !== null && slotname.$m.i8[slotname.$o] !== 0 /* \x0 */) {
    strlcpy(walrcv.slotname, slotname, NAMEDATALEN);
    walrcv.is_temp_slot = false;
  } else {
    walrcv.slotname$put(0, 0 /* \x0 */);
    walrcv.is_temp_slot = create_temp_slot;
  }
  // While waiting for instructions, the WAL receiver uses the same
  // connection, so do not clobber the user-visible conninfo already saved.
  if (walrcv.walRcvState === WALRCV_STOPPED) {
    launch = true;
    walrcv.walRcvState = WALRCV_STARTING;
    if (conninfo !== null) {
      strlcpy(walrcv.conninfo, conninfo, MAXCONNINFO);
    } else {
      walrcv.conninfo$put(0, 0 /* \x0 */);
    }
  } else {
    walrcv.walRcvState = WALRCV_RESTARTING;
  }
  walrcv.startTime = now;
  // If this is the first startup of walreceiver (on this timeline),
  // initialize flushedUpto and latestChunkStart to the starting point.
  if (walrcv.receiveStart === 0 || walrcv.receivedTLI !== tli) {
    walrcv.flushedUpto = recptr;
    walrcv.receivedTLI = tli;
    walrcv.latestChunkStart = recptr;
    // Pairs with pg_atomic_read_membarrier_u64() in
    // GetWalRcvWriteRecPtr().
    pg_atomic_write_membarrier_u64(walrcv.writtenUpto, BigInt(recptr));
  }
  walrcv.receiveStart = recptr;
  walrcv.receiveStartTLI = tli;
  walrcv_proc = walrcv.procno;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  if (launch) {
    SendPostmasterSignal(PMSIGNAL_START_WALRECEIVER);
  } else if (walrcv_proc !== -1) {
    SetLatch(PGPROC.at(ProcGlobal.allProcs, walrcv_proc).procLatch);
  }
}

/**
 * Returns the last+1 byte position that walreceiver has flushed.
 *
 * Optionally, returns the previous chunk start, that is the first byte
 * written in the most recent walreceiver flush cycle.  Callers not
 * interested in that value may pass NULL for latestChunkStart. Same for
 * receiveTLI.
 */
export function GetWalRcvFlushRecPtr(latestChunkStart: Arr<XLogRecPtr>, receiveTLI: Arr<TimeLineID>): XLogRecPtr {
  const walrcv: WalRcvData = WalRcv;
  let recptr: XLogRecPtr = 0;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  recptr = walrcv.flushedUpto;
  if (latestChunkStart) {
    latestChunkStart[0] = walrcv.latestChunkStart;
  }
  if (receiveTLI) {
    receiveTLI[0] = walrcv.receivedTLI;
  }
  spinOff(walrcv.$m, walrcv.$o + 2228);
  return recptr;
}

/**
 * Returns the last+1 byte position that walreceiver has written.
 *
 * Use pg_atomic_read_membarrier_u64() to ensure that callers see up-to-date
 * shared memory state, matching the barrier semantics provided by the
 * spinlock in GetWalRcvFlushRecPtr() and other LSN-position functions.
 */
export function GetWalRcvWriteRecPtr(): XLogRecPtr {
  const walrcv: WalRcvData = WalRcv;
  return Number(pg_atomic_read_membarrier_u64(walrcv.writtenUpto));
}

/**
 * Returns the replication apply delay in ms or -1
 * if the apply delay info is not available
 */
export function GetReplicationApplyDelay(): number {
  const walrcv: WalRcvData = WalRcv;
  let receivePtr: XLogRecPtr = 0;
  let replayPtr: XLogRecPtr = 0;
  let chunkReplayStartTime: TimestampTz = 0n;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  receivePtr = walrcv.flushedUpto;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  replayPtr = GetXLogReplayRecPtr(null);
  if (receivePtr === replayPtr) {
    return 0;
  }
  chunkReplayStartTime = GetCurrentChunkReplayStartTime();
  if (chunkReplayStartTime === 0n) {
    return -1;
  }
  return TimestampDifferenceMilliseconds(chunkReplayStartTime, GetCurrentTimestamp()) | 0;
}

/**
 * Returns the network latency in ms, note that this includes any
 * difference in clock settings between the servers, as well as timezone.
 */
export function GetReplicationTransferLatency(): number {
  const walrcv: WalRcvData = WalRcv;
  let lastMsgSendTime: TimestampTz = 0n;
  let lastMsgReceiptTime: TimestampTz = 0n;
  spinOn(walrcv.$m, walrcv.$o + 2228);
  lastMsgSendTime = walrcv.lastMsgSendTime;
  lastMsgReceiptTime = walrcv.lastMsgReceiptTime;
  spinOff(walrcv.$m, walrcv.$o + 2228);
  return TimestampDifferenceMilliseconds(lastMsgSendTime, lastMsgReceiptTime) | 0;
}
