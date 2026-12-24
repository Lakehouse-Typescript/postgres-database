import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * When temporarily changing to run as a different user, this structure
 * holds the details needed to restore the original state.
 */
export class UserContext extends Struct {
  save_userid$v: Oid = 0;
  save_userid$p: Arr<Oid> = null;
  get save_userid(): Oid { const p = this.save_userid$p; return p === null ? this.save_userid$v : p[0]; }
  set save_userid(v: Oid) { const p = this.save_userid$p; if (p === null) this.save_userid$v = v; else p[0] = v; }
  get save_userid$(): Arr<Oid> { return (this.save_userid$p ??= fieldBox(this.save_userid$v, "u32")); }
  save_sec_context$v: number = 0;
  save_sec_context$p: Arr<number> = null;
  get save_sec_context(): number { const p = this.save_sec_context$p; return p === null ? this.save_sec_context$v : p[0]; }
  set save_sec_context(v: number) { const p = this.save_sec_context$p; if (p === null) this.save_sec_context$v = v; else p[0] = v; }
  get save_sec_context$(): Arr<number> { return (this.save_sec_context$p ??= fieldBox(this.save_sec_context$v, "i32")); }
  save_nestlevel: number = 0;
  $copy(s: any): void { this.save_userid = s.save_userid; this.save_sec_context = s.save_sec_context; this.save_nestlevel = s.save_nestlevel; }
  $clear(): void { this.save_userid = 0; this.save_sec_context = 0; this.save_nestlevel = 0; }
  static at(p: UserContext, i: number): UserContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["save_userid", 0, "u32", 0], ["save_sec_context", 4, "i32", 0], ["save_nestlevel", 8, "i32", 0]];
}
