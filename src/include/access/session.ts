import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { dshash_table } from '../../backend/lib/dshash.ts';
import type { dsm_segment } from '../../backend/storage/ipc/dsm.ts';
import type { SharedRecordTypmodRegistry } from '../../backend/utils/cache/typcache.ts';
import type { dsa_area } from '../../backend/utils/mmgr/dsa.ts';

/**
 * A struct encapsulating some elements of a user's session.  For now this
 * manages state that applies to parallel query, but in principle it could
 * include other things that are currently global variables.
 */
export class Session extends Struct {
  /** The session-scoped DSM segment. */
  segment: dsm_segment = null;
  /** The session-scoped DSA area. */
  area: dsa_area = null;
  shared_typmod_registry: SharedRecordTypmodRegistry = null;
  shared_record_table: dshash_table = null;
  shared_typmod_table: dshash_table = null;
  $copy(s: any): void { this.segment = s.segment; this.area = s.area; this.shared_typmod_registry = s.shared_typmod_registry; this.shared_record_table = s.shared_record_table; this.shared_typmod_table = s.shared_typmod_table; }
  $clear(): void { this.segment = null; this.area = null; this.shared_typmod_registry = null; this.shared_record_table = null; this.shared_typmod_table = null; }
  static at(p: Session, i: number): Session { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["segment", 0, "ptr", 0], ["area", 8, "ptr", 0], ["shared_typmod_registry", 16, "ptr", 0], ["shared_record_table", 24, "ptr", 0], ["shared_typmod_table", 32, "ptr", 0]];
}
