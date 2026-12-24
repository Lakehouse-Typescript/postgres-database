import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { UChar } from './utypes.ts';

export const UCOL_DEFAULT: number = -1;
export const UCOL_PRIMARY: number = 0;
export const UCOL_SECONDARY: number = 1;
export const UCOL_TERTIARY: number = 2;
export const UCOL_QUATERNARY: number = 3;
export const UCOL_IDENTICAL: number = 15;
export const UCOL_OFF: number = 16;
export const UCOL_ON: number = 17;
export const UCOL_SHIFTED: number = 20;
export const UCOL_NON_IGNORABLE: number = 21;
export const UCOL_LOWER_FIRST: number = 24;
export const UCOL_UPPER_FIRST: number = 25;

/** attributes and their values, as far as Postgres names them */

export const UCOL_FRENCH_COLLATION: number = 0;
export const UCOL_ALTERNATE_HANDLING: number = 1;
export const UCOL_CASE_FIRST: number = 2;
export const UCOL_CASE_LEVEL: number = 3;
export const UCOL_NORMALIZATION_MODE: number = 4;
export const UCOL_STRENGTH: number = 5;
export const UCOL_HIRAGANA_QUATERNARY_MODE: number = 6;
export const UCOL_NUMERIC_COLLATION: number = 7;
export type UColAttributeValue = number;
export type UColAttribute = number;

/** A text to make a sort key of. */
export class UCharIterator extends Struct {
  utf8: Ptr = null;
  utf16: Arr<UChar> = null;
  length: number = 0;
  $copy(s: any): void { this.utf8 = s.utf8; this.utf16 = s.utf16; this.length = s.length; }
  $clear(): void { this.utf8 = null; this.utf16 = null; this.length = 0; }
  static at(p: UCharIterator, i: number): UCharIterator { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["utf8", 0, "ptr", 0], ["utf16", 8, "ptr", 0], ["length", 16, "i32", 0]];
}
