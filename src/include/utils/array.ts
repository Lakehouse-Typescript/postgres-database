import { FmgrInfo } from '../fmgr.ts';
import { ExpandedObjectHeader } from './expandeddatum.ts';
import { Arr, Datum, Layout, Mem, Ptr, Struct, View, allocator, asView, bare, elemAt, fieldBox, newBytes, reserve, reserved, setArr, zeroArr } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const MAXDIM = 6;
export const EA_MAGIC = 689375833;
export const MaxArraySize = 134217727;

/**
 * Arrays are varlena objects, so must meet the varlena convention that
 * the first int32 of the object contains the total object size in bytes.
 * Be sure to use VARSIZE() and SET_VARSIZE() to access it, though!
 *
 * CAUTION: if you change the header for ordinary arrays you will also
 * need to change the headers for oidvector and int2vector!
 */
export class ArrayType extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** varlena header (do not touch directly!) */
  get vl_len_(): number { return this.$m.getI32(this.$o); }
  set vl_len_(v: number) { this.$m.setI32(this.$o, v); }
  /** # of dimensions */
  get ndim(): number { return this.$m.getI32(this.$o + 4); }
  set ndim(v: number) { this.$m.setI32(this.$o + 4, v); }
  /** offset to data, or 0 if no bitmap */
  get dataoffset(): number { return this.$m.getI32(this.$o + 8); }
  set dataoffset(v: number) { this.$m.setI32(this.$o + 8, v); }
  /** element type OID */
  get elemtype(): Oid { return this.$m.getU32(this.$o + 12); }
  set elemtype(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  static of(p: any): ArrayType { return p === null || p.constructor === ArrayType ? p : p.$m !== undefined ? new ArrayType(p.$m, p.$o) : asView(ArrayType, p); }
  static at(p: Ptr, i: number): ArrayType { return new ArrayType(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): ArrayType { return new ArrayType(p.$m, p.$o + n); }
  static alloc(n: number = 16): ArrayType { const o = reserve(n); return new ArrayType(reserved, o); }
  static palloc(n: number = 16): ArrayType { const o = allocator.take(allocator.current(), n); return new ArrayType(reserved, o); }
  static $size = 16;
}

export class ExpandedArrayHeader extends bare(ExpandedObjectHeader) {
  ea_magic: number = 0;
  /** # of dimensions */
  ndims: number = 0;
  /** array dimensions */
  dims: Arr<number> = null;
  /** index lower bounds for each dimension */
  lbound: Arr<number> = null;
  /** element type OID */
  element_type: Oid = 0;
  /** needed info about element datatype */
  typlen$v: number = 0;
  typlen$p: Arr<number> = null;
  get typlen(): number { const p = this.typlen$p; return p === null ? this.typlen$v : p[0]; }
  set typlen(v: number) { const p = this.typlen$p; if (p === null) this.typlen$v = v; else p[0] = v; }
  get typlen$(): Arr<number> { return (this.typlen$p ??= fieldBox(this.typlen$v, "i16")); }
  typbyval$v: boolean = false;
  typbyval$p: Arr<boolean> = null;
  get typbyval(): boolean { const p = this.typbyval$p; return p === null ? this.typbyval$v : p[0]; }
  set typbyval(v: boolean) { const p = this.typbyval$p; if (p === null) this.typbyval$v = v; else p[0] = v; }
  get typbyval$(): Arr<boolean> { return (this.typbyval$p ??= fieldBox(this.typbyval$v, "bool")); }
  typalign: number = 0;
  /** array of Datums */
  dvalues: Arr<Datum> = null;
  /** array of is-null flags for Datums */
  dnulls: Arr<boolean> = null;
  /** allocated length of above arrays */
  dvalueslen: number = 0;
  /** number of valid entries in above arrays */
  nelems: number = 0;
  flat_size: number = 0;
  /** must be a fully detoasted array */
  fvalue: ArrayType = null;
  /** start of its data area */
  fstartptr: Ptr = null;
  /** end+1 of its data area */
  fendptr: Ptr = null;
  constructor() { super(); this.vl_len_ = 0; this.eoh_methods = null; this.eoh_context = null; this.eoh_rw_ptr = newBytes(10); this.eoh_ro_ptr = newBytes(10); }
  $copy(s: any): void { super.$copy(s); this.ea_magic = s.ea_magic; this.ndims = s.ndims; this.dims = s.dims; this.lbound = s.lbound; this.element_type = s.element_type; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typalign = s.typalign; this.dvalues = s.dvalues; this.dnulls = s.dnulls; this.dvalueslen = s.dvalueslen; this.nelems = s.nelems; this.flat_size = s.flat_size; this.fvalue = s.fvalue; this.fstartptr = s.fstartptr; this.fendptr = s.fendptr; }
  $clear(): void { super.$clear(); this.ea_magic = 0; this.ndims = 0; this.dims = null; this.lbound = null; this.element_type = 0; this.typlen = 0; this.typbyval = false; this.typalign = 0; this.dvalues = null; this.dnulls = null; this.dvalueslen = 0; this.nelems = 0; this.flat_size = 0; this.fvalue = null; this.fstartptr = null; this.fendptr = null; }
  static at(p: ExpandedArrayHeader, i: number): ExpandedArrayHeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["ea_magic", 48, "i32", 0], ["ndims", 52, "i32", 0], ["dims", 56, "ptr", 0], ["lbound", 64, "ptr", 0], ["element_type", 72, "u32", 0], ["typlen", 76, "i16", 0], ["typbyval", 78, "bool", 0], ["typalign", 79, "i8", 0], ["dvalues", 80, "ptr", 0], ["dnulls", 88, "ptr", 0], ["dvalueslen", 96, "i32", 0], ["nelems", 100, "i32", 0], ["flat_size", 104, "un64", 0], ["fvalue", 112, "ptr", 0], ["fstartptr", 120, "ptr", 0], ["fendptr", 128, "ptr", 0]];
}

/**
 * Functions that can handle either a "flat" varlena array or an expanded
 * array use this union to work with their input.  Don't refer to "flt";
 * instead, cast to ArrayType.  This struct nominally requires 8-byte
 * alignment on 64-bit, but it's often used for an ArrayType having 4-byte
 * alignment.  UBSan complains about referencing "flt" in such cases.
 */
export class AnyArrayType extends Struct {
  $flt: ArrayType = undefined;
  get flt(): ArrayType { return (this.$flt ??= ArrayType.alloc()); }
  set flt(v: ArrayType) { this.flt.$set(v); }
  $xpn: ExpandedArrayHeader = undefined;
  get xpn(): ExpandedArrayHeader { return (this.$xpn ??= new ExpandedArrayHeader()); }
  set xpn(v: ExpandedArrayHeader) { this.xpn.$set(v); }
  $copy(s: any): void { this.flt.$set(s.flt); if (s.$xpn !== undefined) this.xpn.$set(s.$xpn); }
  $clear(): void { this.$flt = undefined; this.$xpn = undefined; }
  static at(p: AnyArrayType, i: number): AnyArrayType { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 136;
  static $layout: Layout = [["flt", 0, "mem", 0], ["xpn", 0, "lazy", 0]];
}

/**
 * working state for accumArrayResult() and friends
 * note that the input must be scalars (legal array elements)
 */
export class ArrayBuildState extends Struct {
  /** where all the temp stuff is kept */
  mcontext: MemoryContextData = null;
  /** array of accumulated Datums */
  dvalues: Arr<Datum> = null;
  /** array of is-null flags for Datums */
  dnulls: Arr<boolean> = null;
  /** allocated length of above arrays */
  alen: number = 0;
  /** number of valid entries in above arrays */
  nelems: number = 0;
  /** data type of the Datums */
  element_type: Oid = 0;
  /** needed info about datatype */
  typlen$v: number = 0;
  typlen$p: Arr<number> = null;
  get typlen(): number { const p = this.typlen$p; return p === null ? this.typlen$v : p[0]; }
  set typlen(v: number) { const p = this.typlen$p; if (p === null) this.typlen$v = v; else p[0] = v; }
  get typlen$(): Arr<number> { return (this.typlen$p ??= fieldBox(this.typlen$v, "i16")); }
  typbyval$v: boolean = false;
  typbyval$p: Arr<boolean> = null;
  get typbyval(): boolean { const p = this.typbyval$p; return p === null ? this.typbyval$v : p[0]; }
  set typbyval(v: boolean) { const p = this.typbyval$p; if (p === null) this.typbyval$v = v; else p[0] = v; }
  get typbyval$(): Arr<boolean> { return (this.typbyval$p ??= fieldBox(this.typbyval$v, "bool")); }
  typalign: number = 0;
  /** use private memory context */
  private_cxt: boolean = false;
  $copy(s: any): void { this.mcontext = s.mcontext; this.dvalues = s.dvalues; this.dnulls = s.dnulls; this.alen = s.alen; this.nelems = s.nelems; this.element_type = s.element_type; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typalign = s.typalign; this.private_cxt = s.private_cxt; }
  $clear(): void { this.mcontext = null; this.dvalues = null; this.dnulls = null; this.alen = 0; this.nelems = 0; this.element_type = 0; this.typlen = 0; this.typbyval = false; this.typalign = 0; this.private_cxt = false; }
  static at(p: ArrayBuildState, i: number): ArrayBuildState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["mcontext", 0, "ptr", 0], ["dvalues", 8, "ptr", 0], ["dnulls", 16, "ptr", 0], ["alen", 24, "i32", 0], ["nelems", 28, "i32", 0], ["element_type", 32, "u32", 0], ["typlen", 36, "i16", 0], ["typbyval", 38, "bool", 0], ["typalign", 39, "i8", 0], ["private_cxt", 40, "bool", 0]];
}

/**
 * working state for accumArrayResultArr() and friends
 * note that the input must be arrays, and the same array type is returned
 */
export class ArrayBuildStateArr extends Struct {
  /** where all the temp stuff is kept */
  mcontext: MemoryContextData = null;
  /** accumulated data */
  data: Ptr = null;
  /** bitmap of is-null flags, or NULL if none */
  nullbitmap: Ptr = null;
  /** allocated length of "data" */
  abytes: number = 0;
  /** number of bytes used so far */
  nbytes: number = 0;
  /** allocated length of bitmap (in elements) */
  aitems: number = 0;
  /** total number of elements in result */
  nitems: number = 0;
  /** current dimensions of result */
  ndims: number = 0;
  dims: Arr<number> = new Int32Array(6);
  lbs: Arr<number> = new Int32Array(6);
  /** data type of the arrays */
  array_type: Oid = 0;
  /** data type of the array elements */
  element_type: Oid = 0;
  /** use private memory context */
  private_cxt: boolean = false;
  $copy(s: any): void { this.mcontext = s.mcontext; this.data = s.data; this.nullbitmap = s.nullbitmap; this.abytes = s.abytes; this.nbytes = s.nbytes; this.aitems = s.aitems; this.nitems = s.nitems; this.ndims = s.ndims; setArr(this.dims, s.dims, 6); setArr(this.lbs, s.lbs, 6); this.array_type = s.array_type; this.element_type = s.element_type; this.private_cxt = s.private_cxt; }
  $clear(): void { this.mcontext = null; this.data = null; this.nullbitmap = null; this.abytes = 0; this.nbytes = 0; this.aitems = 0; this.nitems = 0; this.ndims = 0; zeroArr(this.dims, "i32", 6, null); zeroArr(this.lbs, "i32", 6, null); this.array_type = 0; this.element_type = 0; this.private_cxt = false; }
  static at(p: ArrayBuildStateArr, i: number): ArrayBuildStateArr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 104;
  static $layout: Layout = [["mcontext", 0, "ptr", 0], ["data", 8, "ptr", 0], ["nullbitmap", 16, "ptr", 0], ["abytes", 24, "i32", 0], ["nbytes", 28, "i32", 0], ["aitems", 32, "i32", 0], ["nitems", 36, "i32", 0], ["ndims", 40, "i32", 0], ["dims", 44, "i32[]", 6], ["lbs", 68, "i32[]", 6], ["array_type", 92, "u32", 0], ["element_type", 96, "u32", 0], ["private_cxt", 100, "bool", 0]];
}

/**
 * working state for accumArrayResultAny() and friends
 * these functions handle both cases
 */
export class ArrayBuildStateAny extends Struct {
  scalarstate: ArrayBuildState = null;
  arraystate: ArrayBuildStateArr = null;
  $copy(s: any): void { this.scalarstate = s.scalarstate; this.arraystate = s.arraystate; }
  $clear(): void { this.scalarstate = null; this.arraystate = null; }
  static at(p: ArrayBuildStateAny, i: number): ArrayBuildStateAny { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["scalarstate", 0, "ptr", 0], ["arraystate", 8, "ptr", 0]];
}

/** structure to cache type metadata needed for array manipulation */
export class ArrayMetaState extends Struct {
  element_type: Oid = 0;
  typlen$v: number = 0;
  typlen$p: Arr<number> = null;
  get typlen(): number { const p = this.typlen$p; return p === null ? this.typlen$v : p[0]; }
  set typlen(v: number) { const p = this.typlen$p; if (p === null) this.typlen$v = v; else p[0] = v; }
  get typlen$(): Arr<number> { return (this.typlen$p ??= fieldBox(this.typlen$v, "i16")); }
  typbyval$v: boolean = false;
  typbyval$p: Arr<boolean> = null;
  get typbyval(): boolean { const p = this.typbyval$p; return p === null ? this.typbyval$v : p[0]; }
  set typbyval(v: boolean) { const p = this.typbyval$p; if (p === null) this.typbyval$v = v; else p[0] = v; }
  get typbyval$(): Arr<boolean> { return (this.typbyval$p ??= fieldBox(this.typbyval$v, "bool")); }
  typalign: number = 0;
  typdelim: number = 0;
  typioparam$v: Oid = 0;
  typioparam$p: Arr<Oid> = null;
  get typioparam(): Oid { const p = this.typioparam$p; return p === null ? this.typioparam$v : p[0]; }
  set typioparam(v: Oid) { const p = this.typioparam$p; if (p === null) this.typioparam$v = v; else p[0] = v; }
  get typioparam$(): Arr<Oid> { return (this.typioparam$p ??= fieldBox(this.typioparam$v, "u32")); }
  typiofunc$v: Oid = 0;
  typiofunc$p: Arr<Oid> = null;
  get typiofunc(): Oid { const p = this.typiofunc$p; return p === null ? this.typiofunc$v : p[0]; }
  set typiofunc(v: Oid) { const p = this.typiofunc$p; if (p === null) this.typiofunc$v = v; else p[0] = v; }
  get typiofunc$(): Arr<Oid> { return (this.typiofunc$p ??= fieldBox(this.typiofunc$v, "u32")); }
  proc: FmgrInfo = new FmgrInfo();
  $copy(s: any): void { this.element_type = s.element_type; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typalign = s.typalign; this.typdelim = s.typdelim; this.typioparam = s.typioparam; this.typiofunc = s.typiofunc; this.proc.$set(s.proc); }
  $clear(): void { this.element_type = 0; this.typlen = 0; this.typbyval = false; this.typalign = 0; this.typdelim = 0; this.typioparam = 0; this.typiofunc = 0; this.proc.$zero(); }
  static at(p: ArrayMetaState, i: number): ArrayMetaState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["element_type", 0, "u32", 0], ["typlen", 4, "i16", 0], ["typbyval", 6, "bool", 0], ["typalign", 7, "i8", 0], ["typdelim", 8, "i8", 0], ["typioparam", 12, "u32", 0], ["typiofunc", 16, "u32", 0], ["proc", 24, "obj", 0, () => FmgrInfo]];
}

/** private state needed by array_map (here because caller must provide it) */
export class ArrayMapState extends bare(ArrayMetaState) {
  ret_extra: ArrayMetaState = new ArrayMetaState();
  constructor() { super(); this.element_type = 0; this.typlen$v = 0; this.typlen$p = null; this.typbyval$v = false; this.typbyval$p = null; this.typalign = 0; this.typdelim = 0; this.typioparam$v = 0; this.typioparam$p = null; this.typiofunc$v = 0; this.typiofunc$p = null; this.proc = new FmgrInfo(); }
  $copy(s: any): void { super.$copy(s); this.ret_extra.$set(s.ret_extra); }
  $clear(): void { super.$clear(); this.ret_extra.$zero(); }
  static at(p: ArrayMapState, i: number): ArrayMapState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 144;
  static $layout: Layout = [["ret_extra", 72, "obj", 0, () => ArrayMetaState]];
}
