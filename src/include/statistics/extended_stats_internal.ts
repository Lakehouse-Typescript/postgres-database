import { SortSupportData } from '../utils/sortsupport.ts';
import { Arr, Datum, Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { VacAttrStats } from '../commands/vacuum.ts';
import type { Oid } from '../postgres_ext.ts';

export class StdAnalyzeData extends Struct {
  /** '=' operator for datatype, if any */
  eqopr: Oid = 0;
  /** and associated function */
  eqfunc: Oid = 0;
  /** '<' operator for datatype, if any */
  ltopr: Oid = 0;
  $copy(s: any): void { this.eqopr = s.eqopr; this.eqfunc = s.eqfunc; this.ltopr = s.ltopr; }
  $clear(): void { this.eqopr = 0; this.eqfunc = 0; this.ltopr = 0; }
  static at(p: StdAnalyzeData, i: number): StdAnalyzeData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["eqopr", 0, "u32", 0], ["eqfunc", 4, "u32", 0], ["ltopr", 8, "u32", 0]];
}

export class ScalarItem extends Struct {
  /** a data value */
  value: Datum = 0;
  /** position index for tuple it came from */
  tupno: number = 0;
  $copy(s: any): void { this.value = s.value; this.tupno = s.tupno; }
  $clear(): void { this.value = 0; this.tupno = 0; }
  static at(p: ScalarItem, i: number): ScalarItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "datum", 0], ["tupno", 8, "i32", 0]];
}

/** (de)serialization info */
export class DimensionInfo extends Struct {
  /** number of deduplicated values */
  nvalues: number = 0;
  /** number of bytes (serialized) */
  nbytes: number = 0;
  /** size of deserialized data with alignment */
  nbytes_aligned: number = 0;
  /** pg_type.typlen */
  typlen: number = 0;
  /** pg_type.typbyval */
  typbyval: boolean = false;
  $copy(s: any): void { this.nvalues = s.nvalues; this.nbytes = s.nbytes; this.nbytes_aligned = s.nbytes_aligned; this.typlen = s.typlen; this.typbyval = s.typbyval; }
  $clear(): void { this.nvalues = 0; this.nbytes = 0; this.nbytes_aligned = 0; this.typlen = 0; this.typbyval = false; }
  static at(p: DimensionInfo, i: number): DimensionInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["nvalues", 0, "i32", 0], ["nbytes", 4, "i32", 0], ["nbytes_aligned", 8, "i32", 0], ["typlen", 12, "i32", 0], ["typbyval", 16, "bool", 0]];
}

/** multi-sort */
export class MultiSortSupportData extends Struct {
  /** number of dimensions */
  ndims: number = 0;
  ssup: SortSupportData[] = null;
  $copy(s: any): void { this.ndims = s.ndims; }
  $clear(): void { this.ndims = 0; }
  static at(p: MultiSortSupportData, i: number): MultiSortSupportData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["ndims", 0, "i32", 0], ["ssup", 8, "obj[]", -1, () => SortSupportData]];
}

export class SortItem extends Struct {
  values: Arr<Datum> = null;
  isnull: Arr<boolean> = null;
  count: number = 0;
  $copy(s: any): void { this.values = s.values; this.isnull = s.isnull; this.count = s.count; }
  $clear(): void { this.values = null; this.isnull = null; this.count = 0; }
  static at(p: SortItem, i: number): SortItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["values", 0, "ptr", 0], ["isnull", 8, "ptr", 0], ["count", 16, "i32", 0]];
}

/** a unified representation of the data the statistics is built on */
export class StatsBuildData extends Struct {
  numrows: number = 0;
  nattnums: number = 0;
  attnums: Arr<AttrNumber> = null;
  stats: Arr<VacAttrStats> = null;
  values: Arr<Arr<Datum>> = null;
  nulls: Arr<Arr<boolean>> = null;
  $copy(s: any): void { this.numrows = s.numrows; this.nattnums = s.nattnums; this.attnums = s.attnums; this.stats = s.stats; this.values = s.values; this.nulls = s.nulls; }
  $clear(): void { this.numrows = 0; this.nattnums = 0; this.attnums = null; this.stats = null; this.values = null; this.nulls = null; }
  static at(p: StatsBuildData, i: number): StatsBuildData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["numrows", 0, "i32", 0], ["nattnums", 4, "i32", 0], ["attnums", 8, "ptr", 0], ["stats", 16, "ptr", 0], ["values", 24, "ptr", 0], ["nulls", 32, "ptr", 0]];
}
