// makefuncs.c
//   creator functions for various nodes. The functions here are for the
//   most frequently created nodes.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/nodes/makefuncs.c
import { list_make1_impl, list_make2_impl } from './list.ts';
import { exprCollation, exprType, exprTypmod } from './nodeFuncs.ts';
import { makeString } from './value.ts';
import { get_rel_name, get_rel_type_id, get_typlenbyval, type_is_rowtype } from '../utils/cache/lsyscache.ts';
import { errcode, errmsg } from '../utils/error/elog.ts';
import { pg_detoast_datum } from '../utils/fmgr/fmgr.ts';
import { CurrentMemoryContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { RELPERSISTENCE_PERMANENT } from '../../include/catalog/pg_class_d.ts';
import { BOOLOID, RECORDOID } from '../../include/catalog/pg_type_d.ts';
import { IndexInfo } from '../../include/nodes/execnodes.ts';
import { is_andclause } from '../../include/nodes/nodeFuncs.inline.ts';
import { T_A_Const, T_A_Expr, T_Alias, T_BoolExpr, T_ColumnDef, T_Const, T_Constraint, T_DefElem, T_FromExpr, T_FuncCall, T_FuncExpr, T_GroupingSet, T_IndexInfo, T_JsonBehavior, T_JsonFormat, T_JsonIsPredicate, T_JsonKeyValue, T_JsonTablePath, T_JsonTablePathSpec, T_JsonValueExpr, T_List, T_OpExpr, T_RangeVar, T_RelabelType, T_String, T_TargetEntry, T_TypeName, T_VacuumRelation, T_Var } from '../../include/nodes/nodes.ts';
import { A_Const, A_Expr, CONSTR_NOTNULL, ColumnDef, Constraint, DEFELEM_UNSPEC, DefElem, FuncCall, GroupingSet, JsonKeyValue, JsonTablePathSpec, RTE_FUNCTION, RTE_RELATION, RTE_SUBQUERY, TypeName, VacuumRelation } from '../../include/nodes/parsenodes.ts';
import { list_length, list_make_ptr_cell, list_nth_cell } from '../../include/nodes/pg_list.inline.ts';
import { AND_EXPR, Alias, BoolExpr, Const, FromExpr, FuncExpr, JsonBehavior, JsonFormat, JsonIsPredicate, JsonTablePath, JsonValueExpr, NOT_EXPR, OR_EXPR, OpExpr, RangeVar, RelabelType, TargetEntry, VAR_RETURNING_DEFAULT, Var } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { Datum, Ptr, makeNode, sizeof } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetPointer } from '../../runtime/datum.ts';
import { ereport } from '../../runtime/error.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { Index } from '../../include/c.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { A_Expr_Kind, DefElemAction, GroupingSetKind, RangeTblEntry } from '../../include/nodes/parsenodes.ts';
import type { List } from '../../include/nodes/pg_list.ts';
import type { BoolExprType, CoercionForm, Expr, JsonBehaviorType, JsonEncoding, JsonFormatType, JsonValueType } from '../../include/nodes/primnodes.ts';
import type { String } from '../../include/nodes/value.ts';
import type { Oid } from '../../include/postgres_ext.ts';

/** For error reports. */
const $c = 'makefuncs.c';

/**
 * makeA_Expr -
 *   makes an A_Expr node
 */
export function makeA_Expr(kind: A_Expr_Kind, name: List, lexpr: Node, rexpr: Node, location: number): A_Expr {
  const a: A_Expr = makeNode(A_Expr, T_A_Expr);
  a.kind = kind;
  a.name = name;
  a.lexpr = lexpr;
  a.rexpr = rexpr;
  a.location = location;
  return a;
}

/**
 * makeSimpleA_Expr -
 *   As above, given a simple (unqualified) operator name
 */
export function makeSimpleA_Expr(kind: A_Expr_Kind, name: Ptr, lexpr: Node, rexpr: Node, location: number): A_Expr {
  const a: A_Expr = makeNode(A_Expr, T_A_Expr);
  a.kind = kind;
  a.name = list_make1_impl(T_List, list_make_ptr_cell(makeString(name)));
  a.lexpr = lexpr;
  a.rexpr = rexpr;
  a.location = location;
  return a;
}

/**
 * makeVar -
 *   creates a Var node
 */
export function makeVar(varno: number, varattno: AttrNumber, vartype: Oid, vartypmod: number, varcollid: Oid, varlevelsup: Index): Var {
  const var_: Var = makeNode(Var, T_Var);
  var_.varno = varno;
  var_.varattno = varattno;
  var_.vartype = vartype;
  var_.vartypmod = vartypmod;
  var_.varcollid = varcollid;
  var_.varlevelsup = varlevelsup;
  // Only a few callers need to make Var nodes with varreturningtype
  // different from VAR_RETURNING_DEFAULT, non-null varnullingrels, or with
  // varnosyn/varattnosyn different from varno/varattno.  We don't provide
  // separate arguments for them, but just initialize them to sensible
  // default values.  This reduces code clutter and chance of error for most
  // callers.
  var_.varreturningtype = VAR_RETURNING_DEFAULT;
  var_.varnullingrels = null;
  var_.varnosyn = varno >>> 0;
  var_.varattnosyn = varattno;
  // Likewise, we just set location to "unknown" here
  var_.location = -1;
  return var_;
}

/**
 * makeVarFromTargetEntry -
 *   convenience function to create a same-level Var node from a
 *   TargetEntry
 */
export function makeVarFromTargetEntry(varno: number, tle: TargetEntry): Var {
  return makeVar(varno, tle.resno, exprType(tle.expr as any as Node), exprTypmod(tle.expr as any as Node), exprCollation(tle.expr as any as Node), 0);
}

/**
 * makeWholeRowVar -
 *   creates a Var node representing a whole row of the specified RTE
 *
 * A whole-row reference is a Var with varno set to the correct range
 * table entry, and varattno == 0 to signal that it references the whole
 * tuple.  (Use of zero here is unclean, since it could easily be confused
 * with error cases, but it's not worth changing now.)  The vartype indicates
 * a rowtype; either a named composite type, or a domain over a named
 * composite type (only possible if the RTE is a function returning that),
 * or RECORD.  This function encapsulates the logic for determining the
 * correct rowtype OID to use.
 *
 * If allowScalar is true, then for the case where the RTE is a single function
 * returning a non-composite result type, we produce a normal Var referencing
 * the function's result directly, instead of the single-column composite
 * value that the whole-row notation might otherwise suggest.
 */
export function makeWholeRowVar(rte: RangeTblEntry, varno: number, varlevelsup: Index, allowScalar: boolean): Var {
  let result: Var = null;
  let toid: Oid = 0;
  let fexpr: Node = null;
  switch (rte.rtekind) {
    case RTE_RELATION:
      // relation: the rowtype is a named composite type
      toid = get_rel_type_id(rte.relid);
      if (toid === 0) {
        throw ereport(21, $c, 152, 'makeWholeRowVar')(errcode(151027844), errmsg("relation \"%s\" does not have a composite type", get_rel_name(rte.relid)));
      }
      result = makeVar(varno, InvalidAttrNumber, toid, -1, InvalidOid, varlevelsup);
      break;
    case RTE_SUBQUERY:
      // For a standard subquery, the Var should be of RECORD type.
      // However, if we're looking at a subquery that was expanded from
      // a view or SRF (only possible during planning), we must use the
      // appropriate rowtype, so that the resulting Var has the same
      // type that we would have produced from the original RTE.
      if (rte.relid !== 0) {
        // Subquery was expanded from a view
        toid = get_rel_type_id(rte.relid);
        if (toid === 0) {
          throw ereport(21, $c, 178, 'makeWholeRowVar')(errcode(151027844), errmsg("relation \"%s\" does not have a composite type", get_rel_name(rte.relid)));
        }
      } else if (rte.functions) {
        // Subquery was expanded from a set-returning function.  That
        // would not have happened if there's more than one function
        // or ordinality was requested.  We also needn't worry about
        // the allowScalar case, since the planner doesn't use that.
        // Otherwise this must match the RTE_FUNCTION code below.
        fexpr = list_nth_cell(rte.functions, 0).ptr_value.funcexpr;
        toid = exprType(fexpr);
        if (!type_is_rowtype(toid)) {
          toid = RECORDOID;
        }
      } else {
        // Normal subquery-in-FROM
        toid = RECORDOID;
      }
      result = makeVar(varno, InvalidAttrNumber, toid, -1, InvalidOid, varlevelsup);
      break;
    case RTE_FUNCTION:
      // If there's more than one function, or ordinality is requested,
      // force a RECORD result, since there's certainly more than one
      // column involved and it can't be a known named type.
      if (rte.funcordinality || list_length(rte.functions) !== 1) {
        // always produces an anonymous RECORD result
        result = makeVar(varno, InvalidAttrNumber, RECORDOID, -1, InvalidOid, varlevelsup);
        break;
      }
      fexpr = list_nth_cell(rte.functions, 0).ptr_value.funcexpr;
      toid = exprType(fexpr);
      if (type_is_rowtype(toid)) {
        // func returns composite; same as relation case
        result = makeVar(varno, InvalidAttrNumber, toid, -1, InvalidOid, varlevelsup);
      } else if (allowScalar) {
        // func returns scalar; just return its output as-is
        result = makeVar(varno, 1, toid, -1, exprCollation(fexpr), varlevelsup);
      } else {
        // func returns scalar, but we want a composite result
        result = makeVar(varno, InvalidAttrNumber, RECORDOID, -1, InvalidOid, varlevelsup);
      }
      break;
    default:
      // RTE is a join, tablefunc, VALUES, CTE, etc.  We represent these
      // cases as a whole-row Var of RECORD type.  (Note that in most
      // cases the Var will be expanded to a RowExpr during planning,
      // but that is not our concern here.)
      result = makeVar(varno, InvalidAttrNumber, RECORDOID, -1, InvalidOid, varlevelsup);
      break;
  }
  return result;
}

/**
 * makeTargetEntry -
 *   creates a TargetEntry node
 */
export function makeTargetEntry(expr: Expr, resno: AttrNumber, resname: Ptr, resjunk: boolean): TargetEntry {
  const tle: TargetEntry = makeNode(TargetEntry, T_TargetEntry);
  tle.expr = expr;
  tle.resno = resno;
  tle.resname = resname;
  // We always set these fields to 0. If the caller wants to change them he
  // must do so explicitly.  Few callers do that, so omitting these
  // arguments reduces the chance of error.
  tle.ressortgroupref = 0;
  tle.resorigtbl = InvalidOid;
  tle.resorigcol = 0;
  tle.resjunk = resjunk;
  return tle;
}

/**
 * flatCopyTargetEntry -
 *   duplicate a TargetEntry, but don't copy substructure
 *
 * This is commonly used when we just want to modify the resno or substitute
 * a new expression.
 */
export function flatCopyTargetEntry(src_tle: TargetEntry): TargetEntry {
  const tle: TargetEntry = makeNode(TargetEntry, T_TargetEntry);
  tle.$set(src_tle);
  return tle;
}

/**
 * makeFromExpr -
 *   creates a FromExpr node
 */
export function makeFromExpr(fromlist: List, quals: Node): FromExpr {
  const f: FromExpr = makeNode(FromExpr, T_FromExpr);
  f.fromlist = fromlist;
  f.quals = quals;
  return f;
}

/**
 * makeConst -
 *   creates a Const node
 */
export function makeConst(consttype: Oid, consttypmod: number, constcollid: Oid, constlen: number, constvalue: Datum, constisnull: boolean, constbyval: boolean): Const {
  const cnst: Const = makeNode(Const, T_Const);
  // If it's a varlena value, force it to be in non-expanded (non-toasted)
  // format; this avoids any possible dependency on external values and
  // improves consistency of representation, which is important for equal().
  if (!constisnull && constlen === -1) {
    constvalue = pg_detoast_datum(DatumGetPointer(constvalue)) ?? 0;
  }
  cnst.consttype = consttype;
  cnst.consttypmod = consttypmod;
  cnst.constcollid = constcollid;
  cnst.constlen = constlen;
  cnst.constvalue = constvalue;
  cnst.constisnull = constisnull;
  cnst.constbyval = constbyval;
  cnst.location = -1; // "unknown"
  return cnst;
}

/**
 * makeNullConst -
 *   creates a Const node representing a NULL of the specified type/typmod
 *
 * This is a convenience routine that just saves a lookup of the type's
 * storage properties.
 */
export function makeNullConst(consttype: Oid, consttypmod: number, constcollid: Oid): Const {
  const typLen = [0];
  const typByVal = [false];
  get_typlenbyval(consttype, typLen, typByVal);
  return makeConst(consttype, consttypmod, constcollid, typLen[0], 0, true, typByVal[0]);
}

/**
 * makeBoolConst -
 *   creates a Const node representing a boolean value (can be NULL too)
 */
export function makeBoolConst(value: boolean, isnull: boolean): Node {
  // note that pg_type.h hardwires size of bool as 1 ... duplicate it
  return makeConst(BOOLOID, -1, InvalidOid, 1, BoolGetDatum(value), isnull, true) as any as Node;
}

/**
 * makeBoolExpr -
 *   creates a BoolExpr node
 */
export function makeBoolExpr(boolop: BoolExprType, args: List, location: number): Expr {
  const b: BoolExpr = makeNode(BoolExpr, T_BoolExpr);
  b.boolop = boolop;
  b.args = args;
  b.location = location;
  return b;
}

/**
 * makeAlias -
 *   creates an Alias node
 *
 * NOTE: the given name is copied, but the colnames list (if any) isn't.
 */
export function makeAlias(aliasname: Ptr, colnames: List): Alias {
  const a: Alias = makeNode(Alias, T_Alias);
  a.aliasname = pstrdup(aliasname);
  a.colnames = colnames;
  return a;
}

/**
 * makeRelabelType -
 *   creates a RelabelType node
 */
export function makeRelabelType(arg: Expr, rtype: Oid, rtypmod: number, rcollid: Oid, rformat: CoercionForm): RelabelType {
  const r: RelabelType = makeNode(RelabelType, T_RelabelType);
  r.arg = arg;
  r.resulttype = rtype;
  r.resulttypmod = rtypmod;
  r.resultcollid = rcollid;
  r.relabelformat = rformat;
  r.location = -1;
  return r;
}

/**
 * makeRangeVar -
 *   creates a RangeVar node (rather oversimplified case)
 */
export function makeRangeVar(schemaname: Ptr, relname: Ptr, location: number): RangeVar {
  const r: RangeVar = makeNode(RangeVar, T_RangeVar);
  r.catalogname = null;
  r.schemaname = schemaname;
  r.relname = relname;
  r.inh = true;
  r.relpersistence = RELPERSISTENCE_PERMANENT;
  r.alias = null;
  r.location = location;
  return r;
}

/**
 * makeNotNullConstraint -
 *   creates a Constraint node for NOT NULL constraints
 */
export function makeNotNullConstraint(colname: String): Constraint {
  let notnull: Constraint = null;
  notnull = makeNode(Constraint, T_Constraint);
  notnull.contype = CONSTR_NOTNULL;
  notnull.conname = null;
  notnull.is_no_inherit = false;
  notnull.deferrable = false;
  notnull.initdeferred = false;
  notnull.location = -1;
  notnull.keys = list_make1_impl(T_List, list_make_ptr_cell(colname));
  notnull.is_enforced = true;
  notnull.skip_validation = false;
  notnull.initially_valid = true;
  return notnull;
}

/**
 * makeTypeName -
 * build a TypeName node for an unqualified name.
 *
 * typmod is defaulted, but can be changed later by caller.
 */
export function makeTypeName(typnam: Ptr): TypeName {
  return makeTypeNameFromNameList(list_make1_impl(T_List, list_make_ptr_cell(makeString(typnam))));
}

/**
 * makeTypeNameFromNameList -
 * build a TypeName node for a String list representing a qualified name.
 *
 * typmod is defaulted, but can be changed later by caller.
 */
export function makeTypeNameFromNameList(names: List): TypeName {
  const n: TypeName = makeNode(TypeName, T_TypeName);
  n.names = names;
  n.typmods = null;
  n.typemod = -1;
  n.location = -1;
  return n;
}

/**
 * makeTypeNameFromOid -
 * build a TypeName node to represent a type already known by OID/typmod.
 */
export function makeTypeNameFromOid(typeOid: Oid, typmod: number): TypeName {
  const n: TypeName = makeNode(TypeName, T_TypeName);
  n.typeOid = typeOid;
  n.typemod = typmod;
  n.location = -1;
  return n;
}

/**
 * makeColumnDef -
 * build a ColumnDef node to represent a simple column definition.
 *
 * Type and collation are specified by OID.
 * Other properties are all basic to start with.
 */
export function makeColumnDef(colname: Ptr, typeOid: Oid, typmod: number, collOid: Oid): ColumnDef {
  const n: ColumnDef = makeNode(ColumnDef, T_ColumnDef);
  n.colname = pstrdup(colname);
  n.typeName = makeTypeNameFromOid(typeOid, typmod);
  n.inhcount = 0;
  n.is_local = true;
  n.is_not_null = false;
  n.is_from_type = false;
  n.storage = 0;
  n.raw_default = null;
  n.cooked_default = null;
  n.collClause = null;
  n.collOid = collOid;
  n.constraints = null;
  n.fdwoptions = null;
  n.location = -1;
  return n;
}

/**
 * makeFuncExpr -
 * build an expression tree representing a function call.
 *
 * The argument expressions must have been transformed already.
 */
export function makeFuncExpr(funcid: Oid, rettype: Oid, args: List, funccollid: Oid, inputcollid: Oid, fformat: CoercionForm): FuncExpr {
  let funcexpr: FuncExpr = null;
  funcexpr = makeNode(FuncExpr, T_FuncExpr);
  funcexpr.funcid = funcid;
  funcexpr.funcresulttype = rettype;
  funcexpr.funcretset = false; // only allowed case here
  funcexpr.funcvariadic = false; // only allowed case here
  funcexpr.funcformat = fformat;
  funcexpr.funccollid = funccollid;
  funcexpr.inputcollid = inputcollid;
  funcexpr.args = args;
  funcexpr.location = -1;
  return funcexpr;
}

/**
 * makeStringConst -
 *   build a A_Const node of type T_String for given string
 */
export function makeStringConst(str: Ptr, location: number): Node {
  const n: A_Const = makeNode(A_Const, T_A_Const);
  n.val.type = T_String;
  n.val.sval = str;
  n.location = location;
  return n as any as Node;
}

/**
 * makeDefElem -
 * build a DefElem node
 *
 * This is sufficient for the "typical" case with an unqualified option name
 * and no special action.
 */
export function makeDefElem(name: Ptr, arg: Node, location: number): DefElem {
  const res: DefElem = makeNode(DefElem, T_DefElem);
  res.defnamespace = null;
  res.defname = name;
  res.arg = arg;
  res.defaction = DEFELEM_UNSPEC;
  res.location = location;
  return res;
}

/**
 * makeDefElemExtended -
 * build a DefElem node with all fields available to be specified
 */
export function makeDefElemExtended(nameSpace: Ptr, name: Ptr, arg: Node, defaction: DefElemAction, location: number): DefElem {
  const res: DefElem = makeNode(DefElem, T_DefElem);
  res.defnamespace = nameSpace;
  res.defname = name;
  res.arg = arg;
  res.defaction = defaction;
  res.location = location;
  return res;
}

/**
 * makeFuncCall -
 *
 * Initialize a FuncCall struct with the information every caller must
 * supply.  Any non-default parameters have to be inserted by the caller.
 */
export function makeFuncCall(name: List, args: List, funcformat: CoercionForm, location: number): FuncCall {
  const n: FuncCall = makeNode(FuncCall, T_FuncCall);
  n.funcname = name;
  n.args = args;
  n.agg_order = null;
  n.agg_filter = null;
  n.over = null;
  n.agg_within_group = false;
  n.agg_star = false;
  n.agg_distinct = false;
  n.func_variadic = false;
  n.funcformat = funcformat;
  n.location = location;
  return n;
}

/**
 * make_opclause
 *   Creates an operator clause given its operator info, left operand
 *   and right operand (pass NULL to create single-operand clause),
 *   and collation info.
 */
export function make_opclause(opno: Oid, opresulttype: Oid, opretset: boolean, leftop: Expr, rightop: Expr, opcollid: Oid, inputcollid: Oid): Expr {
  const expr: OpExpr = makeNode(OpExpr, T_OpExpr);
  expr.opno = opno;
  expr.opfuncid = InvalidOid;
  expr.opresulttype = opresulttype;
  expr.opretset = opretset;
  expr.opcollid = opcollid;
  expr.inputcollid = inputcollid;
  if (rightop) {
    expr.args = list_make2_impl(T_List, list_make_ptr_cell(leftop), list_make_ptr_cell(rightop));
  } else {
    expr.args = list_make1_impl(T_List, list_make_ptr_cell(leftop));
  }
  expr.location = -1;
  return expr;
}

/**
 * make_andclause
 *
 * Creates an 'and' clause given a list of its subclauses.
 */
export function make_andclause(andclauses: List): Expr {
  const expr: BoolExpr = makeNode(BoolExpr, T_BoolExpr);
  expr.boolop = AND_EXPR;
  expr.args = andclauses;
  expr.location = -1;
  return expr;
}

/**
 * make_orclause
 *
 * Creates an 'or' clause given a list of its subclauses.
 */
export function make_orclause(orclauses: List): Expr {
  const expr: BoolExpr = makeNode(BoolExpr, T_BoolExpr);
  expr.boolop = OR_EXPR;
  expr.args = orclauses;
  expr.location = -1;
  return expr;
}

/**
 * make_notclause
 *
 * Create a 'not' clause given the expression to be negated.
 */
export function make_notclause(notclause: Expr): Expr {
  const expr: BoolExpr = makeNode(BoolExpr, T_BoolExpr);
  expr.boolop = NOT_EXPR;
  expr.args = list_make1_impl(T_List, list_make_ptr_cell(notclause));
  expr.location = -1;
  return expr;
}

/**
 * make_and_qual
 *
 * Variant of make_andclause for ANDing two qual conditions together.
 * Qual conditions have the property that a NULL nodetree is interpreted
 * as 'true'.
 *
 * NB: this makes no attempt to preserve AND/OR flatness; so it should not
 * be used on a qual that has already been run through prepqual.c.
 */
export function make_and_qual(qual1: Node, qual2: Node): Node {
  if (qual1 === null) {
    return qual2;
  }
  if (qual2 === null) {
    return qual1;
  }
  return make_andclause(list_make2_impl(T_List, list_make_ptr_cell(qual1), list_make_ptr_cell(qual2))) as any as Node;
}

/**
 * The planner and executor usually represent qualification expressions
 * as lists of boolean expressions with implicit AND semantics.
 *
 * These functions convert between an AND-semantics expression list and the
 * ordinary representation of a boolean expression.
 *
 * Note that an empty list is considered equivalent to TRUE.
 */
export function make_ands_explicit(andclauses: List): Expr {
  if (andclauses === null) {
    return makeBoolConst(true, false) as any as Expr;
  } else if (list_length(andclauses) === 1) {
    return list_nth_cell(andclauses, 0).ptr_value;
  } else {
    return make_andclause(andclauses);
  }
}

export function make_ands_implicit(clause: Expr): List {
  // NB: because the parser sets the qual field to NULL in a query that has
  // no WHERE clause, we must consider a NULL input clause as TRUE, even
  // though one might more reasonably think it FALSE.
  if (clause === null) {
    return null; // NULL -> NIL list == TRUE
  } else if (is_andclause(clause)) {
    return (clause as any as BoolExpr).args;
  } else if ((clause as any as Node).type === T_Const && !(clause as any as Const).constisnull && DatumGetBool((clause as any as Const).constvalue)) {
    return null; // constant TRUE input -> NIL list
  } else {
    return list_make1_impl(T_List, list_make_ptr_cell(clause));
  }
}

/**
 * makeIndexInfo
 *   create an IndexInfo node
 */
export function makeIndexInfo(numattrs: number, numkeyattrs: number, amoid: Oid, expressions: List, predicates: List, unique: boolean, nulls_not_distinct: boolean, isready: boolean, concurrent: boolean, summarizing: boolean, withoutoverlaps: boolean): IndexInfo {
  const n: IndexInfo = makeNode(IndexInfo, T_IndexInfo);
  n.ii_NumIndexAttrs = numattrs;
  n.ii_NumIndexKeyAttrs = numkeyattrs;
  n.ii_Unique = unique;
  n.ii_NullsNotDistinct = nulls_not_distinct;
  n.ii_ReadyForInserts = isready;
  n.ii_CheckedUnchanged = false;
  n.ii_IndexUnchanged = false;
  n.ii_Concurrent = concurrent;
  n.ii_Summarizing = summarizing;
  n.ii_WithoutOverlaps = withoutoverlaps;
  // summarizing indexes cannot contain non-key attributes
  // expressions
  n.ii_Expressions = expressions;
  n.ii_ExpressionsState = null;
  // predicates
  n.ii_Predicate = predicates;
  n.ii_PredicateState = null;
  // exclusion constraints
  n.ii_ExclusionOps = null;
  n.ii_ExclusionProcs = null;
  n.ii_ExclusionStrats = null;
  // speculative inserts
  n.ii_UniqueOps = null;
  n.ii_UniqueProcs = null;
  n.ii_UniqueStrats = null;
  // initialize index-build state to default
  n.ii_BrokenHotChain = false;
  n.ii_ParallelWorkers = 0;
  // set up for possible use by index AM
  n.ii_Am = amoid;
  n.ii_AmCache = null;
  n.ii_Context = CurrentMemoryContext;
  return n;
}

/** makeGroupingSet */
export function makeGroupingSet(kind: GroupingSetKind, content: List, location: number): GroupingSet {
  const n: GroupingSet = makeNode(GroupingSet, T_GroupingSet);
  n.kind = kind;
  n.content = content;
  n.location = location;
  return n;
}

/**
 * makeVacuumRelation -
 *   create a VacuumRelation node
 */
export function makeVacuumRelation(relation: RangeVar, oid: Oid, va_cols: List): VacuumRelation {
  const v: VacuumRelation = makeNode(VacuumRelation, T_VacuumRelation);
  v.relation = relation;
  v.oid = oid;
  v.va_cols = va_cols;
  return v;
}

/**
 * makeJsonFormat -
 *   creates a JsonFormat node
 */
export function makeJsonFormat(type: JsonFormatType, encoding: JsonEncoding, location: number): JsonFormat {
  const jf: JsonFormat = makeNode(JsonFormat, T_JsonFormat);
  jf.format_type = type;
  jf.encoding = encoding;
  jf.location = location;
  return jf;
}

/**
 * makeJsonValueExpr -
 *   creates a JsonValueExpr node
 */
export function makeJsonValueExpr(raw_expr: Expr, formatted_expr: Expr, format: JsonFormat): JsonValueExpr {
  const jve: JsonValueExpr = makeNode(JsonValueExpr, T_JsonValueExpr);
  jve.raw_expr = raw_expr;
  jve.formatted_expr = formatted_expr;
  jve.format = format;
  return jve;
}

/**
 * makeJsonBehavior -
 *   creates a JsonBehavior node
 */
export function makeJsonBehavior(btype: JsonBehaviorType, expr: Node, location: number): JsonBehavior {
  const behavior: JsonBehavior = makeNode(JsonBehavior, T_JsonBehavior);
  behavior.btype = btype;
  behavior.expr = expr;
  behavior.location = location;
  return behavior;
}

/**
 * makeJsonKeyValue -
 *   creates a JsonKeyValue node
 */
export function makeJsonKeyValue(key: Node, value: Node): Node {
  const n: JsonKeyValue = makeNode(JsonKeyValue, T_JsonKeyValue);
  n.key = key as any as Expr;
  n.value = value as any as JsonValueExpr;
  return n as any as Node;
}

/**
 * makeJsonIsPredicate -
 *   creates a JsonIsPredicate node
 */
export function makeJsonIsPredicate(expr: Node, format: JsonFormat, item_type: JsonValueType, unique_keys: boolean, exprBaseType: Oid, location: number): Node {
  const n: JsonIsPredicate = makeNode(JsonIsPredicate, T_JsonIsPredicate);
  n.expr = expr;
  n.format = format;
  n.item_type = item_type;
  n.unique_keys = unique_keys;
  n.exprBaseType = exprBaseType;
  n.location = location;
  return n as any as Node;
}

/**
 * makeJsonTablePathSpec -
 *   Make JsonTablePathSpec node from given path string and name (if any)
 */
export function makeJsonTablePathSpec(string: Ptr, name: Ptr, string_location: number, name_location: number): JsonTablePathSpec {
  const pathspec: JsonTablePathSpec = makeNode(JsonTablePathSpec, T_JsonTablePathSpec);
  pathspec.string = makeStringConst(string, string_location);
  if (name !== null) {
    pathspec.name = pstrdup(name);
  }
  pathspec.name_location = name_location;
  pathspec.location = string_location;
  return pathspec;
}

/**
 * makeJsonTablePath -
 *   Make JsonTablePath node for given path string and name
 */
export function makeJsonTablePath(pathvalue: Const, pathname: Ptr): JsonTablePath {
  const path: JsonTablePath = makeNode(JsonTablePath, T_JsonTablePath);
  path.value = pathvalue;
  path.name = pathname;
  return path;
}
