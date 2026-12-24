import { Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, fieldBox, reserve, reserved } from '../runtime/c.ts';
import type { Arr } from '../runtime/c.ts';

/**
 * pg_ternary
 *   Boolean value with an extra "unset" value
 *
 * This enum can be used for values that want to distinguish between true,
 * false, and unset.
 */

export const PG_TERNARY_FALSE: number = 0;
export const PG_TERNARY_TRUE: number = 1;
export const PG_TERNARY_UNSET: number = -1;
export type pg_ternary = number;

/**
 * A NullableDatum is used in places where both a Datum and its nullness needs
 * to be stored. This can be more efficient than storing datums and nullness
 * in separate arrays, due to better spatial locality, even if more space may
 * be wasted due to padding.
 */
export class NullableDatum extends Struct {
  value$v: Datum = 0;
  value$p: Arr<Datum> = null;
  get value(): Datum { const p = this.value$p; return p === null ? this.value$v : p[0]; }
  set value(v: Datum) { const p = this.value$p; if (p === null) this.value$v = v; else p[0] = v; }
  get value$(): Arr<Datum> { return (this.value$p ??= fieldBox(this.value$v, "datum")); }
  isnull$v: boolean = false;
  isnull$p: Arr<boolean> = null;
  get isnull(): boolean { const p = this.isnull$p; return p === null ? this.isnull$v : p[0]; }
  set isnull(v: boolean) { const p = this.isnull$p; if (p === null) this.isnull$v = v; else p[0] = v; }
  get isnull$(): Arr<boolean> { return (this.isnull$p ??= fieldBox(this.isnull$v, "bool")); }
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.value = 0; this.isnull = false; }
  static at(p: NullableDatum, i: number): NullableDatum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "datum", 0], ["isnull", 8, "bool", 0]];
}

export class Anon_postgres_h_466 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): number { return this.$m.getI32(this.$o); }
  set value(v: number) { this.$m.setI32(this.$o, v); }
  get retval(): number { return this.$m.getF32(this.$o); }
  set retval(v: number) { this.$m.setF32(this.$o, v); }
  static of(p: any): Anon_postgres_h_466 { return p === null || p.constructor === Anon_postgres_h_466 ? p : p.$m !== undefined ? new Anon_postgres_h_466(p.$m, p.$o) : asView(Anon_postgres_h_466, p); }
  static at(p: Ptr, i: number): Anon_postgres_h_466 { return new Anon_postgres_h_466(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): Anon_postgres_h_466 { return new Anon_postgres_h_466(p.$m, p.$o + n); }
  static alloc(n: number = 4): Anon_postgres_h_466 { const o = reserve(n); return new Anon_postgres_h_466(reserved, o); }
  static palloc(n: number = 4): Anon_postgres_h_466 { const o = allocator.take(allocator.current(), n); return new Anon_postgres_h_466(reserved, o); }
  static $size = 4;
}

export class Anon_postgres_h_483 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): number { return this.$m.getF32(this.$o); }
  set value(v: number) { this.$m.setF32(this.$o, v); }
  get retval(): number { return this.$m.getI32(this.$o); }
  set retval(v: number) { this.$m.setI32(this.$o, v); }
  static of(p: any): Anon_postgres_h_483 { return p === null || p.constructor === Anon_postgres_h_483 ? p : p.$m !== undefined ? new Anon_postgres_h_483(p.$m, p.$o) : asView(Anon_postgres_h_483, p); }
  static at(p: Ptr, i: number): Anon_postgres_h_483 { return new Anon_postgres_h_483(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): Anon_postgres_h_483 { return new Anon_postgres_h_483(p.$m, p.$o + n); }
  static alloc(n: number = 4): Anon_postgres_h_483 { const o = reserve(n); return new Anon_postgres_h_483(reserved, o); }
  static palloc(n: number = 4): Anon_postgres_h_483 { const o = allocator.take(allocator.current(), n); return new Anon_postgres_h_483(reserved, o); }
  static $size = 4;
}

export class Anon_postgres_h_500 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): bigint { return this.$m.getI64(this.$o); }
  set value(v: bigint) { this.$m.setI64(this.$o, v); }
  get retval(): number { return this.$m.getF64(this.$o); }
  set retval(v: number) { this.$m.setF64(this.$o, v); }
  static of(p: any): Anon_postgres_h_500 { return p === null || p.constructor === Anon_postgres_h_500 ? p : p.$m !== undefined ? new Anon_postgres_h_500(p.$m, p.$o) : asView(Anon_postgres_h_500, p); }
  static at(p: Ptr, i: number): Anon_postgres_h_500 { return new Anon_postgres_h_500(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_postgres_h_500 { return new Anon_postgres_h_500(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_postgres_h_500 { const o = reserve(n); return new Anon_postgres_h_500(reserved, o); }
  static palloc(n: number = 8): Anon_postgres_h_500 { const o = allocator.take(allocator.current(), n); return new Anon_postgres_h_500(reserved, o); }
  static $size = 8;
}

export class Anon_postgres_h_517 extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get value(): number { return this.$m.getF64(this.$o); }
  set value(v: number) { this.$m.setF64(this.$o, v); }
  get retval(): bigint { return this.$m.getI64(this.$o); }
  set retval(v: bigint) { this.$m.setI64(this.$o, v); }
  static of(p: any): Anon_postgres_h_517 { return p === null || p.constructor === Anon_postgres_h_517 ? p : p.$m !== undefined ? new Anon_postgres_h_517(p.$m, p.$o) : asView(Anon_postgres_h_517, p); }
  static at(p: Ptr, i: number): Anon_postgres_h_517 { return new Anon_postgres_h_517(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): Anon_postgres_h_517 { return new Anon_postgres_h_517(p.$m, p.$o + n); }
  static alloc(n: number = 8): Anon_postgres_h_517 { const o = reserve(n); return new Anon_postgres_h_517(reserved, o); }
  static palloc(n: number = 8): Anon_postgres_h_517 { const o = allocator.take(allocator.current(), n); return new Anon_postgres_h_517(reserved, o); }
  static $size = 8;
}
