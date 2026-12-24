import { Arr, Datum, Layout, Ptr, Struct, bare, elemAt, fieldBox } from '../../runtime/c.ts';
import type { ScalarArrayOpExprHashTable } from '../../backend/executor/execExprInterp.ts';
import type { AttrNumber } from '../access/attnum.ts';
import type { CompareType } from '../access/cmptype.ts';
import type { TupleConversionMap } from '../access/tupconvert.ts';
import type { TupleDescData } from '../access/tupdesc.ts';
import type { AggStatePerTransData } from './nodeAgg.ts';
import type { TupleTableSlotOps } from './tuptable.ts';
import type { FmgrInfo, FunctionCallInfoBaseData, PGFunction } from '../fmgr.ts';
import type { ExprContext, ExprState, JsonExprState, JunkFilter, SubPlanState, WindowFuncExprState } from '../nodes/execnodes.ts';
import type { ErrorSaveContext } from '../nodes/miscnodes.ts';
import type { List } from '../nodes/pg_list.ts';
import type { FieldStore, JsonConstructorExpr, JsonIsPredicate, MinMaxOp, SQLValueFunction, ScalarArrayOpExpr, Var, VarReturningType, XmlExpr } from '../nodes/primnodes.ts';
import type { NullableDatum } from '../postgres.ts';
import type { Oid } from '../postgres_ext.ts';
import type { ArrayMapState } from '../utils/array.ts';

export const EEO_FLAG_INTERPRETER_INITIALIZED = 32;

/**
 * Discriminator for ExprEvalSteps.
 *
 * Identifies the operation to be executed and which member in the
 * ExprEvalStep->d union is valid.
 *
 * The order of entries needs to be kept in sync with the dispatch_table[]
 * array in execExprInterp.c:ExecInterpExpr().
 */

export const EEOP_DONE_RETURN: number = 0;
export const EEOP_DONE_NO_RETURN: number = 1;
export const EEOP_INNER_FETCHSOME: number = 2;
export const EEOP_OUTER_FETCHSOME: number = 3;
export const EEOP_SCAN_FETCHSOME: number = 4;
export const EEOP_OLD_FETCHSOME: number = 5;
export const EEOP_NEW_FETCHSOME: number = 6;
export const EEOP_INNER_VAR: number = 7;
export const EEOP_OUTER_VAR: number = 8;
export const EEOP_SCAN_VAR: number = 9;
export const EEOP_OLD_VAR: number = 10;
export const EEOP_NEW_VAR: number = 11;
export const EEOP_INNER_SYSVAR: number = 12;
export const EEOP_OUTER_SYSVAR: number = 13;
export const EEOP_SCAN_SYSVAR: number = 14;
export const EEOP_OLD_SYSVAR: number = 15;
export const EEOP_NEW_SYSVAR: number = 16;
export const EEOP_WHOLEROW: number = 17;
export const EEOP_ASSIGN_INNER_VAR: number = 18;
export const EEOP_ASSIGN_OUTER_VAR: number = 19;
export const EEOP_ASSIGN_SCAN_VAR: number = 20;
export const EEOP_ASSIGN_OLD_VAR: number = 21;
export const EEOP_ASSIGN_NEW_VAR: number = 22;
export const EEOP_ASSIGN_TMP: number = 23;
export const EEOP_ASSIGN_TMP_MAKE_RO: number = 24;
export const EEOP_CONST: number = 25;
export const EEOP_FUNCEXPR: number = 26;
export const EEOP_FUNCEXPR_STRICT: number = 27;
export const EEOP_FUNCEXPR_STRICT_1: number = 28;
export const EEOP_FUNCEXPR_STRICT_2: number = 29;
export const EEOP_FUNCEXPR_FUSAGE: number = 30;
export const EEOP_FUNCEXPR_STRICT_FUSAGE: number = 31;
export const EEOP_BOOL_AND_STEP_FIRST: number = 32;
export const EEOP_BOOL_AND_STEP: number = 33;
export const EEOP_BOOL_AND_STEP_LAST: number = 34;
export const EEOP_BOOL_OR_STEP_FIRST: number = 35;
export const EEOP_BOOL_OR_STEP: number = 36;
export const EEOP_BOOL_OR_STEP_LAST: number = 37;
export const EEOP_BOOL_NOT_STEP: number = 38;
export const EEOP_QUAL: number = 39;
export const EEOP_JUMP: number = 40;
export const EEOP_JUMP_IF_NULL: number = 41;
export const EEOP_JUMP_IF_NOT_NULL: number = 42;
export const EEOP_JUMP_IF_NOT_TRUE: number = 43;
export const EEOP_NULLTEST_ISNULL: number = 44;
export const EEOP_NULLTEST_ISNOTNULL: number = 45;
export const EEOP_NULLTEST_ROWISNULL: number = 46;
export const EEOP_NULLTEST_ROWISNOTNULL: number = 47;
export const EEOP_BOOLTEST_IS_TRUE: number = 48;
export const EEOP_BOOLTEST_IS_NOT_TRUE: number = 49;
export const EEOP_BOOLTEST_IS_FALSE: number = 50;
export const EEOP_BOOLTEST_IS_NOT_FALSE: number = 51;
export const EEOP_PARAM_EXEC: number = 52;
export const EEOP_PARAM_EXTERN: number = 53;
export const EEOP_PARAM_CALLBACK: number = 54;
export const EEOP_PARAM_SET: number = 55;
export const EEOP_CASE_TESTVAL: number = 56;
export const EEOP_CASE_TESTVAL_EXT: number = 57;
export const EEOP_MAKE_READONLY: number = 58;
export const EEOP_IOCOERCE: number = 59;
export const EEOP_IOCOERCE_SAFE: number = 60;
export const EEOP_DISTINCT: number = 61;
export const EEOP_NOT_DISTINCT: number = 62;
export const EEOP_NULLIF: number = 63;
export const EEOP_SQLVALUEFUNCTION: number = 64;
export const EEOP_CURRENTOFEXPR: number = 65;
export const EEOP_NEXTVALUEEXPR: number = 66;
export const EEOP_RETURNINGEXPR: number = 67;
export const EEOP_ARRAYEXPR: number = 68;
export const EEOP_ARRAYCOERCE: number = 69;
export const EEOP_ROW: number = 70;
export const EEOP_ROWCOMPARE_STEP: number = 71;
export const EEOP_ROWCOMPARE_FINAL: number = 72;
export const EEOP_MINMAX: number = 73;
export const EEOP_FIELDSELECT: number = 74;
export const EEOP_FIELDSTORE_DEFORM: number = 75;
export const EEOP_FIELDSTORE_FORM: number = 76;
export const EEOP_SBSREF_SUBSCRIPTS: number = 77;
export const EEOP_SBSREF_OLD: number = 78;
export const EEOP_SBSREF_ASSIGN: number = 79;
export const EEOP_SBSREF_FETCH: number = 80;
export const EEOP_DOMAIN_TESTVAL: number = 81;
export const EEOP_DOMAIN_TESTVAL_EXT: number = 82;
export const EEOP_DOMAIN_NOTNULL: number = 83;
export const EEOP_DOMAIN_CHECK: number = 84;
export const EEOP_HASHDATUM_SET_INITVAL: number = 85;
export const EEOP_HASHDATUM_FIRST: number = 86;
export const EEOP_HASHDATUM_FIRST_STRICT: number = 87;
export const EEOP_HASHDATUM_NEXT32: number = 88;
export const EEOP_HASHDATUM_NEXT32_STRICT: number = 89;
export const EEOP_CONVERT_ROWTYPE: number = 90;
export const EEOP_SCALARARRAYOP: number = 91;
export const EEOP_HASHED_SCALARARRAYOP: number = 92;
export const EEOP_XMLEXPR: number = 93;
export const EEOP_JSON_CONSTRUCTOR: number = 94;
export const EEOP_IS_JSON: number = 95;
export const EEOP_JSONEXPR_PATH: number = 96;
export const EEOP_JSONEXPR_COERCION: number = 97;
export const EEOP_JSONEXPR_COERCION_FINISH: number = 98;
export const EEOP_AGGREF: number = 99;
export const EEOP_GROUPING_FUNC: number = 100;
export const EEOP_WINDOW_FUNC: number = 101;
export const EEOP_MERGE_SUPPORT_FUNC: number = 102;
export const EEOP_SUBPLAN: number = 103;
export const EEOP_AGG_STRICT_DESERIALIZE: number = 104;
export const EEOP_AGG_DESERIALIZE: number = 105;
export const EEOP_AGG_STRICT_INPUT_CHECK_ARGS: number = 106;
export const EEOP_AGG_STRICT_INPUT_CHECK_ARGS_1: number = 107;
export const EEOP_AGG_STRICT_INPUT_CHECK_NULLS: number = 108;
export const EEOP_AGG_PLAIN_PERGROUP_NULLCHECK: number = 109;
export const EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYVAL: number = 110;
export const EEOP_AGG_PLAIN_TRANS_STRICT_BYVAL: number = 111;
export const EEOP_AGG_PLAIN_TRANS_BYVAL: number = 112;
export const EEOP_AGG_PLAIN_TRANS_INIT_STRICT_BYREF: number = 113;
export const EEOP_AGG_PLAIN_TRANS_STRICT_BYREF: number = 114;
export const EEOP_AGG_PLAIN_TRANS_BYREF: number = 115;
export const EEOP_AGG_PRESORTED_DISTINCT_SINGLE: number = 116;
export const EEOP_AGG_PRESORTED_DISTINCT_MULTI: number = 117;
export const EEOP_AGG_ORDERED_TRANS_DATUM: number = 118;
export const EEOP_AGG_ORDERED_TRANS_TUPLE: number = 119;
export const EEOP_LAST: number = 120;
export type ExprEvalOp = number;
export type ExecEvalBoolSubroutine = (a0: ExprState, a1: ExprEvalStep, a2: ExprContext) => boolean;
export type ExecEvalSubroutine = (a0: ExprState, a1: ExprEvalStep, a2: ExprContext) => void;

/** (it fits in-line in some step types, otherwise allocate out-of-line) */
export class ExprEvalRowtypeCache extends Struct {
  cacheptr: any = null;
  /** last-seen tupdesc identifier, or 0 */
  tupdesc_id: bigint = 0n;
  $copy(s: any): void { this.cacheptr = s.cacheptr; this.tupdesc_id = s.tupdesc_id; }
  $clear(): void { this.cacheptr = null; this.tupdesc_id = 0n; }
  static at(p: ExprEvalRowtypeCache, i: number): ExprEvalRowtypeCache { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["cacheptr", 0, "ptr", 0], ["tupdesc_id", 8, "u64", 0]];
}

export class ExprEvalStep extends Struct {
  opcode: number = 0;
  resvalue: Arr<Datum> = null;
  resnull: Arr<boolean> = null;
  d: ExprEvalStep_d = new ExprEvalStep_d();
  $copy(s: any): void { this.opcode = s.opcode; this.resvalue = s.resvalue; this.resnull = s.resnull; this.d.$set(s.d); }
  $clear(): void { this.opcode = 0; this.resvalue = null; this.resnull = null; this.d.$zero(); }
  static at(p: ExprEvalStep, i: number): ExprEvalStep { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["opcode", 0, "n64", 0], ["resvalue", 8, "ptr", 0], ["resnull", 16, "ptr", 0], ["d", 24, "obj", 0, () => ExprEvalStep_d]];
}

/**
 * Inline data for the operation.  Inline data is faster to access, but
 * also bloats the size of all instructions.  The union should be kept to
 * no more than 40 bytes on 64-bit systems (so that the entire struct is
 * no more than 64 bytes, a single cacheline on common systems).
 */
export class ExprEvalStep_d extends Struct {
  /** The member in use, and its number. */
  $it: any = null;
  $last: number = 0;
  get fetch(): ExprEvalStep_d_fetch { if (this.$last !== 1) { this.$last = 1; this.$it = new ExprEvalStep_d_fetch(); } return this.$it; }
  set fetch(v: ExprEvalStep_d_fetch) { this.fetch.$set(v); }
  get var(): ExprEvalStep_d_var { if (this.$last !== 2) { this.$last = 2; this.$it = new ExprEvalStep_d_var(); } return this.$it; }
  set var(v: ExprEvalStep_d_var) { this.var.$set(v); }
  get wholerow(): ExprEvalStep_d_wholerow { if (this.$last !== 3) { this.$last = 3; this.$it = new ExprEvalStep_d_wholerow(); } return this.$it; }
  set wholerow(v: ExprEvalStep_d_wholerow) { this.wholerow.$set(v); }
  get assign_var(): ExprEvalStep_d_assign_var { if (this.$last !== 4) { this.$last = 4; this.$it = new ExprEvalStep_d_assign_var(); } return this.$it; }
  set assign_var(v: ExprEvalStep_d_assign_var) { this.assign_var.$set(v); }
  get assign_tmp(): ExprEvalStep_d_assign_tmp { if (this.$last !== 5) { this.$last = 5; this.$it = new ExprEvalStep_d_assign_tmp(); } return this.$it; }
  set assign_tmp(v: ExprEvalStep_d_assign_tmp) { this.assign_tmp.$set(v); }
  get returningexpr(): ExprEvalStep_d_returningexpr { if (this.$last !== 6) { this.$last = 6; this.$it = new ExprEvalStep_d_returningexpr(); } return this.$it; }
  set returningexpr(v: ExprEvalStep_d_returningexpr) { this.returningexpr.$set(v); }
  get constval(): ExprEvalStep_d_constval { if (this.$last !== 7) { this.$last = 7; this.$it = new ExprEvalStep_d_constval(); } return this.$it; }
  set constval(v: ExprEvalStep_d_constval) { this.constval.$set(v); }
  get func(): ExprEvalStep_d_func { if (this.$last !== 8) { this.$last = 8; this.$it = new ExprEvalStep_d_func(); } return this.$it; }
  set func(v: ExprEvalStep_d_func) { this.func.$set(v); }
  get boolexpr(): ExprEvalStep_d_boolexpr { if (this.$last !== 9) { this.$last = 9; this.$it = new ExprEvalStep_d_boolexpr(); } return this.$it; }
  set boolexpr(v: ExprEvalStep_d_boolexpr) { this.boolexpr.$set(v); }
  get qualexpr(): ExprEvalStep_d_qualexpr { if (this.$last !== 10) { this.$last = 10; this.$it = new ExprEvalStep_d_qualexpr(); } return this.$it; }
  set qualexpr(v: ExprEvalStep_d_qualexpr) { this.qualexpr.$set(v); }
  get jump(): ExprEvalStep_d_jump { if (this.$last !== 11) { this.$last = 11; this.$it = new ExprEvalStep_d_jump(); } return this.$it; }
  set jump(v: ExprEvalStep_d_jump) { this.jump.$set(v); }
  get nulltest_row(): ExprEvalStep_d_nulltest_row { if (this.$last !== 12) { this.$last = 12; this.$it = new ExprEvalStep_d_nulltest_row(); } return this.$it; }
  set nulltest_row(v: ExprEvalStep_d_nulltest_row) { this.nulltest_row.$set(v); }
  get param(): ExprEvalStep_d_param { if (this.$last !== 13) { this.$last = 13; this.$it = new ExprEvalStep_d_param(); } return this.$it; }
  set param(v: ExprEvalStep_d_param) { this.param.$set(v); }
  get cparam(): ExprEvalStep_d_cparam { if (this.$last !== 14) { this.$last = 14; this.$it = new ExprEvalStep_d_cparam(); } return this.$it; }
  set cparam(v: ExprEvalStep_d_cparam) { this.cparam.$set(v); }
  get casetest(): ExprEvalStep_d_casetest { if (this.$last !== 15) { this.$last = 15; this.$it = new ExprEvalStep_d_casetest(); } return this.$it; }
  set casetest(v: ExprEvalStep_d_casetest) { this.casetest.$set(v); }
  get make_readonly(): ExprEvalStep_d_make_readonly { if (this.$last !== 16) { this.$last = 16; this.$it = new ExprEvalStep_d_make_readonly(); } return this.$it; }
  set make_readonly(v: ExprEvalStep_d_make_readonly) { this.make_readonly.$set(v); }
  get iocoerce(): ExprEvalStep_d_iocoerce { if (this.$last !== 17) { this.$last = 17; this.$it = new ExprEvalStep_d_iocoerce(); } return this.$it; }
  set iocoerce(v: ExprEvalStep_d_iocoerce) { this.iocoerce.$set(v); }
  get sqlvaluefunction(): ExprEvalStep_d_sqlvaluefunction { if (this.$last !== 18) { this.$last = 18; this.$it = new ExprEvalStep_d_sqlvaluefunction(); } return this.$it; }
  set sqlvaluefunction(v: ExprEvalStep_d_sqlvaluefunction) { this.sqlvaluefunction.$set(v); }
  get nextvalueexpr(): ExprEvalStep_d_nextvalueexpr { if (this.$last !== 19) { this.$last = 19; this.$it = new ExprEvalStep_d_nextvalueexpr(); } return this.$it; }
  set nextvalueexpr(v: ExprEvalStep_d_nextvalueexpr) { this.nextvalueexpr.$set(v); }
  get arrayexpr(): ExprEvalStep_d_arrayexpr { if (this.$last !== 20) { this.$last = 20; this.$it = new ExprEvalStep_d_arrayexpr(); } return this.$it; }
  set arrayexpr(v: ExprEvalStep_d_arrayexpr) { this.arrayexpr.$set(v); }
  get arraycoerce(): ExprEvalStep_d_arraycoerce { if (this.$last !== 21) { this.$last = 21; this.$it = new ExprEvalStep_d_arraycoerce(); } return this.$it; }
  set arraycoerce(v: ExprEvalStep_d_arraycoerce) { this.arraycoerce.$set(v); }
  get row(): ExprEvalStep_d_row { if (this.$last !== 22) { this.$last = 22; this.$it = new ExprEvalStep_d_row(); } return this.$it; }
  set row(v: ExprEvalStep_d_row) { this.row.$set(v); }
  get rowcompare_step(): ExprEvalStep_d_rowcompare_step { if (this.$last !== 23) { this.$last = 23; this.$it = new ExprEvalStep_d_rowcompare_step(); } return this.$it; }
  set rowcompare_step(v: ExprEvalStep_d_rowcompare_step) { this.rowcompare_step.$set(v); }
  get rowcompare_final(): ExprEvalStep_d_rowcompare_final { if (this.$last !== 24) { this.$last = 24; this.$it = new ExprEvalStep_d_rowcompare_final(); } return this.$it; }
  set rowcompare_final(v: ExprEvalStep_d_rowcompare_final) { this.rowcompare_final.$set(v); }
  get minmax(): ExprEvalStep_d_minmax { if (this.$last !== 25) { this.$last = 25; this.$it = new ExprEvalStep_d_minmax(); } return this.$it; }
  set minmax(v: ExprEvalStep_d_minmax) { this.minmax.$set(v); }
  get fieldselect(): ExprEvalStep_d_fieldselect { if (this.$last !== 26) { this.$last = 26; this.$it = new ExprEvalStep_d_fieldselect(); } return this.$it; }
  set fieldselect(v: ExprEvalStep_d_fieldselect) { this.fieldselect.$set(v); }
  get fieldstore(): ExprEvalStep_d_fieldstore { if (this.$last !== 27) { this.$last = 27; this.$it = new ExprEvalStep_d_fieldstore(); } return this.$it; }
  set fieldstore(v: ExprEvalStep_d_fieldstore) { this.fieldstore.$set(v); }
  get sbsref_subscript(): ExprEvalStep_d_sbsref_subscript { if (this.$last !== 28) { this.$last = 28; this.$it = new ExprEvalStep_d_sbsref_subscript(); } return this.$it; }
  set sbsref_subscript(v: ExprEvalStep_d_sbsref_subscript) { this.sbsref_subscript.$set(v); }
  get sbsref(): ExprEvalStep_d_sbsref { if (this.$last !== 29) { this.$last = 29; this.$it = new ExprEvalStep_d_sbsref(); } return this.$it; }
  set sbsref(v: ExprEvalStep_d_sbsref) { this.sbsref.$set(v); }
  get domaincheck(): ExprEvalStep_d_domaincheck { if (this.$last !== 30) { this.$last = 30; this.$it = new ExprEvalStep_d_domaincheck(); } return this.$it; }
  set domaincheck(v: ExprEvalStep_d_domaincheck) { this.domaincheck.$set(v); }
  get hashdatum_initvalue(): ExprEvalStep_d_hashdatum_initvalue { if (this.$last !== 31) { this.$last = 31; this.$it = new ExprEvalStep_d_hashdatum_initvalue(); } return this.$it; }
  set hashdatum_initvalue(v: ExprEvalStep_d_hashdatum_initvalue) { this.hashdatum_initvalue.$set(v); }
  get hashdatum(): ExprEvalStep_d_hashdatum { if (this.$last !== 32) { this.$last = 32; this.$it = new ExprEvalStep_d_hashdatum(); } return this.$it; }
  set hashdatum(v: ExprEvalStep_d_hashdatum) { this.hashdatum.$set(v); }
  get convert_rowtype(): ExprEvalStep_d_convert_rowtype { if (this.$last !== 33) { this.$last = 33; this.$it = new ExprEvalStep_d_convert_rowtype(); } return this.$it; }
  set convert_rowtype(v: ExprEvalStep_d_convert_rowtype) { this.convert_rowtype.$set(v); }
  get scalararrayop(): ExprEvalStep_d_scalararrayop { if (this.$last !== 34) { this.$last = 34; this.$it = new ExprEvalStep_d_scalararrayop(); } return this.$it; }
  set scalararrayop(v: ExprEvalStep_d_scalararrayop) { this.scalararrayop.$set(v); }
  get hashedscalararrayop(): ExprEvalStep_d_hashedscalararrayop { if (this.$last !== 35) { this.$last = 35; this.$it = new ExprEvalStep_d_hashedscalararrayop(); } return this.$it; }
  set hashedscalararrayop(v: ExprEvalStep_d_hashedscalararrayop) { this.hashedscalararrayop.$set(v); }
  get xmlexpr(): ExprEvalStep_d_xmlexpr { if (this.$last !== 36) { this.$last = 36; this.$it = new ExprEvalStep_d_xmlexpr(); } return this.$it; }
  set xmlexpr(v: ExprEvalStep_d_xmlexpr) { this.xmlexpr.$set(v); }
  get json_constructor(): ExprEvalStep_d_json_constructor { if (this.$last !== 37) { this.$last = 37; this.$it = new ExprEvalStep_d_json_constructor(); } return this.$it; }
  set json_constructor(v: ExprEvalStep_d_json_constructor) { this.json_constructor.$set(v); }
  get aggref(): ExprEvalStep_d_aggref { if (this.$last !== 38) { this.$last = 38; this.$it = new ExprEvalStep_d_aggref(); } return this.$it; }
  set aggref(v: ExprEvalStep_d_aggref) { this.aggref.$set(v); }
  get grouping_func(): ExprEvalStep_d_grouping_func { if (this.$last !== 39) { this.$last = 39; this.$it = new ExprEvalStep_d_grouping_func(); } return this.$it; }
  set grouping_func(v: ExprEvalStep_d_grouping_func) { this.grouping_func.$set(v); }
  get window_func(): ExprEvalStep_d_window_func { if (this.$last !== 40) { this.$last = 40; this.$it = new ExprEvalStep_d_window_func(); } return this.$it; }
  set window_func(v: ExprEvalStep_d_window_func) { this.window_func.$set(v); }
  get subplan(): ExprEvalStep_d_subplan { if (this.$last !== 41) { this.$last = 41; this.$it = new ExprEvalStep_d_subplan(); } return this.$it; }
  set subplan(v: ExprEvalStep_d_subplan) { this.subplan.$set(v); }
  get agg_deserialize(): ExprEvalStep_d_agg_deserialize { if (this.$last !== 42) { this.$last = 42; this.$it = new ExprEvalStep_d_agg_deserialize(); } return this.$it; }
  set agg_deserialize(v: ExprEvalStep_d_agg_deserialize) { this.agg_deserialize.$set(v); }
  get agg_strict_input_check(): ExprEvalStep_d_agg_strict_input_check { if (this.$last !== 43) { this.$last = 43; this.$it = new ExprEvalStep_d_agg_strict_input_check(); } return this.$it; }
  set agg_strict_input_check(v: ExprEvalStep_d_agg_strict_input_check) { this.agg_strict_input_check.$set(v); }
  get agg_plain_pergroup_nullcheck(): ExprEvalStep_d_agg_plain_pergroup_nullcheck { if (this.$last !== 44) { this.$last = 44; this.$it = new ExprEvalStep_d_agg_plain_pergroup_nullcheck(); } return this.$it; }
  set agg_plain_pergroup_nullcheck(v: ExprEvalStep_d_agg_plain_pergroup_nullcheck) { this.agg_plain_pergroup_nullcheck.$set(v); }
  get agg_presorted_distinctcheck(): ExprEvalStep_d_agg_presorted_distinctcheck { if (this.$last !== 45) { this.$last = 45; this.$it = new ExprEvalStep_d_agg_presorted_distinctcheck(); } return this.$it; }
  set agg_presorted_distinctcheck(v: ExprEvalStep_d_agg_presorted_distinctcheck) { this.agg_presorted_distinctcheck.$set(v); }
  get agg_trans(): ExprEvalStep_d_agg_trans { if (this.$last !== 46) { this.$last = 46; this.$it = new ExprEvalStep_d_agg_trans(); } return this.$it; }
  set agg_trans(v: ExprEvalStep_d_agg_trans) { this.agg_trans.$set(v); }
  get is_json(): ExprEvalStep_d_is_json { if (this.$last !== 47) { this.$last = 47; this.$it = new ExprEvalStep_d_is_json(); } return this.$it; }
  set is_json(v: ExprEvalStep_d_is_json) { this.is_json.$set(v); }
  get jsonexpr(): ExprEvalStep_d_jsonexpr { if (this.$last !== 48) { this.$last = 48; this.$it = new ExprEvalStep_d_jsonexpr(); } return this.$it; }
  set jsonexpr(v: ExprEvalStep_d_jsonexpr) { this.jsonexpr.$set(v); }
  get jsonexpr_coercion(): ExprEvalStep_d_jsonexpr_coercion { if (this.$last !== 49) { this.$last = 49; this.$it = new ExprEvalStep_d_jsonexpr_coercion(); } return this.$it; }
  set jsonexpr_coercion(v: ExprEvalStep_d_jsonexpr_coercion) { this.jsonexpr_coercion.$set(v); }
  $copy(s: any): void { switch (s.$last) { case 0: this.$last = 0; this.$it = null; break; case 1: this.fetch.$set(s.$it); break; case 2: this.var.$set(s.$it); break; case 3: this.wholerow.$set(s.$it); break; case 4: this.assign_var.$set(s.$it); break; case 5: this.assign_tmp.$set(s.$it); break; case 6: this.returningexpr.$set(s.$it); break; case 7: this.constval.$set(s.$it); break; case 8: this.func.$set(s.$it); break; case 9: this.boolexpr.$set(s.$it); break; case 10: this.qualexpr.$set(s.$it); break; case 11: this.jump.$set(s.$it); break; case 12: this.nulltest_row.$set(s.$it); break; case 13: this.param.$set(s.$it); break; case 14: this.cparam.$set(s.$it); break; case 15: this.casetest.$set(s.$it); break; case 16: this.make_readonly.$set(s.$it); break; case 17: this.iocoerce.$set(s.$it); break; case 18: this.sqlvaluefunction.$set(s.$it); break; case 19: this.nextvalueexpr.$set(s.$it); break; case 20: this.arrayexpr.$set(s.$it); break; case 21: this.arraycoerce.$set(s.$it); break; case 22: this.row.$set(s.$it); break; case 23: this.rowcompare_step.$set(s.$it); break; case 24: this.rowcompare_final.$set(s.$it); break; case 25: this.minmax.$set(s.$it); break; case 26: this.fieldselect.$set(s.$it); break; case 27: this.fieldstore.$set(s.$it); break; case 28: this.sbsref_subscript.$set(s.$it); break; case 29: this.sbsref.$set(s.$it); break; case 30: this.domaincheck.$set(s.$it); break; case 31: this.hashdatum_initvalue.$set(s.$it); break; case 32: this.hashdatum.$set(s.$it); break; case 33: this.convert_rowtype.$set(s.$it); break; case 34: this.scalararrayop.$set(s.$it); break; case 35: this.hashedscalararrayop.$set(s.$it); break; case 36: this.xmlexpr.$set(s.$it); break; case 37: this.json_constructor.$set(s.$it); break; case 38: this.aggref.$set(s.$it); break; case 39: this.grouping_func.$set(s.$it); break; case 40: this.window_func.$set(s.$it); break; case 41: this.subplan.$set(s.$it); break; case 42: this.agg_deserialize.$set(s.$it); break; case 43: this.agg_strict_input_check.$set(s.$it); break; case 44: this.agg_plain_pergroup_nullcheck.$set(s.$it); break; case 45: this.agg_presorted_distinctcheck.$set(s.$it); break; case 46: this.agg_trans.$set(s.$it); break; case 47: this.is_json.$set(s.$it); break; case 48: this.jsonexpr.$set(s.$it); break; case 49: this.jsonexpr_coercion.$set(s.$it); break; } }
  $clear(): void { this.$last = 0; this.$it = null; }
  static at(p: ExprEvalStep_d, i: number): ExprEvalStep_d { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["fetch", 0, "lazy", 0], ["var", 0, "lazy", 0], ["wholerow", 0, "lazy", 0], ["assign_var", 0, "lazy", 0], ["assign_tmp", 0, "lazy", 0], ["returningexpr", 0, "lazy", 0], ["constval", 0, "lazy", 0], ["func", 0, "lazy", 0], ["boolexpr", 0, "lazy", 0], ["qualexpr", 0, "lazy", 0], ["jump", 0, "lazy", 0], ["nulltest_row", 0, "lazy", 0], ["param", 0, "lazy", 0], ["cparam", 0, "lazy", 0], ["casetest", 0, "lazy", 0], ["make_readonly", 0, "lazy", 0], ["iocoerce", 0, "lazy", 0], ["sqlvaluefunction", 0, "lazy", 0], ["nextvalueexpr", 0, "lazy", 0], ["arrayexpr", 0, "lazy", 0], ["arraycoerce", 0, "lazy", 0], ["row", 0, "lazy", 0], ["rowcompare_step", 0, "lazy", 0], ["rowcompare_final", 0, "lazy", 0], ["minmax", 0, "lazy", 0], ["fieldselect", 0, "lazy", 0], ["fieldstore", 0, "lazy", 0], ["sbsref_subscript", 0, "lazy", 0], ["sbsref", 0, "lazy", 0], ["domaincheck", 0, "lazy", 0], ["hashdatum_initvalue", 0, "lazy", 0], ["hashdatum", 0, "lazy", 0], ["convert_rowtype", 0, "lazy", 0], ["scalararrayop", 0, "lazy", 0], ["hashedscalararrayop", 0, "lazy", 0], ["xmlexpr", 0, "lazy", 0], ["json_constructor", 0, "lazy", 0], ["aggref", 0, "lazy", 0], ["grouping_func", 0, "lazy", 0], ["window_func", 0, "lazy", 0], ["subplan", 0, "lazy", 0], ["agg_deserialize", 0, "lazy", 0], ["agg_strict_input_check", 0, "lazy", 0], ["agg_plain_pergroup_nullcheck", 0, "lazy", 0], ["agg_presorted_distinctcheck", 0, "lazy", 0], ["agg_trans", 0, "lazy", 0], ["is_json", 0, "lazy", 0], ["jsonexpr", 0, "lazy", 0], ["jsonexpr_coercion", 0, "lazy", 0]];
}

/** for EEOP_INNER/OUTER/SCAN/OLD/NEW_FETCHSOME */
export class ExprEvalStep_d_fetch extends Struct {
  last_var: number = 0;
  fixed: boolean = false;
  known_desc: TupleDescData = null;
  kind: TupleTableSlotOps = null;
  $copy(s: any): void { this.last_var = s.last_var; this.fixed = s.fixed; this.known_desc = s.known_desc; this.kind = s.kind; }
  $clear(): void { this.last_var = 0; this.fixed = false; this.known_desc = null; this.kind = null; }
  static at(p: ExprEvalStep_d_fetch, i: number): ExprEvalStep_d_fetch { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["last_var", 0, "i32", 0], ["fixed", 4, "bool", 0], ["known_desc", 8, "ptr", 0], ["kind", 16, "ptr", 0]];
}

/** for EEOP_INNER/OUTER/SCAN/OLD/NEW_[SYS]VAR */
export class ExprEvalStep_d_var extends Struct {
  attnum: number = 0;
  /** type OID of variable */
  vartype: Oid = 0;
  /** return old/new/default */
  varreturningtype: VarReturningType = 0;
  $copy(s: any): void { this.attnum = s.attnum; this.vartype = s.vartype; this.varreturningtype = s.varreturningtype; }
  $clear(): void { this.attnum = 0; this.vartype = 0; this.varreturningtype = 0; }
  static at(p: ExprEvalStep_d_var, i: number): ExprEvalStep_d_var { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["attnum", 0, "i32", 0], ["vartype", 4, "u32", 0], ["varreturningtype", 8, "e32", 0]];
}

/** for EEOP_WHOLEROW */
export class ExprEvalStep_d_wholerow extends Struct {
  /** original Var node in plan tree */
  var: Var = null;
  /** first time through, need to initialize? */
  first: boolean = false;
  /** need runtime check for nulls? */
  slow: boolean = false;
  /** descriptor for resulting tuples */
  tupdesc: TupleDescData = null;
  /** JunkFilter to remove resjunk cols */
  junkFilter: JunkFilter = null;
  $copy(s: any): void { this.var = s.var; this.first = s.first; this.slow = s.slow; this.tupdesc = s.tupdesc; this.junkFilter = s.junkFilter; }
  $clear(): void { this.var = null; this.first = false; this.slow = false; this.tupdesc = null; this.junkFilter = null; }
  static at(p: ExprEvalStep_d_wholerow, i: number): ExprEvalStep_d_wholerow { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["var", 0, "ptr", 0], ["first", 8, "bool", 0], ["slow", 9, "bool", 0], ["tupdesc", 16, "ptr", 0], ["junkFilter", 24, "ptr", 0]];
}

/** for EEOP_ASSIGN_*_VAR */
export class ExprEvalStep_d_assign_var extends Struct {
  resultnum: number = 0;
  attnum: number = 0;
  $copy(s: any): void { this.resultnum = s.resultnum; this.attnum = s.attnum; }
  $clear(): void { this.resultnum = 0; this.attnum = 0; }
  static at(p: ExprEvalStep_d_assign_var, i: number): ExprEvalStep_d_assign_var { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["resultnum", 0, "i32", 0], ["attnum", 4, "i32", 0]];
}

/** for EEOP_ASSIGN_TMP[_MAKE_RO] */
export class ExprEvalStep_d_assign_tmp extends Struct {
  resultnum: number = 0;
  $copy(s: any): void { this.resultnum = s.resultnum; }
  $clear(): void { this.resultnum = 0; }
  static at(p: ExprEvalStep_d_assign_tmp, i: number): ExprEvalStep_d_assign_tmp { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["resultnum", 0, "i32", 0]];
}

/** for EEOP_RETURNINGEXPR */
export class ExprEvalStep_d_returningexpr extends Struct {
  /** flag to test if OLD/NEW row is NULL */
  nullflag: number = 0;
  /** jump here if OLD/NEW row is NULL */
  jumpdone: number = 0;
  $copy(s: any): void { this.nullflag = s.nullflag; this.jumpdone = s.jumpdone; }
  $clear(): void { this.nullflag = 0; this.jumpdone = 0; }
  static at(p: ExprEvalStep_d_returningexpr, i: number): ExprEvalStep_d_returningexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["nullflag", 0, "u8", 0], ["jumpdone", 4, "i32", 0]];
}

/** for EEOP_CONST */
export class ExprEvalStep_d_constval extends Struct {
  value: Datum = 0;
  isnull: boolean = false;
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.value = 0; this.isnull = false; }
  static at(p: ExprEvalStep_d_constval, i: number): ExprEvalStep_d_constval { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "datum", 0], ["isnull", 8, "bool", 0]];
}

/** for EEOP_FUNCEXPR_* / NULLIF / DISTINCT */
export class ExprEvalStep_d_func extends Struct {
  /** function's lookup data */
  finfo: FmgrInfo = null;
  /** arguments etc */
  fcinfo_data: FunctionCallInfoBaseData = null;
  /** actual call address */
  fn_addr: PGFunction = null;
  /** number of arguments */
  nargs: number = 0;
  /** make arg0 R/O (used only for NULLIF) */
  make_ro: boolean = false;
  $copy(s: any): void { this.finfo = s.finfo; this.fcinfo_data = s.fcinfo_data; this.fn_addr = s.fn_addr; this.nargs = s.nargs; this.make_ro = s.make_ro; }
  $clear(): void { this.finfo = null; this.fcinfo_data = null; this.fn_addr = null; this.nargs = 0; this.make_ro = false; }
  static at(p: ExprEvalStep_d_func, i: number): ExprEvalStep_d_func { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["finfo", 0, "ptr", 0], ["fcinfo_data", 8, "ptr", 0], ["fn_addr", 16, "ptr", 0], ["nargs", 24, "i32", 0], ["make_ro", 28, "bool", 0]];
}

/** for EEOP_BOOL_*_STEP */
export class ExprEvalStep_d_boolexpr extends Struct {
  /** track if any input was NULL */
  anynull: Arr<boolean> = null;
  /** jump here if result determined */
  jumpdone: number = 0;
  $copy(s: any): void { this.anynull = s.anynull; this.jumpdone = s.jumpdone; }
  $clear(): void { this.anynull = null; this.jumpdone = 0; }
  static at(p: ExprEvalStep_d_boolexpr, i: number): ExprEvalStep_d_boolexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["anynull", 0, "ptr", 0], ["jumpdone", 8, "i32", 0]];
}

/** for EEOP_QUAL */
export class ExprEvalStep_d_qualexpr extends Struct {
  /** jump here on false or null */
  jumpdone: number = 0;
  $copy(s: any): void { this.jumpdone = s.jumpdone; }
  $clear(): void { this.jumpdone = 0; }
  static at(p: ExprEvalStep_d_qualexpr, i: number): ExprEvalStep_d_qualexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["jumpdone", 0, "i32", 0]];
}

/** for EEOP_JUMP[_CONDITION] */
export class ExprEvalStep_d_jump extends Struct {
  /** target instruction's index */
  jumpdone: number = 0;
  $copy(s: any): void { this.jumpdone = s.jumpdone; }
  $clear(): void { this.jumpdone = 0; }
  static at(p: ExprEvalStep_d_jump, i: number): ExprEvalStep_d_jump { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["jumpdone", 0, "i32", 0]];
}

/** for EEOP_NULLTEST_ROWIS[NOT]NULL */
export class ExprEvalStep_d_nulltest_row extends bare(ExprEvalRowtypeCache) {
  constructor() { super(); this.cacheptr = null; this.tupdesc_id = 0n; }
  $copy(s: any): void { super.$copy(s);  }
  $clear(): void { super.$clear();  }
  static at(p: ExprEvalStep_d_nulltest_row, i: number): ExprEvalStep_d_nulltest_row { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [];
}

/** for EEOP_PARAM_EXEC/EXTERN and EEOP_PARAM_SET */
export class ExprEvalStep_d_param extends Struct {
  /** numeric ID for parameter */
  paramid: number = 0;
  /** OID of parameter's datatype */
  paramtype: Oid = 0;
  $copy(s: any): void { this.paramid = s.paramid; this.paramtype = s.paramtype; }
  $clear(): void { this.paramid = 0; this.paramtype = 0; }
  static at(p: ExprEvalStep_d_param, i: number): ExprEvalStep_d_param { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["paramid", 0, "i32", 0], ["paramtype", 4, "u32", 0]];
}

/** for EEOP_PARAM_CALLBACK */
export class ExprEvalStep_d_cparam extends Struct {
  /** add-on evaluation subroutine */
  paramfunc: ExecEvalSubroutine = null;
  /** private data for same */
  paramarg: any = null;
  /** more private data for same */
  paramarg2: any = null;
  /** numeric ID for parameter */
  paramid: number = 0;
  /** OID of parameter's datatype */
  paramtype: Oid = 0;
  $copy(s: any): void { this.paramfunc = s.paramfunc; this.paramarg = s.paramarg; this.paramarg2 = s.paramarg2; this.paramid = s.paramid; this.paramtype = s.paramtype; }
  $clear(): void { this.paramfunc = null; this.paramarg = null; this.paramarg2 = null; this.paramid = 0; this.paramtype = 0; }
  static at(p: ExprEvalStep_d_cparam, i: number): ExprEvalStep_d_cparam { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["paramfunc", 0, "ptr", 0], ["paramarg", 8, "ptr", 0], ["paramarg2", 16, "ptr", 0], ["paramid", 24, "i32", 0], ["paramtype", 28, "u32", 0]];
}

/** for EEOP_CASE_TESTVAL/DOMAIN_TESTVAL */
export class ExprEvalStep_d_casetest extends Struct {
  /** value to return */
  value: Arr<Datum> = null;
  isnull: Arr<boolean> = null;
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.value = null; this.isnull = null; }
  static at(p: ExprEvalStep_d_casetest, i: number): ExprEvalStep_d_casetest { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "ptr", 0], ["isnull", 8, "ptr", 0]];
}

/** for EEOP_MAKE_READONLY */
export class ExprEvalStep_d_make_readonly extends Struct {
  /** value to coerce to read-only */
  value: Arr<Datum> = null;
  isnull: Arr<boolean> = null;
  $copy(s: any): void { this.value = s.value; this.isnull = s.isnull; }
  $clear(): void { this.value = null; this.isnull = null; }
  static at(p: ExprEvalStep_d_make_readonly, i: number): ExprEvalStep_d_make_readonly { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["value", 0, "ptr", 0], ["isnull", 8, "ptr", 0]];
}

/** for EEOP_IOCOERCE */
export class ExprEvalStep_d_iocoerce extends Struct {
  finfo_out: FmgrInfo = null;
  fcinfo_data_out: FunctionCallInfoBaseData = null;
  finfo_in: FmgrInfo = null;
  fcinfo_data_in: FunctionCallInfoBaseData = null;
  $copy(s: any): void { this.finfo_out = s.finfo_out; this.fcinfo_data_out = s.fcinfo_data_out; this.finfo_in = s.finfo_in; this.fcinfo_data_in = s.fcinfo_data_in; }
  $clear(): void { this.finfo_out = null; this.fcinfo_data_out = null; this.finfo_in = null; this.fcinfo_data_in = null; }
  static at(p: ExprEvalStep_d_iocoerce, i: number): ExprEvalStep_d_iocoerce { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["finfo_out", 0, "ptr", 0], ["fcinfo_data_out", 8, "ptr", 0], ["finfo_in", 16, "ptr", 0], ["fcinfo_data_in", 24, "ptr", 0]];
}

/** for EEOP_SQLVALUEFUNCTION */
export class ExprEvalStep_d_sqlvaluefunction extends Struct {
  svf: SQLValueFunction = null;
  $copy(s: any): void { this.svf = s.svf; }
  $clear(): void { this.svf = null; }
  static at(p: ExprEvalStep_d_sqlvaluefunction, i: number): ExprEvalStep_d_sqlvaluefunction { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["svf", 0, "ptr", 0]];
}

/** for EEOP_NEXTVALUEEXPR */
export class ExprEvalStep_d_nextvalueexpr extends Struct {
  seqid: Oid = 0;
  seqtypid: Oid = 0;
  $copy(s: any): void { this.seqid = s.seqid; this.seqtypid = s.seqtypid; }
  $clear(): void { this.seqid = 0; this.seqtypid = 0; }
  static at(p: ExprEvalStep_d_nextvalueexpr, i: number): ExprEvalStep_d_nextvalueexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["seqid", 0, "u32", 0], ["seqtypid", 4, "u32", 0]];
}

/** for EEOP_ARRAYEXPR */
export class ExprEvalStep_d_arrayexpr extends Struct {
  /** element values get stored here */
  elemvalues: Arr<Datum> = null;
  elemnulls: Arr<boolean> = null;
  /** length of the above arrays */
  nelems: number = 0;
  /** array element type */
  elemtype: Oid = 0;
  /** typlen of the array element type */
  elemlength$v: number = 0;
  elemlength$p: Arr<number> = null;
  get elemlength(): number { const p = this.elemlength$p; return p === null ? this.elemlength$v : p[0]; }
  set elemlength(v: number) { const p = this.elemlength$p; if (p === null) this.elemlength$v = v; else p[0] = v; }
  get elemlength$(): Arr<number> { return (this.elemlength$p ??= fieldBox(this.elemlength$v, "i16")); }
  /** is the element type pass-by-value? */
  elembyval$v: boolean = false;
  elembyval$p: Arr<boolean> = null;
  get elembyval(): boolean { const p = this.elembyval$p; return p === null ? this.elembyval$v : p[0]; }
  set elembyval(v: boolean) { const p = this.elembyval$p; if (p === null) this.elembyval$v = v; else p[0] = v; }
  get elembyval$(): Arr<boolean> { return (this.elembyval$p ??= fieldBox(this.elembyval$v, "bool")); }
  /** typalign of the element type */
  elemalign: number = 0;
  /** is array expression multi-D? */
  multidims: boolean = false;
  $copy(s: any): void { this.elemvalues = s.elemvalues; this.elemnulls = s.elemnulls; this.nelems = s.nelems; this.elemtype = s.elemtype; this.elemlength = s.elemlength; this.elembyval = s.elembyval; this.elemalign = s.elemalign; this.multidims = s.multidims; }
  $clear(): void { this.elemvalues = null; this.elemnulls = null; this.nelems = 0; this.elemtype = 0; this.elemlength = 0; this.elembyval = false; this.elemalign = 0; this.multidims = false; }
  static at(p: ExprEvalStep_d_arrayexpr, i: number): ExprEvalStep_d_arrayexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["elemvalues", 0, "ptr", 0], ["elemnulls", 8, "ptr", 0], ["nelems", 16, "i32", 0], ["elemtype", 20, "u32", 0], ["elemlength", 24, "i16", 0], ["elembyval", 26, "bool", 0], ["elemalign", 27, "i8", 0], ["multidims", 28, "bool", 0]];
}

/** for EEOP_ARRAYCOERCE */
export class ExprEvalStep_d_arraycoerce extends Struct {
  /** null if no per-element work */
  elemexprstate: ExprState = null;
  /** element type of result array */
  resultelemtype: Oid = 0;
  /** workspace for array_map */
  amstate: ArrayMapState = null;
  $copy(s: any): void { this.elemexprstate = s.elemexprstate; this.resultelemtype = s.resultelemtype; this.amstate = s.amstate; }
  $clear(): void { this.elemexprstate = null; this.resultelemtype = 0; this.amstate = null; }
  static at(p: ExprEvalStep_d_arraycoerce, i: number): ExprEvalStep_d_arraycoerce { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["elemexprstate", 0, "ptr", 0], ["resultelemtype", 8, "u32", 0], ["amstate", 16, "ptr", 0]];
}

/** for EEOP_ROW */
export class ExprEvalStep_d_row extends Struct {
  /** descriptor for result tuples */
  tupdesc: TupleDescData = null;
  elemvalues: Arr<Datum> = null;
  elemnulls: Arr<boolean> = null;
  $copy(s: any): void { this.tupdesc = s.tupdesc; this.elemvalues = s.elemvalues; this.elemnulls = s.elemnulls; }
  $clear(): void { this.tupdesc = null; this.elemvalues = null; this.elemnulls = null; }
  static at(p: ExprEvalStep_d_row, i: number): ExprEvalStep_d_row { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["tupdesc", 0, "ptr", 0], ["elemvalues", 8, "ptr", 0], ["elemnulls", 16, "ptr", 0]];
}

/** for EEOP_ROWCOMPARE_STEP */
export class ExprEvalStep_d_rowcompare_step extends Struct {
  finfo: FmgrInfo = null;
  fcinfo_data: FunctionCallInfoBaseData = null;
  fn_addr: PGFunction = null;
  jumpnull: number = 0;
  jumpdone: number = 0;
  $copy(s: any): void { this.finfo = s.finfo; this.fcinfo_data = s.fcinfo_data; this.fn_addr = s.fn_addr; this.jumpnull = s.jumpnull; this.jumpdone = s.jumpdone; }
  $clear(): void { this.finfo = null; this.fcinfo_data = null; this.fn_addr = null; this.jumpnull = 0; this.jumpdone = 0; }
  static at(p: ExprEvalStep_d_rowcompare_step, i: number): ExprEvalStep_d_rowcompare_step { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["finfo", 0, "ptr", 0], ["fcinfo_data", 8, "ptr", 0], ["fn_addr", 16, "ptr", 0], ["jumpnull", 24, "i32", 0], ["jumpdone", 28, "i32", 0]];
}

/** for EEOP_ROWCOMPARE_FINAL */
export class ExprEvalStep_d_rowcompare_final extends Struct {
  cmptype: CompareType = 0;
  $copy(s: any): void { this.cmptype = s.cmptype; }
  $clear(): void { this.cmptype = 0; }
  static at(p: ExprEvalStep_d_rowcompare_final, i: number): ExprEvalStep_d_rowcompare_final { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["cmptype", 0, "e32", 0]];
}

/** for EEOP_MINMAX */
export class ExprEvalStep_d_minmax extends Struct {
  values: Arr<Datum> = null;
  nulls: Arr<boolean> = null;
  nelems: number = 0;
  op: MinMaxOp = 0;
  finfo: FmgrInfo = null;
  fcinfo_data: FunctionCallInfoBaseData = null;
  $copy(s: any): void { this.values = s.values; this.nulls = s.nulls; this.nelems = s.nelems; this.op = s.op; this.finfo = s.finfo; this.fcinfo_data = s.fcinfo_data; }
  $clear(): void { this.values = null; this.nulls = null; this.nelems = 0; this.op = 0; this.finfo = null; this.fcinfo_data = null; }
  static at(p: ExprEvalStep_d_minmax, i: number): ExprEvalStep_d_minmax { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["values", 0, "ptr", 0], ["nulls", 8, "ptr", 0], ["nelems", 16, "i32", 0], ["op", 20, "e32", 0], ["finfo", 24, "ptr", 0], ["fcinfo_data", 32, "ptr", 0]];
}

/** for EEOP_FIELDSELECT */
export class ExprEvalStep_d_fieldselect extends Struct {
  /** field number to extract */
  fieldnum: AttrNumber = 0;
  /** field's type */
  resulttype: Oid = 0;
  rowcache: ExprEvalRowtypeCache = new ExprEvalRowtypeCache();
  $copy(s: any): void { this.fieldnum = s.fieldnum; this.resulttype = s.resulttype; this.rowcache.$set(s.rowcache); }
  $clear(): void { this.fieldnum = 0; this.resulttype = 0; this.rowcache.$zero(); }
  static at(p: ExprEvalStep_d_fieldselect, i: number): ExprEvalStep_d_fieldselect { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["fieldnum", 0, "i16", 0], ["resulttype", 4, "u32", 0], ["rowcache", 8, "obj", 0, () => ExprEvalRowtypeCache]];
}

/** for EEOP_FIELDSTORE_DEFORM / FIELDSTORE_FORM */
export class ExprEvalStep_d_fieldstore extends Struct {
  fstore: FieldStore = null;
  /** descriptor for result tuples */
  tupdesc: TupleDescData = null;
  values: Arr<Datum> = null;
  nulls: Arr<boolean> = null;
  $copy(s: any): void { this.fstore = s.fstore; this.tupdesc = s.tupdesc; this.values = s.values; this.nulls = s.nulls; }
  $clear(): void { this.fstore = null; this.tupdesc = null; this.values = null; this.nulls = null; }
  static at(p: ExprEvalStep_d_fieldstore, i: number): ExprEvalStep_d_fieldstore { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["fstore", 0, "ptr", 0], ["tupdesc", 8, "ptr", 0], ["values", 16, "ptr", 0], ["nulls", 24, "ptr", 0]];
}

/** for EEOP_SBSREF_SUBSCRIPTS */
export class ExprEvalStep_d_sbsref_subscript extends Struct {
  /** evaluation subroutine */
  subscriptfunc: ExecEvalBoolSubroutine = null;
  state: SubscriptingRefState = null;
  /** jump here on null */
  jumpdone: number = 0;
  $copy(s: any): void { this.subscriptfunc = s.subscriptfunc; this.state = s.state; this.jumpdone = s.jumpdone; }
  $clear(): void { this.subscriptfunc = null; this.state = null; this.jumpdone = 0; }
  static at(p: ExprEvalStep_d_sbsref_subscript, i: number): ExprEvalStep_d_sbsref_subscript { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["subscriptfunc", 0, "ptr", 0], ["state", 8, "ptr", 0], ["jumpdone", 16, "i32", 0]];
}

/** for EEOP_SBSREF_OLD / ASSIGN / FETCH */
export class ExprEvalStep_d_sbsref extends Struct {
  /** evaluation subroutine */
  subscriptfunc: ExecEvalSubroutine = null;
  state: SubscriptingRefState = null;
  $copy(s: any): void { this.subscriptfunc = s.subscriptfunc; this.state = s.state; }
  $clear(): void { this.subscriptfunc = null; this.state = null; }
  static at(p: ExprEvalStep_d_sbsref, i: number): ExprEvalStep_d_sbsref { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["subscriptfunc", 0, "ptr", 0], ["state", 8, "ptr", 0]];
}

/** for EEOP_DOMAIN_NOTNULL / DOMAIN_CHECK */
export class ExprEvalStep_d_domaincheck extends Struct {
  constraintname: Ptr = null;
  checkvalue: Arr<Datum> = null;
  checknull: Arr<boolean> = null;
  resulttype: Oid = 0;
  escontext: ErrorSaveContext = null;
  $copy(s: any): void { this.constraintname = s.constraintname; this.checkvalue = s.checkvalue; this.checknull = s.checknull; this.resulttype = s.resulttype; this.escontext = s.escontext; }
  $clear(): void { this.constraintname = null; this.checkvalue = null; this.checknull = null; this.resulttype = 0; this.escontext = null; }
  static at(p: ExprEvalStep_d_domaincheck, i: number): ExprEvalStep_d_domaincheck { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["constraintname", 0, "ptr", 0], ["checkvalue", 8, "ptr", 0], ["checknull", 16, "ptr", 0], ["resulttype", 24, "u32", 0], ["escontext", 32, "ptr", 0]];
}

/** for EEOP_HASH_SET_INITVAL */
export class ExprEvalStep_d_hashdatum_initvalue extends Struct {
  init_value: Datum = 0;
  $copy(s: any): void { this.init_value = s.init_value; }
  $clear(): void { this.init_value = 0; }
  static at(p: ExprEvalStep_d_hashdatum_initvalue, i: number): ExprEvalStep_d_hashdatum_initvalue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["init_value", 0, "datum", 0]];
}

/** for EEOP_HASHDATUM_(FIRST|NEXT32)[_STRICT] */
export class ExprEvalStep_d_hashdatum extends Struct {
  /** function's lookup data */
  finfo: FmgrInfo = null;
  /** arguments etc */
  fcinfo_data: FunctionCallInfoBaseData = null;
  /** actual call address */
  fn_addr: PGFunction = null;
  /** jump here on null */
  jumpdone: number = 0;
  /** intermediate hash result */
  iresult: NullableDatum = null;
  $copy(s: any): void { this.finfo = s.finfo; this.fcinfo_data = s.fcinfo_data; this.fn_addr = s.fn_addr; this.jumpdone = s.jumpdone; this.iresult = s.iresult; }
  $clear(): void { this.finfo = null; this.fcinfo_data = null; this.fn_addr = null; this.jumpdone = 0; this.iresult = null; }
  static at(p: ExprEvalStep_d_hashdatum, i: number): ExprEvalStep_d_hashdatum { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["finfo", 0, "ptr", 0], ["fcinfo_data", 8, "ptr", 0], ["fn_addr", 16, "ptr", 0], ["jumpdone", 24, "i32", 0], ["iresult", 32, "ptr", 0]];
}

/** for EEOP_CONVERT_ROWTYPE */
export class ExprEvalStep_d_convert_rowtype extends Struct {
  /** input composite type */
  inputtype: Oid = 0;
  /** output composite type */
  outputtype: Oid = 0;
  /** cache for input type */
  incache: ExprEvalRowtypeCache = null;
  /** cache for output type */
  outcache: ExprEvalRowtypeCache = null;
  /** column mapping */
  map: TupleConversionMap = null;
  $copy(s: any): void { this.inputtype = s.inputtype; this.outputtype = s.outputtype; this.incache = s.incache; this.outcache = s.outcache; this.map = s.map; }
  $clear(): void { this.inputtype = 0; this.outputtype = 0; this.incache = null; this.outcache = null; this.map = null; }
  static at(p: ExprEvalStep_d_convert_rowtype, i: number): ExprEvalStep_d_convert_rowtype { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["inputtype", 0, "u32", 0], ["outputtype", 4, "u32", 0], ["incache", 8, "ptr", 0], ["outcache", 16, "ptr", 0], ["map", 24, "ptr", 0]];
}

/** for EEOP_SCALARARRAYOP */
export class ExprEvalStep_d_scalararrayop extends Struct {
  /** InvalidOid if not yet filled */
  element_type: Oid = 0;
  /** use OR or AND semantics? */
  useOr: boolean = false;
  /** array element type storage info */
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
  /** function's lookup data */
  finfo: FmgrInfo = null;
  /** arguments etc */
  fcinfo_data: FunctionCallInfoBaseData = null;
  /** actual call address */
  fn_addr: PGFunction = null;
  $copy(s: any): void { this.element_type = s.element_type; this.useOr = s.useOr; this.typlen = s.typlen; this.typbyval = s.typbyval; this.typalign = s.typalign; this.finfo = s.finfo; this.fcinfo_data = s.fcinfo_data; this.fn_addr = s.fn_addr; }
  $clear(): void { this.element_type = 0; this.useOr = false; this.typlen = 0; this.typbyval = false; this.typalign = 0; this.finfo = null; this.fcinfo_data = null; this.fn_addr = null; }
  static at(p: ExprEvalStep_d_scalararrayop, i: number): ExprEvalStep_d_scalararrayop { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["element_type", 0, "u32", 0], ["useOr", 4, "bool", 0], ["typlen", 6, "i16", 0], ["typbyval", 8, "bool", 0], ["typalign", 9, "i8", 0], ["finfo", 16, "ptr", 0], ["fcinfo_data", 24, "ptr", 0], ["fn_addr", 32, "ptr", 0]];
}

/** for EEOP_HASHED_SCALARARRAYOP */
export class ExprEvalStep_d_hashedscalararrayop extends Struct {
  has_nulls: boolean = false;
  /** true for IN and false for NOT IN */
  inclause: boolean = false;
  null_lhs_result: boolean = false;
  null_lhs_isnull: boolean = false;
  elements_tab: ScalarArrayOpExprHashTable = null;
  /** function's lookup data */
  finfo: FmgrInfo = null;
  /** arguments etc */
  fcinfo_data: FunctionCallInfoBaseData = null;
  saop: ScalarArrayOpExpr = null;
  $copy(s: any): void { this.has_nulls = s.has_nulls; this.inclause = s.inclause; this.null_lhs_result = s.null_lhs_result; this.null_lhs_isnull = s.null_lhs_isnull; this.elements_tab = s.elements_tab; this.finfo = s.finfo; this.fcinfo_data = s.fcinfo_data; this.saop = s.saop; }
  $clear(): void { this.has_nulls = false; this.inclause = false; this.null_lhs_result = false; this.null_lhs_isnull = false; this.elements_tab = null; this.finfo = null; this.fcinfo_data = null; this.saop = null; }
  static at(p: ExprEvalStep_d_hashedscalararrayop, i: number): ExprEvalStep_d_hashedscalararrayop { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["has_nulls", 0, "bool", 0], ["inclause", 1, "bool", 0], ["null_lhs_result", 2, "bool", 0], ["null_lhs_isnull", 3, "bool", 0], ["elements_tab", 8, "ptr", 0], ["finfo", 16, "ptr", 0], ["fcinfo_data", 24, "ptr", 0], ["saop", 32, "ptr", 0]];
}

/** for EEOP_XMLEXPR */
export class ExprEvalStep_d_xmlexpr extends Struct {
  /** original expression node */
  xexpr: XmlExpr = null;
  named_argvalue: Arr<Datum> = null;
  named_argnull: Arr<boolean> = null;
  argvalue: Arr<Datum> = null;
  argnull: Arr<boolean> = null;
  $copy(s: any): void { this.xexpr = s.xexpr; this.named_argvalue = s.named_argvalue; this.named_argnull = s.named_argnull; this.argvalue = s.argvalue; this.argnull = s.argnull; }
  $clear(): void { this.xexpr = null; this.named_argvalue = null; this.named_argnull = null; this.argvalue = null; this.argnull = null; }
  static at(p: ExprEvalStep_d_xmlexpr, i: number): ExprEvalStep_d_xmlexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["xexpr", 0, "ptr", 0], ["named_argvalue", 8, "ptr", 0], ["named_argnull", 16, "ptr", 0], ["argvalue", 24, "ptr", 0], ["argnull", 32, "ptr", 0]];
}

/** for EEOP_JSON_CONSTRUCTOR */
export class ExprEvalStep_d_json_constructor extends Struct {
  jcstate: JsonConstructorExprState = null;
  $copy(s: any): void { this.jcstate = s.jcstate; }
  $clear(): void { this.jcstate = null; }
  static at(p: ExprEvalStep_d_json_constructor, i: number): ExprEvalStep_d_json_constructor { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["jcstate", 0, "ptr", 0]];
}

/** for EEOP_AGGREF */
export class ExprEvalStep_d_aggref extends Struct {
  aggno: number = 0;
  $copy(s: any): void { this.aggno = s.aggno; }
  $clear(): void { this.aggno = 0; }
  static at(p: ExprEvalStep_d_aggref, i: number): ExprEvalStep_d_aggref { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 4;
  static $layout: Layout = [["aggno", 0, "i32", 0]];
}

/** for EEOP_GROUPING_FUNC */
export class ExprEvalStep_d_grouping_func extends Struct {
  /** integer list of column numbers */
  clauses: List = null;
  $copy(s: any): void { this.clauses = s.clauses; }
  $clear(): void { this.clauses = null; }
  static at(p: ExprEvalStep_d_grouping_func, i: number): ExprEvalStep_d_grouping_func { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["clauses", 0, "ptr", 0]];
}

/** for EEOP_WINDOW_FUNC */
export class ExprEvalStep_d_window_func extends Struct {
  wfstate: WindowFuncExprState = null;
  $copy(s: any): void { this.wfstate = s.wfstate; }
  $clear(): void { this.wfstate = null; }
  static at(p: ExprEvalStep_d_window_func, i: number): ExprEvalStep_d_window_func { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["wfstate", 0, "ptr", 0]];
}

/** for EEOP_SUBPLAN */
export class ExprEvalStep_d_subplan extends Struct {
  sstate: SubPlanState = null;
  $copy(s: any): void { this.sstate = s.sstate; }
  $clear(): void { this.sstate = null; }
  static at(p: ExprEvalStep_d_subplan, i: number): ExprEvalStep_d_subplan { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["sstate", 0, "ptr", 0]];
}

/** for EEOP_AGG_*DESERIALIZE */
export class ExprEvalStep_d_agg_deserialize extends Struct {
  fcinfo_data: FunctionCallInfoBaseData = null;
  jumpnull: number = 0;
  $copy(s: any): void { this.fcinfo_data = s.fcinfo_data; this.jumpnull = s.jumpnull; }
  $clear(): void { this.fcinfo_data = null; this.jumpnull = 0; }
  static at(p: ExprEvalStep_d_agg_deserialize, i: number): ExprEvalStep_d_agg_deserialize { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["fcinfo_data", 0, "ptr", 0], ["jumpnull", 8, "i32", 0]];
}

/** for EEOP_AGG_STRICT_INPUT_CHECK_NULLS / STRICT_INPUT_CHECK_ARGS */
export class ExprEvalStep_d_agg_strict_input_check extends Struct {
  args: NullableDatum = null;
  nulls: Arr<boolean> = null;
  nargs: number = 0;
  jumpnull: number = 0;
  $copy(s: any): void { this.args = s.args; this.nulls = s.nulls; this.nargs = s.nargs; this.jumpnull = s.jumpnull; }
  $clear(): void { this.args = null; this.nulls = null; this.nargs = 0; this.jumpnull = 0; }
  static at(p: ExprEvalStep_d_agg_strict_input_check, i: number): ExprEvalStep_d_agg_strict_input_check { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["args", 0, "ptr", 0], ["nulls", 8, "ptr", 0], ["nargs", 16, "i32", 0], ["jumpnull", 20, "i32", 0]];
}

/** for EEOP_AGG_PLAIN_PERGROUP_NULLCHECK */
export class ExprEvalStep_d_agg_plain_pergroup_nullcheck extends Struct {
  setoff: number = 0;
  jumpnull: number = 0;
  $copy(s: any): void { this.setoff = s.setoff; this.jumpnull = s.jumpnull; }
  $clear(): void { this.setoff = 0; this.jumpnull = 0; }
  static at(p: ExprEvalStep_d_agg_plain_pergroup_nullcheck, i: number): ExprEvalStep_d_agg_plain_pergroup_nullcheck { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["setoff", 0, "i32", 0], ["jumpnull", 4, "i32", 0]];
}

/** for EEOP_AGG_PRESORTED_DISTINCT_{SINGLE,MULTI} */
export class ExprEvalStep_d_agg_presorted_distinctcheck extends Struct {
  pertrans: AggStatePerTransData = null;
  aggcontext: ExprContext = null;
  jumpdistinct: number = 0;
  $copy(s: any): void { this.pertrans = s.pertrans; this.aggcontext = s.aggcontext; this.jumpdistinct = s.jumpdistinct; }
  $clear(): void { this.pertrans = null; this.aggcontext = null; this.jumpdistinct = 0; }
  static at(p: ExprEvalStep_d_agg_presorted_distinctcheck, i: number): ExprEvalStep_d_agg_presorted_distinctcheck { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["pertrans", 0, "ptr", 0], ["aggcontext", 8, "ptr", 0], ["jumpdistinct", 16, "i32", 0]];
}

/** for EEOP_AGG_ORDERED_TRANS_{DATUM,TUPLE} */
export class ExprEvalStep_d_agg_trans extends Struct {
  pertrans: AggStatePerTransData = null;
  aggcontext: ExprContext = null;
  setno: number = 0;
  transno: number = 0;
  setoff: number = 0;
  $copy(s: any): void { this.pertrans = s.pertrans; this.aggcontext = s.aggcontext; this.setno = s.setno; this.transno = s.transno; this.setoff = s.setoff; }
  $clear(): void { this.pertrans = null; this.aggcontext = null; this.setno = 0; this.transno = 0; this.setoff = 0; }
  static at(p: ExprEvalStep_d_agg_trans, i: number): ExprEvalStep_d_agg_trans { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["pertrans", 0, "ptr", 0], ["aggcontext", 8, "ptr", 0], ["setno", 16, "i32", 0], ["transno", 20, "i32", 0], ["setoff", 24, "i32", 0]];
}

/** for EEOP_IS_JSON */
export class ExprEvalStep_d_is_json extends Struct {
  /** original expression node */
  pred: JsonIsPredicate = null;
  $copy(s: any): void { this.pred = s.pred; }
  $clear(): void { this.pred = null; }
  static at(p: ExprEvalStep_d_is_json, i: number): ExprEvalStep_d_is_json { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["pred", 0, "ptr", 0]];
}

/** for EEOP_JSONEXPR_PATH */
export class ExprEvalStep_d_jsonexpr extends Struct {
  jsestate: JsonExprState = null;
  $copy(s: any): void { this.jsestate = s.jsestate; }
  $clear(): void { this.jsestate = null; }
  static at(p: ExprEvalStep_d_jsonexpr, i: number): ExprEvalStep_d_jsonexpr { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["jsestate", 0, "ptr", 0]];
}

/** for EEOP_JSONEXPR_COERCION */
export class ExprEvalStep_d_jsonexpr_coercion extends Struct {
  targettype: Oid = 0;
  targettypmod: number = 0;
  omit_quotes: boolean = false;
  exists_coerce: boolean = false;
  exists_cast_to_int: boolean = false;
  exists_check_domain: boolean = false;
  json_coercion_cache$v: any = null;
  json_coercion_cache$p: Arr<any> = null;
  get json_coercion_cache(): any { const p = this.json_coercion_cache$p; return p === null ? this.json_coercion_cache$v : p[0]; }
  set json_coercion_cache(v: any) { const p = this.json_coercion_cache$p; if (p === null) this.json_coercion_cache$v = v; else p[0] = v; }
  get json_coercion_cache$(): Arr<any> { return (this.json_coercion_cache$p ??= fieldBox(this.json_coercion_cache$v, "ptr")); }
  escontext: ErrorSaveContext = null;
  $copy(s: any): void { this.targettype = s.targettype; this.targettypmod = s.targettypmod; this.omit_quotes = s.omit_quotes; this.exists_coerce = s.exists_coerce; this.exists_cast_to_int = s.exists_cast_to_int; this.exists_check_domain = s.exists_check_domain; this.json_coercion_cache = s.json_coercion_cache; this.escontext = s.escontext; }
  $clear(): void { this.targettype = 0; this.targettypmod = 0; this.omit_quotes = false; this.exists_coerce = false; this.exists_cast_to_int = false; this.exists_check_domain = false; this.json_coercion_cache = null; this.escontext = null; }
  static at(p: ExprEvalStep_d_jsonexpr_coercion, i: number): ExprEvalStep_d_jsonexpr_coercion { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["targettype", 0, "u32", 0], ["targettypmod", 4, "i32", 0], ["omit_quotes", 8, "bool", 0], ["exists_coerce", 9, "bool", 0], ["exists_cast_to_int", 10, "bool", 0], ["exists_check_domain", 11, "bool", 0], ["json_coercion_cache", 16, "ptr", 0], ["escontext", 24, "ptr", 0]];
}

/** Non-inline data for container operations */
export class SubscriptingRefState extends Struct {
  /** is it assignment, or just fetch? */
  isassignment: boolean = false;
  workspace: any = null;
  numupper: number = 0;
  /** indicates if this position is supplied */
  upperprovided: Arr<boolean> = null;
  upperindex: Arr<Datum> = null;
  upperindexnull: Arr<boolean> = null;
  numlower: number = 0;
  lowerprovided: Arr<boolean> = null;
  lowerindex: Arr<Datum> = null;
  lowerindexnull: Arr<boolean> = null;
  replacevalue$v: Datum = 0;
  replacevalue$p: Arr<Datum> = null;
  get replacevalue(): Datum { const p = this.replacevalue$p; return p === null ? this.replacevalue$v : p[0]; }
  set replacevalue(v: Datum) { const p = this.replacevalue$p; if (p === null) this.replacevalue$v = v; else p[0] = v; }
  get replacevalue$(): Arr<Datum> { return (this.replacevalue$p ??= fieldBox(this.replacevalue$v, "datum")); }
  replacenull$v: boolean = false;
  replacenull$p: Arr<boolean> = null;
  get replacenull(): boolean { const p = this.replacenull$p; return p === null ? this.replacenull$v : p[0]; }
  set replacenull(v: boolean) { const p = this.replacenull$p; if (p === null) this.replacenull$v = v; else p[0] = v; }
  get replacenull$(): Arr<boolean> { return (this.replacenull$p ??= fieldBox(this.replacenull$v, "bool")); }
  prevvalue$v: Datum = 0;
  prevvalue$p: Arr<Datum> = null;
  get prevvalue(): Datum { const p = this.prevvalue$p; return p === null ? this.prevvalue$v : p[0]; }
  set prevvalue(v: Datum) { const p = this.prevvalue$p; if (p === null) this.prevvalue$v = v; else p[0] = v; }
  get prevvalue$(): Arr<Datum> { return (this.prevvalue$p ??= fieldBox(this.prevvalue$v, "datum")); }
  prevnull$v: boolean = false;
  prevnull$p: Arr<boolean> = null;
  get prevnull(): boolean { const p = this.prevnull$p; return p === null ? this.prevnull$v : p[0]; }
  set prevnull(v: boolean) { const p = this.prevnull$p; if (p === null) this.prevnull$v = v; else p[0] = v; }
  get prevnull$(): Arr<boolean> { return (this.prevnull$p ??= fieldBox(this.prevnull$v, "bool")); }
  $copy(s: any): void { this.isassignment = s.isassignment; this.workspace = s.workspace; this.numupper = s.numupper; this.upperprovided = s.upperprovided; this.upperindex = s.upperindex; this.upperindexnull = s.upperindexnull; this.numlower = s.numlower; this.lowerprovided = s.lowerprovided; this.lowerindex = s.lowerindex; this.lowerindexnull = s.lowerindexnull; this.replacevalue = s.replacevalue; this.replacenull = s.replacenull; this.prevvalue = s.prevvalue; this.prevnull = s.prevnull; }
  $clear(): void { this.isassignment = false; this.workspace = null; this.numupper = 0; this.upperprovided = null; this.upperindex = null; this.upperindexnull = null; this.numlower = 0; this.lowerprovided = null; this.lowerindex = null; this.lowerindexnull = null; this.replacevalue = 0; this.replacenull = false; this.prevvalue = 0; this.prevnull = false; }
  static at(p: SubscriptingRefState, i: number): SubscriptingRefState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["isassignment", 0, "bool", 0], ["workspace", 8, "ptr", 0], ["numupper", 16, "i32", 0], ["upperprovided", 24, "ptr", 0], ["upperindex", 32, "ptr", 0], ["upperindexnull", 40, "ptr", 0], ["numlower", 48, "i32", 0], ["lowerprovided", 56, "ptr", 0], ["lowerindex", 64, "ptr", 0], ["lowerindexnull", 72, "ptr", 0], ["replacevalue", 80, "datum", 0], ["replacenull", 88, "bool", 0], ["prevvalue", 96, "datum", 0], ["prevnull", 104, "bool", 0]];
}

/** Execution step methods used for SubscriptingRef */
export class SubscriptExecSteps extends Struct {
  /** process subscripts */
  sbs_check_subscripts: ExecEvalBoolSubroutine = null;
  /** fetch an element */
  sbs_fetch: ExecEvalSubroutine = null;
  /** assign to an element */
  sbs_assign: ExecEvalSubroutine = null;
  /** fetch old value for assignment */
  sbs_fetch_old: ExecEvalSubroutine = null;
  $copy(s: any): void { this.sbs_check_subscripts = s.sbs_check_subscripts; this.sbs_fetch = s.sbs_fetch; this.sbs_assign = s.sbs_assign; this.sbs_fetch_old = s.sbs_fetch_old; }
  $clear(): void { this.sbs_check_subscripts = null; this.sbs_fetch = null; this.sbs_assign = null; this.sbs_fetch_old = null; }
  static at(p: SubscriptExecSteps, i: number): SubscriptExecSteps { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["sbs_check_subscripts", 0, "ptr", 0], ["sbs_fetch", 8, "ptr", 0], ["sbs_assign", 16, "ptr", 0], ["sbs_fetch_old", 24, "ptr", 0]];
}

/** EEOP_JSON_CONSTRUCTOR state, too big to inline */
export class JsonConstructorExprState extends Struct {
  constructor_: JsonConstructorExpr = null;
  arg_values: Arr<Datum> = null;
  arg_nulls: Arr<boolean> = null;
  arg_types: Arr<Oid> = null;
  /** cache for datum_to_json[b]() */
  arg_type_cache: JsonConstructorExprState_ = null;
  nargs: number = 0;
  $copy(s: any): void { this.constructor_ = s.constructor_; this.arg_values = s.arg_values; this.arg_nulls = s.arg_nulls; this.arg_types = s.arg_types; this.arg_type_cache = s.arg_type_cache; this.nargs = s.nargs; }
  $clear(): void { this.constructor_ = null; this.arg_values = null; this.arg_nulls = null; this.arg_types = null; this.arg_type_cache = null; this.nargs = 0; }
  static at(p: JsonConstructorExprState, i: number): JsonConstructorExprState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["constructor_", 0, "ptr", 0], ["arg_values", 8, "ptr", 0], ["arg_nulls", 16, "ptr", 0], ["arg_types", 24, "ptr", 0], ["arg_type_cache", 32, "ptr", 0], ["nargs", 40, "i32", 0]];
}

export class JsonConstructorExprState_ extends Struct {
  category: number = 0;
  outfuncid: Oid = 0;
  $copy(s: any): void { this.category = s.category; this.outfuncid = s.outfuncid; }
  $clear(): void { this.category = 0; this.outfuncid = 0; }
  static at(p: JsonConstructorExprState_, i: number): JsonConstructorExprState_ { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["category", 0, "i32", 0], ["outfuncid", 4, "u32", 0]];
}
