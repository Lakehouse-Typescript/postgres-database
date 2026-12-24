import { TBMIterator_i } from '../nodes/tidbitmap.ts';
import { pg_atomic_uint64 } from '../port/atomics.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { RelFileLocator } from '../storage/relfilelocator.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, allocator, asView, bare, elemAt, fieldBox, memset, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { HeapTupleData } from './htup.ts';
import type { IndexTupleData } from './itup.ts';
import type { ScanKeyData } from './skey.ts';
import type { TupleDescData } from './tupdesc.ts';
import type { IndexScanInstrumentation, TableScanInstrumentation } from '../executor/instrument_node.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { slock_t } from '../storage/s_lock.ts';
import type { RelationData } from '../utils/rel.ts';
import type { SnapshotData } from '../utils/snapshot.ts';

/**
 * Generic descriptor for table scans. This is the base-class for table scans,
 * which needs to be embedded in the scans of individual AMs.
 */
export class TableScanDescData extends Struct {
  /** heap relation descriptor */
  rs_rd: RelationData = null;
  /** snapshot to see */
  rs_snapshot: SnapshotData = null;
  /** number of scan keys */
  rs_nkeys: number = 0;
  /** array of scan key descriptors */
  rs_key: ScanKeyData = null;
  st: TableScanDescData_st = new TableScanDescData_st();
  rs_flags: number = 0;
  rs_parallel: ParallelTableScanDescData = null;
  rs_instrument: TableScanInstrumentation = null;
  $copy(s: any): void { this.rs_rd = s.rs_rd; this.rs_snapshot = s.rs_snapshot; this.rs_nkeys = s.rs_nkeys; this.rs_key = s.rs_key; this.st.$set(s.st); this.rs_flags = s.rs_flags; this.rs_parallel = s.rs_parallel; this.rs_instrument = s.rs_instrument; }
  $clear(): void { this.rs_rd = null; this.rs_snapshot = null; this.rs_nkeys = 0; this.rs_key = null; this.st.$zero(); this.rs_flags = 0; this.rs_parallel = null; this.rs_instrument = null; }
  static at(p: TableScanDescData, i: number): TableScanDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["rs_rd", 0, "ptr", 0], ["rs_snapshot", 8, "ptr", 0], ["rs_nkeys", 16, "i32", 0], ["rs_key", 24, "ptr", 0], ["st", 32, "obj", 0, () => TableScanDescData_st], ["rs_flags", 48, "u32", 0], ["rs_parallel", 56, "ptr", 0], ["rs_instrument", 64, "ptr", 0]];
}

/** Scan type-specific members */
export class TableScanDescData_st extends Struct {
  shared: boolean = false;
  i: TBMIterator_i = new TBMIterator_i();
  rs_mintid: ItemPointerData = ItemPointerData.alloc();
  rs_maxtid: ItemPointerData = ItemPointerData.alloc();
  $copy(s: any): void { this.shared = s.shared; this.i.$set(s.i); this.rs_mintid.$set(s.rs_mintid); this.rs_maxtid.$set(s.rs_maxtid); }
  $clear(): void { this.shared = false; this.i.$zero(); memset(this.rs_mintid, 0, ItemPointerData.$size); memset(this.rs_maxtid, 0, ItemPointerData.$size); }
  static at(p: TableScanDescData_st, i: number): TableScanDescData_st { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["shared", 0, "bool", 0], ["i", 8, "obj", 0, () => TBMIterator_i], ["rs_mintid", 0, "mem", 0, () => ItemPointerData], ["rs_maxtid", 6, "mem", 0, () => ItemPointerData]];
}

/**
 * Range of ItemPointers for table_scan_getnextslot_tidrange() to
 * scan.
 */
export class TableScanDescData_st_tidrange extends Struct {
  rs_mintid: ItemPointerData = ItemPointerData.alloc();
  rs_maxtid: ItemPointerData = ItemPointerData.alloc();
  $copy(s: any): void { this.rs_mintid.$set(s.rs_mintid); this.rs_maxtid.$set(s.rs_maxtid); }
  $clear(): void { memset(this.rs_mintid, 0, ItemPointerData.$size); memset(this.rs_maxtid, 0, ItemPointerData.$size); }
  static at(p: TableScanDescData_st_tidrange, i: number): TableScanDescData_st_tidrange { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["rs_mintid", 0, "mem", 0, () => ItemPointerData], ["rs_maxtid", 6, "mem", 0, () => ItemPointerData]];
}

/**
 * Shared state for parallel table scan.
 *
 * Each backend participating in a parallel table scan has its own
 * TableScanDesc in backend-private memory, and those objects all contain a
 * pointer to this structure.  The information here must be sufficient to
 * properly initialize each new TableScanDesc as workers join the scan, and it
 * must act as a information what to scan for those workers.
 */
export class ParallelTableScanDescData extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** report location to syncscan logic? */
  get phs_syncscan(): boolean { return this.$m.getBool(this.$o + 12); }
  set phs_syncscan(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  /** SnapshotAny, not phs_snapshot_data? */
  get phs_snapshot_any(): boolean { return this.$m.getBool(this.$o + 13); }
  set phs_snapshot_any(v: boolean) { this.$m.setBool(this.$o + 13, v); }
  /** data for snapshot */
  get phs_snapshot_off(): number { return this.$m.getUn64(this.$o + 16); }
  set phs_snapshot_off(v: number) { this.$m.setUn64(this.$o + 16, v); }
  static of(p: any): ParallelTableScanDescData { return p === null || p.constructor === ParallelTableScanDescData ? p : p.$m !== undefined ? new ParallelTableScanDescData(p.$m, p.$o) : asView(ParallelTableScanDescData, p); }
  static at(p: Ptr, i: number): ParallelTableScanDescData { return new ParallelTableScanDescData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): ParallelTableScanDescData { return new ParallelTableScanDescData(p.$m, p.$o + n); }
  static alloc(n: number = 24): ParallelTableScanDescData { const o = reserve(n); return new ParallelTableScanDescData(reserved, o); }
  static palloc(n: number = 24): ParallelTableScanDescData { const o = allocator.take(allocator.current(), n); return new ParallelTableScanDescData(reserved, o); }
  static $size = 24;
}

/** Shared state for parallel table scans, for block oriented storage. */
export class ParallelBlockTableScanDescData extends bare(ParallelTableScanDescData) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** # blocks in relation at start of scan */
  get phs_nblocks(): BlockNumber { return this.$m.getU32(this.$o + 24); }
  set phs_nblocks(v: BlockNumber) { this.$m.setU32(this.$o + 24, v); }
  /** mutual exclusion for setting startblock */
  get phs_mutex(): slock_t { return this.$m.getI32(this.$o + 28); }
  set phs_mutex(v: slock_t) { this.$m.setI32(this.$o + 28, v); }
  /** starting block number */
  get phs_startblock(): BlockNumber { return this.$m.getU32(this.$o + 32); }
  set phs_startblock(v: BlockNumber) { this.$m.setU32(this.$o + 32, v); }
  get phs_numblock(): BlockNumber { return this.$m.getU32(this.$o + 36); }
  set phs_numblock(v: BlockNumber) { this.$m.setU32(this.$o + 36, v); }
  get phs_nallocated(): pg_atomic_uint64 { return new pg_atomic_uint64(this.$m, this.$o + 40); }
  set phs_nallocated(v: pg_atomic_uint64) { this.phs_nallocated.$set(v); }
  static of(p: any): ParallelBlockTableScanDescData { return p === null || p.constructor === ParallelBlockTableScanDescData ? p : p.$m !== undefined ? new ParallelBlockTableScanDescData(p.$m, p.$o) : asView(ParallelBlockTableScanDescData, p); }
  static at(p: Ptr, i: number): ParallelBlockTableScanDescData { return new ParallelBlockTableScanDescData(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): ParallelBlockTableScanDescData { return new ParallelBlockTableScanDescData(p.$m, p.$o + n); }
  static alloc(n: number = 48): ParallelBlockTableScanDescData { const o = reserve(n); return new ParallelBlockTableScanDescData(reserved, o); }
  static palloc(n: number = 48): ParallelBlockTableScanDescData { const o = allocator.take(allocator.current(), n); return new ParallelBlockTableScanDescData(reserved, o); }
  static $size = 48;
}

/** Per backend state for parallel table scan, for block-oriented storage. */
export class ParallelBlockTableScanWorkerData extends Struct {
  /** Current # of blocks into the scan */
  phsw_nallocated: bigint = 0n;
  /** # blocks left in this chunk */
  phsw_chunk_remaining: number = 0;
  phsw_chunk_size: number = 0;
  $copy(s: any): void { this.phsw_nallocated = s.phsw_nallocated; this.phsw_chunk_remaining = s.phsw_chunk_remaining; this.phsw_chunk_size = s.phsw_chunk_size; }
  $clear(): void { this.phsw_nallocated = 0n; this.phsw_chunk_remaining = 0; this.phsw_chunk_size = 0; }
  static at(p: ParallelBlockTableScanWorkerData, i: number): ParallelBlockTableScanWorkerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["phsw_nallocated", 0, "u64", 0], ["phsw_chunk_remaining", 8, "u32", 0], ["phsw_chunk_size", 12, "u32", 0]];
}

/**
 * Base class for fetches from a table via an index. This is the base-class
 * for such scans, which needs to be embedded in the respective struct for
 * individual AMs.
 */
export class IndexFetchTableData extends Struct {
  rel: RelationData = null;
  flags: number = 0;
  $copy(s: any): void { this.rel = s.rel; this.flags = s.flags; }
  $clear(): void { this.rel = null; this.flags = 0; }
  static at(p: IndexFetchTableData, i: number): IndexFetchTableData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rel", 0, "ptr", 0], ["flags", 8, "u32", 0]];
}

/**
 * We use the same IndexScanDescData structure for both amgettuple-based
 * and amgetbitmap-based index scans.  Some fields are only relevant in
 * amgettuple-based scans.
 */
export class IndexScanDescData extends Struct {
  /** heap relation descriptor, or NULL */
  heapRelation: RelationData = null;
  /** index relation descriptor */
  indexRelation: RelationData = null;
  /** snapshot to see */
  xs_snapshot: SnapshotData = null;
  /** number of index qualifier conditions */
  numberOfKeys: number = 0;
  /** number of ordering operators */
  numberOfOrderBys: number = 0;
  /** array of index qualifier descriptors */
  keyData: ScanKeyData = null;
  /** array of ordering op descriptors */
  orderByData: ScanKeyData = null;
  /** caller requests index tuples */
  xs_want_itup: boolean = false;
  /** unregister snapshot at scan end? */
  xs_temp_snap: boolean = false;
  /** last-returned tuple is dead */
  kill_prior_tuple: boolean = false;
  /** do not return killed entries */
  ignore_killed_tuples: boolean = false;
  xactStartedInRecovery: boolean = false;
  /** access-method-specific info */
  opaque: any = null;
  instrument: IndexScanInstrumentation = null;
  /** index tuple returned by AM */
  xs_itup: IndexTupleData = null;
  /** rowtype descriptor of xs_itup */
  xs_itupdesc: TupleDescData = null;
  /** index data returned by AM, as HeapTuple */
  xs_hitup: HeapTupleData = null;
  /** rowtype descriptor of xs_hitup */
  xs_hitupdesc: TupleDescData = null;
  /** result */
  xs_heaptid: ItemPointerData = ItemPointerData.alloc();
  xs_heap_continue$v: boolean = false;
  xs_heap_continue$p: Arr<boolean> = null;
  get xs_heap_continue(): boolean { const p = this.xs_heap_continue$p; return p === null ? this.xs_heap_continue$v : p[0]; }
  set xs_heap_continue(v: boolean) { const p = this.xs_heap_continue$p; if (p === null) this.xs_heap_continue$v = v; else p[0] = v; }
  get xs_heap_continue$(): Arr<boolean> { return (this.xs_heap_continue$p ??= fieldBox(this.xs_heap_continue$v, "bool")); }
  xs_heapfetch: IndexFetchTableData = null;
  /** T means scan keys must be rechecked */
  xs_recheck: boolean = false;
  xs_orderbyvals: Arr<Datum> = null;
  xs_orderbynulls: Arr<boolean> = null;
  xs_recheckorderby: boolean = false;
  parallel_scan: ParallelIndexScanDescData = null;
  $copy(s: any): void { this.heapRelation = s.heapRelation; this.indexRelation = s.indexRelation; this.xs_snapshot = s.xs_snapshot; this.numberOfKeys = s.numberOfKeys; this.numberOfOrderBys = s.numberOfOrderBys; this.keyData = s.keyData; this.orderByData = s.orderByData; this.xs_want_itup = s.xs_want_itup; this.xs_temp_snap = s.xs_temp_snap; this.kill_prior_tuple = s.kill_prior_tuple; this.ignore_killed_tuples = s.ignore_killed_tuples; this.xactStartedInRecovery = s.xactStartedInRecovery; this.opaque = s.opaque; this.instrument = s.instrument; this.xs_itup = s.xs_itup; this.xs_itupdesc = s.xs_itupdesc; this.xs_hitup = s.xs_hitup; this.xs_hitupdesc = s.xs_hitupdesc; this.xs_heaptid.$set(s.xs_heaptid); this.xs_heap_continue = s.xs_heap_continue; this.xs_heapfetch = s.xs_heapfetch; this.xs_recheck = s.xs_recheck; this.xs_orderbyvals = s.xs_orderbyvals; this.xs_orderbynulls = s.xs_orderbynulls; this.xs_recheckorderby = s.xs_recheckorderby; this.parallel_scan = s.parallel_scan; }
  $clear(): void { this.heapRelation = null; this.indexRelation = null; this.xs_snapshot = null; this.numberOfKeys = 0; this.numberOfOrderBys = 0; this.keyData = null; this.orderByData = null; this.xs_want_itup = false; this.xs_temp_snap = false; this.kill_prior_tuple = false; this.ignore_killed_tuples = false; this.xactStartedInRecovery = false; this.opaque = null; this.instrument = null; this.xs_itup = null; this.xs_itupdesc = null; this.xs_hitup = null; this.xs_hitupdesc = null; memset(this.xs_heaptid, 0, ItemPointerData.$size); this.xs_heap_continue = false; this.xs_heapfetch = null; this.xs_recheck = false; this.xs_orderbyvals = null; this.xs_orderbynulls = null; this.xs_recheckorderby = false; this.parallel_scan = null; }
  static at(p: IndexScanDescData, i: number): IndexScanDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 160;
  static $layout: Layout = [["heapRelation", 0, "ptr", 0], ["indexRelation", 8, "ptr", 0], ["xs_snapshot", 16, "ptr", 0], ["numberOfKeys", 24, "i32", 0], ["numberOfOrderBys", 28, "i32", 0], ["keyData", 32, "ptr", 0], ["orderByData", 40, "ptr", 0], ["xs_want_itup", 48, "bool", 0], ["xs_temp_snap", 49, "bool", 0], ["kill_prior_tuple", 50, "bool", 0], ["ignore_killed_tuples", 51, "bool", 0], ["xactStartedInRecovery", 52, "bool", 0], ["opaque", 56, "ptr", 0], ["instrument", 64, "ptr", 0], ["xs_itup", 72, "ptr", 0], ["xs_itupdesc", 80, "ptr", 0], ["xs_hitup", 88, "ptr", 0], ["xs_hitupdesc", 96, "ptr", 0], ["xs_heaptid", 104, "mem", 0, () => ItemPointerData], ["xs_heap_continue", 110, "bool", 0], ["xs_heapfetch", 112, "ptr", 0], ["xs_recheck", 120, "bool", 0], ["xs_orderbyvals", 128, "ptr", 0], ["xs_orderbynulls", 136, "ptr", 0], ["xs_recheckorderby", 144, "bool", 0], ["parallel_scan", 152, "ptr", 0]];
}

/** Generic structure for parallel scans */
export class ParallelIndexScanDescData extends bare(RelFileLocator) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** physical index relation to scan */
  get ps_indexlocator(): RelFileLocator { return new RelFileLocator(this.$m, this.$o + 12); }
  set ps_indexlocator(v: RelFileLocator) { this.ps_indexlocator.$set(v); }
  /** Offset to am-specific structure */
  get ps_offset_am(): number { return this.$m.getUn64(this.$o + 24); }
  set ps_offset_am(v: number) { this.$m.setUn64(this.$o + 24, v); }
  ps_snapshot_data$at(i: number): number { return this.$m.getI8(this.$o + 32 + i); }
  ps_snapshot_data$put(i: number, v: number): number { this.$m.setI8(this.$o + 32 + i, v); return v; }
  get ps_snapshot_data(): Ptr { return new Ptr(this.$m, this.$o + 32); }
  set ps_snapshot_data(v: Ptr) { setArr(this.ps_snapshot_data, v, -1); }
  static of(p: any): ParallelIndexScanDescData { return p === null || p.constructor === ParallelIndexScanDescData ? p : p.$m !== undefined ? new ParallelIndexScanDescData(p.$m, p.$o) : asView(ParallelIndexScanDescData, p); }
  static at(p: Ptr, i: number): ParallelIndexScanDescData { return new ParallelIndexScanDescData(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): ParallelIndexScanDescData { return new ParallelIndexScanDescData(p.$m, p.$o + n); }
  static alloc(n: number = 32): ParallelIndexScanDescData { const o = reserve(n); return new ParallelIndexScanDescData(reserved, o); }
  static palloc(n: number = 32): ParallelIndexScanDescData { const o = allocator.take(allocator.current(), n); return new ParallelIndexScanDescData(reserved, o); }
  static $size = 32;
}

/** Struct for storage-or-index scans of system tables */
export class SysScanDescData extends Struct {
  /** catalog being scanned */
  heap_rel: RelationData = null;
  /** NULL if doing heap scan */
  irel: RelationData = null;
  /** only valid in storage-scan case */
  scan: TableScanDescData = null;
  /** only valid in index-scan case */
  iscan: IndexScanDescData = null;
  /** snapshot to unregister at end of scan */
  snapshot: SnapshotData = null;
  slot: TupleTableSlot = null;
  $copy(s: any): void { this.heap_rel = s.heap_rel; this.irel = s.irel; this.scan = s.scan; this.iscan = s.iscan; this.snapshot = s.snapshot; this.slot = s.slot; }
  $clear(): void { this.heap_rel = null; this.irel = null; this.scan = null; this.iscan = null; this.snapshot = null; this.slot = null; }
  static at(p: SysScanDescData, i: number): SysScanDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["heap_rel", 0, "ptr", 0], ["irel", 8, "ptr", 0], ["scan", 16, "ptr", 0], ["iscan", 24, "ptr", 0], ["snapshot", 32, "ptr", 0], ["slot", 40, "ptr", 0]];
}
