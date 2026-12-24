import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

/**
 * Latch structure should be treated as opaque and only accessed through
 * the public functions. It is defined here to allow embedding Latches as
 * part of bigger structs.
 */
export class Latch extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get is_set(): number { return this.$m.getI32(this.$o); }
  set is_set(v: number) { this.$m.setI32(this.$o, v); }
  get maybe_sleeping(): number { return this.$m.getI32(this.$o + 4); }
  set maybe_sleeping(v: number) { this.$m.setI32(this.$o + 4, v); }
  get is_shared(): boolean { return this.$m.getBool(this.$o + 8); }
  set is_shared(v: boolean) { this.$m.setBool(this.$o + 8, v); }
  get owner_pid(): number { return this.$m.getI32(this.$o + 12); }
  set owner_pid(v: number) { this.$m.setI32(this.$o + 12, v); }
  static of(p: any): Latch { return p === null || p.constructor === Latch ? p : p.$m !== undefined ? new Latch(p.$m, p.$o) : asView(Latch, p); }
  static at(p: Ptr, i: number): Latch { return new Latch(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): Latch { return new Latch(p.$m, p.$o + n); }
  static alloc(n: number = 16): Latch { const o = reserve(n); return new Latch(reserved, o); }
  static palloc(n: number = 16): Latch { const o = allocator.take(allocator.current(), n); return new Latch(reserved, o); }
  static $size = 16;
}
