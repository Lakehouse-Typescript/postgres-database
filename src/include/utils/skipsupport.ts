import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { RelationData } from './rel.ts';

export type SkipSupportIncDec = (a0: RelationData, a1: Datum, a2: Arr<boolean>) => Datum;

/**
 * State/callbacks used by skip arrays to procedurally generate elements.
 *
 * A BTSKIPSUPPORT_PROC function must set each and every field when called
 * (there are no optional fields).
 */
export class SkipSupportData extends Struct {
  /** lowest sorting/leftmost non-NULL value */
  low_elem: Datum = 0;
  /** highest sorting/rightmost non-NULL value */
  high_elem: Datum = 0;
  decrement: SkipSupportIncDec = null;
  increment: SkipSupportIncDec = null;
  $copy(s: any): void { this.low_elem = s.low_elem; this.high_elem = s.high_elem; this.decrement = s.decrement; this.increment = s.increment; }
  $clear(): void { this.low_elem = 0; this.high_elem = 0; this.decrement = null; this.increment = null; }
  static at(p: SkipSupportData, i: number): SkipSupportData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["low_elem", 0, "datum", 0], ["high_elem", 8, "datum", 0], ["decrement", 16, "ptr", 0], ["increment", 24, "ptr", 0]];
}
