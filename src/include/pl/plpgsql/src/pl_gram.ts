import { Arr, Layout, Ptr, Struct, elemAt, fieldBox } from '../../../../runtime/c.ts';
import type { List } from '../../../nodes/pg_list.ts';
import type { Oid } from '../../../postgres_ext.ts';
import type { PLpgSQL_case_when, PLpgSQL_condition, PLpgSQL_datum, PLpgSQL_diag_item, PLpgSQL_exception, PLpgSQL_exception_block, PLpgSQL_expr, PLpgSQL_nsitem, PLpgSQL_stmt, PLpgSQL_stmt_fetch, PLpgSQL_type, PLpgSQL_var } from '../../../../pl/plpgsql/src/plpgsql.ts';

/** Token kinds. */

export type yytokentype = number;
export const YYEMPTY: number = -2;
export const YYEOF: number = 0;
export const YYerror: number = 256;
export const YYUNDEF: number = 257;
export const IDENT: number = 258;
export const UIDENT: number = 259;
export const FCONST: number = 260;
export const SCONST: number = 261;
export const USCONST: number = 262;
export const BCONST: number = 263;
export const XCONST: number = 264;
export const Op: number = 265;
export const ICONST: number = 266;
export const PARAM: number = 267;
export const TYPECAST: number = 268;
export const DOT_DOT: number = 269;
export const COLON_EQUALS: number = 270;
export const EQUALS_GREATER: number = 271;
export const LESS_EQUALS: number = 272;
export const GREATER_EQUALS: number = 273;
export const NOT_EQUALS: number = 274;
export const T_WORD: number = 275;
export const T_CWORD: number = 276;
export const T_DATUM: number = 277;
export const LESS_LESS: number = 278;
export const GREATER_GREATER: number = 279;
export const K_ABSOLUTE: number = 280;
export const K_ALIAS: number = 281;
export const K_ALL: number = 282;
export const K_AND: number = 283;
export const K_ARRAY: number = 284;
export const K_ASSERT: number = 285;
export const K_BACKWARD: number = 286;
export const K_BEGIN: number = 287;
export const K_BY: number = 288;
export const K_CALL: number = 289;
export const K_CASE: number = 290;
export const K_CHAIN: number = 291;
export const K_CLOSE: number = 292;
export const K_COLLATE: number = 293;
export const K_COLUMN: number = 294;
export const K_COLUMN_NAME: number = 295;
export const K_COMMIT: number = 296;
export const K_CONSTANT: number = 297;
export const K_CONSTRAINT: number = 298;
export const K_CONSTRAINT_NAME: number = 299;
export const K_CONTINUE: number = 300;
export const K_CURRENT: number = 301;
export const K_CURSOR: number = 302;
export const K_DATATYPE: number = 303;
export const K_DEBUG: number = 304;
export const K_DECLARE: number = 305;
export const K_DEFAULT: number = 306;
export const K_DETAIL: number = 307;
export const K_DIAGNOSTICS: number = 308;
export const K_DO: number = 309;
export const K_DUMP: number = 310;
export const K_ELSE: number = 311;
export const K_ELSIF: number = 312;
export const K_END: number = 313;
export const K_ERRCODE: number = 314;
export const K_ERROR: number = 315;
export const K_EXCEPTION: number = 316;
export const K_EXECUTE: number = 317;
export const K_EXIT: number = 318;
export const K_FETCH: number = 319;
export const K_FIRST: number = 320;
export const K_FOR: number = 321;
export const K_FOREACH: number = 322;
export const K_FORWARD: number = 323;
export const K_FROM: number = 324;
export const K_GET: number = 325;
export const K_HINT: number = 326;
export const K_IF: number = 327;
export const K_IMPORT: number = 328;
export const K_IN: number = 329;
export const K_INFO: number = 330;
export const K_INSERT: number = 331;
export const K_INTO: number = 332;
export const K_IS: number = 333;
export const K_LAST: number = 334;
export const K_LOG: number = 335;
export const K_LOOP: number = 336;
export const K_MERGE: number = 337;
export const K_MESSAGE: number = 338;
export const K_MESSAGE_TEXT: number = 339;
export const K_MOVE: number = 340;
export const K_NEXT: number = 341;
export const K_NO: number = 342;
export const K_NOT: number = 343;
export const K_NOTICE: number = 344;
export const K_NULL: number = 345;
export const K_OPEN: number = 346;
export const K_OPTION: number = 347;
export const K_OR: number = 348;
export const K_PERFORM: number = 349;
export const K_PG_CONTEXT: number = 350;
export const K_PG_DATATYPE_NAME: number = 351;
export const K_PG_EXCEPTION_CONTEXT: number = 352;
export const K_PG_EXCEPTION_DETAIL: number = 353;
export const K_PG_EXCEPTION_HINT: number = 354;
export const K_PG_ROUTINE_OID: number = 355;
export const K_PRINT_STRICT_PARAMS: number = 356;
export const K_PRIOR: number = 357;
export const K_QUERY: number = 358;
export const K_RAISE: number = 359;
export const K_RELATIVE: number = 360;
export const K_RETURN: number = 361;
export const K_RETURNED_SQLSTATE: number = 362;
export const K_REVERSE: number = 363;
export const K_ROLLBACK: number = 364;
export const K_ROW_COUNT: number = 365;
export const K_ROWTYPE: number = 366;
export const K_SCHEMA: number = 367;
export const K_SCHEMA_NAME: number = 368;
export const K_SCROLL: number = 369;
export const K_SLICE: number = 370;
export const K_SQLSTATE: number = 371;
export const K_STACKED: number = 372;
export const K_STRICT: number = 373;
export const K_TABLE: number = 374;
export const K_TABLE_NAME: number = 375;
export const K_THEN: number = 376;
export const K_TO: number = 377;
export const K_TYPE: number = 378;
export const K_USE_COLUMN: number = 379;
export const K_USE_VARIABLE: number = 380;
export const K_USING: number = 381;
export const K_VARIABLE_CONFLICT: number = 382;
export const K_WARNING: number = 383;
export const K_WHEN: number = 384;
export const K_WHILE: number = 385;

/** Value type. */
export class YYSTYPE extends Struct {
  /** for integer literals */
  ival: number = 0;
  /** for identifiers and non-integer literals */
  str: Ptr = null;
  /** canonical spelling of keywords */
  get keyword(): Ptr { return this.str; }
  set keyword(v: Ptr) { this.str = v; }
  /** palloc'd converted identifier */
  ident: Ptr = null;
  /** Was it double-quoted? */
  quoted: boolean = false;
  /** composite identifiers (list of String) */
  idents: List = null;
  /** referenced variable */
  datum: PLpgSQL_datum = null;
  boolean$v: boolean = false;
  boolean$p: Arr<boolean> = null;
  get boolean(): boolean { const p = this.boolean$p; return p === null ? this.boolean$v : p[0]; }
  set boolean(v: boolean) { const p = this.boolean$p; if (p === null) this.boolean$v = v; else p[0] = v; }
  get boolean$(): Arr<boolean> { return (this.boolean$p ??= fieldBox(this.boolean$v, "bool")); }
  oid$v: Oid = 0;
  oid$p: Arr<Oid> = null;
  get oid(): Oid { const p = this.oid$p; return p === null ? this.oid$v : p[0]; }
  set oid(v: Oid) { const p = this.oid$p; if (p === null) this.oid$v = v; else p[0] = v; }
  get oid$(): Arr<Oid> { return (this.oid$p ??= fieldBox(this.oid$v, "u32")); }
  name: Ptr = null;
  lineno: number = 0;
  scalar: PLpgSQL_datum = null;
  row: PLpgSQL_datum = null;
  label: Ptr = null;
  n_initvars: number = 0;
  initvarnos$v: Arr<number> = null;
  initvarnos$p: Arr<Arr<number>> = null;
  get initvarnos(): Arr<number> { const p = this.initvarnos$p; return p === null ? this.initvarnos$v : p[0]; }
  set initvarnos(v: Arr<number>) { const p = this.initvarnos$p; if (p === null) this.initvarnos$v = v; else p[0] = v; }
  get initvarnos$(): Arr<Arr<number>> { return (this.initvarnos$p ??= fieldBox(this.initvarnos$v, "ptr")); }
  stmts: List = null;
  end_label: Ptr = null;
  end_label_location: number = 0;
  list$v: List = null;
  list$p: Arr<List> = null;
  get list(): List { const p = this.list$p; return p === null ? this.list$v : p[0]; }
  set list(v: List) { const p = this.list$p; if (p === null) this.list$v = v; else p[0] = v; }
  get list$(): Arr<List> { return (this.list$p ??= fieldBox(this.list$v, "ptr")); }
  dtype$v: PLpgSQL_type = null;
  dtype$p: Arr<PLpgSQL_type> = null;
  get dtype(): PLpgSQL_type { const p = this.dtype$p; return p === null ? this.dtype$v : p[0]; }
  set dtype(v: PLpgSQL_type) { const p = this.dtype$p; if (p === null) this.dtype$v = v; else p[0] = v; }
  get dtype$(): Arr<PLpgSQL_type> { return (this.dtype$p ??= fieldBox(this.dtype$v, "ptr")); }
  var$v: PLpgSQL_var = null;
  var$p: Arr<PLpgSQL_var> = null;
  get var(): PLpgSQL_var { const p = this.var$p; return p === null ? this.var$v : p[0]; }
  set var(v: PLpgSQL_var) { const p = this.var$p; if (p === null) this.var$v = v; else p[0] = v; }
  get var$(): Arr<PLpgSQL_var> { return (this.var$p ??= fieldBox(this.var$v, "ptr")); }
  expr$v: PLpgSQL_expr = null;
  expr$p: Arr<PLpgSQL_expr> = null;
  get expr(): PLpgSQL_expr { const p = this.expr$p; return p === null ? this.expr$v : p[0]; }
  set expr(v: PLpgSQL_expr) { const p = this.expr$p; if (p === null) this.expr$v = v; else p[0] = v; }
  get expr$(): Arr<PLpgSQL_expr> { return (this.expr$p ??= fieldBox(this.expr$v, "ptr")); }
  stmt$v: PLpgSQL_stmt = null;
  stmt$p: Arr<PLpgSQL_stmt> = null;
  get stmt(): PLpgSQL_stmt { const p = this.stmt$p; return p === null ? this.stmt$v : p[0]; }
  set stmt(v: PLpgSQL_stmt) { const p = this.stmt$p; if (p === null) this.stmt$v = v; else p[0] = v; }
  get stmt$(): Arr<PLpgSQL_stmt> { return (this.stmt$p ??= fieldBox(this.stmt$v, "ptr")); }
  condition$v: PLpgSQL_condition = null;
  condition$p: Arr<PLpgSQL_condition> = null;
  get condition(): PLpgSQL_condition { const p = this.condition$p; return p === null ? this.condition$v : p[0]; }
  set condition(v: PLpgSQL_condition) { const p = this.condition$p; if (p === null) this.condition$v = v; else p[0] = v; }
  get condition$(): Arr<PLpgSQL_condition> { return (this.condition$p ??= fieldBox(this.condition$v, "ptr")); }
  exception$v: PLpgSQL_exception = null;
  exception$p: Arr<PLpgSQL_exception> = null;
  get exception(): PLpgSQL_exception { const p = this.exception$p; return p === null ? this.exception$v : p[0]; }
  set exception(v: PLpgSQL_exception) { const p = this.exception$p; if (p === null) this.exception$v = v; else p[0] = v; }
  get exception$(): Arr<PLpgSQL_exception> { return (this.exception$p ??= fieldBox(this.exception$v, "ptr")); }
  exception_block$v: PLpgSQL_exception_block = null;
  exception_block$p: Arr<PLpgSQL_exception_block> = null;
  get exception_block(): PLpgSQL_exception_block { const p = this.exception_block$p; return p === null ? this.exception_block$v : p[0]; }
  set exception_block(v: PLpgSQL_exception_block) { const p = this.exception_block$p; if (p === null) this.exception_block$v = v; else p[0] = v; }
  get exception_block$(): Arr<PLpgSQL_exception_block> { return (this.exception_block$p ??= fieldBox(this.exception_block$v, "ptr")); }
  nsitem$v: PLpgSQL_nsitem = null;
  nsitem$p: Arr<PLpgSQL_nsitem> = null;
  get nsitem(): PLpgSQL_nsitem { const p = this.nsitem$p; return p === null ? this.nsitem$v : p[0]; }
  set nsitem(v: PLpgSQL_nsitem) { const p = this.nsitem$p; if (p === null) this.nsitem$v = v; else p[0] = v; }
  get nsitem$(): Arr<PLpgSQL_nsitem> { return (this.nsitem$p ??= fieldBox(this.nsitem$v, "ptr")); }
  diagitem$v: PLpgSQL_diag_item = null;
  diagitem$p: Arr<PLpgSQL_diag_item> = null;
  get diagitem(): PLpgSQL_diag_item { const p = this.diagitem$p; return p === null ? this.diagitem$v : p[0]; }
  set diagitem(v: PLpgSQL_diag_item) { const p = this.diagitem$p; if (p === null) this.diagitem$v = v; else p[0] = v; }
  get diagitem$(): Arr<PLpgSQL_diag_item> { return (this.diagitem$p ??= fieldBox(this.diagitem$v, "ptr")); }
  fetch$v: PLpgSQL_stmt_fetch = null;
  fetch$p: Arr<PLpgSQL_stmt_fetch> = null;
  get fetch(): PLpgSQL_stmt_fetch { const p = this.fetch$p; return p === null ? this.fetch$v : p[0]; }
  set fetch(v: PLpgSQL_stmt_fetch) { const p = this.fetch$p; if (p === null) this.fetch$v = v; else p[0] = v; }
  get fetch$(): Arr<PLpgSQL_stmt_fetch> { return (this.fetch$p ??= fieldBox(this.fetch$v, "ptr")); }
  casewhen$v: PLpgSQL_case_when = null;
  casewhen$p: Arr<PLpgSQL_case_when> = null;
  get casewhen(): PLpgSQL_case_when { const p = this.casewhen$p; return p === null ? this.casewhen$v : p[0]; }
  set casewhen(v: PLpgSQL_case_when) { const p = this.casewhen$p; if (p === null) this.casewhen$v = v; else p[0] = v; }
  get casewhen$(): Arr<PLpgSQL_case_when> { return (this.casewhen$p ??= fieldBox(this.casewhen$v, "ptr")); }
  $copy(s: any): void { this.ival = s.ival; this.str = s.str; this.ident = s.ident; this.quoted = s.quoted; this.idents = s.idents; this.datum = s.datum; this.boolean = s.boolean; this.oid = s.oid; this.name = s.name; this.lineno = s.lineno; this.scalar = s.scalar; this.row = s.row; this.label = s.label; this.n_initvars = s.n_initvars; this.initvarnos = s.initvarnos; this.stmts = s.stmts; this.end_label = s.end_label; this.end_label_location = s.end_label_location; this.list = s.list; this.dtype = s.dtype; this.var = s.var; this.expr = s.expr; this.stmt = s.stmt; this.condition = s.condition; this.exception = s.exception; this.exception_block = s.exception_block; this.nsitem = s.nsitem; this.diagitem = s.diagitem; this.fetch = s.fetch; this.casewhen = s.casewhen; }
  $clear(): void { this.ival = 0; this.str = null; this.ident = null; this.quoted = false; this.idents = null; this.datum = null; this.boolean = false; this.oid = 0; this.name = null; this.lineno = 0; this.scalar = null; this.row = null; this.label = null; this.n_initvars = 0; this.initvarnos = null; this.stmts = null; this.end_label = null; this.end_label_location = 0; this.list = null; this.dtype = null; this.var = null; this.expr = null; this.stmt = null; this.condition = null; this.exception = null; this.exception_block = null; this.nsitem = null; this.diagitem = null; this.fetch = null; this.casewhen = null; }
  static at(p: YYSTYPE, i: number): YYSTYPE { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["ival", 0, "i32", 0], ["str", 0, "ptr", 0], ["ident", 0, "ptr", 0], ["quoted", 8, "bool", 0], ["idents", 0, "ptr", 0], ["datum", 0, "ptr", 0], ["boolean", 0, "bool", 0], ["oid", 0, "u32", 0], ["name", 0, "ptr", 0], ["lineno", 8, "i32", 0], ["scalar", 16, "ptr", 0], ["row", 24, "ptr", 0], ["label", 0, "ptr", 0], ["n_initvars", 8, "i32", 0], ["initvarnos", 16, "ptr", 0], ["stmts", 0, "ptr", 0], ["end_label", 8, "ptr", 0], ["end_label_location", 16, "i32", 0], ["list", 0, "ptr", 0], ["dtype", 0, "ptr", 0], ["var", 0, "ptr", 0], ["expr", 0, "ptr", 0], ["stmt", 0, "ptr", 0], ["condition", 0, "ptr", 0], ["exception", 0, "ptr", 0], ["exception_block", 0, "ptr", 0], ["nsitem", 0, "ptr", 0], ["diagitem", 0, "ptr", 0], ["fetch", 0, "ptr", 0], ["casewhen", 0, "ptr", 0]];
}

export class YYSTYPE_varname extends Struct {
  name: Ptr = null;
  lineno: number = 0;
  $copy(s: any): void { this.name = s.name; this.lineno = s.lineno; }
  $clear(): void { this.name = null; this.lineno = 0; }
  static at(p: YYSTYPE_varname, i: number): YYSTYPE_varname { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["name", 0, "ptr", 0], ["lineno", 8, "i32", 0]];
}

export class YYSTYPE_forvariable extends Struct {
  name: Ptr = null;
  lineno: number = 0;
  scalar: PLpgSQL_datum = null;
  row: PLpgSQL_datum = null;
  $copy(s: any): void { this.name = s.name; this.lineno = s.lineno; this.scalar = s.scalar; this.row = s.row; }
  $clear(): void { this.name = null; this.lineno = 0; this.scalar = null; this.row = null; }
  static at(p: YYSTYPE_forvariable, i: number): YYSTYPE_forvariable { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["name", 0, "ptr", 0], ["lineno", 8, "i32", 0], ["scalar", 16, "ptr", 0], ["row", 24, "ptr", 0]];
}

export class YYSTYPE_declhdr extends Struct {
  label: Ptr = null;
  n_initvars: number = 0;
  initvarnos$v: Arr<number> = null;
  initvarnos$p: Arr<Arr<number>> = null;
  get initvarnos(): Arr<number> { const p = this.initvarnos$p; return p === null ? this.initvarnos$v : p[0]; }
  set initvarnos(v: Arr<number>) { const p = this.initvarnos$p; if (p === null) this.initvarnos$v = v; else p[0] = v; }
  get initvarnos$(): Arr<Arr<number>> { return (this.initvarnos$p ??= fieldBox(this.initvarnos$v, "ptr")); }
  $copy(s: any): void { this.label = s.label; this.n_initvars = s.n_initvars; this.initvarnos = s.initvarnos; }
  $clear(): void { this.label = null; this.n_initvars = 0; this.initvarnos = null; }
  static at(p: YYSTYPE_declhdr, i: number): YYSTYPE_declhdr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["label", 0, "ptr", 0], ["n_initvars", 8, "i32", 0], ["initvarnos", 16, "ptr", 0]];
}

export class YYSTYPE_loop_body extends Struct {
  stmts: List = null;
  end_label: Ptr = null;
  end_label_location: number = 0;
  $copy(s: any): void { this.stmts = s.stmts; this.end_label = s.end_label; this.end_label_location = s.end_label_location; }
  $clear(): void { this.stmts = null; this.end_label = null; this.end_label_location = 0; }
  static at(p: YYSTYPE_loop_body, i: number): YYSTYPE_loop_body { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["stmts", 0, "ptr", 0], ["end_label", 8, "ptr", 0], ["end_label_location", 16, "i32", 0]];
}
