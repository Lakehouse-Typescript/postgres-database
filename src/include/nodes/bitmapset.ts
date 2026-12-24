import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { NodeTag } from './nodes.ts';

export const BITS_PER_BITMAPWORD = 32;

/** result of bms_subset_compare */

export const BMS_EQUAL: number = 0;
export const BMS_SUBSET1: number = 1;
export const BMS_SUBSET2: number = 2;
export const BMS_DIFFERENT: number = 3;

/** result of bms_membership */

export const BMS_EMPTY_SET: number = 0;
export const BMS_SINGLETON: number = 1;
export const BMS_MULTIPLE: number = 2;
export type bitmapword = number;
export type BMS_Comparison = number;
export type signedbitmapword = number;
export type BMS_Membership = number;

export class Bitmapset extends Struct {
  type: NodeTag = 0;
  /** number of words in array */
  nwords: number = 0;
  /** really [nwords] */
  words: Arr<bitmapword> = null;
  $copy(s: any): void { this.type = s.type; this.nwords = s.nwords; }
  $clear(): void { this.type = 0; this.nwords = 0; }
  static at(p: Bitmapset, i: number): Bitmapset { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["type", 0, "e32", 0], ["nwords", 4, "i32", 0], ["words", 8, "u32[]", -1]];
}
