import { dclist_head, dlist_node } from '../lib/ilist.ts';
import { PgStat_ArchiverStats, PgStat_Backend, PgStat_BgWriterStats, PgStat_CheckpointerStats, PgStat_IO, PgStat_Lock, PgStat_SLRUStats, PgStat_StatDBEntry, PgStat_StatFuncEntry, PgStat_StatReplSlotEntry, PgStat_StatSubEntry, PgStat_StatTabEntry, PgStat_WalStats } from '../pgstat.ts';
import { pg_atomic_uint32, pg_atomic_uint64 } from '../port/atomics.ts';
import { LWLock } from '../storage/lwlock.ts';
import { Arr, Layout, Mem, Ptr, Struct, View, allocator, arrIn, asView, bare, elemAt, fieldBox, getPtr, memset, newArray, owned, reserve, reserved, setArr, setPtr, zeroArr } from '../../runtime/c.ts';
import type { dshash_table } from '../../backend/lib/dshash.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';
import type { NameData } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { dshash_table_handle } from '../lib/dshash.ts';
import type { pgstat_snapshot_hash } from '../lib/generated_types.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { PgStat_FetchConsistency, PgStat_TableXactStatus } from '../pgstat.ts';
import type { Oid } from '../postgres_ext.ts';
import type { dsa_pointer } from './dsa.ts';
import type { FILE } from '../../runtime/stdio.ts';

export const PGSTAT_BACKEND_FLUSH_IO = 1;
export const PGSTAT_BACKEND_FLUSH_WAL = 2;
export const PGSTAT_BACKEND_FLUSH_ALL = 3;
export const SLRU_NUM_ELEMENTS = 8;

/**
 * Tracks if the stats file is being read, written or discarded, used in
 * combination with the finish callback.
 *
 * These states allow plugins that create auxiliary data files to determine
 * the current operation and perform any necessary file cleanup.
 */

export const STATS_WRITE: number = 0;
export const STATS_READ: number = 1;
export const STATS_DISCARD: number = 2;
export type PgStat_StatsFileOp = number;

/**
 * Struct for shared statistics hash entry key.
 *
 * NB: We assume that this struct contains no padding.  Also, 8 bytes
 * allocated for the object ID are good enough to ensure the uniqueness
 * of the hash key, hence the addition of new fields is not recommended.
 */
export class PgStat_HashKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** statistics entry kind */
  get kind(): number { return this.$m.getU32(this.$o); }
  set kind(v: number) { this.$m.setU32(this.$o, v); }
  /** database ID. InvalidOid for shared objects. */
  get dboid(): Oid { return this.$m.getU32(this.$o + 4); }
  set dboid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get objid(): bigint { return this.$m.getU64(this.$o + 8); }
  set objid(v: bigint) { this.$m.setU64(this.$o + 8, v); }
  static of(p: any): PgStat_HashKey { return p === null || p.constructor === PgStat_HashKey ? p : p.$m !== undefined ? new PgStat_HashKey(p.$m, p.$o) : asView(PgStat_HashKey, p); }
  static at(p: Ptr, i: number): PgStat_HashKey { return new PgStat_HashKey(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): PgStat_HashKey { return new PgStat_HashKey(p.$m, p.$o + n); }
  static alloc(n: number = 16): PgStat_HashKey { const o = reserve(n); return new PgStat_HashKey(reserved, o); }
  static palloc(n: number = 16): PgStat_HashKey { const o = allocator.take(allocator.current(), n); return new PgStat_HashKey(reserved, o); }
  static $size = 16;
}

/**
 * Shared statistics hash entry. Doesn't itself contain any stats, but points
 * to them (with ->body). That allows the stats entries themselves to be of
 * variable size.
 */
export class PgStatShared_HashEntry extends bare(PgStat_HashKey) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get dropped(): boolean { return this.$m.getBool(this.$o + 16); }
  set dropped(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get refcount(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 20); }
  set refcount(v: pg_atomic_uint32) { this.refcount.$set(v); }
  get generation(): pg_atomic_uint32 { return new pg_atomic_uint32(this.$m, this.$o + 24); }
  set generation(v: pg_atomic_uint32) { this.generation.$set(v); }
  get body(): dsa_pointer { return this.$m.getU32(this.$o + 28); }
  set body(v: dsa_pointer) { this.$m.setU32(this.$o + 28, v); }
  static of(p: any): PgStatShared_HashEntry { return p === null || p.constructor === PgStatShared_HashEntry ? p : p.$m !== undefined ? new PgStatShared_HashEntry(p.$m, p.$o) : asView(PgStatShared_HashEntry, p); }
  static at(p: Ptr, i: number): PgStatShared_HashEntry { return new PgStatShared_HashEntry(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): PgStatShared_HashEntry { return new PgStatShared_HashEntry(p.$m, p.$o + n); }
  static alloc(n: number = 32): PgStatShared_HashEntry { const o = reserve(n); return new PgStatShared_HashEntry(reserved, o); }
  static palloc(n: number = 32): PgStatShared_HashEntry { const o = allocator.take(allocator.current(), n); return new PgStatShared_HashEntry(reserved, o); }
  static $size = 32;
}

/** Common header struct for PgStatShared_*. */
export class PgStatShared_Common extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** just a validity cross-check */
  get magic(): number { return this.$m.getU32(this.$o); }
  set magic(v: number) { this.$m.setU32(this.$o, v); }
  get lock(): LWLock { return new LWLock(this.$m, this.$o + 4); }
  set lock(v: LWLock) { this.lock.$set(v); }
  static of(p: any): PgStatShared_Common { return p === null || p.constructor === PgStatShared_Common ? p : p.$m !== undefined ? new PgStatShared_Common(p.$m, p.$o) : asView(PgStatShared_Common, p); }
  static at(p: Ptr, i: number): PgStatShared_Common { return new PgStatShared_Common(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): PgStatShared_Common { return new PgStatShared_Common(p.$m, p.$o + n); }
  static alloc(n: number = 20): PgStatShared_Common { const o = reserve(n); return new PgStatShared_Common(reserved, o); }
  static palloc(n: number = 20): PgStatShared_Common { const o = allocator.take(allocator.current(), n); return new PgStatShared_Common(reserved, o); }
  static $size = 20;
}

/**
 * A backend local reference to a shared stats entry. As long as at least one
 * such reference exists, the shared stats entry will not be released.
 *
 * If there are pending stats update to the shared stats, these are stored in
 * ->pending.
 */
export class PgStat_EntryRef extends Struct {
  shared_entry: PgStatShared_HashEntry = null;
  shared_stats: PgStatShared_Common = null;
  generation: number = 0;
  pending: any = null;
  /** membership in pgStatPending list */
  pending_node: dlist_node = owned(new dlist_node(), this);
  $copy(s: any): void { this.shared_entry = s.shared_entry; this.shared_stats = s.shared_stats; this.generation = s.generation; this.pending = s.pending; this.pending_node.$set(s.pending_node); }
  $clear(): void { this.shared_entry = null; this.shared_stats = null; this.generation = 0; this.pending = null; this.pending_node.$zero(); }
  static at(p: PgStat_EntryRef, i: number): PgStat_EntryRef { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["shared_entry", 0, "ptr", 0], ["shared_stats", 8, "ptr", 0], ["generation", 16, "u32", 0], ["pending", 24, "ptr", 0], ["pending_node", 32, "obj", 0, () => dlist_node]];
}

/**
 * Some stats changes are transactional. To maintain those, a stack of
 * PgStat_SubXactStatus entries is maintained, which contain data pertaining
 * to the current transaction and its active subtransactions.
 */
export class PgStat_SubXactStatus extends Struct {
  /** subtransaction nest level */
  nest_level: number = 0;
  /** higher-level subxact if any */
  prev: PgStat_SubXactStatus = null;
  pending_drops: dclist_head = new dclist_head();
  /** head of list for this subxact */
  first: PgStat_TableXactStatus = null;
  $copy(s: any): void { this.nest_level = s.nest_level; this.prev = s.prev; this.pending_drops.$set(s.pending_drops); this.first = s.first; }
  $clear(): void { this.nest_level = 0; this.prev = null; this.pending_drops.$zero(); this.first = null; }
  static at(p: PgStat_SubXactStatus, i: number): PgStat_SubXactStatus { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["nest_level", 0, "i32", 0], ["prev", 8, "ptr", 0], ["pending_drops", 16, "obj", 0, () => dclist_head], ["first", 40, "ptr", 0]];
}

/** Metadata for a specific kind of statistics. */
export class PgStat_KindInfo extends Struct {
  fixed_amount: boolean = false;
  accessed_across_databases: boolean = false;
  write_to_file: boolean = false;
  track_entry_count: boolean = false;
  shared_size: number = 0;
  snapshot_ctl_off: number = 0;
  shared_ctl_off: number = 0;
  shared_data_off: number = 0;
  shared_data_len: number = 0;
  pending_size: number = 0;
  init_backend_cb: () => void = null;
  flush_pending_cb: (a0: PgStat_EntryRef, a1: boolean) => boolean = null;
  delete_pending_cb: (a0: PgStat_EntryRef) => void = null;
  reset_timestamp_cb: (a0: PgStatShared_Common, a1: TimestampTz) => void = null;
  to_serialized_name: (a0: PgStat_HashKey, a1: PgStatShared_Common, a2: NameData) => void = null;
  from_serialized_name: (a0: NameData, a1: PgStat_HashKey) => boolean = null;
  to_serialized_data: (a0: PgStat_HashKey, a1: PgStatShared_Common, a2: FILE) => boolean = null;
  from_serialized_data: (a0: PgStat_HashKey, a1: PgStatShared_Common, a2: FILE) => boolean = null;
  finish: (a0: PgStat_StatsFileOp) => void = null;
  init_shmem_cb: (a0: any) => void = null;
  flush_static_cb: (a0: boolean) => boolean = null;
  reset_all_cb: (a0: TimestampTz) => void = null;
  snapshot_cb: () => void = null;
  name: Ptr = null;
  $copy(s: any): void { this.fixed_amount = s.fixed_amount; this.accessed_across_databases = s.accessed_across_databases; this.write_to_file = s.write_to_file; this.track_entry_count = s.track_entry_count; this.shared_size = s.shared_size; this.snapshot_ctl_off = s.snapshot_ctl_off; this.shared_ctl_off = s.shared_ctl_off; this.shared_data_off = s.shared_data_off; this.shared_data_len = s.shared_data_len; this.pending_size = s.pending_size; this.init_backend_cb = s.init_backend_cb; this.flush_pending_cb = s.flush_pending_cb; this.delete_pending_cb = s.delete_pending_cb; this.reset_timestamp_cb = s.reset_timestamp_cb; this.to_serialized_name = s.to_serialized_name; this.from_serialized_name = s.from_serialized_name; this.to_serialized_data = s.to_serialized_data; this.from_serialized_data = s.from_serialized_data; this.finish = s.finish; this.init_shmem_cb = s.init_shmem_cb; this.flush_static_cb = s.flush_static_cb; this.reset_all_cb = s.reset_all_cb; this.snapshot_cb = s.snapshot_cb; this.name = s.name; }
  $clear(): void { this.fixed_amount = false; this.accessed_across_databases = false; this.write_to_file = false; this.track_entry_count = false; this.shared_size = 0; this.snapshot_ctl_off = 0; this.shared_ctl_off = 0; this.shared_data_off = 0; this.shared_data_len = 0; this.pending_size = 0; this.init_backend_cb = null; this.flush_pending_cb = null; this.delete_pending_cb = null; this.reset_timestamp_cb = null; this.to_serialized_name = null; this.from_serialized_name = null; this.to_serialized_data = null; this.from_serialized_data = null; this.finish = null; this.init_shmem_cb = null; this.flush_static_cb = null; this.reset_all_cb = null; this.snapshot_cb = null; this.name = null; }
  static at(p: PgStat_KindInfo, i: number): PgStat_KindInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["fixed_amount", 0, "bool", 0], ["accessed_across_databases", 0.125, "bool", 0], ["write_to_file", 0.25, "bool", 0], ["track_entry_count", 0.375, "bool", 0], ["shared_size", 4, "u32", 0], ["snapshot_ctl_off", 8, "u32", 0], ["shared_ctl_off", 12, "u32", 0], ["shared_data_off", 16, "u32", 0], ["shared_data_len", 20, "u32", 0], ["pending_size", 24, "u32", 0], ["init_backend_cb", 32, "ptr", 0], ["flush_pending_cb", 40, "ptr", 0], ["delete_pending_cb", 48, "ptr", 0], ["reset_timestamp_cb", 56, "ptr", 0], ["to_serialized_name", 64, "ptr", 0], ["from_serialized_name", 72, "ptr", 0], ["to_serialized_data", 80, "ptr", 0], ["from_serialized_data", 88, "ptr", 0], ["finish", 96, "ptr", 0], ["init_shmem_cb", 104, "ptr", 0], ["flush_static_cb", 112, "ptr", 0], ["reset_all_cb", 120, "ptr", 0], ["snapshot_cb", 128, "ptr", 0], ["name", 136, "ptr", 0]];
}

export class PgStatShared_Archiver extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get changecount(): number { return this.$m.getU32(this.$o + 16); }
  set changecount(v: number) { this.$m.setU32(this.$o + 16, v); }
  get stats(): PgStat_ArchiverStats { return new PgStat_ArchiverStats(this.$m, this.$o + 24); }
  set stats(v: PgStat_ArchiverStats) { this.stats.$set(v); }
  get reset_offset(): PgStat_ArchiverStats { return new PgStat_ArchiverStats(this.$m, this.$o + 160); }
  set reset_offset(v: PgStat_ArchiverStats) { this.reset_offset.$set(v); }
  static of(p: any): PgStatShared_Archiver { return p === null || p.constructor === PgStatShared_Archiver ? p : p.$m !== undefined ? new PgStatShared_Archiver(p.$m, p.$o) : asView(PgStatShared_Archiver, p); }
  static at(p: Ptr, i: number): PgStatShared_Archiver { return new PgStatShared_Archiver(p.$m, p.$o + i * 296); }
  static from(p: Ptr, n: number): PgStatShared_Archiver { return new PgStatShared_Archiver(p.$m, p.$o + n); }
  static alloc(n: number = 296): PgStatShared_Archiver { const o = reserve(n); return new PgStatShared_Archiver(reserved, o); }
  static palloc(n: number = 296): PgStatShared_Archiver { const o = allocator.take(allocator.current(), n); return new PgStatShared_Archiver(reserved, o); }
  static $size = 296;
}

export class PgStatShared_BgWriter extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get changecount(): number { return this.$m.getU32(this.$o + 16); }
  set changecount(v: number) { this.$m.setU32(this.$o + 16, v); }
  get stats(): PgStat_BgWriterStats { return new PgStat_BgWriterStats(this.$m, this.$o + 24); }
  set stats(v: PgStat_BgWriterStats) { this.stats.$set(v); }
  get reset_offset(): PgStat_BgWriterStats { return new PgStat_BgWriterStats(this.$m, this.$o + 56); }
  set reset_offset(v: PgStat_BgWriterStats) { this.reset_offset.$set(v); }
  static of(p: any): PgStatShared_BgWriter { return p === null || p.constructor === PgStatShared_BgWriter ? p : p.$m !== undefined ? new PgStatShared_BgWriter(p.$m, p.$o) : asView(PgStatShared_BgWriter, p); }
  static at(p: Ptr, i: number): PgStatShared_BgWriter { return new PgStatShared_BgWriter(p.$m, p.$o + i * 88); }
  static from(p: Ptr, n: number): PgStatShared_BgWriter { return new PgStatShared_BgWriter(p.$m, p.$o + n); }
  static alloc(n: number = 88): PgStatShared_BgWriter { const o = reserve(n); return new PgStatShared_BgWriter(reserved, o); }
  static palloc(n: number = 88): PgStatShared_BgWriter { const o = allocator.take(allocator.current(), n); return new PgStatShared_BgWriter(reserved, o); }
  static $size = 88;
}

export class PgStatShared_Checkpointer extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get changecount(): number { return this.$m.getU32(this.$o + 16); }
  set changecount(v: number) { this.$m.setU32(this.$o + 16, v); }
  get stats(): PgStat_CheckpointerStats { return new PgStat_CheckpointerStats(this.$m, this.$o + 24); }
  set stats(v: PgStat_CheckpointerStats) { this.stats.$set(v); }
  get reset_offset(): PgStat_CheckpointerStats { return new PgStat_CheckpointerStats(this.$m, this.$o + 112); }
  set reset_offset(v: PgStat_CheckpointerStats) { this.reset_offset.$set(v); }
  static of(p: any): PgStatShared_Checkpointer { return p === null || p.constructor === PgStatShared_Checkpointer ? p : p.$m !== undefined ? new PgStatShared_Checkpointer(p.$m, p.$o) : asView(PgStatShared_Checkpointer, p); }
  static at(p: Ptr, i: number): PgStatShared_Checkpointer { return new PgStatShared_Checkpointer(p.$m, p.$o + i * 200); }
  static from(p: Ptr, n: number): PgStatShared_Checkpointer { return new PgStatShared_Checkpointer(p.$m, p.$o + n); }
  static alloc(n: number = 200): PgStatShared_Checkpointer { const o = reserve(n); return new PgStatShared_Checkpointer(reserved, o); }
  static palloc(n: number = 200): PgStatShared_Checkpointer { const o = allocator.take(allocator.current(), n); return new PgStatShared_Checkpointer(reserved, o); }
  static $size = 200;
}

/** Shared-memory ready PgStat_IO */
export class PgStatShared_IO extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get locks(): LWLock { return new LWLock(this.$m, this.$o); }
  set locks(v: LWLock) { setArr(this.locks, v, 18); }
  get stats(): PgStat_IO { return new PgStat_IO(this.$m, this.$o + 288); }
  set stats(v: PgStat_IO) { this.stats.$set(v); }
  static of(p: any): PgStatShared_IO { return p === null || p.constructor === PgStatShared_IO ? p : p.$m !== undefined ? new PgStatShared_IO(p.$m, p.$o) : asView(PgStatShared_IO, p); }
  static at(p: Ptr, i: number): PgStatShared_IO { return new PgStatShared_IO(p.$m, p.$o + i * 52136); }
  static from(p: Ptr, n: number): PgStatShared_IO { return new PgStatShared_IO(p.$m, p.$o + n); }
  static alloc(n: number = 52136): PgStatShared_IO { const o = reserve(n); return new PgStatShared_IO(reserved, o); }
  static palloc(n: number = 52136): PgStatShared_IO { const o = allocator.take(allocator.current(), n); return new PgStatShared_IO(reserved, o); }
  static $size = 52136;
}

export class PgStatShared_Lock extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_Lock { return new PgStat_Lock(this.$m, this.$o + 16); }
  set stats(v: PgStat_Lock) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Lock { return p === null || p.constructor === PgStatShared_Lock ? p : p.$m !== undefined ? new PgStatShared_Lock(p.$m, p.$o) : asView(PgStatShared_Lock, p); }
  static at(p: Ptr, i: number): PgStatShared_Lock { return new PgStatShared_Lock(p.$m, p.$o + i * 312); }
  static from(p: Ptr, n: number): PgStatShared_Lock { return new PgStatShared_Lock(p.$m, p.$o + n); }
  static alloc(n: number = 312): PgStatShared_Lock { const o = reserve(n); return new PgStatShared_Lock(reserved, o); }
  static palloc(n: number = 312): PgStatShared_Lock { const o = allocator.take(allocator.current(), n); return new PgStatShared_Lock(reserved, o); }
  static $size = 312;
}

export class PgStatShared_SLRU extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_SLRUStats { return new PgStat_SLRUStats(this.$m, this.$o + 16); }
  set stats(v: PgStat_SLRUStats) { setArr(this.stats, v, 8); }
  static of(p: any): PgStatShared_SLRU { return p === null || p.constructor === PgStatShared_SLRU ? p : p.$m !== undefined ? new PgStatShared_SLRU(p.$m, p.$o) : asView(PgStatShared_SLRU, p); }
  static at(p: Ptr, i: number): PgStatShared_SLRU { return new PgStatShared_SLRU(p.$m, p.$o + i * 528); }
  static from(p: Ptr, n: number): PgStatShared_SLRU { return new PgStatShared_SLRU(p.$m, p.$o + n); }
  static alloc(n: number = 528): PgStatShared_SLRU { const o = reserve(n); return new PgStatShared_SLRU(reserved, o); }
  static palloc(n: number = 528): PgStatShared_SLRU { const o = allocator.take(allocator.current(), n); return new PgStatShared_SLRU(reserved, o); }
  static $size = 528;
}

export class PgStatShared_Wal extends bare(LWLock) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_WalStats { return new PgStat_WalStats(this.$m, this.$o + 16); }
  set stats(v: PgStat_WalStats) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Wal { return p === null || p.constructor === PgStatShared_Wal ? p : p.$m !== undefined ? new PgStatShared_Wal(p.$m, p.$o) : asView(PgStatShared_Wal, p); }
  static at(p: Ptr, i: number): PgStatShared_Wal { return new PgStatShared_Wal(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): PgStatShared_Wal { return new PgStatShared_Wal(p.$m, p.$o + n); }
  static alloc(n: number = 64): PgStatShared_Wal { const o = reserve(n); return new PgStatShared_Wal(reserved, o); }
  static palloc(n: number = 64): PgStatShared_Wal { const o = allocator.take(allocator.current(), n); return new PgStatShared_Wal(reserved, o); }
  static $size = 64;
}

export class PgStatShared_Database extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_StatDBEntry { return new PgStat_StatDBEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatDBEntry) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Database { return p === null || p.constructor === PgStatShared_Database ? p : p.$m !== undefined ? new PgStatShared_Database(p.$m, p.$o) : asView(PgStatShared_Database, p); }
  static at(p: Ptr, i: number): PgStatShared_Database { return new PgStatShared_Database(p.$m, p.$o + i * 288); }
  static from(p: Ptr, n: number): PgStatShared_Database { return new PgStatShared_Database(p.$m, p.$o + n); }
  static alloc(n: number = 288): PgStatShared_Database { const o = reserve(n); return new PgStatShared_Database(reserved, o); }
  static palloc(n: number = 288): PgStatShared_Database { const o = allocator.take(allocator.current(), n); return new PgStatShared_Database(reserved, o); }
  static $size = 288;
}

export class PgStatShared_Relation extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_StatTabEntry { return new PgStat_StatTabEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatTabEntry) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Relation { return p === null || p.constructor === PgStatShared_Relation ? p : p.$m !== undefined ? new PgStatShared_Relation(p.$m, p.$o) : asView(PgStatShared_Relation, p); }
  static at(p: Ptr, i: number): PgStatShared_Relation { return new PgStatShared_Relation(p.$m, p.$o + i * 248); }
  static from(p: Ptr, n: number): PgStatShared_Relation { return new PgStatShared_Relation(p.$m, p.$o + n); }
  static alloc(n: number = 248): PgStatShared_Relation { const o = reserve(n); return new PgStatShared_Relation(reserved, o); }
  static palloc(n: number = 248): PgStatShared_Relation { const o = allocator.take(allocator.current(), n); return new PgStatShared_Relation(reserved, o); }
  static $size = 248;
}

export class PgStatShared_Function extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_StatFuncEntry { return new PgStat_StatFuncEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatFuncEntry) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Function { return p === null || p.constructor === PgStatShared_Function ? p : p.$m !== undefined ? new PgStatShared_Function(p.$m, p.$o) : asView(PgStatShared_Function, p); }
  static at(p: Ptr, i: number): PgStatShared_Function { return new PgStatShared_Function(p.$m, p.$o + i * 56); }
  static from(p: Ptr, n: number): PgStatShared_Function { return new PgStatShared_Function(p.$m, p.$o + n); }
  static alloc(n: number = 56): PgStatShared_Function { const o = reserve(n); return new PgStatShared_Function(reserved, o); }
  static palloc(n: number = 56): PgStatShared_Function { const o = allocator.take(allocator.current(), n); return new PgStatShared_Function(reserved, o); }
  static $size = 56;
}

export class PgStatShared_Subscription extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_StatSubEntry { return new PgStat_StatSubEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatSubEntry) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Subscription { return p === null || p.constructor === PgStatShared_Subscription ? p : p.$m !== undefined ? new PgStatShared_Subscription(p.$m, p.$o) : asView(PgStatShared_Subscription, p); }
  static at(p: Ptr, i: number): PgStatShared_Subscription { return new PgStatShared_Subscription(p.$m, p.$o + i * 120); }
  static from(p: Ptr, n: number): PgStatShared_Subscription { return new PgStatShared_Subscription(p.$m, p.$o + n); }
  static alloc(n: number = 120): PgStatShared_Subscription { const o = reserve(n); return new PgStatShared_Subscription(reserved, o); }
  static palloc(n: number = 120): PgStatShared_Subscription { const o = allocator.take(allocator.current(), n); return new PgStatShared_Subscription(reserved, o); }
  static $size = 120;
}

export class PgStatShared_ReplSlot extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_StatReplSlotEntry { return new PgStat_StatReplSlotEntry(this.$m, this.$o + 24); }
  set stats(v: PgStat_StatReplSlotEntry) { this.stats.$set(v); }
  static of(p: any): PgStatShared_ReplSlot { return p === null || p.constructor === PgStatShared_ReplSlot ? p : p.$m !== undefined ? new PgStatShared_ReplSlot(p.$m, p.$o) : asView(PgStatShared_ReplSlot, p); }
  static at(p: Ptr, i: number): PgStatShared_ReplSlot { return new PgStatShared_ReplSlot(p.$m, p.$o + i * 120); }
  static from(p: Ptr, n: number): PgStatShared_ReplSlot { return new PgStatShared_ReplSlot(p.$m, p.$o + n); }
  static alloc(n: number = 120): PgStatShared_ReplSlot { const o = reserve(n); return new PgStatShared_ReplSlot(reserved, o); }
  static palloc(n: number = 120): PgStatShared_ReplSlot { const o = allocator.take(allocator.current(), n); return new PgStatShared_ReplSlot(reserved, o); }
  static $size = 120;
}

export class PgStatShared_Backend extends bare(PgStatShared_Common) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get stats(): PgStat_Backend { return new PgStat_Backend(this.$m, this.$o + 24); }
  set stats(v: PgStat_Backend) { this.stats.$set(v); }
  static of(p: any): PgStatShared_Backend { return p === null || p.constructor === PgStatShared_Backend ? p : p.$m !== undefined ? new PgStatShared_Backend(p.$m, p.$o) : asView(PgStatShared_Backend, p); }
  static at(p: Ptr, i: number): PgStatShared_Backend { return new PgStatShared_Backend(p.$m, p.$o + i * 2952); }
  static from(p: Ptr, n: number): PgStatShared_Backend { return new PgStatShared_Backend(p.$m, p.$o + n); }
  static alloc(n: number = 2952): PgStatShared_Backend { const o = reserve(n); return new PgStatShared_Backend(reserved, o); }
  static palloc(n: number = 2952): PgStatShared_Backend { const o = allocator.take(allocator.current(), n); return new PgStatShared_Backend(reserved, o); }
  static $size = 2952;
}

/**
 * Central shared memory entry for the cumulative stats system.
 *
 * Fixed amount stats, the dynamic shared memory hash table for
 * non-fixed-amount stats, as well as remaining bits and pieces are all
 * reached from here.
 */
export class PgStat_ShmemControl extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get raw_dsa_area(): any { return getPtr(this.$m, this.$o, null) as any; }
  set raw_dsa_area(v: any) { setPtr(this.$m, this.$o, v); }
  /** shared dbstat hash */
  get hash_handle(): dshash_table_handle { return this.$m.getU32(this.$o + 8); }
  set hash_handle(v: dshash_table_handle) { this.$m.setU32(this.$o + 8, v); }
  get is_shutdown(): boolean { return this.$m.getBool(this.$o + 12); }
  set is_shutdown(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  get gc_request_count(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 16); }
  set gc_request_count(v: pg_atomic_uint64) { this.gc_request_count.$set(v); }
  get entry_counts(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 24); }
  set entry_counts(v: pg_atomic_uint64) { setArr(this.entry_counts, v, 32); }
  get archiver(): PgStatShared_Archiver { return new PgStatShared_Archiver(this.$m, this.$o + 280); }
  set archiver(v: PgStatShared_Archiver) { this.archiver.$set(v); }
  get bgwriter(): PgStatShared_BgWriter { return new PgStatShared_BgWriter(this.$m, this.$o + 576); }
  set bgwriter(v: PgStatShared_BgWriter) { this.bgwriter.$set(v); }
  get checkpointer(): PgStatShared_Checkpointer { return new PgStatShared_Checkpointer(this.$m, this.$o + 664); }
  set checkpointer(v: PgStatShared_Checkpointer) { this.checkpointer.$set(v); }
  get io(): PgStatShared_IO { return new PgStatShared_IO(this.$m, this.$o + 864); }
  set io(v: PgStatShared_IO) { this.io.$set(v); }
  get lock(): PgStatShared_Lock { return new PgStatShared_Lock(this.$m, this.$o + 53000); }
  set lock(v: PgStatShared_Lock) { this.lock.$set(v); }
  get slru(): PgStatShared_SLRU { return new PgStatShared_SLRU(this.$m, this.$o + 53312); }
  set slru(v: PgStatShared_SLRU) { this.slru.$set(v); }
  get wal(): PgStatShared_Wal { return new PgStatShared_Wal(this.$m, this.$o + 53840); }
  set wal(v: PgStatShared_Wal) { this.wal.$set(v); }
  get custom_data(): Arr<any> { return arrIn(this.$m, this.$o + 53904, "ptr", 9) as any; }
  set custom_data(v: Arr<any>) { setArr(this.custom_data, v, 9); }
  static of(p: any): PgStat_ShmemControl { return p === null || p.constructor === PgStat_ShmemControl ? p : p.$m !== undefined ? new PgStat_ShmemControl(p.$m, p.$o) : asView(PgStat_ShmemControl, p); }
  static at(p: Ptr, i: number): PgStat_ShmemControl { return new PgStat_ShmemControl(p.$m, p.$o + i * 53976); }
  static from(p: Ptr, n: number): PgStat_ShmemControl { return new PgStat_ShmemControl(p.$m, p.$o + n); }
  static alloc(n: number = 53976): PgStat_ShmemControl { const o = reserve(n); return new PgStat_ShmemControl(reserved, o); }
  static palloc(n: number = 53976): PgStat_ShmemControl { const o = allocator.take(allocator.current(), n); return new PgStat_ShmemControl(reserved, o); }
  static $size = 53976;
}

/** Cached statistics snapshot */
export class PgStat_Snapshot extends Struct {
  mode: PgStat_FetchConsistency = 0;
  snapshot_timestamp: TimestampTz = 0n;
  fixed_valid: Arr<boolean> = newArray(14, false);
  archiver: PgStat_ArchiverStats = PgStat_ArchiverStats.alloc();
  bgwriter: PgStat_BgWriterStats = PgStat_BgWriterStats.alloc();
  checkpointer: PgStat_CheckpointerStats = PgStat_CheckpointerStats.alloc();
  io: PgStat_IO = PgStat_IO.alloc();
  lock: PgStat_Lock = PgStat_Lock.alloc();
  slru: PgStat_SLRUStats = PgStat_SLRUStats.array(8);
  wal: PgStat_WalStats = PgStat_WalStats.alloc();
  custom_valid: Arr<boolean> = newArray(9, false);
  custom_data: Arr<any> = newArray(9, null);
  context: MemoryContextData = null;
  stats: pgstat_snapshot_hash = null;
  $copy(s: any): void { this.mode = s.mode; this.snapshot_timestamp = s.snapshot_timestamp; setArr(this.fixed_valid, s.fixed_valid, 14); this.archiver.$set(s.archiver); this.bgwriter.$set(s.bgwriter); this.checkpointer.$set(s.checkpointer); this.io.$set(s.io); this.lock.$set(s.lock); setArr(this.slru, s.slru, 8); this.wal.$set(s.wal); setArr(this.custom_valid, s.custom_valid, 9); setArr(this.custom_data, s.custom_data, 9); this.context = s.context; this.stats = s.stats; }
  $clear(): void { this.mode = 0; this.snapshot_timestamp = 0n; zeroArr(this.fixed_valid, "bool", 14, null); memset(this.archiver, 0, PgStat_ArchiverStats.$size); memset(this.bgwriter, 0, PgStat_BgWriterStats.$size); memset(this.checkpointer, 0, PgStat_CheckpointerStats.$size); memset(this.io, 0, PgStat_IO.$size); memset(this.lock, 0, PgStat_Lock.$size); zeroArr(this.slru, "mem", 8, null); memset(this.wal, 0, PgStat_WalStats.$size); zeroArr(this.custom_valid, "bool", 9, null); zeroArr(this.custom_data, "ptr", 9, null); this.context = null; this.stats = null; }
  static at(p: PgStat_Snapshot, i: number): PgStat_Snapshot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 53096;
  static $layout: Layout = [["mode", 0, "e32", 0], ["snapshot_timestamp", 8, "i64", 0], ["fixed_valid", 16, "bool[]", 14], ["archiver", 32, "mem", 0, () => PgStat_ArchiverStats], ["bgwriter", 168, "mem", 0, () => PgStat_BgWriterStats], ["checkpointer", 200, "mem", 0, () => PgStat_CheckpointerStats], ["io", 288, "mem", 0, () => PgStat_IO], ["lock", 52136, "mem", 0, () => PgStat_Lock], ["slru", 52432, "mem[]", 8, () => PgStat_SLRUStats], ["wal", 52944, "mem", 0, () => PgStat_WalStats], ["custom_valid", 52992, "bool[]", 9], ["custom_data", 53008, "ptr[]", 9], ["context", 53080, "ptr", 0], ["stats", 53088, "ptr", 0]];
}

/** Collection of backend-local stats state. */
export class PgStat_LocalState extends Struct {
  shmem$v: PgStat_ShmemControl = null;
  shmem$p: Arr<PgStat_ShmemControl> = null;
  get shmem(): PgStat_ShmemControl { const p = this.shmem$p; return p === null ? this.shmem$v : p[0]; }
  set shmem(v: PgStat_ShmemControl) { const p = this.shmem$p; if (p === null) this.shmem$v = v; else p[0] = v; }
  get shmem$(): Arr<PgStat_ShmemControl> { return (this.shmem$p ??= fieldBox(this.shmem$v, "ptr")); }
  dsa: dsa_area = null;
  shared_hash: dshash_table = null;
  snapshot: PgStat_Snapshot = new PgStat_Snapshot();
  $copy(s: any): void { this.shmem = s.shmem; this.dsa = s.dsa; this.shared_hash = s.shared_hash; this.snapshot.$set(s.snapshot); }
  $clear(): void { this.shmem = null; this.dsa = null; this.shared_hash = null; this.snapshot.$zero(); }
  static at(p: PgStat_LocalState, i: number): PgStat_LocalState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 53120;
  static $layout: Layout = [["shmem", 0, "ptr", 0], ["dsa", 8, "ptr", 0], ["shared_hash", 16, "ptr", 0], ["snapshot", 24, "obj", 0, () => PgStat_Snapshot]];
}
