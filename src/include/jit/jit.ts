import { instr_time, instr_time$V } from '../portability/instr_time.ts';
import { Layout, Mem, Ptr, Struct, View, allocator, asView, elemAt, memset, reserve, reserved, setArr } from '../../runtime/c.ts';

export const PGJIT_PERFORM = 1;
export const PGJIT_INLINE = 4;
export const PGJIT_OPT3 = 2;
export const PGJIT_EXPR = 8;
export const PGJIT_DEFORM = 16;
export const PGJIT_NONE = 0;

export class JitInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get created_functions(): number { return this.$m.getUn64(this.$o); }
  set created_functions(v: number) { this.$m.setUn64(this.$o, v); }
  get generation_counter(): instr_time { return new instr_time$V(this.$m, this.$o + 8) as any as instr_time; }
  set generation_counter(v: instr_time) { this.generation_counter.$set(v); }
  get deform_counter(): instr_time { return new instr_time$V(this.$m, this.$o + 16) as any as instr_time; }
  set deform_counter(v: instr_time) { this.deform_counter.$set(v); }
  get inlining_counter(): instr_time { return new instr_time$V(this.$m, this.$o + 24) as any as instr_time; }
  set inlining_counter(v: instr_time) { this.inlining_counter.$set(v); }
  get optimization_counter(): instr_time { return new instr_time$V(this.$m, this.$o + 32) as any as instr_time; }
  set optimization_counter(v: instr_time) { this.optimization_counter.$set(v); }
  get emission_counter(): instr_time { return new instr_time$V(this.$m, this.$o + 40) as any as instr_time; }
  set emission_counter(v: instr_time) { this.emission_counter.$set(v); }
  static of(p: any): JitInstrumentation { return p === null || p.constructor === JitInstrumentation ? p : p.$m !== undefined ? new JitInstrumentation(p.$m, p.$o) : asView(JitInstrumentation, p); }
  static at(p: Ptr, i: number): JitInstrumentation { return new JitInstrumentation(p.$m, p.$o + i * 48); }
  static from(p: Ptr, n: number): JitInstrumentation { return new JitInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 48): JitInstrumentation { const o = reserve(n); return new JitInstrumentation(reserved, o); }
  static palloc(n: number = 48): JitInstrumentation { const o = allocator.take(allocator.current(), n); return new JitInstrumentation(reserved, o); }
  static $size = 48;
}

/** DSM structure for accumulating jit instrumentation of all workers. */
export class SharedJitInstrumentation extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get num_workers(): number { return this.$m.getI32(this.$o); }
  set num_workers(v: number) { this.$m.setI32(this.$o, v); }
  get jit_instr(): JitInstrumentation { return new JitInstrumentation(this.$m, this.$o + 8); }
  set jit_instr(v: JitInstrumentation) { setArr(this.jit_instr, v, -1); }
  static of(p: any): SharedJitInstrumentation { return p === null || p.constructor === SharedJitInstrumentation ? p : p.$m !== undefined ? new SharedJitInstrumentation(p.$m, p.$o) : asView(SharedJitInstrumentation, p); }
  static at(p: Ptr, i: number): SharedJitInstrumentation { return new SharedJitInstrumentation(p.$m, p.$o + i * 8); }
  static from(p: Ptr, n: number): SharedJitInstrumentation { return new SharedJitInstrumentation(p.$m, p.$o + n); }
  static alloc(n: number = 8): SharedJitInstrumentation { const o = reserve(n); return new SharedJitInstrumentation(reserved, o); }
  static palloc(n: number = 8): SharedJitInstrumentation { const o = allocator.take(allocator.current(), n); return new SharedJitInstrumentation(reserved, o); }
  static $size = 8;
}

export class JitContext extends Struct {
  flags: number = 0;
  instr: JitInstrumentation = JitInstrumentation.alloc();
  $copy(s: any): void { this.flags = s.flags; this.instr.$set(s.instr); }
  $clear(): void { this.flags = 0; memset(this.instr, 0, JitInstrumentation.$size); }
  static at(p: JitContext, i: number): JitContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["flags", 0, "i32", 0], ["instr", 8, "mem", 0, () => JitInstrumentation]];
}
