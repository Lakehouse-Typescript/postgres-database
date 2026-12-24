// pmsignal.c
//   routines for signaling between the postmaster and its child processes
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/ipc/pmsignal.c
import { MaxLivePostmasterChildren } from '../../postmaster/pmchild.ts';
import { postmaster_alive_fds } from '../../postmaster/postmaster.ts';
import { on_shmem_exit } from './ipc.ts';
import { ShmemRequestStructWithOpts } from './shmem.ts';
import { IsUnderPostmaster, MyPMChildSlot, PostmasterPid } from '../../utils/init/globals.ts';
import { add_size, mul_size } from '../../utils/mmgr/mcxt.ts';
import { POSTMASTER_FD_WATCH } from '../../../include/postmaster/postmaster.ts';
import { PMQUIT_NOT_SENT } from '../../../include/storage/pmsignal.ts';
import { ShmemCallbacks, ShmemStructOpts } from '../../../include/storage/shmem.ts';
import { EAGAIN, EWOULDBLOCK, SIGUSR1 } from '../../../include/system.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocator, arrIn, asView, byteBox, globalRef, reserve, reserved, setArr, signed64, struct, viewRef } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { read } from '../../../runtime/io.ts';
import { errno } from '../../../runtime/libc.ts';
import { kill } from '../../../runtime/process.ts';
import type { PMSignalReason, QuitSignalReason } from '../../../include/storage/pmsignal.ts';

export const PM_CHILD_UNUSED = 0;
export const PM_CHILD_ASSIGNED = 1;
export const PM_CHILD_WALSENDER = 3;
export const PM_CHILD_ACTIVE = 2;

/** "typedef struct PMSignalData PMSignalData" appears in pmsignal.h */
export class PMSignalData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  PMSignalFlags$at(i: number): number { return this.$m.getI32(this.$o + i * 4); }
  PMSignalFlags$put(i: number, v: number): number { this.$m.setI32(this.$o + i * 4, v); return v; }
  get PMSignalFlags(): Arr<number> { return arrIn(this.$m, this.$o, "i32", 11) as any; }
  set PMSignalFlags(v: Arr<number>) { setArr(this.PMSignalFlags, v, 11); }
  /** why SIGQUIT was sent */
  get sigquit_reason(): QuitSignalReason { return this.$m.getI32(this.$o + 44); }
  set sigquit_reason(v: QuitSignalReason) { this.$m.setI32(this.$o + 44, v); }
  /** # of entries in PMChildFlags[] */
  get num_child_flags(): number { return this.$m.getI32(this.$o + 48); }
  set num_child_flags(v: number) { this.$m.setI32(this.$o + 48, v); }
  PMChildFlags$at(i: number): number { return this.$m.getI32(this.$o + 52 + i * 4); }
  PMChildFlags$put(i: number, v: number): number { this.$m.setI32(this.$o + 52 + i * 4, v); return v; }
  get PMChildFlags(): Arr<number> { return arrIn(this.$m, this.$o + 52, "i32", -1) as any; }
  set PMChildFlags(v: Arr<number>) { setArr(this.PMChildFlags, v, -1); }
  static of(p: any): PMSignalData { return p === null || p.constructor === PMSignalData ? p : p.$m !== undefined ? new PMSignalData(p.$m, p.$o) : asView(PMSignalData, p); }
  static at(p: Ptr, i: number): PMSignalData { return new PMSignalData(p.$m, p.$o + i * 52); }
  static from(p: Ptr, n: number): PMSignalData { return new PMSignalData(p.$m, p.$o + n); }
  static alloc(n: number = 52): PMSignalData { const o = reserve(n); return new PMSignalData(reserved, o); }
  static palloc(n: number = 52): PMSignalData { const o = allocator.take(allocator.current(), n); return new PMSignalData(reserved, o); }
  static $size = 52;
}

/** For error reports. */
const $c = 'pmsignal.c';

// The postmaster is signaled by its children by sending SIGUSR1.  The
// specific reason is communicated via flags in shared memory.  We keep
// a boolean flag for each possible "reason", so that different reasons
// can be signaled by different backends at the same time.  (However,
// if the same reason is signaled more than once simultaneously, the
// postmaster will observe it only once.)
//
// The flags are actually declared as "volatile sig_atomic_t" for maximum
// portability.  This should ensure that loads and stores of the flag
// values are atomic, allowing us to dispense with any explicit locking.
//
// In addition to the per-reason flags, we store a set of per-child-process
// flags that are currently used only for detecting whether a backend has
// exited without performing proper shutdown.  The per-child-process flags
// have three possible states: UNUSED, ASSIGNED, ACTIVE.  An UNUSED slot is
// available for assignment.  An ASSIGNED slot is associated with a postmaster
// child process, but either the process has not touched shared memory yet, or
// it has successfully cleaned up after itself.  An ACTIVE slot means the
// process is actively using shared memory.  The slots are assigned to child
// processes by postmaster, and pmchild.c is responsible for tracking which
// one goes with which PID.
//
// Actually there is a fourth state, WALSENDER.  This is just like ACTIVE,
// but carries the extra information that the child is a WAL sender.
// WAL senders too start in ACTIVE state, but switch to WALSENDER once they
// start streaming the WAL (and they never go back to ACTIVE after that).
//
// We also have a shared-memory field that is used for communication in
// the opposite direction, from postmaster to children: it tells why the
// postmaster has broadcasted SIGQUIT signals, if indeed it has done so.
// these values must fit in sig_atomic_t
// "typedef struct PMSignalData PMSignalData" appears in pmsignal.h
// per-reason flags for signaling the postmaster
// global flags for signals from postmaster to children
// why SIGQUIT was sent
// per-child-process flags
// # of entries in PMChildFlags[]
// PMSignalState pointer is valid in both postmaster and child processes
export let PMSignalState: PMSignalData = null;
export function set_PMSignalState(v: PMSignalData): PMSignalData { return (PMSignalState = v); }

export const PMSignalShmemCallbacks: ShmemCallbacks = struct(ShmemCallbacks, { request_fn: PMSignalShmemRequest, init_fn: PMSignalShmemInit });

// Local copy of PMSignalState->num_child_flags, only valid in the
// postmaster.  Postmaster keeps a local copy so that it doesn't need to
// trust the value in shared memory.
export let num_child_flags: number = 0;
export function set_num_child_flags(v: number): number { return (num_child_flags = v); }

// Signal handler to be notified if postmaster dies.

// USE_POSTMASTER_DEATH_SIGNAL

/** PMSignalShmemRequest - Register pmsignal.c's shared memory needs */
export function PMSignalShmemRequest(arg: any): void {
  let size: number = 0;
  num_child_flags = MaxLivePostmasterChildren();
  size = add_size(52 /* PMChildFlags */, mul_size(num_child_flags, 4));
  ShmemRequestStructWithOpts(struct(ShmemStructOpts, { name: $("PMSignalState"), size: signed64(size), ptr: viewRef(globalRef(() => PMSignalState, (v) => { PMSignalState = v; }, "ptr"), PMSignalData) }));
}

export function PMSignalShmemInit(arg: any): void {
  PMSignalState.num_child_flags = num_child_flags;
}

/** SendPostmasterSignal - signal the postmaster from a child process */
export function SendPostmasterSignal(reason: PMSignalReason): void {
  // If called in a standalone backend, do nothing
  if (!IsUnderPostmaster) {
    return;
  }
  // Atomically set the proper flag
  PMSignalState.PMSignalFlags$put(reason, 1);
  // Send signal to postmaster
  kill(PostmasterPid, SIGUSR1);
}

/**
 * CheckPostmasterSignal - check to see if a particular reason has been
 * signaled, and clear the signal flag.  Should be called by postmaster
 * after receiving SIGUSR1.
 */
export function CheckPostmasterSignal(reason: PMSignalReason): boolean {
  // Careful here --- don't clear flag if we haven't seen it set
  if (PMSignalState.PMSignalFlags$at(reason)) {
    PMSignalState.PMSignalFlags$put(reason, 0);
    return true;
  }
  return false;
}

/**
 * SetQuitSignalReason - broadcast the reason for a system shutdown.
 * Should be called by postmaster before sending SIGQUIT to children.
 *
 * Note: in a crash-and-restart scenario, the "reason" field gets cleared
 * as a part of rebuilding shared memory; the postmaster need not do it
 * explicitly.
 */
export function SetQuitSignalReason(reason: QuitSignalReason): void {
  PMSignalState.sigquit_reason = reason;
}

/**
 * GetQuitSignalReason - obtain the reason for a system shutdown.
 * Called by child processes when they receive SIGQUIT.
 * If the postmaster hasn't actually sent SIGQUIT, will return PMQUIT_NOT_SENT.
 */
export function GetQuitSignalReason(): QuitSignalReason {
  // This is called in signal handlers, so be extra paranoid.
  if (!IsUnderPostmaster || PMSignalState === null) {
    return PMQUIT_NOT_SENT;
  }
  return PMSignalState.sigquit_reason;
}

/**
 * MarkPostmasterChildSlotAssigned - mark the given slot as ASSIGNED for a
 * new postmaster child process.
 *
 * Only the postmaster is allowed to execute this routine, so we need no
 * special locking.
 */
export function MarkPostmasterChildSlotAssigned(slot: number): void {
  slot--;
  if (PMSignalState.PMChildFlags$at(slot) !== PM_CHILD_UNUSED) {
    throw elog(22, $c, 235, 'MarkPostmasterChildSlotAssigned')("postmaster child slot is already in use");
  }
  PMSignalState.PMChildFlags$put(slot, PM_CHILD_ASSIGNED);
}

/**
 * MarkPostmasterChildSlotUnassigned - release a slot after death of a
 * postmaster child process.  This must be called in the postmaster process.
 *
 * Returns true if the slot had been in ASSIGNED state (the expected case),
 * false otherwise (implying that the child failed to clean itself up).
 */
export function MarkPostmasterChildSlotUnassigned(slot: number): boolean {
  let result: boolean = false;
  slot--;
  // Note: the slot state might already be unused, because the logic in
  // postmaster.c is such that this might get called twice when a child
  // crashes.  So we don't try to Assert anything about the state.
  result = PMSignalState.PMChildFlags$at(slot) === PM_CHILD_ASSIGNED;
  PMSignalState.PMChildFlags$put(slot, PM_CHILD_UNUSED);
  return result;
}

/**
 * IsPostmasterChildWalSender - check if given slot is in use by a
 * walsender process.  This is called only by the postmaster.
 */
export function IsPostmasterChildWalSender(slot: number): boolean {
  slot--;
  if (PMSignalState.PMChildFlags$at(slot) === PM_CHILD_WALSENDER) {
    return true;
  } else {
    return false;
  }
}

/**
 * RegisterPostmasterChildActive - mark a postmaster child as about to begin
 * actively using shared memory.  This is called in the child process.
 *
 * This register an shmem exit hook to mark us as inactive again when the
 * process exits normally.
 */
export function RegisterPostmasterChildActive(): void {
  let slot: number = MyPMChildSlot;
  slot--;
  PMSignalState.PMChildFlags$put(slot, PM_CHILD_ACTIVE);
  // Arrange to clean up at exit.
  on_shmem_exit(MarkPostmasterChildInactive, 0);
}

/**
 * MarkPostmasterChildWalSender - mark a postmaster child as a WAL sender
 * process.  This is called in the child process, sometime after marking the
 * child as active.
 */
export function MarkPostmasterChildWalSender(): void {
  let slot: number = MyPMChildSlot;
  slot--;
  PMSignalState.PMChildFlags$put(slot, PM_CHILD_WALSENDER);
}

/**
 * MarkPostmasterChildInactive - mark a postmaster child as done using
 * shared memory.  This is called in the child process.
 */
export function MarkPostmasterChildInactive(code: number, arg: Datum): void {
  let slot: number = MyPMChildSlot;
  slot--;
  PMSignalState.PMChildFlags$put(slot, PM_CHILD_ASSIGNED);
}

/**
 * PostmasterIsAliveInternal - check whether postmaster process is still alive
 *
 * This is the slow path of PostmasterIsAlive(), where the caller has already
 * checked 'postmaster_possibly_dead'.  (On platforms that don't support
 * a signal for parent death, PostmasterIsAlive() is just an alias for this.)
 */
export function PostmasterIsAliveInternal(): boolean {
  {
    const c = byteBox(0);
    let rc: number = 0;
    rc = read(postmaster_alive_fds[POSTMASTER_FD_WATCH], c, 1);
    // In the usual case, the postmaster is still alive, and there is no
    // data in the pipe.
    if (rc < 0 && (errno === EAGAIN || errno === EWOULDBLOCK)) {
      return true;
    } else {
      // Postmaster is dead, or something went wrong with the read()
      // call.
      if (rc < 0) {
        throw elog(22, $c, 381, 'PostmasterIsAliveInternal')("read on postmaster death monitoring pipe failed: %m");
      } else if (rc > 0) {
        throw elog(22, $c, 383, 'PostmasterIsAliveInternal')("unexpected data in postmaster death monitoring pipe");
      }
      return false;
    }
  }
  // WIN32
  // WIN32
}

/** PostmasterDeathSignalInit - request signal on postmaster death if possible */
export function PostmasterDeathSignalInit(): void {
  // USE_POSTMASTER_DEATH_SIGNAL
}
