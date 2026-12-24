import { Mem, Ptr, View, allocator, asView, getPtr, reserve, reserved, setPtr } from '../../runtime/c.ts';

export type InjectionPointCallback = (a0: Ptr, a1: any, a2: any) => void;

/**
 * Injection point data, used when retrieving a list of all the attached
 * injection points.
 */
export class InjectionPointData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get name(): Ptr { return getPtr(this.$m, this.$o, Ptr) as any; }
  set name(v: Ptr) { setPtr(this.$m, this.$o, v); }
  get library(): Ptr { return getPtr(this.$m, this.$o + 8, Ptr) as any; }
  set library(v: Ptr) { setPtr(this.$m, this.$o + 8, v); }
  get function(): Ptr { return getPtr(this.$m, this.$o + 16, Ptr) as any; }
  set function(v: Ptr) { setPtr(this.$m, this.$o + 16, v); }
  static of(p: any): InjectionPointData { return p === null || p.constructor === InjectionPointData ? p : p.$m !== undefined ? new InjectionPointData(p.$m, p.$o) : asView(InjectionPointData, p); }
  static at(p: Ptr, i: number): InjectionPointData { return new InjectionPointData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): InjectionPointData { return new InjectionPointData(p.$m, p.$o + n); }
  static alloc(n: number = 24): InjectionPointData { const o = reserve(n); return new InjectionPointData(reserved, o); }
  static palloc(n: number = 24): InjectionPointData { const o = allocator.take(allocator.current(), n); return new InjectionPointData(reserved, o); }
  static $size = 24;
}
