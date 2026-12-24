import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrMap } from './attmap.ts';
import type { TupleDescData } from './tupdesc.ts';

export class TupleConversionMap extends Struct {
  /** tupdesc for source rowtype */
  indesc: TupleDescData = null;
  /** tupdesc for result rowtype */
  outdesc: TupleDescData = null;
  /** indexes of input fields, or 0 for null */
  attrMap: AttrMap = null;
  /** workspace for deconstructing source */
  invalues: Arr<Datum> = null;
  inisnull: Arr<boolean> = null;
  /** workspace for constructing result */
  outvalues: Arr<Datum> = null;
  outisnull: Arr<boolean> = null;
  $copy(s: any): void { this.indesc = s.indesc; this.outdesc = s.outdesc; this.attrMap = s.attrMap; this.invalues = s.invalues; this.inisnull = s.inisnull; this.outvalues = s.outvalues; this.outisnull = s.outisnull; }
  $clear(): void { this.indesc = null; this.outdesc = null; this.attrMap = null; this.invalues = null; this.inisnull = null; this.outvalues = null; this.outisnull = null; }
  static at(p: TupleConversionMap, i: number): TupleConversionMap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["indesc", 0, "ptr", 0], ["outdesc", 8, "ptr", 0], ["attrMap", 16, "ptr", 0], ["invalues", 24, "ptr", 0], ["inisnull", 32, "ptr", 0], ["outvalues", 40, "ptr", 0], ["outisnull", 48, "ptr", 0]];
}
