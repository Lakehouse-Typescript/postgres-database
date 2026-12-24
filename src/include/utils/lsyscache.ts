import { Arr, Datum, Layout, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { CompareType } from '../access/cmptype.ts';
import type { Oid } from '../postgres_ext.ts';

export const ATTSTATSSLOT_VALUES = 1;
export const ATTSTATSSLOT_NUMBERS = 2;

/** I/O function selector for get_type_io_data */

export const IOFunc_input: number = 0;
export const IOFunc_output: number = 1;
export const IOFunc_receive: number = 2;
export const IOFunc_send: number = 3;
export type IOFuncSelector = number;
export type get_attavgwidth_hook_type = (a0: Oid, a1: AttrNumber) => number;

/** Result list element for get_op_index_interpretation */
export class OpIndexInterpretation extends Struct {
  /** opfamily containing operator */
  opfamily_id: Oid = 0;
  /** its generic comparison type */
  cmptype: CompareType = 0;
  /** declared left input datatype */
  oplefttype: Oid = 0;
  /** declared right input datatype */
  oprighttype: Oid = 0;
  $copy(s: any): void { this.opfamily_id = s.opfamily_id; this.cmptype = s.cmptype; this.oplefttype = s.oplefttype; this.oprighttype = s.oprighttype; }
  $clear(): void { this.opfamily_id = 0; this.cmptype = 0; this.oplefttype = 0; this.oprighttype = 0; }
  static at(p: OpIndexInterpretation, i: number): OpIndexInterpretation { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["opfamily_id", 0, "u32", 0], ["cmptype", 4, "e32", 0], ["oplefttype", 8, "u32", 0], ["oprighttype", 12, "u32", 0]];
}

/** Result struct for get_attstatsslot */
export class AttStatsSlot extends Struct {
  /** Actual staop for the found slot */
  staop: Oid = 0;
  /** Actual collation for the found slot */
  stacoll: Oid = 0;
  /** Actual datatype of the values */
  valuetype: Oid = 0;
  /** slot's "values" array, or NULL if none */
  values$v: Arr<Datum> = null;
  values$p: Arr<Arr<Datum>> = null;
  get values(): Arr<Datum> { const p = this.values$p; return p === null ? this.values$v : p[0]; }
  set values(v: Arr<Datum>) { const p = this.values$p; if (p === null) this.values$v = v; else p[0] = v; }
  get values$(): Arr<Arr<Datum>> { return (this.values$p ??= fieldBox(this.values$v, "ptr")); }
  /** length of values[], or 0 */
  nvalues$v: number = 0;
  nvalues$p: Arr<number> = null;
  get nvalues(): number { const p = this.nvalues$p; return p === null ? this.nvalues$v : p[0]; }
  set nvalues(v: number) { const p = this.nvalues$p; if (p === null) this.nvalues$v = v; else p[0] = v; }
  get nvalues$(): Arr<number> { return (this.nvalues$p ??= fieldBox(this.nvalues$v, "i32")); }
  /** slot's "numbers" array, or NULL if none */
  numbers: Arr<number> = null;
  /** length of numbers[], or 0 */
  nnumbers: number = 0;
  /** palloc'd values array, if any */
  values_arr: any = null;
  /** palloc'd numbers array, if any */
  numbers_arr: any = null;
  $copy(s: any): void { this.staop = s.staop; this.stacoll = s.stacoll; this.valuetype = s.valuetype; this.values = s.values; this.nvalues = s.nvalues; this.numbers = s.numbers; this.nnumbers = s.nnumbers; this.values_arr = s.values_arr; this.numbers_arr = s.numbers_arr; }
  $clear(): void { this.staop = 0; this.stacoll = 0; this.valuetype = 0; this.values = null; this.nvalues = 0; this.numbers = null; this.nnumbers = 0; this.values_arr = null; this.numbers_arr = null; }
  static at(p: AttStatsSlot, i: number): AttStatsSlot { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["staop", 0, "u32", 0], ["stacoll", 4, "u32", 0], ["valuetype", 8, "u32", 0], ["values", 16, "ptr", 0], ["nvalues", 24, "i32", 0], ["numbers", 32, "ptr", 0], ["nnumbers", 40, "i32", 0], ["values_arr", 48, "ptr", 0], ["numbers_arr", 56, "ptr", 0]];
}
