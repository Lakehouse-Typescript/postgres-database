import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from './xlogdefs.ts';

/**
 * A list of these structs describes the timeline history of the server. Each
 * TimeLineHistoryEntry represents a piece of WAL belonging to the history,
 * from newest to oldest. All WAL locations between 'begin' and 'end' belong to
 * the timeline represented by the entry. Together the 'begin' and 'end'
 * pointers of all the entries form a contiguous line from beginning of time
 * to infinity.
 */
export class TimeLineHistoryEntry extends Struct {
  tli: TimeLineID = 0;
  /** inclusive */
  begin: XLogRecPtr = 0;
  /** exclusive, InvalidXLogRecPtr means infinity */
  end: XLogRecPtr = 0;
  $copy(s: any): void { this.tli = s.tli; this.begin = s.begin; this.end = s.end; }
  $clear(): void { this.tli = 0; this.begin = 0; this.end = 0; }
  static at(p: TimeLineHistoryEntry, i: number): TimeLineHistoryEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tli", 0, "u32", 0], ["begin", 8, "un64", 0], ["end", 16, "un64", 0]];
}
