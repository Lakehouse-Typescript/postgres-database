import { Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';

/**
 * Structure used to represent value to be used when the attribute is not
 * present at all in a tuple, i.e. when the column was created after the tuple
 */
export class AttrMissing extends Struct {
  /** true if non-NULL missing value exists */
  am_present: boolean = false;
  /** value when attribute is missing */
  am_value: Datum = 0;
  $copy(s: any): void { this.am_present = s.am_present; this.am_value = s.am_value; }
  $clear(): void { this.am_present = false; this.am_value = 0; }
  static at(p: AttrMissing, i: number): AttrMissing { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["am_present", 0, "bool", 0], ["am_value", 8, "datum", 0]];
}
