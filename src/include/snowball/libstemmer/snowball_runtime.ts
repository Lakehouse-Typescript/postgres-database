import { Layout, Ptr, Struct, elemAt } from '../../../runtime/c.ts';

export const HEAD = 8;

export class among extends Struct {
  s_size: number = 0;
  s: Ptr = null;
  substring_i: number = 0;
  result: number = 0;
  function: number = 0;
  $copy(s: any): void { this.s_size = s.s_size; this.s = s.s; this.substring_i = s.substring_i; this.result = s.result; this.function = s.function; }
  $clear(): void { this.s_size = 0; this.s = null; this.substring_i = 0; this.result = 0; this.function = 0; }
  static at(p: among, i: number): among { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["s_size", 0, "i32", 0], ["s", 8, "ptr", 0], ["substring_i", 16, "i32", 0], ["result", 20, "i32", 0], ["function", 24, "i32", 0]];
}
