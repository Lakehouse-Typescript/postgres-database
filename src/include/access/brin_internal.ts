import { Arr, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { TupleDescData } from './tupdesc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { RelationData } from '../utils/rel.ts';
import type { TypeCacheEntry } from '../utils/typcache.ts';

export const BRIN_LAST_OPTIONAL_PROCNUM = 15;
export const BRIN_PROCNUM_OPTIONS = 5;
export const BRIN_PROCNUM_CONSISTENT = 3;
export const BRIN_PROCNUM_OPCINFO = 1;
export const BRIN_PROCNUM_UNION = 4;
export const BRIN_PROCNUM_ADDVALUE = 2;
export const BRIN_FIRST_OPTIONAL_PROCNUM = 11;
export const BRIN_MANDATORY_NPROCS = 4;

/** struct returned by "OpcInfo" amproc */
export class BrinOpcInfo extends Struct {
  oi_nstored: number = 0;
  oi_regular_nulls: boolean = false;
  oi_opaque: any = null;
  oi_typcache: Arr<TypeCacheEntry> = null;
  $copy(s: any): void { this.oi_nstored = s.oi_nstored; this.oi_regular_nulls = s.oi_regular_nulls; this.oi_opaque = s.oi_opaque; }
  $clear(): void { this.oi_nstored = 0; this.oi_regular_nulls = false; this.oi_opaque = null; }
  static at(p: BrinOpcInfo, i: number): BrinOpcInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["oi_nstored", 0, "u16", 0], ["oi_regular_nulls", 2, "bool", 0], ["oi_opaque", 8, "ptr", 0], ["oi_typcache", 16, "ptr[]", -1]];
}

export class BrinDesc extends Struct {
  bd_context: MemoryContextData = null;
  bd_index: RelationData = null;
  bd_tupdesc: TupleDescData = null;
  bd_disktdesc: TupleDescData = null;
  bd_totalstored: number = 0;
  bd_info: Arr<BrinOpcInfo> = null;
  $copy(s: any): void { this.bd_context = s.bd_context; this.bd_index = s.bd_index; this.bd_tupdesc = s.bd_tupdesc; this.bd_disktdesc = s.bd_disktdesc; this.bd_totalstored = s.bd_totalstored; }
  $clear(): void { this.bd_context = null; this.bd_index = null; this.bd_tupdesc = null; this.bd_disktdesc = null; this.bd_totalstored = 0; }
  static at(p: BrinDesc, i: number): BrinDesc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["bd_context", 0, "ptr", 0], ["bd_index", 8, "ptr", 0], ["bd_tupdesc", 16, "ptr", 0], ["bd_disktdesc", 24, "ptr", 0], ["bd_totalstored", 32, "i32", 0], ["bd_info", 40, "ptr[]", -1]];
}
