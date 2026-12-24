import { Layout, Struct, elemAt } from '../../runtime/c.ts';
import type { HeapTupleData } from '../access/htup.ts';
import type { Cost, JoinType, Node, NodeTag, Selectivity } from './nodes.ts';
import type { RangeTblFunction, WindowClause } from './parsenodes.ts';
import type { IndexOptInfo, PlannerInfo, SpecialJoinInfo } from './pathnodes.ts';
import type { List } from './pg_list.ts';
import type { MonotonicFunction } from './plannodes.ts';
import type { Aggref, FuncExpr, WindowFunc } from './primnodes.ts';
import type { Oid } from '../postgres_ext.ts';

/**
 * The Simplify request allows the support function to perform plan-time
 * simplification of a call to its target function.  For example, a varchar
 * length coercion that does not decrease the allowed length of its argument
 * could be replaced by a RelabelType node, or "x + 0" could be replaced by
 * "x".  This is invoked during the planner's constant-folding pass, so the
 * function's arguments can be presumed already simplified.
 *
 * The planner's PlannerInfo "root" is typically not needed, but can be
 * consulted if it's necessary to obtain info about Vars present in
 * the given node tree.  Beware that root could be NULL in some usages.
 *
 * "fcall" will be a FuncExpr invoking the support function's target
 * function.  (This is true even if the original parsetree node was an
 * operator call; a FuncExpr is synthesized for this purpose.)
 *
 * The result should be a semantically-equivalent transformed node tree,
 * or NULL if no simplification could be performed.  Do *not* return or
 * modify *fcall, as it isn't really a separately allocated Node.  But
 * it's okay to use fcall->args, or parts of it, in the result tree.
 */
export class SupportRequestSimplify extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure */
  root: PlannerInfo = null;
  /** Function call to be simplified */
  fcall: FuncExpr = null;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.fcall = s.fcall; }
  $clear(): void { this.type = 0; this.root = null; this.fcall = null; }
  static at(p: SupportRequestSimplify, i: number): SupportRequestSimplify { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["fcall", 16, "ptr", 0]];
}

/**
 * Similar to SupportRequestSimplify but for Aggref node types.
 *
 * This supports conversions such as swapping COUNT(1) or COUNT(notnullcol)
 * for COUNT(*).
 *
 * Supporting functions can consult 'root' and the input 'aggref'.  When the
 * implementing support function deems the simplification is possible, it must
 * create a new Node (probably another Aggref) and not modify the original.
 * The newly created Node should then be returned to indicate that the
 * conversion is to take place.  When no conversion is possible, a NULL
 * pointer should be returned.
 *
 * It is important to consider that implementing support functions can receive
 * Aggrefs with agglevelsup > 0.  Careful consideration should be given to
 * whether the simplification is still possible at levels above 0.
 */
export class SupportRequestSimplifyAggref extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure */
  root: PlannerInfo = null;
  /** Aggref to be simplified */
  aggref: Aggref = null;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.aggref = s.aggref; }
  $clear(): void { this.type = 0; this.root = null; this.aggref = null; }
  static at(p: SupportRequestSimplifyAggref, i: number): SupportRequestSimplifyAggref { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["aggref", 16, "ptr", 0]];
}

/**
 * The InlineInFrom request allows the support function to perform plan-time
 * simplification of a call to its target function that appears in FROM.
 * The rules for this are sufficiently different from ordinary expressions
 * that it's best to make this a separate request from Simplify.
 *
 * The planner's PlannerInfo "root" is typically not needed, but can be
 * consulted if it's necessary to obtain info about Vars present in
 * the given node tree.  Beware that root could be NULL in some usages.
 *
 * "rtfunc" will be a RangeTblFunction node for the support function's target
 * function.  The call appeared alone (and without ORDINALITY) in FROM.
 *
 * "proc" will be the HeapTuple for the pg_proc row of the target function.
 *
 * The result should be a semantically-equivalent SELECT Query tree,
 * or NULL if no simplification could be performed.  The tree must have
 * been passed through parse analysis and rewrite.
 */
export class SupportRequestInlineInFrom extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure */
  root: PlannerInfo = null;
  /** Function call to be simplified */
  rtfunc: RangeTblFunction = null;
  /** Function definition from pg_proc */
  proc: HeapTupleData = null;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.rtfunc = s.rtfunc; this.proc = s.proc; }
  $clear(): void { this.type = 0; this.root = null; this.rtfunc = null; this.proc = null; }
  static at(p: SupportRequestInlineInFrom, i: number): SupportRequestInlineInFrom { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["rtfunc", 16, "ptr", 0], ["proc", 24, "ptr", 0]];
}

/**
 * The Selectivity request allows the support function to provide a
 * selectivity estimate for a function appearing at top level of a WHERE
 * clause (so it applies only to functions returning boolean).
 *
 * The input arguments are the same as are supplied to operator restriction
 * and join estimators, except that we unify those two APIs into just one
 * request type.  See clause_selectivity() for the details.
 *
 * If an estimate can be made, store it into the "selectivity" field and
 * return the address of the SupportRequestSelectivity node; the estimate
 * must be between 0 and 1 inclusive.  Return NULL if no estimate can be
 * made (in which case the planner will fall back to a default estimate,
 * traditionally 1/3).
 *
 * If the target function is being used as the implementation of an operator,
 * the support function will not be used for this purpose; the operator's
 * restriction or join estimator is consulted instead.
 */
export class SupportRequestSelectivity extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure */
  root: PlannerInfo = null;
  /** function we are inquiring about */
  funcid: Oid = 0;
  /** pre-simplified arguments to function */
  args: List = null;
  /** function's input collation */
  inputcollid: Oid = 0;
  /** is this a join or restriction case? */
  is_join: boolean = false;
  /** if restriction, RTI of target relation */
  varRelid: number = 0;
  /** if join, outer join type */
  jointype: JoinType = 0;
  /** if outer join, info about join */
  sjinfo: SpecialJoinInfo = null;
  /** returned selectivity estimate */
  selectivity: Selectivity = 0;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.funcid = s.funcid; this.args = s.args; this.inputcollid = s.inputcollid; this.is_join = s.is_join; this.varRelid = s.varRelid; this.jointype = s.jointype; this.sjinfo = s.sjinfo; this.selectivity = s.selectivity; }
  $clear(): void { this.type = 0; this.root = null; this.funcid = 0; this.args = null; this.inputcollid = 0; this.is_join = false; this.varRelid = 0; this.jointype = 0; this.sjinfo = null; this.selectivity = 0; }
  static at(p: SupportRequestSelectivity, i: number): SupportRequestSelectivity { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["funcid", 16, "u32", 0], ["args", 24, "ptr", 0], ["inputcollid", 32, "u32", 0], ["is_join", 36, "bool", 0], ["varRelid", 40, "i32", 0], ["jointype", 44, "e32", 0], ["sjinfo", 48, "ptr", 0], ["selectivity", 56, "f64", 0]];
}

/**
 * The Cost request allows the support function to provide an execution
 * cost estimate for its target function.  The cost estimate can include
 * both a one-time (query startup) component and a per-execution component.
 * The estimate should *not* include the costs of evaluating the target
 * function's arguments, only the target function itself.
 *
 * The "node" argument is normally the parse node that is invoking the
 * target function.  This is a FuncExpr in the simplest case, but it could
 * also be an OpExpr, DistinctExpr, NullIfExpr, or WindowFunc, or possibly
 * other cases in future.  NULL is passed if the function cannot presume
 * its arguments to be equivalent to what the calling node presents as
 * arguments; that happens for, e.g., aggregate support functions and
 * per-column comparison operators used by RowExprs.
 *
 * If an estimate can be made, store it into the cost fields and return the
 * address of the SupportRequestCost node.  Return NULL if no estimate can be
 * made, in which case the planner will rely on the target function's procost
 * field.  (Note: while procost is automatically scaled by cpu_operator_cost,
 * this is not the case for the outputs of the Cost request; the support
 * function must scale its results appropriately on its own.)
 */
export class SupportRequestCost extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure (could be NULL) */
  root: PlannerInfo = null;
  /** function we are inquiring about */
  funcid: Oid = 0;
  /** parse node invoking function, or NULL */
  node: Node = null;
  /** one-time cost */
  startup: Cost = 0;
  /** per-evaluation cost */
  per_tuple: Cost = 0;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.funcid = s.funcid; this.node = s.node; this.startup = s.startup; this.per_tuple = s.per_tuple; }
  $clear(): void { this.type = 0; this.root = null; this.funcid = 0; this.node = null; this.startup = 0; this.per_tuple = 0; }
  static at(p: SupportRequestCost, i: number): SupportRequestCost { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["funcid", 16, "u32", 0], ["node", 24, "ptr", 0], ["startup", 32, "f64", 0], ["per_tuple", 40, "f64", 0]];
}

/**
 * The Rows request allows the support function to provide an output rowcount
 * estimate for its target function (so it applies only to set-returning
 * functions).
 *
 * The "node" argument is the parse node that is invoking the target function;
 * currently this will always be a FuncExpr or OpExpr.
 *
 * If an estimate can be made, store it into the rows field and return the
 * address of the SupportRequestRows node.  Return NULL if no estimate can be
 * made, in which case the planner will rely on the target function's prorows
 * field.
 */
export class SupportRequestRows extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure (could be NULL) */
  root: PlannerInfo = null;
  /** function we are inquiring about */
  funcid: Oid = 0;
  /** parse node invoking function */
  node: Node = null;
  /** number of rows expected to be returned */
  rows: number = 0;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.funcid = s.funcid; this.node = s.node; this.rows = s.rows; }
  $clear(): void { this.type = 0; this.root = null; this.funcid = 0; this.node = null; this.rows = 0; }
  static at(p: SupportRequestRows, i: number): SupportRequestRows { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["funcid", 16, "u32", 0], ["node", 24, "ptr", 0], ["rows", 32, "f64", 0]];
}

/**
 * The IndexCondition request allows the support function to generate
 * a directly-indexable condition based on a target function call that is
 * not itself indexable.  The target function call must appear at the top
 * level of WHERE or JOIN/ON, so this applies only to functions returning
 * boolean.
 *
 * The "node" argument is the parse node that is invoking the target function;
 * currently this will always be a FuncExpr or OpExpr.  The call is made
 * only if at least one function argument matches an index column's variable
 * or expression.  "indexarg" identifies the matching argument (it's the
 * argument's zero-based index in the node's args list).
 *
 * If the transformation is possible, return a List of directly-indexable
 * condition expressions, else return NULL.  (A List is used because it's
 * sometimes useful to generate more than one indexable condition, such as
 * when a LIKE with constant prefix gives rise to both >= and < conditions.)
 *
 * "Directly indexable" means that the condition must be directly executable
 * by the index machinery.  Typically this means that it is a binary OpExpr
 * with the index column value on the left, a pseudo-constant on the right,
 * and an operator that is in the index column's operator family.  Other
 * possibilities include RowCompareExpr, ScalarArrayOpExpr, and NullTest,
 * depending on the index type; but those seem less likely to be useful for
 * derived index conditions.  "Pseudo-constant" means that the right-hand
 * expression must not contain any volatile functions, nor any Vars of the
 * table the index is for; use is_pseudo_constant_for_index() to check this.
 * (Note: if the passed "node" is an OpExpr, the core planner already verified
 * that the non-indexkey operand is pseudo-constant; but when the "node"
 * is a FuncExpr, it does not check, since it doesn't know which of the
 * function's arguments you might need to use in an index comparison value.)
 *
 * In many cases, an index condition can be generated but it is weaker than
 * the function condition itself; for example, a LIKE with a constant prefix
 * can produce an index range check based on the prefix, but we still need
 * to execute the LIKE operator to verify the rest of the pattern.  We say
 * that such an index condition is "lossy".  When returning an index condition,
 * you should set the "lossy" request field to true if the condition is lossy,
 * or false if it is an exact equivalent of the function's result.  The core
 * code will initialize that field to true, which is the common case.
 *
 * It is important to verify that the index operator family is the correct
 * one for the condition you want to generate.  Core support functions tend
 * to use the known OID of a built-in opfamily for this, but extensions need
 * to work harder, since their OIDs aren't fixed.  A possibly workable
 * answer for an index on an extension datatype is to verify the index AM's
 * OID instead, and then assume that there's only one relevant opclass for
 * your datatype so the opfamily must be the right one.  Generating OpExpr
 * nodes may also require knowing extension datatype OIDs (often you can
 * find these out by applying exprType() to a function argument) and
 * operator OIDs (which you can look up using get_opfamily_member).
 */
export class SupportRequestIndexCondition extends Struct {
  type: NodeTag = 0;
  /** Planner's infrastructure */
  root: PlannerInfo = null;
  /** function we are inquiring about */
  funcid: Oid = 0;
  /** parse node invoking function */
  node: Node = null;
  /** index of function arg matching indexcol */
  indexarg: number = 0;
  /** planner's info about target index */
  index: IndexOptInfo = null;
  /** index of target index column (0-based) */
  indexcol: number = 0;
  /** index column's operator family */
  opfamily: Oid = 0;
  /** index column's collation */
  indexcollation: Oid = 0;
  lossy: boolean = false;
  $copy(s: any): void { this.type = s.type; this.root = s.root; this.funcid = s.funcid; this.node = s.node; this.indexarg = s.indexarg; this.index = s.index; this.indexcol = s.indexcol; this.opfamily = s.opfamily; this.indexcollation = s.indexcollation; this.lossy = s.lossy; }
  $clear(): void { this.type = 0; this.root = null; this.funcid = 0; this.node = null; this.indexarg = 0; this.index = null; this.indexcol = 0; this.opfamily = 0; this.indexcollation = 0; this.lossy = false; }
  static at(p: SupportRequestIndexCondition, i: number): SupportRequestIndexCondition { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["type", 0, "e32", 0], ["root", 8, "ptr", 0], ["funcid", 16, "u32", 0], ["node", 24, "ptr", 0], ["indexarg", 32, "i32", 0], ["index", 40, "ptr", 0], ["indexcol", 48, "i32", 0], ["opfamily", 52, "u32", 0], ["indexcollation", 56, "u32", 0], ["lossy", 60, "bool", 0]];
}

/**
 * To support more efficient query execution of any monotonically increasing
 * and/or monotonically decreasing window functions, we support calling the
 * window function's prosupport function passing along this struct whenever
 * the planner sees an OpExpr qual directly reference a window function in a
 * subquery.  When the planner encounters this, we populate this struct and
 * pass it along to the window function's prosupport function so that it can
 * evaluate if the given WindowFunc is;
 *
 * a) monotonically increasing, or
 * b) monotonically decreasing, or
 * c) both monotonically increasing and decreasing, or
 * d) none of the above.
 *
 * A function that is monotonically increasing can never return a value that
 * is lower than a value returned in a "previous call".  A monotonically
 * decreasing function can never return a value higher than a value returned
 * in a previous call.  A function that is both must return the same value
 * each time.
 *
 * We define "previous call" to mean a previous call to the same WindowFunc
 * struct in the same window partition.
 *
 * row_number() is an example of a monotonically increasing function.  The
 * return value will be reset back to 1 in each new partition.  An example of
 * a monotonically increasing and decreasing function is COUNT(*) OVER ().
 * Since there is no ORDER BY clause in this example, all rows in the
 * partition are peers and all rows within the partition will be within the
 * frame bound.  Likewise for COUNT(*) OVER(ORDER BY a ROWS BETWEEN UNBOUNDED
 * PRECEDING AND UNBOUNDED FOLLOWING).
 *
 * COUNT(*) OVER (ORDER BY a ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING)
 * is an example of a monotonically decreasing function.
 *
 * Implementations must only concern themselves with the given WindowFunc
 * being monotonic in a single partition.
 *
 * Inputs:
 * 'window_func' is the pointer to the window function being called.
 *
 * 'window_clause' pointer to the WindowClause data.  Support functions can
 * use this to check frame bounds, etc.
 *
 * Outputs:
 * 'monotonic' the resulting MonotonicFunction value for the given input
 * window function and window clause.
 */
export class SupportRequestWFuncMonotonic extends Struct {
  type: NodeTag = 0;
  /** Pointer to the window function data */
  window_func: WindowFunc = null;
  /** Pointer to the window clause data */
  window_clause: WindowClause = null;
  monotonic: MonotonicFunction = 0;
  $copy(s: any): void { this.type = s.type; this.window_func = s.window_func; this.window_clause = s.window_clause; this.monotonic = s.monotonic; }
  $clear(): void { this.type = 0; this.window_func = null; this.window_clause = null; this.monotonic = 0; }
  static at(p: SupportRequestWFuncMonotonic, i: number): SupportRequestWFuncMonotonic { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["window_func", 8, "ptr", 0], ["window_clause", 16, "ptr", 0], ["monotonic", 24, "e32", 0]];
}

/**
 * Some WindowFunc behavior might not be affected by certain variations in
 * the WindowClause's frameOptions.  For example, row_number() is coded in
 * such a way that the frame options don't change the returned row number.
 * nodeWindowAgg.c will have less work to do if the ROWS option is used
 * instead of the RANGE option as no check needs to be done for peer rows.
 * Since RANGE is included in the default frame options, window functions
 * such as row_number() might want to change that to ROW.
 *
 * Here we allow a WindowFunc's support function to determine which, if
 * anything, can be changed about the WindowClause which the WindowFunc
 * belongs to.  Currently only the frameOptions can be modified.  However,
 * we may want to allow more optimizations in the future.
 *
 * The support function is responsible for ensuring the optimized version of
 * the frameOptions doesn't affect the result of the window function.  The
 * planner is responsible for only changing the frame options when all
 * WindowFuncs using this particular WindowClause agree on what the optimized
 * version of the frameOptions are.  If a particular WindowFunc being used
 * does not have a support function then the planner will not make any changes
 * to the WindowClause's frameOptions.
 *
 * 'window_func' and 'window_clause' are set by the planner before calling the
 * support function so that the support function has these fields available.
 * These may be required in order to determine which optimizations are
 * possible.
 *
 * 'frameOptions' is set by the planner to WindowClause.frameOptions.  The
 * support function must only adjust this if optimizations are possible for
 * the given WindowFunc.
 */
export class SupportRequestOptimizeWindowClause extends Struct {
  type: NodeTag = 0;
  /** Pointer to the window function data */
  window_func: WindowFunc = null;
  /** Pointer to the window clause data */
  window_clause: WindowClause = null;
  frameOptions: number = 0;
  $copy(s: any): void { this.type = s.type; this.window_func = s.window_func; this.window_clause = s.window_clause; this.frameOptions = s.frameOptions; }
  $clear(): void { this.type = 0; this.window_func = null; this.window_clause = null; this.frameOptions = 0; }
  static at(p: SupportRequestOptimizeWindowClause, i: number): SupportRequestOptimizeWindowClause { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["type", 0, "e32", 0], ["window_func", 8, "ptr", 0], ["window_clause", 16, "ptr", 0], ["frameOptions", 24, "i32", 0]];
}

/**
 * The ModifyInPlace request allows the support function to detect whether
 * a call to its target function can be allowed to modify a read/write
 * expanded object in-place.  The context is that we are considering a
 * PL/pgSQL (or similar PL) assignment of the form "x := f(x, ...)" where
 * the variable x is of a type that can be represented as an expanded object
 * (see utils/expandeddatum.h).  If f() can usefully optimize by modifying
 * the passed-in object in-place, then this request can be implemented to
 * instruct PL/pgSQL to pass a read-write expanded pointer to the variable's
 * value.  (Note that there is no guarantee that later calls to f() will
 * actually do so.  If f() receives a read-only pointer, or a pointer to a
 * non-expanded object, it must follow the usual convention of not modifying
 * the pointed-to object.)  There are two requirements that must be met
 * to make this safe:
 * 1. f() must guarantee that it will not have modified the object if it
 * fails.  Otherwise the variable's value might change unexpectedly.
 * 2. If the other arguments to f() ("..." in the above example) contain
 * references to x, f() must be able to cope with that; or if that's not
 * safe, the support function must scan the other arguments to verify that
 * there are no other references to x.  An example of the concern here is
 * that in "arr := array_append(arr, arr[1])", if the array element type
 * is pass-by-reference then array_append would receive a second argument
 * that points into the array object it intends to modify.  array_append is
 * coded to make that safe, but other functions might not be able to cope.
 *
 * "args" is a node tree list representing the function's arguments.
 * One or more nodes within the node tree will be PARAM_EXTERN Params
 * with ID "paramid", which represent the assignment target variable.
 * (Note that such references are not necessarily at top level in the list,
 * for example we might have "x := f(x, g(x))".  Generally it's only safe
 * to optimize a reference that is at top level, else we're making promises
 * about the behavior of g() as well as f().)
 *
 * If modify-in-place is safe, the support function should return the
 * address of the Param node that is to return a read-write pointer.
 * (At most one of the references is allowed to do so.)  Otherwise,
 * return NULL.
 */
export class SupportRequestModifyInPlace extends Struct {
  type: NodeTag = 0;
  /** PG_PROC OID of the target function */
  funcid: Oid = 0;
  /** Arguments to the function */
  args: List = null;
  /** ID of Param(s) representing variable */
  paramid: number = 0;
  $copy(s: any): void { this.type = s.type; this.funcid = s.funcid; this.args = s.args; this.paramid = s.paramid; }
  $clear(): void { this.type = 0; this.funcid = 0; this.args = null; this.paramid = 0; }
  static at(p: SupportRequestModifyInPlace, i: number): SupportRequestModifyInPlace { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["type", 0, "e32", 0], ["funcid", 4, "u32", 0], ["args", 8, "ptr", 0], ["paramid", 16, "i32", 0]];
}
