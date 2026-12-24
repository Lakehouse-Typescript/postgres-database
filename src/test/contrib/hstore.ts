import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, reserve, reserved } from '../../runtime/c.ts';

export const HS_FLAG_NEWVERSION = 2147483648;
export const HENTRY_POSMASK = 1073741823;
export const HENTRY_ISNULL = 1073741824;
export const HENTRY_ISFIRST = 2147483648;
export const HStoreContainsStrategyNumber = 7;
export const HStoreExistsStrategyNumber = 9;
export const HStoreExistsAnyStrategyNumber = 10;
export const HStoreExistsAllStrategyNumber = 11;
export const HStoreOldContainsStrategyNumber = 13;
export const HSTORE_MAX_KEY_LEN = 1073741823;
export const HSTORE_MAX_VALUE_LEN = 1073741823;
export const HSHRDSIZE = 8;

/**
 * HEntry: there is one of these for each key _and_ value in an hstore
 *
 * the position offset points to the _end_ so that we can get the length
 * by subtraction from the previous entry.  the ISFIRST flag lets us tell
 * whether there is a previous entry.
 */
export class HEntry extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get entry(): number { return this.$m.getU32(this.$o); }
  set entry(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): HEntry { return p === null || p.constructor === HEntry ? p : p.$m !== undefined ? new HEntry(p.$m, p.$o) : asView(HEntry, p); }
  static at(p: Ptr, i: number): HEntry { return new HEntry(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): HEntry { return new HEntry(p.$m, p.$o + n); }
  static alloc(n: number = 4): HEntry { const o = reserve(n); return new HEntry(reserved, o); }
  static palloc(n: number = 4): HEntry { const o = allocator.take(allocator.current(), n); return new HEntry(reserved, o); }
  static $size = 4;
}

export class HStore extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** flags and number of items in hstore */
  get size_(): number { return this.$m.getU32(this.$o + 4); }
  set size_(v: number) { this.$m.setU32(this.$o + 4, v); }
  static of(p: any): HStore { return p === null || p.constructor === HStore ? p : p.$m !== undefined ? new HStore(p.$m, p.$o) : asView(HStore, p); }
  static at(p: Ptr, i: number): HStore { return new HStore(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): HStore { return new HStore(p.$m, p.$o + n); }
  static alloc(n: number = 8): HStore { const o = reserve(n); return new HStore(reserved, o); }
  static palloc(n: number = 8): HStore { const o = allocator.take(allocator.current(), n); return new HStore(reserved, o); }
  static $size = 8;
}

/**
 * Pairs is a "decompressed" representation of one key/value pair.
 * The two strings are not necessarily null-terminated.
 */
export class Pairs extends Struct {
  key: Ptr = null;
  val: Ptr = null;
  keylen: number = 0;
  vallen: number = 0;
  /** value is null? */
  isnull: boolean = false;
  /** need to pfree the value? */
  needfree: boolean = false;
  $copy(s: any): void { this.key = s.key; this.val = s.val; this.keylen = s.keylen; this.vallen = s.vallen; this.isnull = s.isnull; this.needfree = s.needfree; }
  $clear(): void { this.key = null; this.val = null; this.keylen = 0; this.vallen = 0; this.isnull = false; this.needfree = false; }
  static at(p: Pairs, i: number): Pairs { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["key", 0, "ptr", 0], ["val", 8, "ptr", 0], ["keylen", 16, "un64", 0], ["vallen", 24, "un64", 0], ["isnull", 32, "bool", 0], ["needfree", 33, "bool", 0]];
}
