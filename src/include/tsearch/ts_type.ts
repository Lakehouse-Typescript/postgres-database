import { Arr, Mem, Ptr, View, allocator, arrIn, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const MAXNUMPOS = 256;
export const MAXENTRYPOS = 16384;
export const MAXSTRLEN = 2047;
export const MAXSTRPOS = 1048575;
export const OP_AND = 2;
export const OP_OR = 3;
export const OP_PHRASE = 4;
export const QI_VAL = 1;
export const OP_NOT = 1;
export const QI_OPR = 2;
export const QI_VALSTOP = 3;
export const HDRSIZETQ = 8;
export const DATAHDRSIZE = 8;
export type WordEntryPos = number;
export type QueryItemType = number;

export class WordEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get haspos(): number { return (this.$m.getU32(this.$o) >>> 0) & 1; }
  set haspos(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294967294) | ((v & 1) << 0)); }
  /** MAX 2Kb */
  get len(): number { return (this.$m.getU32(this.$o) >>> 1) & 2047; }
  set len(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4294963201) | ((v & 2047) << 1)); }
  /** MAX 1Mb */
  get pos(): number { return (this.$m.getU32(this.$o) >>> 12) & 1048575; }
  set pos(v: number) { this.$m.setU32(this.$o, (this.$m.getU32(this.$o) & 4095) | ((v & 1048575) << 12)); }
  static of(p: any): WordEntry { return p === null || p.constructor === WordEntry ? p : p.$m !== undefined ? new WordEntry(p.$m, p.$o) : asView(WordEntry, p); }
  static at(p: Ptr, i: number): WordEntry { return new WordEntry(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): WordEntry { return new WordEntry(p.$m, p.$o + n); }
  static alloc(n: number = 4): WordEntry { const o = reserve(n); return new WordEntry(reserved, o); }
  static palloc(n: number = 4): WordEntry { const o = allocator.take(allocator.current(), n); return new WordEntry(reserved, o); }
  static $size = 4;
}

export class WordEntryPosVector extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get npos(): number { return this.$m.getU16(this.$o); }
  set npos(v: number) { this.$m.setU16(this.$o, v); }
  pos$at(i: number): WordEntryPos { return this.$m.getU16(this.$o + 2 + i * 2); }
  pos$put(i: number, v: WordEntryPos): WordEntryPos { this.$m.setU16(this.$o + 2 + i * 2, v); return v; }
  get pos(): Arr<WordEntryPos> { return arrIn(this.$m, this.$o + 2, "u16", -1) as any; }
  set pos(v: Arr<WordEntryPos>) { setArr(this.pos, v, -1); }
  static of(p: any): WordEntryPosVector { return p === null || p.constructor === WordEntryPosVector ? p : p.$m !== undefined ? new WordEntryPosVector(p.$m, p.$o) : asView(WordEntryPosVector, p); }
  static at(p: Ptr, i: number): WordEntryPosVector { return new WordEntryPosVector(p.$m, p.$o + i * 2); }
  static from(p: Ptr, n: number): WordEntryPosVector { return new WordEntryPosVector(p.$m, p.$o + n); }
  static alloc(n: number = 2): WordEntryPosVector { const o = reserve(n); return new WordEntryPosVector(reserved, o); }
  static palloc(n: number = 2): WordEntryPosVector { const o = allocator.take(allocator.current(), n); return new WordEntryPosVector(reserved, o); }
  static $size = 2;
}

/** WordEntryPosVector with exactly 1 entry */
export class WordEntryPosVector1 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get npos(): number { return this.$m.getU16(this.$o); }
  set npos(v: number) { this.$m.setU16(this.$o, v); }
  pos$at(i: number): WordEntryPos { return this.$m.getU16(this.$o + 2 + i * 2); }
  pos$put(i: number, v: WordEntryPos): WordEntryPos { this.$m.setU16(this.$o + 2 + i * 2, v); return v; }
  get pos(): Arr<WordEntryPos> { return arrIn(this.$m, this.$o + 2, "u16", 1) as any; }
  set pos(v: Arr<WordEntryPos>) { setArr(this.pos, v, 1); }
  static of(p: any): WordEntryPosVector1 { return p === null || p.constructor === WordEntryPosVector1 ? p : p.$m !== undefined ? new WordEntryPosVector1(p.$m, p.$o) : asView(WordEntryPosVector1, p); }
  static at(p: Ptr, i: number): WordEntryPosVector1 { return new WordEntryPosVector1(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): WordEntryPosVector1 { return new WordEntryPosVector1(p.$m, p.$o + n); }
  static alloc(n: number = 4): WordEntryPosVector1 { const o = reserve(n); return new WordEntryPosVector1(reserved, o); }
  static palloc(n: number = 4): WordEntryPosVector1 { const o = allocator.take(allocator.current(), n); return new WordEntryPosVector1(reserved, o); }
  static $size = 4;
}

/** This struct represents a complete tsvector datum */
export class TSVectorData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** number of entries[] items */
  get size(): number { return this.$m.getI32(this.$o + 4); }
  set size(v: number) { this.$m.setI32(this.$o + 4, v); }
  get entries(): WordEntry { return new WordEntry(this.$m, this.$o + 8); }
  set entries(v: WordEntry) { setArr(this.entries, v, -1); }
  static of(p: any): TSVectorData { return p === null || p.constructor === TSVectorData ? p : p.$m !== undefined ? new TSVectorData(p.$m, p.$o) : asView(TSVectorData, p); }
  static at(p: Ptr, i: number): TSVectorData { return new TSVectorData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): TSVectorData { return new TSVectorData(p.$m, p.$o + n); }
  static alloc(n: number = 8): TSVectorData { const o = reserve(n); return new TSVectorData(reserved, o); }
  static palloc(n: number = 8): TSVectorData { const o = allocator.take(allocator.current(), n); return new TSVectorData(reserved, o); }
  static $size = 8;
}

/** QueryItem is one node in tsquery - operator or operand. */
export class QueryOperand extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** operand or kind of operator (ts_tokentype) */
  get type(): QueryItemType { return this.$m.getI8(this.$o); }
  set type(v: QueryItemType) { this.$m.setI8(this.$o, v); }
  get weight(): number { return this.$m.getU8(this.$o + 1); }
  set weight(v: number) { this.$m.setU8(this.$o + 1, v); }
  /** true if it's a prefix search */
  get prefix(): boolean { return this.$m.getBool(this.$o + 2); }
  set prefix(v: boolean) { this.$m.setBool(this.$o + 2, v); }
  get valcrc(): number { return this.$m.getI32(this.$o + 4); }
  set valcrc(v: number) { this.$m.setI32(this.$o + 4, v); }
  get length(): number { return (this.$m.getU32(this.$o + 8) >>> 0) & 4095; }
  set length(v: number) { this.$m.setU32(this.$o + 8, (this.$m.getU32(this.$o + 8) & 4294963200) | ((v & 4095) << 0)); }
  get distance(): number { return (this.$m.getU32(this.$o + 8) >>> 12) & 1048575; }
  set distance(v: number) { this.$m.setU32(this.$o + 8, (this.$m.getU32(this.$o + 8) & 4095) | ((v & 1048575) << 12)); }
  static of(p: any): QueryOperand { return p === null || p.constructor === QueryOperand ? p : p.$m !== undefined ? new QueryOperand(p.$m, p.$o) : asView(QueryOperand, p); }
  static at(p: Ptr, i: number): QueryOperand { return new QueryOperand(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): QueryOperand { return new QueryOperand(p.$m, p.$o + n); }
  static alloc(n: number = 12): QueryOperand { const o = reserve(n); return new QueryOperand(reserved, o); }
  static palloc(n: number = 12): QueryOperand { const o = allocator.take(allocator.current(), n); return new QueryOperand(reserved, o); }
  static $size = 12;
}

export class QueryOperator extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get type(): QueryItemType { return this.$m.getI8(this.$o); }
  set type(v: QueryItemType) { this.$m.setI8(this.$o, v); }
  /** see above */
  get oper(): number { return this.$m.getI8(this.$o + 1); }
  set oper(v: number) { this.$m.setI8(this.$o + 1, v); }
  /** distance between args for OP_PHRASE */
  get distance(): number { return this.$m.getI16(this.$o + 2); }
  set distance(v: number) { this.$m.setI16(this.$o + 2, v); }
  get left(): number { return this.$m.getU32(this.$o + 4); }
  set left(v: number) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): QueryOperator { return p === null || p.constructor === QueryOperator ? p : p.$m !== undefined ? new QueryOperator(p.$m, p.$o) : asView(QueryOperator, p); }
  static at(p: Ptr, i: number): QueryOperator { return new QueryOperator(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): QueryOperator { return new QueryOperator(p.$m, p.$o + n); }
  static alloc(n: number = 8): QueryOperator { const o = reserve(n); return new QueryOperator(reserved, o); }
  static palloc(n: number = 8): QueryOperator { const o = allocator.take(allocator.current(), n); return new QueryOperator(reserved, o); }
  static $size = 8;
}

/**
 * Note: TSQuery is 4-bytes aligned, so make sure there's no fields
 * inside QueryItem requiring 8-byte alignment, like int64.
 */
export class QueryItem extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get type(): QueryItemType { return this.$m.getI8(this.$o); }
  set type(v: QueryItemType) { this.$m.setI8(this.$o, v); }
  get qoperator(): QueryOperator { return new QueryOperator(this.$m, this.$o); }
  set qoperator(v: QueryOperator) { this.qoperator.$set(v); }
  get qoperand(): QueryOperand { return new QueryOperand(this.$m, this.$o); }
  set qoperand(v: QueryOperand) { this.qoperand.$set(v); }
  static of(p: any): QueryItem { return p === null || p.constructor === QueryItem ? p : p.$m !== undefined ? new QueryItem(p.$m, p.$o) : asView(QueryItem, p); }
  static at(p: Ptr, i: number): QueryItem { return new QueryItem(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): QueryItem { return new QueryItem(p.$m, p.$o + n); }
  static alloc(n: number = 12): QueryItem { const o = reserve(n); return new QueryItem(reserved, o); }
  static palloc(n: number = 12): QueryItem { const o = allocator.take(allocator.current(), n); return new QueryItem(reserved, o); }
  static $size = 12;
}

export class TSQueryData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** number of QueryItems */
  get size(): number { return this.$m.getI32(this.$o + 4); }
  set size(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** data starts here */
  data$at(i: number): number { return this.$m.getI8(this.$o + 8 + i); }
  data$put(i: number, v: number): number { this.$m.setI8(this.$o + 8 + i, v); return v; }
  get data(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set data(v: Ptr) { setArr(this.data, v, -1); }
  static of(p: any): TSQueryData { return p === null || p.constructor === TSQueryData ? p : p.$m !== undefined ? new TSQueryData(p.$m, p.$o) : asView(TSQueryData, p); }
  static at(p: Ptr, i: number): TSQueryData { return new TSQueryData(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): TSQueryData { return new TSQueryData(p.$m, p.$o + n); }
  static alloc(n: number = 8): TSQueryData { const o = reserve(n); return new TSQueryData(reserved, o); }
  static palloc(n: number = 8): TSQueryData { const o = allocator.take(allocator.current(), n); return new TSQueryData(reserved, o); }
  static $size = 8;
}
