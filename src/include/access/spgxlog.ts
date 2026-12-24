import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { TransactionId } from '../c.ts';
import type { OffsetNumber } from '../storage/off.ts';

export const XLOG_SPGIST_ADD_LEAF = 16;
export const XLOG_SPGIST_MOVE_LEAFS = 32;
export const XLOG_SPGIST_ADD_NODE = 48;
export const XLOG_SPGIST_SPLIT_TUPLE = 64;
export const XLOG_SPGIST_PICKSPLIT = 80;
export const XLOG_SPGIST_VACUUM_LEAF = 96;
export const XLOG_SPGIST_VACUUM_ROOT = 112;
export const XLOG_SPGIST_VACUUM_REDIRECT = 128;
export const SizeOfSpgxlogMoveLeafs = 20;
export const SizeOfSpgxlogPickSplit = 28;
export const SizeOfSpgxlogVacuumLeaf = 16;
export const SizeOfSpgxlogVacuumRoot = 12;
export const SizeOfSpgxlogVacuumRedirect = 10;

/**
 * Some redo functions need an SpGistState, although only a few of its fields
 * need to be valid.  spgxlogState carries the required info in xlog records.
 * (See fillFakeState in spgxlog.c for more comments.)
 */
export class spgxlogState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get redirectXid(): TransactionId { return this.$m.getU32(this.$o); }
  set redirectXid(v: TransactionId) { this.$m.setU32(this.$o, v); }
  get isBuild(): boolean { return this.$m.getBool(this.$o + 4); }
  set isBuild(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  static of(p: any): spgxlogState { return p === null || p.constructor === spgxlogState ? p : p.$m !== undefined ? new spgxlogState(p.$m, p.$o) : asView(spgxlogState, p); }
  static at(p: Ptr, i: number): spgxlogState { return new spgxlogState(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): spgxlogState { return new spgxlogState(p.$m, p.$o + n); }
  static alloc(n: number = 8): spgxlogState { const o = reserve(n); return new spgxlogState(reserved, o); }
  static palloc(n: number = 8): spgxlogState { const o = allocator.take(allocator.current(), n); return new spgxlogState(reserved, o); }
  static $size = 8;
}

/**
 * Backup Blk 0: destination page for leaf tuple
 * Backup Blk 1: parent page (if any)
 */
export class spgxlogAddLeaf extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** init dest page? */
  get newPage(): boolean { return this.$m.getBool(this.$o); }
  set newPage(v: boolean) { this.$m.setBool(this.$o, v); }
  /** page is in the nulls tree? */
  get storesNulls(): boolean { return this.$m.getBool(this.$o + 1); }
  set storesNulls(v: boolean) { this.$m.setBool(this.$o + 1, v); }
  /** offset where leaf tuple gets placed */
  get offnumLeaf(): OffsetNumber { return this.$m.getU16(this.$o + 2); }
  set offnumLeaf(v: OffsetNumber) { this.$m.setU16(this.$o + 2, v); }
  /** offset of head tuple in chain, if any */
  get offnumHeadLeaf(): OffsetNumber { return this.$m.getU16(this.$o + 4); }
  set offnumHeadLeaf(v: OffsetNumber) { this.$m.setU16(this.$o + 4, v); }
  /** where the parent downlink is, if any */
  get offnumParent(): OffsetNumber { return this.$m.getU16(this.$o + 6); }
  set offnumParent(v: OffsetNumber) { this.$m.setU16(this.$o + 6, v); }
  get nodeI(): number { return this.$m.getU16(this.$o + 8); }
  set nodeI(v: number) { this.$m.setU16(this.$o + 8, v); }
  static of(p: any): spgxlogAddLeaf { return p === null || p.constructor === spgxlogAddLeaf ? p : p.$m !== undefined ? new spgxlogAddLeaf(p.$m, p.$o) : asView(spgxlogAddLeaf, p); }
  static at(p: Ptr, i: number): spgxlogAddLeaf { return new spgxlogAddLeaf(p.$m, p.$o + i * 10); }
  static from(p: Ptr, n: number): spgxlogAddLeaf { return new spgxlogAddLeaf(p.$m, p.$o + n); }
  static alloc(n: number = 10): spgxlogAddLeaf { const o = reserve(n); return new spgxlogAddLeaf(reserved, o); }
  static palloc(n: number = 10): spgxlogAddLeaf { const o = allocator.take(allocator.current(), n); return new spgxlogAddLeaf(reserved, o); }
  static $size = 10;
}

/**
 * Backup Blk 0: source leaf page
 * Backup Blk 1: destination leaf page
 * Backup Blk 2: parent page
 */
export class spgxlogMoveLeafs extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of tuples moved from source page */
  get nMoves(): number { return this.$m.getU16(this.$o); }
  set nMoves(v: number) { this.$m.setU16(this.$o, v); }
  /** init dest page? */
  get newPage(): boolean { return this.$m.getBool(this.$o + 2); }
  set newPage(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  /** are we replacing a DEAD source tuple? */
  get replaceDead(): boolean { return this.$m.getBool(this.$o + 3); }
  set replaceDead(v: boolean) { this.$m.setBool(this.$o + 3, v); }
  /** pages are in the nulls tree? */
  get storesNulls(): boolean { return this.$m.getBool(this.$o + 4); }
  set storesNulls(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get offnumParent(): OffsetNumber { return this.$m.getU16(this.$o + 6); }
  set offnumParent(v: OffsetNumber) { this.$m.setU16(this.$o + 6, v); }
  get nodeI(): number { return this.$m.getU16(this.$o + 8); }
  set nodeI(v: number) { this.$m.setU16(this.$o + 8, v); }
  get stateSrc(): spgxlogState { return new spgxlogState(this.$m, this.$o + 12); }
  set stateSrc(v: spgxlogState) { this.stateSrc.$set(v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 20 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 20 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 20, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): spgxlogMoveLeafs { return p === null || p.constructor === spgxlogMoveLeafs ? p : p.$m !== undefined ? new spgxlogMoveLeafs(p.$m, p.$o) : asView(spgxlogMoveLeafs, p); }
  static at(p: Ptr, i: number): spgxlogMoveLeafs { return new spgxlogMoveLeafs(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): spgxlogMoveLeafs { return new spgxlogMoveLeafs(p.$m, p.$o + n); }
  static alloc(n: number = 20): spgxlogMoveLeafs { const o = reserve(n); return new spgxlogMoveLeafs(reserved, o); }
  static palloc(n: number = 20): spgxlogMoveLeafs { const o = allocator.take(allocator.current(), n); return new spgxlogMoveLeafs(reserved, o); }
  static $size = 20;
}

/**
 * Backup Blk 0: original page
 * Backup Blk 1: where new tuple goes, if not same place
 * Backup Blk 2: where parent downlink is, if updated and different from
 *        the old and new
 */
export class spgxlogAddNode extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offnum(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnum(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get offnumNew(): OffsetNumber { return this.$m.getU16(this.$o + 2); }
  set offnumNew(v: OffsetNumber) { this.$m.setU16(this.$o + 2, v); }
  /** init new page? */
  get newPage(): boolean { return this.$m.getBool(this.$o + 4); }
  set newPage(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get parentBlk(): number { return this.$m.getI8(this.$o + 5); }
  set parentBlk(v: number) { this.$m.setI8(this.$o + 5, v); }
  /** offset within the parent page */
  get offnumParent(): OffsetNumber { return this.$m.getU16(this.$o + 6); }
  set offnumParent(v: OffsetNumber) { this.$m.setU16(this.$o + 6, v); }
  get nodeI(): number { return this.$m.getU16(this.$o + 8); }
  set nodeI(v: number) { this.$m.setU16(this.$o + 8, v); }
  get stateSrc(): spgxlogState { return new spgxlogState(this.$m, this.$o + 12); }
  set stateSrc(v: spgxlogState) { this.stateSrc.$set(v); }
  static of(p: any): spgxlogAddNode { return p === null || p.constructor === spgxlogAddNode ? p : p.$m !== undefined ? new spgxlogAddNode(p.$m, p.$o) : asView(spgxlogAddNode, p); }
  static at(p: Ptr, i: number): spgxlogAddNode { return new spgxlogAddNode(p.$m, p.$o + i * 20); }
  static from(p: Ptr, n: number): spgxlogAddNode { return new spgxlogAddNode(p.$m, p.$o + n); }
  static alloc(n: number = 20): spgxlogAddNode { const o = reserve(n); return new spgxlogAddNode(reserved, o); }
  static palloc(n: number = 20): spgxlogAddNode { const o = allocator.take(allocator.current(), n); return new spgxlogAddNode(reserved, o); }
  static $size = 20;
}

/**
 * Backup Blk 0: where the prefix tuple goes
 * Backup Blk 1: where the postfix tuple goes (if different page)
 */
export class spgxlogSplitTuple extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get offnumPrefix(): OffsetNumber { return this.$m.getU16(this.$o); }
  set offnumPrefix(v: OffsetNumber) { this.$m.setU16(this.$o, v); }
  get offnumPostfix(): OffsetNumber { return this.$m.getU16(this.$o + 2); }
  set offnumPostfix(v: OffsetNumber) { this.$m.setU16(this.$o + 2, v); }
  /** need to init that page? */
  get newPage(): boolean { return this.$m.getBool(this.$o + 4); }
  set newPage(v: boolean) { this.$m.setBool(this.$o + 4, v); }
  get postfixBlkSame(): boolean { return this.$m.getBool(this.$o + 5); }
  set postfixBlkSame(v: boolean) { this.$m.setBool(this.$o + 5, v); }
  static of(p: any): spgxlogSplitTuple { return p === null || p.constructor === spgxlogSplitTuple ? p : p.$m !== undefined ? new spgxlogSplitTuple(p.$m, p.$o) : asView(spgxlogSplitTuple, p); }
  static at(p: Ptr, i: number): spgxlogSplitTuple { return new spgxlogSplitTuple(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): spgxlogSplitTuple { return new spgxlogSplitTuple(p.$m, p.$o + n); }
  static alloc(n: number = 6): spgxlogSplitTuple { const o = reserve(n); return new spgxlogSplitTuple(reserved, o); }
  static palloc(n: number = 6): spgxlogSplitTuple { const o = allocator.take(allocator.current(), n); return new spgxlogSplitTuple(reserved, o); }
  static $size = 6;
}

/**
 * Buffer references in the rdata array are:
 * Backup Blk 0: Src page (only if not root)
 * Backup Blk 1: Dest page (if used)
 * Backup Blk 2: Inner page
 * Backup Blk 3: Parent page (if any, and different from Inner)
 */
export class spgxlogPickSplit extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get isRootSplit(): boolean { return this.$m.getBool(this.$o); }
  set isRootSplit(v: boolean) { this.$m.setBool(this.$o, v); }
  /** n to delete from Src */
  get nDelete(): number { return this.$m.getU16(this.$o + 2); }
  set nDelete(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** n to insert on Src and/or Dest */
  get nInsert(): number { return this.$m.getU16(this.$o + 4); }
  set nInsert(v: number) { this.$m.setU16(this.$o + 4, v); }
  /** re-init the Src page? */
  get initSrc(): boolean { return this.$m.getBool(this.$o + 6); }
  set initSrc(v: boolean) { this.$m.setBool(this.$o + 6, v); }
  /** re-init the Dest page? */
  get initDest(): boolean { return this.$m.getBool(this.$o + 7); }
  set initDest(v: boolean) { this.$m.setBool(this.$o + 7, v); }
  get offnumInner(): OffsetNumber { return this.$m.getU16(this.$o + 8); }
  set offnumInner(v: OffsetNumber) { this.$m.setU16(this.$o + 8, v); }
  /** re-init the Inner page? */
  get initInner(): boolean { return this.$m.getBool(this.$o + 10); }
  set initInner(v: boolean) { this.$m.setBool(this.$o + 10, v); }
  /** pages are in the nulls tree? */
  get storesNulls(): boolean { return this.$m.getBool(this.$o + 11); }
  set storesNulls(v: boolean) { this.$m.setBool(this.$o + 11, v); }
  /** is parent the same as inner page? */
  get innerIsParent(): boolean { return this.$m.getBool(this.$o + 12); }
  set innerIsParent(v: boolean) { this.$m.setBool(this.$o + 12, v); }
  get offnumParent(): OffsetNumber { return this.$m.getU16(this.$o + 14); }
  set offnumParent(v: OffsetNumber) { this.$m.setU16(this.$o + 14, v); }
  get nodeI(): number { return this.$m.getU16(this.$o + 16); }
  set nodeI(v: number) { this.$m.setU16(this.$o + 16, v); }
  get stateSrc(): spgxlogState { return new spgxlogState(this.$m, this.$o + 20); }
  set stateSrc(v: spgxlogState) { this.stateSrc.$set(v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 28 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 28 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 28, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): spgxlogPickSplit { return p === null || p.constructor === spgxlogPickSplit ? p : p.$m !== undefined ? new spgxlogPickSplit(p.$m, p.$o) : asView(spgxlogPickSplit, p); }
  static at(p: Ptr, i: number): spgxlogPickSplit { return new spgxlogPickSplit(p.$m, p.$o + i * 28); }
  static from(p: Ptr, n: number): spgxlogPickSplit { return new spgxlogPickSplit(p.$m, p.$o + n); }
  static alloc(n: number = 28): spgxlogPickSplit { const o = reserve(n); return new spgxlogPickSplit(reserved, o); }
  static palloc(n: number = 28): spgxlogPickSplit { const o = allocator.take(allocator.current(), n); return new spgxlogPickSplit(reserved, o); }
  static $size = 28;
}

export class spgxlogVacuumLeaf extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of tuples to become DEAD */
  get nDead(): number { return this.$m.getU16(this.$o); }
  set nDead(v: number) { this.$m.setU16(this.$o, v); }
  /** number of tuples to become PLACEHOLDER */
  get nPlaceholder(): number { return this.$m.getU16(this.$o + 2); }
  set nPlaceholder(v: number) { this.$m.setU16(this.$o + 2, v); }
  /** number of tuples to move */
  get nMove(): number { return this.$m.getU16(this.$o + 4); }
  set nMove(v: number) { this.$m.setU16(this.$o + 4, v); }
  /** number of tuples to re-chain */
  get nChain(): number { return this.$m.getU16(this.$o + 6); }
  set nChain(v: number) { this.$m.setU16(this.$o + 6, v); }
  get stateSrc(): spgxlogState { return new spgxlogState(this.$m, this.$o + 8); }
  set stateSrc(v: spgxlogState) { this.stateSrc.$set(v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 16 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 16 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 16, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): spgxlogVacuumLeaf { return p === null || p.constructor === spgxlogVacuumLeaf ? p : p.$m !== undefined ? new spgxlogVacuumLeaf(p.$m, p.$o) : asView(spgxlogVacuumLeaf, p); }
  static at(p: Ptr, i: number): spgxlogVacuumLeaf { return new spgxlogVacuumLeaf(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): spgxlogVacuumLeaf { return new spgxlogVacuumLeaf(p.$m, p.$o + n); }
  static alloc(n: number = 16): spgxlogVacuumLeaf { const o = reserve(n); return new spgxlogVacuumLeaf(reserved, o); }
  static palloc(n: number = 16): spgxlogVacuumLeaf { const o = allocator.take(allocator.current(), n); return new spgxlogVacuumLeaf(reserved, o); }
  static $size = 16;
}

export class spgxlogVacuumRoot extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of tuples to delete */
  get nDelete(): number { return this.$m.getU16(this.$o); }
  set nDelete(v: number) { this.$m.setU16(this.$o, v); }
  get stateSrc(): spgxlogState { return new spgxlogState(this.$m, this.$o + 4); }
  set stateSrc(v: spgxlogState) { this.stateSrc.$set(v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 12 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 12 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 12, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): spgxlogVacuumRoot { return p === null || p.constructor === spgxlogVacuumRoot ? p : p.$m !== undefined ? new spgxlogVacuumRoot(p.$m, p.$o) : asView(spgxlogVacuumRoot, p); }
  static at(p: Ptr, i: number): spgxlogVacuumRoot { return new spgxlogVacuumRoot(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): spgxlogVacuumRoot { return new spgxlogVacuumRoot(p.$m, p.$o + n); }
  static alloc(n: number = 12): spgxlogVacuumRoot { const o = reserve(n); return new spgxlogVacuumRoot(reserved, o); }
  static palloc(n: number = 12): spgxlogVacuumRoot { const o = allocator.take(allocator.current(), n); return new spgxlogVacuumRoot(reserved, o); }
  static $size = 12;
}

export class spgxlogVacuumRedirect extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** number of redirects to make placeholders */
  get nToPlaceholder(): number { return this.$m.getU16(this.$o); }
  set nToPlaceholder(v: number) { this.$m.setU16(this.$o, v); }
  /** first placeholder tuple to remove */
  get firstPlaceholder(): OffsetNumber { return this.$m.getU16(this.$o + 2); }
  set firstPlaceholder(v: OffsetNumber) { this.$m.setU16(this.$o + 2, v); }
  /** newest XID of removed redirects */
  get snapshotConflictHorizon(): TransactionId { return this.$m.getU32(this.$o + 4); }
  set snapshotConflictHorizon(v: TransactionId) { this.$m.setU32(this.$o + 4, v); }
  get isCatalogRel(): boolean { return this.$m.getBool(this.$o + 8); }
  set isCatalogRel(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  offsets$at(i: number): OffsetNumber { return this.$m.getU16(this.$o + 10 + i * 2); }
  offsets$put(i: number, v: OffsetNumber): OffsetNumber { this.$m.setU16(this.$o + 10 + i * 2, v); return v; }
  get offsets(): Arr<OffsetNumber> { return arrIn(this.$m, this.$o + 10, "u16", -1) as any; }
  set offsets(v: Arr<OffsetNumber>) { setArr(this.offsets, v, -1); }
  static of(p: any): spgxlogVacuumRedirect { return p === null || p.constructor === spgxlogVacuumRedirect ? p : p.$m !== undefined ? new spgxlogVacuumRedirect(p.$m, p.$o) : asView(spgxlogVacuumRedirect, p); }
  static at(p: Ptr, i: number): spgxlogVacuumRedirect { return new spgxlogVacuumRedirect(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): spgxlogVacuumRedirect { return new spgxlogVacuumRedirect(p.$m, p.$o + n); }
  static alloc(n: number = 12): spgxlogVacuumRedirect { const o = reserve(n); return new spgxlogVacuumRedirect(reserved, o); }
  static palloc(n: number = 12): spgxlogVacuumRedirect { const o = allocator.take(allocator.current(), n); return new spgxlogVacuumRedirect(reserved, o); }
  static $size = 12;
}
