import { Layout, Ptr, Struct, bare, elemAt, fieldBox } from '../../runtime/c.ts';
import type { List } from '../nodes/pg_list.ts';
import type { pg_ternary } from '../postgres.ts';
import type { LOCKMODE } from '../storage/lockdefs.ts';
import type { Arr } from '../../runtime/c.ts';

/** types supported by reloptions */

export const RELOPT_TYPE_BOOL: number = 0;
export const RELOPT_TYPE_TERNARY: number = 1;
export const RELOPT_TYPE_INT: number = 2;
export const RELOPT_TYPE_REAL: number = 3;
export const RELOPT_TYPE_ENUM: number = 4;
export const RELOPT_TYPE_STRING: number = 5;

/** kinds supported by reloptions */

export const RELOPT_KIND_LOCAL: number = 0;
export const RELOPT_KIND_HEAP: number = 1;
export const RELOPT_KIND_TOAST: number = 2;
export const RELOPT_KIND_BTREE: number = 4;
export const RELOPT_KIND_HASH: number = 8;
export const RELOPT_KIND_GIN: number = 16;
export const RELOPT_KIND_GIST: number = 32;
export const RELOPT_KIND_ATTRIBUTE: number = 64;
export const RELOPT_KIND_TABLESPACE: number = 128;
export const RELOPT_KIND_SPGIST: number = 256;
export const RELOPT_KIND_VIEW: number = 512;
export const RELOPT_KIND_BRIN: number = 1024;
export const RELOPT_KIND_PARTITIONED: number = 2048;
export const RELOPT_KIND_LAST_DEFAULT: number = 2048;
export const RELOPT_KIND_MAX: number = 1073741824;
export type relopt_type = number;
export type relopt_kind = number;
export type validate_string_relopt = (a0: Ptr) => void;
export type fill_string_relopt = (a0: Ptr, a1: any) => number;
export type relopts_validator = (a0: any, a1: relopt_value, a2: number) => void;

/** generic struct to hold shared data */
export class relopt_gen extends Struct {
  name: Ptr = null;
  desc: Ptr = null;
  kinds: number = 0;
  lockmode: LOCKMODE = 0;
  namelen: number = 0;
  type: relopt_type = 0;
  $copy(s: any): void { this.name = s.name; this.desc = s.desc; this.kinds = s.kinds; this.lockmode = s.lockmode; this.namelen = s.namelen; this.type = s.type; }
  $clear(): void { this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  static at(p: relopt_gen, i: number): relopt_gen { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["name", 0, "ptr", 0], ["desc", 8, "ptr", 0], ["kinds", 16, "u32", 0], ["lockmode", 20, "i32", 0], ["namelen", 24, "i32", 0], ["type", 28, "e32", 0]];
}

/** holds a parsed value */
export class relopt_value extends Struct {
  gen: relopt_gen = null;
  isset: boolean = false;
  bool_val$v: boolean = false;
  bool_val$p: Arr<boolean> = null;
  get bool_val(): boolean { const p = this.bool_val$p; return p === null ? this.bool_val$v : p[0]; }
  set bool_val(v: boolean) { const p = this.bool_val$p; if (p === null) this.bool_val$v = v; else p[0] = v; }
  get bool_val$(): Arr<boolean> { return (this.bool_val$p ??= fieldBox(this.bool_val$v, "bool")); }
  ternary_val$v: pg_ternary = 0;
  ternary_val$p: Arr<pg_ternary> = null;
  get ternary_val(): pg_ternary { const p = this.ternary_val$p; return p === null ? this.ternary_val$v : p[0]; }
  set ternary_val(v: pg_ternary) { const p = this.ternary_val$p; if (p === null) this.ternary_val$v = v; else p[0] = v; }
  get ternary_val$(): Arr<pg_ternary> { return (this.ternary_val$p ??= fieldBox(this.ternary_val$v, "e32")); }
  int_val$v: number = 0;
  int_val$p: Arr<number> = null;
  get int_val(): number { const p = this.int_val$p; return p === null ? this.int_val$v : p[0]; }
  set int_val(v: number) { const p = this.int_val$p; if (p === null) this.int_val$v = v; else p[0] = v; }
  get int_val$(): Arr<number> { return (this.int_val$p ??= fieldBox(this.int_val$v, "i32")); }
  real_val$v: number = 0;
  real_val$p: Arr<number> = null;
  get real_val(): number { const p = this.real_val$p; return p === null ? this.real_val$v : p[0]; }
  set real_val(v: number) { const p = this.real_val$p; if (p === null) this.real_val$v = v; else p[0] = v; }
  get real_val$(): Arr<number> { return (this.real_val$p ??= fieldBox(this.real_val$v, "f64")); }
  get enum_val(): number { return this.int_val; }
  set enum_val(v: number) { this.int_val = v; }
  /** allocated separately */
  string_val$v: Ptr = null;
  string_val$p: Arr<Ptr> = null;
  get string_val(): Ptr { const p = this.string_val$p; return p === null ? this.string_val$v : p[0]; }
  set string_val(v: Ptr) { const p = this.string_val$p; if (p === null) this.string_val$v = v; else p[0] = v; }
  get string_val$(): Arr<Ptr> { return (this.string_val$p ??= fieldBox(this.string_val$v, "ptr")); }
  $copy(s: any): void { this.gen = s.gen; this.isset = s.isset; this.bool_val = s.bool_val; this.ternary_val = s.ternary_val; this.int_val = s.int_val; this.real_val = s.real_val; this.string_val = s.string_val; }
  $clear(): void { this.gen = null; this.isset = false; this.bool_val = false; this.ternary_val = 0; this.int_val = 0; this.real_val = 0; this.string_val = null; }
  static at(p: relopt_value, i: number): relopt_value { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["gen", 0, "ptr", 0], ["isset", 8, "bool", 0], ["bool_val", 16, "bool", 0], ["ternary_val", 16, "e32", 0], ["int_val", 16, "i32", 0], ["real_val", 16, "f64", 0], ["string_val", 16, "ptr", 0]];
}

export class relopt_value_u2 extends Struct {
  bool_val$v: boolean = false;
  bool_val$p: Arr<boolean> = null;
  get bool_val(): boolean { const p = this.bool_val$p; return p === null ? this.bool_val$v : p[0]; }
  set bool_val(v: boolean) { const p = this.bool_val$p; if (p === null) this.bool_val$v = v; else p[0] = v; }
  get bool_val$(): Arr<boolean> { return (this.bool_val$p ??= fieldBox(this.bool_val$v, "bool")); }
  ternary_val$v: pg_ternary = 0;
  ternary_val$p: Arr<pg_ternary> = null;
  get ternary_val(): pg_ternary { const p = this.ternary_val$p; return p === null ? this.ternary_val$v : p[0]; }
  set ternary_val(v: pg_ternary) { const p = this.ternary_val$p; if (p === null) this.ternary_val$v = v; else p[0] = v; }
  get ternary_val$(): Arr<pg_ternary> { return (this.ternary_val$p ??= fieldBox(this.ternary_val$v, "e32")); }
  int_val$v: number = 0;
  int_val$p: Arr<number> = null;
  get int_val(): number { const p = this.int_val$p; return p === null ? this.int_val$v : p[0]; }
  set int_val(v: number) { const p = this.int_val$p; if (p === null) this.int_val$v = v; else p[0] = v; }
  get int_val$(): Arr<number> { return (this.int_val$p ??= fieldBox(this.int_val$v, "i32")); }
  real_val$v: number = 0;
  real_val$p: Arr<number> = null;
  get real_val(): number { const p = this.real_val$p; return p === null ? this.real_val$v : p[0]; }
  set real_val(v: number) { const p = this.real_val$p; if (p === null) this.real_val$v = v; else p[0] = v; }
  get real_val$(): Arr<number> { return (this.real_val$p ??= fieldBox(this.real_val$v, "f64")); }
  get enum_val(): number { return this.int_val; }
  set enum_val(v: number) { this.int_val = v; }
  /** allocated separately */
  string_val$v: Ptr = null;
  string_val$p: Arr<Ptr> = null;
  get string_val(): Ptr { const p = this.string_val$p; return p === null ? this.string_val$v : p[0]; }
  set string_val(v: Ptr) { const p = this.string_val$p; if (p === null) this.string_val$v = v; else p[0] = v; }
  get string_val$(): Arr<Ptr> { return (this.string_val$p ??= fieldBox(this.string_val$v, "ptr")); }
  $copy(s: any): void { this.bool_val = s.bool_val; this.ternary_val = s.ternary_val; this.int_val = s.int_val; this.real_val = s.real_val; this.string_val = s.string_val; }
  $clear(): void { this.bool_val = false; this.ternary_val = 0; this.int_val = 0; this.real_val = 0; this.string_val = null; }
  static at(p: relopt_value_u2, i: number): relopt_value_u2 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["bool_val", 0, "bool", 0], ["ternary_val", 0, "e32", 0], ["int_val", 0, "i32", 0], ["real_val", 0, "f64", 0], ["string_val", 0, "ptr", 0]];
}

/** reloptions records for specific variable types */
export class relopt_bool extends bare(relopt_gen) {
  default_val: boolean = false;
  constructor() { super(); this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.default_val = s.default_val; }
  $clear(): void { super.$clear(); this.default_val = false; }
  static at(p: relopt_bool, i: number): relopt_bool { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["default_val", 32, "bool", 0]];
}

export class relopt_ternary extends bare(relopt_gen) {
  constructor() { super(); this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: relopt_ternary, i: number): relopt_ternary { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [];
}

export class relopt_int extends bare(relopt_gen) {
  default_val: number = 0;
  min: number = 0;
  max: number = 0;
  constructor() { super(); this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.default_val = s.default_val; this.min = s.min; this.max = s.max; }
  $clear(): void { super.$clear(); this.default_val = 0; this.min = 0; this.max = 0; }
  static at(p: relopt_int, i: number): relopt_int { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["default_val", 32, "i32", 0], ["min", 36, "i32", 0], ["max", 40, "i32", 0]];
}

export class relopt_real extends bare(relopt_gen) {
  default_val: number = 0;
  min: number = 0;
  max: number = 0;
  constructor() { super(); this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.default_val = s.default_val; this.min = s.min; this.max = s.max; }
  $clear(): void { super.$clear(); this.default_val = 0; this.min = 0; this.max = 0; }
  static at(p: relopt_real, i: number): relopt_real { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["default_val", 32, "f64", 0], ["min", 40, "f64", 0], ["max", 48, "f64", 0]];
}

/**
 * relopt_enum_elt_def -- One member of the array of acceptable values
 * of an enum reloption.
 */
export class relopt_enum_elt_def extends Struct {
  string_val: Ptr = null;
  symbol_val: number = 0;
  $copy(s: any): void { this.string_val = s.string_val; this.symbol_val = s.symbol_val; }
  $clear(): void { this.string_val = null; this.symbol_val = 0; }
  static at(p: relopt_enum_elt_def, i: number): relopt_enum_elt_def { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["string_val", 0, "ptr", 0], ["symbol_val", 8, "i32", 0]];
}

export class relopt_enum extends bare(relopt_gen) {
  members: relopt_enum_elt_def = null;
  default_val: number = 0;
  detailmsg: Ptr = null;
  constructor() { super(); this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.members = s.members; this.default_val = s.default_val; this.detailmsg = s.detailmsg; }
  $clear(): void { super.$clear(); this.members = null; this.default_val = 0; this.detailmsg = null; }
  static at(p: relopt_enum, i: number): relopt_enum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["members", 32, "ptr", 0], ["default_val", 40, "i32", 0], ["detailmsg", 48, "ptr", 0]];
}

export class relopt_string extends bare(relopt_gen) {
  default_len: number = 0;
  default_isnull: boolean = false;
  validate_cb: validate_string_relopt = null;
  fill_cb: fill_string_relopt = null;
  default_val: Ptr = null;
  constructor() { super(); this.name = null; this.desc = null; this.kinds = 0; this.lockmode = 0; this.namelen = 0; this.type = 0; }
  $copy(s: any): void { super.$copy(s); this.default_len = s.default_len; this.default_isnull = s.default_isnull; this.validate_cb = s.validate_cb; this.fill_cb = s.fill_cb; this.default_val = s.default_val; }
  $clear(): void { super.$clear(); this.default_len = 0; this.default_isnull = false; this.validate_cb = null; this.fill_cb = null; this.default_val = null; }
  static at(p: relopt_string, i: number): relopt_string { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["default_len", 32, "i32", 0], ["default_isnull", 36, "bool", 0], ["validate_cb", 40, "ptr", 0], ["fill_cb", 48, "ptr", 0], ["default_val", 56, "ptr", 0]];
}

/** This is the table datatype for build_reloptions() */
export class relopt_parse_elt extends Struct {
  /** option's name */
  optname: Ptr = null;
  /** option's datatype */
  opttype: relopt_type = 0;
  /** offset of field in result struct */
  offset: number = 0;
  $copy(s: any): void { this.optname = s.optname; this.opttype = s.opttype; this.offset = s.offset; }
  $clear(): void { this.optname = null; this.opttype = 0; this.offset = 0; }
  static at(p: relopt_parse_elt, i: number): relopt_parse_elt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["optname", 0, "ptr", 0], ["opttype", 8, "e32", 0], ["offset", 12, "i32", 0]];
}

/** Local reloption definition */
export class local_relopt extends Struct {
  /** option definition */
  option: relopt_gen = null;
  /** offset of parsed value in bytea structure */
  offset: number = 0;
  $copy(s: any): void { this.option = s.option; this.offset = s.offset; }
  $clear(): void { this.option = null; this.offset = 0; }
  static at(p: local_relopt, i: number): local_relopt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["option", 0, "ptr", 0], ["offset", 8, "i32", 0]];
}

/** Structure to hold local reloption data for build_local_reloptions() */
export class local_relopts extends Struct {
  /** list of local_relopt definitions */
  options: List = null;
  /** list of relopts_validator callbacks */
  validators: List = null;
  /** size of parsed bytea structure */
  relopt_struct_size: number = 0;
  $copy(s: any): void { this.options = s.options; this.validators = s.validators; this.relopt_struct_size = s.relopt_struct_size; }
  $clear(): void { this.options = null; this.validators = null; this.relopt_struct_size = 0; }
  static at(p: local_relopts, i: number): local_relopts { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["options", 0, "ptr", 0], ["validators", 8, "ptr", 0], ["relopt_struct_size", 16, "un64", 0]];
}
