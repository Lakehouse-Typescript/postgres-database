import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export class ClosestMatchState extends Struct {
  source: Ptr = null;
  min_d: number = 0;
  max_d: number = 0;
  match: Ptr = null;
  $copy(s: any): void { this.source = s.source; this.min_d = s.min_d; this.max_d = s.max_d; this.match = s.match; }
  $clear(): void { this.source = null; this.min_d = 0; this.max_d = 0; this.match = null; }
  static at(p: ClosestMatchState, i: number): ClosestMatchState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["source", 0, "ptr", 0], ["min_d", 8, "i32", 0], ["max_d", 12, "i32", 0], ["match", 16, "ptr", 0]];
}
