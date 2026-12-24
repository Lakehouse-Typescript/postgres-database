// pgstat_replslot.c
//   Implementation of replication slot statistics.
//
// This file contains the implementation of replication slot statistics. It is kept
// separate from pgstat.c to enforce the line between the statistics access /
// storage implementation and the details about individual types of
// statistics.
//
// Replication slot stats work a bit different than other variable-numbered
// stats. Slots do not have oids (so they can be created on physical
// replicas). Use the slot index as object id while running. However, the slot
// index can change when restarting. That is addressed by using the name when
// (de-)serializing. After a restart it is possible for slots to have been
// dropped while shut down, which is addressed by not restoring stats for
// slots that cannot be found by name when starting up.
//
// Copyright (c) 2001-2026, PostgreSQL Global Development Group
//
// IDENTIFICATION
//   src/backend/utils/activity/pgstat_replslot.c
import { ReplicationSlotIndex, ReplicationSlotName, SearchNamedReplicationSlot } from '../../replication/slot.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { pgstat_fetch_entry, pgstat_reset } from './pgstat.ts';
import { pgstat_drop_entry, pgstat_get_entry_ref, pgstat_get_entry_ref_locked, pgstat_request_entry_refs_gc, pgstat_unlock_entry } from './pgstat_shmem.ts';
import { GetCurrentTimestamp } from '../adt/timestamp.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { PgStat_StatReplSlotEntry } from '../../../include/pgstat.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { LWLockPadded, LW_SHARED } from '../../../include/storage/lwlock.ts';
import { PgStatShared_ReplSlot } from '../../../include/utils/pgstat_internal.ts';
import { PGSTAT_KIND_REPLSLOT } from '../../../include/utils/pgstat_kind.ts';
import { Ptr, memset } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import type { NameData } from '../../../include/c.ts';
import type { TimestampTz } from '../../../include/datatype/timestamp.ts';
import type { ReplicationSlot } from '../../../include/replication/slot.ts';
import type { PgStatShared_Common, PgStat_EntryRef, PgStat_HashKey } from '../../../include/utils/pgstat_internal.ts';

/** For error reports. */
const $c = 'pgstat_replslot.c';

/**
 * Reset counters for a single replication slot.
 *
 * Permission checking for this function is managed through the normal
 * GRANT system.
 */
export function pgstat_reset_replslot(name: Ptr): void {
  let slot: ReplicationSlot = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  // Check if the slot exists with the given name.
  slot = SearchNamedReplicationSlot(name, false);
  if (slot === null) {
    throw ereport(21, $c, 53, 'pgstat_reset_replslot')(errcode(50856066), errmsg("replication slot \"%s\" does not exist", name));
  }
  // Reset stats if it is a logical slot. Nothing to do for physical slots
  // as we collect stats only for logical slots.
  if (slot.$m.getU32(slot.$o + 88 /* data.database */) !== 0) {
    pgstat_reset(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(ReplicationSlotIndex(slot))));
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
}

/**
 * Report replication slot statistics.
 *
 * We can rely on the stats for the slot to exist and to belong to this
 * slot. We can only get here if pgstat_create_replslot() or
 * pgstat_acquire_replslot() have already been called.
 */
export function pgstat_report_replslot(slot: ReplicationSlot, repSlotStat: PgStat_StatReplSlotEntry): void {
  let entry_ref: PgStat_EntryRef = null;
  let shstatent: PgStatShared_ReplSlot = null;
  let statent: PgStat_StatReplSlotEntry = null;
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(ReplicationSlotIndex(slot))), false);
  shstatent = PgStatShared_ReplSlot.of(entry_ref.shared_stats);
  statent = shstatent.stats;
  // Update the replication slot statistics
  statent.spill_txns += repSlotStat.spill_txns;
  statent.spill_count += repSlotStat.spill_count;
  statent.spill_bytes += repSlotStat.spill_bytes;
  statent.stream_txns += repSlotStat.stream_txns;
  statent.stream_count += repSlotStat.stream_count;
  statent.stream_bytes += repSlotStat.stream_bytes;
  statent.mem_exceeded_count += repSlotStat.mem_exceeded_count;
  statent.total_txns += repSlotStat.total_txns;
  statent.total_bytes += repSlotStat.total_bytes;
  pgstat_unlock_entry(entry_ref);
}

/**
 * Report replication slot sync skip statistics.
 *
 * Similar to pgstat_report_replslot(), we can rely on the stats for the
 * slot to exist and to belong to this slot.
 */
export function pgstat_report_replslotsync(slot: ReplicationSlot): void {
  let entry_ref: PgStat_EntryRef = null;
  let shstatent: PgStatShared_ReplSlot = null;
  let statent: PgStat_StatReplSlotEntry = null;
  // Slot sync stats are valid only for synced logical slots on standby.
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(ReplicationSlotIndex(slot))), false);
  shstatent = PgStatShared_ReplSlot.of(entry_ref.shared_stats);
  statent = shstatent.stats;
  statent.slotsync_skip_count += 1;
  statent.slotsync_last_skip = GetCurrentTimestamp();
  pgstat_unlock_entry(entry_ref);
}

/**
 * Report replication slot creation.
 *
 * NB: This gets called with ReplicationSlotAllocationLock already held, be
 * careful about calling back into slot.c.
 */
export function pgstat_create_replslot(slot: ReplicationSlot): void {
  let entry_ref: PgStat_EntryRef = null;
  let shstatent: PgStatShared_ReplSlot = null;
  entry_ref = pgstat_get_entry_ref_locked(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(ReplicationSlotIndex(slot))), false);
  shstatent = PgStatShared_ReplSlot.of(entry_ref.shared_stats);
  // NB: need to accept that there might be stats from an older slot, e.g.
  // if we previously crashed after dropping a slot.
  memset(shstatent.stats, 0, PgStat_StatReplSlotEntry.$size);
  pgstat_unlock_entry(entry_ref);
}

/**
 * Report replication slot has been acquired.
 *
 * This guarantees that a stats entry exists during later
 * pgstat_report_replslot() or pgstat_report_replslotsync() calls.
 *
 * If we previously crashed, no stats data exists. But if we did not crash,
 * the stats do belong to this slot:
 * - the stats cannot belong to a dropped slot, pgstat_drop_replslot() would
 *   have been called
 * - if the slot was removed while shut down,
 *   pgstat_replslot_from_serialized_name_cb() returning false would have
 *   caused the stats to be dropped
 */
export function pgstat_acquire_replslot(slot: ReplicationSlot): void {
  pgstat_get_entry_ref(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(ReplicationSlotIndex(slot))), true, null);
}

/** Report replication slot drop. */
export function pgstat_drop_replslot(slot: ReplicationSlot): void {
  if (!pgstat_drop_entry(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(ReplicationSlotIndex(slot))), false)) {
    pgstat_request_entry_refs_gc();
  }
}

/**
 * Support function for the SQL-callable pgstat* functions. Returns
 * a pointer to the replication slot statistics struct.
 */
export function pgstat_fetch_replslot(slotname: NameData): PgStat_StatReplSlotEntry {
  let idx: number = 0;
  let slotentry: PgStat_StatReplSlotEntry = null;
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 37).lock, LW_SHARED);
  idx = get_replslot_index(slotname.data, false);
  if (idx !== -1) {
    slotentry = PgStat_StatReplSlotEntry.of(pgstat_fetch_entry(PGSTAT_KIND_REPLSLOT, InvalidOid, BigInt.asUintN(64, BigInt(idx)), null));
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 37).lock);
  return slotentry;
}

export function pgstat_replslot_to_serialized_name_cb(key: PgStat_HashKey, header: PgStatShared_Common, name: NameData): void {
  // This is only called late during shutdown. The set of existing slots
  // isn't allowed to change at this point, we can assume that a slot exists
  // at the offset.
  if (!ReplicationSlotName(Number(BigInt.asIntN(32, key.objid)), name)) {
    throw elog(21, $c, 228, 'pgstat_replslot_to_serialized_name_cb')("could not find name for replication slot index %lu", key.objid);
  }
}

export function pgstat_replslot_from_serialized_name_cb(name: NameData, key: PgStat_HashKey): boolean {
  const idx: number = get_replslot_index(name.data, true);
  // slot might have been deleted
  if (idx === -1) {
    return false;
  }
  key.kind = PGSTAT_KIND_REPLSLOT;
  key.dboid = InvalidOid;
  key.objid = BigInt.asUintN(64, BigInt(idx));
  return true;
}

export function pgstat_replslot_reset_timestamp_cb(header: PgStatShared_Common, ts: TimestampTz): void {
  PgStatShared_ReplSlot.of(header).stats.stat_reset_timestamp = ts;
}

export function get_replslot_index(name: Ptr, need_lock: boolean): number {
  let slot: ReplicationSlot = null;
  slot = SearchNamedReplicationSlot(name, need_lock);
  if (slot === null) {
    return -1;
  }
  return ReplicationSlotIndex(slot);
}
