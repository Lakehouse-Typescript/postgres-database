import { Mem, Ptr, View, allocator, asView, bare, getPtr, reserve, reserved, setArr, setPtr } from '../../runtime/c.ts';

export const FPM_PAGE_SIZE = 4096;
export const FPM_NUM_FREELISTS = 129;

/** Define relative pointer types. */
export class RelptrFreePageBtree extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get relptr_type(): FreePageBtree { return getPtr(this.$m, this.$o, FreePageBtree) as any; }
  set relptr_type(v: FreePageBtree) { setPtr(this.$m, this.$o, v); }
  get relptr_off(): number { return this.$m.getUn64(this.$o); }
  set relptr_off(v: number) { this.$m.setUn64(this.$o, v); }
  static of(p: any): RelptrFreePageBtree { return p === null || p.constructor === RelptrFreePageBtree ? p : p.$m !== undefined ? new RelptrFreePageBtree(p.$m, p.$o) : asView(RelptrFreePageBtree, p); }
  static at(p: Ptr, i: number): RelptrFreePageBtree { return new RelptrFreePageBtree(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): RelptrFreePageBtree { return new RelptrFreePageBtree(p.$m, p.$o + n); }
  static alloc(n: number = 8): RelptrFreePageBtree { const o = reserve(n); return new RelptrFreePageBtree(reserved, o); }
  static palloc(n: number = 8): RelptrFreePageBtree { const o = allocator.take(allocator.current(), n); return new RelptrFreePageBtree(reserved, o); }
  static $size = 8;
}

/** Define relative pointer types. */
export class RelptrFreePageManager extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get relptr_type(): FreePageManager { return getPtr(this.$m, this.$o, FreePageManager) as any; }
  set relptr_type(v: FreePageManager) { setPtr(this.$m, this.$o, v); }
  get relptr_off(): number { return this.$m.getUn64(this.$o); }
  set relptr_off(v: number) { this.$m.setUn64(this.$o, v); }
  static of(p: any): RelptrFreePageManager { return p === null || p.constructor === RelptrFreePageManager ? p : p.$m !== undefined ? new RelptrFreePageManager(p.$m, p.$o) : asView(RelptrFreePageManager, p); }
  static at(p: Ptr, i: number): RelptrFreePageManager { return new RelptrFreePageManager(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): RelptrFreePageManager { return new RelptrFreePageManager(p.$m, p.$o + n); }
  static alloc(n: number = 8): RelptrFreePageManager { const o = reserve(n); return new RelptrFreePageManager(reserved, o); }
  static palloc(n: number = 8): RelptrFreePageManager { const o = allocator.take(allocator.current(), n); return new RelptrFreePageManager(reserved, o); }
  static $size = 8;
}

/** Define relative pointer types. */
export class RelptrFreePageSpanLeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get relptr_type(): FreePageSpanLeader { return getPtr(this.$m, this.$o, FreePageSpanLeader) as any; }
  set relptr_type(v: FreePageSpanLeader) { setPtr(this.$m, this.$o, v); }
  get relptr_off(): number { return this.$m.getUn64(this.$o); }
  set relptr_off(v: number) { this.$m.setUn64(this.$o, v); }
  static of(p: any): RelptrFreePageSpanLeader { return p === null || p.constructor === RelptrFreePageSpanLeader ? p : p.$m !== undefined ? new RelptrFreePageSpanLeader(p.$m, p.$o) : asView(RelptrFreePageSpanLeader, p); }
  static at(p: Ptr, i: number): RelptrFreePageSpanLeader { return new RelptrFreePageSpanLeader(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): RelptrFreePageSpanLeader { return new RelptrFreePageSpanLeader(p.$m, p.$o + n); }
  static alloc(n: number = 8): RelptrFreePageSpanLeader { const o = reserve(n); return new RelptrFreePageSpanLeader(reserved, o); }
  static palloc(n: number = 8): RelptrFreePageSpanLeader { const o = allocator.take(allocator.current(), n); return new RelptrFreePageSpanLeader(reserved, o); }
  static $size = 8;
}

/** Everything we need in order to manage free pages (see freepage.c) */
export class FreePageManager extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get self(): RelptrFreePageManager { return new RelptrFreePageManager(this.$m, this.$o); }
  set self(v: RelptrFreePageManager) { this.self.$set(v); }
  get btree_root(): RelptrFreePageBtree { return new RelptrFreePageBtree(this.$m, this.$o + 8); }
  set btree_root(v: RelptrFreePageBtree) { this.btree_root.$set(v); }
  get btree_recycle(): RelptrFreePageSpanLeader { return new RelptrFreePageSpanLeader(this.$m, this.$o + 16); }
  set btree_recycle(v: RelptrFreePageSpanLeader) { this.btree_recycle.$set(v); }
  get btree_depth(): number { return this.$m.getU32(this.$o + 24); }
  set btree_depth(v: number) { this.$m.setU32(this.$o + 24, v); }
  get btree_recycle_count(): number { return this.$m.getU32(this.$o + 28); }
  set btree_recycle_count(v: number) { this.$m.setU32(this.$o + 28, v); }
  get singleton_first_page(): number { return this.$m.getUn64(this.$o + 32); }
  set singleton_first_page(v: number) { this.$m.setUn64(this.$o + 32, v); }
  get singleton_npages(): number { return this.$m.getUn64(this.$o + 40); }
  set singleton_npages(v: number) { this.$m.setUn64(this.$o + 40, v); }
  get contiguous_pages(): number { return this.$m.getUn64(this.$o + 48); }
  set contiguous_pages(v: number) { this.$m.setUn64(this.$o + 48, v); }
  get contiguous_pages_dirty(): boolean { return this.$m.getBool(this.$o + 56); }
  set contiguous_pages_dirty(v: boolean) { this.$m.setBool(this.$o + 56, v); }
  get freelist(): RelptrFreePageSpanLeader { return new RelptrFreePageSpanLeader(this.$m, this.$o + 64); }
  set freelist(v: RelptrFreePageSpanLeader) { setArr(this.freelist, v, 129); }
  static of(p: any): FreePageManager { return p === null || p.constructor === FreePageManager ? p : p.$m !== undefined ? new FreePageManager(p.$m, p.$o) : asView(FreePageManager, p); }
  static at(p: Ptr, i: number): FreePageManager { return new FreePageManager(p.$m, p.$o + i * 1096); }
  static from(p: Ptr, n: number): FreePageManager { return new FreePageManager(p.$m, p.$o + n); }
  static alloc(n: number = 1096): FreePageManager { const o = reserve(n); return new FreePageManager(reserved, o); }
  static palloc(n: number = 1096): FreePageManager { const o = allocator.take(allocator.current(), n); return new FreePageManager(reserved, o); }
  static $size = 1096;
}

/** Doubly linked list of spans of free pages; stored in first page of span. */
export class FreePageSpanLeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** always FREE_PAGE_SPAN_LEADER_MAGIC */
  get magic(): number { return this.$m.getI32(this.$o); }
  set magic(v: number) { this.$m.setI32(this.$o, v); }
  /** number of pages in span */
  get npages(): number { return this.$m.getUn64(this.$o + 8); }
  set npages(v: number) { this.$m.setUn64(this.$o + 8, v); }
  get prev(): RelptrFreePageSpanLeader { return new RelptrFreePageSpanLeader(this.$m, this.$o + 16); }
  set prev(v: RelptrFreePageSpanLeader) { this.prev.$set(v); }
  get next(): RelptrFreePageSpanLeader { return new RelptrFreePageSpanLeader(this.$m, this.$o + 24); }
  set next(v: RelptrFreePageSpanLeader) { this.next.$set(v); }
  static of(p: any): FreePageSpanLeader { return p === null || p.constructor === FreePageSpanLeader ? p : p.$m !== undefined ? new FreePageSpanLeader(p.$m, p.$o) : asView(FreePageSpanLeader, p); }
  static at(p: Ptr, i: number): FreePageSpanLeader { return new FreePageSpanLeader(p.$m, p.$o + i * 32); }
  static from(p: Ptr, n: number): FreePageSpanLeader { return new FreePageSpanLeader(p.$m, p.$o + n); }
  static alloc(n: number = 32): FreePageSpanLeader { const o = reserve(n); return new FreePageSpanLeader(reserved, o); }
  static palloc(n: number = 32): FreePageSpanLeader { const o = allocator.take(allocator.current(), n); return new FreePageSpanLeader(reserved, o); }
  static $size = 32;
}

/** Common header for btree leaf and internal pages. */
export class FreePageBtreeHeader extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get magic(): number { return this.$m.getI32(this.$o); }
  set magic(v: number) { this.$m.setI32(this.$o, v); }
  /** number of items used */
  get nused(): number { return this.$m.getUn64(this.$o + 8); }
  set nused(v: number) { this.$m.setUn64(this.$o + 8, v); }
  /** uplink */
  get parent(): RelptrFreePageBtree { return new RelptrFreePageBtree(this.$m, this.$o + 16); }
  set parent(v: RelptrFreePageBtree) { this.parent.$set(v); }
  static of(p: any): FreePageBtreeHeader { return p === null || p.constructor === FreePageBtreeHeader ? p : p.$m !== undefined ? new FreePageBtreeHeader(p.$m, p.$o) : asView(FreePageBtreeHeader, p); }
  static at(p: Ptr, i: number): FreePageBtreeHeader { return new FreePageBtreeHeader(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): FreePageBtreeHeader { return new FreePageBtreeHeader(p.$m, p.$o + n); }
  static alloc(n: number = 24): FreePageBtreeHeader { const o = reserve(n); return new FreePageBtreeHeader(reserved, o); }
  static palloc(n: number = 24): FreePageBtreeHeader { const o = allocator.take(allocator.current(), n); return new FreePageBtreeHeader(reserved, o); }
  static $size = 24;
}

/** Internal key; points to next level of btree. */
export class FreePageBtreeInternalKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** low bound for keys on child page */
  get first_page(): number { return this.$m.getUn64(this.$o); }
  set first_page(v: number) { this.$m.setUn64(this.$o, v); }
  /** downlink */
  get child(): RelptrFreePageBtree { return new RelptrFreePageBtree(this.$m, this.$o + 8); }
  set child(v: RelptrFreePageBtree) { this.child.$set(v); }
  static of(p: any): FreePageBtreeInternalKey { return p === null || p.constructor === FreePageBtreeInternalKey ? p : p.$m !== undefined ? new FreePageBtreeInternalKey(p.$m, p.$o) : asView(FreePageBtreeInternalKey, p); }
  static at(p: Ptr, i: number): FreePageBtreeInternalKey { return new FreePageBtreeInternalKey(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): FreePageBtreeInternalKey { return new FreePageBtreeInternalKey(p.$m, p.$o + n); }
  static alloc(n: number = 16): FreePageBtreeInternalKey { const o = reserve(n); return new FreePageBtreeInternalKey(reserved, o); }
  static palloc(n: number = 16): FreePageBtreeInternalKey { const o = allocator.take(allocator.current(), n); return new FreePageBtreeInternalKey(reserved, o); }
  static $size = 16;
}

/** Leaf key; no payload data. */
export class FreePageBtreeLeafKey extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** first page in span */
  get first_page(): number { return this.$m.getUn64(this.$o); }
  set first_page(v: number) { this.$m.setUn64(this.$o, v); }
  /** number of pages in span */
  get npages(): number { return this.$m.getUn64(this.$o + 8); }
  set npages(v: number) { this.$m.setUn64(this.$o + 8, v); }
  static of(p: any): FreePageBtreeLeafKey { return p === null || p.constructor === FreePageBtreeLeafKey ? p : p.$m !== undefined ? new FreePageBtreeLeafKey(p.$m, p.$o) : asView(FreePageBtreeLeafKey, p); }
  static at(p: Ptr, i: number): FreePageBtreeLeafKey { return new FreePageBtreeLeafKey(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): FreePageBtreeLeafKey { return new FreePageBtreeLeafKey(p.$m, p.$o + n); }
  static alloc(n: number = 16): FreePageBtreeLeafKey { const o = reserve(n); return new FreePageBtreeLeafKey(reserved, o); }
  static palloc(n: number = 16): FreePageBtreeLeafKey { const o = allocator.take(allocator.current(), n); return new FreePageBtreeLeafKey(reserved, o); }
  static $size = 16;
}

/** A btree page of either sort */
export class FreePageBtree extends bare(FreePageBtreeHeader) {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get u(): FreePageBtree_u { return new FreePageBtree_u(this.$m, this.$o + 24); }
  set u(v: FreePageBtree_u) { this.u.$set(v); }
  static of(p: any): FreePageBtree { return p === null || p.constructor === FreePageBtree ? p : p.$m !== undefined ? new FreePageBtree(p.$m, p.$o) : asView(FreePageBtree, p); }
  static at(p: Ptr, i: number): FreePageBtree { return new FreePageBtree(p.$m, p.$o + i * 4088); }
  static from(p: Ptr, n: number): FreePageBtree { return new FreePageBtree(p.$m, p.$o + n); }
  static alloc(n: number = 4088): FreePageBtree { const o = reserve(n); return new FreePageBtree(reserved, o); }
  static palloc(n: number = 4088): FreePageBtree { const o = allocator.take(allocator.current(), n); return new FreePageBtree(reserved, o); }
  static $size = 4088;
}

export class FreePageBtree_u extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get internal_key(): FreePageBtreeInternalKey { return new FreePageBtreeInternalKey(this.$m, this.$o); }
  set internal_key(v: FreePageBtreeInternalKey) { setArr(this.internal_key, v, 254); }
  get leaf_key(): FreePageBtreeLeafKey { return new FreePageBtreeLeafKey(this.$m, this.$o); }
  set leaf_key(v: FreePageBtreeLeafKey) { setArr(this.leaf_key, v, 254); }
  static of(p: any): FreePageBtree_u { return p === null || p.constructor === FreePageBtree_u ? p : p.$m !== undefined ? new FreePageBtree_u(p.$m, p.$o) : asView(FreePageBtree_u, p); }
  static at(p: Ptr, i: number): FreePageBtree_u { return new FreePageBtree_u(p.$m, p.$o + i * 4064); }
  static from(p: Ptr, n: number): FreePageBtree_u { return new FreePageBtree_u(p.$m, p.$o + n); }
  static alloc(n: number = 4064): FreePageBtree_u { const o = reserve(n); return new FreePageBtree_u(reserved, o); }
  static palloc(n: number = 4064): FreePageBtree_u { const o = allocator.take(allocator.current(), n); return new FreePageBtree_u(reserved, o); }
  static $size = 4064;
}

/** Results of a btree search */
export class FreePageBtreeSearchResult extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get page(): FreePageBtree { return getPtr(this.$m, this.$o, FreePageBtree) as any; }
  set page(v: FreePageBtree) { setPtr(this.$m, this.$o, v); }
  get index(): number { return this.$m.getUn64(this.$o + 8); }
  set index(v: number) { this.$m.setUn64(this.$o + 8, v); }
  get found(): boolean { return this.$m.getBool(this.$o + 16); }
  set found(v: boolean) { this.$m.setBool(this.$o + 16, v); }
  get split_pages(): number { return this.$m.getU32(this.$o + 20); }
  set split_pages(v: number) { this.$m.setU32(this.$o + 20, v); }
  static of(p: any): FreePageBtreeSearchResult { return p === null || p.constructor === FreePageBtreeSearchResult ? p : p.$m !== undefined ? new FreePageBtreeSearchResult(p.$m, p.$o) : asView(FreePageBtreeSearchResult, p); }
  static at(p: Ptr, i: number): FreePageBtreeSearchResult { return new FreePageBtreeSearchResult(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): FreePageBtreeSearchResult { return new FreePageBtreeSearchResult(p.$m, p.$o + n); }
  static alloc(n: number = 24): FreePageBtreeSearchResult { const o = reserve(n); return new FreePageBtreeSearchResult(reserved, o); }
  static palloc(n: number = 24): FreePageBtreeSearchResult { const o = allocator.take(allocator.current(), n); return new FreePageBtreeSearchResult(reserved, o); }
  static $size = 24;
}
