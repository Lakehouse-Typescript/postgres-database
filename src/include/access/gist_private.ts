import { IndexOrderByDistance } from './genam.ts';
import { GIST_SPLITVEC } from './gist.ts';
import { FmgrInfo } from '../fmgr.ts';
import { pairingheap_node } from '../lib/pairingheap.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, bare, elemAt, fieldBox, memset, newArray, numbers, owned, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { BufFile } from '../../backend/storage/file/buffile.ts';
import type { GistNSN } from './gist.ts';
import type { HeapTupleData } from './htup.ts';
import type { IndexTupleData } from './itup.ts';
import type { TupleDescData } from './tupdesc.ts';
import type { pairingheap } from '../lib/pairingheap.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelationData } from '../utils/rel.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const GIST_DEFAULT_FILLFACTOR = 90;
export const GIST_MIN_FILLFACTOR = 10;
export const GIST_ROOT_BLKNO = 0;
export const GIST_MAX_SPLIT_PAGES = 75;
export const GIST_UNLOCK = 0;
export const GIST_SHARE = 1;
export const GIST_EXCLUSIVE = 3;
export const BUFFER_PAGE_DATA_OFFSET = 8;
export const GiSTPageSize = 8152;

/** GiSTOptions->buffering_mode values */

export const GIST_OPTION_BUFFERING_AUTO: number = 0;
export const GIST_OPTION_BUFFERING_ON: number = 1;
export const GIST_OPTION_BUFFERING_OFF: number = 2;
export type GistOptBufferingMode = number;

export class GISTNodeBufferPage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get prev(): BlockNumber { return this.$m.getU32(this.$o); }
  set prev(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  get freespace(): number { return this.$m.getU32(this.$o + 4); }
  set freespace(v: number) { this.$m.setU32(this.$o + 4, v); }
  tupledata$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  tupledata$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get tupledata(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set tupledata(v: Ptr) { setArr(this.tupledata, v, -1); }
  static of(p: any): GISTNodeBufferPage { return p === null || p.constructor === GISTNodeBufferPage ? p : p.$m !== undefined ? new GISTNodeBufferPage(p.$m, p.$o) : asView(GISTNodeBufferPage, p); }
  static at(p: Ptr, i: number): GISTNodeBufferPage { return new GISTNodeBufferPage(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): GISTNodeBufferPage { return new GISTNodeBufferPage(p.$m, p.$o + n); }
  static alloc(n: number = 8): GISTNodeBufferPage { const o = reserve(n); return new GISTNodeBufferPage(reserved, o); }
  static palloc(n: number = 8): GISTNodeBufferPage { const o = allocator.take(allocator.current(), n); return new GISTNodeBufferPage(reserved, o); }
  static $size = 8;
}

/**
 * GISTSTATE: information needed for any GiST index operation
 *
 * This struct retains call info for the index's opclass-specific support
 * functions (per index column), plus the index's tuple descriptor.
 *
 * scanCxt holds the GISTSTATE itself as well as any data that lives for the
 * lifetime of the index operation.  We pass this to the support functions
 * via fn_mcxt, so that they can store scan-lifespan data in it.  The
 * functions are invoked in tempCxt, which is typically short-lifespan
 * (that is, it's reset after each tuple).  However, tempCxt can be the same
 * as scanCxt if we're not bothering with per-tuple context resets.
 */
export class GISTSTATE extends Struct {
  /** context for scan-lifespan data */
  scanCxt: MemoryContextData = null;
  /** short-term context for calling functions */
  tempCxt: MemoryContextData = null;
  /** index's tuple descriptor */
  leafTupdesc: TupleDescData = null;
  nonLeafTupdesc: TupleDescData = null;
  fetchTupdesc: TupleDescData = null;
  consistentFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  unionFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  compressFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  decompressFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  penaltyFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  picksplitFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  equalFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  distanceFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  fetchFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  supportCollation: Arr<Oid> = numbers(Uint32Array, 32);
  $copy(s: any): void { this.scanCxt = s.scanCxt; this.tempCxt = s.tempCxt; this.leafTupdesc = s.leafTupdesc; this.nonLeafTupdesc = s.nonLeafTupdesc; this.fetchTupdesc = s.fetchTupdesc; setArr(this.consistentFn, s.consistentFn, 32); setArr(this.unionFn, s.unionFn, 32); setArr(this.compressFn, s.compressFn, 32); setArr(this.decompressFn, s.decompressFn, 32); setArr(this.penaltyFn, s.penaltyFn, 32); setArr(this.picksplitFn, s.picksplitFn, 32); setArr(this.equalFn, s.equalFn, 32); setArr(this.distanceFn, s.distanceFn, 32); setArr(this.fetchFn, s.fetchFn, 32); setArr(this.supportCollation, s.supportCollation, 32); }
  $clear(): void { this.scanCxt = null; this.tempCxt = null; this.leafTupdesc = null; this.nonLeafTupdesc = null; this.fetchTupdesc = null; zeroArr(this.consistentFn, "obj", 32, null); zeroArr(this.unionFn, "obj", 32, null); zeroArr(this.compressFn, "obj", 32, null); zeroArr(this.decompressFn, "obj", 32, null); zeroArr(this.penaltyFn, "obj", 32, null); zeroArr(this.picksplitFn, "obj", 32, null); zeroArr(this.equalFn, "obj", 32, null); zeroArr(this.distanceFn, "obj", 32, null); zeroArr(this.fetchFn, "obj", 32, null); zeroArr(this.supportCollation, "u32", 32, null); }
  static at(p: GISTSTATE, i: number): GISTSTATE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 13992;
  static $layout: Layout = [["scanCxt", 0, "ptr", 0], ["tempCxt", 8, "ptr", 0], ["leafTupdesc", 16, "ptr", 0], ["nonLeafTupdesc", 24, "ptr", 0], ["fetchTupdesc", 32, "ptr", 0], ["consistentFn", 40, "obj[]", 32, () => FmgrInfo], ["unionFn", 1576, "obj[]", 32, () => FmgrInfo], ["compressFn", 3112, "obj[]", 32, () => FmgrInfo], ["decompressFn", 4648, "obj[]", 32, () => FmgrInfo], ["penaltyFn", 6184, "obj[]", 32, () => FmgrInfo], ["picksplitFn", 7720, "obj[]", 32, () => FmgrInfo], ["equalFn", 9256, "obj[]", 32, () => FmgrInfo], ["distanceFn", 10792, "obj[]", 32, () => FmgrInfo], ["fetchFn", 12328, "obj[]", 32, () => FmgrInfo], ["supportCollation", 13864, "u32[]", 32]];
}

/** Individual heap tuple to be visited */
export class GISTSearchHeapItem extends Struct {
  heapPtr: ItemPointerData = ItemPointerData.alloc();
  /** T if quals must be rechecked */
  recheck: boolean = false;
  /** T if distances must be rechecked */
  recheckDistances: boolean = false;
  recontup: HeapTupleData = null;
  offnum: OffsetNumber = 0;
  $copy(s: any): void { this.heapPtr.$set(s.heapPtr); this.recheck = s.recheck; this.recheckDistances = s.recheckDistances; this.recontup = s.recontup; this.offnum = s.offnum; }
  $clear(): void { memset(this.heapPtr, 0, ItemPointerData.$size); this.recheck = false; this.recheckDistances = false; this.recontup = null; this.offnum = 0; }
  static at(p: GISTSearchHeapItem, i: number): GISTSearchHeapItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["heapPtr", 0, "mem", 0, () => ItemPointerData], ["recheck", 6, "bool", 0], ["recheckDistances", 7, "bool", 0], ["recontup", 8, "ptr", 0], ["offnum", 16, "u16", 0]];
}

/** Unvisited item, either index page or heap tuple */
export class GISTSearchItem extends Struct {
  phNode: pairingheap_node = owned(new pairingheap_node(), this);
  /** index page number, or InvalidBlockNumber */
  blkno: BlockNumber = 0;
  data: GISTSearchItem_data = new GISTSearchItem_data();
  distances: IndexOrderByDistance[] = null;
  $copy(s: any): void { this.phNode.$set(s.phNode); this.blkno = s.blkno; this.data.$set(s.data); }
  $clear(): void { this.phNode.$zero(); this.blkno = 0; this.data.$zero(); }
  static at(p: GISTSearchItem, i: number): GISTSearchItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["phNode", 0, "obj", 0, () => pairingheap_node], ["blkno", 24, "u32", 0], ["data", 32, "obj", 0, () => GISTSearchItem_data], ["distances", 56, "obj[]", -1, () => IndexOrderByDistance]];
}

export class GISTSearchItem_data extends Struct {
  /** parent page's LSN, if index page */
  parentlsn$v: GistNSN = 0;
  parentlsn$p: Arr<GistNSN> = null;
  get parentlsn(): GistNSN { const p = this.parentlsn$p; return p === null ? this.parentlsn$v : p[0]; }
  set parentlsn(v: GistNSN) { const p = this.parentlsn$p; if (p === null) this.parentlsn$v = v; else p[0] = v; }
  get parentlsn$(): Arr<GistNSN> { return (this.parentlsn$p ??= fieldBox(this.parentlsn$v, "un64")); }
  /** heap info, if heap tuple */
  $heap: GISTSearchHeapItem = undefined;
  get heap(): GISTSearchHeapItem { return (this.$heap ??= new GISTSearchHeapItem()); }
  set heap(v: GISTSearchHeapItem) { this.heap.$set(v); }
  $copy(s: any): void { this.parentlsn = s.parentlsn; if (s.$heap !== undefined) this.heap.$set(s.$heap); }
  $clear(): void { this.parentlsn = 0; this.$heap = undefined; }
  static at(p: GISTSearchItem_data, i: number): GISTSearchItem_data { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["parentlsn", 0, "un64", 0], ["heap", 0, "lazy", 0]];
}

/** GISTScanOpaqueData: private state for a scan of a GiST index */
export class GISTScanOpaqueData extends Struct {
  /** index information, see above */
  giststate: GISTSTATE = null;
  /** datatypes of ORDER BY expressions */
  orderByTypes: Arr<Oid> = null;
  /** queue of unvisited items */
  queue: pairingheap = null;
  /** context holding the queue */
  queueCxt: MemoryContextData = null;
  /** false if qual can never be satisfied */
  qual_ok: boolean = false;
  /** true until first gistgettuple call */
  firstCall: boolean = false;
  /** output area for gistindex_keytest */
  distances: IndexOrderByDistance = null;
  /** offset numbers of killed items */
  killedItems: Arr<OffsetNumber> = null;
  /** number of currently stored items */
  numKilled: number = 0;
  /** current number of block */
  curBlkno: BlockNumber = 0;
  /** pos in the WAL stream when page was read */
  curPageLSN: GistNSN = 0;
  pageData: GISTSearchHeapItem[] = allocArray(GISTSearchHeapItem, 1024);
  /** number of valid items in array */
  nPageData: OffsetNumber = 0;
  /** next item to return */
  curPageData: OffsetNumber = 0;
  pageDataCxt: MemoryContextData = null;
  $copy(s: any): void { this.giststate = s.giststate; this.orderByTypes = s.orderByTypes; this.queue = s.queue; this.queueCxt = s.queueCxt; this.qual_ok = s.qual_ok; this.firstCall = s.firstCall; this.distances = s.distances; this.killedItems = s.killedItems; this.numKilled = s.numKilled; this.curBlkno = s.curBlkno; this.curPageLSN = s.curPageLSN; setArr(this.pageData, s.pageData, 1024); this.nPageData = s.nPageData; this.curPageData = s.curPageData; this.pageDataCxt = s.pageDataCxt; }
  $clear(): void { this.giststate = null; this.orderByTypes = null; this.queue = null; this.queueCxt = null; this.qual_ok = false; this.firstCall = false; this.distances = null; this.killedItems = null; this.numKilled = 0; this.curBlkno = 0; this.curPageLSN = 0; zeroArr(this.pageData, "obj", 1024, null); this.nPageData = 0; this.curPageData = 0; this.pageDataCxt = null; }
  static at(p: GISTScanOpaqueData, i: number): GISTScanOpaqueData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24664;
  static $layout: Layout = [["giststate", 0, "ptr", 0], ["orderByTypes", 8, "ptr", 0], ["queue", 16, "ptr", 0], ["queueCxt", 24, "ptr", 0], ["qual_ok", 32, "bool", 0], ["firstCall", 33, "bool", 0], ["distances", 40, "ptr", 0], ["killedItems", 48, "ptr", 0], ["numKilled", 56, "i32", 0], ["curBlkno", 60, "u32", 0], ["curPageLSN", 64, "un64", 0], ["pageData", 72, "obj[]", 1024, () => GISTSearchHeapItem], ["nPageData", 24648, "u16", 0], ["curPageData", 24650, "u16", 0], ["pageDataCxt", 24656, "ptr", 0]];
}

/** despite the name, gistxlogPage is not part of any xlog record */
export class gistxlogPage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get blkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set blkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** number of index tuples following */
  get num(): number { return this.$m.getI32(this.$o + 4); }
  set num(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): gistxlogPage { return p === null || p.constructor === gistxlogPage ? p : p.$m !== undefined ? new gistxlogPage(p.$m, p.$o) : asView(gistxlogPage, p); }
  static at(p: Ptr, i: number): gistxlogPage { return new gistxlogPage(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): gistxlogPage { return new gistxlogPage(p.$m, p.$o + n); }
  static alloc(n: number = 8): gistxlogPage { const o = reserve(n); return new gistxlogPage(reserved, o); }
  static palloc(n: number = 8): gistxlogPage { const o = allocator.take(allocator.current(), n); return new gistxlogPage(reserved, o); }
  static $size = 8;
}

/** SplitPageLayout - gistSplit function result */
export class SplitPageLayout extends Struct {
  block: gistxlogPage = gistxlogPage.alloc();
  list: IndexTupleData = null;
  lenlist$v: number = 0;
  lenlist$p: Arr<number> = null;
  get lenlist(): number { const p = this.lenlist$p; return p === null ? this.lenlist$v : p[0]; }
  set lenlist(v: number) { const p = this.lenlist$p; if (p === null) this.lenlist$v = v; else p[0] = v; }
  get lenlist$(): Arr<number> { return (this.lenlist$p ??= fieldBox(this.lenlist$v, "i32")); }
  /** union key for page */
  itup: IndexTupleData = null;
  /** to operate */
  page: Ptr = null;
  /** to write after all proceed */
  buffer: Buffer = 0;
  next: SplitPageLayout = null;
  $copy(s: any): void { this.block.$set(s.block); this.list = s.list; this.lenlist = s.lenlist; this.itup = s.itup; this.page = s.page; this.buffer = s.buffer; this.next = s.next; }
  $clear(): void { memset(this.block, 0, gistxlogPage.$size); this.list = null; this.lenlist = 0; this.itup = null; this.page = null; this.buffer = 0; this.next = null; }
  static at(p: SplitPageLayout, i: number): SplitPageLayout { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["block", 0, "mem", 0, () => gistxlogPage], ["list", 8, "ptr", 0], ["lenlist", 16, "i32", 0], ["itup", 24, "ptr", 0], ["page", 32, "ptr", 0], ["buffer", 40, "i32", 0], ["next", 48, "ptr", 0]];
}

/**
 * GISTInsertStack used for locking buffers and transfer arguments during
 * insertion
 */
export class GISTInsertStack extends Struct {
  blkno: BlockNumber = 0;
  buffer: Buffer = 0;
  page: Ptr = null;
  lsn: GistNSN = 0;
  retry_from_parent: boolean = false;
  downlinkoffnum$v: OffsetNumber = 0;
  downlinkoffnum$p: Arr<OffsetNumber> = null;
  get downlinkoffnum(): OffsetNumber { const p = this.downlinkoffnum$p; return p === null ? this.downlinkoffnum$v : p[0]; }
  set downlinkoffnum(v: OffsetNumber) { const p = this.downlinkoffnum$p; if (p === null) this.downlinkoffnum$v = v; else p[0] = v; }
  get downlinkoffnum$(): Arr<OffsetNumber> { return (this.downlinkoffnum$p ??= fieldBox(this.downlinkoffnum$v, "u16")); }
  parent: GISTInsertStack = null;
  $copy(s: any): void { this.blkno = s.blkno; this.buffer = s.buffer; this.page = s.page; this.lsn = s.lsn; this.retry_from_parent = s.retry_from_parent; this.downlinkoffnum = s.downlinkoffnum; this.parent = s.parent; }
  $clear(): void { this.blkno = 0; this.buffer = 0; this.page = null; this.lsn = 0; this.retry_from_parent = false; this.downlinkoffnum = 0; this.parent = null; }
  static at(p: GISTInsertStack, i: number): GISTInsertStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["blkno", 0, "u32", 0], ["buffer", 4, "i32", 0], ["page", 8, "ptr", 0], ["lsn", 16, "un64", 0], ["retry_from_parent", 24, "bool", 0], ["downlinkoffnum", 26, "u16", 0], ["parent", 32, "ptr", 0]];
}

/** Working state and results for multi-column split logic in gistsplit.c */
export class GistSplitVector extends bare(GIST_SPLITVEC) {
  spl_lattr: Arr<Datum> = newArray<Datum>(32, 0);
  spl_lisnull: Arr<boolean> = newArray(32, false);
  spl_rattr: Arr<Datum> = newArray<Datum>(32, 0);
  spl_risnull: Arr<boolean> = newArray(32, false);
  spl_dontcare: Arr<boolean> = null;
  constructor() { super(); this.spl_left = null; this.spl_nleft$v = 0; this.spl_nleft$p = null; this.spl_ldatum$v = 0; this.spl_ldatum$p = null; this.spl_ldatum_exists = false; this.spl_right = null; this.spl_nright$v = 0; this.spl_nright$p = null; this.spl_rdatum$v = 0; this.spl_rdatum$p = null; this.spl_rdatum_exists = false; }
  $copy(s: any): void { super.$copy(s); setArr(this.spl_lattr, s.spl_lattr, 32); setArr(this.spl_lisnull, s.spl_lisnull, 32); setArr(this.spl_rattr, s.spl_rattr, 32); setArr(this.spl_risnull, s.spl_risnull, 32); this.spl_dontcare = s.spl_dontcare; }
  $clear(): void { super.$clear(); zeroArr(this.spl_lattr, "datum", 32, null); zeroArr(this.spl_lisnull, "bool", 32, null); zeroArr(this.spl_rattr, "datum", 32, null); zeroArr(this.spl_risnull, "bool", 32, null); this.spl_dontcare = null; }
  static at(p: GistSplitVector, i: number): GistSplitVector { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 648;
  static $layout: Layout = [["spl_lattr", 64, "datum[]", 32], ["spl_lisnull", 320, "bool[]", 32], ["spl_rattr", 352, "datum[]", 32], ["spl_risnull", 608, "bool[]", 32], ["spl_dontcare", 640, "ptr", 0]];
}

export class GISTInsertState extends Struct {
  r: RelationData = null;
  heapRel: RelationData = null;
  /** free space to be left */
  freespace: number = 0;
  is_build: boolean = false;
  stack: GISTInsertStack = null;
  $copy(s: any): void { this.r = s.r; this.heapRel = s.heapRel; this.freespace = s.freespace; this.is_build = s.is_build; this.stack = s.stack; }
  $clear(): void { this.r = null; this.heapRel = null; this.freespace = 0; this.is_build = false; this.stack = null; }
  static at(p: GISTInsertState, i: number): GISTInsertState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["r", 0, "ptr", 0], ["heapRel", 8, "ptr", 0], ["freespace", 16, "un64", 0], ["is_build", 24, "bool", 0], ["stack", 32, "ptr", 0]];
}

/**
 * A buffer attached to an internal node, used when building an index in
 * buffering mode.
 */
export class GISTNodeBuffer extends Struct {
  /** index block # this buffer is for */
  nodeBlocknum: BlockNumber = 0;
  /** current # of blocks occupied by buffer */
  blocksCount: number = 0;
  /** temporary file block # */
  pageBlocknum: BlockNumber = 0;
  /** in-memory buffer page */
  pageBuffer: GISTNodeBufferPage = null;
  queuedForEmptying: boolean = false;
  isTemp: boolean = false;
  /** 0 == leaf */
  level: number = 0;
  $copy(s: any): void { this.nodeBlocknum = s.nodeBlocknum; this.blocksCount = s.blocksCount; this.pageBlocknum = s.pageBlocknum; this.pageBuffer = s.pageBuffer; this.queuedForEmptying = s.queuedForEmptying; this.isTemp = s.isTemp; this.level = s.level; }
  $clear(): void { this.nodeBlocknum = 0; this.blocksCount = 0; this.pageBlocknum = 0; this.pageBuffer = null; this.queuedForEmptying = false; this.isTemp = false; this.level = 0; }
  static at(p: GISTNodeBuffer, i: number): GISTNodeBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["nodeBlocknum", 0, "u32", 0], ["blocksCount", 4, "i32", 0], ["pageBlocknum", 8, "u32", 0], ["pageBuffer", 16, "ptr", 0], ["queuedForEmptying", 24, "bool", 0], ["isTemp", 25, "bool", 0], ["level", 28, "i32", 0]];
}

/** Data structure with general information about build buffers. */
export class GISTBuildBuffers extends Struct {
  context: MemoryContextData = null;
  /** Temporary file to store buffers in */
  pfile: BufFile = null;
  /** Current size of the temporary file */
  nFileBlocks: number = 0;
  freeBlocks: Arr<number> = null;
  /** # of currently free blocks in the array */
  nFreeBlocks: number = 0;
  /** current allocated length of the array */
  freeBlocksLen: number = 0;
  nodeBuffersTab: HTAB = null;
  bufferEmptyingQueue: List = null;
  levelStep: number = 0;
  pagesPerBuffer: number = 0;
  buffersOnLevels: Arr<List> = null;
  buffersOnLevelsLen: number = 0;
  loadedBuffers: Arr<GISTNodeBuffer> = null;
  /** # of entries in loadedBuffers */
  loadedBuffersCount: number = 0;
  /** allocated size of loadedBuffers */
  loadedBuffersLen: number = 0;
  rootlevel: number = 0;
  $copy(s: any): void { this.context = s.context; this.pfile = s.pfile; this.nFileBlocks = s.nFileBlocks; this.freeBlocks = s.freeBlocks; this.nFreeBlocks = s.nFreeBlocks; this.freeBlocksLen = s.freeBlocksLen; this.nodeBuffersTab = s.nodeBuffersTab; this.bufferEmptyingQueue = s.bufferEmptyingQueue; this.levelStep = s.levelStep; this.pagesPerBuffer = s.pagesPerBuffer; this.buffersOnLevels = s.buffersOnLevels; this.buffersOnLevelsLen = s.buffersOnLevelsLen; this.loadedBuffers = s.loadedBuffers; this.loadedBuffersCount = s.loadedBuffersCount; this.loadedBuffersLen = s.loadedBuffersLen; this.rootlevel = s.rootlevel; }
  $clear(): void { this.context = null; this.pfile = null; this.nFileBlocks = 0; this.freeBlocks = null; this.nFreeBlocks = 0; this.freeBlocksLen = 0; this.nodeBuffersTab = null; this.bufferEmptyingQueue = null; this.levelStep = 0; this.pagesPerBuffer = 0; this.buffersOnLevels = null; this.buffersOnLevelsLen = 0; this.loadedBuffers = null; this.loadedBuffersCount = 0; this.loadedBuffersLen = 0; this.rootlevel = 0; }
  static at(p: GISTBuildBuffers, i: number): GISTBuildBuffers { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["context", 0, "ptr", 0], ["pfile", 8, "ptr", 0], ["nFileBlocks", 16, "n64", 0], ["freeBlocks", 24, "ptr", 0], ["nFreeBlocks", 32, "i32", 0], ["freeBlocksLen", 36, "i32", 0], ["nodeBuffersTab", 40, "ptr", 0], ["bufferEmptyingQueue", 48, "ptr", 0], ["levelStep", 56, "i32", 0], ["pagesPerBuffer", 60, "i32", 0], ["buffersOnLevels", 64, "ptr", 0], ["buffersOnLevelsLen", 72, "i32", 0], ["loadedBuffers", 80, "ptr", 0], ["loadedBuffersCount", 88, "i32", 0], ["loadedBuffersLen", 92, "i32", 0], ["rootlevel", 96, "i32", 0]];
}

/** Storage type for GiST's reloptions */
export class GiSTOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** page fill factor in percent (0..100) */
  get fillfactor(): number { return this.$m.getI32(this.$o + 4); }
  set fillfactor(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** buffering build mode */
  get buffering_mode(): GistOptBufferingMode { return this.$m.getI32(this.$o + 8); }
  set buffering_mode(v: GistOptBufferingMode) { this.$m.setI32(this.$o + 8, v); }
  static of(p: any): GiSTOptions { return p === null || p.constructor === GiSTOptions ? p : p.$m !== undefined ? new GiSTOptions(p.$m, p.$o) : asView(GiSTOptions, p); }
  static at(p: Ptr, i: number): GiSTOptions { return new GiSTOptions(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): GiSTOptions { return new GiSTOptions(p.$m, p.$o + n); }
  static alloc(n: number = 12): GiSTOptions { const o = reserve(n); return new GiSTOptions(reserved, o); }
  static palloc(n: number = 12): GiSTOptions { const o = allocator.take(allocator.current(), n); return new GiSTOptions(reserved, o); }
  static $size = 12;
}

/** A List of these is returned from gistplacetopage() in *splitinfo */
export class GISTPageSplitInfo extends Struct {
  /** the split page "half" */
  buf: Buffer = 0;
  /** downlink for this half. */
  downlink$v: IndexTupleData = null;
  downlink$p: Arr<IndexTupleData> = null;
  get downlink(): IndexTupleData { const p = this.downlink$p; return p === null ? this.downlink$v : p[0]; }
  set downlink(v: IndexTupleData) { const p = this.downlink$p; if (p === null) this.downlink$v = v; else p[0] = v; }
  get downlink$(): Arr<IndexTupleData> { return (this.downlink$p ??= fieldBox(this.downlink$v, "ptr")); }
  $copy(s: any): void { this.buf = s.buf; this.downlink = s.downlink; }
  $clear(): void { this.buf = 0; this.downlink = null; }
  static at(p: GISTPageSplitInfo, i: number): GISTPageSplitInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["buf", 0, "i32", 0], ["downlink", 8, "ptr", 0]];
}
