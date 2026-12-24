// pmchild.c
//   Functions for keeping track of postmaster child processes.
//
// Postmaster keeps track of all child processes so that when a process exits,
// it knows what kind of a process it was and can clean up accordingly.  Every
// child process is allocated a PMChild struct from a fixed pool of structs.
// The size of the pool is determined by various settings that configure how
// many worker processes and backend connections are allowed, i.e.
// autovacuum_worker_slots, max_worker_processes, max_wal_senders, and
// max_connections.
//
// Dead-end backends are handled slightly differently.  There is no limit
// on the number of dead-end backends, and they do not need unique IDs, so
// their PMChild structs are allocated dynamically, not from a pool.
//
// The structures and functions in this file are private to the postmaster
// process.  But note that there is an array in shared memory, managed by
// pmsignal.c, that mirrors this.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/postmaster/pmchild.c
import { autovacuum_worker_slots } from './autovacuum.ts';
import { PostmasterChildName } from './launch_backend.ts';
import { max_wal_senders } from '../replication/walsender.ts';
import { MarkPostmasterChildSlotAssigned, MarkPostmasterChildSlotUnassigned } from '../storage/ipc/pmsignal.ts';
import { MaxConnections, max_worker_processes } from '../utils/init/globals.ts';
import { dlist_head, dlist_iter } from '../../include/lib/ilist.ts';
import { dlist_delete, dlist_init, dlist_is_empty, dlist_pop_head_node, dlist_push_head, dlist_push_tail } from '../../include/lib/ilist.inline.ts';
import { BACKEND_NUM_TYPES, B_ARCHIVER, B_AUTOVAC_LAUNCHER, B_AUTOVAC_WORKER, B_BACKEND, B_BG_WORKER, B_BG_WRITER, B_CHECKPOINTER, B_DEAD_END_BACKEND, B_INVALID, B_IO_WORKER, B_LOGGER, B_SLOTSYNC_WORKER, B_STARTUP, B_WAL_RECEIVER, B_WAL_SENDER, B_WAL_SUMMARIZER, B_WAL_WRITER } from '../../include/miscadmin.ts';
import { PMChild } from '../../include/postmaster/postmaster.ts';
import { MAX_IO_WORKERS } from '../../include/storage/proc.ts';
import { Layout, Struct, allocArray, allocObjs, containerOf, elemAt, samePtr } from '../../runtime/c.ts';
import { elog } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import type { BackendType } from '../../include/miscadmin.ts';

/**
 * Freelists for different kinds of child processes.  We maintain separate
 * pools for each, so that for example launching a lot of regular backends
 * cannot prevent autovacuum or an aux process from launching.
 */
export class PMChildPool extends Struct {
  size: number = 0;
  /** first slot belonging to this pool */
  first_slotno: number = 0;
  /** currently unused PMChild entries */
  freelist: dlist_head = new dlist_head();
  $copy(s: any): void { this.size = s.size; this.first_slotno = s.first_slotno; this.freelist.$set(s.freelist); }
  $clear(): void { this.size = 0; this.first_slotno = 0; this.freelist.$zero(); }
  static at(p: PMChildPool, i: number): PMChildPool { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["size", 0, "i32", 0], ["first_slotno", 4, "i32", 0], ["freelist", 8, "obj", 0, () => dlist_head]];
}

/** For error reports. */
const $c = 'pmchild.c';

// Freelists for different kinds of child processes.  We maintain separate
// pools for each, so that for example launching a lot of regular backends
// cannot prevent autovacuum or an aux process from launching.
// number of PMChild slots reserved for this
// kind of processes
// first slot belonging to this pool
// currently unused PMChild entries
export const pmchild_pools: PMChildPool[] = allocArray(PMChildPool, 18);

export let num_pmchild_slots: number = 0;
export function set_num_pmchild_slots(v: number): number { return (num_pmchild_slots = v); }

// List of active child processes.  This includes dead-end children.
export const ActiveChildList: dlist_head = new dlist_head();

// Dummy pointer to persuade Valgrind that we've not leaked the array of
// PMChild structs.  Make it global to ensure the compiler doesn't
// optimize it away.

/**
 * MaxLivePostmasterChildren
 *
 * This reports the number of postmaster child processes that can be active.
 * It includes all children except for dead-end children.  This allows the
 * array in shared memory (PMChildFlags) to have a fixed maximum size.
 */
export function MaxLivePostmasterChildren(): number {
  if (num_pmchild_slots === 0) {
    throw elog(21, $c, 84, 'MaxLivePostmasterChildren')("PM child array not initialized yet");
  }
  return num_pmchild_slots;
}

/**
 * Initialize at postmaster startup
 *
 * Note: This is not called on crash restart.  We rely on PMChild entries to
 * remain valid through the restart process.  This is important because the
 * syslogger survives through the crash restart process, so we must not
 * invalidate its PMChild slot.
 */
export function InitPostmasterChildSlots(): void {
  let slotno: number = 0;
  let slots: PMChild = null;
  // We allow more connections here than we can have backends because some
  // might still be authenticating; they might fail auth, or some existing
  // backend might exit before the auth cycle is completed.  The exact
  // MaxConnections limit is enforced when a new backend tries to join the
  // PGPROC array.
  //
  // WAL senders start out as regular backends, so they share the same pool.
  pmchild_pools[B_BACKEND].size = 2 * (MaxConnections + max_wal_senders);
  pmchild_pools[B_AUTOVAC_WORKER].size = autovacuum_worker_slots;
  pmchild_pools[B_BG_WORKER].size = max_worker_processes;
  pmchild_pools[B_IO_WORKER].size = MAX_IO_WORKERS;
  // There can be only one of each of these running at a time.  They each
  // get their own pool of just one entry.
  pmchild_pools[B_AUTOVAC_LAUNCHER].size = 1;
  pmchild_pools[B_SLOTSYNC_WORKER].size = 1;
  pmchild_pools[B_ARCHIVER].size = 1;
  pmchild_pools[B_BG_WRITER].size = 1;
  pmchild_pools[B_CHECKPOINTER].size = 1;
  pmchild_pools[B_STARTUP].size = 1;
  pmchild_pools[B_WAL_RECEIVER].size = 1;
  pmchild_pools[B_WAL_SUMMARIZER].size = 1;
  pmchild_pools[B_WAL_WRITER].size = 1;
  pmchild_pools[B_LOGGER].size = 1;
  // The rest of the pmchild_pools are left at zero size
  // Count the total number of slots
  num_pmchild_slots = 0;
  for (let i: number = 0; i < BACKEND_NUM_TYPES; i++) {
    num_pmchild_slots += pmchild_pools[i].size;
  }
  // Allocate enough slots, and make sure Valgrind doesn't complain
  slots = allocObjs(PMChild, num_pmchild_slots);
  // Initialize them
  slotno = 0;
  for (let btype: number = 0; btype < BACKEND_NUM_TYPES; btype++) {
    pmchild_pools[btype].first_slotno = slotno + 1;
    dlist_init(pmchild_pools[btype].freelist);
    for (let j: number = 0; j < pmchild_pools[btype].size; j++) {
      PMChild.at(slots, slotno).pid = 0;
      PMChild.at(slots, slotno).child_slot = slotno + 1;
      PMChild.at(slots, slotno).bkend_type = B_INVALID;
      PMChild.at(slots, slotno).rw = null;
      PMChild.at(slots, slotno).bgworker_notify = false;
      dlist_push_tail(pmchild_pools[btype].freelist, PMChild.at(slots, slotno).elem);
      slotno++;
    }
  }
  // Initialize other structures
  dlist_init(ActiveChildList);
}

/**
 * Allocate a PMChild entry for a postmaster child process of given type.
 *
 * The entry is taken from the right pool for the type.
 *
 * pmchild->child_slot in the returned struct is unique among all active child
 * processes.
 */
export function AssignPostmasterChildSlot(btype: BackendType): PMChild {
  let freelist: dlist_head = null;
  let pmchild: PMChild = null;
  if (pmchild_pools[btype].size === 0) {
    throw elog(21, $c, 184, 'AssignPostmasterChildSlot')("cannot allocate a PMChild slot for backend type %d", btype);
  }
  freelist = pmchild_pools[btype].freelist;
  if (dlist_is_empty(freelist)) {
    return null;
  }
  pmchild = containerOf(dlist_pop_head_node(freelist), PMChild, 32);
  pmchild.pid = 0;
  pmchild.bkend_type = btype;
  pmchild.rw = null;
  pmchild.bgworker_notify = true;
  // pmchild->child_slot for each entry was initialized when the array of
  // slots was allocated.  Sanity check it.
  if (!(pmchild.child_slot >= pmchild_pools[btype].first_slotno && pmchild.child_slot < pmchild_pools[btype].first_slotno + pmchild_pools[btype].size)) {
    throw elog(21, $c, 203, 'AssignPostmasterChildSlot')("pmchild freelist for backend type %d is corrupt", pmchild.bkend_type);
  }
  dlist_push_head(ActiveChildList, pmchild.elem);
  // Update the status in the shared memory array
  MarkPostmasterChildSlotAssigned(pmchild.child_slot);
  elog(13, $c, 212, 'AssignPostmasterChildSlot')?.("assigned pm child slot %d for %s", pmchild.child_slot, PostmasterChildName(btype));
  return pmchild;
}

/**
 * Allocate a PMChild struct for a dead-end backend.  Dead-end children are
 * not assigned a child_slot number.  The struct is palloc'd; returns NULL if
 * out of memory.
 */
export function AllocDeadEndChild(): PMChild {
  let pmchild: PMChild = null;
  elog(13, $c, 228, 'AllocDeadEndChild')?.("allocating dead-end child");
  pmchild = new PMChild();
  if (pmchild) {
    pmchild.pid = 0;
    pmchild.child_slot = 0;
    pmchild.bkend_type = B_DEAD_END_BACKEND;
    pmchild.rw = null;
    pmchild.bgworker_notify = false;
    dlist_push_head(ActiveChildList, pmchild.elem);
  }
  return pmchild;
}

/**
 * Release a PMChild slot, after the child process has exited.
 *
 * Returns true if the child detached cleanly from shared memory, false
 * otherwise (see MarkPostmasterChildSlotUnassigned).
 */
export function ReleasePostmasterChildSlot(pmchild: PMChild): boolean {
  dlist_delete(pmchild.elem);
  if (pmchild.bkend_type === B_DEAD_END_BACKEND) {
    elog(13, $c, 257, 'ReleasePostmasterChildSlot')?.("releasing dead-end backend");
    pfree(pmchild);
    return true;
  } else {
    let pool: PMChildPool = null;
    elog(13, $c, 265, 'ReleasePostmasterChildSlot')?.("releasing pm child slot %d", pmchild.child_slot);
    // WAL senders start out as regular backends, and share the pool
    if (pmchild.bkend_type === B_WAL_SENDER) {
      pool = pmchild_pools[B_BACKEND];
    } else {
      pool = pmchild_pools[pmchild.bkend_type];
    }
    // sanity check that we return the entry to the right pool
    if (!(pmchild.child_slot >= pool.first_slotno && pmchild.child_slot < pool.first_slotno + pool.size)) {
      throw elog(21, $c, 277, 'ReleasePostmasterChildSlot')("pmchild freelist for backend type %d is corrupt", pmchild.bkend_type);
    }
    dlist_push_head(pool.freelist, pmchild.elem);
    return MarkPostmasterChildSlotUnassigned(pmchild.child_slot);
  }
}

/** Find the PMChild entry of a running child process by PID. */
export function FindPostmasterChildByPid(pid: number): PMChild {
  const iter = new dlist_iter();
  for (iter.end = ActiveChildList, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const bp: PMChild = containerOf(iter.cur, PMChild, 32);
    if (bp.pid === pid) {
      return bp;
    }
  }
  return null;
}
