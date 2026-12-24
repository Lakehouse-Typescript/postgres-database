// parse_merge.c
//   handle merge-statement in parser
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/parser/parse_merge.c
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { bms_add_member } from '../nodes/bitmapset.ts';
import { lappend, list_make1_impl } from '../nodes/list.ts';
import { makeFromExpr, makeTargetEntry } from '../nodes/makefuncs.ts';
import { transformInsertRow, transformReturningClause, transformUpdateTargetList } from './analyze.ts';
import { setTargetTable, transformFromClause, transformWhereClause } from './parse_clause.ts';
import { assign_query_collations } from './parse_collate.ts';
import { transformWithClause } from './parse_cte.ts';
import { transformExpr } from './parse_expr.ts';
import { GetNSItemByRangeTablePosn, addNSItemToQuery } from './parse_relation.ts';
import { checkInsertTargets, transformExpressionList } from './parse_target.ts';
import { errcode, errdetail, errmsg } from '../utils/error/elog.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW } from '../../include/catalog/pg_class_d.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_NOTHING, CMD_UPDATE, T_List, T_MergeAction, T_Query } from '../../include/nodes/nodes.ts';
import { ACL_DELETE, ACL_INSERT, ACL_NO_RIGHTS, ACL_SELECT, ACL_UPDATE, Query } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell, list_nth } from '../../include/nodes/pg_list.inline.ts';
import { MERGE_WHEN_MATCHED, MERGE_WHEN_NOT_MATCHED_BY_SOURCE, MERGE_WHEN_NOT_MATCHED_BY_TARGET, MergeAction } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_JOIN_ON, EXPR_KIND_MERGE_RETURNING, EXPR_KIND_MERGE_WHEN, EXPR_KIND_VALUES_SINGLE } from '../../include/parser/parse_node.ts';
import { $, Arr, makeNode, newArray, toInt16 } from '../../runtime/c.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { strcmp } from '../../runtime/libc.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { Index } from '../../include/c.ts';
import type { AclMode, MergeStmt, MergeWhenClause, RTEPermissionInfo, RangeTblEntry, ResTarget } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, ForThreeState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, TargetEntry } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';

/** For error reports. */
const $c = 'parse_merge.c';

/**
 * Make appropriate changes to the namespace visibility while transforming
 * individual action's quals and targetlist expressions. In particular, for
 * INSERT actions we must only see the source relation (since INSERT action is
 * invoked for NOT MATCHED [BY TARGET] tuples and hence there is no target
 * tuple to deal with). On the other hand, UPDATE and DELETE actions can see
 * both source and target relations, unless invoked for NOT MATCHED BY SOURCE.
 *
 * Also, since the internal join node can hide the source and target
 * relations, we must explicitly make the respective relation as visible so
 * that columns can be referenced unqualified from these relations.
 */
export function setNamespaceForMergeWhen(pstate: ParseState, mergeWhenClause: MergeWhenClause, targetRTI: Index, sourceRTI: Index): void {
  let targetRelRTE: RangeTblEntry = null;
  let sourceRelRTE: RangeTblEntry = null;
  targetRelRTE = list_nth(pstate.p_rtable, (targetRTI - 1) >>> 0 | 0);
  sourceRelRTE = list_nth(pstate.p_rtable, (sourceRTI - 1) >>> 0 | 0);
  if (mergeWhenClause.matchKind === MERGE_WHEN_MATCHED) {
    // MATCHED actions can see both target and source relations.
    setNamespaceVisibilityForRTE(pstate.p_namespace, targetRelRTE, true, true);
    setNamespaceVisibilityForRTE(pstate.p_namespace, sourceRelRTE, true, true);
  } else if (mergeWhenClause.matchKind === MERGE_WHEN_NOT_MATCHED_BY_SOURCE) {
    // NOT MATCHED BY SOURCE actions can see the target relation, but they
    // can't see the source relation.
    setNamespaceVisibilityForRTE(pstate.p_namespace, targetRelRTE, true, true);
    setNamespaceVisibilityForRTE(pstate.p_namespace, sourceRelRTE, false, false);
  } else {
    // MERGE_WHEN_NOT_MATCHED_BY_TARGET
    // NOT MATCHED [BY TARGET] actions can't see target relation, but they
    // can see source relation.
    setNamespaceVisibilityForRTE(pstate.p_namespace, targetRelRTE, false, false);
    setNamespaceVisibilityForRTE(pstate.p_namespace, sourceRelRTE, true, true);
  }
}

/**
 * transformMergeStmt -
 *   transforms a MERGE statement
 */
export function transformMergeStmt(pstate: ParseState, stmt: MergeStmt): Query {
  const qry: Query = makeNode(Query, T_Query);
  let l: ListCell = null;
  let targetPerms: AclMode = 0n;
  let sourceRTI: Index = 0;
  let mergeActionList: List = null;
  let nsitem: ParseNamespaceItem = null;
  // There can't be any outer WITH to worry about
  qry.commandType = CMD_MERGE;
  qry.hasRecursive = false;
  // process the WITH clause independently of all else
  if (stmt.withClause) {
    if (stmt.withClause.recursive) {
      throw ereport(21, $c, 127, 'transformMergeStmt')(errcode(16801924), errmsg("WITH RECURSIVE is not supported for MERGE statement"));
    }
    qry.cteList = transformWithClause(pstate, stmt.withClause);
    qry.hasModifyingCTE = pstate.p_hasModifyingCTE;
  }
  const is_terminal = newArray(3, false);
  // Check WHEN clauses for permissions and sanity
  is_terminal[MERGE_WHEN_MATCHED] = false;
  is_terminal[MERGE_WHEN_NOT_MATCHED_BY_SOURCE] = false;
  is_terminal[MERGE_WHEN_NOT_MATCHED_BY_TARGET] = false;
  for (let l__state = { l: stmt.mergeWhenClauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const mergeWhenClause: MergeWhenClause = l.ptr_value;
    // Collect permissions to check, according to action types. We require
    // SELECT privileges for DO NOTHING because it'd be irregular to have
    // a target relation with zero privileges checked, in case DO NOTHING
    // is the only action.  There's no damage from that: any meaningful
    // MERGE command requires at least some access to the table anyway.
    switch (mergeWhenClause.commandType) {
      case CMD_INSERT:
        targetPerms = targetPerms | 1n;
        break;
      case CMD_UPDATE:
        targetPerms = targetPerms | 4n;
        break;
      case CMD_DELETE:
        targetPerms = targetPerms | 8n;
        break;
      case CMD_NOTHING:
        targetPerms = targetPerms | 2n;
        break;
      default:
        throw elog(21, $c, 167, 'transformMergeStmt')("unknown action in MERGE WHEN clause");
    }
    // Check for unreachable WHEN clauses
    if (is_terminal[mergeWhenClause.matchKind]) {
      throw ereport(21, $c, 174, 'transformMergeStmt')(errcode(16801924), errmsg("unreachable WHEN clause specified after unconditional WHEN clause"));
    }
    if (mergeWhenClause.condition === null) {
      is_terminal[mergeWhenClause.matchKind] = true;
    }
  }
  // Set up the MERGE target table.  The target table is added to the
  // namespace below and to joinlist in transform_MERGE_to_join, so don't do
  // it here.
  //
  // Initially mergeTargetRelation is the same as resultRelation, so data is
  // read from the table being updated.  However, that might be changed by
  // the rewriter, if the target is a trigger-updatable view, to allow
  // target data to be read from the expanded view query while updating the
  // original view relation.
  qry.resultRelation = setTargetTable(pstate, stmt.relation, stmt.relation.inh, false, targetPerms);
  qry.mergeTargetRelation = qry.resultRelation;
  // The target relation must be a table or a view
  if (pstate.p_target_relation.rd_rel.relkind !== RELKIND_RELATION && pstate.p_target_relation.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE && pstate.p_target_relation.rd_rel.relkind !== RELKIND_VIEW) {
    throw ereport(21, $c, 201, 'transformMergeStmt')(errcode(1088), errmsg("cannot execute MERGE on relation \"%s\"", pstate.p_target_relation.rd_rel.relname.data), errdetail_relkind_not_supported(pstate.p_target_relation.rd_rel.relkind));
  }
  // Now transform the source relation to produce the source RTE.
  transformFromClause(pstate, list_make1_impl(T_List, list_make_ptr_cell(stmt.sourceRelation)));
  sourceRTI = list_length(pstate.p_rtable) >>> 0;
  nsitem = GetNSItemByRangeTablePosn(pstate, sourceRTI | 0, 0);
  // Check that the target table doesn't conflict with the source table.
  // This would typically be a checkNameSpaceConflicts call, but we want a
  // more specific error message.
  if (strcmp(pstate.p_target_nsitem.p_names.aliasname, nsitem.p_names.aliasname) === 0) {
    throw ereport(21, $c, 220, 'transformMergeStmt')(errcode(33845380), errmsg("name \"%s\" specified more than once", pstate.p_target_nsitem.p_names.aliasname), errdetail("The name is used both as MERGE target table and data source."));
  }
  // There's no need for a targetlist here; it'll be set up by
  // preprocess_targetlist later.
  qry.targetList = null;
  qry.rtable = pstate.p_rtable;
  qry.rteperminfos = pstate.p_rteperminfos;
  // Transform the join condition.  This includes references to the target
  // side, so add that to the namespace.
  addNSItemToQuery(pstate, pstate.p_target_nsitem, false, true, true);
  qry.mergeJoinCondition = transformExpr(pstate, stmt.joinCondition, EXPR_KIND_JOIN_ON);
  // Create the temporary query's jointree using the joinlist we built using
  // just the source relation; the target relation is not included. The join
  // will be constructed fully by transform_MERGE_to_join.
  qry.jointree = makeFromExpr(pstate.p_joinlist, null);
  // Transform the RETURNING list, if any
  transformReturningClause(pstate, qry, stmt.returningClause, EXPR_KIND_MERGE_RETURNING);
  // We now have a good query shape, so now look at the WHEN conditions and
  // action targetlists.
  //
  // Overall, the MERGE Query's targetlist is NIL.
  //
  // Each individual action has its own targetlist that needs separate
  // transformation. These transforms don't do anything to the overall
  // targetlist, since that is only used for resjunk columns.
  //
  // We can reference any column in Target or Source, which is OK because
  // both of those already have RTEs. There is nothing like the EXCLUDED
  // pseudo-relation for INSERT ON CONFLICT.
  mergeActionList = null;
  for (let l__state = { l: stmt.mergeWhenClauses, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const mergeWhenClause: MergeWhenClause = l.ptr_value;
    let action: MergeAction = null;
    action = makeNode(MergeAction, T_MergeAction);
    action.commandType = mergeWhenClause.commandType;
    action.matchKind = mergeWhenClause.matchKind;
    // Set namespace for the specific action. This must be done before
    // analyzing the WHEN quals and the action targetlist.
    setNamespaceForMergeWhen(pstate, mergeWhenClause, qry.resultRelation >>> 0, sourceRTI);
    // Transform the WHEN condition.
    //
    // Note that these quals are NOT added to the join quals; instead they
    // are evaluated separately during execution to decide which of the
    // WHEN MATCHED or WHEN NOT MATCHED actions to execute.
    action.qual = transformWhereClause(pstate, mergeWhenClause.condition, EXPR_KIND_MERGE_WHEN, $("WHEN"));
    // Transform target lists for each INSERT and UPDATE action stmt
    switch (action.commandType) {
      case CMD_INSERT:
        {
          let exprList: List = null;
          let lc: ListCell = null;
          let perminfo: RTEPermissionInfo = null;
          let icols: ListCell = null;
          let attnos: ListCell = null;
          let icolumns: List = null;
          const attrnos = [null] as Arr<List>;
          icolumns = checkInsertTargets(pstate, mergeWhenClause.targetList, attrnos);
          action.override = mergeWhenClause.override;
          // Handle INSERT much like in transformInsertStmt
          if (mergeWhenClause.values === null) {
            // We have INSERT ... DEFAULT VALUES.  We can handle
            // this case by emitting an empty targetlist --- all
            // columns will be defaulted when the planner expands
            // the targetlist.
            exprList = null;
          } else {
            // Process INSERT ... VALUES with a single VALUES
            // sublist.  We treat this case separately for
            // efficiency.  The sublist is just computed directly
            // as the Query's targetlist, with no VALUES RTE.  So
            // it works just like a SELECT without any FROM.
            // Do basic expression transformation (same as a ROW()
            // expr, but allow SetToDefault at top level)
            exprList = transformExpressionList(pstate, mergeWhenClause.values, EXPR_KIND_VALUES_SINGLE, true);
            // Prepare row for assignment to target table
            exprList = transformInsertRow(pstate, exprList, mergeWhenClause.targetList, icolumns, attrnos[0], false);
          }
          // Generate action's target list using the computed list
          // of expressions. Also, mark all the target columns as
          // needing insert permissions.
          perminfo = pstate.p_target_nsitem.p_perminfo;
          for (let lc__state = { l1: exprList, l2: icolumns, l3: attrnos[0], i: 0 } as ForThreeState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, icols = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, attnos = lc__state.l3 !== null && lc__state.i < lc__state.l3.length ? ListCell.at(lc__state.l3.elements, lc__state.i) : null, lc !== null && icols !== null && attnos !== null); lc__state.i++) {
            const expr: Expr = lc.ptr_value;
            const col: ResTarget = icols.ptr_value;
            const attr_num: AttrNumber = toInt16(attnos.int_value);
            let tle: TargetEntry = null;
            tle = makeTargetEntry(expr, attr_num, col.name, false);
            action.targetList = lappend(action.targetList, tle);
            perminfo.insertedCols = bms_add_member(perminfo.insertedCols, attr_num - FirstLowInvalidHeapAttributeNumber);
          }
        }
        break;
      case CMD_UPDATE:
        action.targetList = transformUpdateTargetList(pstate, mergeWhenClause.targetList);
        break;
      case CMD_DELETE:
        break;
      case CMD_NOTHING:
        action.targetList = null;
        break;
      default:
        throw elog(21, $c, 393, 'transformMergeStmt')("unknown action in MERGE WHEN clause");
    }
    mergeActionList = lappend(mergeActionList, action);
  }
  qry.mergeActionList = mergeActionList;
  qry.hasTargetSRFs = false;
  qry.hasSubLinks = pstate.p_hasSubLinks;
  assign_query_collations(pstate, qry);
  return qry;
}

export function setNamespaceVisibilityForRTE(namespace: List, rte: RangeTblEntry, rel_visible: boolean, cols_visible: boolean): void {
  let lc: ListCell = null;
  for (let lc__state = { l: namespace, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const nsitem: ParseNamespaceItem = lc.ptr_value;
    if (nsitem.p_rte === rte) {
      nsitem.p_rel_visible = rel_visible;
      nsitem.p_cols_visible = cols_visible;
      break;
    }
  }
}
