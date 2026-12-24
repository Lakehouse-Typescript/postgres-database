// waiteventset.c
//   ppoll()/pselect() like abstraction
//
// WaitEvents are an abstraction for waiting for one or more events at a time.
// The waiting can be done in a race free fashion, similar ppoll() or
// pselect() (as opposed to plain poll()/select()).
//
// You can wait for:
// - a latch being set from another process or from signal handler in the same
//   process (WL_LATCH_SET)
// - data to become readable or writeable on a socket (WL_SOCKET_*)
// - postmaster death (WL_POSTMASTER_DEATH or WL_EXIT_ON_PM_DEATH)
// - timeout (WL_TIMEOUT)
//
// Implementation
//
// The poll() implementation uses the so-called self-pipe trick to overcome the
// race condition involved with poll() and setting a global flag in the signal
// handler. When a latch is set and the current process is waiting for it, the
// signal handler wakes up the poll() in WaitLatch by writing a byte to a pipe.
// A signal by itself doesn't interrupt poll() on all platforms, and even on
// platforms where it does, a signal that arrives just before the poll() call
// does not prevent poll() from entering sleep. An incoming byte on a pipe
// however reliably interrupts the sleep, and causes poll() to return
// immediately even if the signal arrives before poll() begins.
//
// The epoll() implementation overcomes the race with a different technique: it
// keeps SIGURG blocked and consumes from a signalfd() descriptor instead.  We
// don't need to register a signal handler or create our own self-pipe.  We
// assume that any system that has Linux epoll() also has Linux signalfd().
//
// The kqueue() implementation waits for SIGURG with EVFILT_SIGNAL.
//
// The Windows implementation uses Windows events that are inherited by all
// postmaster child processes. There's no need for the self-pipe trick there.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/storage/ipc/waiteventset.c
import { postmaster_alive_fds } from '../../postmaster/postmaster.ts';
import { ReleaseExternalFD, ReserveExternalFD } from '../file/fd.ts';
import { proc_exit } from './ipc.ts';
import { PostmasterIsAliveInternal } from './pmsignal.ts';
import { errcode_for_socket_access, errmsg } from '../../utils/error/elog.ts';
import { IsUnderPostmaster, MyProcPid } from '../../utils/init/globals.ts';
import { TopMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../../utils/resowner/resowner.ts';
import { PGINVALID_SOCKET } from '../../../include/port.ts';
import { instr_time } from '../../../include/portability/instr_time.ts';
import { POSTMASTER_FD_WATCH } from '../../../include/postmaster/postmaster.ts';
import { WL_EXIT_ON_PM_DEATH, WL_LATCH_SET, WL_POSTMASTER_DEATH, WL_SOCKET_CLOSED, WL_SOCKET_MASK, WL_SOCKET_READABLE, WL_SOCKET_WRITEABLE, WaitEvent } from '../../../include/storage/waiteventset.ts';
import { EAGAIN, EINTR, EWOULDBLOCK, FD_CLOEXEC, F_SETFD, F_SETFL, O_NONBLOCK, POLLERR, POLLHUP, POLLIN, POLLNVAL, POLLOUT, POLLRDHUP, SIGURG, pollfd } from '../../../include/system.ts';
import { RELEASE_PRIO_WAITEVENTSETS, RESOURCE_RELEASE_AFTER_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { pgstat_report_wait_end, pgstat_report_wait_start } from '../../../include/utils/wait_event.inline.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocObjs, asObj, byteBox, elemAt, memOf, newBytes, offOf, ptrOrder, ptrTo, samePtr, struct } from '../../../runtime/c.ts';
import { DatumGetPointer } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { close, fcntl, pipe, poll, read, write } from '../../../runtime/io.ts';
import { errno } from '../../../runtime/libc.ts';
import { MemoryContextAllocZero, pfree } from '../../../runtime/memory.ts';
import { kill, pg_memory_barrier, pqsignal_be } from '../../../runtime/process.ts';
import { pg_get_ticks, pg_ticks_to_ns } from '../../../runtime/sys.ts';
import type { pg_signal_info } from '../../../include/c.ts';
import type { pgsocket } from '../../../include/port.ts';
import type { Latch } from '../../../include/storage/latch.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';

/** typedef in waiteventset.h */
export class WaitEventSet extends Struct {
  owner: ResourceOwnerData = null;
  /** number of registered events */
  nevents: number = 0;
  /** maximum number of events in this set */
  nevents_space: number = 0;
  events: WaitEvent = null;
  latch: Latch = null;
  latch_pos: number = 0;
  exit_on_postmaster_death: boolean = false;
  pollfds: pollfd = null;
  $copy(s: any): void { this.owner = s.owner; this.nevents = s.nevents; this.nevents_space = s.nevents_space; this.events = s.events; this.latch = s.latch; this.latch_pos = s.latch_pos; this.exit_on_postmaster_death = s.exit_on_postmaster_death; this.pollfds = s.pollfds; }
  $clear(): void { this.owner = null; this.nevents = 0; this.nevents_space = 0; this.events = null; this.latch = null; this.latch_pos = 0; this.exit_on_postmaster_death = false; this.pollfds = null; }
  static at(p: WaitEventSet, i: number): WaitEventSet { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["owner", 0, "ptr", 0], ["nevents", 8, "i32", 0], ["nevents_space", 12, "i32", 0], ["events", 16, "ptr", 0], ["latch", 24, "ptr", 0], ["latch_pos", 32, "i32", 0], ["exit_on_postmaster_death", 36, "bool", 0], ["pollfds", 40, "ptr", 0]];
}

/** For error reports. */
const $c = 'waiteventset.c';

// Select the fd readiness primitive to use. Normally the "most modern"
// primitive supported by the OS will be used, but for testing it can be
// useful to manually specify the used primitive.  If desired, just add a
// define somewhere before this block.
// By default, we use a self-pipe with poll() and a signalfd with epoll(), if
// available.  For testing the choice can also be manually specified.
// typedef in waiteventset.h
// number of registered events
// maximum number of events in this set
// Array, of nevents_space length, storing the definition of events this
// set is waiting for.
// If WL_LATCH_SET is specified in any wait event, latch is a pointer to
// said latch, and latch_pos the offset in the ->events array. This is
// useful because we check the state of the latch before performing doing
// syscalls related to waiting.
// WL_EXIT_ON_PM_DEATH is converted to WL_POSTMASTER_DEATH, but this flag
// is set so that we'll exit immediately if postmaster death is detected,
// instead of returning.
// poll expects events to be waited on every poll() call, prepare once
// Are we currently in WaitLatch? The signal handler would like to know.
export let waiting: number = 0;
export function set_waiting(v: number): number { return (waiting = v); }

// Read and write ends of the self-pipe
export let selfpipe_readfd: number = -1;
export function set_selfpipe_readfd(v: number): number { return (selfpipe_readfd = v); }

export let selfpipe_writefd: number = -1;
export function set_selfpipe_writefd(v: number): number { return (selfpipe_writefd = v); }

// Process owning the self-pipe --- needed for checking purposes
export let selfpipe_owner_pid: number = 0;
export function set_selfpipe_owner_pid(v: number): number { return (selfpipe_owner_pid = v); }

// Private function prototypes
// ResourceOwner support to hold WaitEventSets
export const wait_event_set_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("WaitEventSet"), release_phase: RESOURCE_RELEASE_AFTER_LOCKS, release_priority: RELEASE_PRIO_WAITEVENTSETS, ReleaseResource: ResOwnerReleaseWaitEventSet, DebugPrint: null });

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberWaitEventSet(owner: ResourceOwnerData, set: WaitEventSet): void {
  ResourceOwnerRemember(owner, set ?? 0, wait_event_set_resowner_desc);
}

export function ResourceOwnerForgetWaitEventSet(owner: ResourceOwnerData, set: WaitEventSet): void {
  ResourceOwnerForget(owner, set ?? 0, wait_event_set_resowner_desc);
}

/**
 * Initialize the process-local wait event infrastructure.
 *
 * This must be called once during startup of any process that can wait on
 * latches, before it issues any InitLatch() or OwnLatch() calls.
 */
export function InitializeWaitEventSupport(): void {
  if (IsUnderPostmaster) {
    // We might have inherited connections to a self-pipe created by the
    // postmaster.  It's critical that child processes create their own
    // self-pipes, of course, and we really want them to close the
    // inherited FDs for safety's sake.
    if (selfpipe_owner_pid !== 0) {
      // Assert we go through here but once in a child process
      // Release postmaster's pipe FDs; ignore any error
      close(selfpipe_readfd);
      close(selfpipe_writefd);
      // Clean up, just for safety's sake; we'll set these below
      selfpipe_readfd = selfpipe_writefd = -1;
      selfpipe_owner_pid = 0;
      // Keep fd.c's accounting straight
      ReleaseExternalFD();
      ReleaseExternalFD();
    } else {
      // Postmaster didn't create a self-pipe ... or else we're in an
      // EXEC_BACKEND build, in which case it doesn't matter since the
      // postmaster's pipe FDs were closed by the action of FD_CLOEXEC.
      // fd.c won't have state to clean up, either.
    }
  } else {
    // In postmaster or standalone backend, assert we do this but once
  }
  const pipefd = new Int32Array(2);
  // Set up the self-pipe that allows a signal handler to wake up the
  // poll()/epoll_wait() in WaitLatch. Make the write-end non-blocking, so
  // that SetLatch won't block if the event has already been set many times
  // filling the kernel buffer. Make the read-end non-blocking too, so that
  // we can easily clear the pipe by reading until EAGAIN or EWOULDBLOCK.
  // Also, make both FDs close-on-exec, since we surely do not want any
  // child processes messing with them.
  if (pipe(pipefd) < 0) {
    throw elog(22, $c, 297, 'InitializeWaitEventSupport')("pipe() failed: %m");
  }
  if (fcntl(pipefd[0], F_SETFL, O_NONBLOCK) === -1) {
    throw elog(22, $c, 299, 'InitializeWaitEventSupport')("fcntl(F_SETFL) failed on read-end of self-pipe: %m");
  }
  if (fcntl(pipefd[1], F_SETFL, O_NONBLOCK) === -1) {
    throw elog(22, $c, 301, 'InitializeWaitEventSupport')("fcntl(F_SETFL) failed on write-end of self-pipe: %m");
  }
  if (fcntl(pipefd[0], F_SETFD, FD_CLOEXEC) === -1) {
    throw elog(22, $c, 303, 'InitializeWaitEventSupport')("fcntl(F_SETFD) failed on read-end of self-pipe: %m");
  }
  if (fcntl(pipefd[1], F_SETFD, FD_CLOEXEC) === -1) {
    throw elog(22, $c, 305, 'InitializeWaitEventSupport')("fcntl(F_SETFD) failed on write-end of self-pipe: %m");
  }
  selfpipe_readfd = pipefd[0];
  selfpipe_writefd = pipefd[1];
  selfpipe_owner_pid = MyProcPid;
  // Tell fd.c about these two long-lived FDs
  ReserveExternalFD();
  ReserveExternalFD();
  pqsignal_be(SIGURG, latch_sigurg_handler);
}

/**
 * Create a WaitEventSet with space for nevents different events to wait for.
 *
 * These events can then be efficiently waited upon together, using
 * WaitEventSetWait().
 *
 * The WaitEventSet is tracked by the given 'resowner'.  Use NULL for session
 * lifetime.
 */
export function CreateWaitEventSet(resowner: ResourceOwnerData, nevents: number): WaitEventSet {
  let $tmp: Ptr;
  let set: WaitEventSet = null;
  let data$: Mem = null, data = 0;
  let sz: number = 0;
  // Use MAXALIGN size/alignment to guarantee that later uses of memory are
  // aligned correctly. E.g. epoll_event might need 8 byte alignment on some
  // platforms, but earlier allocations like WaitEventSet and WaitEvent
  // might not be sized to guarantee that when purely using sizeof().
  sz += 48;
  sz += alignDown(WaitEvent.$size * nevents + 7, 8);
  sz += alignDown(8 * nevents + 7, 8);
  if (resowner !== null) {
    ResourceOwnerEnlarge(resowner);
  }
  data$ = memOf($tmp = MemoryContextAllocZero(TopMemoryContext, sz)), data = offOf($tmp);
  set = asObj(WaitEventSet, ptrTo(data$, data));
  data += 48;
  set.events = allocObjs(WaitEvent, nevents);
  data += alignDown(WaitEvent.$size * nevents + 7, 8);
  set.pollfds = allocObjs(pollfd, nevents);
  data += alignDown(8 * nevents + 7, 8);
  set.latch = null;
  set.nevents_space = nevents;
  set.exit_on_postmaster_death = false;
  if (resowner !== null) {
    ResourceOwnerRememberWaitEventSet(resowner, set);
    set.owner = resowner;
  }
  return set;
}

/**
 * Free a previously created WaitEventSet.
 *
 * Note: preferably, this shouldn't have to free any resources that could be
 * inherited across an exec().  If it did, we'd likely leak those resources in
 * many scenarios.  For the epoll case, we ensure that by setting EPOLL_CLOEXEC
 * when the FD is created.  For the Windows case, we assume that the handles
 * involved are non-inheritable.
 */
export function FreeWaitEventSet(set: WaitEventSet): void {
  if (set.owner) {
    ResourceOwnerForgetWaitEventSet(set.owner, set);
    set.owner = null;
  }
  pfree(set);
}

/** Free a previously created WaitEventSet in a child process after a fork(). */
export function FreeWaitEventSetAfterFork(set: WaitEventSet): void {
  pfree(set);
}

/**
 * ---
 * Add an event to the set. Possible events are:
 * - WL_LATCH_SET: Wait for the latch to be set
 * - WL_POSTMASTER_DEATH: Wait for postmaster to die
 * - WL_SOCKET_READABLE: Wait for socket to become readable,
 *  can be combined in one event with other WL_SOCKET_* events
 * - WL_SOCKET_WRITEABLE: Wait for socket to become writeable,
 *  can be combined with other WL_SOCKET_* events
 * - WL_SOCKET_CONNECTED: Wait for socket connection to be established,
 *  can be combined with other WL_SOCKET_* events (on non-Windows
 *  platforms, this is the same as WL_SOCKET_WRITEABLE)
 * - WL_SOCKET_ACCEPT: Wait for new connection to a server socket,
 *  can be combined with other WL_SOCKET_* events (on non-Windows
 *  platforms, this is the same as WL_SOCKET_READABLE)
 * - WL_SOCKET_CLOSED: Wait for socket to be closed by remote peer.
 * - WL_EXIT_ON_PM_DEATH: Exit immediately if the postmaster dies
 *
 * Returns the offset in WaitEventSet->events (starting from 0), which can be
 * used to modify previously added wait events using ModifyWaitEvent().
 *
 * In the WL_LATCH_SET case the latch must be owned by the current process,
 * i.e. it must be a process-local latch initialized with InitLatch, or a
 * shared latch associated with the current process by calling OwnLatch.
 *
 * In the WL_SOCKET_READABLE/WRITEABLE/CONNECTED/ACCEPT cases, EOF and error
 * conditions cause the socket to be reported as readable/writable/connected,
 * so that the caller can deal with the condition.
 *
 * The user_data pointer specified here will be set for the events returned
 * by WaitEventSetWait(), allowing to easily associate additional data with
 * events.
 */
export function AddWaitEventToSet(set: WaitEventSet, events: number, fd: pgsocket, latch: Latch, user_data: any): number {
  let event: WaitEvent = null;
  // not enough space
  if (events === WL_EXIT_ON_PM_DEATH) {
    events = WL_POSTMASTER_DEATH;
    set.exit_on_postmaster_death = true;
  }
  if (latch) {
    if (latch.owner_pid !== MyProcPid) {
      throw elog(21, $c, 587, 'AddWaitEventToSet')("cannot wait on a latch owned by another process");
    }
    if (set.latch) {
      throw elog(21, $c, 589, 'AddWaitEventToSet')("cannot wait on more than one latch");
    }
    if ((events & WL_LATCH_SET) !== WL_LATCH_SET) {
      throw elog(21, $c, 591, 'AddWaitEventToSet')("latch events only support being set");
    }
  } else {
    if (events & WL_LATCH_SET) {
      throw elog(21, $c, 596, 'AddWaitEventToSet')("cannot wait on latch without a specified latch");
    }
  }
  // waiting for socket readiness without a socket indicates a bug
  if (fd === PGINVALID_SOCKET && (events & WL_SOCKET_MASK) !== 0) {
    throw elog(21, $c, 601, 'AddWaitEventToSet')("cannot wait on socket event without a socket");
  }
  event = WaitEvent.at(set.events, set.nevents);
  event.pos = set.nevents++;
  event.fd = fd;
  event.events = events;
  event.user_data = user_data;
  if (events === WL_LATCH_SET) {
    set.latch = latch;
    set.latch_pos = event.pos;
    event.fd = selfpipe_readfd;
  } else if (events === WL_POSTMASTER_DEATH) {
    event.fd = postmaster_alive_fds[POSTMASTER_FD_WATCH];
  }
  // perform wait primitive specific initialization, if needed
  WaitEventAdjustPoll(set, event);
  return event.pos;
}

/**
 * Change the event mask and, in the WL_LATCH_SET case, the latch associated
 * with the WaitEvent.  The latch may be changed to NULL to disable the latch
 * temporarily, and then set back to a latch later.
 *
 * 'pos' is the id returned by AddWaitEventToSet.
 */
export function ModifyWaitEvent(set: WaitEventSet, pos: number, events: number, latch: Latch): void {
  let event: WaitEvent = null;
  event = WaitEvent.at(set.events, pos);
  // Allow switching between WL_POSTMASTER_DEATH and WL_EXIT_ON_PM_DEATH.
  //
  // Note that because WL_EXIT_ON_PM_DEATH is mapped to WL_POSTMASTER_DEATH
  // in AddWaitEventToSet(), this needs to be checked before the fast-path
  // below that checks if 'events' has changed.
  if (event.events === WL_POSTMASTER_DEATH) {
    if (events !== WL_POSTMASTER_DEATH && events !== WL_EXIT_ON_PM_DEATH) {
      throw elog(21, $c, 680, 'ModifyWaitEvent')("cannot remove postmaster death event");
    }
    set.exit_on_postmaster_death = (events & WL_EXIT_ON_PM_DEATH) !== 0;
    return;
  }
  // If neither the event mask nor the associated latch changes, return
  // early. That's an important optimization for some sockets, where
  // ModifyWaitEvent is frequently used to switch from waiting for reads to
  // waiting on writes.
  if (events === event.events && ((event.events & WL_LATCH_SET) === 0 || samePtr(set.latch, latch))) {
    return;
  }
  if ((event.events & WL_LATCH_SET) !== 0 && events !== event.events) {
    throw elog(21, $c, 696, 'ModifyWaitEvent')("cannot modify latch event");
  }
  // FIXME: validate event mask
  event.events = events;
  if (events === WL_LATCH_SET) {
    if (latch !== null && latch.owner_pid !== MyProcPid) {
      throw elog(21, $c, 704, 'ModifyWaitEvent')("cannot wait on a latch owned by another process");
    }
    set.latch = latch;
    // On Unix, we don't need to modify the kernel object because the
    // underlying pipe (if there is one) is the same for all latches so we
    // can return immediately.  On Windows, we need to update our array of
    // handles, but we leave the old one in place and tolerate spurious
    // wakeups if the latch is disabled.
    return;
  }
  WaitEventAdjustPoll(set, event);
}

export function WaitEventAdjustPoll(set: WaitEventSet, event: WaitEvent): void {
  const pollfd_: pollfd = pollfd.at(set.pollfds, event.pos);
  pollfd_.revents = 0;
  pollfd_.fd = event.fd;
  // prepare pollfd entry once
  if (event.events === WL_LATCH_SET) {
    pollfd_.events = POLLIN;
  } else if (event.events === WL_POSTMASTER_DEATH) {
    pollfd_.events = POLLIN;
  } else {
    pollfd_.events = 0;
    if (event.events & WL_SOCKET_READABLE) {
      pollfd_.events |= POLLIN;
    }
    if (event.events & WL_SOCKET_WRITEABLE) {
      pollfd_.events |= POLLOUT;
    }
    if (event.events & WL_SOCKET_CLOSED) {
      pollfd_.events |= POLLRDHUP;
    }
  }
}

/**
 * Wait for events added to the set to happen, or until the timeout is
 * reached.  At most nevents occurred events are returned.
 *
 * If timeout = -1, block until an event occurs; if 0, check sockets for
 * readiness, but don't block; if > 0, block for at most timeout milliseconds.
 *
 * Returns the number of events occurred, or 0 if the timeout was reached.
 *
 * Returned events will have the fd, pos, user_data fields set to the
 * values associated with the registered event.
 */
export function WaitEventSetWait(set: WaitEventSet, timeout: number, occurred_events: WaitEvent, nevents: number, wait_event_info: number): number {
  let returned_events: number = 0;
  let cur_timeout: number = -1;
  let start_time = new instr_time();
  // Initialize timeout if requested.  We must record the current time so
  // that we can determine the remaining timeout if interrupted.
  if (timeout >= 0) {
    start_time.$set(pg_get_ticks());
    cur_timeout = timeout;
  } else {
    start_time.ticks = 0n;
  }
  pgstat_report_wait_start(wait_event_info);
  waiting = 1;
  let cur_time = new instr_time();
  while (returned_events === 0) {
    let rc: number = 0;
    // Check if the latch is set already first.  If so, we either exit
    // immediately or ask the kernel for further events available right
    // now without waiting, depending on how many events the caller wants.
    //
    // If someone sets the latch between this and the
    // WaitEventSetWaitBlock() below, the setter will write a byte to the
    // pipe (or signal us and the signal handler will do that), and the
    // readiness routine will return immediately.
    //
    // On unix, If there's a pending byte in the self pipe, we'll notice
    // whenever blocking. Only clearing the pipe in that case avoids
    // having to drain it every time WaitLatchOrSocket() is used. Should
    // the pipe-buffer fill up we're still ok, because the pipe is in
    // nonblocking mode. It's unlikely for that to happen, because the
    // self pipe isn't filled unless we're blocking (waiting = true), or
    // from inside a signal handler in latch_sigurg_handler().
    //
    // On windows, we'll also notice if there's a pending event for the
    // latch when blocking, but there's no danger of anything filling up,
    // as "Setting an event that is already set has no effect.".
    //
    // Note: we assume that the kernel calls involved in latch management
    // will provide adequate synchronization on machines with weak memory
    // ordering, so that we cannot miss seeing is_set if a notification
    // has already been queued.
    if (set.latch !== null && set.latch.is_set === 0) {
      // about to sleep on a latch
      set.latch.maybe_sleeping = 1;
      pg_memory_barrier();
      // and recheck
    }
    if (set.latch !== null && set.latch.is_set !== 0) {
      occurred_events.fd = PGINVALID_SOCKET;
      occurred_events.pos = set.latch_pos;
      occurred_events.user_data = WaitEvent.at(set.events, set.latch_pos).user_data;
      occurred_events.events = WL_LATCH_SET;
      occurred_events = WaitEvent.at(occurred_events, 1);
      returned_events++;
      // could have been set above
      set.latch.maybe_sleeping = 0;
      if (returned_events === nevents) {
        break;
      }
      // output buffer full already
      // Even though we already have an event, we'll poll just once with
      // zero timeout to see what non-latch events we can fit into the
      // output buffer at the same time.
      cur_timeout = 0;
      timeout = 0;
    }
    // Wait for events using the readiness primitive chosen at the top of
    // this file. If -1 is returned, a timeout has occurred, if 0 we have
    // to retry, everything >= 1 is the number of returned events.
    rc = WaitEventSetWaitBlock(set, cur_timeout | 0, occurred_events, nevents - returned_events);
    if (set.latch !== null && set.latch.maybe_sleeping !== 0) {
      set.latch.maybe_sleeping = 0;
    }
    if (rc === -1) {
      break;
    } else {
      // timeout occurred
      returned_events += rc;
    }
    // If we're not done, update cur_timeout for next iteration
    if (returned_events === 0 && timeout >= 0) {
      cur_time.$set(pg_get_ticks());
      cur_time.ticks = BigInt.asIntN(64, cur_time.ticks - start_time.ticks);
      cur_timeout = timeout - Math.trunc(Number(pg_ticks_to_ns(cur_time.ticks)) / 1000000);
      if (cur_timeout <= 0) {
        break;
      }
    }
  }
  waiting = 0;
  pgstat_report_wait_end();
  return returned_events;
}

/**
 * Wait using poll(2).
 *
 * This allows to receive readiness notifications for several events at once,
 * but requires iterating through all of set->pollfds.
 */
export function WaitEventSetWaitBlock(set: WaitEventSet, cur_timeout: number, occurred_events: WaitEvent, nevents: number): number {
  let returned_events: number = 0;
  let rc: number = 0;
  let cur_event: WaitEvent = null;
  let cur_pollfd: pollfd = null;
  // Sleep
  rc = poll(set.pollfds, set.nevents, cur_timeout);
  // Check return code
  if (rc < 0) {
    // EINTR is okay, otherwise complain
    if (errno !== EINTR) {
      waiting = 0;
      throw ereport(21, $c, 1491, 'WaitEventSetWaitBlock')(errcode_for_socket_access(), errmsg("%s() failed: %m", "poll"));
    }
    return 0;
  } else if (rc === 0) {
    // timeout exceeded
    return -1;
  }
  for (cur_event = set.events, cur_pollfd = set.pollfds; ptrOrder(cur_event, WaitEvent.at(set.events, set.nevents)) < 0 && returned_events < nevents; cur_event = WaitEvent.at(cur_event, 1), cur_pollfd = pollfd.at(cur_pollfd, 1)) {
    // no activity on this FD, skip
    if (cur_pollfd.revents === 0) {
      continue;
    }
    occurred_events.pos = cur_event.pos;
    occurred_events.user_data = cur_event.user_data;
    occurred_events.events = 0;
    if (cur_event.events === WL_LATCH_SET && (cur_pollfd.revents & (POLLIN | POLLHUP | POLLERR | POLLNVAL)) !== 0) {
      // There's data in the self-pipe, clear it.
      drain();
      if (set.latch !== null && set.latch.maybe_sleeping !== 0 && set.latch.is_set !== 0) {
        occurred_events.fd = PGINVALID_SOCKET;
        occurred_events.events = WL_LATCH_SET;
        occurred_events = WaitEvent.at(occurred_events, 1);
        returned_events++;
      }
    } else if (cur_event.events === WL_POSTMASTER_DEATH && (cur_pollfd.revents & (POLLIN | POLLHUP | POLLERR | POLLNVAL)) !== 0) {
      // We expect a POLLHUP when the remote end is closed, but because
      // we don't expect the pipe to become readable or to have any
      // errors either, treat those cases as postmaster death, too.
      //
      // Be paranoid about a spurious event signaling the postmaster as
      // being dead.  There have been reports about that happening with
      // older primitives (select(2) to be specific), and a spurious
      // WL_POSTMASTER_DEATH event would be painful.  Re-checking
      // doesn't cost much.
      if (!PostmasterIsAliveInternal()) {
        if (set.exit_on_postmaster_death) {
          proc_exit(1);
        }
        occurred_events.fd = PGINVALID_SOCKET;
        occurred_events.events = WL_POSTMASTER_DEATH;
        occurred_events = WaitEvent.at(occurred_events, 1);
        returned_events++;
      }
    } else if (cur_event.events & (WL_SOCKET_READABLE | WL_SOCKET_WRITEABLE | WL_SOCKET_CLOSED)) {
      const errflags: number = POLLHUP | POLLERR | POLLNVAL;
      if ((cur_event.events & WL_SOCKET_READABLE) !== 0 && (cur_pollfd.revents & (POLLIN | errflags)) !== 0) {
        // data available in socket, or EOF
        occurred_events.events = (occurred_events.events | WL_SOCKET_READABLE) >>> 0;
      }
      if ((cur_event.events & WL_SOCKET_WRITEABLE) !== 0 && (cur_pollfd.revents & (POLLOUT | errflags)) !== 0) {
        // writeable, or EOF
        occurred_events.events = (occurred_events.events | WL_SOCKET_WRITEABLE) >>> 0;
      }
      if ((cur_event.events & WL_SOCKET_CLOSED) !== 0 && (cur_pollfd.revents & (POLLRDHUP | errflags)) !== 0) {
        // remote peer closed, or error
        occurred_events.events = (occurred_events.events | WL_SOCKET_CLOSED) >>> 0;
      }
      if (occurred_events.events !== 0) {
        occurred_events.fd = cur_event.fd;
        occurred_events = WaitEvent.at(occurred_events, 1);
        returned_events++;
      }
    }
  }
  return returned_events;
}

/** Return whether the current build options can report WL_SOCKET_CLOSED. */
export function WaitEventSetCanReportClosed(): boolean {
  return true;
}

/** Get the number of wait events registered in a given WaitEventSet. */
export function GetNumRegisteredWaitEvents(set: WaitEventSet): number {
  return set.nevents;
}

/**
 * SetLatch uses SIGURG to wake up the process waiting on the latch.
 *
 * Wake up WaitLatch, if we're waiting.
 */
export function latch_sigurg_handler(postgres_signal_arg: number, pg_siginfo: pg_signal_info): void {
  if (waiting) {
    sendSelfPipeByte();
  }
}

/** Send one byte to the self-pipe, to wake up WaitLatch */
export function sendSelfPipeByte(): void {
  let rc: number = 0;
  let dummy = byteBox(0);
  dummy = byteBox(0);
  retry$again: for (;;) {
    rc = write(selfpipe_writefd, dummy, 1) | 0;
    if (rc < 0) {
      // If interrupted by signal, just retry
      if (errno === EINTR) {
        continue retry$again;
      }
      // If the pipe is full, we don't need to retry, the data that's there
      // already is enough to wake up WaitLatch.
      if (errno === EAGAIN || errno === EWOULDBLOCK) {
        return;
      }
      // Oops, the write() failed for some other reason. We might be in a
      // signal handler, so it's not safe to elog(). We have no choice but
      // silently ignore the error.
      return;
    }
    break;
  }
}

/**
 * Read all available data from self-pipe or signalfd.
 *
 * Note: this is only called when waiting = true.  If it fails and doesn't
 * return, it must reset that flag first (though ideally, this will never
 * happen).
 */
export function drain(): void {
  let rc: number = 0;
  let fd: number = 0;
  fd = selfpipe_readfd;
  const buf = newBytes(1024);
  for (;;) {
    rc = read(fd, buf, 1024) | 0;
    if (rc < 0) {
      if (errno === EAGAIN || errno === EWOULDBLOCK) {
        break;
      // the descriptor is empty
      } else if (errno === EINTR) {
        continue;
      } else {
        // retry
        waiting = 0;
        throw elog(21, $c, 1972, 'drain')("read() on self-pipe failed: %m");
      }
    } else if (rc === 0) {
      waiting = 0;
      throw elog(21, $c, 1982, 'drain')("unexpected EOF on self-pipe");
    } else if (rc < 1024) {
      // we successfully drained the pipe; no need to read() again
      break;
    }
    // else buffer wasn't big enough, so read again
  }
}

export function ResOwnerReleaseWaitEventSet(res: Datum): void {
  const set: WaitEventSet = DatumGetPointer(res);
  set.owner = null;
  FreeWaitEventSet(set);
}

/**
 * Wake up my process if it's currently sleeping in WaitEventSetWaitBlock()
 *
 * NB: be sure to save and restore errno around it.  (That's standard practice
 * in most signal handlers, of course, but we used to omit it in handlers that
 * only set a flag.) XXX
 *
 * NB: this function is called from critical sections and signal handlers so
 * throwing an error is not a good idea.
 *
 * On Windows, Latch uses SetEvent directly and this is not used.
 */
export function WakeupMyProc(): void {
  if (waiting) {
    sendSelfPipeByte();
  }
}

/** Similar to WakeupMyProc, but wake up another process */
export function WakeupOtherProc(pid: number): void {
  kill(pid, SIGURG);
}
