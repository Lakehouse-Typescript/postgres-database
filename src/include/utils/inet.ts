import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const PGSQL_AF_INET = 2;
export const PGSQL_AF_INET6 = 3;

/**
 * This is the internal storage format for IP addresses
 * (both INET and CIDR datatypes):
 */
export class inet_struct extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** PGSQL_AF_INET or PGSQL_AF_INET6 */
  get family(): number { return this.$m.getU8(this.$o); }
  set family(v: number) { this.$m.setU8(this.$o, v); }
  /** number of bits in netmask */
  get bits(): number { return this.$m.getU8(this.$o + 1); }
  set bits(v: number) { this.$m.setU8(this.$o + 1, v); }
  /** up to 128 bits of address */
  ipaddr$at(i: number): number { return this.$m.getU8(this.$o + 2 + i); }
  ipaddr$put(i: number, v: number): number { this.$m.setU8(this.$o + 2 + i, v); return v; }
  get ipaddr(): Ptr { return new Ptr(this.$m, this.$o + 2); }
  set ipaddr(v: Ptr) { setArr(this.ipaddr, v, 16); }
  static of(p: any): inet_struct { return p === null || p.constructor === inet_struct ? p : p.$m !== undefined ? new inet_struct(p.$m, p.$o) : asView(inet_struct, p); }
  static at(p: Ptr, i: number): inet_struct { return new inet_struct(p.$m, p.$o + i * 18); }
  static from(p: Ptr, n: number): inet_struct { return new inet_struct(p.$m, p.$o + n); }
  static alloc(n: number = 18): inet_struct { const o = reserve(n); return new inet_struct(reserved, o); }
  static palloc(n: number = 18): inet_struct { const o = allocator.take(allocator.current(), n); return new inet_struct(reserved, o); }
  static $size = 18;
}

/**
 * Both INET and CIDR addresses are represented within Postgres as varlena
 * objects, ie, there is a varlena header in front of the struct type
 * depicted above.  This struct depicts what we actually have in memory
 * in "uncompressed" cases.  Note that since the maximum data size is only
 * 18 bytes, INET/CIDR will invariably be stored into tuples using the
 * 1-byte-header varlena format.  However, we have to be prepared to cope
 * with the 4-byte-header format too, because various code may helpfully
 * try to "decompress" 1-byte-header datums.
 */
export class inet extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** Do not touch this field directly! */
  vl_len_$at(i: number): number { return this.$m.getI8(this.$o + i); }
  vl_len_$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get vl_len_(): Ptr { return new Ptr(this.$m, this.$o); }
  set vl_len_(v: Ptr) { setArr(this.vl_len_, v, 4); }
  get inet_data(): inet_struct { return new inet_struct(this.$m, this.$o + 4); }
  set inet_data(v: inet_struct) { this.inet_data.$set(v); }
  static of(p: any): inet { return p === null || p.constructor === inet ? p : p.$m !== undefined ? new inet(p.$m, p.$o) : asView(inet, p); }
  static at(p: Ptr, i: number): inet { return new inet(p.$m, p.$o + i * 22); }
  static from(p: Ptr, n: number): inet { return new inet(p.$m, p.$o + n); }
  static alloc(n: number = 22): inet { const o = reserve(n); return new inet(reserved, o); }
  static palloc(n: number = 22): inet { const o = allocator.take(allocator.current(), n); return new inet(reserved, o); }
  static $size = 22;
}

/** This is the internal storage format for MAC addresses: */
export class macaddr extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get a(): number { return this.$m.getU8(this.$o); }
  set a(v: number) { this.$m.setU8(this.$o, v); }
  get b(): number { return this.$m.getU8(this.$o + 1); }
  set b(v: number) { this.$m.setU8(this.$o + 1, v); }
  get c(): number { return this.$m.getU8(this.$o + 2); }
  set c(v: number) { this.$m.setU8(this.$o + 2, v); }
  get d(): number { return this.$m.getU8(this.$o + 3); }
  set d(v: number) { this.$m.setU8(this.$o + 3, v); }
  get e(): number { return this.$m.getU8(this.$o + 4); }
  set e(v: number) { this.$m.setU8(this.$o + 4, v); }
  get f(): number { return this.$m.getU8(this.$o + 5); }
  set f(v: number) { this.$m.setU8(this.$o + 5, v); }
  static of(p: any): macaddr { return p === null || p.constructor === macaddr ? p : p.$m !== undefined ? new macaddr(p.$m, p.$o) : asView(macaddr, p); }
  static at(p: Ptr, i: number): macaddr { return new macaddr(p.$m, p.$o + i * 6); }
  static from(p: Ptr, n: number): macaddr { return new macaddr(p.$m, p.$o + n); }
  static alloc(n: number = 6): macaddr { const o = reserve(n); return new macaddr(reserved, o); }
  static palloc(n: number = 6): macaddr { const o = allocator.take(allocator.current(), n); return new macaddr(reserved, o); }
  static $size = 6;
}

/** This is the internal storage format for MAC8 addresses: */
export class macaddr8 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get a(): number { return this.$m.getU8(this.$o); }
  set a(v: number) { this.$m.setU8(this.$o, v); }
  get b(): number { return this.$m.getU8(this.$o + 1); }
  set b(v: number) { this.$m.setU8(this.$o + 1, v); }
  get c(): number { return this.$m.getU8(this.$o + 2); }
  set c(v: number) { this.$m.setU8(this.$o + 2, v); }
  get d(): number { return this.$m.getU8(this.$o + 3); }
  set d(v: number) { this.$m.setU8(this.$o + 3, v); }
  get e(): number { return this.$m.getU8(this.$o + 4); }
  set e(v: number) { this.$m.setU8(this.$o + 4, v); }
  get f(): number { return this.$m.getU8(this.$o + 5); }
  set f(v: number) { this.$m.setU8(this.$o + 5, v); }
  get g(): number { return this.$m.getU8(this.$o + 6); }
  set g(v: number) { this.$m.setU8(this.$o + 6, v); }
  get h(): number { return this.$m.getU8(this.$o + 7); }
  set h(v: number) { this.$m.setU8(this.$o + 7, v); }
  static of(p: any): macaddr8 { return p === null || p.constructor === macaddr8 ? p : p.$m !== undefined ? new macaddr8(p.$m, p.$o) : asView(macaddr8, p); }
  static at(p: Ptr, i: number): macaddr8 { return new macaddr8(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): macaddr8 { return new macaddr8(p.$m, p.$o + n); }
  static alloc(n: number = 8): macaddr8 { const o = reserve(n); return new macaddr8(reserved, o); }
  static palloc(n: number = 8): macaddr8 { const o = allocator.take(allocator.current(), n); return new macaddr8(reserved, o); }
  static $size = 8;
}
