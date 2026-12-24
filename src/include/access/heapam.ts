import { HeapTupleData } from './htup.ts';
import { IndexFetchTableData, TableScanDescData, TableScanDescData_st } from './relscan.ts';
import { Arr, Layout, Ptr, Struct, allocArray, bare, elemAt, fieldBox, newArray, numbers, setArr, zeroArr } from '../../runtime/c.ts';
import type { ReadStream } from '../../backend/storage/aio/read_stream.ts';
import type { BufferAccessStrategyData } from '../../backend/storage/buffer/freelist.ts';
import type { GlobalVisState } from '../../backend/storage/ipc/procarray.ts';
import type { ParallelBlockTableScanWorkerData } from './relscan.ts';
import type { ScanDirection } from './sdir.ts';
import type { MultiXactId, TransactionId } from '../c.ts';
import type { VacuumCutoffs } from '../commands/vacuum.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelationData } from '../utils/rel.ts';

export const HEAP_INSERT_SPECULATIVE = 16;
export const HEAP_INSERT_FROZEN = 4;
export const HEAP_INSERT_NO_LOGICAL = 8;
export const HEAP_FREEZE_CHECK_XMIN_COMMITTED = 1;
export const HEAP_FREEZE_CHECK_XMAX_ABORTED = 2;
export const HEAP_INSERT_SKIP_FSM = 2;
export const HEAP_PAGE_PRUNE_ALLOW_FAST_PATH = 4;
export const HEAP_PAGE_PRUNE_SET_VM = 8;
export const HEAP_PAGE_PRUNE_MARK_UNUSED_NOW = 1;
export const HEAP_PAGE_PRUNE_FREEZE = 2;

/** Result codes for HeapTupleSatisfiesVacuum */

export const HEAPTUPLE_DEAD: number = 0;
export const HEAPTUPLE_LIVE: number = 1;
export const HEAPTUPLE_RECENTLY_DEAD: number = 2;
export const HEAPTUPLE_INSERT_IN_PROGRESS: number = 3;
export const HEAPTUPLE_DELETE_IN_PROGRESS: number = 4;

/** 'reason' codes for heap_page_prune_and_freeze() */

export const PRUNE_ON_ACCESS: number = 0;
export const PRUNE_VACUUM_SCAN: number = 1;
export const PRUNE_VACUUM_CLEANUP: number = 2;
export type HTSV_Result = number;
export type PruneReason = number;

/** Descriptor for heap table scans. */
export class HeapScanDescData extends bare(TableScanDescData) {
  /** total number of blocks in rel */
  rs_nblocks: BlockNumber = 0;
  /** block # to start at */
  rs_startblock: BlockNumber = 0;
  /** max number of blocks to scan */
  rs_numblocks: BlockNumber = 0;
  /** false = scan not init'd yet */
  rs_inited: boolean = false;
  /** current offset # in non-page-at-a-time mode */
  rs_coffset: OffsetNumber = 0;
  /** current block # in scan, if any */
  rs_cblock: BlockNumber = 0;
  /** current buffer in scan, if any */
  rs_cbuf: Buffer = 0;
  /** access strategy for reads */
  rs_strategy: BufferAccessStrategyData = null;
  /** current tuple in scan, if any */
  rs_ctup: HeapTupleData = new HeapTupleData();
  rs_read_stream: ReadStream = null;
  rs_dir: ScanDirection = 0;
  rs_prefetch_block: BlockNumber = 0;
  rs_parallelworkerdata: ParallelBlockTableScanWorkerData = null;
  rs_vmbuffer$v: Buffer = 0;
  rs_vmbuffer$p: Arr<Buffer> = null;
  get rs_vmbuffer(): Buffer { const p = this.rs_vmbuffer$p; return p === null ? this.rs_vmbuffer$v : p[0]; }
  set rs_vmbuffer(v: Buffer) { const p = this.rs_vmbuffer$p; if (p === null) this.rs_vmbuffer$v = v; else p[0] = v; }
  get rs_vmbuffer$(): Arr<Buffer> { return (this.rs_vmbuffer$p ??= fieldBox(this.rs_vmbuffer$v, "i32")); }
  /** current tuple's index in vistuples */
  rs_cindex: number = 0;
  /** the page these tuples are on */
  page$: Ptr = null;
  /** number of visible tuples on page */
  rs_ntuples: number = 0;
  /** their offsets */
  rs_vistuples: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  constructor() { super(); this.rs_rd = null; this.rs_snapshot = null; this.rs_nkeys = 0; this.rs_key = null; this.st = new TableScanDescData_st(); this.rs_flags = 0; this.rs_parallel = null; this.rs_instrument = null; }
  $copy(s: any): void { super.$copy(s); this.rs_nblocks = s.rs_nblocks; this.rs_startblock = s.rs_startblock; this.rs_numblocks = s.rs_numblocks; this.rs_inited = s.rs_inited; this.rs_coffset = s.rs_coffset; this.rs_cblock = s.rs_cblock; this.rs_cbuf = s.rs_cbuf; this.rs_strategy = s.rs_strategy; this.rs_ctup.$set(s.rs_ctup); this.rs_read_stream = s.rs_read_stream; this.rs_dir = s.rs_dir; this.rs_prefetch_block = s.rs_prefetch_block; this.rs_parallelworkerdata = s.rs_parallelworkerdata; this.rs_vmbuffer = s.rs_vmbuffer; this.rs_cindex = s.rs_cindex; this.rs_ntuples = s.rs_ntuples; setArr(this.rs_vistuples, s.rs_vistuples, 291); }
  $clear(): void { super.$clear(); this.rs_nblocks = 0; this.rs_startblock = 0; this.rs_numblocks = 0; this.rs_inited = false; this.rs_coffset = 0; this.rs_cblock = 0; this.rs_cbuf = 0; this.rs_strategy = null; this.rs_ctup.$zero(); this.rs_read_stream = null; this.rs_dir = 0; this.rs_prefetch_block = 0; this.rs_parallelworkerdata = null; this.rs_vmbuffer = 0; this.rs_cindex = 0; this.rs_ntuples = 0; zeroArr(this.rs_vistuples, "u16", 291, null); }
  static at(p: HeapScanDescData, i: number): HeapScanDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 752;
  static $layout: Layout = [["rs_nblocks", 72, "u32", 0], ["rs_startblock", 76, "u32", 0], ["rs_numblocks", 80, "u32", 0], ["rs_inited", 84, "bool", 0], ["rs_coffset", 86, "u16", 0], ["rs_cblock", 88, "u32", 0], ["rs_cbuf", 92, "i32", 0], ["rs_strategy", 96, "ptr", 0], ["rs_ctup", 104, "obj", 0, () => HeapTupleData], ["rs_read_stream", 128, "ptr", 0], ["rs_dir", 136, "e32", 0], ["rs_prefetch_block", 140, "u32", 0], ["rs_parallelworkerdata", 144, "ptr", 0], ["rs_vmbuffer", 152, "i32", 0], ["rs_cindex", 156, "u32", 0], ["rs_ntuples", 160, "u32", 0], ["rs_vistuples", 164, "u16[]", 291]];
}

export class BitmapHeapScanDescData extends bare(HeapScanDescData) {
  constructor() { super(); this.rs_rd = null; this.rs_snapshot = null; this.rs_nkeys = 0; this.rs_key = null; this.st = new TableScanDescData_st(); this.rs_flags = 0; this.rs_parallel = null; this.rs_instrument = null; this.rs_nblocks = 0; this.rs_startblock = 0; this.rs_numblocks = 0; this.rs_inited = false; this.rs_coffset = 0; this.rs_cblock = 0; this.rs_cbuf = 0; this.rs_strategy = null; this.rs_ctup = new HeapTupleData(); this.rs_read_stream = null; this.rs_dir = 0; this.rs_prefetch_block = 0; this.rs_parallelworkerdata = null; this.rs_vmbuffer$v = 0; this.rs_vmbuffer$p = null; this.rs_cindex = 0; this.rs_ntuples = 0; this.rs_vistuples = numbers(Uint16Array, 291); }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: BitmapHeapScanDescData, i: number): BitmapHeapScanDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 752;
  static $layout: Layout = [];
}

/** Descriptor for fetches from heap via an index. */
export class IndexFetchHeapData extends bare(IndexFetchTableData) {
  xs_cbuf: Buffer = 0;
  xs_blk: BlockNumber = 0;
  xs_vmbuffer$v: Buffer = 0;
  xs_vmbuffer$p: Arr<Buffer> = null;
  get xs_vmbuffer(): Buffer { const p = this.xs_vmbuffer$p; return p === null ? this.xs_vmbuffer$v : p[0]; }
  set xs_vmbuffer(v: Buffer) { const p = this.xs_vmbuffer$p; if (p === null) this.xs_vmbuffer$v = v; else p[0] = v; }
  get xs_vmbuffer$(): Arr<Buffer> { return (this.xs_vmbuffer$p ??= fieldBox(this.xs_vmbuffer$v, "i32")); }
  constructor() { super(); this.rel = null; this.flags = 0; }
  $copy(s: any): void { super.$copy(s); this.xs_cbuf = s.xs_cbuf; this.xs_blk = s.xs_blk; this.xs_vmbuffer = s.xs_vmbuffer; }
  $clear(): void { super.$clear(); this.xs_cbuf = 0; this.xs_blk = 0; this.xs_vmbuffer = 0; }
  static at(p: IndexFetchHeapData, i: number): IndexFetchHeapData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["xs_cbuf", 16, "i32", 0], ["xs_blk", 20, "u32", 0], ["xs_vmbuffer", 24, "i32", 0]];
}

/** heap_prepare_freeze_tuple state describing how to freeze a tuple */
export class HeapTupleFreeze extends Struct {
  xmax: TransactionId = 0;
  t_infomask2: number = 0;
  t_infomask: number = 0;
  frzflags: number = 0;
  checkflags: number = 0;
  offset: OffsetNumber = 0;
  $copy(s: any): void { this.xmax = s.xmax; this.t_infomask2 = s.t_infomask2; this.t_infomask = s.t_infomask; this.frzflags = s.frzflags; this.checkflags = s.checkflags; this.offset = s.offset; }
  $clear(): void { this.xmax = 0; this.t_infomask2 = 0; this.t_infomask = 0; this.frzflags = 0; this.checkflags = 0; this.offset = 0; }
  static at(p: HeapTupleFreeze, i: number): HeapTupleFreeze { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["xmax", 0, "u32", 0], ["t_infomask2", 4, "u16", 0], ["t_infomask", 6, "u16", 0], ["frzflags", 8, "u8", 0], ["checkflags", 9, "u8", 0], ["offset", 10, "u16", 0]];
}

/**
 * State used by VACUUM to track the details of freezing all eligible tuples
 * on a given heap page.
 *
 * VACUUM prepares freeze plans for each page via heap_prepare_freeze_tuple
 * calls (every tuple with storage gets its own call).  This page-level freeze
 * state is updated across each call, which ultimately determines whether or
 * not freezing the page is required.
 *
 * Aside from the basic question of whether or not freezing will go ahead, the
 * state also tracks the oldest extant XID/MXID in the table as a whole, for
 * the purposes of advancing relfrozenxid/relminmxid values in pg_class later
 * on.  Each heap_prepare_freeze_tuple call pushes NewRelfrozenXid and/or
 * NewRelminMxid back as required to avoid unsafe final pg_class values.  Any
 * and all unfrozen XIDs or MXIDs that remain after VACUUM finishes _must_
 * have values >= the final relfrozenxid/relminmxid values in pg_class.  This
 * includes XIDs that remain as MultiXact members from any tuple's xmax.
 *
 * When 'freeze_required' flag isn't set after all tuples are examined, the
 * final choice on freezing is made by vacuumlazy.c.  It can decide to trigger
 * freezing based on whatever criteria it deems appropriate.  However, it is
 * recommended that vacuumlazy.c avoid early freezing when freezing does not
 * enable setting the target page all-frozen in the visibility map afterwards.
 */
export class HeapPageFreeze extends Struct {
  freeze_required: boolean = false;
  FreezePageRelfrozenXid: TransactionId = 0;
  FreezePageRelminMxid: MultiXactId = 0;
  FreezePageConflictXid: TransactionId = 0;
  NoFreezePageRelfrozenXid$v: TransactionId = 0;
  NoFreezePageRelfrozenXid$p: Arr<TransactionId> = null;
  get NoFreezePageRelfrozenXid(): TransactionId { const p = this.NoFreezePageRelfrozenXid$p; return p === null ? this.NoFreezePageRelfrozenXid$v : p[0]; }
  set NoFreezePageRelfrozenXid(v: TransactionId) { const p = this.NoFreezePageRelfrozenXid$p; if (p === null) this.NoFreezePageRelfrozenXid$v = v; else p[0] = v; }
  get NoFreezePageRelfrozenXid$(): Arr<TransactionId> { return (this.NoFreezePageRelfrozenXid$p ??= fieldBox(this.NoFreezePageRelfrozenXid$v, "u32")); }
  NoFreezePageRelminMxid$v: MultiXactId = 0;
  NoFreezePageRelminMxid$p: Arr<MultiXactId> = null;
  get NoFreezePageRelminMxid(): MultiXactId { const p = this.NoFreezePageRelminMxid$p; return p === null ? this.NoFreezePageRelminMxid$v : p[0]; }
  set NoFreezePageRelminMxid(v: MultiXactId) { const p = this.NoFreezePageRelminMxid$p; if (p === null) this.NoFreezePageRelminMxid$v = v; else p[0] = v; }
  get NoFreezePageRelminMxid$(): Arr<MultiXactId> { return (this.NoFreezePageRelminMxid$p ??= fieldBox(this.NoFreezePageRelminMxid$v, "u32")); }
  $copy(s: any): void { this.freeze_required = s.freeze_required; this.FreezePageRelfrozenXid = s.FreezePageRelfrozenXid; this.FreezePageRelminMxid = s.FreezePageRelminMxid; this.FreezePageConflictXid = s.FreezePageConflictXid; this.NoFreezePageRelfrozenXid = s.NoFreezePageRelfrozenXid; this.NoFreezePageRelminMxid = s.NoFreezePageRelminMxid; }
  $clear(): void { this.freeze_required = false; this.FreezePageRelfrozenXid = 0; this.FreezePageRelminMxid = 0; this.FreezePageConflictXid = 0; this.NoFreezePageRelfrozenXid = 0; this.NoFreezePageRelminMxid = 0; }
  static at(p: HeapPageFreeze, i: number): HeapPageFreeze { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["freeze_required", 0, "bool", 0], ["FreezePageRelfrozenXid", 4, "u32", 0], ["FreezePageRelminMxid", 8, "u32", 0], ["FreezePageConflictXid", 12, "u32", 0], ["NoFreezePageRelfrozenXid", 16, "u32", 0], ["NoFreezePageRelminMxid", 20, "u32", 0]];
}

/** Input parameters to heap_page_prune_and_freeze() */
export class PruneFreezeParams extends Struct {
  /** relation containing buffer to be pruned */
  relation: RelationData = null;
  /** buffer to be pruned */
  buffer: Buffer = 0;
  vmbuffer: Buffer = 0;
  reason: PruneReason = 0;
  options: number = 0;
  vistest: GlobalVisState = null;
  cutoffs: VacuumCutoffs = null;
  $copy(s: any): void { this.relation = s.relation; this.buffer = s.buffer; this.vmbuffer = s.vmbuffer; this.reason = s.reason; this.options = s.options; this.vistest = s.vistest; this.cutoffs = s.cutoffs; }
  $clear(): void { this.relation = null; this.buffer = 0; this.vmbuffer = 0; this.reason = 0; this.options = 0; this.vistest = null; this.cutoffs = null; }
  static at(p: PruneFreezeParams, i: number): PruneFreezeParams { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["relation", 0, "ptr", 0], ["buffer", 8, "i32", 0], ["vmbuffer", 12, "i32", 0], ["reason", 16, "e32", 0], ["options", 20, "i32", 0], ["vistest", 24, "ptr", 0], ["cutoffs", 32, "ptr", 0]];
}

/** Per-page state returned by heap_page_prune_and_freeze() */
export class PruneFreezeResult extends Struct {
  /** Number of tuples deleted from the page */
  ndeleted: number = 0;
  /** Number of newly LP_DEAD items */
  nnewlpdead: number = 0;
  /** Number of tuples we froze */
  nfrozen: number = 0;
  live_tuples: number = 0;
  recently_dead_tuples: number = 0;
  newly_all_visible: boolean = false;
  newly_all_visible_frozen: boolean = false;
  newly_all_frozen: boolean = false;
  hastup: boolean = false;
  lpdead_items: number = 0;
  deadoffsets: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  $copy(s: any): void { this.ndeleted = s.ndeleted; this.nnewlpdead = s.nnewlpdead; this.nfrozen = s.nfrozen; this.live_tuples = s.live_tuples; this.recently_dead_tuples = s.recently_dead_tuples; this.newly_all_visible = s.newly_all_visible; this.newly_all_visible_frozen = s.newly_all_visible_frozen; this.newly_all_frozen = s.newly_all_frozen; this.hastup = s.hastup; this.lpdead_items = s.lpdead_items; setArr(this.deadoffsets, s.deadoffsets, 291); }
  $clear(): void { this.ndeleted = 0; this.nnewlpdead = 0; this.nfrozen = 0; this.live_tuples = 0; this.recently_dead_tuples = 0; this.newly_all_visible = false; this.newly_all_visible_frozen = false; this.newly_all_frozen = false; this.hastup = false; this.lpdead_items = 0; zeroArr(this.deadoffsets, "u16", 291, null); }
  static at(p: PruneFreezeResult, i: number): PruneFreezeResult { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 612;
  static $layout: Layout = [["ndeleted", 0, "i32", 0], ["nnewlpdead", 4, "i32", 0], ["nfrozen", 8, "i32", 0], ["live_tuples", 12, "i32", 0], ["recently_dead_tuples", 16, "i32", 0], ["newly_all_visible", 20, "bool", 0], ["newly_all_visible_frozen", 21, "bool", 0], ["newly_all_frozen", 22, "bool", 0], ["hastup", 23, "bool", 0], ["lpdead_items", 24, "i32", 0], ["deadoffsets", 28, "u16[]", 291]];
}

/**
 * Some of the input/output to/from HeapTupleSatisfiesMVCCBatch() is passed
 * via this struct, as otherwise the increased number of arguments to
 * HeapTupleSatisfiesMVCCBatch() leads to on-stack argument passing on x86-64,
 * which causes a small regression.
 */
export class BatchMVCCState extends Struct {
  tuples: HeapTupleData[] = allocArray(HeapTupleData, 291);
  visible: Arr<boolean> = newArray(291, false);
  $copy(s: any): void { setArr(this.tuples, s.tuples, 291); setArr(this.visible, s.visible, 291); }
  $clear(): void { zeroArr(this.tuples, "obj", 291, null); zeroArr(this.visible, "bool", 291, null); }
  static at(p: BatchMVCCState, i: number): BatchMVCCState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 7280;
  static $layout: Layout = [["tuples", 0, "obj[]", 291, () => HeapTupleData], ["visible", 6984, "bool[]", 291]];
}
