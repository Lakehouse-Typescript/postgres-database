import { ConditionVariable } from './condition_variable.ts';
import { Mem, Ptr, View, allocator, asView, reserve, reserved } from '../../runtime/c.ts';
import type { slock_t } from './s_lock.ts';

export class Barrier extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get mutex(): slock_t { return this.$m.getI32(this.$o); }
  set mutex(v: slock_t) { this.$m.setI32(this.$o, v); }
  /** phase counter */
  get phase(): number { return this.$m.getI32(this.$o + 4); }
  set phase(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** the number of participants attached */
  get participants(): number { return this.$m.getI32(this.$o + 8); }
  set participants(v: number) { this.$m.setI32(this.$o + 8, v); }
  get arrived(): number { return this.$m.getI32(this.$o + 12); }
  set arrived(v: number) { this.$m.setI32(this.$o + 12, v); }
  /** highest phase elected */
  get elected(): number { return this.$m.getI32(this.$o + 16); }
  set elected(v: number) { this.$m.setI32(this.$o + 16, v); }
  /** used only for assertions */
  get static_party(): boolean { return this.$m.getBool(this.$o + 20); }
  set static_party(v: boolean) { this.$m.setBool(this.$o + 20, v); }
  get condition_variable(): ConditionVariable { return new ConditionVariable(this.$m, this.$o + 24); }
  set condition_variable(v: ConditionVariable) { this.condition_variable.$set(v); }
  static of(p: any): Barrier { return p === null || p.constructor === Barrier ? p : p.$m !== undefined ? new Barrier(p.$m, p.$o) : asView(Barrier, p); }
  static at(p: Ptr, i: number): Barrier { return new Barrier(p.$m, p.$o + i * 36); }
  static from(p: Ptr, n: number): Barrier { return new Barrier(p.$m, p.$o + n); }
  static alloc(n: number = 36): Barrier { const o = reserve(n); return new Barrier(reserved, o); }
  static palloc(n: number = 36): Barrier { const o = allocator.take(allocator.current(), n); return new Barrier(reserved, o); }
  static $size = 36;
}
