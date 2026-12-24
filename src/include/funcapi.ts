import { Arr, Layout, Struct, elemAt } from '../runtime/c.ts';
import type { TupleDescData } from './access/tupdesc.ts';
import type { FmgrInfo } from './fmgr.ts';
import type { MemoryContextData } from './nodes/memnodes.ts';
import type { Oid } from './postgres_ext.ts';

export const MAT_SRF_USE_EXPECTED_DESC = 1;
export const MAT_SRF_BLESS = 2;

/** Type categories for get_call_result_type and siblings */

export const TYPEFUNC_SCALAR: number = 0;
export const TYPEFUNC_COMPOSITE: number = 1;
export const TYPEFUNC_COMPOSITE_DOMAIN: number = 2;
export const TYPEFUNC_RECORD: number = 3;
export const TYPEFUNC_OTHER: number = 4;
export type TypeFuncClass = number;

/**
 * Support to ease writing Functions returning composite types
 *
 * This struct holds arrays of individual attribute information
 * needed to create a tuple from raw C strings. It also requires
 * a copy of the TupleDesc. The information carried here
 * is derived from the TupleDesc, but it is stored here to
 * avoid redundant cpu cycles on each call to an SRF.
 */
export class AttInMetadata extends Struct {
  tupdesc: TupleDescData = null;
  attinfuncs: FmgrInfo = null;
  attioparams: Arr<Oid> = null;
  atttypmods: Arr<number> = null;
  $copy(s: any): void { this.tupdesc = s.tupdesc; this.attinfuncs = s.attinfuncs; this.attioparams = s.attioparams; this.atttypmods = s.atttypmods; }
  $clear(): void { this.tupdesc = null; this.attinfuncs = null; this.attioparams = null; this.atttypmods = null; }
  static at(p: AttInMetadata, i: number): AttInMetadata { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["tupdesc", 0, "ptr", 0], ["attinfuncs", 8, "ptr", 0], ["attioparams", 16, "ptr", 0], ["atttypmods", 24, "ptr", 0]];
}

/**
 *   Support struct to ease writing Set Returning Functions (SRFs)
 *
 * This struct holds function context for Set Returning Functions.
 * Use fn_extra to hold a pointer to it across calls
 */
export class FuncCallContext extends Struct {
  call_cntr: bigint = 0n;
  max_calls: bigint = 0n;
  user_fctx: any = null;
  attinmeta: AttInMetadata = null;
  multi_call_memory_ctx: MemoryContextData = null;
  tuple_desc: TupleDescData = null;
  $copy(s: any): void { this.call_cntr = s.call_cntr; this.max_calls = s.max_calls; this.user_fctx = s.user_fctx; this.attinmeta = s.attinmeta; this.multi_call_memory_ctx = s.multi_call_memory_ctx; this.tuple_desc = s.tuple_desc; }
  $clear(): void { this.call_cntr = 0n; this.max_calls = 0n; this.user_fctx = null; this.attinmeta = null; this.multi_call_memory_ctx = null; this.tuple_desc = null; }
  static at(p: FuncCallContext, i: number): FuncCallContext { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["call_cntr", 0, "u64", 0], ["max_calls", 8, "u64", 0], ["user_fctx", 16, "ptr", 0], ["attinmeta", 24, "ptr", 0], ["multi_call_memory_ctx", 32, "ptr", 0], ["tuple_desc", 40, "ptr", 0]];
}
