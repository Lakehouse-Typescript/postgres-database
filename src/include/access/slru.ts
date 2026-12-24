import { pg_atomic_uint64 } from '../port/atomics.ts';
import { LWLockPadded } from '../storage/lwlock.ts';
import { ShmemStructOpts } from '../storage/shmem.ts';
import { Arr, Layout, Mem, Ptr, View, allocator, asView, bare, elemAt, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';
import type { XLogRecPtr } from './xlogdefs.ts';
import type { SyncRequestHandler } from '../storage/sync.ts';

export const SLRU_MAX_ALLOWED_BUFFERS = 131072;

/**
 * Page status codes.  Note that these do not include the "dirty" bit.
 * page_dirty can be true only in the VALID or WRITE_IN_PROGRESS states;
 * in the latter case it implies that the page has been re-dirtied since
 * the write started.
 */

export const SLRU_PAGE_EMPTY: number = 0;
export const SLRU_PAGE_READ_IN_PROGRESS: number = 1;
export const SLRU_PAGE_VALID: number = 2;
export const SLRU_PAGE_WRITE_IN_PROGRESS: number = 3;
export type SlruScanCallback = (a0: SlruDesc, a1: Ptr, a2: bigint, a3: any) => boolean;
export type SlruPageStatus = number;

/**
 * Shared-memory state
 *
 * SLRU bank locks are used to protect access to the other fields, except
 * latest_page_number, which uses atomics; see comment in slru.c.
 */
export class SlruSharedData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_slots(): number { return this.$m.getI32(this.$o); }
  set num_slots(v: number) { this.$m.setI32(this.$o, v); }
  get page_buffer(): Arr<Ptr> { return getPtr(this.$m, this.$o + 8, "ptr") as any; }
  set page_buffer(v: Arr<Ptr>) { setPtr(this.$m, this.$o + 8, v); }
  get page_status(): Arr<SlruPageStatus> { return getPtr(this.$m, this.$o + 16, "e32") as any; }
  set page_status(v: Arr<SlruPageStatus>) { setPtr(this.$m, this.$o + 16, v); }
  get page_dirty(): Arr<boolean> { return getPtr(this.$m, this.$o + 24, "bool") as any; }
  set page_dirty(v: Arr<boolean>) { setPtr(this.$m, this.$o + 24, v); }
  get page_number(): Arr<bigint> { return getPtr(this.$m, this.$o + 32, "i64") as any; }
  set page_number(v: Arr<bigint>) { setPtr(this.$m, this.$o + 32, v); }
  get page_lru_count(): Arr<number> { return getPtr(this.$m, this.$o + 40, "i32") as any; }
  set page_lru_count(v: Arr<number>) { setPtr(this.$m, this.$o + 40, v); }
  get buffer_locks(): LWLockPadded { return getPtr(this.$m, this.$o + 48, LWLockPadded) as any; }
  set buffer_locks(v: LWLockPadded) { setPtr(this.$m, this.$o + 48, v); }
  get bank_locks(): LWLockPadded { return getPtr(this.$m, this.$o + 56, LWLockPadded) as any; }
  set bank_locks(v: LWLockPadded) { setPtr(this.$m, this.$o + 56, v); }
  get bank_cur_lru_count(): Arr<number> { return getPtr(this.$m, this.$o + 64, "i32") as any; }
  set bank_cur_lru_count(v: Arr<number>) { setPtr(this.$m, this.$o + 64, v); }
  get group_lsn(): Arr<XLogRecPtr> { return getPtr(this.$m, this.$o + 72, "un64") as any; }
  set group_lsn(v: Arr<XLogRecPtr>) { setPtr(this.$m, this.$o + 72, v); }
  get lsn_groups_per_page(): number { return this.$m.getI32(this.$o + 80); }
  set lsn_groups_per_page(v: number) { this.$m.setI32(this.$o + 80, v); }
  get latest_page_number(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 88); }
  set latest_page_number(v: pg_atomic_uint64) { this.latest_page_number.$set(v); }
  get slru_stats_idx(): number { return this.$m.getI32(this.$o + 96); }
  set slru_stats_idx(v: number) { this.$m.setI32(this.$o + 96, v); }
  static of(p: any): SlruSharedData { return p === null || p.constructor === SlruSharedData ? p : p.$m !== undefined ? new SlruSharedData(p.$m, p.$o) : asView(SlruSharedData, p); }
  static at(p: Ptr, i: number): SlruSharedData { return new SlruSharedData(p.$m, p.$o + i * 104); }
  static from(p: Ptr, n: number): SlruSharedData { return new SlruSharedData(p.$m, p.$o + n); }
  static alloc(n: number = 104): SlruSharedData { const o = reserve(n); return new SlruSharedData(reserved, o); }
  static palloc(n: number = 104): SlruSharedData { const o = allocator.take(allocator.current(), n); return new SlruSharedData(reserved, o); }
  static $size = 104;
}

/** Options for SimpleLruRequest() */
export class SlruOpts extends bare(ShmemStructOpts) {
  name_: Ptr = null;
  desc: SlruDesc = null;
  nslots: number = 0;
  nlsns: number = 0;
  sync_handler: SyncRequestHandler = 0;
  Dir: Ptr = null;
  long_segment_names: boolean = false;
  PagePrecedes: (a0: bigint, a1: bigint) => boolean = null;
  errdetail_for_io_error: (a0: any) => number = null;
  buffer_tranche_id: number = 0;
  bank_tranche_id: number = 0;
  constructor() { super(); this.name = null; this.size = 0; this.alignment = 0; this.ptr = null; }
  $copy(s: any): void { super.$copy(s); this.name_ = s.name_; this.desc = s.desc; this.nslots = s.nslots; this.nlsns = s.nlsns; this.sync_handler = s.sync_handler; this.Dir = s.Dir; this.long_segment_names = s.long_segment_names; this.PagePrecedes = s.PagePrecedes; this.errdetail_for_io_error = s.errdetail_for_io_error; this.buffer_tranche_id = s.buffer_tranche_id; this.bank_tranche_id = s.bank_tranche_id; }
  $clear(): void { super.$clear(); this.name_ = null; this.desc = null; this.nslots = 0; this.nlsns = 0; this.sync_handler = 0; this.Dir = null; this.long_segment_names = false; this.PagePrecedes = null; this.errdetail_for_io_error = null; this.buffer_tranche_id = 0; this.bank_tranche_id = 0; }
  static at(p: SlruOpts, i: number): SlruOpts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["name_", 32, "ptr", 0], ["desc", 40, "ptr", 0], ["nslots", 48, "i32", 0], ["nlsns", 52, "i32", 0], ["sync_handler", 56, "e32", 0], ["Dir", 64, "ptr", 0], ["long_segment_names", 72, "bool", 0], ["PagePrecedes", 80, "ptr", 0], ["errdetail_for_io_error", 88, "ptr", 0], ["buffer_tranche_id", 96, "i32", 0], ["bank_tranche_id", 100, "i32", 0]];
}

/**
 * SlruDesc is an unshared structure that points to the active information
 * in shared memory.
 */
export class SlruDesc extends bare(SlruOpts) {
  shared: SlruSharedData = null;
  nbanks: number = 0;
  constructor() { super(); this.name = null; this.size = 0; this.alignment = 0; this.ptr = null; this.name_ = null; this.desc = null; this.nslots = 0; this.nlsns = 0; this.sync_handler = 0; this.Dir = null; this.long_segment_names = false; this.PagePrecedes = null; this.errdetail_for_io_error = null; this.buffer_tranche_id = 0; this.bank_tranche_id = 0; }
  $copy(s: any): void { super.$copy(s); this.shared = s.shared; this.nbanks = s.nbanks; }
  $clear(): void { super.$clear(); this.shared = null; this.nbanks = 0; }
  static at(p: SlruDesc, i: number): SlruDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 120;
  static $layout: Layout = [["shared", 104, "ptr", 0], ["nbanks", 112, "u16", 0]];
}
