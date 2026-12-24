import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../../runtime/c.ts';
import type { Arr } from '../../../runtime/c.ts';

export type symbol_ = number;

export class SN_env extends Struct {
  p$v: Ptr = null;
  p$p: Arr<Ptr> = null;
  get p(): Ptr { const p = this.p$p; return p === null ? this.p$v : p[0]; }
  set p(v: Ptr) { const p = this.p$p; if (p === null) this.p$v = v; else p[0] = v; }
  get p$(): Arr<Ptr> { return (this.p$p ??= fieldBox(this.p$v, "ptr")); }
  c: number = 0;
  l: number = 0;
  lb: number = 0;
  bra: number = 0;
  ket: number = 0;
  af: number = 0;
  $copy(s: any): void { this.p = s.p; this.c = s.c; this.l = s.l; this.lb = s.lb; this.bra = s.bra; this.ket = s.ket; this.af = s.af; }
  $clear(): void { this.p = null; this.c = 0; this.l = 0; this.lb = 0; this.bra = 0; this.ket = 0; this.af = 0; }
  static at(p: SN_env, i: number): SN_env { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["p", 0, "ptr", 0], ["c", 8, "i32", 0], ["l", 12, "i32", 0], ["lb", 16, "i32", 0], ["bra", 20, "i32", 0], ["ket", 24, "i32", 0], ["af", 28, "i32", 0]];
}
