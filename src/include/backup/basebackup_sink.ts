import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { TimeLineID, XLogRecPtr } from '../access/xlogdefs.ts';
import type { List } from '../nodes/pg_list.ts';
import type { Arr } from '../../runtime/c.ts';

/**
 * Overall backup state shared by all bbsink objects for a backup.
 *
 * Before calling bbstate_begin_backup, caller must initiate a bbsink_state
 * object which will last for the lifetime of the backup, and must thereafter
 * update it as required before each new call to a bbsink method. The bbsink
 * will retain a pointer to the state object and will consult it to understand
 * the progress of the backup.
 *
 * 'tablespaces' is a list of tablespaceinfo objects. It must be set before
 * calling bbstate_begin_backup() and must not be modified thereafter.
 *
 * 'tablespace_num' is the index of the current tablespace within the list
 * stored in 'tablespaces'.
 *
 * 'bytes_done' is the number of bytes of archive data generated so far. This
 * is counted before any server-side compression.
 *
 * 'bytes_total' is the total number of bytes of archive data estimated to be
 * generated, if we have estimated this. The estimate is for data before any
 * server-side compression.
 *
 * 'bytes_total_is_valid' is true if and only if a proper estimate has been
 * stored into 'bytes_total'.
 *
 * 'startptr' and 'starttli' identify the point in the WAL stream at which
 * the backup began. They must be set before calling bbstate_begin_backup()
 * and must not be modified thereafter.
 */
export class bbsink_state extends Struct {
  tablespaces$v: List = null;
  tablespaces$p: Arr<List> = null;
  get tablespaces(): List { const p = this.tablespaces$p; return p === null ? this.tablespaces$v : p[0]; }
  set tablespaces(v: List) { const p = this.tablespaces$p; if (p === null) this.tablespaces$v = v; else p[0] = v; }
  get tablespaces$(): Arr<List> { return (this.tablespaces$p ??= fieldBox(this.tablespaces$v, "ptr")); }
  tablespace_num: number = 0;
  bytes_done: bigint = 0n;
  bytes_total: bigint = 0n;
  bytes_total_is_valid: boolean = false;
  startptr: XLogRecPtr = 0;
  starttli: TimeLineID = 0;
  $copy(s: any): void { this.tablespaces = s.tablespaces; this.tablespace_num = s.tablespace_num; this.bytes_done = s.bytes_done; this.bytes_total = s.bytes_total; this.bytes_total_is_valid = s.bytes_total_is_valid; this.startptr = s.startptr; this.starttli = s.starttli; }
  $clear(): void { this.tablespaces = null; this.tablespace_num = 0; this.bytes_done = 0n; this.bytes_total = 0n; this.bytes_total_is_valid = false; this.startptr = 0; this.starttli = 0; }
  static at(p: bbsink_state, i: number): bbsink_state { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["tablespaces", 0, "ptr", 0], ["tablespace_num", 8, "i32", 0], ["bytes_done", 16, "u64", 0], ["bytes_total", 24, "u64", 0], ["bytes_total_is_valid", 32, "bool", 0], ["startptr", 40, "un64", 0], ["starttli", 48, "u32", 0]];
}

/**
 * Common data for any type of basebackup sink.
 *
 * 'bbs_ops' is the relevant callback table.
 *
 * 'bbs_buffer' is the buffer into which data destined for the bbsink
 * should be stored. It must be a multiple of BLCKSZ.
 *
 * 'bbs_buffer_length' is the allocated length of the buffer.
 *
 * 'bbs_next' is a pointer to another bbsink to which this bbsink is
 * forwarding some or all operations.
 *
 * 'bbs_state' is a pointer to the bbsink_state object for this backup.
 * Every bbsink associated with this backup should point to the same
 * underlying state object.
 *
 * In general it is expected that the values of these fields are set when
 * a bbsink is created and that they do not change thereafter. It's OK
 * to modify the data to which bbs_buffer or bbs_state point, but no changes
 * should be made to the contents of this struct.
 */
export class bbsink extends Struct {
  bbs_ops$v: bbsink_ops = null;
  bbs_ops$p: Arr<bbsink_ops> = null;
  get bbs_ops(): bbsink_ops { const p = this.bbs_ops$p; return p === null ? this.bbs_ops$v : p[0]; }
  set bbs_ops(v: bbsink_ops) { const p = this.bbs_ops$p; if (p === null) this.bbs_ops$v = v; else p[0] = v; }
  get bbs_ops$(): Arr<bbsink_ops> { return (this.bbs_ops$p ??= fieldBox(this.bbs_ops$v, "ptr")); }
  bbs_buffer: Ptr = null;
  bbs_buffer_length: number = 0;
  bbs_next: bbsink = null;
  bbs_state: bbsink_state = null;
  $copy(s: any): void { this.bbs_ops = s.bbs_ops; this.bbs_buffer = s.bbs_buffer; this.bbs_buffer_length = s.bbs_buffer_length; this.bbs_next = s.bbs_next; this.bbs_state = s.bbs_state; }
  $clear(): void { this.bbs_ops = null; this.bbs_buffer = null; this.bbs_buffer_length = 0; this.bbs_next = null; this.bbs_state = null; }
  static at(p: bbsink, i: number): bbsink { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["bbs_ops", 0, "ptr", 0], ["bbs_buffer", 8, "ptr", 0], ["bbs_buffer_length", 16, "un64", 0], ["bbs_next", 24, "ptr", 0], ["bbs_state", 32, "ptr", 0]];
}

/**
 * Callbacks for a base backup sink.
 *
 * All of these callbacks are required. If a particular callback just needs to
 * forward the call to sink->bbs_next, use bbsink_forward_<callback_name> as
 * the callback.
 *
 * Callers should always invoke these callbacks via the bbsink_* inline
 * functions rather than calling them directly.
 */
export class bbsink_ops extends Struct {
  begin_backup: (a0: bbsink) => void = null;
  begin_archive: (a0: bbsink, a1: Ptr) => void = null;
  archive_contents: (a0: bbsink, a1: number) => void = null;
  end_archive: (a0: bbsink) => void = null;
  begin_manifest: (a0: bbsink) => void = null;
  manifest_contents: (a0: bbsink, a1: number) => void = null;
  end_manifest: (a0: bbsink) => void = null;
  end_backup: (a0: bbsink, a1: XLogRecPtr, a2: TimeLineID) => void = null;
  cleanup: (a0: bbsink) => void = null;
  $copy(s: any): void { this.begin_backup = s.begin_backup; this.begin_archive = s.begin_archive; this.archive_contents = s.archive_contents; this.end_archive = s.end_archive; this.begin_manifest = s.begin_manifest; this.manifest_contents = s.manifest_contents; this.end_manifest = s.end_manifest; this.end_backup = s.end_backup; this.cleanup = s.cleanup; }
  $clear(): void { this.begin_backup = null; this.begin_archive = null; this.archive_contents = null; this.end_archive = null; this.begin_manifest = null; this.manifest_contents = null; this.end_manifest = null; this.end_backup = null; this.cleanup = null; }
  static at(p: bbsink_ops, i: number): bbsink_ops { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["begin_backup", 0, "ptr", 0], ["begin_archive", 8, "ptr", 0], ["archive_contents", 16, "ptr", 0], ["end_archive", 24, "ptr", 0], ["begin_manifest", 32, "ptr", 0], ["manifest_contents", 40, "ptr", 0], ["end_manifest", 48, "ptr", 0], ["end_backup", 56, "ptr", 0], ["cleanup", 64, "ptr", 0]];
}
