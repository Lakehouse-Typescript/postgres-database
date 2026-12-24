import { Layout, Struct, elemAt } from '../../runtime/c.ts';

/** information about one arc of a regex's NFA */
export class regex_arc_t extends Struct {
  /** label (character-set color) of arc */
  co: number = 0;
  /** next state number */
  to: number = 0;
  $copy(s: any): void { this.co = s.co; this.to = s.to; }
  $clear(): void { this.co = 0; this.to = 0; }
  static at(p: regex_arc_t, i: number): regex_arc_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["co", 0, "i32", 0], ["to", 4, "i32", 0]];
}
