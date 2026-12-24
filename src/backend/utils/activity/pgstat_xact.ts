// pgstat_xact.c
//   Transactional integration for the cumulative statistics system.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_xact.c
import { GetCurrentTransactionNestLevel } from '../../access/transam/xact.ts';
import { pgstat_clear_snapshot, pgstat_get_kind_info, pgstat_reset } from './pgstat.ts';
import { AtEOXact_PgStat_Database } from './pgstat_database.ts';
import { AtEOSubXact_PgStat_Relations, AtEOXact_PgStat_Relations, AtPrepare_PgStat_Relations, PostPrepare_PgStat_Relations } from './pgstat_relation.ts';
import { pgstat_drop_entry, pgstat_get_entry_ref, pgstat_request_entry_refs_gc } from './pgstat_shmem.ts';
import { errmsg } from '../error/elog.ts';
import { TopTransactionContext } from '../mmgr/mcxt.ts';
import { xl_xact_stats_item } from '../../../include/access/xact.ts';
import { dlist_iter, dlist_mutable_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from, dclist_init, dclist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { PgStat_SubXactStatus } from '../../../include/utils/pgstat_internal.ts';
import { Arr, Layout, Struct, containerOf, elemAt, memset, owned, samePtr, setPlain } from '../../../runtime/c.ts';
import { ereport } from '../../../runtime/error.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { Oid } from '../../../include/postgres_ext.ts';

export class PgStat_PendingDroppedStatsItem extends Struct {
  item: xl_xact_stats_item = xl_xact_stats_item.alloc();
  is_create: boolean = false;
  node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.item.$set(s.item); this.is_create = s.is_create; this.node.$set(s.node); }
  $clear(): void { memset(this.item, 0, xl_xact_stats_item.$size); this.is_create = false; this.node.$zero(); }
  static at(p: PgStat_PendingDroppedStatsItem, i: number): PgStat_PendingDroppedStatsItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["item", 0, "mem", 0, () => xl_xact_stats_item], ["is_create", 16, "bool", 0], ["node", 24, "obj", 0, () => dlist_node]];
}

/** For error reports. */
const $c = 'pgstat_xact.c';

export let pgStatXactStack: PgStat_SubXactStatus = null;
export function set_pgStatXactStack(v: PgStat_SubXactStatus): PgStat_SubXactStatus { return (pgStatXactStack = v); }

/** Called from access/transam/xact.c at top-level transaction commit/abort. */
export function AtEOXact_PgStat(isCommit: boolean, parallel: boolean): void {
  let xact_state: PgStat_SubXactStatus = null;
  AtEOXact_PgStat_Database(isCommit, parallel);
  // handle transactional stats information
  xact_state = pgStatXactStack;
  if (xact_state !== null) {
    AtEOXact_PgStat_Relations(xact_state, isCommit);
    AtEOXact_PgStat_DroppedStats(xact_state, isCommit);
  }
  pgStatXactStack = null;
  // Make sure any stats snapshot is thrown away
  pgstat_clear_snapshot();
}

/**
 * When committing, drop stats for objects dropped in the transaction. When
 * aborting, drop stats for objects created in the transaction.
 */
export function AtEOXact_PgStat_DroppedStats(xact_state: PgStat_SubXactStatus, isCommit: boolean): void {
  let not_freed_count: number = 0;
  if (dclist_count(xact_state.pending_drops) === 0) {
    return;
  }
  const iter = new dlist_mutable_iter();
  for (iter.end = xact_state.pending_drops, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const pending: PgStat_PendingDroppedStatsItem = containerOf(iter.cur, PgStat_PendingDroppedStatsItem, 24);
    const it: xl_xact_stats_item = pending.item;
    const objid: bigint = BigInt.asUintN(64, BigInt(it.objid_hi) << 32n) | BigInt(it.objid_lo);
    if (isCommit && !pending.is_create) {
      // Transaction that dropped an object committed. Drop the stats
      // too.
      if (!pgstat_drop_entry(it.kind >>> 0, it.dboid, objid, true)) {
        not_freed_count++;
      }
    } else if (!isCommit && pending.is_create) {
      // Transaction that created an object aborted. Drop the stats
      // associated with the object.
      if (!pgstat_drop_entry(it.kind >>> 0, it.dboid, objid, true)) {
        not_freed_count++;
      }
    }
    dclist_delete_from(xact_state.pending_drops, pending.node);
    pfree(pending);
  }
  if (not_freed_count > 0) {
    pgstat_request_entry_refs_gc();
  }
}

/** Called from access/transam/xact.c at subtransaction commit/abort. */
export function AtEOSubXact_PgStat(isCommit: boolean, nestDepth: number): void {
  let xact_state: PgStat_SubXactStatus = null;
  // merge the sub-transaction's transactional stats into the parent
  xact_state = pgStatXactStack;
  if (xact_state !== null && xact_state.nest_level >= nestDepth) {
    // delink xact_state from stack immediately to simplify reuse case
    pgStatXactStack = xact_state.prev;
    AtEOSubXact_PgStat_Relations(xact_state, isCommit, nestDepth);
    AtEOSubXact_PgStat_DroppedStats(xact_state, isCommit, nestDepth);
    pfree(xact_state);
  }
}

/** Like AtEOXact_PgStat_DroppedStats(), but for subtransactions. */
export function AtEOSubXact_PgStat_DroppedStats(xact_state: PgStat_SubXactStatus, isCommit: boolean, nestDepth: number): void {
  let parent_xact_state: PgStat_SubXactStatus = null;
  let not_freed_count: number = 0;
  if (dclist_count(xact_state.pending_drops) === 0) {
    return;
  }
  parent_xact_state = pgstat_get_xact_stack_level(nestDepth - 1);
  const iter = new dlist_mutable_iter();
  for (iter.end = xact_state.pending_drops, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const pending: PgStat_PendingDroppedStatsItem = containerOf(iter.cur, PgStat_PendingDroppedStatsItem, 24);
    const it: xl_xact_stats_item = pending.item;
    const objid: bigint = BigInt.asUintN(64, BigInt(it.objid_hi) << 32n) | BigInt(it.objid_lo);
    dclist_delete_from(xact_state.pending_drops, pending.node);
    if (!isCommit && pending.is_create) {
      // Subtransaction creating a new stats object aborted. Drop the
      // stats object.
      if (!pgstat_drop_entry(it.kind >>> 0, it.dboid, objid, true)) {
        not_freed_count++;
      }
      pfree(pending);
    } else if (isCommit) {
      // Subtransaction dropping a stats object committed. Can't yet
      // remove the stats object, the surrounding transaction might
      // still abort. Pass it on to the parent.
      dclist_push_tail(parent_xact_state.pending_drops, pending.node);
    } else {
      pfree(pending);
    }
  }
  if (not_freed_count > 0) {
    pgstat_request_entry_refs_gc();
  }
}

/** Save the transactional stats state at 2PC transaction prepare. */
export function AtPrepare_PgStat(): void {
  let xact_state: PgStat_SubXactStatus = null;
  xact_state = pgStatXactStack;
  if (xact_state !== null) {
    AtPrepare_PgStat_Relations(xact_state);
  }
}

/**
 * Clean up after successful PREPARE.
 *
 * Note: AtEOXact_PgStat is not called during PREPARE.
 */
export function PostPrepare_PgStat(): void {
  let xact_state: PgStat_SubXactStatus = null;
  // We don't bother to free any of the transactional state, since it's all
  // in TopTransactionContext and will go away anyway.
  xact_state = pgStatXactStack;
  if (xact_state !== null) {
    PostPrepare_PgStat_Relations(xact_state);
  }
  pgStatXactStack = null;
  // Make sure any stats snapshot is thrown away
  pgstat_clear_snapshot();
}

/**
 * Ensure (sub)transaction stack entry for the given nest_level exists, adding
 * it if needed.
 */
export function pgstat_get_xact_stack_level(nest_level: number): PgStat_SubXactStatus {
  let xact_state: PgStat_SubXactStatus = null;
  xact_state = pgStatXactStack;
  if (xact_state === null || xact_state.nest_level !== nest_level) {
    xact_state = new PgStat_SubXactStatus();
    dclist_init(xact_state.pending_drops);
    xact_state.nest_level = nest_level;
    xact_state.prev = pgStatXactStack;
    xact_state.first = null;
    pgStatXactStack = xact_state;
  }
  return xact_state;
}

/**
 * Get stat items that need to be dropped at commit / abort.
 *
 * When committing, stats for objects that have been dropped in the
 * transaction are returned. When aborting, stats for newly created objects are
 * returned.
 *
 * Used by COMMIT / ABORT and 2PC PREPARE processing when building their
 * respective WAL records, to ensure stats are dropped in case of a crash / on
 * standbys.
 *
 * The list of items is allocated in CurrentMemoryContext and must be freed by
 * the caller (directly or via memory context reset).
 */
export function pgstat_get_transactional_drops(isCommit: boolean, items: Arr<xl_xact_stats_item>): number {
  const xact_state: PgStat_SubXactStatus = pgStatXactStack;
  let nitems: number = 0;
  if (xact_state === null) {
    return 0;
  }
  // We expect to be called for subtransaction abort (which logs a WAL
  // record), but not for subtransaction commit (which doesn't).
  items[0] = xl_xact_stats_item.palloc(dclist_count(xact_state.pending_drops) * xl_xact_stats_item.$size);
  const iter = new dlist_iter();
  for (iter.end = xact_state.pending_drops, iter.cur = iter.end.next ? iter.end.next : iter.end; !samePtr(iter.cur, iter.end); iter.cur = iter.cur.next) {
    const pending: PgStat_PendingDroppedStatsItem = containerOf(iter.cur, PgStat_PendingDroppedStatsItem, 24);
    if (isCommit && pending.is_create) {
      continue;
    }
    if (!isCommit && !pending.is_create) {
      continue;
    }
    setPlain(xl_xact_stats_item.at(items[0], nitems++), pending.item, 16);
  }
  return nitems;
}

/**
 * Execute scheduled drops post-commit. Called from xact_redo_commit() /
 * xact_redo_abort() during recovery, and from FinishPreparedTransaction()
 * during normal 2PC COMMIT/ABORT PREPARED processing.
 */
export function pgstat_execute_transactional_drops(ndrops: number, items: xl_xact_stats_item, is_redo: boolean): void {
  let not_freed_count: number = 0;
  if (ndrops === 0) {
    return;
  }
  for (let i: number = 0; i < ndrops; i++) {
    const it: xl_xact_stats_item = xl_xact_stats_item.at(items, i);
    const objid: bigint = BigInt.asUintN(64, BigInt(it.objid_hi) << 32n) | BigInt(it.objid_lo);
    if (!pgstat_drop_entry(it.kind >>> 0, it.dboid, objid, true)) {
      not_freed_count++;
    }
  }
  if (not_freed_count > 0) {
    pgstat_request_entry_refs_gc();
  }
}

export function create_drop_transactional_internal(kind: number, dboid: Oid, objid: bigint, is_create: boolean): void {
  const nest_level: number = GetCurrentTransactionNestLevel();
  let xact_state: PgStat_SubXactStatus = null;
  const drop: PgStat_PendingDroppedStatsItem = new PgStat_PendingDroppedStatsItem();
  xact_state = pgstat_get_xact_stack_level(nest_level);
  drop.is_create = is_create;
  drop.item.kind = kind | 0;
  drop.item.dboid = dboid;
  drop.item.objid_lo = Number(BigInt.asUintN(32, objid));
  drop.item.objid_hi = Number(BigInt.asUintN(32, objid >> 32n));
  dclist_push_tail(xact_state.pending_drops, drop.node);
}

/**
 * Create a stats entry for a newly created database object in a transactional
 * manner.
 *
 * I.e. if the current (sub-)transaction aborts, the stats entry will also be
 * dropped.
 */
export function pgstat_create_transactional(kind: number, dboid: Oid, objid: bigint): void {
  if (pgstat_get_entry_ref(kind, dboid, objid, false, null)) {
    ereport(19, $c, 365, 'pgstat_create_transactional')?.(errmsg("resetting existing statistics for kind %s, db=%u, oid=%lu", pgstat_get_kind_info(kind).name, dboid, objid));
    pgstat_reset(kind, dboid, objid);
  }
  create_drop_transactional_internal(kind, dboid, objid, true); // create
}

/**
 * Drop a stats entry for a just dropped database object in a transactional
 * manner.
 *
 * I.e. if the current (sub-)transaction aborts, the stats entry will stay
 * alive.
 */
export function pgstat_drop_transactional(kind: number, dboid: Oid, objid: bigint): void {
  create_drop_transactional_internal(kind, dboid, objid, false); // create
}
