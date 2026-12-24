import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from './attnum.ts';

/**
 * Attribute mapping structure
 *
 * This maps attribute numbers between a pair of relations, designated
 * 'input' and 'output' (most typically inheritance parent and child
 * relations), whose common columns may have different attribute numbers.
 * Such difference may arise due to the columns being ordered differently
 * in the two relations or the two relations having dropped columns at
 * different positions.
 *
 * 'maplen' is set to the number of attributes of the 'output' relation,
 * taking into account any of its dropped attributes, with the corresponding
 * elements of the 'attnums' array set to 0.
 */
export class AttrMap extends Struct {
  attnums: Arr<AttrNumber> = null;
  maplen: number = 0;
  $copy(s: any): void { this.attnums = s.attnums; this.maplen = s.maplen; }
  $clear(): void { this.attnums = null; this.maplen = 0; }
  static at(p: AttrMap, i: number): AttrMap { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["attnums", 0, "ptr", 0], ["maplen", 8, "i32", 0]];
}
