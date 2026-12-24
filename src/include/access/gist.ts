import { FullTransactionId } from './transam.ts';
import { PageXLogRecPtr } from '../storage/bufpage.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, allocator, asView, bare, elemAt, fieldBox, reserve, reserved } from '../../runtime/c.ts';
import type { BlockNumber } from '../storage/block.ts';
import type { OffsetNumber } from '../storage/off.ts';
import type { RelationData } from '../utils/rel.ts';

export const GISTNProcs = 12;
export const GIST_OPTIONS_PROC = 10;
export const F_LEAF = 1;
export const GistBuildLSN = 1;
export const GIST_CONSISTENT_PROC = 1;
export const GIST_UNION_PROC = 2;
export const GIST_COMPRESS_PROC = 3;
export const GIST_DECOMPRESS_PROC = 4;
export const GIST_PENALTY_PROC = 5;
export const GIST_PICKSPLIT_PROC = 6;
export const GIST_EQUAL_PROC = 7;
export const GIST_DISTANCE_PROC = 8;
export const GIST_FETCH_PROC = 9;
export const GIST_SORTSUPPORT_PROC = 11;
export const GEVHDRSZ = 8;
export const GIST_PAGE_ID = 65409;
export const GIST_TRANSLATE_CMPTYPE_PROC = 12;
export const F_DELETED = 2;
export const F_TUPLES_DELETED = 4;
export const F_FOLLOW_RIGHT = 8;
export const F_HAS_GARBAGE = 16;
export type GistNSN = number;

export class GISTPageOpaqueData extends bare(PageXLogRecPtr) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** next page if any */
  get rightlink(): BlockNumber { return this.$m.getU32(this.$o + 8); }
  set rightlink(v: BlockNumber) { this.$m.setU32(this.$o + 8, v); }
  /** see bit definitions above */
  get flags(): number { return this.$m.getU16(this.$o + 12); }
  set flags(v: number) { this.$m.setU16(this.$o + 12, v); }
  /** for identification of GiST indexes */
  get gist_page_id(): number { return this.$m.getU16(this.$o + 14); }
  set gist_page_id(v: number) { this.$m.setU16(this.$o + 14, v); }
  static of(p: any): GISTPageOpaqueData { return p === null || p.constructor === GISTPageOpaqueData ? p : p.$m !== undefined ? new GISTPageOpaqueData(p.$m, p.$o) : asView(GISTPageOpaqueData, p); }
  static at(p: Ptr, i: number): GISTPageOpaqueData { return new GISTPageOpaqueData(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): GISTPageOpaqueData { return new GISTPageOpaqueData(p.$m, p.$o + n); }
  static alloc(n: number = 16): GISTPageOpaqueData { const o = reserve(n); return new GISTPageOpaqueData(reserved, o); }
  static palloc(n: number = 16): GISTPageOpaqueData { const o = allocator.take(allocator.current(), n); return new GISTPageOpaqueData(reserved, o); }
  static $size = 16;
}

/**
 * This is the Split Vector to be returned by the PickSplit method.
 * PickSplit should fill the indexes of tuples to go to the left side into
 * spl_left[], and those to go to the right into spl_right[] (note the method
 * is responsible for palloc'ing both of these arrays!).  The tuple counts
 * go into spl_nleft/spl_nright, and spl_ldatum/spl_rdatum must be set to
 * the union keys for each side.
 *
 * If spl_ldatum_exists and spl_rdatum_exists are true, then we are performing
 * a "secondary split" using a non-first index column.  In this case some
 * decisions have already been made about a page split, and the set of tuples
 * being passed to PickSplit is just the tuples about which we are undecided.
 * spl_ldatum/spl_rdatum then contain the union keys for the tuples already
 * chosen to go left or right.  Ideally the PickSplit method should take those
 * keys into account while deciding what to do with the remaining tuples, ie
 * it should try to "build out" from those unions so as to minimally expand
 * them.  If it does so, it should union the given tuples' keys into the
 * existing spl_ldatum/spl_rdatum values rather than just setting those values
 * from scratch, and then set spl_ldatum_exists/spl_rdatum_exists to false to
 * show it has done this.
 *
 * If the PickSplit method fails to clear spl_ldatum_exists/spl_rdatum_exists,
 * the core GiST code will make its own decision about how to merge the
 * secondary-split results with the previously-chosen tuples, and will then
 * recompute the union keys from scratch.  This is a workable though often not
 * optimal approach.
 */
export class GIST_SPLITVEC extends Struct {
  /** array of entries that go left */
  spl_left: Arr<OffsetNumber> = null;
  /** size of this array */
  spl_nleft$v: number = 0;
  spl_nleft$p: Arr<number> = null;
  get spl_nleft(): number { const p = this.spl_nleft$p; return p === null ? this.spl_nleft$v : p[0]; }
  set spl_nleft(v: number) { const p = this.spl_nleft$p; if (p === null) this.spl_nleft$v = v; else p[0] = v; }
  get spl_nleft$(): Arr<number> { return (this.spl_nleft$p ??= fieldBox(this.spl_nleft$v, "i32")); }
  /** Union of keys in spl_left */
  spl_ldatum$v: Datum = 0;
  spl_ldatum$p: Arr<Datum> = null;
  get spl_ldatum(): Datum { const p = this.spl_ldatum$p; return p === null ? this.spl_ldatum$v : p[0]; }
  set spl_ldatum(v: Datum) { const p = this.spl_ldatum$p; if (p === null) this.spl_ldatum$v = v; else p[0] = v; }
  get spl_ldatum$(): Arr<Datum> { return (this.spl_ldatum$p ??= fieldBox(this.spl_ldatum$v, "datum")); }
  /** true, if spl_ldatum already exists. */
  spl_ldatum_exists: boolean = false;
  /** array of entries that go right */
  spl_right: Arr<OffsetNumber> = null;
  /** size of the array */
  spl_nright$v: number = 0;
  spl_nright$p: Arr<number> = null;
  get spl_nright(): number { const p = this.spl_nright$p; return p === null ? this.spl_nright$v : p[0]; }
  set spl_nright(v: number) { const p = this.spl_nright$p; if (p === null) this.spl_nright$v = v; else p[0] = v; }
  get spl_nright$(): Arr<number> { return (this.spl_nright$p ??= fieldBox(this.spl_nright$v, "i32")); }
  /** Union of keys in spl_right */
  spl_rdatum$v: Datum = 0;
  spl_rdatum$p: Arr<Datum> = null;
  get spl_rdatum(): Datum { const p = this.spl_rdatum$p; return p === null ? this.spl_rdatum$v : p[0]; }
  set spl_rdatum(v: Datum) { const p = this.spl_rdatum$p; if (p === null) this.spl_rdatum$v = v; else p[0] = v; }
  get spl_rdatum$(): Arr<Datum> { return (this.spl_rdatum$p ??= fieldBox(this.spl_rdatum$v, "datum")); }
  /** true, if spl_rdatum already exists. */
  spl_rdatum_exists: boolean = false;
  $copy(s: any): void { this.spl_left = s.spl_left; this.spl_nleft = s.spl_nleft; this.spl_ldatum = s.spl_ldatum; this.spl_ldatum_exists = s.spl_ldatum_exists; this.spl_right = s.spl_right; this.spl_nright = s.spl_nright; this.spl_rdatum = s.spl_rdatum; this.spl_rdatum_exists = s.spl_rdatum_exists; }
  $clear(): void { this.spl_left = null; this.spl_nleft = 0; this.spl_ldatum = 0; this.spl_ldatum_exists = false; this.spl_right = null; this.spl_nright = 0; this.spl_rdatum = 0; this.spl_rdatum_exists = false; }
  static at(p: GIST_SPLITVEC, i: number): GIST_SPLITVEC { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["spl_left", 0, "ptr", 0], ["spl_nleft", 8, "i32", 0], ["spl_ldatum", 16, "datum", 0], ["spl_ldatum_exists", 24, "bool", 0], ["spl_right", 32, "ptr", 0], ["spl_nright", 40, "i32", 0], ["spl_rdatum", 48, "datum", 0], ["spl_rdatum_exists", 56, "bool", 0]];
}

/**
 * An entry on a GiST node.  Contains the key, as well as its own
 * location (rel,page,offset) which can supply the matching pointer.
 * leafkey is a flag to tell us if the entry is in a leaf node.
 */
export class GISTENTRY extends Struct {
  key: Datum = 0;
  rel: RelationData = null;
  page: Ptr = null;
  offset: OffsetNumber = 0;
  leafkey: boolean = false;
  $copy(s: any): void { this.key = s.key; this.rel = s.rel; this.page = s.page; this.offset = s.offset; this.leafkey = s.leafkey; }
  $clear(): void { this.key = 0; this.rel = null; this.page = null; this.offset = 0; this.leafkey = false; }
  static at(p: GISTENTRY, i: number): GISTENTRY { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["key", 0, "datum", 0], ["rel", 8, "ptr", 0], ["page", 16, "ptr", 0], ["offset", 24, "u16", 0], ["leafkey", 26, "bool", 0]];
}

/**
 * On a deleted page, we store this struct. A deleted page doesn't contain any
 * tuples, so we don't use the normal page layout with line pointers. Instead,
 * this struct is stored right after the standard page header. pd_lower points
 * to the end of this struct. If we add fields to this struct in the future, we
 * can distinguish the old and new formats by pd_lower.
 */
export class GISTDeletedPageContents extends bare(FullTransactionId) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }

  static of(p: any): GISTDeletedPageContents { return p === null || p.constructor === GISTDeletedPageContents ? p : p.$m !== undefined ? new GISTDeletedPageContents(p.$m, p.$o) : asView(GISTDeletedPageContents, p); }
  static at(p: Ptr, i: number): GISTDeletedPageContents { return new GISTDeletedPageContents(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): GISTDeletedPageContents { return new GISTDeletedPageContents(p.$m, p.$o + n); }
  static alloc(n: number = 8): GISTDeletedPageContents { const o = reserve(n); return new GISTDeletedPageContents(reserved, o); }
  static palloc(n: number = 8): GISTDeletedPageContents { const o = allocator.take(allocator.current(), n); return new GISTDeletedPageContents(reserved, o); }
  static $size = 8;
}

/**
 * Vector of GISTENTRY structs; user-defined methods union and picksplit
 * take it as one of their arguments
 */
export class GistEntryVector extends Struct {
  /** number of elements */
  n: number = 0;
  vector: GISTENTRY[] = null;
  $copy(s: any): void { this.n = s.n; }
  $clear(): void { this.n = 0; }
  static at(p: GistEntryVector, i: number): GistEntryVector { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["n", 0, "i32", 0], ["vector", 8, "obj[]", -1, () => GISTENTRY]];
}
