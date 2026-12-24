import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import { TupleWriter } from '../../runtime/writer.ts';
import type { AttrNumber } from './attnum.ts';
import type { AttrMissing } from './tupdesc_details.ts';
import type { Oid } from '../postgres_ext.ts';
import type { Arr } from '../../runtime/c.ts';

export const ATTNULLABLE_UNRESTRICTED = 102;
export const ATTNULLABLE_VALID = 118;
export const ATTNULLABLE_UNKNOWN = 117;
export const ATTNULLABLE_INVALID = 105;

export class AttrDefault extends Struct {
  adnum: AttrNumber = 0;
  /** nodeToString representation of expr */
  adbin: Ptr = null;
  $copy(s: any): void { this.adnum = s.adnum; this.adbin = s.adbin; }
  $clear(): void { this.adnum = 0; this.adbin = null; }
  static at(p: AttrDefault, i: number): AttrDefault { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["adnum", 0, "i16", 0], ["adbin", 8, "ptr", 0]];
}

export class ConstrCheck extends Struct {
  ccname: Ptr = null;
  /** nodeToString representation of expr */
  ccbin: Ptr = null;
  ccenforced: boolean = false;
  ccvalid: boolean = false;
  /** this is a non-inheritable constraint */
  ccnoinherit: boolean = false;
  $copy(s: any): void { this.ccname = s.ccname; this.ccbin = s.ccbin; this.ccenforced = s.ccenforced; this.ccvalid = s.ccvalid; this.ccnoinherit = s.ccnoinherit; }
  $clear(): void { this.ccname = null; this.ccbin = null; this.ccenforced = false; this.ccvalid = false; this.ccnoinherit = false; }
  static at(p: ConstrCheck, i: number): ConstrCheck { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["ccname", 0, "ptr", 0], ["ccbin", 8, "ptr", 0], ["ccenforced", 16, "bool", 0], ["ccvalid", 17, "bool", 0], ["ccnoinherit", 18, "bool", 0]];
}

/** This structure contains constraints of a tuple */
export class TupleConstr extends Struct {
  /** array */
  defval: AttrDefault = null;
  /** array */
  check: ConstrCheck = null;
  /** missing attributes values, NULL if none */
  missing: AttrMissing = null;
  num_defval: number = 0;
  num_check: number = 0;
  /** any not-null, including not valid ones */
  has_not_null: boolean = false;
  has_generated_stored: boolean = false;
  has_generated_virtual: boolean = false;
  $copy(s: any): void { this.defval = s.defval; this.check = s.check; this.missing = s.missing; this.num_defval = s.num_defval; this.num_check = s.num_check; this.has_not_null = s.has_not_null; this.has_generated_stored = s.has_generated_stored; this.has_generated_virtual = s.has_generated_virtual; }
  $clear(): void { this.defval = null; this.check = null; this.missing = null; this.num_defval = 0; this.num_check = 0; this.has_not_null = false; this.has_generated_stored = false; this.has_generated_virtual = false; }
  static at(p: TupleConstr, i: number): TupleConstr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["defval", 0, "ptr", 0], ["check", 8, "ptr", 0], ["missing", 16, "ptr", 0], ["num_defval", 24, "u16", 0], ["num_check", 26, "u16", 0], ["has_not_null", 28, "bool", 0], ["has_generated_stored", 29, "bool", 0], ["has_generated_virtual", 30, "bool", 0]];
}

/**
 * CompactAttribute
 *   Cut-down version of FormData_pg_attribute for faster access for tasks
 *   such as tuple deformation.  The fields of this struct are populated
 *   using the populate_compact_attribute() function, which must be called
 *   directly after the FormData_pg_attribute struct is populated or
 *   altered in any way.
 *
 * Currently, this struct is 8 bytes.  Any code changes which enlarge this
 * struct should be considered very carefully.
 *
 * Code which must access a TupleDesc's attribute data should always make use
 * the fields of this struct when required fields are available here.  It's
 * more efficient to access the memory in CompactAttribute due to it being a
 * more compact representation of FormData_pg_attribute and also because
 * accessing the FormData_pg_attribute requires an additional calculations to
 * obtain the base address of the array within the TupleDesc.
 */
export class CompactAttribute extends Struct {
  /** fixed offset into tuple, if known, or -1 */
  attcacheoff: number = 0;
  attlen: number = 0;
  /** as FormData_pg_attribute.attbyval */
  attbyval: boolean = false;
  /** alignment requirement in bytes */
  attalignby: number = 0;
  attispackable: boolean = false;
  /** as FormData_pg_attribute.atthasmissing */
  atthasmissing: boolean = false;
  /** as FormData_pg_attribute.attisdropped */
  attisdropped: boolean = false;
  /** FormData_pg_attribute.attgenerated != '\0' */
  attgenerated: boolean = false;
  /** status of not-null constraint, see below */
  attnullability: number = 0;
  $copy(s: any): void { this.attcacheoff = s.attcacheoff; this.attlen = s.attlen; this.attbyval = s.attbyval; this.attalignby = s.attalignby; this.attispackable = s.attispackable; this.atthasmissing = s.atthasmissing; this.attisdropped = s.attisdropped; this.attgenerated = s.attgenerated; this.attnullability = s.attnullability; }
  $clear(): void { this.attcacheoff = 0; this.attlen = 0; this.attbyval = false; this.attalignby = 0; this.attispackable = false; this.atthasmissing = false; this.attisdropped = false; this.attgenerated = false; this.attnullability = 0; }
  static at(p: CompactAttribute, i: number): CompactAttribute { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["attcacheoff", 0, "i16", 0], ["attlen", 2, "i16", 0], ["attbyval", 4, "bool", 0], ["attalignby", 5, "u8", 0], ["attispackable", 6, "bool", 0], ["atthasmissing", 6.125, "bool", 0], ["attisdropped", 6.25, "bool", 0], ["attgenerated", 6.375, "bool", 0], ["attnullability", 7, "i8", 0]];
}

/**
 * This struct is passed around within the backend to describe the structure
 * of tuples.  For tuples coming from on-disk relations, the information is
 * collected from the pg_attribute, pg_attrdef, and pg_constraint catalogs.
 * Transient row types (such as the result of a join query) have anonymous
 * TupleDesc structs that generally omit any constraint info; therefore the
 * structure is designed to let the constraints be omitted efficiently.
 *
 * Note that only user attributes, not system attributes, are mentioned in
 * TupleDesc.
 *
 * If the tupdesc is known to correspond to a named rowtype (such as a table's
 * rowtype) then tdtypeid identifies that type and tdtypmod is -1.  Otherwise
 * tdtypeid is RECORDOID, and tdtypmod can be either -1 for a fully anonymous
 * row type, or a value >= 0 to allow the rowtype to be looked up in the
 * typcache.c type cache.
 *
 * Note that tdtypeid is never the OID of a domain over composite, even if
 * we are dealing with values that are known (at some higher level) to be of
 * a domain-over-composite type.  This is because tdtypeid/tdtypmod need to
 * match up with the type labeling of composite Datums, and those are never
 * explicitly marked as being of a domain type, either.
 *
 * Tuple descriptors that live in caches (relcache or typcache, at present)
 * are reference-counted: they can be deleted when their reference count goes
 * to zero.  Tuple descriptors created by the executor need no reference
 * counting, however: they are simply created in the appropriate memory
 * context and go away when the context is freed.  We set the tdrefcount
 * field of such a descriptor to -1, while reference-counted descriptors
 * always have tdrefcount >= 0.
 *
 * Beyond the compact_attrs variable length array, the TupleDesc stores an
 * array of FormData_pg_attribute.  The TupleDescAttr() function, as defined
 * below, takes care of calculating the address of the elements of the
 * FormData_pg_attribute array.
 *
 * The array of CompactAttribute is effectively an abbreviated version of the
 * array of FormData_pg_attribute.  Because CompactAttribute is significantly
 * smaller than FormData_pg_attribute, code, especially performance-critical
 * code, should prioritize using the fields from the CompactAttribute over the
 * equivalent fields in FormData_pg_attribute.
 *
 * Any code making changes manually to and fields in the FormData_pg_attribute
 * array must subsequently call populate_compact_attribute() to flush the
 * changes out to the corresponding 'compact_attrs' element.
 *
 * firstNonCachedOffsetAttr stores the index into the compact_attrs array for
 * the first attribute that we don't have a known attcacheoff for.
 *
 * firstNonGuaranteedAttr stores the index to into the compact_attrs array for
 * the first attribute that is either NULLable, missing, or !attbyval.  This
 * can be used in locations as a guarantee that attributes before this will
 * always exist in tuples.  The !attbyval part isn't required for this, but
 * including this allows various tuple deforming routines to forego any checks
 * for !attbyval.
 *
 * Once a TupleDesc has been populated, before it is used for any purpose,
 * TupleDescFinalize() must be called on it.
 */
export class TupleDescData extends Struct {
  /** number of attributes in the tuple */
  natts: number = 0;
  /** composite type ID for tuple type */
  tdtypeid: Oid = 0;
  /** typmod for tuple type */
  tdtypmod$v: number = 0;
  tdtypmod$p: Arr<number> = null;
  get tdtypmod(): number { const p = this.tdtypmod$p; return p === null ? this.tdtypmod$v : p[0]; }
  set tdtypmod(v: number) { const p = this.tdtypmod$p; if (p === null) this.tdtypmod$v = v; else p[0] = v; }
  get tdtypmod$(): Arr<number> { return (this.tdtypmod$p ??= fieldBox(this.tdtypmod$v, "i32")); }
  /** reference count, or -1 if not counting */
  tdrefcount: number = 0;
  firstNonCachedOffsetAttr: number = 0;
  firstNonGuaranteedAttr: number = 0;
  /** constraints, or NULL if none */
  constr: TupleConstr = null;
  compact_attrs: CompactAttribute[] = null;
  /** How many tuples were made with it, and what makes them when there are many. */
  forms: number = 0;
  writer$: TupleWriter = null;
  $copy(s: any): void { this.natts = s.natts; this.tdtypeid = s.tdtypeid; this.tdtypmod = s.tdtypmod; this.tdrefcount = s.tdrefcount; this.firstNonCachedOffsetAttr = s.firstNonCachedOffsetAttr; this.firstNonGuaranteedAttr = s.firstNonGuaranteedAttr; this.constr = s.constr; }
  $clear(): void { this.natts = 0; this.tdtypeid = 0; this.tdtypmod = 0; this.tdrefcount = 0; this.firstNonCachedOffsetAttr = 0; this.firstNonGuaranteedAttr = 0; this.constr = null; }
  static at(p: TupleDescData, i: number): TupleDescData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["natts", 0, "i32", 0], ["tdtypeid", 4, "u32", 0], ["tdtypmod", 8, "i32", 0], ["tdrefcount", 12, "i32", 0], ["firstNonCachedOffsetAttr", 16, "i32", 0], ["firstNonGuaranteedAttr", 20, "i32", 0], ["constr", 24, "ptr", 0], ["compact_attrs", 32, "obj[]", -1, () => CompactAttribute]];
}
