import { Arr, Layout, Ptr, Struct, allocArray, elemAt, newArray, newBytes, setArr, zeroArr } from '../runtime/c.ts';
import type { pg_time_t } from './pgtime.ts';

export class ttinfo extends Struct {
  /** UT offset in seconds */
  tt_utoff: number = 0;
  /** used to set tm_isdst */
  tt_isdst: boolean = false;
  /** abbreviation list index */
  tt_desigidx: number = 0;
  /** transition is std time */
  tt_ttisstd: boolean = false;
  /** transition is UT */
  tt_ttisut: boolean = false;
  $copy(s: any): void { this.tt_utoff = s.tt_utoff; this.tt_isdst = s.tt_isdst; this.tt_desigidx = s.tt_desigidx; this.tt_ttisstd = s.tt_ttisstd; this.tt_ttisut = s.tt_ttisut; }
  $clear(): void { this.tt_utoff = 0; this.tt_isdst = false; this.tt_desigidx = 0; this.tt_ttisstd = false; this.tt_ttisut = false; }
  static at(p: ttinfo, i: number): ttinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tt_utoff", 0, "n64", 0], ["tt_isdst", 8, "bool", 0], ["tt_desigidx", 12, "i32", 0], ["tt_ttisstd", 16, "bool", 0], ["tt_ttisut", 17, "bool", 0]];
}

export class lsinfo extends Struct {
  /** transition time */
  ls_trans: pg_time_t = 0;
  /** correction to apply */
  ls_corr: number = 0;
  $copy(s: any): void { this.ls_trans = s.ls_trans; this.ls_corr = s.ls_corr; }
  $clear(): void { this.ls_trans = 0; this.ls_corr = 0; }
  static at(p: lsinfo, i: number): lsinfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ls_trans", 0, "n64", 0], ["ls_corr", 8, "n64", 0]];
}

export class state extends Struct {
  leapcnt: number = 0;
  timecnt: number = 0;
  typecnt: number = 0;
  charcnt: number = 0;
  goback: boolean = false;
  goahead: boolean = false;
  ats: Arr<pg_time_t> = newArray(2000, 0);
  types: Ptr = newBytes(2000);
  ttis: ttinfo[] = allocArray(ttinfo, 256);
  chars: Ptr = newBytes(512);
  lsis: lsinfo[] = allocArray(lsinfo, 50);
  defaulttype: number = 0;
  $copy(s: any): void { this.leapcnt = s.leapcnt; this.timecnt = s.timecnt; this.typecnt = s.typecnt; this.charcnt = s.charcnt; this.goback = s.goback; this.goahead = s.goahead; setArr(this.ats, s.ats, 2000); setArr(this.types, s.types, 2000); setArr(this.ttis, s.ttis, 256); setArr(this.chars, s.chars, 512); setArr(this.lsis, s.lsis, 50); this.defaulttype = s.defaulttype; }
  $clear(): void { this.leapcnt = 0; this.timecnt = 0; this.typecnt = 0; this.charcnt = 0; this.goback = false; this.goahead = false; zeroArr(this.ats, "n64", 2000, null); zeroArr(this.types, "mem", 2000, null); zeroArr(this.ttis, "obj", 256, null); zeroArr(this.chars, "mem", 512, null); zeroArr(this.lsis, "obj", 50, null); this.defaulttype = 0; }
  static at(p: state, i: number): state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 25488;
  static $layout: Layout = [["leapcnt", 0, "i32", 0], ["timecnt", 4, "i32", 0], ["typecnt", 8, "i32", 0], ["charcnt", 12, "i32", 0], ["goback", 16, "bool", 0], ["goahead", 17, "bool", 0], ["ats", 24, "n64[]", 2000], ["types", 16024, "mem[]", 2000], ["ttis", 18024, "obj[]", 256, () => ttinfo], ["chars", 24168, "mem[]", 512], ["lsis", 24680, "obj[]", 50, () => lsinfo], ["defaulttype", 25480, "i32", 0]];
}

export class pg_tz extends Struct {
  TZname: Ptr = newBytes(256);
  state: state = new state();
  $copy(s: any): void { setArr(this.TZname, s.TZname, 256); this.state.$set(s.state); }
  $clear(): void { zeroArr(this.TZname, "mem", 256, null); this.state.$zero(); }
  static at(p: pg_tz, i: number): pg_tz { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 25744;
  static $layout: Layout = [["TZname", 0, "mem[]", 256], ["state", 256, "obj", 0, () => state]];
}
