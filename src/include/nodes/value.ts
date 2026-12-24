import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { NodeTag } from './nodes.ts';
import type { Arr } from '../../runtime/c.ts';

export class Integer extends Struct {
  type: NodeTag = 0;
  ival$v: number = 0;
  ival$p: Arr<number> = null;
  get ival(): number { const p = this.ival$p; return p === null ? this.ival$v : p[0]; }
  set ival(v: number) { const p = this.ival$p; if (p === null) this.ival$v = v; else p[0] = v; }
  get ival$(): Arr<number> { return (this.ival$p ??= fieldBox(this.ival$v, "i32")); }
  $copy(s: any): void { this.type = s.type; this.ival = s.ival; }
  $clear(): void { this.type = 0; this.ival = 0; }
  static at(p: Integer, i: number): Integer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["ival", 4, "i32", 0]];
}

/**
 * Float is internally represented as string.  Using T_Float as the node type
 * simply indicates that the contents of the string look like a valid numeric
 * literal.  The value might end up being converted to NUMERIC, so we can't
 * store it internally as a C double, since that could lose precision.  Since
 * these nodes are generally only used in the parsing process, not for runtime
 * data, it's better to use the more general representation.
 *
 * Note that an integer-looking string will get lexed as T_Float if the value
 * is too large to fit in an 'int'.
 */
export class Float extends Struct {
  type: NodeTag = 0;
  fval: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.fval = s.fval; }
  $clear(): void { this.type = 0; this.fval = null; }
  static at(p: Float, i: number): Float { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["fval", 8, "ptr", 0]];
}

export class Boolean extends Struct {
  type: NodeTag = 0;
  boolval$v: boolean = false;
  boolval$p: Arr<boolean> = null;
  get boolval(): boolean { const p = this.boolval$p; return p === null ? this.boolval$v : p[0]; }
  set boolval(v: boolean) { const p = this.boolval$p; if (p === null) this.boolval$v = v; else p[0] = v; }
  get boolval$(): Arr<boolean> { return (this.boolval$p ??= fieldBox(this.boolval$v, "bool")); }
  $copy(s: any): void { this.type = s.type; this.boolval = s.boolval; }
  $clear(): void { this.type = 0; this.boolval = false; }
  static at(p: Boolean, i: number): Boolean { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["boolval", 4, "bool", 0]];
}

export class String extends Struct {
  type: NodeTag = 0;
  sval: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.sval = s.sval; }
  $clear(): void { this.type = 0; this.sval = null; }
  static at(p: String, i: number): String { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["sval", 8, "ptr", 0]];
}

export class BitString extends Struct {
  type: NodeTag = 0;
  bsval: Ptr = null;
  $copy(s: any): void { this.type = s.type; this.bsval = s.bsval; }
  $clear(): void { this.type = 0; this.bsval = null; }
  static at(p: BitString, i: number): BitString { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["type", 0, "e32", 0], ["bsval", 8, "ptr", 0]];
}
