import { Layout, Ptr, Struct, bare, elemAt } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';

export const REG_ADVANCED = 3;
export const REG_OKAY = 0;
export const REG_NOMATCH = 1;
export const REG_INVARG = 16;
export const REG_QUOTE = 4;
export const REG_EXPANDED = 32;
export const REG_NEWLINE = 192;
export const REG_EXTENDED = 1;
export const REG_ADVF = 2;
export const REG_ESPACE = 12;
export const REG_NLSTOP = 64;
export const REG_NLANCH = 128;
export const REG_NOSUB = 16;
export const REG_ICASE = 8;
export const REG_BOSONLY = 1024;
export const REG_UIMPOSSIBLE = 4096;
export const REG_UEMPTYMATCH = 2048;
export const REG_FAKE = 4096;
export const REG_BADPAT = 2;
export const REG_ECOLLATE = 3;
export const REG_ECTYPE = 4;
export const REG_EESCAPE = 5;
export const REG_ESUBREG = 6;
export const REG_EBRACK = 7;
export const REG_EPAREN = 8;
export const REG_EBRACE = 9;
export const REG_BADBR = 10;
export const REG_ERANGE = 11;
export const REG_BADRPT = 13;
export const REG_ASSERT = 15;
export const REG_MIXED = 17;
export const REG_BADOPT = 18;
export const REG_ETOOBIG = 19;
export const REG_ECOLORS = 20;
export const REG_ATOI = 101;
export const REG_ITOA = 102;
export const REG_EXPECT = 512;
export const REG_UBACKREF = 1;
export const REG_NOTBOL = 1;
export const REG_NOTEOL = 2;
export const REG_SMALL = 32;
export const REG_PREFIX = -1;
export const REG_EXACT = -2;
export const REG_PROGRESS = 8192;
export const REG_DUMP = 2048;
export const REG_MTRACE = 16;
export const REG_FTRACE = 8;
export const REG_UBSALNUM = 16;
export const REG_UBRACES = 8;
export const REG_UBBS = 64;
export const REG_ULOOKAROUND = 2;
export const REG_ULOCALE = 1024;
export const REG_UUNPORT = 512;
export const REG_UNONPOSIX = 128;
export const REG_UBOUNDS = 4;
export const REG_UUNSPEC = 256;
export const REG_USHORTEST = 8192;
export const REG_UPBOTCH = 32;
export type pg_regoff_t = number;

/** the biggie, a compiled RE (or rather, a front end to same) */
export class pg_regex_t extends Struct {
  /** magic number */
  re_magic: number = 0;
  /** number of subexpressions */
  re_nsub: number = 0;
  /** bitmask of the following flags: */
  re_info: number = 0;
  /** sizeof(character) */
  re_csize: number = 0;
  /** backward compatibility kludge */
  re_endp: Ptr = null;
  /** Collation that defines LC_CTYPE behavior */
  re_collation: Oid = 0;
  /** `char *' is more portable than `void *' */
  re_guts: any = null;
  re_fns: Ptr = null;
  $copy(s: any): void { this.re_magic = s.re_magic; this.re_nsub = s.re_nsub; this.re_info = s.re_info; this.re_csize = s.re_csize; this.re_endp = s.re_endp; this.re_collation = s.re_collation; this.re_guts = s.re_guts; this.re_fns = s.re_fns; }
  $clear(): void { this.re_magic = 0; this.re_nsub = 0; this.re_info = 0; this.re_csize = 0; this.re_endp = null; this.re_collation = 0; this.re_guts = null; this.re_fns = null; }
  static at(p: pg_regex_t, i: number): pg_regex_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["re_magic", 0, "i32", 0], ["re_nsub", 8, "un64", 0], ["re_info", 16, "n64", 0], ["re_csize", 24, "i32", 0], ["re_endp", 32, "ptr", 0], ["re_collation", 40, "u32", 0], ["re_guts", 48, "ptr", 0], ["re_fns", 56, "ptr", 0]];
}

/** result reporting (may acquire more fields later) */
export class pg_regmatch_t extends Struct {
  /** start of substring */
  rm_so: pg_regoff_t = 0;
  /** end of substring */
  rm_eo: pg_regoff_t = 0;
  $copy(s: any): void { this.rm_so = s.rm_so; this.rm_eo = s.rm_eo; }
  $clear(): void { this.rm_so = 0; this.rm_eo = 0; }
  static at(p: pg_regmatch_t, i: number): pg_regmatch_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["rm_so", 0, "n64", 0], ["rm_eo", 8, "n64", 0]];
}

/** supplementary control and reporting */
export class rm_detail_t extends bare(pg_regmatch_t) {
  constructor() { super(); this.rm_so = 0; this.rm_eo = 0; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: rm_detail_t, i: number): rm_detail_t { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [];
}
