import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { ExpandedRecordFieldInfo } from '../../../include/utils/expandedrecord.ts';
import { CachedFunction } from '../../../include/utils/funccache.ts';
import { Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox, numbers, setArr, zeroArr } from '../../../runtime/c.ts';
import type { Tuplestorestate } from '../../../backend/utils/sort/tuplestore.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { LocalTransactionId } from '../../../include/c.ts';
import type { EventTriggerData } from '../../../include/commands/event_trigger.ts';
import type { TriggerData } from '../../../include/commands/trigger.ts';
import type { SPITupleTable } from '../../../include/executor/spi.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState, ReturnSetInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { ParamListInfoData } from '../../../include/nodes/params.ts';
import type { FetchDirection, TypeName } from '../../../include/nodes/parsenodes.ts';
import type { List } from '../../../include/nodes/pg_list.ts';
import type { Expr, Param } from '../../../include/nodes/primnodes.ts';
import type { RawParseMode } from '../../../include/parser/parser.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { ErrorData } from '../../../include/utils/elog.ts';
import type { ExpandedRecordHeader } from '../../../include/utils/expandedrecord.ts';
import type { CachedPlan, CachedPlanSource } from '../../../include/utils/plancache.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { TypeCacheEntry } from '../../../include/utils/typcache.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const PLPGSQL_OTHERS = -1;
export const PLPGSQL_XCHECK_TOOMANYROWS = 4;
export const PLPGSQL_XCHECK_STRICTMULTIASSIGNMENT = 8;
export const PLPGSQL_XCHECK_SHADOWVAR = 2;
export const PLPGSQL_XCHECK_ALL = -1;
export const PLPGSQL_XCHECK_NONE = 0;

/** Behavioral modes for plpgsql variable resolution */

export const PLPGSQL_RESOLVE_ERROR: number = 0;
export const PLPGSQL_RESOLVE_VARIABLE: number = 1;
export const PLPGSQL_RESOLVE_COLUMN: number = 2;

/** Trigger type */

export const PLPGSQL_DML_TRIGGER: number = 0;
export const PLPGSQL_EVENT_TRIGGER: number = 1;
export const PLPGSQL_NOT_TRIGGER: number = 2;

/** A PLPGSQL_NSTYPE_LABEL stack entry must be one of these types */

export const PLPGSQL_LABEL_BLOCK: number = 0;
export const PLPGSQL_LABEL_LOOP: number = 1;
export const PLPGSQL_LABEL_OTHER: number = 2;

/** Compiler's namespace item types */

export const PLPGSQL_NSTYPE_LABEL: number = 0;
export const PLPGSQL_NSTYPE_VAR: number = 1;
export const PLPGSQL_NSTYPE_REC: number = 2;

/** Variants distinguished in PLpgSQL_type structs */

export const PLPGSQL_TTYPE_SCALAR: number = 0;
export const PLPGSQL_TTYPE_REC: number = 1;
export const PLPGSQL_TTYPE_PSEUDO: number = 2;

/** Datum array node types */

export const PLPGSQL_DTYPE_VAR: number = 0;
export const PLPGSQL_DTYPE_ROW: number = 1;
export const PLPGSQL_DTYPE_REC: number = 2;
export const PLPGSQL_DTYPE_RECFIELD: number = 3;
export const PLPGSQL_DTYPE_PROMISE: number = 4;

/** DTYPE_PROMISE datums have these possible ways of computing the promise */

export const PLPGSQL_PROMISE_NONE: number = 0;
export const PLPGSQL_PROMISE_TG_NAME: number = 1;
export const PLPGSQL_PROMISE_TG_WHEN: number = 2;
export const PLPGSQL_PROMISE_TG_LEVEL: number = 3;
export const PLPGSQL_PROMISE_TG_OP: number = 4;
export const PLPGSQL_PROMISE_TG_RELID: number = 5;
export const PLPGSQL_PROMISE_TG_TABLE_NAME: number = 6;
export const PLPGSQL_PROMISE_TG_TABLE_SCHEMA: number = 7;
export const PLPGSQL_PROMISE_TG_NARGS: number = 8;
export const PLPGSQL_PROMISE_TG_ARGV: number = 9;
export const PLPGSQL_PROMISE_TG_EVENT: number = 10;
export const PLPGSQL_PROMISE_TG_TAG: number = 11;

/** Execution tree node types */

export const PLPGSQL_STMT_BLOCK: number = 0;
export const PLPGSQL_STMT_ASSIGN: number = 1;
export const PLPGSQL_STMT_IF: number = 2;
export const PLPGSQL_STMT_CASE: number = 3;
export const PLPGSQL_STMT_LOOP: number = 4;
export const PLPGSQL_STMT_WHILE: number = 5;
export const PLPGSQL_STMT_FORI: number = 6;
export const PLPGSQL_STMT_FORS: number = 7;
export const PLPGSQL_STMT_FORC: number = 8;
export const PLPGSQL_STMT_FOREACH_A: number = 9;
export const PLPGSQL_STMT_EXIT: number = 10;
export const PLPGSQL_STMT_RETURN: number = 11;
export const PLPGSQL_STMT_RETURN_NEXT: number = 12;
export const PLPGSQL_STMT_RETURN_QUERY: number = 13;
export const PLPGSQL_STMT_RAISE: number = 14;
export const PLPGSQL_STMT_ASSERT: number = 15;
export const PLPGSQL_STMT_EXECSQL: number = 16;
export const PLPGSQL_STMT_DYNEXECUTE: number = 17;
export const PLPGSQL_STMT_DYNFORS: number = 18;
export const PLPGSQL_STMT_GETDIAG: number = 19;
export const PLPGSQL_STMT_OPEN: number = 20;
export const PLPGSQL_STMT_FETCH: number = 21;
export const PLPGSQL_STMT_CLOSE: number = 22;
export const PLPGSQL_STMT_PERFORM: number = 23;
export const PLPGSQL_STMT_CALL: number = 24;
export const PLPGSQL_STMT_COMMIT: number = 25;
export const PLPGSQL_STMT_ROLLBACK: number = 26;
export const IDENTIFIER_LOOKUP_NORMAL: number = 0;
export const IDENTIFIER_LOOKUP_DECLARE: number = 1;
export const IDENTIFIER_LOOKUP_EXPR: number = 2;

/** Status of optimization of assignment to a read/write expanded object */

export const PLPGSQL_RWOPT_UNKNOWN: number = 0;
export const PLPGSQL_RWOPT_NOPE: number = 1;
export const PLPGSQL_RWOPT_TRANSFER: number = 2;
export const PLPGSQL_RWOPT_INPLACE: number = 3;
export const PLPGSQL_RC_OK: number = 0;
export const PLPGSQL_RC_EXIT: number = 1;
export const PLPGSQL_RC_RETURN: number = 2;
export const PLPGSQL_RC_CONTINUE: number = 3;

/** GET DIAGNOSTICS information items */

export const PLPGSQL_GETDIAG_ROW_COUNT: number = 0;
export const PLPGSQL_GETDIAG_ROUTINE_OID: number = 1;
export const PLPGSQL_GETDIAG_CONTEXT: number = 2;
export const PLPGSQL_GETDIAG_ERROR_CONTEXT: number = 3;
export const PLPGSQL_GETDIAG_ERROR_DETAIL: number = 4;
export const PLPGSQL_GETDIAG_ERROR_HINT: number = 5;
export const PLPGSQL_GETDIAG_RETURNED_SQLSTATE: number = 6;
export const PLPGSQL_GETDIAG_COLUMN_NAME: number = 7;
export const PLPGSQL_GETDIAG_CONSTRAINT_NAME: number = 8;
export const PLPGSQL_GETDIAG_DATATYPE_NAME: number = 9;
export const PLPGSQL_GETDIAG_MESSAGE_TEXT: number = 10;
export const PLPGSQL_GETDIAG_TABLE_NAME: number = 11;
export const PLPGSQL_GETDIAG_SCHEMA_NAME: number = 12;

/** RAISE statement options */

export const PLPGSQL_RAISEOPTION_ERRCODE: number = 0;
export const PLPGSQL_RAISEOPTION_MESSAGE: number = 1;
export const PLPGSQL_RAISEOPTION_DETAIL: number = 2;
export const PLPGSQL_RAISEOPTION_HINT: number = 3;
export const PLPGSQL_RAISEOPTION_COLUMN: number = 4;
export const PLPGSQL_RAISEOPTION_CONSTRAINT: number = 5;
export const PLPGSQL_RAISEOPTION_DATATYPE: number = 6;
export const PLPGSQL_RAISEOPTION_TABLE: number = 7;
export const PLPGSQL_RAISEOPTION_SCHEMA: number = 8;
export type PLpgSQL_resolve_option = number;
export type PLpgSQL_trigtype = number;
export type PLpgSQL_label_type = number;
export type PLpgSQL_nsitem_type = number;
export type PLpgSQL_type_type = number;
export type PLpgSQL_datum_type = number;
export type PLpgSQL_promise_type = number;
export type PLpgSQL_stmt_type = number;
export type IdentifierLookup = number;
export type PLpgSQL_rwopt = number;
export type PLpgSQL_getdiag_kind = number;
export type PLpgSQL_raise_option_type = number;

/** Postgres data type */
export class PLpgSQL_type extends Struct {
  /** (simple) name of the type */
  typname: Ptr = null;
  /** OID of the data type */
  typoid$v: Oid = 0;
  typoid$p: Arr<Oid> = null;
  get typoid(): Oid { const p = this.typoid$p; return p === null ? this.typoid$v : p[0]; }
  set typoid(v: Oid) { const p = this.typoid$p; if (p === null) this.typoid$v = v; else p[0] = v; }
  get typoid$(): Arr<Oid> { return (this.typoid$p ??= fieldBox(this.typoid$v, "u32")); }
  /** PLPGSQL_TTYPE_ code */
  ttype: PLpgSQL_type_type = 0;
  /** stuff copied from its pg_type entry */
  typlen: number = 0;
  typbyval: boolean = false;
  typtype: number = 0;
  /** from pg_type, but can be overridden */
  collation: Oid = 0;
  /** is "true" array, or domain over one */
  typisarray: boolean = false;
  /** typmod (taken from someplace else) */
  atttypmod$v: number = 0;
  atttypmod$p: Arr<number> = null;
  get atttypmod(): number { const p = this.atttypmod$p; return p === null ? this.atttypmod$v : p[0]; }
  set atttypmod(v: number) { const p = this.atttypmod$p; if (p === null) this.atttypmod$v = v; else p[0] = v; }
  get atttypmod$(): Arr<number> { return (this.atttypmod$p ??= fieldBox(this.atttypmod$v, "i32")); }
  /** type name as written by user */
  origtypname: TypeName = null;
  /** typcache entry for composite type */
  tcache: TypeCacheEntry = null;
  /** last-seen tupdesc identifier */
  tupdesc_id: bigint = 0n;
  $copy(s: any): void { this.typname = s.typname; this.typoid = s.typoid; this.ttype = s.ttype; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typtype = s.typtype; this.collation = s.collation; this.typisarray = s.typisarray; this.atttypmod = s.atttypmod; this.origtypname = s.origtypname; this.tcache = s.tcache; this.tupdesc_id = s.tupdesc_id; }
  $clear(): void { this.typname = null; this.typoid = 0; this.ttype = 0; this.typlen = 0; this.typbyval = false; this.typtype = 0; this.collation = 0; this.typisarray = false; this.atttypmod = 0; this.origtypname = null; this.tcache = null; this.tupdesc_id = 0n; }
  static at(p: PLpgSQL_type, i: number): PLpgSQL_type { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["typname", 0, "ptr", 0], ["typoid", 8, "u32", 0], ["ttype", 12, "e32", 0], ["typlen", 16, "i16", 0], ["typbyval", 18, "bool", 0], ["typtype", 19, "i8", 0], ["collation", 20, "u32", 0], ["typisarray", 24, "bool", 0], ["atttypmod", 28, "i32", 0], ["origtypname", 32, "ptr", 0], ["tcache", 40, "ptr", 0], ["tupdesc_id", 48, "u64", 0]];
}

/** SQL Query to plan and execute */
export class PLpgSQL_expr extends Struct {
  /** query string, verbatim from function body */
  query: Ptr = null;
  /** raw_parser() mode to use */
  parseMode: RawParseMode = 0;
  /** function containing this expr */
  func: PLpgSQL_function = null;
  /** namespace chain visible to this expr */
  ns: PLpgSQL_nsitem = null;
  /** dno of assign target, or -1 if none */
  target_param: number = 0;
  /** is it within nearest exception block? */
  target_is_local: boolean = false;
  /** plan, or NULL if not made yet */
  plan: _SPI_plan = null;
  /** all dnos referenced by this query */
  paramnos: Bitmapset = null;
  /** NULL means not a simple expr */
  expr_simple_expr: Expr = null;
  /** result type Oid, if simple */
  expr_simple_type: Oid = 0;
  /** result typmod, if simple */
  expr_simple_typmod: number = 0;
  /** true if simple expr is mutable */
  expr_simple_mutable: boolean = false;
  /** can we apply R/W optimization? */
  expr_rwopt: PLpgSQL_rwopt = 0;
  /** read/write Param within expr, if any */
  expr_rw_param: Param = null;
  /** extracted from "plan" */
  expr_simple_plansource: CachedPlanSource = null;
  /** extracted from "plan" */
  expr_simple_plan: CachedPlan = null;
  expr_simple_plan_lxid: LocalTransactionId = 0;
  /** eval tree for expr_simple_expr */
  expr_simple_state: ExprState = null;
  /** true if eval tree is active */
  expr_simple_in_use: boolean = false;
  expr_simple_lxid: LocalTransactionId = 0;
  $copy(s: any): void { this.query = s.query; this.parseMode = s.parseMode; this.func = s.func; this.ns = s.ns; this.target_param = s.target_param; this.target_is_local = s.target_is_local; this.plan = s.plan; this.paramnos = s.paramnos; this.expr_simple_expr = s.expr_simple_expr; this.expr_simple_type = s.expr_simple_type; this.expr_simple_typmod = s.expr_simple_typmod; this.expr_simple_mutable = s.expr_simple_mutable; this.expr_rwopt = s.expr_rwopt; this.expr_rw_param = s.expr_rw_param; this.expr_simple_plansource = s.expr_simple_plansource; this.expr_simple_plan = s.expr_simple_plan; this.expr_simple_plan_lxid = s.expr_simple_plan_lxid; this.expr_simple_state = s.expr_simple_state; this.expr_simple_in_use = s.expr_simple_in_use; this.expr_simple_lxid = s.expr_simple_lxid; }
  $clear(): void { this.query = null; this.parseMode = 0; this.func = null; this.ns = null; this.target_param = 0; this.target_is_local = false; this.plan = null; this.paramnos = null; this.expr_simple_expr = null; this.expr_simple_type = 0; this.expr_simple_typmod = 0; this.expr_simple_mutable = false; this.expr_rwopt = 0; this.expr_rw_param = null; this.expr_simple_plansource = null; this.expr_simple_plan = null; this.expr_simple_plan_lxid = 0; this.expr_simple_state = null; this.expr_simple_in_use = false; this.expr_simple_lxid = 0; }
  static at(p: PLpgSQL_expr, i: number): PLpgSQL_expr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 128;
  static $layout: Layout = [["query", 0, "ptr", 0], ["parseMode", 8, "e32", 0], ["func", 16, "ptr", 0], ["ns", 24, "ptr", 0], ["target_param", 32, "i32", 0], ["target_is_local", 36, "bool", 0], ["plan", 40, "ptr", 0], ["paramnos", 48, "ptr", 0], ["expr_simple_expr", 56, "ptr", 0], ["expr_simple_type", 64, "u32", 0], ["expr_simple_typmod", 68, "i32", 0], ["expr_simple_mutable", 72, "bool", 0], ["expr_rwopt", 76, "e32", 0], ["expr_rw_param", 80, "ptr", 0], ["expr_simple_plansource", 88, "ptr", 0], ["expr_simple_plan", 96, "ptr", 0], ["expr_simple_plan_lxid", 104, "u32", 0], ["expr_simple_state", 112, "ptr", 0], ["expr_simple_in_use", 120, "bool", 0], ["expr_simple_lxid", 124, "u32", 0]];
}

/**
 * Generic datum array item
 *
 * PLpgSQL_datum is the common supertype for PLpgSQL_var, PLpgSQL_row,
 * PLpgSQL_rec, and PLpgSQL_recfield.
 */
export class PLpgSQL_datum extends Struct {
  dtype: PLpgSQL_datum_type = 0;
  dno: number = 0;
  $copy(s: any): void { this.dtype = s.dtype; this.dno = s.dno; }
  $clear(): void { this.dtype = 0; this.dno = 0; }
  static at(p: PLpgSQL_datum, i: number): PLpgSQL_datum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["dtype", 0, "e32", 0], ["dno", 4, "i32", 0]];
}

/**
 * Scalar or composite variable
 *
 * The variants PLpgSQL_var, PLpgSQL_row, and PLpgSQL_rec share these
 * fields.
 */
export class PLpgSQL_variable extends Struct {
  dtype: PLpgSQL_datum_type = 0;
  dno: number = 0;
  refname: Ptr = null;
  lineno: number = 0;
  isconst: boolean = false;
  notnull: boolean = false;
  default_val: PLpgSQL_expr = null;
  $copy(s: any): void { this.dtype = s.dtype; this.dno = s.dno; this.refname = s.refname; this.lineno = s.lineno; this.isconst = s.isconst; this.notnull = s.notnull; this.default_val = s.default_val; }
  $clear(): void { this.dtype = 0; this.dno = 0; this.refname = null; this.lineno = 0; this.isconst = false; this.notnull = false; this.default_val = null; }
  static at(p: PLpgSQL_variable, i: number): PLpgSQL_variable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["dtype", 0, "e32", 0], ["dno", 4, "i32", 0], ["refname", 8, "ptr", 0], ["lineno", 16, "i32", 0], ["isconst", 20, "bool", 0], ["notnull", 21, "bool", 0], ["default_val", 24, "ptr", 0]];
}

/**
 * Scalar variable
 *
 * DTYPE_VAR and DTYPE_PROMISE datums both use this struct type.
 * A PROMISE datum works exactly like a VAR datum for most purposes,
 * but if it is read without having previously been assigned to, then
 * a special "promised" value is computed and assigned to the datum
 * before the read is performed.  This technique avoids the overhead of
 * computing the variable's value in cases where we expect that many
 * functions will never read it.
 */
export class PLpgSQL_var extends Struct {
  dtype: PLpgSQL_datum_type = 0;
  dno: number = 0;
  refname: Ptr = null;
  lineno: number = 0;
  isconst: boolean = false;
  notnull: boolean = false;
  default_val: PLpgSQL_expr = null;
  datatype: PLpgSQL_type = null;
  cursor_explicit_expr: PLpgSQL_expr = null;
  cursor_explicit_argrow: number = 0;
  cursor_options: number = 0;
  value: Datum = 0;
  isnull: boolean = false;
  freeval: boolean = false;
  promise: PLpgSQL_promise_type = 0;
  $copy(s: any): void { this.dtype = s.dtype; this.dno = s.dno; this.refname = s.refname; this.lineno = s.lineno; this.isconst = s.isconst; this.notnull = s.notnull; this.default_val = s.default_val; this.datatype = s.datatype; this.cursor_explicit_expr = s.cursor_explicit_expr; this.cursor_explicit_argrow = s.cursor_explicit_argrow; this.cursor_options = s.cursor_options; this.value = s.value; this.isnull = s.isnull; this.freeval = s.freeval; this.promise = s.promise; }
  $clear(): void { this.dtype = 0; this.dno = 0; this.refname = null; this.lineno = 0; this.isconst = false; this.notnull = false; this.default_val = null; this.datatype = null; this.cursor_explicit_expr = null; this.cursor_explicit_argrow = 0; this.cursor_options = 0; this.value = 0; this.isnull = false; this.freeval = false; this.promise = 0; }
  static at(p: PLpgSQL_var, i: number): PLpgSQL_var { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["dtype", 0, "e32", 0], ["dno", 4, "i32", 0], ["refname", 8, "ptr", 0], ["lineno", 16, "i32", 0], ["isconst", 20, "bool", 0], ["notnull", 21, "bool", 0], ["default_val", 24, "ptr", 0], ["datatype", 32, "ptr", 0], ["cursor_explicit_expr", 40, "ptr", 0], ["cursor_explicit_argrow", 48, "i32", 0], ["cursor_options", 52, "i32", 0], ["value", 56, "datum", 0], ["isnull", 64, "bool", 0], ["freeval", 65, "bool", 0], ["promise", 68, "e32", 0]];
}

/**
 * Row variable - this represents one or more variables that are listed in an
 * INTO clause, FOR-loop targetlist, cursor argument list, etc.  We also use
 * a row to represent a function's OUT parameters when there's more than one.
 *
 * Note that there's no way to name the row as such from PL/pgSQL code,
 * so many functions don't need to support these.
 *
 * That also means that there's no real name for the row variable, so we
 * conventionally set refname to "(unnamed row)".  We could leave it NULL,
 * but it's too convenient to be able to assume that refname is valid in
 * all variants of PLpgSQL_variable.
 *
 * isconst, notnull, and default_val are unsupported (and hence
 * always zero/null) for a row.  The member variables of a row should have
 * been checked to be writable at compile time, so isconst is correctly set
 * to false.  notnull and default_val aren't applicable.
 */
export class PLpgSQL_row extends Struct {
  dtype: PLpgSQL_datum_type = 0;
  dno: number = 0;
  refname: Ptr = null;
  lineno: number = 0;
  isconst: boolean = false;
  notnull: boolean = false;
  default_val: PLpgSQL_expr = null;
  rowtupdesc: TupleDescData = null;
  nfields: number = 0;
  fieldnames: Arr<Ptr> = null;
  varnos: Arr<number> = null;
  $copy(s: any): void { this.dtype = s.dtype; this.dno = s.dno; this.refname = s.refname; this.lineno = s.lineno; this.isconst = s.isconst; this.notnull = s.notnull; this.default_val = s.default_val; this.rowtupdesc = s.rowtupdesc; this.nfields = s.nfields; this.fieldnames = s.fieldnames; this.varnos = s.varnos; }
  $clear(): void { this.dtype = 0; this.dno = 0; this.refname = null; this.lineno = 0; this.isconst = false; this.notnull = false; this.default_val = null; this.rowtupdesc = null; this.nfields = 0; this.fieldnames = null; this.varnos = null; }
  static at(p: PLpgSQL_row, i: number): PLpgSQL_row { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["dtype", 0, "e32", 0], ["dno", 4, "i32", 0], ["refname", 8, "ptr", 0], ["lineno", 16, "i32", 0], ["isconst", 20, "bool", 0], ["notnull", 21, "bool", 0], ["default_val", 24, "ptr", 0], ["rowtupdesc", 32, "ptr", 0], ["nfields", 40, "i32", 0], ["fieldnames", 48, "ptr", 0], ["varnos", 56, "ptr", 0]];
}

/** Record variable (any composite type, including RECORD) */
export class PLpgSQL_rec extends Struct {
  dtype: PLpgSQL_datum_type = 0;
  dno: number = 0;
  refname: Ptr = null;
  lineno: number = 0;
  isconst: boolean = false;
  notnull: boolean = false;
  default_val: PLpgSQL_expr = null;
  /** can be NULL, if rectypeid is RECORDOID */
  datatype: PLpgSQL_type = null;
  /** declared type of variable */
  rectypeid: Oid = 0;
  /** dno of first RECFIELD, or -1 if none */
  firstfield: number = 0;
  erh: ExpandedRecordHeader = null;
  $copy(s: any): void { this.dtype = s.dtype; this.dno = s.dno; this.refname = s.refname; this.lineno = s.lineno; this.isconst = s.isconst; this.notnull = s.notnull; this.default_val = s.default_val; this.datatype = s.datatype; this.rectypeid = s.rectypeid; this.firstfield = s.firstfield; this.erh = s.erh; }
  $clear(): void { this.dtype = 0; this.dno = 0; this.refname = null; this.lineno = 0; this.isconst = false; this.notnull = false; this.default_val = null; this.datatype = null; this.rectypeid = 0; this.firstfield = 0; this.erh = null; }
  static at(p: PLpgSQL_rec, i: number): PLpgSQL_rec { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["dtype", 0, "e32", 0], ["dno", 4, "i32", 0], ["refname", 8, "ptr", 0], ["lineno", 16, "i32", 0], ["isconst", 20, "bool", 0], ["notnull", 21, "bool", 0], ["default_val", 24, "ptr", 0], ["datatype", 32, "ptr", 0], ["rectypeid", 40, "u32", 0], ["firstfield", 44, "i32", 0], ["erh", 48, "ptr", 0]];
}

/** Field in record */
export class PLpgSQL_recfield extends Struct {
  dtype: PLpgSQL_datum_type = 0;
  dno: number = 0;
  /** name of field */
  fieldname: Ptr = null;
  /** dno of parent record */
  recparentno: number = 0;
  /** dno of next child, or -1 if none */
  nextfield: number = 0;
  /** record's tupledesc ID as of last lookup */
  rectupledescid: bigint = 0n;
  /** field's attnum and type info */
  finfo: ExpandedRecordFieldInfo = new ExpandedRecordFieldInfo();
  $copy(s: any): void { this.dtype = s.dtype; this.dno = s.dno; this.fieldname = s.fieldname; this.recparentno = s.recparentno; this.nextfield = s.nextfield; this.rectupledescid = s.rectupledescid; this.finfo.$set(s.finfo); }
  $clear(): void { this.dtype = 0; this.dno = 0; this.fieldname = null; this.recparentno = 0; this.nextfield = 0; this.rectupledescid = 0n; this.finfo.$zero(); }
  static at(p: PLpgSQL_recfield, i: number): PLpgSQL_recfield { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["dtype", 0, "e32", 0], ["dno", 4, "i32", 0], ["fieldname", 8, "ptr", 0], ["recparentno", 16, "i32", 0], ["nextfield", 20, "i32", 0], ["rectupledescid", 24, "u64", 0], ["finfo", 32, "obj", 0, () => ExpandedRecordFieldInfo]];
}

/** Item in the compilers namespace tree */
export class PLpgSQL_nsitem extends Struct {
  itemtype: PLpgSQL_nsitem_type = 0;
  itemno: number = 0;
  prev: PLpgSQL_nsitem = null;
  /** nul-terminated string */
  name: Ptr = null;
  $copy(s: any): void { this.itemtype = s.itemtype; this.itemno = s.itemno; this.prev = s.prev; }
  $clear(): void { this.itemtype = 0; this.itemno = 0; this.prev = null; }
  static at(p: PLpgSQL_nsitem, i: number): PLpgSQL_nsitem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["itemtype", 0, "e32", 0], ["itemno", 4, "i32", 0], ["prev", 8, "ptr", 0], ["name", 16, "mem[]", -1]];
}

/** Generic execution node */
export class PLpgSQL_stmt extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; }
  static at(p: PLpgSQL_stmt, i: number): PLpgSQL_stmt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0]];
}

/** One EXCEPTION condition name */
export class PLpgSQL_condition extends Struct {
  /** SQLSTATE code, or PLPGSQL_OTHERS */
  sqlerrstate: number = 0;
  /** condition name (for debugging) */
  condname: Ptr = null;
  next: PLpgSQL_condition = null;
  $copy(s: any): void { this.sqlerrstate = s.sqlerrstate; this.condname = s.condname; this.next = s.next; }
  $clear(): void { this.sqlerrstate = 0; this.condname = null; this.next = null; }
  static at(p: PLpgSQL_condition, i: number): PLpgSQL_condition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["sqlerrstate", 0, "i32", 0], ["condname", 8, "ptr", 0], ["next", 16, "ptr", 0]];
}

/** EXCEPTION block */
export class PLpgSQL_exception_block extends Struct {
  sqlstate_varno: number = 0;
  sqlerrm_varno: number = 0;
  /** List of WHEN clauses */
  exc_list: List = null;
  $copy(s: any): void { this.sqlstate_varno = s.sqlstate_varno; this.sqlerrm_varno = s.sqlerrm_varno; this.exc_list = s.exc_list; }
  $clear(): void { this.sqlstate_varno = 0; this.sqlerrm_varno = 0; this.exc_list = null; }
  static at(p: PLpgSQL_exception_block, i: number): PLpgSQL_exception_block { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["sqlstate_varno", 0, "i32", 0], ["sqlerrm_varno", 4, "i32", 0], ["exc_list", 8, "ptr", 0]];
}

/** One EXCEPTION ... WHEN clause */
export class PLpgSQL_exception extends Struct {
  lineno: number = 0;
  conditions: PLpgSQL_condition = null;
  /** List of statements */
  action: List = null;
  $copy(s: any): void { this.lineno = s.lineno; this.conditions = s.conditions; this.action = s.action; }
  $clear(): void { this.lineno = 0; this.conditions = null; this.action = null; }
  static at(p: PLpgSQL_exception, i: number): PLpgSQL_exception { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lineno", 0, "i32", 0], ["conditions", 8, "ptr", 0], ["action", 16, "ptr", 0]];
}

/** Block of statements */
export class PLpgSQL_stmt_block extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** List of statements */
  body: List = null;
  /** Length of initvarnos[] */
  n_initvars: number = 0;
  /** dnos of variables declared in this block */
  initvarnos: Arr<number> = null;
  exceptions: PLpgSQL_exception_block = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.body = s.body; this.n_initvars = s.n_initvars; this.initvarnos = s.initvarnos; this.exceptions = s.exceptions; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.body = null; this.n_initvars = 0; this.initvarnos = null; this.exceptions = null; }
  static at(p: PLpgSQL_stmt_block, i: number): PLpgSQL_stmt_block { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["body", 24, "ptr", 0], ["n_initvars", 32, "i32", 0], ["initvarnos", 40, "ptr", 0], ["exceptions", 48, "ptr", 0]];
}

/** Assign statement */
export class PLpgSQL_stmt_assign extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  varno: number = 0;
  expr: PLpgSQL_expr = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.varno = s.varno; this.expr = s.expr; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.varno = 0; this.expr = null; }
  static at(p: PLpgSQL_stmt_assign, i: number): PLpgSQL_stmt_assign { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["varno", 12, "i32", 0], ["expr", 16, "ptr", 0]];
}

/** PERFORM statement */
export class PLpgSQL_stmt_perform extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  expr: PLpgSQL_expr = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.expr = s.expr; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.expr = null; }
  static at(p: PLpgSQL_stmt_perform, i: number): PLpgSQL_stmt_perform { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["expr", 16, "ptr", 0]];
}

/** CALL statement */
export class PLpgSQL_stmt_call extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  expr: PLpgSQL_expr = null;
  is_call: boolean = false;
  target: PLpgSQL_variable = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.expr = s.expr; this.is_call = s.is_call; this.target = s.target; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.expr = null; this.is_call = false; this.target = null; }
  static at(p: PLpgSQL_stmt_call, i: number): PLpgSQL_stmt_call { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["expr", 16, "ptr", 0], ["is_call", 24, "bool", 0], ["target", 32, "ptr", 0]];
}

/** COMMIT statement */
export class PLpgSQL_stmt_commit extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  chain: boolean = false;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.chain = s.chain; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.chain = false; }
  static at(p: PLpgSQL_stmt_commit, i: number): PLpgSQL_stmt_commit { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["chain", 12, "bool", 0]];
}

/** ROLLBACK statement */
export class PLpgSQL_stmt_rollback extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  chain: boolean = false;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.chain = s.chain; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.chain = false; }
  static at(p: PLpgSQL_stmt_rollback, i: number): PLpgSQL_stmt_rollback { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["chain", 12, "bool", 0]];
}

/** GET DIAGNOSTICS item */
export class PLpgSQL_diag_item extends Struct {
  /** id for diagnostic value desired */
  kind: PLpgSQL_getdiag_kind = 0;
  /** where to assign it */
  target: number = 0;
  $copy(s: any): void { this.kind = s.kind; this.target = s.target; }
  $clear(): void { this.kind = 0; this.target = 0; }
  static at(p: PLpgSQL_diag_item, i: number): PLpgSQL_diag_item { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["kind", 0, "e32", 0], ["target", 4, "i32", 0]];
}

/** GET DIAGNOSTICS statement */
export class PLpgSQL_stmt_getdiag extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** STACKED or CURRENT diagnostics area? */
  is_stacked: boolean = false;
  /** List of PLpgSQL_diag_item */
  diag_items: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.is_stacked = s.is_stacked; this.diag_items = s.diag_items; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.is_stacked = false; this.diag_items = null; }
  static at(p: PLpgSQL_stmt_getdiag, i: number): PLpgSQL_stmt_getdiag { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["is_stacked", 12, "bool", 0], ["diag_items", 16, "ptr", 0]];
}

/** IF statement */
export class PLpgSQL_stmt_if extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** boolean expression for THEN */
  cond: PLpgSQL_expr = null;
  /** List of statements */
  then_body: List = null;
  /** List of PLpgSQL_if_elsif structs */
  elsif_list: List = null;
  /** List of statements */
  else_body: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.cond = s.cond; this.then_body = s.then_body; this.elsif_list = s.elsif_list; this.else_body = s.else_body; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.cond = null; this.then_body = null; this.elsif_list = null; this.else_body = null; }
  static at(p: PLpgSQL_stmt_if, i: number): PLpgSQL_stmt_if { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["cond", 16, "ptr", 0], ["then_body", 24, "ptr", 0], ["elsif_list", 32, "ptr", 0], ["else_body", 40, "ptr", 0]];
}

/** one ELSIF arm of IF statement */
export class PLpgSQL_if_elsif extends Struct {
  lineno: number = 0;
  /** boolean expression for this case */
  cond: PLpgSQL_expr = null;
  /** List of statements */
  stmts: List = null;
  $copy(s: any): void { this.lineno = s.lineno; this.cond = s.cond; this.stmts = s.stmts; }
  $clear(): void { this.lineno = 0; this.cond = null; this.stmts = null; }
  static at(p: PLpgSQL_if_elsif, i: number): PLpgSQL_if_elsif { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lineno", 0, "i32", 0], ["cond", 8, "ptr", 0], ["stmts", 16, "ptr", 0]];
}

/** CASE statement */
export class PLpgSQL_stmt_case extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** test expression, or NULL if none */
  t_expr: PLpgSQL_expr = null;
  /** var to store test expression value into */
  t_varno: number = 0;
  /** List of PLpgSQL_case_when structs */
  case_when_list: List = null;
  /** flag needed because list could be empty */
  have_else: boolean = false;
  /** List of statements */
  else_stmts: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.t_expr = s.t_expr; this.t_varno = s.t_varno; this.case_when_list = s.case_when_list; this.have_else = s.have_else; this.else_stmts = s.else_stmts; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.t_expr = null; this.t_varno = 0; this.case_when_list = null; this.have_else = false; this.else_stmts = null; }
  static at(p: PLpgSQL_stmt_case, i: number): PLpgSQL_stmt_case { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["t_expr", 16, "ptr", 0], ["t_varno", 24, "i32", 0], ["case_when_list", 32, "ptr", 0], ["have_else", 40, "bool", 0], ["else_stmts", 48, "ptr", 0]];
}

/** one arm of CASE statement */
export class PLpgSQL_case_when extends Struct {
  lineno: number = 0;
  /** boolean expression for this case */
  expr: PLpgSQL_expr = null;
  /** List of statements */
  stmts: List = null;
  $copy(s: any): void { this.lineno = s.lineno; this.expr = s.expr; this.stmts = s.stmts; }
  $clear(): void { this.lineno = 0; this.expr = null; this.stmts = null; }
  static at(p: PLpgSQL_case_when, i: number): PLpgSQL_case_when { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["lineno", 0, "i32", 0], ["expr", 8, "ptr", 0], ["stmts", 16, "ptr", 0]];
}

/** Unconditional LOOP statement */
export class PLpgSQL_stmt_loop extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** List of statements */
  body: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.body = s.body; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.body = null; }
  static at(p: PLpgSQL_stmt_loop, i: number): PLpgSQL_stmt_loop { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["body", 24, "ptr", 0]];
}

/** WHILE cond LOOP statement */
export class PLpgSQL_stmt_while extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  cond: PLpgSQL_expr = null;
  /** List of statements */
  body: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.cond = s.cond; this.body = s.body; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.cond = null; this.body = null; }
  static at(p: PLpgSQL_stmt_while, i: number): PLpgSQL_stmt_while { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["cond", 24, "ptr", 0], ["body", 32, "ptr", 0]];
}

/** FOR statement with integer loopvar */
export class PLpgSQL_stmt_fori extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  var: PLpgSQL_var = null;
  lower: PLpgSQL_expr = null;
  upper: PLpgSQL_expr = null;
  /** NULL means default (ie, BY 1) */
  step: PLpgSQL_expr = null;
  reverse: number = 0;
  /** List of statements */
  body: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.var = s.var; this.lower = s.lower; this.upper = s.upper; this.step = s.step; this.reverse = s.reverse; this.body = s.body; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.var = null; this.lower = null; this.upper = null; this.step = null; this.reverse = 0; this.body = null; }
  static at(p: PLpgSQL_stmt_fori, i: number): PLpgSQL_stmt_fori { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 72;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["var", 24, "ptr", 0], ["lower", 32, "ptr", 0], ["upper", 40, "ptr", 0], ["step", 48, "ptr", 0], ["reverse", 56, "i32", 0], ["body", 64, "ptr", 0]];
}

/**
 * PLpgSQL_stmt_forq represents a FOR statement running over a SQL query.
 * It is the common supertype of PLpgSQL_stmt_fors, PLpgSQL_stmt_forc
 * and PLpgSQL_stmt_dynfors.
 */
export class PLpgSQL_stmt_forq extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** Loop variable (record or row) */
  var: PLpgSQL_variable = null;
  /** List of statements */
  body: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.var = s.var; this.body = s.body; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.var = null; this.body = null; }
  static at(p: PLpgSQL_stmt_forq, i: number): PLpgSQL_stmt_forq { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["var", 24, "ptr", 0], ["body", 32, "ptr", 0]];
}

/** FOR statement running over SELECT */
export class PLpgSQL_stmt_fors extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** Loop variable (record or row) */
  var: PLpgSQL_variable = null;
  /** List of statements */
  body: List = null;
  query: PLpgSQL_expr = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.var = s.var; this.body = s.body; this.query = s.query; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.var = null; this.body = null; this.query = null; }
  static at(p: PLpgSQL_stmt_fors, i: number): PLpgSQL_stmt_fors { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["var", 24, "ptr", 0], ["body", 32, "ptr", 0], ["query", 40, "ptr", 0]];
}

/** FOR statement running over cursor */
export class PLpgSQL_stmt_forc extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** Loop variable (record or row) */
  var: PLpgSQL_variable = null;
  /** List of statements */
  body: List = null;
  curvar: number = 0;
  /** cursor arguments if any */
  argquery: PLpgSQL_expr = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.var = s.var; this.body = s.body; this.curvar = s.curvar; this.argquery = s.argquery; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.var = null; this.body = null; this.curvar = 0; this.argquery = null; }
  static at(p: PLpgSQL_stmt_forc, i: number): PLpgSQL_stmt_forc { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["var", 24, "ptr", 0], ["body", 32, "ptr", 0], ["curvar", 40, "i32", 0], ["argquery", 48, "ptr", 0]];
}

/** FOR statement running over EXECUTE */
export class PLpgSQL_stmt_dynfors extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** Loop variable (record or row) */
  var: PLpgSQL_variable = null;
  /** List of statements */
  body: List = null;
  query: PLpgSQL_expr = null;
  /** USING expressions */
  params: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.var = s.var; this.body = s.body; this.query = s.query; this.params = s.params; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.var = null; this.body = null; this.query = null; this.params = null; }
  static at(p: PLpgSQL_stmt_dynfors, i: number): PLpgSQL_stmt_dynfors { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["var", 24, "ptr", 0], ["body", 32, "ptr", 0], ["query", 40, "ptr", 0], ["params", 48, "ptr", 0]];
}

/** FOREACH item in array loop */
export class PLpgSQL_stmt_foreach_a extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  label: Ptr = null;
  /** loop target variable */
  varno: number = 0;
  /** slice dimension, or 0 */
  slice: number = 0;
  /** array expression */
  expr: PLpgSQL_expr = null;
  /** List of statements */
  body: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.label = s.label; this.varno = s.varno; this.slice = s.slice; this.expr = s.expr; this.body = s.body; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.label = null; this.varno = 0; this.slice = 0; this.expr = null; this.body = null; }
  static at(p: PLpgSQL_stmt_foreach_a, i: number): PLpgSQL_stmt_foreach_a { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["label", 16, "ptr", 0], ["varno", 24, "i32", 0], ["slice", 28, "i32", 0], ["expr", 32, "ptr", 0], ["body", 40, "ptr", 0]];
}

/** OPEN a curvar */
export class PLpgSQL_stmt_open extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  curvar: number = 0;
  cursor_options: number = 0;
  argquery: PLpgSQL_expr = null;
  query: PLpgSQL_expr = null;
  dynquery: PLpgSQL_expr = null;
  /** USING expressions */
  params: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.curvar = s.curvar; this.cursor_options = s.cursor_options; this.argquery = s.argquery; this.query = s.query; this.dynquery = s.dynquery; this.params = s.params; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.curvar = 0; this.cursor_options = 0; this.argquery = null; this.query = null; this.dynquery = null; this.params = null; }
  static at(p: PLpgSQL_stmt_open, i: number): PLpgSQL_stmt_open { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["curvar", 12, "i32", 0], ["cursor_options", 16, "i32", 0], ["argquery", 24, "ptr", 0], ["query", 32, "ptr", 0], ["dynquery", 40, "ptr", 0], ["params", 48, "ptr", 0]];
}

/** FETCH or MOVE statement */
export class PLpgSQL_stmt_fetch extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** target (record or row) */
  target: PLpgSQL_variable = null;
  /** cursor variable to fetch from */
  curvar: number = 0;
  /** fetch direction */
  direction: FetchDirection = 0;
  /** count, if constant (expr is NULL) */
  how_many: number = 0;
  /** count, if expression */
  expr: PLpgSQL_expr = null;
  /** is this a fetch or move? */
  is_move: boolean = false;
  /** can return more than one row? */
  returns_multiple_rows: boolean = false;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.target = s.target; this.curvar = s.curvar; this.direction = s.direction; this.how_many = s.how_many; this.expr = s.expr; this.is_move = s.is_move; this.returns_multiple_rows = s.returns_multiple_rows; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.target = null; this.curvar = 0; this.direction = 0; this.how_many = 0; this.expr = null; this.is_move = false; this.returns_multiple_rows = false; }
  static at(p: PLpgSQL_stmt_fetch, i: number): PLpgSQL_stmt_fetch { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 56;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["target", 16, "ptr", 0], ["curvar", 24, "i32", 0], ["direction", 28, "e32", 0], ["how_many", 32, "n64", 0], ["expr", 40, "ptr", 0], ["is_move", 48, "bool", 0], ["returns_multiple_rows", 49, "bool", 0]];
}

/** CLOSE curvar */
export class PLpgSQL_stmt_close extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  curvar: number = 0;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.curvar = s.curvar; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.curvar = 0; }
  static at(p: PLpgSQL_stmt_close, i: number): PLpgSQL_stmt_close { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["curvar", 12, "i32", 0]];
}

/** EXIT or CONTINUE statement */
export class PLpgSQL_stmt_exit extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** Is this an exit or a continue? */
  is_exit: boolean = false;
  /** NULL if it's an unlabeled EXIT/CONTINUE */
  label: Ptr = null;
  cond: PLpgSQL_expr = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.is_exit = s.is_exit; this.label = s.label; this.cond = s.cond; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.is_exit = false; this.label = null; this.cond = null; }
  static at(p: PLpgSQL_stmt_exit, i: number): PLpgSQL_stmt_exit { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["is_exit", 12, "bool", 0], ["label", 16, "ptr", 0], ["cond", 24, "ptr", 0]];
}

/** RETURN statement */
export class PLpgSQL_stmt_return extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  expr: PLpgSQL_expr = null;
  retvarno: number = 0;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.expr = s.expr; this.retvarno = s.retvarno; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.expr = null; this.retvarno = 0; }
  static at(p: PLpgSQL_stmt_return, i: number): PLpgSQL_stmt_return { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["expr", 16, "ptr", 0], ["retvarno", 24, "i32", 0]];
}

/** RETURN NEXT statement */
export class PLpgSQL_stmt_return_next extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  expr: PLpgSQL_expr = null;
  retvarno: number = 0;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.expr = s.expr; this.retvarno = s.retvarno; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.expr = null; this.retvarno = 0; }
  static at(p: PLpgSQL_stmt_return_next, i: number): PLpgSQL_stmt_return_next { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["expr", 16, "ptr", 0], ["retvarno", 24, "i32", 0]];
}

/** RETURN QUERY statement */
export class PLpgSQL_stmt_return_query extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** if static query */
  query: PLpgSQL_expr = null;
  /** if dynamic query (RETURN QUERY EXECUTE) */
  dynquery: PLpgSQL_expr = null;
  /** USING arguments for dynamic query */
  params: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.query = s.query; this.dynquery = s.dynquery; this.params = s.params; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.query = null; this.dynquery = null; this.params = null; }
  static at(p: PLpgSQL_stmt_return_query, i: number): PLpgSQL_stmt_return_query { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["query", 16, "ptr", 0], ["dynquery", 24, "ptr", 0], ["params", 32, "ptr", 0]];
}

/** RAISE statement */
export class PLpgSQL_stmt_raise extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  elog_level: number = 0;
  /** condition name, SQLSTATE, or NULL */
  condname: Ptr = null;
  /** old-style message format literal, or NULL */
  message: Ptr = null;
  /** list of expressions for old-style message */
  params: List = null;
  /** list of PLpgSQL_raise_option */
  options: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.elog_level = s.elog_level; this.condname = s.condname; this.message = s.message; this.params = s.params; this.options = s.options; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.elog_level = 0; this.condname = null; this.message = null; this.params = null; this.options = null; }
  static at(p: PLpgSQL_stmt_raise, i: number): PLpgSQL_stmt_raise { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["elog_level", 12, "i32", 0], ["condname", 16, "ptr", 0], ["message", 24, "ptr", 0], ["params", 32, "ptr", 0], ["options", 40, "ptr", 0]];
}

/** RAISE statement option */
export class PLpgSQL_raise_option extends Struct {
  opt_type: PLpgSQL_raise_option_type = 0;
  expr: PLpgSQL_expr = null;
  $copy(s: any): void { this.opt_type = s.opt_type; this.expr = s.expr; }
  $clear(): void { this.opt_type = 0; this.expr = null; }
  static at(p: PLpgSQL_raise_option, i: number): PLpgSQL_raise_option { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["opt_type", 0, "e32", 0], ["expr", 8, "ptr", 0]];
}

/** ASSERT statement */
export class PLpgSQL_stmt_assert extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  cond: PLpgSQL_expr = null;
  message: PLpgSQL_expr = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.cond = s.cond; this.message = s.message; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.cond = null; this.message = null; }
  static at(p: PLpgSQL_stmt_assert, i: number): PLpgSQL_stmt_assert { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["cond", 16, "ptr", 0], ["message", 24, "ptr", 0]];
}

/** Generic SQL statement to execute */
export class PLpgSQL_stmt_execsql extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  sqlstmt: PLpgSQL_expr = null;
  /** is the stmt INSERT/UPDATE/DELETE/MERGE? */
  mod_stmt: boolean = false;
  /** is mod_stmt valid yet? */
  mod_stmt_set: boolean = false;
  /** INTO supplied? */
  into: boolean = false;
  /** INTO STRICT flag */
  strict: boolean = false;
  /** INTO target (record or row) */
  target: PLpgSQL_variable = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.sqlstmt = s.sqlstmt; this.mod_stmt = s.mod_stmt; this.mod_stmt_set = s.mod_stmt_set; this.into = s.into; this.strict = s.strict; this.target = s.target; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.sqlstmt = null; this.mod_stmt = false; this.mod_stmt_set = false; this.into = false; this.strict = false; this.target = null; }
  static at(p: PLpgSQL_stmt_execsql, i: number): PLpgSQL_stmt_execsql { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["sqlstmt", 16, "ptr", 0], ["mod_stmt", 24, "bool", 0], ["mod_stmt_set", 25, "bool", 0], ["into", 26, "bool", 0], ["strict", 27, "bool", 0], ["target", 32, "ptr", 0]];
}

/** Dynamic SQL string to execute */
export class PLpgSQL_stmt_dynexecute extends Struct {
  cmd_type: PLpgSQL_stmt_type = 0;
  lineno: number = 0;
  stmtid: number = 0;
  /** string expression */
  query: PLpgSQL_expr = null;
  /** INTO supplied? */
  into: boolean = false;
  /** INTO STRICT flag */
  strict$v: boolean = false;
  strict$p: Arr<boolean> = null;
  get strict(): boolean { const p = this.strict$p; return p === null ? this.strict$v : p[0]; }
  set strict(v: boolean) { const p = this.strict$p; if (p === null) this.strict$v = v; else p[0] = v; }
  get strict$(): Arr<boolean> { return (this.strict$p ??= fieldBox(this.strict$v, "bool")); }
  /** INTO target (record or row) */
  target$v: PLpgSQL_variable = null;
  target$p: Arr<PLpgSQL_variable> = null;
  get target(): PLpgSQL_variable { const p = this.target$p; return p === null ? this.target$v : p[0]; }
  set target(v: PLpgSQL_variable) { const p = this.target$p; if (p === null) this.target$v = v; else p[0] = v; }
  get target$(): Arr<PLpgSQL_variable> { return (this.target$p ??= fieldBox(this.target$v, "ptr")); }
  /** USING expressions */
  params: List = null;
  $copy(s: any): void { this.cmd_type = s.cmd_type; this.lineno = s.lineno; this.stmtid = s.stmtid; this.query = s.query; this.into = s.into; this.strict = s.strict; this.target = s.target; this.params = s.params; }
  $clear(): void { this.cmd_type = 0; this.lineno = 0; this.stmtid = 0; this.query = null; this.into = false; this.strict = false; this.target = null; this.params = null; }
  static at(p: PLpgSQL_stmt_dynexecute, i: number): PLpgSQL_stmt_dynexecute { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["cmd_type", 0, "e32", 0], ["lineno", 4, "i32", 0], ["stmtid", 8, "u32", 0], ["query", 16, "ptr", 0], ["into", 24, "bool", 0], ["strict", 25, "bool", 0], ["target", 32, "ptr", 0], ["params", 40, "ptr", 0]];
}

/** Complete compiled function */
export class PLpgSQL_function extends bare(CachedFunction) {
  fn_signature: Ptr = null;
  fn_oid: Oid = 0;
  fn_is_trigger: PLpgSQL_trigtype = 0;
  fn_input_collation: Oid = 0;
  fn_cxt: MemoryContextData = null;
  fn_rettype: Oid = 0;
  fn_rettyplen: number = 0;
  fn_retbyval: boolean = false;
  fn_retistuple: boolean = false;
  fn_retisdomain: boolean = false;
  fn_retset: boolean = false;
  fn_readonly: boolean = false;
  fn_prokind: number = 0;
  fn_nargs: number = 0;
  fn_argvarnos: Arr<number> = numbers(Int32Array, 100);
  out_param_varno: number = 0;
  found_varno: number = 0;
  new_varno: number = 0;
  old_varno: number = 0;
  resolve_option: PLpgSQL_resolve_option = 0;
  print_strict_params: boolean = false;
  extra_warnings: number = 0;
  extra_errors: number = 0;
  ndatums: number = 0;
  datums: Arr<PLpgSQL_datum> = null;
  /** space for locally instantiated datums */
  copiable_size: number = 0;
  action$v: PLpgSQL_stmt_block = null;
  action$p: Arr<PLpgSQL_stmt_block> = null;
  get action(): PLpgSQL_stmt_block { const p = this.action$p; return p === null ? this.action$v : p[0]; }
  set action(v: PLpgSQL_stmt_block) { const p = this.action$p; if (p === null) this.action$v = v; else p[0] = v; }
  get action$(): Arr<PLpgSQL_stmt_block> { return (this.action$p ??= fieldBox(this.action$v, "ptr")); }
  /** counter for assigning stmtids */
  nstatements: number = 0;
  /** contains CALL or DO? */
  requires_procedure_resowner: boolean = false;
  /** contains BEGIN...EXCEPTION? */
  has_exception_block: boolean = false;
  cur_estate: PLpgSQL_execstate = null;
  constructor() { super(); this.fn_hashkey = null; this.fn_xmin = 0; this.fn_tid = ItemPointerData.alloc(); this.dcallback = null; this.use_count = 0n; }
  $copy(s: any): void { super.$copy(s); this.fn_signature = s.fn_signature; this.fn_oid = s.fn_oid; this.fn_is_trigger = s.fn_is_trigger; this.fn_input_collation = s.fn_input_collation; this.fn_cxt = s.fn_cxt; this.fn_rettype = s.fn_rettype; this.fn_rettyplen = s.fn_rettyplen; this.fn_retbyval = s.fn_retbyval; this.fn_retistuple = s.fn_retistuple; this.fn_retisdomain = s.fn_retisdomain; this.fn_retset = s.fn_retset; this.fn_readonly = s.fn_readonly; this.fn_prokind = s.fn_prokind; this.fn_nargs = s.fn_nargs; setArr(this.fn_argvarnos, s.fn_argvarnos, 100); this.out_param_varno = s.out_param_varno; this.found_varno = s.found_varno; this.new_varno = s.new_varno; this.old_varno = s.old_varno; this.resolve_option = s.resolve_option; this.print_strict_params = s.print_strict_params; this.extra_warnings = s.extra_warnings; this.extra_errors = s.extra_errors; this.ndatums = s.ndatums; this.datums = s.datums; this.copiable_size = s.copiable_size; this.action = s.action; this.nstatements = s.nstatements; this.requires_procedure_resowner = s.requires_procedure_resowner; this.has_exception_block = s.has_exception_block; this.cur_estate = s.cur_estate; }
  $clear(): void { super.$clear(); this.fn_signature = null; this.fn_oid = 0; this.fn_is_trigger = 0; this.fn_input_collation = 0; this.fn_cxt = null; this.fn_rettype = 0; this.fn_rettyplen = 0; this.fn_retbyval = false; this.fn_retistuple = false; this.fn_retisdomain = false; this.fn_retset = false; this.fn_readonly = false; this.fn_prokind = 0; this.fn_nargs = 0; zeroArr(this.fn_argvarnos, "i32", 100, null); this.out_param_varno = 0; this.found_varno = 0; this.new_varno = 0; this.old_varno = 0; this.resolve_option = 0; this.print_strict_params = false; this.extra_warnings = 0; this.extra_errors = 0; this.ndatums = 0; this.datums = null; this.copiable_size = 0; this.action = null; this.nstatements = 0; this.requires_procedure_resowner = false; this.has_exception_block = false; this.cur_estate = null; }
  static at(p: PLpgSQL_function, i: number): PLpgSQL_function { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 568;
  static $layout: Layout = [["fn_signature", 40, "ptr", 0], ["fn_oid", 48, "u32", 0], ["fn_is_trigger", 52, "e32", 0], ["fn_input_collation", 56, "u32", 0], ["fn_cxt", 64, "ptr", 0], ["fn_rettype", 72, "u32", 0], ["fn_rettyplen", 76, "i32", 0], ["fn_retbyval", 80, "bool", 0], ["fn_retistuple", 81, "bool", 0], ["fn_retisdomain", 82, "bool", 0], ["fn_retset", 83, "bool", 0], ["fn_readonly", 84, "bool", 0], ["fn_prokind", 85, "i8", 0], ["fn_nargs", 88, "i32", 0], ["fn_argvarnos", 92, "i32[]", 100], ["out_param_varno", 492, "i32", 0], ["found_varno", 496, "i32", 0], ["new_varno", 500, "i32", 0], ["old_varno", 504, "i32", 0], ["resolve_option", 508, "e32", 0], ["print_strict_params", 512, "bool", 0], ["extra_warnings", 516, "i32", 0], ["extra_errors", 520, "i32", 0], ["ndatums", 524, "i32", 0], ["datums", 528, "ptr", 0], ["copiable_size", 536, "un64", 0], ["action", 544, "ptr", 0], ["nstatements", 552, "u32", 0], ["requires_procedure_resowner", 556, "bool", 0], ["has_exception_block", 557, "bool", 0], ["cur_estate", 560, "ptr", 0]];
}

/** Runtime execution data */
export class PLpgSQL_execstate extends Struct {
  /** function being executed */
  func: PLpgSQL_function = null;
  /** if regular trigger, data about firing */
  trigdata: TriggerData = null;
  /** if event trigger, data about firing */
  evtrigdata: EventTriggerData = null;
  retval$v: Datum = 0;
  retval$p: Arr<Datum> = null;
  get retval(): Datum { const p = this.retval$p; return p === null ? this.retval$v : p[0]; }
  set retval(v: Datum) { const p = this.retval$p; if (p === null) this.retval$v = v; else p[0] = v; }
  get retval$(): Arr<Datum> { return (this.retval$p ??= fieldBox(this.retval$v, "datum")); }
  retisnull$v: boolean = false;
  retisnull$p: Arr<boolean> = null;
  get retisnull(): boolean { const p = this.retisnull$p; return p === null ? this.retisnull$v : p[0]; }
  set retisnull(v: boolean) { const p = this.retisnull$p; if (p === null) this.retisnull$v = v; else p[0] = v; }
  get retisnull$(): Arr<boolean> { return (this.retisnull$p ??= fieldBox(this.retisnull$v, "bool")); }
  /** type of current retval */
  rettype$v: Oid = 0;
  rettype$p: Arr<Oid> = null;
  get rettype(): Oid { const p = this.rettype$p; return p === null ? this.rettype$v : p[0]; }
  set rettype(v: Oid) { const p = this.rettype$p; if (p === null) this.rettype$v = v; else p[0] = v; }
  get rettype$(): Arr<Oid> { return (this.rettype$p ??= fieldBox(this.rettype$v, "u32")); }
  /** info about declared function rettype */
  fn_rettype: Oid = 0;
  retistuple: boolean = false;
  retisset: boolean = false;
  readonly_func: boolean = false;
  atomic: boolean = false;
  exitlabel: Ptr = null;
  /** current exception handler's error */
  cur_error: ErrorData = null;
  /** SRFs accumulate results here */
  tuple_store: Tuplestorestate = null;
  /** descriptor for tuples in tuple_store */
  tuple_store_desc: TupleDescData = null;
  tuple_store_cxt: MemoryContextData = null;
  tuple_store_owner: ResourceOwnerData = null;
  rsi: ReturnSetInfo = null;
  found_varno: number = 0;
  ndatums: number = 0;
  datums: Arr<PLpgSQL_datum> = null;
  datum_context: MemoryContextData = null;
  paramLI: ParamListInfoData = null;
  simple_eval_estate: EState = null;
  simple_eval_resowner: ResourceOwnerData = null;
  procedure_resowner: ResourceOwnerData = null;
  cast_hash: HTAB = null;
  /** current stmt context, or NULL if none */
  stmt_mcontext: MemoryContextData = null;
  /** parent of current context */
  stmt_mcontext_parent: MemoryContextData = null;
  eval_tuptable: SPITupleTable = null;
  eval_processed: bigint = 0n;
  /** for executing simple expressions */
  eval_econtext: ExprContext = null;
  /** current stmt */
  err_stmt: PLpgSQL_stmt = null;
  /** current variable, if in a DECLARE section */
  err_var: PLpgSQL_variable = null;
  /** additional state info */
  err_text: Ptr = null;
  /** reserved for use by optional plugin */
  plugin_info: any = null;
  $copy(s: any): void { this.func = s.func; this.trigdata = s.trigdata; this.evtrigdata = s.evtrigdata; this.retval = s.retval; this.retisnull = s.retisnull; this.rettype = s.rettype; this.fn_rettype = s.fn_rettype; this.retistuple = s.retistuple; this.retisset = s.retisset; this.readonly_func = s.readonly_func; this.atomic = s.atomic; this.exitlabel = s.exitlabel; this.cur_error = s.cur_error; this.tuple_store = s.tuple_store; this.tuple_store_desc = s.tuple_store_desc; this.tuple_store_cxt = s.tuple_store_cxt; this.tuple_store_owner = s.tuple_store_owner; this.rsi = s.rsi; this.found_varno = s.found_varno; this.ndatums = s.ndatums; this.datums = s.datums; this.datum_context = s.datum_context; this.paramLI = s.paramLI; this.simple_eval_estate = s.simple_eval_estate; this.simple_eval_resowner = s.simple_eval_resowner; this.procedure_resowner = s.procedure_resowner; this.cast_hash = s.cast_hash; this.stmt_mcontext = s.stmt_mcontext; this.stmt_mcontext_parent = s.stmt_mcontext_parent; this.eval_tuptable = s.eval_tuptable; this.eval_processed = s.eval_processed; this.eval_econtext = s.eval_econtext; this.err_stmt = s.err_stmt; this.err_var = s.err_var; this.err_text = s.err_text; this.plugin_info = s.plugin_info; }
  $clear(): void { this.func = null; this.trigdata = null; this.evtrigdata = null; this.retval = 0; this.retisnull = false; this.rettype = 0; this.fn_rettype = 0; this.retistuple = false; this.retisset = false; this.readonly_func = false; this.atomic = false; this.exitlabel = null; this.cur_error = null; this.tuple_store = null; this.tuple_store_desc = null; this.tuple_store_cxt = null; this.tuple_store_owner = null; this.rsi = null; this.found_varno = 0; this.ndatums = 0; this.datums = null; this.datum_context = null; this.paramLI = null; this.simple_eval_estate = null; this.simple_eval_resowner = null; this.procedure_resowner = null; this.cast_hash = null; this.stmt_mcontext = null; this.stmt_mcontext_parent = null; this.eval_tuptable = null; this.eval_processed = 0n; this.eval_econtext = null; this.err_stmt = null; this.err_var = null; this.err_text = null; this.plugin_info = null; }
  static at(p: PLpgSQL_execstate, i: number): PLpgSQL_execstate { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 240;
  static $layout: Layout = [["func", 0, "ptr", 0], ["trigdata", 8, "ptr", 0], ["evtrigdata", 16, "ptr", 0], ["retval", 24, "datum", 0], ["retisnull", 32, "bool", 0], ["rettype", 36, "u32", 0], ["fn_rettype", 40, "u32", 0], ["retistuple", 44, "bool", 0], ["retisset", 45, "bool", 0], ["readonly_func", 46, "bool", 0], ["atomic", 47, "bool", 0], ["exitlabel", 48, "ptr", 0], ["cur_error", 56, "ptr", 0], ["tuple_store", 64, "ptr", 0], ["tuple_store_desc", 72, "ptr", 0], ["tuple_store_cxt", 80, "ptr", 0], ["tuple_store_owner", 88, "ptr", 0], ["rsi", 96, "ptr", 0], ["found_varno", 104, "i32", 0], ["ndatums", 108, "i32", 0], ["datums", 112, "ptr", 0], ["datum_context", 120, "ptr", 0], ["paramLI", 128, "ptr", 0], ["simple_eval_estate", 136, "ptr", 0], ["simple_eval_resowner", 144, "ptr", 0], ["procedure_resowner", 152, "ptr", 0], ["cast_hash", 160, "ptr", 0], ["stmt_mcontext", 168, "ptr", 0], ["stmt_mcontext_parent", 176, "ptr", 0], ["eval_tuptable", 184, "ptr", 0], ["eval_processed", 192, "u64", 0], ["eval_econtext", 200, "ptr", 0], ["err_stmt", 208, "ptr", 0], ["err_var", 216, "ptr", 0], ["err_text", 224, "ptr", 0], ["plugin_info", 232, "ptr", 0]];
}

/**
 * A PLpgSQL_plugin structure represents an instrumentation plugin.
 * To instrument PL/pgSQL, a plugin library must access the rendezvous
 * variable "PLpgSQL_plugin" and set it to point to a PLpgSQL_plugin struct.
 * Typically the struct could just be static data in the plugin library.
 * We expect that a plugin would do this at library load time (_PG_init()).
 *
 * This structure is basically a collection of function pointers --- at
 * various interesting points in pl_exec.c, we call these functions
 * (if the pointers are non-NULL) to give the plugin a chance to watch
 * what we are doing.
 *
 * func_setup is called when we start a function, before we've initialized
 * the local variables defined by the function.
 *
 * func_beg is called when we start a function, after we've initialized
 * the local variables.
 *
 * func_end is called at the end of a function.
 *
 * stmt_beg and stmt_end are called before and after (respectively) each
 * statement.
 *
 * Also, immediately before any call to func_setup, PL/pgSQL fills in the
 * remaining fields with pointers to some of its own functions, allowing the
 * plugin to invoke those functions conveniently.  The exposed functions are:
 *   plpgsql_exec_error_callback
 *   exec_assign_expr
 *   exec_assign_value
 *   exec_eval_datum
 *   exec_cast_value
 * (plpgsql_exec_error_callback is not actually meant to be called by the
 * plugin, but rather to allow it to identify PL/pgSQL error context stack
 * frames.  The others are useful for debugger-like plugins to examine and
 * set variables.)
 */
export class PLpgSQL_plugin extends Struct {
  func_setup: (a0: PLpgSQL_execstate, a1: PLpgSQL_function) => void = null;
  func_beg: (a0: PLpgSQL_execstate, a1: PLpgSQL_function) => void = null;
  func_end: (a0: PLpgSQL_execstate, a1: PLpgSQL_function) => void = null;
  stmt_beg: (a0: PLpgSQL_execstate, a1: PLpgSQL_stmt) => void = null;
  stmt_end: (a0: PLpgSQL_execstate, a1: PLpgSQL_stmt) => void = null;
  error_callback: (a0: any) => void = null;
  assign_expr: (a0: PLpgSQL_execstate, a1: PLpgSQL_datum, a2: PLpgSQL_expr) => void = null;
  assign_value: (a0: PLpgSQL_execstate, a1: PLpgSQL_datum, a2: Datum, a3: boolean, a4: Oid, a5: number) => void = null;
  eval_datum: (a0: PLpgSQL_execstate, a1: PLpgSQL_datum, a2: Arr<Oid>, a3: Arr<number>, a4: Arr<Datum>, a5: Arr<boolean>) => void = null;
  cast_value: (a0: PLpgSQL_execstate, a1: Datum, a2: Arr<boolean>, a3: Oid, a4: number, a5: Oid, a6: number) => Datum = null;
  $copy(s: any): void { this.func_setup = s.func_setup; this.func_beg = s.func_beg; this.func_end = s.func_end; this.stmt_beg = s.stmt_beg; this.stmt_end = s.stmt_end; this.error_callback = s.error_callback; this.assign_expr = s.assign_expr; this.assign_value = s.assign_value; this.eval_datum = s.eval_datum; this.cast_value = s.cast_value; }
  $clear(): void { this.func_setup = null; this.func_beg = null; this.func_end = null; this.stmt_beg = null; this.stmt_end = null; this.error_callback = null; this.assign_expr = null; this.assign_value = null; this.eval_datum = null; this.cast_value = null; }
  static at(p: PLpgSQL_plugin, i: number): PLpgSQL_plugin { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["func_setup", 0, "ptr", 0], ["func_beg", 8, "ptr", 0], ["func_end", 16, "ptr", 0], ["stmt_beg", 24, "ptr", 0], ["stmt_end", 32, "ptr", 0], ["error_callback", 40, "ptr", 0], ["assign_expr", 48, "ptr", 0], ["assign_value", 56, "ptr", 0], ["eval_datum", 64, "ptr", 0], ["cast_value", 72, "ptr", 0]];
}

export class PLword extends Struct {
  /** palloc'd converted identifier */
  ident: Ptr = null;
  /** Was it double-quoted? */
  quoted: boolean = false;
  $copy(s: any): void { this.ident = s.ident; this.quoted = s.quoted; }
  $clear(): void { this.ident = null; this.quoted = false; }
  static at(p: PLword, i: number): PLword { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["ident", 0, "ptr", 0], ["quoted", 8, "bool", 0]];
}

export class PLcword extends Struct {
  /** composite identifiers (list of String) */
  idents: List = null;
  $copy(s: any): void { this.idents = s.idents; }
  $clear(): void { this.idents = null; }
  static at(p: PLcword, i: number): PLcword { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["idents", 0, "ptr", 0]];
}

export class PLwdatum extends Struct {
  /** referenced variable */
  datum: PLpgSQL_datum = null;
  /** valid if simple name */
  ident: Ptr = null;
  quoted: boolean = false;
  /** valid if composite name */
  idents: List = null;
  $copy(s: any): void { this.datum = s.datum; this.ident = s.ident; this.quoted = s.quoted; this.idents = s.idents; }
  $clear(): void { this.datum = null; this.ident = null; this.quoted = false; this.idents = null; }
  static at(p: PLwdatum, i: number): PLwdatum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["datum", 0, "ptr", 0], ["ident", 8, "ptr", 0], ["quoted", 16, "bool", 0], ["idents", 24, "ptr", 0]];
}
