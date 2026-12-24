import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export class cname extends Struct {
  name: Ptr = null;
  code: number = 0;
  $copy(s: any): void { this.name = s.name; this.code = s.code; }
  $clear(): void { this.name = null; this.code = 0; }
  static at(p: cname, i: number): cname { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["code", 8, "i8", 0]];
}
