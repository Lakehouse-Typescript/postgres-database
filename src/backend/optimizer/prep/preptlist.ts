// preptlist.c
//   Routines to preprocess the parse tree target list
//
// For an INSERT, the targetlist must contain an entry for each attribute of
// the target relation in the correct order.
//
// For an UPDATE, the targetlist just contains the expressions for the new
// column values.
//
// For UPDATE and DELETE queries, the targetlist must also contain "junk"
// tlist entries needed to allow the executor to identify the rows to be
// updated or deleted; for example, the ctid of a heap row.  (The planner
// adds these; they're not in what we receive from the parser/rewriter.)
//
// For all query types, there can be additional junk tlist entries, such as
// sort keys, Vars needed for a RETURNING list, and row ID information needed
// for SELECT FOR UPDATE locking and/or EvalPlanQual checking.
//
// The query rewrite phase also does preprocessing of the targetlist (see
// rewriteTargetListIU).  The division of labor between here and there is
// partially historical, but it's not entirely arbitrary.  The stuff done
// here is closely connected to physical access to tables, whereas the
// rewriter's work is more concerned with SQL semantics.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/optimizer/prep/preptlist.c
import { table_close, table_open } from '../../access/table/table.ts';
import { lappend, lappend_int, list_concat_copy, list_free } from '../../nodes/list.ts';
import { flatCopyTargetEntry, makeConst, makeTargetEntry, makeVar, makeWholeRowVar } from '../../nodes/makefuncs.ts';
import { add_row_identity_columns } from '../util/appendinfo.ts';
import { eval_const_expressions } from '../util/clauses.ts';
import { tlist_member } from '../util/tlist.ts';
import { pull_var_clause } from '../util/var.ts';
import { coerce_null_to_domain } from '../../parser/parse_coerce.ts';
import { getBaseTypeAndTypmod } from '../../utils/cache/lsyscache.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { SelfItemPointerAttributeNumber, TableOidAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { INT4OID, OIDOID, TIDOID } from '../../../include/catalog/pg_type_d.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_UPDATE, T_Const, T_Var } from '../../../include/nodes/nodes.ts';
import { RTE_RELATION } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { ROW_MARK_COPY } from '../../../include/nodes/plannodes.ts';
import { PVC_INCLUDE_PLACEHOLDERS, PVC_RECURSE_AGGREGATES, PVC_RECURSE_WINDOWFUNCS } from '../../../include/optimizer/optimizer.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { Ptr, newBytes, toInt16 } from '../../../runtime/c.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { Index } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { CmdType, Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { PlannerInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { PlanRowMark } from '../../../include/nodes/plannodes.ts';
import type { Expr, MergeAction, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'preptlist.c';

/**
 * preprocess_targetlist
 *   Driver for preprocessing the parse tree targetlist.
 *
 * The preprocessed targetlist is returned in root->processed_tlist.
 * Also, if this is an UPDATE, we return a list of target column numbers
 * in root->update_colnos.  (Resnos in processed_tlist will be consecutive,
 * so do not look at that to find out which columns are targets!)
 */
export function preprocess_targetlist(root: PlannerInfo): void {
  const parse: Query = root.parse;
  const result_relation: number = parse.resultRelation;
  const range_table: List = parse.rtable;
  const command_type: CmdType = parse.commandType;
  let target_rte: RangeTblEntry = null;
  let target_relation: RelationData = null;
  let tlist: List = null;
  let lc: ListCell = null;
  // If there is a result relation, open it so we can look for missing
  // columns and so on.  We assume that previous code already acquired at
  // least AccessShareLock on the relation, so we need no lock here.
  if (result_relation) {
    target_rte = list_nth(range_table, result_relation - 1);
    // Sanity check: it'd better be a real relation not, say, a subquery.
    // Else parser or rewriter messed up.
    if (target_rte.rtekind !== RTE_RELATION) {
      throw elog(21, $c, 91, 'preprocess_targetlist')("result relation must be a regular relation");
    }
    target_relation = table_open(target_rte.relid, NoLock);
  } else {
  }
  // In an INSERT, the executor expects the targetlist to match the exact
  // order of the target table's attributes, including entries for
  // attributes not mentioned in the source query.
  //
  // In an UPDATE, we don't rearrange the tlist order, but we need to make a
  // separate list of the target attribute numbers, in tlist order, and then
  // renumber the processed_tlist entries to be consecutive.
  tlist = parse.targetList;
  if (command_type === CMD_INSERT) {
    tlist = expand_insert_targetlist(root, tlist, target_relation);
  } else if (command_type === CMD_UPDATE) {
    root.update_colnos = extract_update_targetlist_colnos(tlist);
  }
  // For non-inherited UPDATE/DELETE/MERGE, register any junk column(s)
  // needed to allow the executor to identify the rows to be updated or
  // deleted.  In the inheritance case, we do nothing now, leaving this to
  // be dealt with when expand_inherited_rtentry() makes the leaf target
  // relations.  (But there might not be any leaf target relations, in which
  // case we must do this in distribute_row_identity_vars().)
  if ((command_type === CMD_UPDATE || command_type === CMD_DELETE || command_type === CMD_MERGE) && !target_rte.inh) {
    // row-identity logic expects to add stuff to processed_tlist
    root.processed_tlist = tlist;
    add_row_identity_columns(root, result_relation >>> 0, target_rte, target_relation);
    tlist = root.processed_tlist;
  }
  // For MERGE we also need to handle the target list for each INSERT and
  // UPDATE action separately.  In addition, we examine the qual of each
  // action and add any Vars there (other than those of the target rel) to
  // the subplan targetlist.
  if (command_type === CMD_MERGE) {
    let l: ListCell = null;
    let vars_: List = null;
    // For MERGE, handle targetlist of each MergeAction separately. Give
    // the same treatment to MergeAction->targetList as we would have
    // given to a regular INSERT.  For UPDATE, collect the column numbers
    // being modified.
    for (let l__state = { l: parse.mergeActionList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const action: MergeAction = l.ptr_value;
      let l2: ListCell = null;
      if (action.commandType === CMD_INSERT) {
        action.targetList = expand_insert_targetlist(root, action.targetList, target_relation);
      } else if (action.commandType === CMD_UPDATE) {
        action.updateColnos = extract_update_targetlist_colnos(action.targetList);
      }
      // Add resjunk entries for any Vars and PlaceHolderVars used in
      // each action's targetlist and WHEN condition that belong to
      // relations other than the target.  We don't expect to see any
      // aggregates or window functions here.
      vars_ = pull_var_clause(list_concat_copy(action.qual as any as List, action.targetList) as any as Node, PVC_INCLUDE_PLACEHOLDERS);
      for (let l2__state = { l: vars_, i: 0 } as ForEachState; l2__state.l !== null && l2__state.i < l2__state.l.length ? (l2 = ListCell.at(l2__state.l.elements, l2__state.i), 1) : (l2 = null, 0); l2__state.i++) {
        const var_: Var = l2.ptr_value;
        let tle: TargetEntry = null;
        if ((var_ as any as Node).type === T_Var && var_.varno === result_relation) {
          continue;
        }
        // don't need it
        if (tlist_member(var_, tlist)) {
          continue;
        }
        // already got it
        tle = makeTargetEntry(var_, toInt16(list_length(tlist) + 1), null, true);
        tlist = lappend(tlist, tle);
      }
      list_free(vars_);
    }
    // Add resjunk entries for any Vars and PlaceHolderVars used in the
    // join condition that belong to relations other than the target.  We
    // don't expect to see any aggregates or window functions here.
    vars_ = pull_var_clause(parse.mergeJoinCondition, PVC_INCLUDE_PLACEHOLDERS);
    for (let l__state = { l: vars_, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const var_: Var = l.ptr_value;
      let tle: TargetEntry = null;
      if ((var_ as any as Node).type === T_Var && var_.varno === result_relation) {
        continue;
      }
      // don't need it
      if (tlist_member(var_, tlist)) {
        continue;
      }
      // already got it
      tle = makeTargetEntry(var_, toInt16(list_length(tlist) + 1), null, true);
      tlist = lappend(tlist, tle);
    }
  }
  // Add necessary junk columns for rowmarked rels.  These values are needed
  // for locking of rels selected FOR UPDATE/SHARE, and to do EvalPlanQual
  // rechecking.  See comments for PlanRowMark in plannodes.h.  If you
  // change this stanza, see also expand_inherited_rtentry(), which has to
  // be able to add on junk columns equivalent to these.
  //
  // (Someday it might be useful to fold these resjunk columns into the
  // row-identity-column management used for UPDATE/DELETE.  Today is not
  // that day, however.  One notable issue is that it seems important that
  // the whole-row Vars made here use the real table rowtype, not RECORD, so
  // that conversion to/from child relations' rowtypes will happen.  Also,
  // since these entries don't potentially bloat with more and more child
  // relations, there's not really much need for column sharing.)
  for (let lc__state = { l: root.rowMarks, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rc: PlanRowMark = lc.ptr_value;
    let var_: Var = null;
    let tle: TargetEntry = null;
    // child rels use the same junk attrs as their parents
    if (rc.rti !== rc.prti) {
      continue;
    }
    const resname = newBytes(32);
    if (rc.allMarkTypes & -33) {
      // Need to fetch TID
      var_ = makeVar(rc.rti | 0, SelfItemPointerAttributeNumber, TIDOID, -1, InvalidOid, 0);
      pg_snprintf(resname, 32, "ctid%u", rc.rowmarkId);
      tle = makeTargetEntry(var_, toInt16(list_length(tlist) + 1), pstrdup(resname), true);
      tlist = lappend(tlist, tle);
    }
    if (rc.allMarkTypes & 1 << ROW_MARK_COPY) {
      // Need the whole row as a junk var
      var_ = makeWholeRowVar(list_nth(range_table, (rc.rti - 1) >>> 0 | 0), rc.rti | 0, 0, false);
      pg_snprintf(resname, 32, "wholerow%u", rc.rowmarkId);
      tle = makeTargetEntry(var_, toInt16(list_length(tlist) + 1), pstrdup(resname), true);
      tlist = lappend(tlist, tle);
    }
    // If parent of inheritance tree, always fetch the tableoid too.
    if (rc.isParent) {
      var_ = makeVar(rc.rti | 0, TableOidAttributeNumber, OIDOID, -1, InvalidOid, 0);
      pg_snprintf(resname, 32, "tableoid%u", rc.rowmarkId);
      tle = makeTargetEntry(var_, toInt16(list_length(tlist) + 1), pstrdup(resname), true);
      tlist = lappend(tlist, tle);
    }
  }
  // If the query has a RETURNING list, add resjunk entries for any Vars
  // used in RETURNING that belong to other relations.  We need to do this
  // to make these Vars available for the RETURNING calculation.  Vars that
  // belong to the result rel don't need to be added, because they will be
  // made to refer to the actual heap tuple.
  if (parse.returningList !== null && list_length(parse.rtable) > 1) {
    let vars_: List = null;
    let l: ListCell = null;
    vars_ = pull_var_clause(parse.returningList as any as Node, PVC_RECURSE_AGGREGATES | PVC_RECURSE_WINDOWFUNCS | PVC_INCLUDE_PLACEHOLDERS);
    for (let l__state = { l: vars_, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const var_: Var = l.ptr_value;
      let tle: TargetEntry = null;
      if ((var_ as any as Node).type === T_Var && var_.varno === result_relation) {
        continue;
      }
      // don't need it
      if (tlist_member(var_, tlist)) {
        continue;
      }
      // already got it
      tle = makeTargetEntry(var_, toInt16(list_length(tlist) + 1), null, true);
      tlist = lappend(tlist, tle);
    }
    list_free(vars_);
  }
  root.processed_tlist = tlist;
  if (target_relation) {
    table_close(target_relation, NoLock);
  }
}

/**
 * extract_update_targetlist_colnos
 *     Extract a list of the target-table column numbers that
 *     an UPDATE's targetlist wants to assign to, then renumber.
 *
 * The convention in the parser and rewriter is that the resnos in an
 * UPDATE's non-resjunk TLE entries are the target column numbers
 * to assign to.  Here, we extract that info into a separate list, and
 * then convert the tlist to the sequential-numbering convention that's
 * used by all other query types.
 *
 * This is also applied to the tlist associated with INSERT ... ON CONFLICT
 * ... UPDATE, although not till much later in planning.
 */
export function extract_update_targetlist_colnos(tlist: List): List {
  let update_colnos: List = null;
  let nextresno: AttrNumber = 1;
  let lc: ListCell = null;
  for (let lc__state = { l: tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    if (!tle.resjunk) {
      update_colnos = lappend_int(update_colnos, tle.resno);
    }
    tle.resno = nextresno++;
  }
  return update_colnos;
}

// TARGETLIST EXPANSION

/**
 * expand_insert_targetlist
 *   Given a target list as generated by the parser and a result relation,
 *   add targetlist entries for any missing attributes, and ensure the
 *   non-junk attributes appear in proper field order.
 *
 * Once upon a time we also did more or less this with UPDATE targetlists,
 * but now this code is only applied to INSERT targetlists.
 */
export function expand_insert_targetlist(root: PlannerInfo, tlist: List, rel: RelationData): List {
  let new_tlist: List = null;
  let tlist_item: ListCell = null;
  let attrno: number = 0;
  let numattrs: number = 0;
  tlist_item = list_head(tlist);
  // The rewriter should have already ensured that the TLEs are in correct
  // order; but we have to insert TLEs for any missing attributes.
  //
  // Scan the tuple description in the relation's relcache entry to make
  // sure we have all the user attributes in the right order.
  numattrs = rel.rd_rel.relnatts;
  for (attrno = 1; attrno <= numattrs; attrno++) {
    const att_tup: FormData_pg_attribute = TupleDescAttr(rel.rd_att, attrno - 1);
    let new_tle: TargetEntry = null;
    if (tlist_item !== null) {
      const old_tle: TargetEntry = tlist_item.ptr_value;
      if (!old_tle.resjunk && old_tle.resno === attrno) {
        new_tle = old_tle;
        tlist_item = lnext(tlist, tlist_item);
      }
    }
    if (new_tle === null) {
      // Didn't find a matching tlist entry, so make one.
      //
      // INSERTs should insert NULL in this case.  (We assume the
      // rewriter would have inserted any available non-NULL default
      // value.)  Also, normally we must apply any domain constraints
      // that might exist --- this is to catch domain NOT NULL.
      //
      // When generating a NULL constant for a dropped column, we label
      // it INT4 (any other guaranteed-to-exist datatype would do as
      // well). We can't label it with the dropped column's datatype
      // since that might not exist anymore.  It does not really matter
      // what we claim the type is, since NULL is NULL --- its
      // representation is datatype-independent.  This could perhaps
      // confuse code comparing the finished plan to the target
      // relation, however.
      //
      // Another exception is that if the column is generated, the value
      // we produce here will be ignored, and we don't want to risk
      // throwing an error.  So in that case we *don't* want to apply
      // domain constraints, so we must produce a NULL of the base type.
      // Again, code comparing the finished plan to the target relation
      // must account for this.
      let new_expr: Node = null;
      if (att_tup.attisdropped) {
        // Insert NULL for dropped column
        new_expr = makeConst(INT4OID, -1, InvalidOid, 4, 0, true, true) as any as Node;
        // isnull
        // byval
      } else if (att_tup.attgenerated) {
        // Generated column, insert a NULL of the base type
        let baseTypeId: Oid = att_tup.atttypid;
        const baseTypeMod = [att_tup.atttypmod];
        baseTypeId = getBaseTypeAndTypmod(baseTypeId, baseTypeMod);
        new_expr = makeConst(baseTypeId, baseTypeMod[0], att_tup.attcollation, att_tup.attlen, 0, true, att_tup.attbyval) as any as Node;
        // isnull
      } else {
        // Normal column, insert a NULL of the column datatype
        new_expr = coerce_null_to_domain(att_tup.atttypid, att_tup.atttypmod, att_tup.attcollation, att_tup.attlen, att_tup.attbyval);
        // Must run expression preprocessing on any non-const nodes
        if (new_expr.type !== T_Const) {
          new_expr = eval_const_expressions(root, new_expr);
        }
      }
      new_tle = makeTargetEntry(new_expr as any as Expr, toInt16(attrno), pstrdup(att_tup.attname.data), false);
    }
    new_tlist = lappend(new_tlist, new_tle);
  }
  // The remaining tlist entries should be resjunk; append them all to the
  // end of the new tlist, making sure they have resnos higher than the last
  // real attribute.  (Note: although the rewriter already did such
  // renumbering, we have to do it again here in case we added NULL entries
  // above.)
  while (tlist_item) {
    let old_tle: TargetEntry = tlist_item.ptr_value;
    if (!old_tle.resjunk) {
      throw elog(21, $c, 506, 'expand_insert_targetlist')("targetlist is not sorted correctly");
    }
    // Get the resno right, but don't copy unnecessarily
    if (old_tle.resno !== attrno) {
      old_tle = flatCopyTargetEntry(old_tle);
      old_tle.resno = toInt16(attrno);
    }
    new_tlist = lappend(new_tlist, old_tle);
    attrno++;
    tlist_item = lnext(tlist, tlist_item);
  }
  return new_tlist;
}

/**
 * Locate PlanRowMark for given RT index, or return NULL if none
 *
 * This probably ought to be elsewhere, but there's no very good place
 */
export function get_plan_rowmark(rowmarks: List, rtindex: Index): PlanRowMark {
  let l: ListCell = null;
  for (let l__state = { l: rowmarks, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const rc: PlanRowMark = l.ptr_value;
    if (rc.rti === rtindex) {
      return rc;
    }
  }
  return null;
}
