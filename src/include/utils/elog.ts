import { Layout, Ptr, Struct, elemAt, fieldBox } from '../../runtime/c.ts';
import type { MemoryContextData } from '../nodes/memnodes.ts';
import type { Arr } from '../../runtime/c.ts';

export const WARNING = 19;
export const ERROR = 21;
export const DEBUG1 = 14;
export const DEBUG2 = 13;
export const INFO = 17;
export const DEBUG5 = 10;
export const LOG = 15;
export const FATAL = 22;
export const PANIC = 24;
export const NOTICE = 18;
export const COMMERROR = 16;
export const FATAL_CLIENT_ONLY = 23;
export const DEBUG3 = 12;
export const LOG_NEVER = 0;
export const LOG_DESTINATION_STDERR = 1;
export const LOG_DESTINATION_CSVLOG = 8;
export const LOG_DESTINATION_JSONLOG = 16;
export const LOG_SERVER_ONLY = 16;
export const WARNING_CLIENT_ONLY = 20;
export const DEBUG4 = 11;
export type PGErrorVerbosity = number;
export const PGERROR_TERSE: number = 0;
export const PGERROR_DEFAULT: number = 1;
export const PGERROR_VERBOSE: number = 2;
export type emit_log_hook_type = (a0: ErrorData) => void;

export class ErrorContextCallback extends Struct {
  previous: ErrorContextCallback = null;
  callback: (a0: any) => void = null;
  arg: any = null;
  $copy(s: any): void { this.previous = s.previous; this.callback = s.callback; this.arg = s.arg; }
  $clear(): void { this.previous = null; this.callback = null; this.arg = null; }
  static at(p: ErrorContextCallback, i: number): ErrorContextCallback { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["previous", 0, "ptr", 0], ["callback", 8, "ptr", 0], ["arg", 16, "ptr", 0]];
}

/**
 * ErrorData holds the data accumulated during any one ereport() cycle.
 * Any non-NULL pointers must point to palloc'd data.
 * (The const pointers are an exception; we assume they point at non-freeable
 * constant strings.)
 */
export class ErrorData extends Struct {
  /** error level */
  elevel: number = 0;
  /** will report to server log? */
  output_to_server: boolean = false;
  /** will report to client? */
  output_to_client: boolean = false;
  /** true to prevent STATEMENT: inclusion */
  hide_stmt: boolean = false;
  /** true to prevent CONTEXT: inclusion */
  hide_ctx: boolean = false;
  /** __FILE__ of ereport() call */
  filename: Ptr = null;
  /** __LINE__ of ereport() call */
  lineno: number = 0;
  /** __func__ of ereport() call */
  funcname: Ptr = null;
  /** message domain */
  domain: Ptr = null;
  /** message domain for context message */
  context_domain: Ptr = null;
  /** encoded ERRSTATE */
  sqlerrcode: number = 0;
  /** primary error message (translated) */
  message: Ptr = null;
  /** detail error message */
  detail: Ptr = null;
  /** detail error message for server log only */
  detail_log: Ptr = null;
  /** hint message */
  hint: Ptr = null;
  /** context message */
  context: Ptr = null;
  /** backtrace */
  backtrace: Ptr = null;
  /** primary message's id (original string) */
  message_id: Ptr = null;
  /** name of schema */
  schema_name$v: Ptr = null;
  schema_name$p: Arr<Ptr> = null;
  get schema_name(): Ptr { const p = this.schema_name$p; return p === null ? this.schema_name$v : p[0]; }
  set schema_name(v: Ptr) { const p = this.schema_name$p; if (p === null) this.schema_name$v = v; else p[0] = v; }
  get schema_name$(): Arr<Ptr> { return (this.schema_name$p ??= fieldBox(this.schema_name$v, "ptr")); }
  /** name of table */
  table_name$v: Ptr = null;
  table_name$p: Arr<Ptr> = null;
  get table_name(): Ptr { const p = this.table_name$p; return p === null ? this.table_name$v : p[0]; }
  set table_name(v: Ptr) { const p = this.table_name$p; if (p === null) this.table_name$v = v; else p[0] = v; }
  get table_name$(): Arr<Ptr> { return (this.table_name$p ??= fieldBox(this.table_name$v, "ptr")); }
  /** name of column */
  column_name$v: Ptr = null;
  column_name$p: Arr<Ptr> = null;
  get column_name(): Ptr { const p = this.column_name$p; return p === null ? this.column_name$v : p[0]; }
  set column_name(v: Ptr) { const p = this.column_name$p; if (p === null) this.column_name$v = v; else p[0] = v; }
  get column_name$(): Arr<Ptr> { return (this.column_name$p ??= fieldBox(this.column_name$v, "ptr")); }
  /** name of datatype */
  datatype_name$v: Ptr = null;
  datatype_name$p: Arr<Ptr> = null;
  get datatype_name(): Ptr { const p = this.datatype_name$p; return p === null ? this.datatype_name$v : p[0]; }
  set datatype_name(v: Ptr) { const p = this.datatype_name$p; if (p === null) this.datatype_name$v = v; else p[0] = v; }
  get datatype_name$(): Arr<Ptr> { return (this.datatype_name$p ??= fieldBox(this.datatype_name$v, "ptr")); }
  /** name of constraint */
  constraint_name$v: Ptr = null;
  constraint_name$p: Arr<Ptr> = null;
  get constraint_name(): Ptr { const p = this.constraint_name$p; return p === null ? this.constraint_name$v : p[0]; }
  set constraint_name(v: Ptr) { const p = this.constraint_name$p; if (p === null) this.constraint_name$v = v; else p[0] = v; }
  get constraint_name$(): Arr<Ptr> { return (this.constraint_name$p ??= fieldBox(this.constraint_name$v, "ptr")); }
  /** cursor index into query string */
  cursorpos: number = 0;
  /** cursor index into internalquery */
  internalpos: number = 0;
  /** text of internally-generated query */
  internalquery: Ptr = null;
  /** errno at entry */
  saved_errno: number = 0;
  assoc_context: MemoryContextData = null;
  $copy(s: any): void { this.elevel = s.elevel; this.output_to_server = s.output_to_server; this.output_to_client = s.output_to_client; this.hide_stmt = s.hide_stmt; this.hide_ctx = s.hide_ctx; this.filename = s.filename; this.lineno = s.lineno; this.funcname = s.funcname; this.domain = s.domain; this.context_domain = s.context_domain; this.sqlerrcode = s.sqlerrcode; this.message = s.message; this.detail = s.detail; this.detail_log = s.detail_log; this.hint = s.hint; this.context = s.context; this.backtrace = s.backtrace; this.message_id = s.message_id; this.schema_name = s.schema_name; this.table_name = s.table_name; this.column_name = s.column_name; this.datatype_name = s.datatype_name; this.constraint_name = s.constraint_name; this.cursorpos = s.cursorpos; this.internalpos = s.internalpos; this.internalquery = s.internalquery; this.saved_errno = s.saved_errno; this.assoc_context = s.assoc_context; }
  $clear(): void { this.elevel = 0; this.output_to_server = false; this.output_to_client = false; this.hide_stmt = false; this.hide_ctx = false; this.filename = null; this.lineno = 0; this.funcname = null; this.domain = null; this.context_domain = null; this.sqlerrcode = 0; this.message = null; this.detail = null; this.detail_log = null; this.hint = null; this.context = null; this.backtrace = null; this.message_id = null; this.schema_name = null; this.table_name = null; this.column_name = null; this.datatype_name = null; this.constraint_name = null; this.cursorpos = 0; this.internalpos = 0; this.internalquery = null; this.saved_errno = 0; this.assoc_context = null; }
  static at(p: ErrorData, i: number): ErrorData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 184;
  static $layout: Layout = [["elevel", 0, "i32", 0], ["output_to_server", 4, "bool", 0], ["output_to_client", 5, "bool", 0], ["hide_stmt", 6, "bool", 0], ["hide_ctx", 7, "bool", 0], ["filename", 8, "ptr", 0], ["lineno", 16, "i32", 0], ["funcname", 24, "ptr", 0], ["domain", 32, "ptr", 0], ["context_domain", 40, "ptr", 0], ["sqlerrcode", 48, "i32", 0], ["message", 56, "ptr", 0], ["detail", 64, "ptr", 0], ["detail_log", 72, "ptr", 0], ["hint", 80, "ptr", 0], ["context", 88, "ptr", 0], ["backtrace", 96, "ptr", 0], ["message_id", 104, "ptr", 0], ["schema_name", 112, "ptr", 0], ["table_name", 120, "ptr", 0], ["column_name", 128, "ptr", 0], ["datatype_name", 136, "ptr", 0], ["constraint_name", 144, "ptr", 0], ["cursorpos", 152, "i32", 0], ["internalpos", 156, "i32", 0], ["internalquery", 160, "ptr", 0], ["saved_errno", 168, "i32", 0], ["assoc_context", 176, "ptr", 0]];
}
