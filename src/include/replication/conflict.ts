import { Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { ReplOriginId } from '../access/xlogdefs.ts';
import type { TransactionId } from '../c.ts';
import type { TimestampTz } from '../datatype/timestamp.ts';
import type { TupleTableSlot } from '../executor/tuptable.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const CONFLICT_NUM_TYPES = 8;

/**
 * Conflict types that could occur while applying remote changes.
 *
 * This enum is used in statistics collection (see
 * PgStat_StatSubEntry::conflict_count and
 * PgStat_BackendSubEntry::conflict_count) as well, therefore, when adding new
 * values or reordering existing ones, ensure to review and potentially adjust
 * the corresponding statistics collection codes.
 */

export const CT_INSERT_EXISTS: number = 0;
export const CT_UPDATE_ORIGIN_DIFFERS: number = 1;
export const CT_UPDATE_EXISTS: number = 2;
export const CT_UPDATE_DELETED: number = 3;
export const CT_UPDATE_MISSING: number = 4;
export const CT_DELETE_ORIGIN_DIFFERS: number = 5;
export const CT_DELETE_MISSING: number = 6;
export const CT_MULTIPLE_UNIQUE_CONFLICTS: number = 7;
export type ConflictType = number;

/** Information for the local row that caused the conflict. */
export class ConflictTupleInfo extends Struct {
  slot: TupleTableSlot = null;
  indexoid: Oid = 0;
  xmin$v: TransactionId = 0;
  xmin$p: Arr<TransactionId> = null;
  get xmin(): TransactionId { const p = this.xmin$p; return p === null ? this.xmin$v : p[0]; }
  set xmin(v: TransactionId) { const p = this.xmin$p; if (p === null) this.xmin$v = v; else p[0] = v; }
  get xmin$(): Arr<TransactionId> { return (this.xmin$p ??= fieldBox(this.xmin$v, "u32")); }
  /** origin identifier of the modification */
  origin$v: ReplOriginId = 0;
  origin$p: Arr<ReplOriginId> = null;
  get origin(): ReplOriginId { const p = this.origin$p; return p === null ? this.origin$v : p[0]; }
  set origin(v: ReplOriginId) { const p = this.origin$p; if (p === null) this.origin$v = v; else p[0] = v; }
  get origin$(): Arr<ReplOriginId> { return (this.origin$p ??= fieldBox(this.origin$v, "u16")); }
  ts$v: TimestampTz = 0n;
  ts$p: Arr<TimestampTz> = null;
  get ts(): TimestampTz { const p = this.ts$p; return p === null ? this.ts$v : p[0]; }
  set ts(v: TimestampTz) { const p = this.ts$p; if (p === null) this.ts$v = v; else p[0] = v; }
  get ts$(): Arr<TimestampTz> { return (this.ts$p ??= fieldBox(this.ts$v, "i64")); }
  $copy(s: any): void { this.slot = s.slot; this.indexoid = s.indexoid; this.xmin = s.xmin; this.origin = s.origin; this.ts = s.ts; }
  $clear(): void { this.slot = null; this.indexoid = 0; this.xmin = 0; this.origin = 0; this.ts = 0n; }
  static at(p: ConflictTupleInfo, i: number): ConflictTupleInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["slot", 0, "ptr", 0], ["indexoid", 8, "u32", 0], ["xmin", 12, "u32", 0], ["origin", 16, "u16", 0], ["ts", 24, "i64", 0]];
}
