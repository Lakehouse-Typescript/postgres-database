import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';

export class pg_atomic_flag extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): number { return this.$m.getI32(this.$o); }
  set value(v: number) { this.$m.setI32(this.$o, v); }
  static of(p: any): pg_atomic_flag { return p === null || p.constructor === pg_atomic_flag ? p : p.$m !== undefined ? new pg_atomic_flag(p.$m, p.$o) : asView(pg_atomic_flag, p); }
  static at(p: Ptr, i: number): pg_atomic_flag { return new pg_atomic_flag(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): pg_atomic_flag { return new pg_atomic_flag(p.$m, p.$o + n); }
  static alloc(n: number = 4): pg_atomic_flag { const o = reserve(n); return new pg_atomic_flag(reserved, o); }
  static palloc(n: number = 4): pg_atomic_flag { const o = allocator.take(allocator.current(), n); return new pg_atomic_flag(reserved, o); }
  static $size = 4;
}

export class pg_atomic_uint32 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): number { return this.$m.getU32(this.$o); }
  set value(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): pg_atomic_uint32 { return p === null || p.constructor === pg_atomic_uint32 ? p : p.$m !== undefined ? new pg_atomic_uint32(p.$m, p.$o) : asView(pg_atomic_uint32, p); }
  static at(p: Ptr, i: number): pg_atomic_uint32 { return new pg_atomic_uint32(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): pg_atomic_uint32 { return new pg_atomic_uint32(p.$m, p.$o + n); }
  static alloc(n: number = 4): pg_atomic_uint32 { const o = reserve(n); return new pg_atomic_uint32(reserved, o); }
  static palloc(n: number = 4): pg_atomic_uint32 { const o = allocator.take(allocator.current(), n); return new pg_atomic_uint32(reserved, o); }
  static $size = 4;
}

export class pg_atomic_uint64 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): bigint { return this.$m.getU64(this.$o); }
  set value(v: bigint) { this.$m.setU64(this.$o, v); }
  static of(p: any): pg_atomic_uint64 { return p === null || p.constructor === pg_atomic_uint64 ? p : p.$m !== undefined ? new pg_atomic_uint64(p.$m, p.$o) : asView(pg_atomic_uint64, p); }
  static at(p: Ptr, i: number): pg_atomic_uint64 { return new pg_atomic_uint64(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): pg_atomic_uint64 { return new pg_atomic_uint64(p.$m, p.$o + n); }
  static alloc(n: number = 8): pg_atomic_uint64 { const o = reserve(n); return new pg_atomic_uint64(reserved, o); }
  static palloc(n: number = 8): pg_atomic_uint64 { const o = allocator.take(allocator.current(), n); return new pg_atomic_uint64(reserved, o); }
  static $size = 8;
}
