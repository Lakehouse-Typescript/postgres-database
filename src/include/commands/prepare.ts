import { Layout, Ptr, Struct, elemAt, newBytes, setArr, zeroArr } from '../../runtime/c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { CachedPlanSource } from '../utils/plancache.ts';

/**
 * The data structure representing a prepared statement.  This is now just
 * a thin veneer over a plancache entry --- the main addition is that of
 * a name.
 *
 * Note: all subsidiary storage lives in the referenced plancache entry.
 */
export class PreparedStatement extends Struct {
  stmt_name: Ptr = newBytes(64);
  /** the actual cached plan */
  plansource: CachedPlanSource = null;
  /** prepared via SQL, not FE/BE protocol? */
  from_sql: boolean = false;
  /** the time when the stmt was prepared */
  prepare_time: TimestampTz = 0n;
  $copy(s: any): void { setArr(this.stmt_name, s.stmt_name, 64); this.plansource = s.plansource; this.from_sql = s.from_sql; this.prepare_time = s.prepare_time; }
  $clear(): void { zeroArr(this.stmt_name, "mem", 64, null); this.plansource = null; this.from_sql = false; this.prepare_time = 0n; }
  static at(p: PreparedStatement, i: number): PreparedStatement { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 88;
  static $layout: Layout = [["stmt_name", 0, "mem[]", 64], ["plansource", 64, "ptr", 0], ["from_sql", 72, "bool", 0], ["prepare_time", 80, "i64", 0]];
}
