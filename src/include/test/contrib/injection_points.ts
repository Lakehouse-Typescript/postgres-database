import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../../runtime/c.ts';

export const INJ_CONDITION_ALWAYS: number = 0;
export const INJ_CONDITION_PID: number = 1;
export type InjectionPointConditionType = number;

export class InjectionPointCondition extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get type(): InjectionPointConditionType { return this.$m.getI32(this.$o); }
  set type(v: InjectionPointConditionType) { this.$m.setI32(this.$o, v); }
  get pid(): number { return this.$m.getI32(this.$o + 4); }
  set pid(v: number) { this.$m.setI32(this.$o + 4, v); }
  static of(p: any): InjectionPointCondition { return p === null || p.constructor === InjectionPointCondition ? p : p.$m !== undefined ? new InjectionPointCondition(p.$m, p.$o) : asView(InjectionPointCondition, p); }
  static at(p: Ptr, i: number): InjectionPointCondition { return new InjectionPointCondition(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): InjectionPointCondition { return new InjectionPointCondition(p.$m, p.$o + n); }
  static alloc(n: number = 8): InjectionPointCondition { const o = reserve(n); return new InjectionPointCondition(reserved, o); }
  static palloc(n: number = 8): InjectionPointCondition { const o = allocator.take(allocator.current(), n); return new InjectionPointCondition(reserved, o); }
  static $size = 8;
}
