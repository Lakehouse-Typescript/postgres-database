import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

/**
 * The result of parsing a timezone configuration file is an array of
 * these structs, in order by abbrev.  We export this because datetime.c
 * needs it.
 */
export class tzEntry extends Struct {
  /** TZ abbreviation (downcased) */
  abbrev: Ptr = null;
  /** zone name if dynamic abbrev, else NULL */
  zone: Ptr = null;
  /** offset in seconds from UTC */
  offset: number = 0;
  /** true if a DST abbreviation */
  is_dst: boolean = false;
  lineno: number = 0;
  filename: Ptr = null;
  $copy(s: any): void { this.abbrev = s.abbrev; this.zone = s.zone; this.offset = s.offset; this.is_dst = s.is_dst; this.lineno = s.lineno; this.filename = s.filename; }
  $clear(): void { this.abbrev = null; this.zone = null; this.offset = 0; this.is_dst = false; this.lineno = 0; this.filename = null; }
  static at(p: tzEntry, i: number): tzEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["abbrev", 0, "ptr", 0], ["zone", 8, "ptr", 0], ["offset", 16, "i32", 0], ["is_dst", 20, "bool", 0], ["lineno", 24, "i32", 0], ["filename", 32, "ptr", 0]];
}
