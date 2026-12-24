import { FmgrInfo } from '../fmgr.ts';
import { RBTNode, RBTreeIterator } from '../lib/rbtree.ts';
import { TBMIterateResult } from '../nodes/tidbitmap.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocator, asView, bare, elemAt, fieldBox, memset, newArray, numbers, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { RBTree } from '../../backend/lib/rbtree.ts';
import type { TBMPrivateIterator, TIDBitmap } from '../../backend/nodes/tidbitmap.ts';
import type { GinTernaryValue } from './gin.ts';
import type { GinNullCategory } from './ginblock.ts';
import type { IndexTupleData } from './itup.ts';
import type { StrategyNumber } from './stratnum.ts';
import type { TupleDescData } from './tupdesc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { Buffer } from '../storage/buf.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelationData } from '../utils/rel.ts';

export const GIN_SHARE = 1;
export const GIN_UNLOCK = 0;
export const GIN_EXCLUSIVE = 3;

/** Return codes for GinBtreeData.beginPlaceToPage method */

export const GPTP_NO_WORK: number = 0;
export const GPTP_INSERT: number = 1;
export const GPTP_SPLIT: number = 2;
export type GinPlaceToPageRC = number;

/** Storage type for GIN's reloptions */
export class GinOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** use fast updates? */
  get useFastUpdate(): boolean { return this.$m.getBool(this.$o + 4); }
  set useFastUpdate(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  /** maximum size of pending list */
  get pendingListCleanupSize(): number { return this.$m.getI32(this.$o + 8); }
  set pendingListCleanupSize(v: number) { this.$m.setI32(this.$o + 8, v); }
  static of(p: any): GinOptions { return p === null || p.constructor === GinOptions ? p : p.$m !== undefined ? new GinOptions(p.$m, p.$o) : asView(GinOptions, p); }
  static at(p: Ptr, i: number): GinOptions { return new GinOptions(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): GinOptions { return new GinOptions(p.$m, p.$o + n); }
  static alloc(n: number = 12): GinOptions { const o = reserve(n); return new GinOptions(reserved, o); }
  static palloc(n: number = 12): GinOptions { const o = allocator.take(allocator.current(), n); return new GinOptions(reserved, o); }
  static $size = 12;
}

/** GinState: working data structure describing the index being worked on */
export class GinState extends Struct {
  index: RelationData = null;
  /** true if single-column index */
  oneCol: boolean = false;
  origTupdesc: TupleDescData = null;
  tupdesc: Arr<TupleDescData> = newArray(32, null);
  compareFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  extractValueFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  extractQueryFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  consistentFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  triConsistentFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  /** optional method */
  comparePartialFn: FmgrInfo[] = allocArray(FmgrInfo, 32);
  canPartialMatch: Arr<boolean> = newArray(32, false);
  supportCollation: Arr<Oid> = numbers(Uint32Array, 32);
  $copy(s: any): void { this.index = s.index; this.oneCol = s.oneCol; this.origTupdesc = s.origTupdesc; setArr(this.tupdesc, s.tupdesc, 32); setArr(this.compareFn, s.compareFn, 32); setArr(this.extractValueFn, s.extractValueFn, 32); setArr(this.extractQueryFn, s.extractQueryFn, 32); setArr(this.consistentFn, s.consistentFn, 32); setArr(this.triConsistentFn, s.triConsistentFn, 32); setArr(this.comparePartialFn, s.comparePartialFn, 32); setArr(this.canPartialMatch, s.canPartialMatch, 32); setArr(this.supportCollation, s.supportCollation, 32); }
  $clear(): void { this.index = null; this.oneCol = false; this.origTupdesc = null; zeroArr(this.tupdesc, "ptr", 32, null); zeroArr(this.compareFn, "obj", 32, null); zeroArr(this.extractValueFn, "obj", 32, null); zeroArr(this.extractQueryFn, "obj", 32, null); zeroArr(this.consistentFn, "obj", 32, null); zeroArr(this.triConsistentFn, "obj", 32, null); zeroArr(this.comparePartialFn, "obj", 32, null); zeroArr(this.canPartialMatch, "bool", 32, null); zeroArr(this.supportCollation, "u32", 32, null); }
  static at(p: GinState, i: number): GinState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 9656;
  static $layout: Layout = [["index", 0, "ptr", 0], ["oneCol", 8, "bool", 0], ["origTupdesc", 16, "ptr", 0], ["tupdesc", 24, "ptr[]", 32], ["compareFn", 280, "obj[]", 32, () => FmgrInfo], ["extractValueFn", 1816, "obj[]", 32, () => FmgrInfo], ["extractQueryFn", 3352, "obj[]", 32, () => FmgrInfo], ["consistentFn", 4888, "obj[]", 32, () => FmgrInfo], ["triConsistentFn", 6424, "obj[]", 32, () => FmgrInfo], ["comparePartialFn", 7960, "obj[]", 32, () => FmgrInfo], ["canPartialMatch", 9496, "bool[]", 32], ["supportCollation", 9528, "u32[]", 32]];
}

export class GinBtreeStack extends Struct {
  blkno: BlockNumber = 0;
  buffer: Buffer = 0;
  off: OffsetNumber = 0;
  iptr: ItemPointerData = ItemPointerData.alloc();
  predictNumber: number = 0;
  parent: GinBtreeStack = null;
  $copy(s: any): void { this.blkno = s.blkno; this.buffer = s.buffer; this.off = s.off; this.iptr.$set(s.iptr); this.predictNumber = s.predictNumber; this.parent = s.parent; }
  $clear(): void { this.blkno = 0; this.buffer = 0; this.off = 0; memset(this.iptr, 0, ItemPointerData.$size); this.predictNumber = 0; this.parent = null; }
  static at(p: GinBtreeStack, i: number): GinBtreeStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["blkno", 0, "u32", 0], ["buffer", 4, "i32", 0], ["off", 8, "u16", 0], ["iptr", 10, "mem", 0, () => ItemPointerData], ["predictNumber", 16, "u32", 0], ["parent", 24, "ptr", 0]];
}

export class GinBtreeData extends Struct {
  findChildPage: (a0: GinBtreeData, a1: GinBtreeStack) => BlockNumber = null;
  getLeftMostChild: (a0: GinBtreeData, a1: Ptr) => BlockNumber = null;
  isMoveRight: (a0: GinBtreeData, a1: Ptr) => boolean = null;
  findItem: (a0: GinBtreeData, a1: GinBtreeStack) => boolean = null;
  findChildPtr: (a0: GinBtreeData, a1: Ptr, a2: BlockNumber, a3: OffsetNumber) => OffsetNumber = null;
  beginPlaceToPage: (a0: GinBtreeData, a1: Buffer, a2: GinBtreeStack, a3: any, a4: BlockNumber, a5: Arr<any>, a6: Arr<Ptr>, a7: Arr<Ptr>) => GinPlaceToPageRC = null;
  execPlaceToPage: (a0: GinBtreeData, a1: Buffer, a2: GinBtreeStack, a3: any, a4: BlockNumber, a5: any) => void = null;
  prepareDownlink: (a0: GinBtreeData, a1: Buffer) => any = null;
  fillRoot: (a0: GinBtreeData, a1: Ptr, a2: BlockNumber, a3: Ptr, a4: BlockNumber, a5: Ptr) => void = null;
  isData: boolean = false;
  index: RelationData = null;
  rootBlkno: BlockNumber = 0;
  /** not valid in a data scan */
  ginstate: GinState = null;
  fullScan: boolean = false;
  isBuild: boolean = false;
  entryAttnum: OffsetNumber = 0;
  entryKey: Datum = 0;
  entryCategory: GinNullCategory = 0;
  itemptr: ItemPointerData = ItemPointerData.alloc();
  $copy(s: any): void { this.findChildPage = s.findChildPage; this.getLeftMostChild = s.getLeftMostChild; this.isMoveRight = s.isMoveRight; this.findItem = s.findItem; this.findChildPtr = s.findChildPtr; this.beginPlaceToPage = s.beginPlaceToPage; this.execPlaceToPage = s.execPlaceToPage; this.prepareDownlink = s.prepareDownlink; this.fillRoot = s.fillRoot; this.isData = s.isData; this.index = s.index; this.rootBlkno = s.rootBlkno; this.ginstate = s.ginstate; this.fullScan = s.fullScan; this.isBuild = s.isBuild; this.entryAttnum = s.entryAttnum; this.entryKey = s.entryKey; this.entryCategory = s.entryCategory; this.itemptr.$set(s.itemptr); }
  $clear(): void { this.findChildPage = null; this.getLeftMostChild = null; this.isMoveRight = null; this.findItem = null; this.findChildPtr = null; this.beginPlaceToPage = null; this.execPlaceToPage = null; this.prepareDownlink = null; this.fillRoot = null; this.isData = false; this.index = null; this.rootBlkno = 0; this.ginstate = null; this.fullScan = false; this.isBuild = false; this.entryAttnum = 0; this.entryKey = 0; this.entryCategory = 0; memset(this.itemptr, 0, ItemPointerData.$size); }
  static at(p: GinBtreeData, i: number): GinBtreeData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["findChildPage", 0, "ptr", 0], ["getLeftMostChild", 8, "ptr", 0], ["isMoveRight", 16, "ptr", 0], ["findItem", 24, "ptr", 0], ["findChildPtr", 32, "ptr", 0], ["beginPlaceToPage", 40, "ptr", 0], ["execPlaceToPage", 48, "ptr", 0], ["prepareDownlink", 56, "ptr", 0], ["fillRoot", 64, "ptr", 0], ["isData", 72, "bool", 0], ["index", 80, "ptr", 0], ["rootBlkno", 88, "u32", 0], ["ginstate", 96, "ptr", 0], ["fullScan", 104, "bool", 0], ["isBuild", 105, "bool", 0], ["entryAttnum", 106, "u16", 0], ["entryKey", 112, "datum", 0], ["entryCategory", 120, "i8", 0], ["itemptr", 122, "mem", 0, () => ItemPointerData]];
}

/** This represents a tuple to be inserted to entry tree. */
export class GinBtreeEntryInsertData extends Struct {
  /** tuple to insert */
  entry: IndexTupleData = null;
  /** delete old tuple at same offset? */
  isDelete: boolean = false;
  $copy(s: any): void { this.entry = s.entry; this.isDelete = s.isDelete; }
  $clear(): void { this.entry = null; this.isDelete = false; }
  static at(p: GinBtreeEntryInsertData, i: number): GinBtreeEntryInsertData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["entry", 0, "ptr", 0], ["isDelete", 8, "bool", 0]];
}

/**
 * This represents an itempointer, or many itempointers, to be inserted to
 * a data (posting tree) leaf page
 */
export class GinBtreeDataLeafInsertData extends Struct {
  items: ItemPointerData = null;
  nitem: number = 0;
  curitem: number = 0;
  $copy(s: any): void { this.items = s.items; this.nitem = s.nitem; this.curitem = s.curitem; }
  $clear(): void { this.items = null; this.nitem = 0; this.curitem = 0; }
  static at(p: GinBtreeDataLeafInsertData, i: number): GinBtreeDataLeafInsertData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["items", 0, "ptr", 0], ["nitem", 8, "u32", 0], ["curitem", 12, "u32", 0]];
}

export class GinScanKeyData extends Struct {
  nentries: number = 0;
  nuserentries: number = 0;
  scanEntry: Arr<GinScanEntryData> = null;
  requiredEntries: Arr<GinScanEntryData> = null;
  nrequired: number = 0;
  additionalEntries: Arr<GinScanEntryData> = null;
  nadditional: number = 0;
  entryRes: Ptr = null;
  boolConsistentFn: (a0: GinScanKeyData) => boolean = null;
  triConsistentFn: (a0: GinScanKeyData) => GinTernaryValue = null;
  consistentFmgrInfo: FmgrInfo = null;
  triConsistentFmgrInfo: FmgrInfo = null;
  collation: Oid = 0;
  query: Datum = 0;
  queryValues: Arr<Datum> = null;
  queryCategories: Ptr = null;
  extra_data: Arr<any> = null;
  strategy: StrategyNumber = 0;
  searchMode: number = 0;
  attnum: OffsetNumber = 0;
  excludeOnly: boolean = false;
  curItem: ItemPointerData = ItemPointerData.alloc();
  curItemMatches: boolean = false;
  recheckCurItem$v: boolean = false;
  recheckCurItem$p: Arr<boolean> = null;
  get recheckCurItem(): boolean { const p = this.recheckCurItem$p; return p === null ? this.recheckCurItem$v : p[0]; }
  set recheckCurItem(v: boolean) { const p = this.recheckCurItem$p; if (p === null) this.recheckCurItem$v = v; else p[0] = v; }
  get recheckCurItem$(): Arr<boolean> { return (this.recheckCurItem$p ??= fieldBox(this.recheckCurItem$v, "bool")); }
  isFinished: boolean = false;
  $copy(s: any): void { this.nentries = s.nentries; this.nuserentries = s.nuserentries; this.scanEntry = s.scanEntry; this.requiredEntries = s.requiredEntries; this.nrequired = s.nrequired; this.additionalEntries = s.additionalEntries; this.nadditional = s.nadditional; this.entryRes = s.entryRes; this.boolConsistentFn = s.boolConsistentFn; this.triConsistentFn = s.triConsistentFn; this.consistentFmgrInfo = s.consistentFmgrInfo; this.triConsistentFmgrInfo = s.triConsistentFmgrInfo; this.collation = s.collation; this.query = s.query; this.queryValues = s.queryValues; this.queryCategories = s.queryCategories; this.extra_data = s.extra_data; this.strategy = s.strategy; this.searchMode = s.searchMode; this.attnum = s.attnum; this.excludeOnly = s.excludeOnly; this.curItem.$set(s.curItem); this.curItemMatches = s.curItemMatches; this.recheckCurItem = s.recheckCurItem; this.isFinished = s.isFinished; }
  $clear(): void { this.nentries = 0; this.nuserentries = 0; this.scanEntry = null; this.requiredEntries = null; this.nrequired = 0; this.additionalEntries = null; this.nadditional = 0; this.entryRes = null; this.boolConsistentFn = null; this.triConsistentFn = null; this.consistentFmgrInfo = null; this.triConsistentFmgrInfo = null; this.collation = 0; this.query = 0; this.queryValues = null; this.queryCategories = null; this.extra_data = null; this.strategy = 0; this.searchMode = 0; this.attnum = 0; this.excludeOnly = false; memset(this.curItem, 0, ItemPointerData.$size); this.curItemMatches = false; this.recheckCurItem = false; this.isFinished = false; }
  static at(p: GinScanKeyData, i: number): GinScanKeyData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 152;
  static $layout: Layout = [["nentries", 0, "u32", 0], ["nuserentries", 4, "u32", 0], ["scanEntry", 8, "ptr", 0], ["requiredEntries", 16, "ptr", 0], ["nrequired", 24, "i32", 0], ["additionalEntries", 32, "ptr", 0], ["nadditional", 40, "i32", 0], ["entryRes", 48, "ptr", 0], ["boolConsistentFn", 56, "ptr", 0], ["triConsistentFn", 64, "ptr", 0], ["consistentFmgrInfo", 72, "ptr", 0], ["triConsistentFmgrInfo", 80, "ptr", 0], ["collation", 88, "u32", 0], ["query", 96, "datum", 0], ["queryValues", 104, "ptr", 0], ["queryCategories", 112, "ptr", 0], ["extra_data", 120, "ptr", 0], ["strategy", 128, "u16", 0], ["searchMode", 132, "i32", 0], ["attnum", 136, "u16", 0], ["excludeOnly", 138, "bool", 0], ["curItem", 140, "mem", 0, () => ItemPointerData], ["curItemMatches", 146, "bool", 0], ["recheckCurItem", 147, "bool", 0], ["isFinished", 148, "bool", 0]];
}

export class GinScanEntryData extends Struct {
  queryKey: Datum = 0;
  queryCategory: GinNullCategory = 0;
  isPartialMatch: boolean = false;
  extra_data: any = null;
  strategy: StrategyNumber = 0;
  searchMode: number = 0;
  attnum: OffsetNumber = 0;
  buffer: Buffer = 0;
  curItem: ItemPointerData = ItemPointerData.alloc();
  matchBitmap: TIDBitmap = null;
  matchIterator: TBMPrivateIterator = null;
  matchResult: TBMIterateResult = TBMIterateResult.alloc();
  matchOffsets: Arr<OffsetNumber> = numbers(Uint16Array, 291);
  matchNtuples: number = 0;
  list: ItemPointerData = null;
  nlist$v: number = 0;
  nlist$p: Arr<number> = null;
  get nlist(): number { const p = this.nlist$p; return p === null ? this.nlist$v : p[0]; }
  set nlist(v: number) { const p = this.nlist$p; if (p === null) this.nlist$v = v; else p[0] = v; }
  get nlist$(): Arr<number> { return (this.nlist$p ??= fieldBox(this.nlist$v, "i32")); }
  offset: OffsetNumber = 0;
  isFinished: boolean = false;
  reduceResult: boolean = false;
  predictNumberResult: number = 0;
  btree: GinBtreeData = new GinBtreeData();
  $copy(s: any): void { this.queryKey = s.queryKey; this.queryCategory = s.queryCategory; this.isPartialMatch = s.isPartialMatch; this.extra_data = s.extra_data; this.strategy = s.strategy; this.searchMode = s.searchMode; this.attnum = s.attnum; this.buffer = s.buffer; this.curItem.$set(s.curItem); this.matchBitmap = s.matchBitmap; this.matchIterator = s.matchIterator; this.matchResult.$set(s.matchResult); setArr(this.matchOffsets, s.matchOffsets, 291); this.matchNtuples = s.matchNtuples; this.list = s.list; this.nlist = s.nlist; this.offset = s.offset; this.isFinished = s.isFinished; this.reduceResult = s.reduceResult; this.predictNumberResult = s.predictNumberResult; this.btree.$set(s.btree); }
  $clear(): void { this.queryKey = 0; this.queryCategory = 0; this.isPartialMatch = false; this.extra_data = null; this.strategy = 0; this.searchMode = 0; this.attnum = 0; this.buffer = 0; memset(this.curItem, 0, ItemPointerData.$size); this.matchBitmap = null; this.matchIterator = null; memset(this.matchResult, 0, TBMIterateResult.$size); zeroArr(this.matchOffsets, "u16", 291, null); this.matchNtuples = 0; this.list = null; this.nlist = 0; this.offset = 0; this.isFinished = false; this.reduceResult = false; this.predictNumberResult = 0; this.btree.$zero(); }
  static at(p: GinScanEntryData, i: number): GinScanEntryData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 824;
  static $layout: Layout = [["queryKey", 0, "datum", 0], ["queryCategory", 8, "i8", 0], ["isPartialMatch", 9, "bool", 0], ["extra_data", 16, "ptr", 0], ["strategy", 24, "u16", 0], ["searchMode", 28, "i32", 0], ["attnum", 32, "u16", 0], ["buffer", 36, "i32", 0], ["curItem", 40, "mem", 0, () => ItemPointerData], ["matchBitmap", 48, "ptr", 0], ["matchIterator", 56, "ptr", 0], ["matchResult", 64, "mem", 0, () => TBMIterateResult], ["matchOffsets", 80, "u16[]", 291], ["matchNtuples", 664, "i32", 0], ["list", 672, "ptr", 0], ["nlist", 680, "i32", 0], ["offset", 684, "u16", 0], ["isFinished", 686, "bool", 0], ["reduceResult", 687, "bool", 0], ["predictNumberResult", 688, "u32", 0], ["btree", 696, "obj", 0, () => GinBtreeData]];
}

export class GinScanOpaqueData extends Struct {
  tempCtx: MemoryContextData = null;
  ginstate: GinState = new GinState();
  /** one per scan qualifier expr */
  keys: GinScanKeyData = null;
  nkeys: number = 0;
  /** one per index search condition */
  entries: Arr<GinScanEntryData> = null;
  totalentries: number = 0;
  /** allocated length of entries[] */
  allocentries: number = 0;
  /** used to hold key and entry data */
  keyCtx: MemoryContextData = null;
  /** true if query is unsatisfiable */
  isVoidRes: boolean = false;
  $copy(s: any): void { this.tempCtx = s.tempCtx; this.ginstate.$set(s.ginstate); this.keys = s.keys; this.nkeys = s.nkeys; this.entries = s.entries; this.totalentries = s.totalentries; this.allocentries = s.allocentries; this.keyCtx = s.keyCtx; this.isVoidRes = s.isVoidRes; }
  $clear(): void { this.tempCtx = null; this.ginstate.$zero(); this.keys = null; this.nkeys = 0; this.entries = null; this.totalentries = 0; this.allocentries = 0; this.keyCtx = null; this.isVoidRes = false; }
  static at(p: GinScanOpaqueData, i: number): GinScanOpaqueData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 9712;
  static $layout: Layout = [["tempCtx", 0, "ptr", 0], ["ginstate", 8, "obj", 0, () => GinState], ["keys", 9664, "ptr", 0], ["nkeys", 9672, "u32", 0], ["entries", 9680, "ptr", 0], ["totalentries", 9688, "u32", 0], ["allocentries", 9692, "u32", 0], ["keyCtx", 9696, "ptr", 0], ["isVoidRes", 9704, "bool", 0]];
}

/** ginbulk.c */
export class GinEntryAccumulator extends bare(RBTNode) {
  key: Datum = 0;
  category: GinNullCategory = 0;
  attnum: OffsetNumber = 0;
  shouldSort: boolean = false;
  list: ItemPointerData = null;
  /** allocated size of list[] */
  maxcount: number = 0;
  /** current number of list[] entries */
  count: number = 0;
  constructor() { super(); this.color = 0; this.left = null; this.right = null; this.parent = null; }
  $copy(s: any): void { super.$copy(s); this.key = s.key; this.category = s.category; this.attnum = s.attnum; this.shouldSort = s.shouldSort; this.list = s.list; this.maxcount = s.maxcount; this.count = s.count; }
  $clear(): void { super.$clear(); this.key = 0; this.category = 0; this.attnum = 0; this.shouldSort = false; this.list = null; this.maxcount = 0; this.count = 0; }
  static at(p: GinEntryAccumulator, i: number): GinEntryAccumulator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["key", 32, "datum", 0], ["category", 40, "i8", 0], ["attnum", 42, "u16", 0], ["shouldSort", 44, "bool", 0], ["list", 48, "ptr", 0], ["maxcount", 56, "u32", 0], ["count", 60, "u32", 0]];
}

export class BuildAccumulator extends Struct {
  ginstate: GinState = null;
  allocatedMemory: number = 0;
  entryallocator: GinEntryAccumulator = null;
  eas_used: number = 0;
  tree: RBTree = null;
  tree_walk: RBTreeIterator = new RBTreeIterator();
  $copy(s: any): void { this.ginstate = s.ginstate; this.allocatedMemory = s.allocatedMemory; this.entryallocator = s.entryallocator; this.eas_used = s.eas_used; this.tree = s.tree; this.tree_walk.$set(s.tree_walk); }
  $clear(): void { this.ginstate = null; this.allocatedMemory = 0; this.entryallocator = null; this.eas_used = 0; this.tree = null; this.tree_walk.$zero(); }
  static at(p: BuildAccumulator, i: number): BuildAccumulator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["ginstate", 0, "ptr", 0], ["allocatedMemory", 8, "un64", 0], ["entryallocator", 16, "ptr", 0], ["eas_used", 24, "u32", 0], ["tree", 32, "ptr", 0], ["tree_walk", 40, "obj", 0, () => RBTreeIterator]];
}

export class GinTupleCollector extends Struct {
  tuples: Arr<IndexTupleData> = null;
  ntuples: number = 0;
  lentuples: number = 0;
  sumsize: number = 0;
  $copy(s: any): void { this.tuples = s.tuples; this.ntuples = s.ntuples; this.lentuples = s.lentuples; this.sumsize = s.sumsize; }
  $clear(): void { this.tuples = null; this.ntuples = 0; this.lentuples = 0; this.sumsize = 0; }
  static at(p: GinTupleCollector, i: number): GinTupleCollector { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tuples", 0, "ptr", 0], ["ntuples", 8, "u32", 0], ["lentuples", 12, "u32", 0], ["sumsize", 16, "u32", 0]];
}
