import { StringInfoData } from '../lib/stringinfo.ts';
import { ErrorContextCallback } from '../utils/elog.ts';
import { Layout, Ptr, Struct, elemAt } from '../../runtime/c.ts';
import type { FILE } from '../../runtime/stdio.ts';

/** working state for tsearch_readline (should be a local var in caller) */
export class tsearch_readline_state extends Struct {
  fp: FILE = null;
  filename: Ptr = null;
  lineno: number = 0;
  /** current input line, in UTF-8 */
  buf: StringInfoData = new StringInfoData();
  /** current input line, in DB's encoding */
  curline: Ptr = null;
  cb: ErrorContextCallback = new ErrorContextCallback();
  $copy(s: any): void { this.fp = s.fp; this.filename = s.filename; this.lineno = s.lineno; this.buf.$set(s.buf); this.curline = s.curline; this.cb.$set(s.cb); }
  $clear(): void { this.fp = null; this.filename = null; this.lineno = 0; this.buf.$zero(); this.curline = null; this.cb.$zero(); }
  static at(p: tsearch_readline_state, i: number): tsearch_readline_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["fp", 0, "ptr", 0], ["filename", 8, "ptr", 0], ["lineno", 16, "i32", 0], ["buf", 24, "obj", 0, () => StringInfoData], ["curline", 48, "ptr", 0], ["cb", 56, "obj", 0, () => ErrorContextCallback]];
}
