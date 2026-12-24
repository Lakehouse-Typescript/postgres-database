import { spgConfigOut } from './spgist.ts';
import { FmgrInfo } from '../fmgr.ts';
import { pairingheap_node } from '../lib/pairingheap.ts';
import { ItemPointerData } from '../storage/itemptr.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, memset, newArray, owned, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { TIDBitmap } from '../../backend/nodes/tidbitmap.ts';
import type { IndexOrderByDistance } from './genam.ts';
import type { HeapTupleData } from './htup.ts';
import type { ScanKeyData } from './skey.ts';
import type { TupleDescData } from './tupdesc.ts';
import type { TransactionId } from '../c.ts';
import type { pairingheap } from '../lib/pairingheap.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { RelationData } from '../utils/rel.ts';

export const SPGIST_DEFAULT_FILLFACTOR = 80;
export const SPGIST_MIN_FILLFACTOR = 10;
export const SPGIST_REDIRECT = 1;
export const SPGIST_PLACEHOLDER = 3;
export const SPGIST_LIVE = 0;
export const SPGIST_DEAD = 2;
export const GBUF_LEAF = 3;
export const GBUF_NULLS = 4;
export const SGDTSIZE = 16;
export const spgKeyColumn = 0;
export const SPGIST_PAGE_CAPACITY = 8160;
export const SPGIST_LEAF = 4;
export const SPGIST_NULLS = 8;
export const SPGIST_METAPAGE_BLKNO = 0;
export const SGITMAXNNODES = 8191;
export const spgFirstIncludeColumn = 1;
export const SPGIST_NULL_BLKNO = 2;
export const SPGIST_ROOT_BLKNO = 1;
export const SPGIST_MAGIC_NUMBER = 3121327086;
export const GBUF_PARITY_MASK = 3;
export const SPGIST_PAGE_ID = 65410;
export const SPGIST_META = 1;
export const SPGIST_CACHED_PAGES = 8;
export const SGNTHDRSZ = 8;
export const SGITHDRSZ = 8;
export const SGITMAXSIZE = 65535;
export const SGITMAXPREFIXSIZE = 65535;
export const SPGIST_LAST_FIXED_BLKNO = 2;

export class SpGistOptions extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get varlena_header_(): number { return this.$m.getI32(this.$o); }
  set varlena_header_(v: number) { this.$m.setI32(this.$o, v); }
  /** page fill factor in percent (0..100) */
  get fillfactor(): number { return this.$m.getI32(this.$o + 4); }
  set fillfactor(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): SpGistOptions { return p === null || p.constructor === SpGistOptions ? p : p.$m !== undefined ? new SpGistOptions(p.$m, p.$o) : asView(SpGistOptions, p); }
  static at(p: Ptr, i: number): SpGistOptions { return new SpGistOptions(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SpGistOptions { return new SpGistOptions(p.$m, p.$o + n); }
  static alloc(n: number = 8): SpGistOptions { const o = reserve(n); return new SpGistOptions(reserved, o); }
  static palloc(n: number = 8): SpGistOptions { const o = allocator.take(allocator.current(), n); return new SpGistOptions(reserved, o); }
  static $size = 8;
}

/** Contents of page special space on SPGiST index pages */
export class SpGistPageOpaqueData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** see bit definitions below */
  get flags(): number { return this.$m.getU16(this.$o); }
  set flags(v: number) { this.$m.setU16(this.$o, v); }
  /** number of redirection tuples on page */
  get nRedirection(): number { return this.$m.getU16(this.$o + 2); }
  set nRedirection(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** number of placeholder tuples on page */
  get nPlaceholder(): number { return this.$m.getU16(this.$o + 4); }
  set nPlaceholder(v: number) { this.$m.setU16(this.$o + 4, v); }
  /** for identification of SP-GiST indexes */
  get spgist_page_id(): number { return this.$m.getU16(this.$o + 6); }
  set spgist_page_id(v: number) { this.$m.setU16(this.$o + 6, v); }
  static of(p: any): SpGistPageOpaqueData { return p === null || p.constructor === SpGistPageOpaqueData ? p : p.$m !== undefined ? new SpGistPageOpaqueData(p.$m, p.$o) : asView(SpGistPageOpaqueData, p); }
  static at(p: Ptr, i: number): SpGistPageOpaqueData { return new SpGistPageOpaqueData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SpGistPageOpaqueData { return new SpGistPageOpaqueData(p.$m, p.$o + n); }
  static alloc(n: number = 8): SpGistPageOpaqueData { const o = reserve(n); return new SpGistPageOpaqueData(reserved, o); }
  static palloc(n: number = 8): SpGistPageOpaqueData { const o = allocator.take(allocator.current(), n); return new SpGistPageOpaqueData(reserved, o); }
  static $size = 8;
}

/**
 * Each backend keeps a cache of last-used page info in its index->rd_amcache
 * area.  This is initialized from, and occasionally written back to,
 * shared storage in the index metapage.
 */
export class SpGistLastUsedPage extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** block number, or InvalidBlockNumber */
  get blkno(): BlockNumber { return this.$m.getU32(this.$o); }
  set blkno(v: BlockNumber) { this.$m.setU32(this.$o, v); }
  /** page's free space (could be obsolete!) */
  get freeSpace(): number { return this.$m.getI32(this.$o + 4); }
  set freeSpace(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): SpGistLastUsedPage { return p === null || p.constructor === SpGistLastUsedPage ? p : p.$m !== undefined ? new SpGistLastUsedPage(p.$m, p.$o) : asView(SpGistLastUsedPage, p); }
  static at(p: Ptr, i: number): SpGistLastUsedPage { return new SpGistLastUsedPage(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SpGistLastUsedPage { return new SpGistLastUsedPage(p.$m, p.$o + n); }
  static alloc(n: number = 8): SpGistLastUsedPage { const o = reserve(n); return new SpGistLastUsedPage(reserved, o); }
  static palloc(n: number = 8): SpGistLastUsedPage { const o = allocator.take(allocator.current(), n); return new SpGistLastUsedPage(reserved, o); }
  static $size = 8;
}

export class SpGistLUPCache extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get cachedPage(): SpGistLastUsedPage { return new SpGistLastUsedPage(this.$m, this.$o); }
  set cachedPage(v: SpGistLastUsedPage) { setArr(this.cachedPage, v, 8); }
  static of(p: any): SpGistLUPCache { return p === null || p.constructor === SpGistLUPCache ? p : p.$m !== undefined ? new SpGistLUPCache(p.$m, p.$o) : asView(SpGistLUPCache, p); }
  static at(p: Ptr, i: number): SpGistLUPCache { return new SpGistLUPCache(p.$m, p.$o + i * 64); }
  static from(p: Ptr, n: number): SpGistLUPCache { return new SpGistLUPCache(p.$m, p.$o + n); }
  static alloc(n: number = 64): SpGistLUPCache { const o = reserve(n); return new SpGistLUPCache(reserved, o); }
  static palloc(n: number = 64): SpGistLUPCache { const o = allocator.take(allocator.current(), n); return new SpGistLUPCache(reserved, o); }
  static $size = 64;
}

/** metapage */
export class SpGistMetaPageData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** for identity cross-check */
  get magicNumber(): number { return this.$m.getU32(this.$o); }
  set magicNumber(v: number) { this.$m.setU32(this.$o, v); }
  /** shared storage of last-used info */
  get lastUsedPages(): SpGistLUPCache { return new SpGistLUPCache(this.$m, this.$o + 4); }
  set lastUsedPages(v: SpGistLUPCache) { this.lastUsedPages.$set(v); }
  static of(p: any): SpGistMetaPageData { return p === null || p.constructor === SpGistMetaPageData ? p : p.$m !== undefined ? new SpGistMetaPageData(p.$m, p.$o) : asView(SpGistMetaPageData, p); }
  static at(p: Ptr, i: number): SpGistMetaPageData { return new SpGistMetaPageData(p.$m, p.$o + i * 68); }
  static from(p: Ptr, n: number): SpGistMetaPageData { return new SpGistMetaPageData(p.$m, p.$o + n); }
  static alloc(n: number = 68): SpGistMetaPageData { const o = reserve(n); return new SpGistMetaPageData(reserved, o); }
  static palloc(n: number = 68): SpGistMetaPageData { const o = allocator.take(allocator.current(), n); return new SpGistMetaPageData(reserved, o); }
  static $size = 68;
}

/** Per-datatype info needed in SpGistState */
export class SpGistTypeDesc extends Struct {
  type: Oid = 0;
  attlen: number = 0;
  attbyval: boolean = false;
  attalign: number = 0;
  attstorage: number = 0;
  $copy(s: any): void { this.type = s.type; this.attlen = s.attlen; this.attbyval = s.attbyval; this.attalign = s.attalign; this.attstorage = s.attstorage; }
  $clear(): void { this.type = 0; this.attlen = 0; this.attbyval = false; this.attalign = 0; this.attstorage = 0; }
  static at(p: SpGistTypeDesc, i: number): SpGistTypeDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["type", 0, "u32", 0], ["attlen", 4, "i16", 0], ["attbyval", 6, "bool", 0], ["attalign", 7, "i8", 0], ["attstorage", 8, "i8", 0]];
}

export class SpGistState extends Struct {
  /** index we're working with */
  index: RelationData = null;
  /** filled in by opclass config method */
  config: spgConfigOut = new spgConfigOut();
  /** type of values to be indexed/restored */
  attType: SpGistTypeDesc = new SpGistTypeDesc();
  /** type of leaf-tuple values */
  attLeafType: SpGistTypeDesc = new SpGistTypeDesc();
  /** type of inner-tuple prefix values */
  attPrefixType: SpGistTypeDesc = new SpGistTypeDesc();
  /** type of node label values */
  attLabelType: SpGistTypeDesc = new SpGistTypeDesc();
  /** descriptor for leaf-level tuples */
  leafTupDesc: TupleDescData = null;
  /** workspace for spgFormDeadTuple */
  deadTupleStorage: Ptr = null;
  /** XID to use when creating a redirect tuple */
  redirectXid: TransactionId = 0;
  /** true if doing index build */
  isBuild: boolean = false;
  $copy(s: any): void { this.index = s.index; this.config.$set(s.config); this.attType.$set(s.attType); this.attLeafType.$set(s.attLeafType); this.attPrefixType.$set(s.attPrefixType); this.attLabelType.$set(s.attLabelType); this.leafTupDesc = s.leafTupDesc; this.deadTupleStorage = s.deadTupleStorage; this.redirectXid = s.redirectXid; this.isBuild = s.isBuild; }
  $clear(): void { this.index = null; this.config.$zero(); this.attType.$zero(); this.attLeafType.$zero(); this.attPrefixType.$zero(); this.attLabelType.$zero(); this.leafTupDesc = null; this.deadTupleStorage = null; this.redirectXid = 0; this.isBuild = false; }
  static at(p: SpGistState, i: number): SpGistState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 96;
  static $layout: Layout = [["index", 0, "ptr", 0], ["config", 8, "obj", 0, () => spgConfigOut], ["attType", 24, "obj", 0, () => SpGistTypeDesc], ["attLeafType", 36, "obj", 0, () => SpGistTypeDesc], ["attPrefixType", 48, "obj", 0, () => SpGistTypeDesc], ["attLabelType", 60, "obj", 0, () => SpGistTypeDesc], ["leafTupDesc", 72, "ptr", 0], ["deadTupleStorage", 80, "ptr", 0], ["redirectXid", 88, "u32", 0], ["isBuild", 92, "bool", 0]];
}

/** Item to be re-examined later during a search */
export class SpGistSearchItem extends Struct {
  /** pairing heap node */
  phNode: pairingheap_node = owned(new pairingheap_node(), this);
  value: Datum = 0;
  /** whole leaf tuple, if needed */
  leafTuple: SpGistLeafTupleData = null;
  /** opclass-specific traverse value */
  traversalValue: any = null;
  /** level of items on this page */
  level: number = 0;
  /** heap info, if heap tuple */
  heapPtr: ItemPointerData = ItemPointerData.alloc();
  /** SearchItem is NULL item */
  isNull: boolean = false;
  /** SearchItem is heap item */
  isLeaf: boolean = false;
  /** qual recheck is needed */
  recheck: boolean = false;
  /** distance recheck is needed */
  recheckDistances: boolean = false;
  distances: Arr<number> = null;
  $copy(s: any): void { this.phNode.$set(s.phNode); this.value = s.value; this.leafTuple = s.leafTuple; this.traversalValue = s.traversalValue; this.level = s.level; this.heapPtr.$set(s.heapPtr); this.isNull = s.isNull; this.isLeaf = s.isLeaf; this.recheck = s.recheck; this.recheckDistances = s.recheckDistances; }
  $clear(): void { this.phNode.$zero(); this.value = 0; this.leafTuple = null; this.traversalValue = null; this.level = 0; memset(this.heapPtr, 0, ItemPointerData.$size); this.isNull = false; this.isLeaf = false; this.recheck = false; this.recheckDistances = false; }
  static at(p: SpGistSearchItem, i: number): SpGistSearchItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["phNode", 0, "obj", 0, () => pairingheap_node], ["value", 24, "datum", 0], ["leafTuple", 32, "ptr", 0], ["traversalValue", 40, "ptr", 0], ["level", 48, "i32", 0], ["heapPtr", 52, "mem", 0, () => ItemPointerData], ["isNull", 58, "bool", 0], ["isLeaf", 59, "bool", 0], ["recheck", 60, "bool", 0], ["recheckDistances", 61, "bool", 0], ["distances", 64, "f64[]", -1]];
}

/** Private state of an index scan */
export class SpGistScanOpaqueData extends bare(SpGistState) {
  /** queue of to be visited items */
  scanQueue: pairingheap = null;
  /** short-lived memory context */
  tempCxt: MemoryContextData = null;
  /** single scan lifetime memory context */
  traversalCxt: MemoryContextData = null;
  /** scan matches (all) null entries */
  searchNulls: boolean = false;
  /** scan matches (some) non-null entries */
  searchNonNulls: boolean = false;
  /** number of index qualifier conditions */
  numberOfKeys: number = 0;
  /** array of index qualifier descriptors */
  keyData: ScanKeyData = null;
  /** number of ordering operators */
  numberOfOrderBys: number = 0;
  numberOfNonNullOrderBys: number = 0;
  /** array of ordering op descriptors */
  orderByData: ScanKeyData = null;
  /** array of ordering op return types */
  orderByTypes: Arr<Oid> = null;
  nonNullOrderByOffsets: Arr<number> = null;
  /** collation of index column */
  indexCollation: Oid = 0;
  innerConsistentFn: FmgrInfo = new FmgrInfo();
  leafConsistentFn: FmgrInfo = new FmgrInfo();
  zeroDistances: Arr<number> = null;
  infDistances: Arr<number> = null;
  /** bitmap being filled */
  tbm: TIDBitmap = null;
  /** number of TIDs passed to bitmap */
  ntids: bigint = 0n;
  /** are we reconstructing tuples? */
  want_itup: boolean = false;
  /** if so, descriptor for reconstructed tuples */
  reconTupDesc: TupleDescData = null;
  /** number of TIDs found on current page */
  nPtrs: number = 0;
  /** index for scanning through same */
  iPtr: number = 0;
  /** TIDs from cur page */
  heapPtrs: ItemPointerData = ItemPointerData.array(408);
  /** their recheck flags */
  recheck: Arr<boolean> = newArray(408, false);
  recheckDistances: Arr<boolean> = newArray(408, false);
  /** reconstructed tuples */
  reconTups: Arr<HeapTupleData> = newArray(408, null);
  distances: Arr<IndexOrderByDistance> = newArray(408, null);
  constructor() { super(); this.index = null; this.config = new spgConfigOut(); this.attType = new SpGistTypeDesc(); this.attLeafType = new SpGistTypeDesc(); this.attPrefixType = new SpGistTypeDesc(); this.attLabelType = new SpGistTypeDesc(); this.leafTupDesc = null; this.deadTupleStorage = null; this.redirectXid = 0; this.isBuild = false; }
  $copy(s: any): void { super.$copy(s); this.scanQueue = s.scanQueue; this.tempCxt = s.tempCxt; this.traversalCxt = s.traversalCxt; this.searchNulls = s.searchNulls; this.searchNonNulls = s.searchNonNulls; this.numberOfKeys = s.numberOfKeys; this.keyData = s.keyData; this.numberOfOrderBys = s.numberOfOrderBys; this.numberOfNonNullOrderBys = s.numberOfNonNullOrderBys; this.orderByData = s.orderByData; this.orderByTypes = s.orderByTypes; this.nonNullOrderByOffsets = s.nonNullOrderByOffsets; this.indexCollation = s.indexCollation; this.innerConsistentFn.$set(s.innerConsistentFn); this.leafConsistentFn.$set(s.leafConsistentFn); this.zeroDistances = s.zeroDistances; this.infDistances = s.infDistances; this.tbm = s.tbm; this.ntids = s.ntids; this.want_itup = s.want_itup; this.reconTupDesc = s.reconTupDesc; this.nPtrs = s.nPtrs; this.iPtr = s.iPtr; setArr(this.heapPtrs, s.heapPtrs, 408); setArr(this.recheck, s.recheck, 408); setArr(this.recheckDistances, s.recheckDistances, 408); setArr(this.reconTups, s.reconTups, 408); setArr(this.distances, s.distances, 408); }
  $clear(): void { super.$clear(); this.scanQueue = null; this.tempCxt = null; this.traversalCxt = null; this.searchNulls = false; this.searchNonNulls = false; this.numberOfKeys = 0; this.keyData = null; this.numberOfOrderBys = 0; this.numberOfNonNullOrderBys = 0; this.orderByData = null; this.orderByTypes = null; this.nonNullOrderByOffsets = null; this.indexCollation = 0; this.innerConsistentFn.$zero(); this.leafConsistentFn.$zero(); this.zeroDistances = null; this.infDistances = null; this.tbm = null; this.ntids = 0n; this.want_itup = false; this.reconTupDesc = null; this.nPtrs = 0; this.iPtr = 0; zeroArr(this.heapPtrs, "mem", 408, null); zeroArr(this.recheck, "bool", 408, null); zeroArr(this.recheckDistances, "bool", 408, null); zeroArr(this.reconTups, "ptr", 408, null); zeroArr(this.distances, "ptr", 408, null); }
  static at(p: SpGistScanOpaqueData, i: number): SpGistScanOpaqueData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 10120;
  static $layout: Layout = [["scanQueue", 96, "ptr", 0], ["tempCxt", 104, "ptr", 0], ["traversalCxt", 112, "ptr", 0], ["searchNulls", 120, "bool", 0], ["searchNonNulls", 121, "bool", 0], ["numberOfKeys", 124, "i32", 0], ["keyData", 128, "ptr", 0], ["numberOfOrderBys", 136, "i32", 0], ["numberOfNonNullOrderBys", 140, "i32", 0], ["orderByData", 144, "ptr", 0], ["orderByTypes", 152, "ptr", 0], ["nonNullOrderByOffsets", 160, "ptr", 0], ["indexCollation", 168, "u32", 0], ["innerConsistentFn", 176, "obj", 0, () => FmgrInfo], ["leafConsistentFn", 224, "obj", 0, () => FmgrInfo], ["zeroDistances", 272, "ptr", 0], ["infDistances", 280, "ptr", 0], ["tbm", 288, "ptr", 0], ["ntids", 296, "i64", 0], ["want_itup", 304, "bool", 0], ["reconTupDesc", 312, "ptr", 0], ["nPtrs", 320, "i32", 0], ["iPtr", 324, "i32", 0], ["heapPtrs", 328, "mem[]", 408, () => ItemPointerData], ["recheck", 2776, "bool[]", 408], ["recheckDistances", 3184, "bool[]", 408], ["reconTups", 3592, "ptr[]", 408], ["distances", 6856, "ptr[]", 408]];
}

/**
 * This struct is what we actually keep in index->rd_amcache.  It includes
 * static configuration information as well as the lastUsedPages cache.
 */
export class SpGistCache extends bare(spgConfigOut) {
  /** type of values to be indexed/restored */
  attType: SpGistTypeDesc = new SpGistTypeDesc();
  /** type of leaf-tuple values */
  attLeafType: SpGistTypeDesc = new SpGistTypeDesc();
  /** type of inner-tuple prefix values */
  attPrefixType: SpGistTypeDesc = new SpGistTypeDesc();
  /** type of node label values */
  attLabelType: SpGistTypeDesc = new SpGistTypeDesc();
  /** local storage of last-used info */
  lastUsedPages: SpGistLUPCache = SpGistLUPCache.alloc();
  constructor() { super(); this.prefixType = 0; this.labelType = 0; this.leafType = 0; this.canReturnData = false; this.longValuesOK = false; }
  $copy(s: any): void { super.$copy(s); this.attType.$set(s.attType); this.attLeafType.$set(s.attLeafType); this.attPrefixType.$set(s.attPrefixType); this.attLabelType.$set(s.attLabelType); this.lastUsedPages.$set(s.lastUsedPages); }
  $clear(): void { super.$clear(); this.attType.$zero(); this.attLeafType.$zero(); this.attPrefixType.$zero(); this.attLabelType.$zero(); memset(this.lastUsedPages, 0, SpGistLUPCache.$size); }
  static at(p: SpGistCache, i: number): SpGistCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["attType", 16, "obj", 0, () => SpGistTypeDesc], ["attLeafType", 28, "obj", 0, () => SpGistTypeDesc], ["attPrefixType", 40, "obj", 0, () => SpGistTypeDesc], ["attLabelType", 52, "obj", 0, () => SpGistTypeDesc], ["lastUsedPages", 64, "mem", 0, () => SpGistLUPCache]];
}

/**
 * SPGiST inner tuple: list of "nodes" that subdivide a set of tuples
 *
 * Inner tuple layout:
 * header/optional prefix/array of nodes, which are SpGistNodeTuples
 *
 * size and prefixSize must be multiples of MAXALIGN
 *
 * If the prefix datum is of a pass-by-value type, it is stored in its
 * Datum representation, that is its on-disk representation is of length
 * sizeof(Datum).  This is a fairly unfortunate choice, because in no other
 * place does Postgres use Datum as an on-disk representation.  Formerly it
 * meant an unnecessary incompatibility between 32-bit and 64-bit builds, and
 * as of v19 it instead creates a hazard for binary upgrades on 32-bit builds.
 * Fortunately, that hazard seems mostly theoretical for lack of affected
 * opclasses.  Going forward, we will be using a fixed size of Datum so that
 * there's no longer any pressing reason to change this.
 */
export class SpGistInnerTupleData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** LIVE/REDIRECT/DEAD/PLACEHOLDER */
  get tupstate(): number { return (this.$m.getU32(this.$o) >>> 0) & 3; }
  set tupstate(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294967292) | ((v & 3) << 0)); }
  /** all nodes in tuple are equivalent */
  get allTheSame(): number { return (this.$m.getU32(this.$o) >>> 2) & 1; }
  set allTheSame(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294967291) | ((v & 1) << 2)); }
  /** number of nodes within inner tuple */
  get nNodes(): number { return (this.$m.getU32(this.$o) >>> 3) & 8191; }
  set nNodes(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294901767) | ((v & 8191) << 3)); }
  /** size of prefix, or 0 if none */
  get prefixSize(): number { return (this.$m.getU32(this.$o) >>> 16) & 65535; }
  set prefixSize(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 65535) | ((v & 65535) << 16)); }
  /** total size of inner tuple */
  get size(): number { return this.$m.getU16(this.$o + 4); }
  set size(v: number) { this.$m.setU16(this.$o + 4, v); }
  static of(p: any): SpGistInnerTupleData { return p === null || p.constructor === SpGistInnerTupleData ? p : p.$m !== undefined ? new SpGistInnerTupleData(p.$m, p.$o) : asView(SpGistInnerTupleData, p); }
  static at(p: Ptr, i: number): SpGistInnerTupleData { return new SpGistInnerTupleData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SpGistInnerTupleData { return new SpGistInnerTupleData(p.$m, p.$o + n); }
  static alloc(n: number = 8): SpGistInnerTupleData { const o = reserve(n); return new SpGistInnerTupleData(reserved, o); }
  static palloc(n: number = 8): SpGistInnerTupleData { const o = allocator.take(allocator.current(), n); return new SpGistInnerTupleData(reserved, o); }
  static $size = 8;
}

/**
 * SPGiST leaf tuple: carries a leaf datum and a heap tuple TID,
 * and optionally some "included" columns.
 *
 * In the simplest case, the leaf datum is the same as the indexed value;
 * but it could also be a suffix or some other sort of delta that permits
 * reconstruction given knowledge of the prefix path traversed to get here.
 * Any included columns are stored without modification.
 *
 * A nulls bitmap is present if there are included columns AND any of the
 * datums are NULL.  We do not need a nulls bitmap for the case of a null
 * leaf datum without included columns, as we can infer whether the leaf
 * datum is null from whether the tuple is stored on a nulls page.  (This
 * provision is mostly for backwards compatibility, but it does save space
 * on 32-bit machines.)  As with other PG index tuple designs, if the nulls
 * bitmap exists then it's of size INDEX_MAX_KEYS bits regardless of the
 * actual number of attributes.  For the usual choice of INDEX_MAX_KEYS,
 * this costs nothing because of alignment considerations.
 *
 * The size field is wider than could possibly be needed for an on-disk leaf
 * tuple, but this allows us to form leaf tuples even when the datum is too
 * wide to be stored immediately, and it costs nothing because of alignment
 * considerations.
 *
 * t_info holds the nextOffset field (14 bits wide, enough for supported
 * page sizes) plus the has-nulls-bitmap flag bit; another flag bit is free.
 *
 * Normally, nextOffset links to the next tuple belonging to the same parent
 * node (which must be on the same page), or it's 0 if there is no next tuple.
 * But when the root page is a leaf page, we don't chain its tuples,
 * so nextOffset is always 0 on the root.
 *
 * size must be a multiple of MAXALIGN; also, it must be at least SGDTSIZE
 * so that the tuple can be converted to REDIRECT status later.  (This
 * restriction only adds bytes for a NULL leaf datum; otherwise alignment
 * restrictions force it anyway.)
 */
export class SpGistLeafTupleData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** LIVE/REDIRECT/DEAD/PLACEHOLDER */
  get tupstate(): number { return (this.$m.getU32(this.$o) >>> 0) & 3; }
  set tupstate(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294967292) | ((v & 3) << 0)); }
  /** large enough for any palloc'able value */
  get size(): number { return (this.$m.getU32(this.$o) >>> 2) & 1073741823; }
  set size(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 3) | ((v & 1073741823) << 2)); }
  get t_info(): number { return this.$m.getU16(this.$o + 4); }
  set t_info(v: number) { this.$m.setU16(this.$o + 4, v); }
  /** TID of represented heap tuple */
  get heapPtr(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 6); }
  set heapPtr(v: ItemPointerData) { this.heapPtr.$set(v); }
  static of(p: any): SpGistLeafTupleData { return p === null || p.constructor === SpGistLeafTupleData ? p : p.$m !== undefined ? new SpGistLeafTupleData(p.$m, p.$o) : asView(SpGistLeafTupleData, p); }
  static at(p: Ptr, i: number): SpGistLeafTupleData { return new SpGistLeafTupleData(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SpGistLeafTupleData { return new SpGistLeafTupleData(p.$m, p.$o + n); }
  static alloc(n: number = 12): SpGistLeafTupleData { const o = reserve(n); return new SpGistLeafTupleData(reserved, o); }
  static palloc(n: number = 12): SpGistLeafTupleData { const o = allocator.take(allocator.current(), n); return new SpGistLeafTupleData(reserved, o); }
  static $size = 12;
}

/**
 * SPGiST dead tuple: declaration for examining non-live tuples
 *
 * The tupstate field of this struct must match those of regular inner and
 * leaf tuples, and its size field must match a leaf tuple's.
 * Also, the pointer field must be in the same place as a leaf tuple's heapPtr
 * field, to satisfy some Asserts that we make when replacing a leaf tuple
 * with a dead tuple.
 * We don't use t_info, but it's needed to align the pointer field.
 * pointer and xid are only valid when tupstate = REDIRECT, and in some
 * cases xid can be InvalidTransactionId even then; see initSpGistState.
 */
export class SpGistDeadTupleData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** LIVE/REDIRECT/DEAD/PLACEHOLDER */
  get tupstate(): number { return (this.$m.getU32(this.$o) >>> 0) & 3; }
  set tupstate(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294967292) | ((v & 3) << 0)); }
  get size(): number { return (this.$m.getU32(this.$o) >>> 2) & 1073741823; }
  set size(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 3) | ((v & 1073741823) << 2)); }
  /** not used in dead tuples */
  get t_info(): number { return this.$m.getU16(this.$o + 4); }
  set t_info(v: number) { this.$m.setU16(this.$o + 4, v); }
  /** redirection inside index */
  get pointer(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 6); }
  set pointer(v: ItemPointerData) { this.pointer.$set(v); }
  /** ID of xact that inserted this tuple */
  get xid(): TransactionId { return this.$m.getU32(this.$o + 12); }
  set xid(v: TransactionId) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): SpGistDeadTupleData { return p === null || p.constructor === SpGistDeadTupleData ? p : p.$m !== undefined ? new SpGistDeadTupleData(p.$m, p.$o) : asView(SpGistDeadTupleData, p); }
  static at(p: Ptr, i: number): SpGistDeadTupleData { return new SpGistDeadTupleData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): SpGistDeadTupleData { return new SpGistDeadTupleData(p.$m, p.$o + n); }
  static alloc(n: number = 16): SpGistDeadTupleData { const o = reserve(n); return new SpGistDeadTupleData(reserved, o); }
  static palloc(n: number = 16): SpGistDeadTupleData { const o = allocator.take(allocator.current(), n); return new SpGistDeadTupleData(reserved, o); }
  static $size = 16;
}
