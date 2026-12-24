import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { File } from '../storage/fd.ts';

export class WalSummaryIO extends Struct {
  file: File = 0;
  filepos: number = 0;
  $copy(s: any): void { this.file = s.file; this.filepos = s.filepos; }
  $clear(): void { this.file = 0; this.filepos = 0; }
  static at(p: WalSummaryIO, i: number): WalSummaryIO { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["file", 0, "i32", 0], ["filepos", 8, "n64", 0]];
}

export class WalSummaryFile extends Struct {
  start_lsn: XLogRecPtr = 0;
  end_lsn: XLogRecPtr = 0;
  tli: TimeLineID = 0;
  $copy(s: any): void { this.start_lsn = s.start_lsn; this.end_lsn = s.end_lsn; this.tli = s.tli; }
  $clear(): void { this.start_lsn = 0; this.end_lsn = 0; this.tli = 0; }
  static at(p: WalSummaryFile, i: number): WalSummaryFile { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["start_lsn", 0, "un64", 0], ["end_lsn", 8, "un64", 0], ["tli", 16, "u32", 0]];
}
