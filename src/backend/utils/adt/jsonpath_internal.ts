import { Layout, Ptr, Struct, elemAt } from '../../../runtime/c.ts';

/** struct JsonPathString is shared between scan and gram */
export class JsonPathString extends Struct {
  val: Ptr = null;
  len: number = 0;
  total: number = 0;
  $copy(s: any): void { this.val = s.val; this.len = s.len; this.total = s.total; }
  $clear(): void { this.val = null; this.len = 0; this.total = 0; }
  static at(p: JsonPathString, i: number): JsonPathString { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["val", 0, "ptr", 0], ["len", 8, "i32", 0], ["total", 12, "i32", 0]];
}
