import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export class StatsArgInfo extends Struct {
  argname: Ptr = null;
  argtype: Oid = 0;
  $copy(s: any): void { this.argname = s.argname; this.argtype = s.argtype; }
  $clear(): void { this.argname = null; this.argtype = 0; }
  static at(p: StatsArgInfo, i: number): StatsArgInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["argname", 0, "ptr", 0], ["argtype", 8, "u32", 0]];
}
