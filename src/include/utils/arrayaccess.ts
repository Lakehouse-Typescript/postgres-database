import { Arr, Datum, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export class array_iter extends Struct {
  /** Pointer to Datum array */
  datumptr: Arr<Datum> = null;
  /** Pointer to isnull array */
  isnullptr: Arr<boolean> = null;
  /** Current spot in the data area */
  dataptr: Ptr = null;
  /** Current byte of the nulls bitmap, or NULL */
  bitmapptr: Ptr = null;
  /** mask for current bit in nulls bitmap */
  bitmask: number = 0;
  elmlen: number = 0;
  elmbyval: boolean = false;
  elmalignby: number = 0;
  $copy(s: any): void { this.datumptr = s.datumptr; this.isnullptr = s.isnullptr; this.dataptr = s.dataptr; this.bitmapptr = s.bitmapptr; this.bitmask = s.bitmask; this.elmlen = s.elmlen; this.elmbyval = s.elmbyval; this.elmalignby = s.elmalignby; }
  $clear(): void { this.datumptr = null; this.isnullptr = null; this.dataptr = null; this.bitmapptr = null; this.bitmask = 0; this.elmlen = 0; this.elmbyval = false; this.elmalignby = 0; }
  static at(p: array_iter, i: number): array_iter { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["datumptr", 0, "ptr", 0], ["isnullptr", 8, "ptr", 0], ["dataptr", 16, "ptr", 0], ["bitmapptr", 24, "ptr", 0], ["bitmask", 32, "i32", 0], ["elmlen", 36, "i32", 0], ["elmbyval", 40, "bool", 0], ["elmalignby", 41, "u8", 0]];
}
