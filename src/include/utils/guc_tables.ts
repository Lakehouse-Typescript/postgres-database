import { dlist_node, slist_node } from '../lib/ilist.ts';
import { Arr, Layout, Ptr, Struct, elemAt, fieldBox, owned } from '../../runtime/c.ts';
import type { Oid } from '../postgres_ext.ts';
import type { GucBoolAssignHook, GucBoolCheckHook, GucContext, GucEnumAssignHook, GucEnumCheckHook, GucIntAssignHook, GucIntCheckHook, GucRealAssignHook, GucRealCheckHook, GucShowHook, GucSource, GucStringAssignHook, GucStringCheckHook, config_enum_entry } from './guc.ts';

export const GUC_IS_IN_FILE = 1;
export const GUC_PENDING_RESTART = 2;
export const GUC_NEEDS_REPORT = 4;

/**
 * Groupings to help organize all the run-time options for display.
 * Be sure this agrees with the way the options are categorized in config.sgml!
 */

export type config_group = number;
export const UNGROUPED: number = 0;
export const FILE_LOCATIONS: number = 1;
export const CONN_AUTH_SETTINGS: number = 2;
export const CONN_AUTH_TCP: number = 3;
export const CONN_AUTH_AUTH: number = 4;
export const CONN_AUTH_SSL: number = 5;
export const RESOURCES_TIME: number = 6;
export const RESOURCES_MEM: number = 7;
export const RESOURCES_DISK: number = 8;
export const RESOURCES_KERNEL: number = 9;
export const RESOURCES_BGWRITER: number = 10;
export const RESOURCES_IO: number = 11;
export const RESOURCES_WORKER_PROCESSES: number = 12;
export const WAL_SETTINGS: number = 13;
export const WAL_CHECKPOINTS: number = 14;
export const WAL_ARCHIVING: number = 15;
export const WAL_RECOVERY: number = 16;
export const WAL_ARCHIVE_RECOVERY: number = 17;
export const WAL_RECOVERY_TARGET: number = 18;
export const WAL_SUMMARIZATION: number = 19;
export const REPLICATION_SENDING: number = 20;
export const REPLICATION_PRIMARY: number = 21;
export const REPLICATION_STANDBY: number = 22;
export const REPLICATION_SUBSCRIBERS: number = 23;
export const QUERY_TUNING_METHOD: number = 24;
export const QUERY_TUNING_COST: number = 25;
export const QUERY_TUNING_GEQO: number = 26;
export const QUERY_TUNING_OTHER: number = 27;
export const LOGGING_WHERE: number = 28;
export const LOGGING_WHEN: number = 29;
export const LOGGING_WHAT: number = 30;
export const PROCESS_TITLE: number = 31;
export const STATS_MONITORING: number = 32;
export const STATS_CUMULATIVE: number = 33;
export const VACUUM_AUTOVACUUM: number = 34;
export const VACUUM_COST_DELAY: number = 35;
export const VACUUM_DEFAULT: number = 36;
export const VACUUM_FREEZING: number = 37;
export const CLIENT_CONN_STATEMENT: number = 38;
export const CLIENT_CONN_LOCALE: number = 39;
export const CLIENT_CONN_PRELOAD: number = 40;
export const CLIENT_CONN_OTHER: number = 41;
export const LOCK_MANAGEMENT: number = 42;
export const COMPAT_OPTIONS_PREVIOUS: number = 43;
export const COMPAT_OPTIONS_OTHER: number = 44;
export const ERROR_HANDLING_OPTIONS: number = 45;
export const PRESET_OPTIONS: number = 46;
export const CUSTOM_OPTIONS: number = 47;
export const DEVELOPER_OPTIONS: number = 48;

/** GUC supports these types of variables: */

export type config_type = number;
export const PGC_BOOL: number = 0;
export const PGC_INT: number = 1;
export const PGC_REAL: number = 2;
export const PGC_STRING: number = 3;
export const PGC_ENUM: number = 4;

/**
 * Stack entry for saving the state a variable had prior to an uncommitted
 * transactional change
 */

export const GUC_SAVE: number = 0;
export const GUC_SET: number = 1;
export const GUC_LOCAL: number = 2;
export const GUC_SET_LOCAL: number = 3;
export type GucStackState = number;

export class config_var_val extends Struct {
  boolval$v: boolean = false;
  boolval$p: Arr<boolean> = null;
  get boolval(): boolean { const p = this.boolval$p; return p === null ? this.boolval$v : p[0]; }
  set boolval(v: boolean) { const p = this.boolval$p; if (p === null) this.boolval$v = v; else p[0] = v; }
  get boolval$(): Arr<boolean> { return (this.boolval$p ??= fieldBox(this.boolval$v, "bool")); }
  intval$v: number = 0;
  intval$p: Arr<number> = null;
  get intval(): number { const p = this.intval$p; return p === null ? this.intval$v : p[0]; }
  set intval(v: number) { const p = this.intval$p; if (p === null) this.intval$v = v; else p[0] = v; }
  get intval$(): Arr<number> { return (this.intval$p ??= fieldBox(this.intval$v, "i32")); }
  realval$v: number = 0;
  realval$p: Arr<number> = null;
  get realval(): number { const p = this.realval$p; return p === null ? this.realval$v : p[0]; }
  set realval(v: number) { const p = this.realval$p; if (p === null) this.realval$v = v; else p[0] = v; }
  get realval$(): Arr<number> { return (this.realval$p ??= fieldBox(this.realval$v, "f64")); }
  stringval$v: Ptr = null;
  stringval$p: Arr<Ptr> = null;
  get stringval(): Ptr { const p = this.stringval$p; return p === null ? this.stringval$v : p[0]; }
  set stringval(v: Ptr) { const p = this.stringval$p; if (p === null) this.stringval$v = v; else p[0] = v; }
  get stringval$(): Arr<Ptr> { return (this.stringval$p ??= fieldBox(this.stringval$v, "ptr")); }
  get enumval$(): any { return this.intval$; }
  get enumval(): number { return this.intval; }
  set enumval(v: number) { this.intval = v; }
  $copy(s: any): void { this.boolval = s.boolval; this.intval = s.intval; this.realval = s.realval; this.stringval = s.stringval; }
  $clear(): void { this.boolval = false; this.intval = 0; this.realval = 0; this.stringval = null; }
  static at(p: config_var_val, i: number): config_var_val { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["boolval", 0, "bool", 0], ["intval", 0, "i32", 0], ["realval", 0, "f64", 0], ["stringval", 0, "ptr", 0]];
}

/**
 * The actual value of a GUC variable can include a malloc'd opaque struct
 * "extra", which is created by its check_hook and used by its assign_hook.
 */
export class config_var_value extends Struct {
  val: config_var_val = new config_var_val();
  extra$v: any = null;
  extra$p: Arr<any> = null;
  get extra(): any { const p = this.extra$p; return p === null ? this.extra$v : p[0]; }
  set extra(v: any) { const p = this.extra$p; if (p === null) this.extra$v = v; else p[0] = v; }
  get extra$(): Arr<any> { return (this.extra$p ??= fieldBox(this.extra$v, "ptr")); }
  $copy(s: any): void { this.val.$set(s.val); this.extra = s.extra; }
  $clear(): void { this.val.$zero(); this.extra = null; }
  static at(p: config_var_value, i: number): config_var_value { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["val", 0, "obj", 0, () => config_var_val], ["extra", 8, "ptr", 0]];
}

export class GucStack extends Struct {
  /** previous stack item, if any */
  prev: GucStack = null;
  /** nesting depth at which we made entry */
  nest_level: number = 0;
  /** see enum above */
  state: GucStackState = 0;
  /** source of the prior value */
  source: GucSource = 0;
  /** context that set the prior value */
  scontext: GucContext = 0;
  /** context that set the masked value */
  masked_scontext: GucContext = 0;
  /** role that set the prior value */
  srole: Oid = 0;
  /** role that set the masked value */
  masked_srole: Oid = 0;
  /** previous value of variable */
  prior: config_var_value = new config_var_value();
  /** SET value in a GUC_SET_LOCAL entry */
  masked: config_var_value = new config_var_value();
  $copy(s: any): void { this.prev = s.prev; this.nest_level = s.nest_level; this.state = s.state; this.source = s.source; this.scontext = s.scontext; this.masked_scontext = s.masked_scontext; this.srole = s.srole; this.masked_srole = s.masked_srole; this.prior.$set(s.prior); this.masked.$set(s.masked); }
  $clear(): void { this.prev = null; this.nest_level = 0; this.state = 0; this.source = 0; this.scontext = 0; this.masked_scontext = 0; this.srole = 0; this.masked_srole = 0; this.prior.$zero(); this.masked.$zero(); }
  static at(p: GucStack, i: number): GucStack { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["prev", 0, "ptr", 0], ["nest_level", 8, "i32", 0], ["state", 12, "e32", 0], ["source", 16, "e32", 0], ["scontext", 20, "e32", 0], ["masked_scontext", 24, "e32", 0], ["srole", 28, "u32", 0], ["masked_srole", 32, "u32", 0], ["prior", 40, "obj", 0, () => config_var_value], ["masked", 56, "obj", 0, () => config_var_value]];
}

export class config_bool extends Struct {
  variable: Arr<boolean> = null;
  boot_val: boolean = false;
  check_hook: GucBoolCheckHook = null;
  assign_hook: GucBoolAssignHook = null;
  show_hook: GucShowHook = null;
  reset_val: boolean = false;
  $copy(s: any): void { this.variable = s.variable; this.boot_val = s.boot_val; this.check_hook = s.check_hook; this.assign_hook = s.assign_hook; this.show_hook = s.show_hook; this.reset_val = s.reset_val; }
  $clear(): void { this.variable = null; this.boot_val = false; this.check_hook = null; this.assign_hook = null; this.show_hook = null; this.reset_val = false; }
  static at(p: config_bool, i: number): config_bool { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["variable", 0, "ptr", 0], ["boot_val", 8, "bool", 0], ["check_hook", 16, "ptr", 0], ["assign_hook", 24, "ptr", 0], ["show_hook", 32, "ptr", 0], ["reset_val", 40, "bool", 0]];
}

export class config_int extends Struct {
  variable: Arr<number> = null;
  boot_val: number = 0;
  min: number = 0;
  max: number = 0;
  check_hook: GucIntCheckHook = null;
  assign_hook: GucIntAssignHook = null;
  show_hook: GucShowHook = null;
  reset_val: number = 0;
  $copy(s: any): void { this.variable = s.variable; this.boot_val = s.boot_val; this.min = s.min; this.max = s.max; this.check_hook = s.check_hook; this.assign_hook = s.assign_hook; this.show_hook = s.show_hook; this.reset_val = s.reset_val; }
  $clear(): void { this.variable = null; this.boot_val = 0; this.min = 0; this.max = 0; this.check_hook = null; this.assign_hook = null; this.show_hook = null; this.reset_val = 0; }
  static at(p: config_int, i: number): config_int { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["variable", 0, "ptr", 0], ["boot_val", 8, "i32", 0], ["min", 12, "i32", 0], ["max", 16, "i32", 0], ["check_hook", 24, "ptr", 0], ["assign_hook", 32, "ptr", 0], ["show_hook", 40, "ptr", 0], ["reset_val", 48, "i32", 0]];
}

export class config_real extends Struct {
  variable: Arr<number> = null;
  boot_val: number = 0;
  min: number = 0;
  max: number = 0;
  check_hook: GucRealCheckHook = null;
  assign_hook: GucRealAssignHook = null;
  show_hook: GucShowHook = null;
  reset_val: number = 0;
  $copy(s: any): void { this.variable = s.variable; this.boot_val = s.boot_val; this.min = s.min; this.max = s.max; this.check_hook = s.check_hook; this.assign_hook = s.assign_hook; this.show_hook = s.show_hook; this.reset_val = s.reset_val; }
  $clear(): void { this.variable = null; this.boot_val = 0; this.min = 0; this.max = 0; this.check_hook = null; this.assign_hook = null; this.show_hook = null; this.reset_val = 0; }
  static at(p: config_real, i: number): config_real { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["variable", 0, "ptr", 0], ["boot_val", 8, "f64", 0], ["min", 16, "f64", 0], ["max", 24, "f64", 0], ["check_hook", 32, "ptr", 0], ["assign_hook", 40, "ptr", 0], ["show_hook", 48, "ptr", 0], ["reset_val", 56, "f64", 0]];
}

/**
 * A note about string GUCs: the boot_val is allowed to be NULL, which leads
 * to the reset_val and the actual variable value (*variable) also being NULL.
 * However, there is no way to set a NULL value subsequently using
 * set_config_option or any other GUC API.  Also, GUC APIs such as SHOW will
 * display a NULL value as an empty string.  Callers that choose to use a NULL
 * boot_val should overwrite the setting later in startup, or else be careful
 * that NULL doesn't have semantics that are visibly different from an empty
 * string.
 */
export class config_string extends Struct {
  variable: Arr<Ptr> = null;
  boot_val: Ptr = null;
  check_hook: GucStringCheckHook = null;
  assign_hook: GucStringAssignHook = null;
  show_hook: GucShowHook = null;
  reset_val$v: Ptr = null;
  reset_val$p: Arr<Ptr> = null;
  get reset_val(): Ptr { const p = this.reset_val$p; return p === null ? this.reset_val$v : p[0]; }
  set reset_val(v: Ptr) { const p = this.reset_val$p; if (p === null) this.reset_val$v = v; else p[0] = v; }
  get reset_val$(): Arr<Ptr> { return (this.reset_val$p ??= fieldBox(this.reset_val$v, "ptr")); }
  $copy(s: any): void { this.variable = s.variable; this.boot_val = s.boot_val; this.check_hook = s.check_hook; this.assign_hook = s.assign_hook; this.show_hook = s.show_hook; this.reset_val = s.reset_val; }
  $clear(): void { this.variable = null; this.boot_val = null; this.check_hook = null; this.assign_hook = null; this.show_hook = null; this.reset_val = null; }
  static at(p: config_string, i: number): config_string { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["variable", 0, "ptr", 0], ["boot_val", 8, "ptr", 0], ["check_hook", 16, "ptr", 0], ["assign_hook", 24, "ptr", 0], ["show_hook", 32, "ptr", 0], ["reset_val", 40, "ptr", 0]];
}

export class config_enum extends Struct {
  variable: Arr<number> = null;
  boot_val: number = 0;
  options: config_enum_entry = null;
  check_hook: GucEnumCheckHook = null;
  assign_hook: GucEnumAssignHook = null;
  show_hook: GucShowHook = null;
  reset_val: number = 0;
  $copy(s: any): void { this.variable = s.variable; this.boot_val = s.boot_val; this.options = s.options; this.check_hook = s.check_hook; this.assign_hook = s.assign_hook; this.show_hook = s.show_hook; this.reset_val = s.reset_val; }
  $clear(): void { this.variable = null; this.boot_val = 0; this.options = null; this.check_hook = null; this.assign_hook = null; this.show_hook = null; this.reset_val = 0; }
  static at(p: config_enum, i: number): config_enum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["variable", 0, "ptr", 0], ["boot_val", 8, "i32", 0], ["options", 16, "ptr", 0], ["check_hook", 24, "ptr", 0], ["assign_hook", 32, "ptr", 0], ["show_hook", 40, "ptr", 0], ["reset_val", 48, "i32", 0]];
}

/**
 * Generic fields applicable to all types of variables
 *
 * The short description should be less than 80 chars in length. Some
 * applications may use the long description as well, and will append
 * it to the short description. (separated by a newline or '. ')
 *
 * If the GUC accepts a special value like -1 to disable the feature, use a
 * system default, etc., it should be mentioned in the long description with
 * the following style:
 *
 *  - Special values should be listed at the end of the long description.
 *  - Descriptions should use numerals (e.g., "0") instead of words (e.g.,
 *    "zero").
 *  - Special value mentions should be concise and direct (e.g., "0 disables
 *    the timeout.", "An empty string means use the operating system
 *    setting.").
 *  - Multiple special values should be listed in ascending order.
 *
 * As an exception, special values should _not_ be mentioned if the description
 * would be too complex or if the meaning is sufficiently obvious.
 *
 * srole is the role that set the current value, or BOOTSTRAP_SUPERUSERID
 * if the value came from an internal source or the config file.  Similarly
 * for reset_srole (which is usually BOOTSTRAP_SUPERUSERID, but not always).
 *
 * Variables that are currently of active interest for maintenance
 * operations are linked into various lists using the xxx_link fields.
 * The link fields are unused/garbage in variables not currently having
 * the specified properties.
 *
 * Note that sourcefile/sourceline are kept here, and not pushed into stacked
 * values, although in principle they belong with some stacked value if the
 * active value is session- or transaction-local.  This is to avoid bloating
 * stack entries.  We know they are only relevant when source == PGC_S_FILE.
 */
export class config_handle extends Struct {
  /** name of variable */
  name$v: Ptr = null;
  name$p: Arr<Ptr> = null;
  get name(): Ptr { const p = this.name$p; return p === null ? this.name$v : p[0]; }
  set name(v: Ptr) { const p = this.name$p; if (p === null) this.name$v = v; else p[0] = v; }
  get name$(): Arr<Ptr> { return (this.name$p ??= fieldBox(this.name$v, "ptr")); }
  /** context required to set the variable */
  context: GucContext = 0;
  /** to help organize variables by function */
  group: number = 0;
  /** short desc. of this variable's purpose */
  short_desc: Ptr = null;
  /** long desc. of this variable's purpose */
  long_desc: Ptr = null;
  /** flag bits, see guc.h */
  flags: number = 0;
  /** type of variable */
  vartype: number = 0;
  /** status bits, see below */
  status: number = 0;
  /** source of the current actual value */
  source$v: GucSource = 0;
  source$p: Arr<GucSource> = null;
  get source(): GucSource { const p = this.source$p; return p === null ? this.source$v : p[0]; }
  set source(v: GucSource) { const p = this.source$p; if (p === null) this.source$v = v; else p[0] = v; }
  get source$(): Arr<GucSource> { return (this.source$p ??= fieldBox(this.source$v, "e32")); }
  /** source of the reset_value */
  reset_source: GucSource = 0;
  /** context that set the current value */
  scontext$v: GucContext = 0;
  scontext$p: Arr<GucContext> = null;
  get scontext(): GucContext { const p = this.scontext$p; return p === null ? this.scontext$v : p[0]; }
  set scontext(v: GucContext) { const p = this.scontext$p; if (p === null) this.scontext$v = v; else p[0] = v; }
  get scontext$(): Arr<GucContext> { return (this.scontext$p ??= fieldBox(this.scontext$v, "e32")); }
  /** context that set the reset value */
  reset_scontext: GucContext = 0;
  /** role that set the current value */
  srole$v: Oid = 0;
  srole$p: Arr<Oid> = null;
  get srole(): Oid { const p = this.srole$p; return p === null ? this.srole$v : p[0]; }
  set srole(v: Oid) { const p = this.srole$p; if (p === null) this.srole$v = v; else p[0] = v; }
  get srole$(): Arr<Oid> { return (this.srole$p ??= fieldBox(this.srole$v, "u32")); }
  /** role that set the reset value */
  reset_srole: Oid = 0;
  /** stacked prior values */
  stack: GucStack = null;
  /** "extra" pointer for current actual value */
  extra$v: any = null;
  extra$p: Arr<any> = null;
  get extra(): any { const p = this.extra$p; return p === null ? this.extra$v : p[0]; }
  set extra(v: any) { const p = this.extra$p; if (p === null) this.extra$v = v; else p[0] = v; }
  get extra$(): Arr<any> { return (this.extra$p ??= fieldBox(this.extra$v, "ptr")); }
  reset_extra$v: any = null;
  reset_extra$p: Arr<any> = null;
  get reset_extra(): any { const p = this.reset_extra$p; return p === null ? this.reset_extra$v : p[0]; }
  set reset_extra(v: any) { const p = this.reset_extra$p; if (p === null) this.reset_extra$v = v; else p[0] = v; }
  get reset_extra$(): Arr<any> { return (this.reset_extra$p ??= fieldBox(this.reset_extra$v, "ptr")); }
  nondef_link: dlist_node = owned(new dlist_node(), this);
  stack_link: slist_node = owned(new slist_node(), this);
  report_link: slist_node = owned(new slist_node(), this);
  last_reported: Ptr = null;
  sourcefile: Ptr = null;
  /** line in source file */
  sourceline$v: number = 0;
  sourceline$p: Arr<number> = null;
  get sourceline(): number { const p = this.sourceline$p; return p === null ? this.sourceline$v : p[0]; }
  set sourceline(v: number) { const p = this.sourceline$p; if (p === null) this.sourceline$v = v; else p[0] = v; }
  get sourceline$(): Arr<number> { return (this.sourceline$p ??= fieldBox(this.sourceline$v, "i32")); }
  $_bool: config_bool = undefined;
  get _bool(): config_bool { return (this.$_bool ??= new config_bool()); }
  set _bool(v: config_bool) { this._bool.$set(v); }
  $_int: config_int = undefined;
  get _int(): config_int { return (this.$_int ??= new config_int()); }
  set _int(v: config_int) { this._int.$set(v); }
  $_real: config_real = undefined;
  get _real(): config_real { return (this.$_real ??= new config_real()); }
  set _real(v: config_real) { this._real.$set(v); }
  $_string: config_string = undefined;
  get _string(): config_string { return (this.$_string ??= new config_string()); }
  set _string(v: config_string) { this._string.$set(v); }
  $_enum: config_enum = undefined;
  get _enum(): config_enum { return (this.$_enum ??= new config_enum()); }
  set _enum(v: config_enum) { this._enum.$set(v); }
  $copy(s: any): void { this.name = s.name; this.context = s.context; this.group = s.group; this.short_desc = s.short_desc; this.long_desc = s.long_desc; this.flags = s.flags; this.vartype = s.vartype; this.status = s.status; this.source = s.source; this.reset_source = s.reset_source; this.scontext = s.scontext; this.reset_scontext = s.reset_scontext; this.srole = s.srole; this.reset_srole = s.reset_srole; this.stack = s.stack; this.extra = s.extra; this.reset_extra = s.reset_extra; this.nondef_link.$set(s.nondef_link); this.stack_link.$set(s.stack_link); this.report_link.$set(s.report_link); this.last_reported = s.last_reported; this.sourcefile = s.sourcefile; this.sourceline = s.sourceline; if (s.$_bool !== undefined) this._bool.$set(s.$_bool); if (s.$_int !== undefined) this._int.$set(s.$_int); if (s.$_real !== undefined) this._real.$set(s.$_real); if (s.$_string !== undefined) this._string.$set(s.$_string); if (s.$_enum !== undefined) this._enum.$set(s.$_enum); }
  $clear(): void { this.name = null; this.context = 0; this.group = 0; this.short_desc = null; this.long_desc = null; this.flags = 0; this.vartype = 0; this.status = 0; this.source = 0; this.reset_source = 0; this.scontext = 0; this.reset_scontext = 0; this.srole = 0; this.reset_srole = 0; this.stack = null; this.extra = null; this.reset_extra = null; this.nondef_link.$zero(); this.stack_link.$zero(); this.report_link.$zero(); this.last_reported = null; this.sourcefile = null; this.sourceline = 0; this.$_bool = undefined; this.$_int = undefined; this.$_real = undefined; this.$_string = undefined; this.$_enum = undefined; }
  static at(p: config_handle, i: number): config_handle { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 216;
  static $layout: Layout = [["name", 0, "ptr", 0], ["context", 8, "e32", 0], ["group", 12, "e32", 0], ["short_desc", 16, "ptr", 0], ["long_desc", 24, "ptr", 0], ["flags", 32, "i32", 0], ["vartype", 36, "e32", 0], ["status", 40, "i32", 0], ["source", 44, "e32", 0], ["reset_source", 48, "e32", 0], ["scontext", 52, "e32", 0], ["reset_scontext", 56, "e32", 0], ["srole", 60, "u32", 0], ["reset_srole", 64, "u32", 0], ["stack", 72, "ptr", 0], ["extra", 80, "ptr", 0], ["reset_extra", 88, "ptr", 0], ["nondef_link", 96, "obj", 0, () => dlist_node], ["stack_link", 112, "obj", 0, () => slist_node], ["report_link", 120, "obj", 0, () => slist_node], ["last_reported", 128, "ptr", 0], ["sourcefile", 136, "ptr", 0], ["sourceline", 144, "i32", 0], ["_bool", 152, "lazy", 0], ["_int", 152, "lazy", 0], ["_real", 152, "lazy", 0], ["_string", 152, "lazy", 0], ["_enum", 152, "lazy", 0]];
}

/** fields for specific variable types */
export class config_generic_u23 extends Struct {
  $_bool: config_bool = undefined;
  get _bool(): config_bool { return (this.$_bool ??= new config_bool()); }
  set _bool(v: config_bool) { this._bool.$set(v); }
  $_int: config_int = undefined;
  get _int(): config_int { return (this.$_int ??= new config_int()); }
  set _int(v: config_int) { this._int.$set(v); }
  $_real: config_real = undefined;
  get _real(): config_real { return (this.$_real ??= new config_real()); }
  set _real(v: config_real) { this._real.$set(v); }
  $_string: config_string = undefined;
  get _string(): config_string { return (this.$_string ??= new config_string()); }
  set _string(v: config_string) { this._string.$set(v); }
  $_enum: config_enum = undefined;
  get _enum(): config_enum { return (this.$_enum ??= new config_enum()); }
  set _enum(v: config_enum) { this._enum.$set(v); }
  $copy(s: any): void { if (s.$_bool !== undefined) this._bool.$set(s.$_bool); if (s.$_int !== undefined) this._int.$set(s.$_int); if (s.$_real !== undefined) this._real.$set(s.$_real); if (s.$_string !== undefined) this._string.$set(s.$_string); if (s.$_enum !== undefined) this._enum.$set(s.$_enum); }
  $clear(): void { this.$_bool = undefined; this.$_int = undefined; this.$_real = undefined; this.$_string = undefined; this.$_enum = undefined; }
  static at(p: config_generic_u23, i: number): config_generic_u23 { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["_bool", 0, "lazy", 0], ["_int", 0, "lazy", 0], ["_real", 0, "lazy", 0], ["_string", 0, "lazy", 0], ["_enum", 0, "lazy", 0]];
}
