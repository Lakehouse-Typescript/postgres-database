import { T_BoolExpr, T_FuncExpr, T_OpExpr } from './nodes.ts';
import { list_length, list_nth_cell } from './pg_list.inline.ts';
import { AND_EXPR, NOT_EXPR, OR_EXPR } from './primnodes.ts';
import type { Node } from './nodes.ts';
import type { Expr, OpExpr } from './primnodes.ts';

/** Is clause a FuncExpr clause? */
export function is_funcclause(clause: any): boolean {
  return clause !== null && clause.type === T_FuncExpr;
}

/** Is clause an OpExpr clause? */
export function is_opclause(clause: any): boolean {
  return clause !== null && clause.type === T_OpExpr;
}

/** Extract left arg of a binary opclause, or only arg of a unary opclause */
export function get_leftop(clause: any): Node {
  const expr: OpExpr = clause;
  if (expr.args !== null) {
    return list_nth_cell(expr.args, 0).ptr_value;
  } else {
    return null;
  }
}

/** Extract right arg of a binary opclause (NULL if it's a unary opclause) */
export function get_rightop(clause: any): Node {
  const expr: OpExpr = clause;
  if (list_length(expr.args) >= 2) {
    return list_nth_cell(expr.args, 1).ptr_value;
  } else {
    return null;
  }
}

/** Is clause an AND clause? */
export function is_andclause(clause: any): boolean {
  return clause !== null && clause.type === T_BoolExpr && clause.boolop === AND_EXPR;
}

/** Is clause an OR clause? */
export function is_orclause(clause: any): boolean {
  return clause !== null && clause.type === T_BoolExpr && clause.boolop === OR_EXPR;
}

/** Is clause a NOT clause? */
export function is_notclause(clause: any): boolean {
  return clause !== null && clause.type === T_BoolExpr && clause.boolop === NOT_EXPR;
}

/** Extract argument from a clause known to be a NOT clause */
export function get_notclausearg(notclause: any): Expr {
  return list_nth_cell(notclause.args, 0).ptr_value;
}
