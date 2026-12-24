import { NameData } from '../c.ts';
import { ConditionVariable } from '../storage/condition_variable.ts';
import { LWLock } from '../storage/lwlock.ts';
import { Mem, Ptr, View, allocator, asView, bare, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { Oid } from '../postgres_ext.ts';
import type { ProcNumber } from '../storage/procnumber.ts';
import type { slock_t } from '../storage/s_lock.ts';

export const RS_INVAL_MAX_CAUSES = 4;

/**
 * When the slot synchronization worker is running, or when
 * pg_sync_replication_slots is executed, slot synchronization may be
 * skipped. This enum defines the possible reasons for skipping slot
 * synchronization.
 */

export const SS_SKIP_NONE: number = 0;
export const SS_SKIP_WAL_NOT_FLUSHED: number = 1;
export const SS_SKIP_WAL_OR_ROWS_REMOVED: number = 2;
export const SS_SKIP_NO_CONSISTENT_SNAPSHOT: number = 3;
export const SS_SKIP_INVALID: number = 4;

/**
 * Behaviour of replication slots, upon release or crash.
 *
 * Slots marked as PERSISTENT are crash-safe and will not be dropped when
 * released. Slots marked as EPHEMERAL will be dropped when released or after
 * restarts.  Slots marked TEMPORARY will be dropped at the end of a session
 * or on error.
 *
 * EPHEMERAL is used as a not-quite-ready state when creating persistent
 * slots.  EPHEMERAL slots can be made PERSISTENT by calling
 * ReplicationSlotPersist().  For a slot that goes away at the end of a
 * session, TEMPORARY is the appropriate choice.
 */

export const RS_PERSISTENT: number = 0;
export const RS_EPHEMERAL: number = 1;
export const RS_TEMPORARY: number = 2;

/**
 * Slots can be invalidated, e.g. due to max_slot_wal_keep_size. If so, the
 * 'invalidated' field is set to a value other than _NONE.
 *
 * When adding a new invalidation cause here, the value must be powers of 2
 * (e.g., 1, 2, 4...) for proper bitwise operations. Also, remember to update
 * RS_INVAL_MAX_CAUSES below, and SlotInvalidationCauses in slot.c.
 */

export const RS_INVAL_NONE: number = 0;
export const RS_INVAL_WAL_REMOVED: number = 1;
export const RS_INVAL_HORIZON: number = 2;
export const RS_INVAL_WAL_LEVEL: number = 4;
export const RS_INVAL_IDLE_TIMEOUT: number = 8;
export type SlotSyncSkipReason = number;
export type ReplicationSlotPersistency = number;
export type ReplicationSlotInvalidationCause = number;

/** On-Disk data of a replication slot, preserved across restarts. */
export class ReplicationSlotPersistentData extends bare(NameData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get database(): Oid { return this.$m.getU32(this.$o + 64); }
  set database(v: Oid) { this.$m.setU32(this.$o + 64, v); }
  get persistency(): ReplicationSlotPersistency { return this.$m.getI32(this.$o + 68); }
  set persistency(v: ReplicationSlotPersistency) { this.$m.setI32(this.$o + 68, v); }
  get xmin(): TransactionId { return this.$m.getU32(this.$o + 72); }
  set xmin(v: TransactionId) { this.$m.setU32(this.$o + 72, v); }
  get catalog_xmin(): TransactionId { return this.$m.getU32(this.$o + 76); }
  set catalog_xmin(v: TransactionId) { this.$m.setU32(this.$o + 76, v); }
  get restart_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 80); }
  set restart_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 80, v); }
  get invalidated(): ReplicationSlotInvalidationCause { return this.$m.getI32(this.$o + 88); }
  set invalidated(v: ReplicationSlotInvalidationCause) { this.$m.setI32(this.$o + 88, v); }
  get confirmed_flush(): XLogRecPtr { return this.$m.getUn64(this.$o + 96); }
  set confirmed_flush(v: XLogRecPtr) { this.$m.setUn64(this.$o + 96, v); }
  get two_phase_at(): XLogRecPtr { return this.$m.getUn64(this.$o + 104); }
  set two_phase_at(v: XLogRecPtr) { this.$m.setUn64(this.$o + 104, v); }
  get two_phase(): boolean { return this.$m.getBool(this.$o + 112); }
  set two_phase(v: boolean) { this.$m.setBool(this.$o + 112, v); }
  get plugin(): NameData { return new NameData(this.$m, this.$o + 113); }
  set plugin(v: NameData) { this.plugin.$set(v); }
  get synced(): boolean { return this.$m.getBool(this.$o + 177); }
  set synced(v: boolean) { this.$m.setBool(this.$o + 177, v); }
  get failover(): boolean { return this.$m.getBool(this.$o + 178); }
  set failover(v: boolean) { this.$m.setBool(this.$o + 178, v); }
  static of(p: any): ReplicationSlotPersistentData { return p === null || p.constructor === ReplicationSlotPersistentData ? p : p.$m !== undefined ? new ReplicationSlotPersistentData(p.$m, p.$o) : asView(ReplicationSlotPersistentData, p); }
  static at(p: Ptr, i: number): ReplicationSlotPersistentData { return new ReplicationSlotPersistentData(p.$m, p.$o + i * 184); }
  static from(p: Ptr, n: number): ReplicationSlotPersistentData { return new ReplicationSlotPersistentData(p.$m, p.$o + n); }
  static alloc(n: number = 184): ReplicationSlotPersistentData { const o = reserve(n); return new ReplicationSlotPersistentData(reserved, o); }
  static palloc(n: number = 184): ReplicationSlotPersistentData { const o = allocator.take(allocator.current(), n); return new ReplicationSlotPersistentData(reserved, o); }
  static $size = 184;
}

/**
 * Shared memory state of a single replication slot.
 *
 * The in-memory data of replication slots follows a locking model based
 * on two linked concepts:
 * - A replication slot's in_use flag is switched when added or discarded using
 * the LWLock ReplicationSlotControlLock, which needs to be hold in exclusive
 * mode when updating the flag by the backend owning the slot and doing the
 * operation, while readers (concurrent backends not owning the slot) need
 * to hold it in shared mode when looking at replication slot data.
 * - Individual fields are protected by mutex where only the backend owning
 * the slot is authorized to update the fields from its own slot.  The
 * backend owning the slot does not need to take this lock when reading its
 * own fields, while concurrent backends not owning this slot should take the
 * lock when reading this slot's data.
 */
export class ReplicationSlot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  get in_use(): boolean { return this.$m.getBool(this.$o + 4); }
  set in_use(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get active_proc(): ProcNumber { return this.$m.getI32(this.$o + 8); }
  set active_proc(v: ProcNumber) { this.$m.setI32(this.$o + 8, v); }
  get just_dirtied(): boolean { return this.$m.getBool(this.$o + 12); }
  set just_dirtied(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  get dirty(): boolean { return this.$m.getBool(this.$o + 13); }
  set dirty(v: boolean) { this.$m.setBool(this.$o + 13, v); }
  get effective_xmin(): TransactionId { return this.$m.getU32(this.$o + 16); }
  set effective_xmin(v: TransactionId) { this.$m.setU32(this.$o + 16, v); }
  get effective_catalog_xmin(): TransactionId { return this.$m.getU32(this.$o + 20); }
  set effective_catalog_xmin(v: TransactionId) { this.$m.setU32(this.$o + 20, v); }
  get data(): ReplicationSlotPersistentData { return new ReplicationSlotPersistentData(this.$m, this.$o + 24); }
  set data(v: ReplicationSlotPersistentData) { this.data.$set(v); }
  get io_in_progress_lock(): LWLock { return new LWLock(this.$m, this.$o + 208); }
  set io_in_progress_lock(v: LWLock) { this.io_in_progress_lock.$set(v); }
  get active_cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 224); }
  set active_cv(v: ConditionVariable) { this.active_cv.$set(v); }
  get candidate_catalog_xmin(): TransactionId { return this.$m.getU32(this.$o + 236); }
  set candidate_catalog_xmin(v: TransactionId) { this.$m.setU32(this.$o + 236, v); }
  get candidate_xmin_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 240); }
  set candidate_xmin_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 240, v); }
  get candidate_restart_valid(): XLogRecPtr { return this.$m.getUn64(this.$o + 248); }
  set candidate_restart_valid(v: XLogRecPtr) { this.$m.setUn64(this.$o + 248, v); }
  get candidate_restart_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 256); }
  set candidate_restart_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 256, v); }
  get last_saved_confirmed_flush(): XLogRecPtr { return this.$m.getUn64(this.$o + 264); }
  set last_saved_confirmed_flush(v: XLogRecPtr) { this.$m.setUn64(this.$o + 264, v); }
  get inactive_since(): TimestampTz { return this.$m.getI64(this.$o + 272); }
  set inactive_since(v: TimestampTz) { this.$m.setI64(this.$o + 272, v); }
  get last_saved_restart_lsn(): XLogRecPtr { return this.$m.getUn64(this.$o + 280); }
  set last_saved_restart_lsn(v: XLogRecPtr) { this.$m.setUn64(this.$o + 280, v); }
  get slotsync_skip_reason(): SlotSyncSkipReason { return this.$m.getI32(this.$o + 288); }
  set slotsync_skip_reason(v: SlotSyncSkipReason) { this.$m.setI32(this.$o + 288, v); }
  static of(p: any): ReplicationSlot { return p === null || p.constructor === ReplicationSlot ? p : p.$m !== undefined ? new ReplicationSlot(p.$m, p.$o) : asView(ReplicationSlot, p); }
  static at(p: Ptr, i: number): ReplicationSlot { return new ReplicationSlot(p.$m, p.$o + i * 296); }
  static from(p: Ptr, n: number): ReplicationSlot { return new ReplicationSlot(p.$m, p.$o + n); }
  static alloc(n: number = 296): ReplicationSlot { const o = reserve(n); return new ReplicationSlot(reserved, o); }
  static palloc(n: number = 296): ReplicationSlot { const o = allocator.take(allocator.current(), n); return new ReplicationSlot(reserved, o); }
  static $size = 296;
}

/** Shared memory control area for all of replication slots. */
export class ReplicationSlotCtlData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get replication_slots(): ReplicationSlot { return new ReplicationSlot(this.$m, this.$o); }
  set replication_slots(v: ReplicationSlot) { setArr(this.replication_slots, v, 1); }
  static of(p: any): ReplicationSlotCtlData { return p === null || p.constructor === ReplicationSlotCtlData ? p : p.$m !== undefined ? new ReplicationSlotCtlData(p.$m, p.$o) : asView(ReplicationSlotCtlData, p); }
  static at(p: Ptr, i: number): ReplicationSlotCtlData { return new ReplicationSlotCtlData(p.$m, p.$o + i * 296); }
  static from(p: Ptr, n: number): ReplicationSlotCtlData { return new ReplicationSlotCtlData(p.$m, p.$o + n); }
  static alloc(n: number = 296): ReplicationSlotCtlData { const o = reserve(n); return new ReplicationSlotCtlData(reserved, o); }
  static palloc(n: number = 296): ReplicationSlotCtlData { const o = allocator.take(allocator.current(), n); return new ReplicationSlotCtlData(reserved, o); }
  static $size = 296;
}
