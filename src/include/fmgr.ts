import { NullableDatum } from './postgres.ts';
import { Arr, Datum, Layout, Ptr, Struct, elemAt, fieldBox, newBytes, setArr, zeroArr } from '../runtime/c.ts';
import type { MemoryContextData } from './nodes/memnodes.ts';
import type { Node } from './nodes/nodes.ts';
import type { Oid } from './postgres_ext.ts';

export const AGG_CONTEXT_AGGREGATE = 1;
export const AGG_CONTEXT_WINDOW = 2;

/**
 * We allow plugin modules to hook function entry/exit.  This is intended
 * as support for loadable security policy modules, which may want to
 * perform additional privilege checks on function entry or exit, or to do
 * other internal bookkeeping.  To make this possible, such modules must be
 * able not only to support normal function entry and exit, but also to trap
 * the case where we bail out due to an error; and they must also be able to
 * prevent inlining.
 */

export const FHET_START: number = 0;
export const FHET_END: number = 1;
export const FHET_ABORT: number = 2;
export type PGFunction = (a0: FunctionCallInfoBaseData) => Datum;
export type ExprContextCallbackFunction = (a0: Datum) => void;
export type needs_fmgr_hook_type = (a0: Oid) => boolean;
export type PGModuleMagicFunction = () => Pg_magic_struct;
export type fmgr_hook_type = (a0: FmgrHookEventType, a1: FmgrInfo, a2: Arr<Datum>) => void;
export type FmgrHookEventType = number;
export type PGFInfoFunction = () => Pg_finfo_record;

/**
 * This struct holds the system-catalog information that must be looked up
 * before a function can be called through fmgr.  If the same function is
 * to be called multiple times, the lookup need be done only once and the
 * info struct saved for re-use.
 *
 * Note that fn_expr really is parse-time-determined information about the
 * arguments, rather than about the function itself.  But it's convenient to
 * store it here rather than in FunctionCallInfoBaseData, where it might more
 * logically belong.
 *
 * fn_extra is available for use by the called function; all other fields
 * should be treated as read-only after the struct is created.
 */
export class FmgrInfo extends Struct {
  /** pointer to function or handler to be called */
  fn_addr: PGFunction = null;
  /** OID of function (NOT of handler, if any) */
  fn_oid: Oid = 0;
  /** number of input args (0..FUNC_MAX_ARGS) */
  fn_nargs: number = 0;
  /** function is "strict" (NULL in => NULL out) */
  fn_strict: boolean = false;
  /** function returns a set */
  fn_retset: boolean = false;
  /** collect stats if track_functions > this */
  fn_stats: number = 0;
  /** extra space for use by handler */
  fn_extra$v: any = null;
  fn_extra$p: Arr<any> = null;
  get fn_extra(): any { const p = this.fn_extra$p; return p === null ? this.fn_extra$v : p[0]; }
  set fn_extra(v: any) { const p = this.fn_extra$p; if (p === null) this.fn_extra$v = v; else p[0] = v; }
  get fn_extra$(): Arr<any> { return (this.fn_extra$p ??= fieldBox(this.fn_extra$v, "ptr")); }
  /** memory context to store fn_extra in */
  fn_mcxt: MemoryContextData = null;
  /** expression parse tree for call, or NULL */
  fn_expr: Node = null;
  $copy(s: any): void { this.fn_addr = s.fn_addr; this.fn_oid = s.fn_oid; this.fn_nargs = s.fn_nargs; this.fn_strict = s.fn_strict; this.fn_retset = s.fn_retset; this.fn_stats = s.fn_stats; this.fn_extra = s.fn_extra; this.fn_mcxt = s.fn_mcxt; this.fn_expr = s.fn_expr; }
  $clear(): void { this.fn_addr = null; this.fn_oid = 0; this.fn_nargs = 0; this.fn_strict = false; this.fn_retset = false; this.fn_stats = 0; this.fn_extra = null; this.fn_mcxt = null; this.fn_expr = null; }
  static at(p: FmgrInfo, i: number): FmgrInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["fn_addr", 0, "ptr", 0], ["fn_oid", 8, "u32", 0], ["fn_nargs", 12, "i16", 0], ["fn_strict", 14, "bool", 0], ["fn_retset", 15, "bool", 0], ["fn_stats", 16, "u8", 0], ["fn_extra", 24, "ptr", 0], ["fn_mcxt", 32, "ptr", 0], ["fn_expr", 40, "ptr", 0]];
}

/**
 * This struct is the data actually passed to an fmgr-called function.
 *
 * The called function is expected to set isnull, and possibly resultinfo or
 * fields in whatever resultinfo points to.  It should not change any other
 * fields.  (In particular, scribbling on the argument arrays is a bad idea,
 * since some callers assume they can re-call with the same arguments.)
 *
 * Note that enough space for arguments needs to be provided, either by using
 * SizeForFunctionCallInfo() in dynamic allocations, or by using
 * LOCAL_FCINFO() for on-stack allocations.
 *
 * This struct is named *BaseData, rather than *Data, to break pre v12 code
 * that allocated FunctionCallInfoData itself, as it'd often silently break
 * old code due to no space for arguments being provided.
 */
export class FunctionCallInfoBaseData extends Struct {
  /** ptr to lookup info used for this call */
  flinfo: FmgrInfo = null;
  /** pass info about context of call */
  context: Node = null;
  /** pass or return extra info about result */
  resultinfo: Node = null;
  /** collation for function to use */
  fncollation: Oid = 0;
  /** function must set true if result is NULL */
  isnull$v: boolean = false;
  isnull$p: Arr<boolean> = null;
  get isnull(): boolean { const p = this.isnull$p; return p === null ? this.isnull$v : p[0]; }
  set isnull(v: boolean) { const p = this.isnull$p; if (p === null) this.isnull$v = v; else p[0] = v; }
  get isnull$(): Arr<boolean> { return (this.isnull$p ??= fieldBox(this.isnull$v, "bool")); }
  /** # arguments actually passed */
  nargs: number = 0;
  args: NullableDatum[] = null;
  $copy(s: any): void { this.flinfo = s.flinfo; this.context = s.context; this.resultinfo = s.resultinfo; this.fncollation = s.fncollation; this.isnull = s.isnull; this.nargs = s.nargs; }
  $clear(): void { this.flinfo = null; this.context = null; this.resultinfo = null; this.fncollation = 0; this.isnull = false; this.nargs = 0; }
  static at(p: FunctionCallInfoBaseData, i: number): FunctionCallInfoBaseData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["flinfo", 0, "ptr", 0], ["context", 8, "ptr", 0], ["resultinfo", 16, "ptr", 0], ["fncollation", 24, "u32", 0], ["isnull", 28, "bool", 0], ["nargs", 30, "i16", 0], ["args", 32, "obj[]", -1, () => NullableDatum]];
}

export class Pg_finfo_record extends Struct {
  /** specifies call convention version number */
  api_version: number = 0;
  $copy(s: any): void { this.api_version = s.api_version; }
  $clear(): void { this.api_version = 0; }
  static at(p: Pg_finfo_record, i: number): Pg_finfo_record { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["api_version", 0, "i32", 0]];
}

/** Definition of the values we check to verify ABI compatibility */
export class Pg_abi_values extends Struct {
  /** PostgreSQL major version */
  version: number = 0;
  /** FUNC_MAX_ARGS */
  funcmaxargs: number = 0;
  /** INDEX_MAX_KEYS */
  indexmaxkeys: number = 0;
  /** NAMEDATALEN */
  namedatalen: number = 0;
  /** FLOAT8PASSBYVAL (now vestigial) */
  float8byval: number = 0;
  /** see pg_config_manual.h */
  abi_extra: Ptr = newBytes(32);
  $copy(s: any): void { this.version = s.version; this.funcmaxargs = s.funcmaxargs; this.indexmaxkeys = s.indexmaxkeys; this.namedatalen = s.namedatalen; this.float8byval = s.float8byval; setArr(this.abi_extra, s.abi_extra, 32); }
  $clear(): void { this.version = 0; this.funcmaxargs = 0; this.indexmaxkeys = 0; this.namedatalen = 0; this.float8byval = 0; zeroArr(this.abi_extra, "mem", 32, null); }
  static at(p: Pg_abi_values, i: number): Pg_abi_values { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 52;
  static $layout: Layout = [["version", 0, "i32", 0], ["funcmaxargs", 4, "i32", 0], ["indexmaxkeys", 8, "i32", 0], ["namedatalen", 12, "i32", 0], ["float8byval", 16, "i32", 0], ["abi_extra", 20, "mem[]", 32]];
}

/** Definition of the magic block structure */
export class Pg_magic_struct extends Struct {
  /** sizeof(this struct) */
  len: number = 0;
  /** see above */
  abi_fields: Pg_abi_values = new Pg_abi_values();
  /** optional module name */
  name: Ptr = null;
  /** optional module version */
  version: Ptr = null;
  $copy(s: any): void { this.len = s.len; this.abi_fields.$set(s.abi_fields); this.name = s.name; this.version = s.version; }
  $clear(): void { this.len = 0; this.abi_fields.$zero(); this.name = null; this.version = null; }
  static at(p: Pg_magic_struct, i: number): Pg_magic_struct { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["len", 0, "i32", 0], ["abi_fields", 4, "obj", 0, () => Pg_abi_values], ["name", 56, "ptr", 0], ["version", 64, "ptr", 0]];
}
