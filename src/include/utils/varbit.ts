import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';

export const VARBITMAXLEN = 2147483640;
export const BITMASK = 255;
export const VARBITHDRSZ = 4;

/**
 * Modeled on varlena from c.h, but data type is uint8.
 *
 * Caution: if bit_len is not a multiple of BITS_PER_BYTE, the low-order
 * bits of the last byte of bit_dat[] are unused and MUST be zeroes.
 * (This allows bit_cmp() to not bother masking the last byte.)
 * Also, there should not be any excess bytes counted in the header length.
 */
export class VarBit extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** number of valid bits */
  get bit_len(): number { return this.$m.getI32(this.$o + 4); }
  set bit_len(v: number) { this.$m.setI32(this.$o + 4, v); }
  bit_dat$at(i: number): number { return this.$m.getU8(this.$o + 8 + i); }
  bit_dat$put(i: number, v: number): number { this.$m.setU8(this.$o + 8 + i, v); return v; }
  get bit_dat(): Ptr { return new Ptr(this.$m, this.$o + 8); }
  set bit_dat(v: Ptr) { setArr(this.bit_dat, v, -1); }
  static of(p: any): VarBit { return p === null || p.constructor === VarBit ? p : p.$m !== undefined ? new VarBit(p.$m, p.$o) : asView(VarBit, p); }
  static at(p: Ptr, i: number): VarBit { return new VarBit(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): VarBit { return new VarBit(p.$m, p.$o + n); }
  static alloc(n: number = 8): VarBit { const o = reserve(n); return new VarBit(reserved, o); }
  static palloc(n: number = 8): VarBit { const o = allocator.take(allocator.current(), n); return new VarBit(reserved, o); }
  static $size = 8;
}
