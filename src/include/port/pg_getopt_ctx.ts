import { Arr, Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';

export class pg_getopt_ctx extends Struct {
  nargc: number = 0;
  nargv: Arr<Ptr> = null;
  ostr: Ptr = null;
  opterr: number = 0;
  optarg: Ptr = null;
  optind: number = 0;
  optopt: number = 0;
  place: Ptr = null;
  $copy(s: any): void { this.nargc = s.nargc; this.nargv = s.nargv; this.ostr = s.ostr; this.opterr = s.opterr; this.optarg = s.optarg; this.optind = s.optind; this.optopt = s.optopt; this.place = s.place; }
  $clear(): void { this.nargc = 0; this.nargv = null; this.ostr = null; this.opterr = 0; this.optarg = null; this.optind = 0; this.optopt = 0; this.place = null; }
  static at(p: pg_getopt_ctx, i: number): pg_getopt_ctx { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["nargc", 0, "i32", 0], ["nargv", 8, "ptr", 0], ["ostr", 16, "ptr", 0], ["opterr", 24, "i32", 0], ["optarg", 32, "ptr", 0], ["optind", 40, "i32", 0], ["optopt", 44, "i32", 0], ["place", 48, "ptr", 0]];
}
