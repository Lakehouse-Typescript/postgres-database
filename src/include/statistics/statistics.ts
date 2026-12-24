import { Arr, Datum, Layout, Struct, elemAt, fieldBox, setArr, zeroArr } from '../../runtime/c.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { Oid } from '../postgres_ext.ts';

export const STATS_MAX_DIMENSIONS = 8;
export const STATS_DEPS_MAGIC = 3025443372;
export const STATS_DEPS_TYPE_BASIC = 1;
export const STATS_MCVLIST_MAX_ITEMS = 10000;
export const STATS_MCV_MAGIC = 3785773506;
export const STATS_MCV_TYPE_BASIC = 1;
export const STATS_NDISTINCT_MAGIC = 2740109220;
export const STATS_NDISTINCT_TYPE_BASIC = 1;

/** MVNDistinctItem represents a single combination of columns */
export class MVNDistinctItem extends Struct {
  /** ndistinct value for this combination */
  ndistinct$v: number = 0;
  ndistinct$p: Arr<number> = null;
  get ndistinct(): number { const p = this.ndistinct$p; return p === null ? this.ndistinct$v : p[0]; }
  set ndistinct(v: number) { const p = this.ndistinct$p; if (p === null) this.ndistinct$v = v; else p[0] = v; }
  get ndistinct$(): Arr<number> { return (this.ndistinct$p ??= fieldBox(this.ndistinct$v, "f64")); }
  /** number of attributes */
  nattributes$v: number = 0;
  nattributes$p: Arr<number> = null;
  get nattributes(): number { const p = this.nattributes$p; return p === null ? this.nattributes$v : p[0]; }
  set nattributes(v: number) { const p = this.nattributes$p; if (p === null) this.nattributes$v = v; else p[0] = v; }
  get nattributes$(): Arr<number> { return (this.nattributes$p ??= fieldBox(this.nattributes$v, "i32")); }
  /** attribute numbers */
  attributes: Arr<AttrNumber> = null;
  $copy(s: any): void { this.ndistinct = s.ndistinct; this.nattributes = s.nattributes; this.attributes = s.attributes; }
  $clear(): void { this.ndistinct = 0; this.nattributes = 0; this.attributes = null; }
  static at(p: MVNDistinctItem, i: number): MVNDistinctItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ndistinct", 0, "f64", 0], ["nattributes", 8, "i32", 0], ["attributes", 16, "ptr", 0]];
}

/** A MVNDistinct object, comprising all possible combinations of columns */
export class MVNDistinct extends Struct {
  /** magic constant marker */
  magic$v: number = 0;
  magic$p: Arr<number> = null;
  get magic(): number { const p = this.magic$p; return p === null ? this.magic$v : p[0]; }
  set magic(v: number) { const p = this.magic$p; if (p === null) this.magic$v = v; else p[0] = v; }
  get magic$(): Arr<number> { return (this.magic$p ??= fieldBox(this.magic$v, "u32")); }
  /** type of ndistinct (BASIC) */
  type$v: number = 0;
  type$p: Arr<number> = null;
  get type(): number { const p = this.type$p; return p === null ? this.type$v : p[0]; }
  set type(v: number) { const p = this.type$p; if (p === null) this.type$v = v; else p[0] = v; }
  get type$(): Arr<number> { return (this.type$p ??= fieldBox(this.type$v, "u32")); }
  /** number of items in the statistic */
  nitems$v: number = 0;
  nitems$p: Arr<number> = null;
  get nitems(): number { const p = this.nitems$p; return p === null ? this.nitems$v : p[0]; }
  set nitems(v: number) { const p = this.nitems$p; if (p === null) this.nitems$v = v; else p[0] = v; }
  get nitems$(): Arr<number> { return (this.nitems$p ??= fieldBox(this.nitems$v, "u32")); }
  items: MVNDistinctItem[] = null;
  $copy(s: any): void { this.magic = s.magic; this.type = s.type; this.nitems = s.nitems; }
  $clear(): void { this.magic = 0; this.type = 0; this.nitems = 0; }
  static at(p: MVNDistinct, i: number): MVNDistinct { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["magic", 0, "u32", 0], ["type", 4, "u32", 0], ["nitems", 8, "u32", 0], ["items", 16, "obj[]", -1, () => MVNDistinctItem]];
}

/**
 * Functional dependencies, tracking column-level relationships (values
 * in one column determine values in another one).
 */
export class MVDependency extends Struct {
  /** degree of validity (0-1) */
  degree$v: number = 0;
  degree$p: Arr<number> = null;
  get degree(): number { const p = this.degree$p; return p === null ? this.degree$v : p[0]; }
  set degree(v: number) { const p = this.degree$p; if (p === null) this.degree$v = v; else p[0] = v; }
  get degree$(): Arr<number> { return (this.degree$p ??= fieldBox(this.degree$v, "f64")); }
  /** number of attributes */
  nattributes$v: AttrNumber = 0;
  nattributes$p: Arr<AttrNumber> = null;
  get nattributes(): AttrNumber { const p = this.nattributes$p; return p === null ? this.nattributes$v : p[0]; }
  set nattributes(v: AttrNumber) { const p = this.nattributes$p; if (p === null) this.nattributes$v = v; else p[0] = v; }
  get nattributes$(): Arr<AttrNumber> { return (this.nattributes$p ??= fieldBox(this.nattributes$v, "i16")); }
  /** attribute numbers */
  attributes: Arr<AttrNumber> = null;
  $copy(s: any): void { this.degree = s.degree; this.nattributes = s.nattributes; }
  $clear(): void { this.degree = 0; this.nattributes = 0; }
  static at(p: MVDependency, i: number): MVDependency { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["degree", 0, "f64", 0], ["nattributes", 8, "i16", 0], ["attributes", 10, "i16[]", -1]];
}

export class MVDependencies extends Struct {
  /** magic constant marker */
  magic$v: number = 0;
  magic$p: Arr<number> = null;
  get magic(): number { const p = this.magic$p; return p === null ? this.magic$v : p[0]; }
  set magic(v: number) { const p = this.magic$p; if (p === null) this.magic$v = v; else p[0] = v; }
  get magic$(): Arr<number> { return (this.magic$p ??= fieldBox(this.magic$v, "u32")); }
  /** type of MV Dependencies (BASIC) */
  type$v: number = 0;
  type$p: Arr<number> = null;
  get type(): number { const p = this.type$p; return p === null ? this.type$v : p[0]; }
  set type(v: number) { const p = this.type$p; if (p === null) this.type$v = v; else p[0] = v; }
  get type$(): Arr<number> { return (this.type$p ??= fieldBox(this.type$v, "u32")); }
  /** number of dependencies */
  ndeps$v: number = 0;
  ndeps$p: Arr<number> = null;
  get ndeps(): number { const p = this.ndeps$p; return p === null ? this.ndeps$v : p[0]; }
  set ndeps(v: number) { const p = this.ndeps$p; if (p === null) this.ndeps$v = v; else p[0] = v; }
  get ndeps$(): Arr<number> { return (this.ndeps$p ??= fieldBox(this.ndeps$v, "u32")); }
  /** dependencies */
  deps: Arr<MVDependency> = null;
  $copy(s: any): void { this.magic = s.magic; this.type = s.type; this.ndeps = s.ndeps; }
  $clear(): void { this.magic = 0; this.type = 0; this.ndeps = 0; }
  static at(p: MVDependencies, i: number): MVDependencies { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["magic", 0, "u32", 0], ["type", 4, "u32", 0], ["ndeps", 8, "u32", 0], ["deps", 16, "ptr[]", -1]];
}

/**
 * Multivariate MCV (most-common value) lists
 *
 * A straightforward extension of MCV items - i.e. a list (array) of
 * combinations of attribute values, together with a frequency and null flags.
 */
export class MCVItem extends Struct {
  /** frequency of this combination */
  frequency$v: number = 0;
  frequency$p: Arr<number> = null;
  get frequency(): number { const p = this.frequency$p; return p === null ? this.frequency$v : p[0]; }
  set frequency(v: number) { const p = this.frequency$p; if (p === null) this.frequency$v = v; else p[0] = v; }
  get frequency$(): Arr<number> { return (this.frequency$p ??= fieldBox(this.frequency$v, "f64")); }
  /** frequency if independent */
  base_frequency$v: number = 0;
  base_frequency$p: Arr<number> = null;
  get base_frequency(): number { const p = this.base_frequency$p; return p === null ? this.base_frequency$v : p[0]; }
  set base_frequency(v: number) { const p = this.base_frequency$p; if (p === null) this.base_frequency$v = v; else p[0] = v; }
  get base_frequency$(): Arr<number> { return (this.base_frequency$p ??= fieldBox(this.base_frequency$v, "f64")); }
  /** NULL flags */
  isnull: Arr<boolean> = null;
  /** item values */
  values: Arr<Datum> = null;
  $copy(s: any): void { this.frequency = s.frequency; this.base_frequency = s.base_frequency; this.isnull = s.isnull; this.values = s.values; }
  $clear(): void { this.frequency = 0; this.base_frequency = 0; this.isnull = null; this.values = null; }
  static at(p: MCVItem, i: number): MCVItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["frequency", 0, "f64", 0], ["base_frequency", 8, "f64", 0], ["isnull", 16, "ptr", 0], ["values", 24, "ptr", 0]];
}

/** multivariate MCV list - essentially an array of MCV items */
export class MCVList extends Struct {
  /** magic constant marker */
  magic$v: number = 0;
  magic$p: Arr<number> = null;
  get magic(): number { const p = this.magic$p; return p === null ? this.magic$v : p[0]; }
  set magic(v: number) { const p = this.magic$p; if (p === null) this.magic$v = v; else p[0] = v; }
  get magic$(): Arr<number> { return (this.magic$p ??= fieldBox(this.magic$v, "u32")); }
  /** type of MCV list (BASIC) */
  type$v: number = 0;
  type$p: Arr<number> = null;
  get type(): number { const p = this.type$p; return p === null ? this.type$v : p[0]; }
  set type(v: number) { const p = this.type$p; if (p === null) this.type$v = v; else p[0] = v; }
  get type$(): Arr<number> { return (this.type$p ??= fieldBox(this.type$v, "u32")); }
  /** number of MCV items in the array */
  nitems$v: number = 0;
  nitems$p: Arr<number> = null;
  get nitems(): number { const p = this.nitems$p; return p === null ? this.nitems$v : p[0]; }
  set nitems(v: number) { const p = this.nitems$p; if (p === null) this.nitems$v = v; else p[0] = v; }
  get nitems$(): Arr<number> { return (this.nitems$p ??= fieldBox(this.nitems$v, "u32")); }
  /** number of dimensions */
  ndimensions$v: AttrNumber = 0;
  ndimensions$p: Arr<AttrNumber> = null;
  get ndimensions(): AttrNumber { const p = this.ndimensions$p; return p === null ? this.ndimensions$v : p[0]; }
  set ndimensions(v: AttrNumber) { const p = this.ndimensions$p; if (p === null) this.ndimensions$v = v; else p[0] = v; }
  get ndimensions$(): Arr<AttrNumber> { return (this.ndimensions$p ??= fieldBox(this.ndimensions$v, "i16")); }
  /** OIDs of data types */
  types: Arr<Oid> = new Uint32Array(8);
  /** array of MCV items */
  items: MCVItem[] = null;
  $copy(s: any): void { this.magic = s.magic; this.type = s.type; this.nitems = s.nitems; this.ndimensions = s.ndimensions; setArr(this.types, s.types, 8); }
  $clear(): void { this.magic = 0; this.type = 0; this.nitems = 0; this.ndimensions = 0; zeroArr(this.types, "u32", 8, null); }
  static at(p: MCVList, i: number): MCVList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["magic", 0, "u32", 0], ["type", 4, "u32", 0], ["nitems", 8, "u32", 0], ["ndimensions", 12, "i16", 0], ["types", 16, "u32[]", 8], ["items", 48, "obj[]", -1, () => MCVItem]];
}
