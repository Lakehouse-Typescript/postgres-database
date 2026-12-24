import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { Arr } from '../../runtime/c.ts';

/** Values for the compute_query_id GUC */

export type ComputeQueryIdType = number;
export const COMPUTE_QUERY_ID_OFF: number = 0;
export const COMPUTE_QUERY_ID_ON: number = 1;
export const COMPUTE_QUERY_ID_AUTO: number = 2;
export const COMPUTE_QUERY_ID_REGRESS: number = 3;

/** Struct for tracking locations/lengths of constants during normalization */
export class LocationLen extends Struct {
  /** start offset in query text */
  location: number = 0;
  /** length in bytes, or -1 to ignore */
  length: number = 0;
  squashed: boolean = false;
  extern_param: boolean = false;
  $copy(s: any): void { this.location = s.location; this.length = s.length; this.squashed = s.squashed; this.extern_param = s.extern_param; }
  $clear(): void { this.location = 0; this.length = 0; this.squashed = false; this.extern_param = false; }
  static at(p: LocationLen, i: number): LocationLen { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["location", 0, "i32", 0], ["length", 4, "i32", 0], ["squashed", 8, "bool", 0], ["extern_param", 9, "bool", 0]];
}

/**
 * Working state for computing a query jumble and producing a normalized
 * query string
 */
export class JumbleState extends Struct {
  jumble: Ptr = null;
  jumble_len: number = 0;
  clocations: LocationLen = null;
  clocations_buf_size: number = 0;
  clocations_count: number = 0;
  highest_extern_param_id: number = 0;
  has_squashed_lists: boolean = false;
  pending_nulls$v: number = 0;
  pending_nulls$p: Arr<number> = null;
  get pending_nulls(): number { const p = this.pending_nulls$p; return p === null ? this.pending_nulls$v : p[0]; }
  set pending_nulls(v: number) { const p = this.pending_nulls$p; if (p === null) this.pending_nulls$v = v; else p[0] = v; }
  get pending_nulls$(): Arr<number> { return (this.pending_nulls$p ??= fieldBox(this.pending_nulls$v, "u32")); }
  $copy(s: any): void { this.jumble = s.jumble; this.jumble_len = s.jumble_len; this.clocations = s.clocations; this.clocations_buf_size = s.clocations_buf_size; this.clocations_count = s.clocations_count; this.highest_extern_param_id = s.highest_extern_param_id; this.has_squashed_lists = s.has_squashed_lists; this.pending_nulls = s.pending_nulls; }
  $clear(): void { this.jumble = null; this.jumble_len = 0; this.clocations = null; this.clocations_buf_size = 0; this.clocations_count = 0; this.highest_extern_param_id = 0; this.has_squashed_lists = false; this.pending_nulls = 0; }
  static at(p: JumbleState, i: number): JumbleState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["jumble", 0, "ptr", 0], ["jumble_len", 8, "un64", 0], ["clocations", 16, "ptr", 0], ["clocations_buf_size", 24, "i32", 0], ["clocations_count", 28, "i32", 0], ["highest_extern_param_id", 32, "i32", 0], ["has_squashed_lists", 36, "bool", 0], ["pending_nulls", 40, "u32", 0]];
}
