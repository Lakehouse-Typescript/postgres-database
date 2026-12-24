import { ExpandedObjectHeader } from './expandeddatum.ts';
import { MemoryContextCallback } from './palloc.ts';
import { Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox, newBytes } from '../../runtime/c.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Oid } from '../postgres_ext.ts';

export const ER_FLAG_DVALUES_VALID = 4;
export const ER_FLAG_IS_DOMAIN = 64;
export const ER_MAGIC = 1384727874;
export const ER_FLAG_TUPDESC_ALLOCED = 32;
export const ER_FLAGS_NON_DATA = 224;
export const ER_FLAG_FVALUE_ALLOCED = 2;
export const ER_FLAG_FVALUE_VALID = 1;
export const ER_FLAG_HAVE_EXTERNAL = 16;
export const ER_FLAG_DVALUES_ALLOCED = 8;
export const ER_FLAG_IS_DUMMY = 128;

export class ExpandedRecordHeader extends bare(ExpandedObjectHeader) {
  er_magic: number = 0;
  flags: number = 0;
  er_decltypeid: Oid = 0;
  /** type OID of the composite type */
  er_typeid: Oid = 0;
  /** typmod of the composite type */
  er_typmod: number = 0;
  er_tupdesc: TupleDescData = null;
  er_tupdesc_id: bigint = 0n;
  /** array of Datums */
  dvalues: Arr<Datum> = null;
  /** array of is-null flags for Datums */
  dnulls: Arr<boolean> = null;
  /** length of above arrays */
  nfields: number = 0;
  flat_size: number = 0;
  /** data len within flat_size */
  data_len: number = 0;
  /** header offset */
  hoff: number = 0;
  /** null bitmap needed? */
  hasnull: boolean = false;
  /** might or might not be private storage */
  fvalue: HeapTupleData = null;
  /** start of its data area */
  fstartptr: Ptr = null;
  /** end+1 of its data area */
  fendptr: Ptr = null;
  /** short-term memory context */
  er_short_term_cxt: MemoryContextData = null;
  /** dummy record header */
  er_dummy_header: ExpandedRecordHeader = null;
  /** cache space for domain_check() */
  er_domaininfo$v: any = null;
  er_domaininfo$p: Arr<any> = null;
  get er_domaininfo(): any { const p = this.er_domaininfo$p; return p === null ? this.er_domaininfo$v : p[0]; }
  set er_domaininfo(v: any) { const p = this.er_domaininfo$p; if (p === null) this.er_domaininfo$v = v; else p[0] = v; }
  get er_domaininfo$(): Arr<any> { return (this.er_domaininfo$p ??= fieldBox(this.er_domaininfo$v, "ptr")); }
  er_mcb: MemoryContextCallback = new MemoryContextCallback();
  constructor() { super(); this.vl_len_ = 0; this.eoh_methods = null; this.eoh_context = null; this.eoh_rw_ptr = newBytes(10); this.eoh_ro_ptr = newBytes(10); }
  $copy(s: any): void { super.$copy(s); this.er_magic = s.er_magic; this.flags = s.flags; this.er_decltypeid = s.er_decltypeid; this.er_typeid = s.er_typeid; this.er_typmod = s.er_typmod; this.er_tupdesc = s.er_tupdesc; this.er_tupdesc_id = s.er_tupdesc_id; this.dvalues = s.dvalues; this.dnulls = s.dnulls; this.nfields = s.nfields; this.flat_size = s.flat_size; this.data_len = s.data_len; this.hoff = s.hoff; this.hasnull = s.hasnull; this.fvalue = s.fvalue; this.fstartptr = s.fstartptr; this.fendptr = s.fendptr; this.er_short_term_cxt = s.er_short_term_cxt; this.er_dummy_header = s.er_dummy_header; this.er_domaininfo = s.er_domaininfo; this.er_mcb.$set(s.er_mcb); }
  $clear(): void { super.$clear(); this.er_magic = 0; this.flags = 0; this.er_decltypeid = 0; this.er_typeid = 0; this.er_typmod = 0; this.er_tupdesc = null; this.er_tupdesc_id = 0n; this.dvalues = null; this.dnulls = null; this.nfields = 0; this.flat_size = 0; this.data_len = 0; this.hoff = 0; this.hasnull = false; this.fvalue = null; this.fstartptr = null; this.fendptr = null; this.er_short_term_cxt = null; this.er_dummy_header = null; this.er_domaininfo = null; this.er_mcb.$zero(); }
  static at(p: ExpandedRecordHeader, i: number): ExpandedRecordHeader { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 208;
  static $layout: Layout = [["er_magic", 48, "i32", 0], ["flags", 52, "i32", 0], ["er_decltypeid", 56, "u32", 0], ["er_typeid", 60, "u32", 0], ["er_typmod", 64, "i32", 0], ["er_tupdesc", 72, "ptr", 0], ["er_tupdesc_id", 80, "u64", 0], ["dvalues", 88, "ptr", 0], ["dnulls", 96, "ptr", 0], ["nfields", 104, "i32", 0], ["flat_size", 112, "un64", 0], ["data_len", 120, "un64", 0], ["hoff", 128, "i32", 0], ["hasnull", 132, "bool", 0], ["fvalue", 136, "ptr", 0], ["fstartptr", 144, "ptr", 0], ["fendptr", 152, "ptr", 0], ["er_short_term_cxt", 160, "ptr", 0], ["er_dummy_header", 168, "ptr", 0], ["er_domaininfo", 176, "ptr", 0], ["er_mcb", 184, "obj", 0, () => MemoryContextCallback]];
}

/** information returned by expanded_record_lookup_field() */
export class ExpandedRecordFieldInfo extends Struct {
  /** field's attr number in record */
  fnumber: number = 0;
  /** field's type/typmod info */
  ftypeid: Oid = 0;
  ftypmod: number = 0;
  /** field's collation if any */
  fcollation: Oid = 0;
  $copy(s: any): void { this.fnumber = s.fnumber; this.ftypeid = s.ftypeid; this.ftypmod = s.ftypmod; this.fcollation = s.fcollation; }
  $clear(): void { this.fnumber = 0; this.ftypeid = 0; this.ftypmod = 0; this.fcollation = 0; }
  static at(p: ExpandedRecordFieldInfo, i: number): ExpandedRecordFieldInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["fnumber", 0, "i32", 0], ["ftypeid", 4, "u32", 0], ["ftypmod", 8, "i32", 0], ["fcollation", 12, "u32", 0]];
}
