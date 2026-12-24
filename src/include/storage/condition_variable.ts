import { proclist_head } from './proclist_types.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved, setArr } from '../../runtime/c.ts';
import type { slock_t } from './s_lock.ts';

export class ConditionVariable extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** spinlock protecting the wakeup list */
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  /** list of wake-able processes */
  get wakeup(): proclist_head { return new proclist_head(this.$m, this.$o + 4); }
  set wakeup(v: proclist_head) { this.wakeup.$set(v); }
  static of(p: any): ConditionVariable { return p === null || p.constructor === ConditionVariable ? p : p.$m !== undefined ? new ConditionVariable(p.$m, p.$o) : asView(ConditionVariable, p); }
  static at(p: Ptr, i: number): ConditionVariable { return new ConditionVariable(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): ConditionVariable { return new ConditionVariable(p.$m, p.$o + n); }
  static alloc(n: number = 12): ConditionVariable { const o = reserve(n); return new ConditionVariable(reserved, o); }
  static palloc(n: number = 12): ConditionVariable { const o = allocator.take(allocator.current(), n); return new ConditionVariable(reserved, o); }
  static $size = 12;
}

/**
 * Pad a condition variable to a power-of-two size so that an array of
 * condition variables does not cross a cache line boundary.
 */
export class ConditionVariableMinimallyPadded extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get cv(): ConditionVariable { return new ConditionVariable(this.$m, this.$o); }
  set cv(v: ConditionVariable) { this.cv.$set(v); }
  pad$at(i: number): number { return this.$m.getI8(this.$o + i); }
  pad$put(i: number, v: number): number { this.$m.setI8(this.$o + i, v); return v; }
  get pad(): Ptr { return new Ptr(this.$m, this.$o); }
  set pad(v: Ptr) { setArr(this.pad, v, 16); }
  static of(p: any): ConditionVariableMinimallyPadded { return p === null || p.constructor === ConditionVariableMinimallyPadded ? p : p.$m !== undefined ? new ConditionVariableMinimallyPadded(p.$m, p.$o) : asView(ConditionVariableMinimallyPadded, p); }
  static at(p: Ptr, i: number): ConditionVariableMinimallyPadded { return new ConditionVariableMinimallyPadded(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): ConditionVariableMinimallyPadded { return new ConditionVariableMinimallyPadded(p.$m, p.$o + n); }
  static alloc(n: number = 16): ConditionVariableMinimallyPadded { const o = reserve(n); return new ConditionVariableMinimallyPadded(reserved, o); }
  static palloc(n: number = 16): ConditionVariableMinimallyPadded { const o = allocator.take(allocator.current(), n); return new ConditionVariableMinimallyPadded(reserved, o); }
  static $size = 16;
}
