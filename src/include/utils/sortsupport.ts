import { Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export class SortSupportData extends Struct {
  /** Context containing sort info */
  ssup_cxt: MemoryContextData = null;
  /** Collation to use, or InvalidOid */
  ssup_collation: Oid = 0;
  /** descending-order sort? */
  ssup_reverse: boolean = false;
  /** sort nulls first? */
  ssup_nulls_first: boolean = false;
  /** column number to sort */
  ssup_attno: AttrNumber = 0;
  /** Workspace for opclass functions */
  ssup_extra: any = null;
  comparator: (a0: Datum, a1: Datum, a2: SortSupportData) => number = null;
  abbreviate: boolean = false;
  abbrev_converter: (a0: Datum, a1: SortSupportData) => Datum = null;
  abbrev_abort: (a0: number, a1: SortSupportData) => boolean = null;
  abbrev_full_comparator: (a0: Datum, a1: Datum, a2: SortSupportData) => number = null;
  $copy(s: any): void { this.ssup_cxt = s.ssup_cxt; this.ssup_collation = s.ssup_collation; this.ssup_reverse = s.ssup_reverse; this.ssup_nulls_first = s.ssup_nulls_first; this.ssup_attno = s.ssup_attno; this.ssup_extra = s.ssup_extra; this.comparator = s.comparator; this.abbreviate = s.abbreviate; this.abbrev_converter = s.abbrev_converter; this.abbrev_abort = s.abbrev_abort; this.abbrev_full_comparator = s.abbrev_full_comparator; }
  $clear(): void { this.ssup_cxt = null; this.ssup_collation = 0; this.ssup_reverse = false; this.ssup_nulls_first = false; this.ssup_attno = 0; this.ssup_extra = null; this.comparator = null; this.abbreviate = false; this.abbrev_converter = null; this.abbrev_abort = null; this.abbrev_full_comparator = null; }
  static at(p: SortSupportData, i: number): SortSupportData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["ssup_cxt", 0, "ptr", 0], ["ssup_collation", 8, "u32", 0], ["ssup_reverse", 12, "bool", 0], ["ssup_nulls_first", 13, "bool", 0], ["ssup_attno", 14, "i16", 0], ["ssup_extra", 16, "ptr", 0], ["comparator", 24, "ptr", 0], ["abbreviate", 32, "bool", 0], ["abbrev_converter", 40, "ptr", 0], ["abbrev_abort", 48, "ptr", 0], ["abbrev_full_comparator", 56, "ptr", 0]];
}
