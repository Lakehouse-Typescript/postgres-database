import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { XLogRecPtr } from '../access/xlogdefs.ts';
import type { XLogReaderState } from '../access/xlogreader.ts';

export class XLogRecordBuffer extends Struct {
  origptr: XLogRecPtr = 0;
  endptr: XLogRecPtr = 0;
  record: XLogReaderState = null;
  $copy(s: any): void { this.origptr = s.origptr; this.endptr = s.endptr; this.record = s.record; }
  $clear(): void { this.origptr = 0; this.endptr = 0; this.record = null; }
  static at(p: XLogRecordBuffer, i: number): XLogRecordBuffer { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["origptr", 0, "un64", 0], ["endptr", 8, "un64", 0], ["record", 16, "ptr", 0]];
}
