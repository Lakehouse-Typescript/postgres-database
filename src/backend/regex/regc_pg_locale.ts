import { cvec } from '../../include/regex/regguts.ts';
import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { pg_wchar } from '../../include/mb/pg_wchar.ts';
import type { pg_locale_struct } from '../../include/utils/pg_locale.ts';

export type regc_wc_probefunc = (a0: pg_wchar) => number;

export class pg_ctype_cache extends Struct {
  /** regc_wc_isalpha or a sibling */
  probefunc: (a0: pg_wchar) => number = null;
  /** locale this entry is for */
  locale: pg_locale_struct = null;
  /** cache entry contents */
  cv: cvec = new cvec();
  /** chain link */
  next: pg_ctype_cache = null;
  $copy(s: any): void { this.probefunc = s.probefunc; this.locale = s.locale; this.cv.$set(s.cv); this.next = s.next; }
  $clear(): void { this.probefunc = null; this.locale = null; this.cv.$zero(); this.next = null; }
  static at(p: pg_ctype_cache, i: number): pg_ctype_cache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["probefunc", 0, "ptr", 0], ["locale", 8, "ptr", 0], ["cv", 16, "obj", 0, () => cvec], ["next", 56, "ptr", 0]];
}
