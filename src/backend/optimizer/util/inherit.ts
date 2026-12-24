// inherit.c
//   Routines to process child relations in inheritance trees
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/inherit.c
import { table_close, table_open, try_table_open } from '../../access/table/table.ts';
import { find_all_inheritors } from '../../catalog/pg_inherits.ts';
import { bms_add_member, bms_add_members, bms_del_member, bms_is_member, bms_make_singleton, bms_next_member, bms_num_members, bms_union } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { lappend } from '../../nodes/list.ts';
import { makeAlias, makeTargetEntry, makeVar, makeWholeRowVar, make_ands_implicit } from '../../nodes/makefuncs.ts';
import { makeString } from '../../nodes/value.ts';
import { add_vars_to_targetlist } from '../plan/initsplan.ts';
import { select_rowmark_type } from '../plan/planner.ts';
import { get_plan_rowmark } from '../prep/preptlist.ts';
import { add_row_identity_columns, add_row_identity_var, adjust_appendrel_attrs, make_append_rel_info } from './appendinfo.ts';
import { contain_volatile_functions, eval_const_expressions } from './clauses.ts';
import { get_dependent_generated_columns, get_relation_notnullatts } from './plancat.ts';
import { build_simple_rel, expand_planner_arrays, find_base_rel } from './relnode.ts';
import { make_restrictinfo } from './restrictinfo.ts';
import { contain_vars_of_level } from './var.ts';
import { getRTEPermissionInfo } from '../../parser/parse_relation.ts';
import { PartitionDirectoryLookup } from '../../partitioning/partdesc.ts';
import { prune_append_rel_partitions } from '../../partitioning/partprune.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { FirstLowInvalidHeapAttributeNumber, SelfItemPointerAttributeNumber, TableOidAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { OIDOID, TIDOID } from '../../../include/catalog/pg_type_d.ts';
import { T_Const, T_PlanRowMark, T_RangeTblEntry } from '../../../include/nodes/nodes.ts';
import { RTE_SUBQUERY, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { PlanRowMark, ROW_MARK_COPY } from '../../../include/nodes/plannodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { UINT_MAX } from '../../../include/system.ts';
import { $, Arr, Ptr, makeNode, newArray, newBytes, toInt16 } from '../../../runtime/c.ts';
import { DatumGetBool } from '../../../runtime/datum.ts';
import { elog } from '../../../runtime/error.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { Query, RTEPermissionInfo } from '../../../include/nodes/parsenodes.ts';
import type { AppendRelInfo, PlannerInfo, RelOptInfo, RestrictInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Const, Expr, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { PartitionDescData } from '../../../include/partitioning/partdesc.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'inherit.c';

/**
 * expand_inherited_rtentry
 *   Expand a rangetable entry that has the "inh" bit set.
 *
 * "inh" is only allowed in two cases: RELATION and SUBQUERY RTEs.
 *
 * "inh" on a plain RELATION RTE means that it is a partitioned table or the
 * parent of a traditional-inheritance set.  In this case we must add entries
 * for all the interesting child tables to the query's rangetable, and build
 * additional planner data structures for them, including RelOptInfos,
 * AppendRelInfos, and possibly PlanRowMarks.
 *
 * Note that the original RTE is considered to represent the whole inheritance
 * set.  In the case of traditional inheritance, the first of the generated
 * RTEs is an RTE for the same table, but with inh = false, to represent the
 * parent table in its role as a simple member of the inheritance set.  For
 * partitioning, we don't need a second RTE because the partitioned table
 * itself has no data and need not be scanned.
 *
 * "inh" on a SUBQUERY RTE means that it's the parent of a UNION ALL group,
 * which is treated as an appendrel similarly to inheritance cases; however,
 * we already made RTEs and AppendRelInfos for the subqueries.  We only need
 * to build RelOptInfos for them, which is done by expand_appendrel_subquery.
 */
export function expand_inherited_rtentry(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry, rti: Index): void {
  let parentOID: Oid = 0;
  let oldrelation: RelationData = null;
  let lockmode: LOCKMODE = 0;
  let oldrc: PlanRowMark = null;
  let old_isParent: boolean = false;
  let old_allMarkTypes: number = 0; // else caller error
  if (rte.rtekind === RTE_SUBQUERY) {
    expand_appendrel_subquery(root, rel, rte, rti);
    return;
  }
  parentOID = rte.relid;
  // We used to check has_subclass() here, but there's no longer any need
  // to, because subquery_planner already did.
  // The rewriter should already have obtained an appropriate lock on each
  // relation named in the query, so we can open the parent relation without
  // locking it.  However, for each child relation we add to the query, we
  // must obtain an appropriate lock, because this will be the first use of
  // those relations in the parse/rewrite/plan pipeline.  Child rels should
  // use the same lockmode as their parent.
  oldrelation = table_open(parentOID, NoLock);
  lockmode = rte.rellockmode;
  // If parent relation is selected FOR UPDATE/SHARE, we need to mark its
  // PlanRowMark as isParent = true, and generate a new PlanRowMark for each
  // child.
  oldrc = get_plan_rowmark(root.rowMarks, rti);
  if (oldrc) {
    old_isParent = oldrc.isParent;
    oldrc.isParent = true;
    // Save initial value of allMarkTypes before children add to it
    old_allMarkTypes = oldrc.allMarkTypes;
  }
  // Scan the inheritance set and expand it
  if (oldrelation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    let perminfo: RTEPermissionInfo = null;
    perminfo = getRTEPermissionInfo(root.parse.rteperminfos, rte);
    // Partitioned table, so set up for partitioning.
    // Recursively expand and lock the partitions.  While at it, also
    // extract the partition key columns of all the partitioned tables.
    expand_partitioned_rtentry(root, rel, rte, rti, oldrelation, perminfo.updatedCols, oldrc, lockmode);
  } else {
    // Ordinary table, so process traditional-inheritance children.  (Note
    // that partitioned tables are not allowed to have inheritance
    // children, so it's not possible for both cases to apply.)
    let inhOIDs: List = null;
    let l: ListCell = null;
    // Scan for all members of inheritance set, acquire needed locks
    inhOIDs = find_all_inheritors(parentOID, lockmode, null);
    // We used to special-case the situation where the table no longer has
    // any children, by clearing rte->inh and exiting.  That no longer
    // works, because this function doesn't get run until after decisions
    // have been made that depend on rte->inh.  We have to treat such
    // situations as normal inheritance.  The table itself should always
    // have been found, though.
    // Expand simple_rel_array and friends to hold child objects.
    expand_planner_arrays(root, list_length(inhOIDs));
    // Expand inheritance children in the order the OIDs were returned by
    // find_all_inheritors.
    for (let l__state = { l: inhOIDs, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const childOID: Oid = l.oid_value;
      let newrelation: RelationData = null;
      const childrte = [null] as Arr<RangeTblEntry>;
      const childRTindex = [0];
      // Open rel if needed; we already have required locks
      if (childOID !== parentOID) {
        newrelation = table_open(childOID, NoLock);
      } else {
        newrelation = oldrelation;
      }
      // It is possible that the parent table has children that are temp
      // tables of other backends.  We cannot safely access such tables
      // (because of buffering issues), and the best thing to do seems
      // to be to silently ignore them.
      if (childOID !== parentOID && (newrelation.rd_rel.relpersistence === 116 /* 't' */ && !newrelation.rd_islocaltemp)) {
        table_close(newrelation, lockmode);
        continue;
      }
      // Create RTE and AppendRelInfo, plus PlanRowMark if needed.
      expand_single_inheritance_child(root, rte, rti, oldrelation, oldrc, newrelation, childrte, childRTindex);
      // Create the otherrel RelOptInfo too.
      build_simple_rel(root, childRTindex[0] | 0, rel);
      // Close child relations, but keep locks
      if (childOID !== parentOID) {
        table_close(newrelation, NoLock);
      }
    }
  }
  // Some children might require different mark types, which would've been
  // reported into oldrc.  If so, add relevant entries to the top-level
  // targetlist and update parent rel's reltarget.  This should match what
  // preprocess_targetlist() would have added if the mark types had been
  // requested originally.
  //
  // (Someday it might be useful to fold these resjunk columns into the
  // row-identity-column management used for UPDATE/DELETE.  Today is not
  // that day, however.)
  if (oldrc) {
    const new_allMarkTypes: number = oldrc.allMarkTypes;
    let var_: Var = null;
    let tle: TargetEntry = null;
    let newvars: List = null;
    const resname = newBytes(32);
    // Add TID junk Var if needed, unless we had it already
    if ((new_allMarkTypes & -33) !== 0 && (old_allMarkTypes & -33) === 0) {
      // Need to fetch TID
      var_ = makeVar(oldrc.rti | 0, SelfItemPointerAttributeNumber, TIDOID, -1, InvalidOid, 0);
      pg_snprintf(resname, 32, "ctid%u", oldrc.rowmarkId);
      tle = makeTargetEntry(var_, toInt16(list_length(root.processed_tlist) + 1), pstrdup(resname), true);
      root.processed_tlist = lappend(root.processed_tlist, tle);
      newvars = lappend(newvars, var_);
    }
    // Add whole-row junk Var if needed, unless we had it already
    if ((new_allMarkTypes & 1 << ROW_MARK_COPY) !== 0 && (old_allMarkTypes & 1 << ROW_MARK_COPY) === 0) {
      var_ = makeWholeRowVar(root.simple_rte_array ? root.simple_rte_array[oldrc.rti] : list_nth(root.parse.rtable, (oldrc.rti - 1) >>> 0 | 0), oldrc.rti | 0, 0, false);
      pg_snprintf(resname, 32, "wholerow%u", oldrc.rowmarkId);
      tle = makeTargetEntry(var_, toInt16(list_length(root.processed_tlist) + 1), pstrdup(resname), true);
      root.processed_tlist = lappend(root.processed_tlist, tle);
      newvars = lappend(newvars, var_);
    }
    // Add tableoid junk Var, unless we had it already
    if (!old_isParent) {
      var_ = makeVar(oldrc.rti | 0, TableOidAttributeNumber, OIDOID, -1, InvalidOid, 0);
      pg_snprintf(resname, 32, "tableoid%u", oldrc.rowmarkId);
      tle = makeTargetEntry(var_, toInt16(list_length(root.processed_tlist) + 1), pstrdup(resname), true);
      root.processed_tlist = lappend(root.processed_tlist, tle);
      newvars = lappend(newvars, var_);
    }
    // Add the newly added Vars to parent's reltarget.  We needn't worry
    // about the children's reltargets, they'll be made later.
    add_vars_to_targetlist(root, newvars, bms_make_singleton(0));
  }
  table_close(oldrelation, NoLock);
}

/**
 * expand_partitioned_rtentry
 *   Recursively expand an RTE for a partitioned table.
 */
export function expand_partitioned_rtentry(root: PlannerInfo, relinfo: RelOptInfo, parentrte: RangeTblEntry, parentRTindex: Index, parentrel: RelationData, parent_updatedCols: Bitmapset, top_parentrc: PlanRowMark, lockmode: LOCKMODE): void {
  let partdesc: PartitionDescData = null;
  let num_live_parts: number = 0;
  let i: number = 0;
  check_stack_depth();
  partdesc = PartitionDirectoryLookup(root.glob.partition_directory, parentrel);
  // A partitioned table should always have a partition descriptor.
  // Nothing further to do here if there are no partitions.
  if (partdesc.nparts === 0) {
    return;
  }
  // Perform partition pruning using restriction clauses assigned to parent
  // relation.  live_parts will contain PartitionDesc indexes of partitions
  // that survive pruning.  Below, we will initialize child objects for the
  // surviving partitions.
  relinfo.live_parts = prune_append_rel_partitions(relinfo);
  // Expand simple_rel_array and friends to hold child objects.
  num_live_parts = bms_num_members(relinfo.live_parts);
  if (num_live_parts > 0) {
    expand_planner_arrays(root, num_live_parts);
  }
  // We also store partition RelOptInfo pointers in the parent relation.
  // Since we're palloc0'ing, slots corresponding to pruned partitions will
  // contain NULL.
  relinfo.part_rels = newArray(relinfo.nparts, null);
  // Create a child RTE for each live partition.  Note that unlike
  // traditional inheritance, we don't need a child RTE for the partitioned
  // table itself, because it's not going to be scanned.
  i = -1;
  while ((i = bms_next_member(relinfo.live_parts, i)) >= 0) {
    const childOID: Oid = partdesc.oids[i];
    let childrel: RelationData = null;
    const childrte = [null] as Arr<RangeTblEntry>;
    const childRTindex = [0];
    let childrelinfo: RelOptInfo = null;
    // Open rel, acquiring required locks.  If a partition was recently
    // detached and subsequently dropped, then opening it will fail.  In
    // this case, behave as though the partition had been pruned.
    childrel = try_table_open(childOID, lockmode);
    if (childrel === null) {
      relinfo.live_parts = bms_del_member(relinfo.live_parts, i);
      continue;
    }
    // Temporary partitions belonging to other sessions should have been
    // disallowed at definition, but for paranoia's sake, let's double
    // check.
    if (childrel.rd_rel.relpersistence === 116 /* 't' */ && !childrel.rd_islocaltemp) {
      throw elog(21, $c, 398, 'expand_partitioned_rtentry')("temporary relation from another session found as partition");
    }
    // Create RTE and AppendRelInfo, plus PlanRowMark if needed.
    expand_single_inheritance_child(root, parentrte, parentRTindex, parentrel, top_parentrc, childrel, childrte, childRTindex);
    // Create the otherrel RelOptInfo too.
    childrelinfo = build_simple_rel(root, childRTindex[0] | 0, relinfo);
    relinfo.part_rels[i] = childrelinfo;
    relinfo.all_partrels = bms_add_members(relinfo.all_partrels, childrelinfo.relids);
    // If this child is itself partitioned, recurse
    if (childrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      const appinfo: AppendRelInfo = root.append_rel_array[childRTindex[0]];
      let child_updatedCols: Bitmapset = null;
      child_updatedCols = translate_col_privs(parent_updatedCols, appinfo.translated_vars);
      expand_partitioned_rtentry(root, childrelinfo, childrte[0], childRTindex[0], childrel, child_updatedCols, top_parentrc, lockmode);
    }
    // Close child relation, but keep locks
    table_close(childrel, NoLock);
  }
}

/**
 * expand_single_inheritance_child
 *   Build a RangeTblEntry and an AppendRelInfo, plus maybe a PlanRowMark.
 *
 * We now expand the partition hierarchy level by level, creating a
 * corresponding hierarchy of AppendRelInfos and RelOptInfos, where each
 * partitioned descendant acts as a parent of its immediate partitions.
 * (This is a difference from what older versions of PostgreSQL did and what
 * is still done in the case of table inheritance for unpartitioned tables,
 * where the hierarchy is flattened during RTE expansion.)
 *
 * PlanRowMarks still carry the top-parent's RTI, and the top-parent's
 * allMarkTypes field still accumulates values from all descendents.
 *
 * "parentrte" and "parentRTindex" are immediate parent's RTE and
 * RTI. "top_parentrc" is top parent's PlanRowMark.
 *
 * The child RangeTblEntry and its RTI are returned in "childrte_p" and
 * "childRTindex_p" resp.
 */
export function expand_single_inheritance_child(root: PlannerInfo, parentrte: RangeTblEntry, parentRTindex: Index, parentrel: RelationData, top_parentrc: PlanRowMark, childrel: RelationData, childrte_p: Arr<RangeTblEntry>, childRTindex_p: Arr<Index>): void {
  const parse: Query = root.parse;
  const parentOID: Oid = parentrel.rd_id;
  const childOID: Oid = childrel.rd_id;
  let childrte: RangeTblEntry = null;
  let childRTindex: Index = 0;
  let appinfo: AppendRelInfo = null;
  let child_tupdesc: TupleDescData = null;
  let parent_colnames: List = null;
  let child_colnames: List = null;
  // Build an RTE for the child, and attach to query's rangetable list. We
  // copy most scalar fields of the parent's RTE, but replace relation OID,
  // relkind, and inh for the child.  Set the child's securityQuals to
  // empty, because we only want to apply the parent's RLS conditions
  // regardless of what RLS properties individual children may have. (This
  // is an intentional choice to make inherited RLS work like regular
  // permissions checks.) The parent securityQuals will be propagated to
  // children along with other base restriction clauses, so we don't need to
  // do it here.  Other infrastructure of the parent RTE has to be
  // translated to match the child table's column ordering, which we do
  // below, so a "flat" copy is sufficient to start with.
  childrte = makeNode(RangeTblEntry, T_RangeTblEntry);
  childrte.$set(parentrte); // else this is dubious
  childrte.relid = childOID;
  childrte.relkind = childrel.rd_rel.relkind;
  // A partitioned child will need to be expanded further.
  if (childrte.relkind === RELKIND_PARTITIONED_TABLE) {
    childrte.inh = true;
  } else {
    childrte.inh = false;
  }
  childrte.securityQuals = null;
  // No permission checking for child RTEs.
  childrte.perminfoindex = 0;
  // Link not-yet-fully-filled child RTE into data structures
  parse.rtable = lappend(parse.rtable, childrte);
  childRTindex = list_length(parse.rtable) >>> 0;
  childrte_p[0] = childrte;
  childRTindex_p[0] = childRTindex;
  // Retrieve column not-null constraint information for the child relation
  // if its relation OID is different from the parent's.
  if (childOID !== parentOID) {
    get_relation_notnullatts(root, childrel);
  }
  // Build an AppendRelInfo struct for each parent/child pair.
  appinfo = make_append_rel_info(parentrel, childrel, parentRTindex, childRTindex);
  root.append_rel_list = lappend(root.append_rel_list, appinfo);
  // tablesample is probably null, but copy it
  childrte.tablesample = copyObjectImpl(parentrte.tablesample);
  // Construct an alias clause for the child, which we can also use as eref.
  // This is important so that EXPLAIN will print the right column aliases
  // for child-table columns.  (Since ruleutils.c doesn't have any easy way
  // to reassociate parent and child columns, we must get the child column
  // aliases right to start with.  Note that setting childrte->alias forces
  // ruleutils.c to use these column names, which it otherwise would not.)
  child_tupdesc = childrel.rd_att;
  parent_colnames = parentrte.eref.colnames;
  child_colnames = null;
  for (let cattno: number = 0; cattno < child_tupdesc.natts; cattno++) {
    const att: FormData_pg_attribute = TupleDescAttr(child_tupdesc, cattno);
    let attname: Ptr = null;
    if (att.attisdropped) {
      // Always insert an empty string for a dropped column
      attname = $("");
    } else if (appinfo.parent_colnos[cattno] > 0 && appinfo.parent_colnos[cattno] <= list_length(parent_colnames)) {
      // Duplicate the query-assigned name for the parent column
      attname = list_nth(parent_colnames, appinfo.parent_colnos[cattno] - 1).sval;
    } else {
      // New column, just use its real name
      attname = att.attname.data;
    }
    child_colnames = lappend(child_colnames, makeString(pstrdup(attname)));
  }
  // We just duplicate the parent's table alias name for each child.  If the
  // plan gets printed, ruleutils.c has to sort out unique table aliases to
  // use, which it can handle.
  childrte.alias = childrte.eref = makeAlias(parentrte.eref.aliasname, child_colnames);
  // Store the RTE and appinfo in the respective PlannerInfo arrays, which
  // the caller must already have allocated space for.
  root.simple_rte_array[childRTindex] = childrte;
  root.append_rel_array[childRTindex] = appinfo;
  // Build a PlanRowMark if parent is marked FOR UPDATE/SHARE.
  if (top_parentrc) {
    const childrc: PlanRowMark = makeNode(PlanRowMark, T_PlanRowMark);
    childrc.rti = childRTindex;
    childrc.prti = top_parentrc.rti;
    childrc.rowmarkId = top_parentrc.rowmarkId;
    // Reselect rowmark type, because relkind might not match parent
    childrc.markType = select_rowmark_type(childrte, top_parentrc.strength);
    childrc.allMarkTypes = 1 << childrc.markType;
    childrc.strength = top_parentrc.strength;
    childrc.waitPolicy = top_parentrc.waitPolicy;
    // We mark RowMarks for partitioned child tables as parent RowMarks so
    // that the executor ignores them (except their existence means that
    // the child tables will be locked using the appropriate mode).
    childrc.isParent = childrte.relkind === RELKIND_PARTITIONED_TABLE;
    // Include child's rowmark type in top parent's allMarkTypes
    top_parentrc.allMarkTypes |= childrc.allMarkTypes;
    root.rowMarks = lappend(root.rowMarks, childrc);
  }
  // If we are creating a child of the query target relation (only possible
  // in UPDATE/DELETE/MERGE), add it to all_result_relids, as well as
  // leaf_result_relids if appropriate, and make sure that we generate
  // required row-identity data.
  if (bms_is_member(parentRTindex | 0, root.all_result_relids)) {
    // OK, record the child as a result rel too.
    root.all_result_relids = bms_add_member(root.all_result_relids, childRTindex | 0);
    // Non-leaf partitions don't need any row identity info.
    if (childrte.relkind !== RELKIND_PARTITIONED_TABLE) {
      let rrvar: Var = null;
      root.leaf_result_relids = bms_add_member(root.leaf_result_relids, childRTindex | 0);
      // If we have any child target relations, assume they all need to
      // generate a junk "tableoid" column.  (If only one child survives
      // pruning, we wouldn't really need this, but it's not worth
      // thrashing about to avoid it.)
      rrvar = makeVar(childRTindex | 0, TableOidAttributeNumber, OIDOID, -1, InvalidOid, 0);
      add_row_identity_var(root, rrvar, childRTindex, $("tableoid"));
      // Register any row-identity columns needed by this child.
      add_row_identity_columns(root, childRTindex, childrte, childrel);
    }
  }
}

/**
 * get_rel_all_updated_cols
 *     Returns the set of columns of a given "simple" relation that are
 *     updated by this query.
 */
export function get_rel_all_updated_cols(root: PlannerInfo, rel: RelOptInfo): Bitmapset {
  let relid: Index = 0;
  let rte: RangeTblEntry = null;
  let perminfo: RTEPermissionInfo = null;
  let updatedCols: Bitmapset = null;
  let extraUpdatedCols: Bitmapset = null;
  // We obtain updatedCols for the query's result relation.  Then, if
  // necessary, we map it to the column numbers of the relation for which
  // they were requested.
  relid = root.parse.resultRelation >>> 0;
  rte = root.simple_rte_array ? root.simple_rte_array[relid] : list_nth(root.parse.rtable, (relid - 1) >>> 0 | 0);
  perminfo = getRTEPermissionInfo(root.parse.rteperminfos, rte);
  updatedCols = perminfo.updatedCols;
  if (rel.relid !== relid) {
    const top_parent_rel: RelOptInfo = find_base_rel(root, relid | 0);
    updatedCols = translate_col_privs_multilevel(root, rel, top_parent_rel, updatedCols);
  }
  // Now we must check to see if there are any generated columns that depend
  // on the updatedCols, and add them to the result.
  extraUpdatedCols = get_dependent_generated_columns(root, rel.relid, updatedCols);
  return bms_union(updatedCols, extraUpdatedCols);
}

/**
 * translate_col_privs
 *   Translate a bitmapset representing per-column privileges from the
 *   parent rel's attribute numbering to the child's.
 *
 * The only surprise here is that we don't translate a parent whole-row
 * reference into a child whole-row reference.  That would mean requiring
 * permissions on all child columns, which is overly strict, since the
 * query is really only going to reference the inherited columns.  Instead
 * we set the per-column bits for all inherited columns.
 */
export function translate_col_privs(parent_privs: Bitmapset, translated_vars: List): Bitmapset {
  let child_privs: Bitmapset = null;
  let whole_row: boolean = false;
  let attno: number = 0;
  let lc: ListCell = null;
  // System attributes have the same numbers in all tables
  for (attno = FirstLowInvalidHeapAttributeNumber + 1; attno < 0; attno++) {
    if (bms_is_member(attno - FirstLowInvalidHeapAttributeNumber, parent_privs)) {
      child_privs = bms_add_member(child_privs, attno - FirstLowInvalidHeapAttributeNumber);
    }
  }
  // Check if parent has whole-row reference
  whole_row = bms_is_member(InvalidAttrNumber - FirstLowInvalidHeapAttributeNumber, parent_privs);
  // And now translate the regular user attributes, using the vars list
  attno = InvalidAttrNumber;
  for (let lc__state = { l: translated_vars, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const var_: Var = lc.ptr_value;
    attno++;
    if (var_ === null) {
      // ignore dropped columns
      continue;
    }
    if (whole_row || bms_is_member(attno - FirstLowInvalidHeapAttributeNumber, parent_privs)) {
      child_privs = bms_add_member(child_privs, var_.varattno - FirstLowInvalidHeapAttributeNumber);
    }
  }
  return child_privs;
}

/**
 * translate_col_privs_multilevel
 *   Recursively translates the column numbers contained in 'parent_cols'
 *   to the column numbers of a descendant relation given by 'rel'
 *
 * Note that because this is based on translate_col_privs, it will expand
 * a whole-row reference into all inherited columns.  This is not an issue
 * for current usages, but beware.
 */
export function translate_col_privs_multilevel(root: PlannerInfo, rel: RelOptInfo, parent_rel: RelOptInfo, parent_cols: Bitmapset): Bitmapset {
  let appinfo: AppendRelInfo = null;
  // Fast path for easy case.
  if (parent_cols === null) {
    return null;
  }
  // Recurse if immediate parent is not the top parent.
  if (rel.parent !== parent_rel) {
    if (rel.parent) {
      parent_cols = translate_col_privs_multilevel(root, rel.parent, parent_rel, parent_cols);
    } else {
      throw elog(21, $c, 776, 'translate_col_privs_multilevel')("rel with relid %u is not a child rel", rel.relid);
    }
  }
  // Now translate for this child.
  appinfo = root.append_rel_array[rel.relid];
  return translate_col_privs(parent_cols, appinfo.translated_vars);
}

/**
 * expand_appendrel_subquery
 *   Add "other rel" RelOptInfos for the children of an appendrel baserel
 *
 * "rel" is a subquery relation that has the rte->inh flag set, meaning it
 * is a UNION ALL subquery that's been flattened into an appendrel, with
 * child subqueries listed in root->append_rel_list.  We need to build
 * a RelOptInfo for each child relation so that we can plan scans on them.
 */
export function expand_appendrel_subquery(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry, rti: Index): void {
  let l: ListCell = null;
  for (let l__state = { l: root.append_rel_list, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const appinfo: AppendRelInfo = l.ptr_value;
    const childRTindex: Index = appinfo.child_relid;
    let childrte: RangeTblEntry = null;
    let childrel: RelOptInfo = null;
    // append_rel_list contains all append rels; ignore others
    if (appinfo.parent_relid !== rti) {
      continue;
    }
    // find the child RTE, which should already exist
    childrte = root.simple_rte_array[childRTindex];
    // Build the child RelOptInfo.
    childrel = build_simple_rel(root, childRTindex | 0, rel);
    // Child may itself be an inherited rel, either table or subquery.
    if (childrte.inh) {
      expand_inherited_rtentry(root, childrel, childrte, childRTindex);
    }
  }
}

/**
 * apply_child_basequals
 *   Populate childrel's base restriction quals from parent rel's quals,
 *   translating them using appinfo.
 *
 * If any of the resulting clauses evaluate to constant false or NULL, we
 * return false and don't apply any quals.  Caller should mark the relation as
 * a dummy rel in this case, since it doesn't need to be scanned.  Constant
 * true quals are ignored.
 */
export function apply_child_basequals(root: PlannerInfo, parentrel: RelOptInfo, childrel: RelOptInfo, childRTE: RangeTblEntry, appinfo_in: AppendRelInfo): boolean {
  const appinfo = [appinfo_in];
  let childquals: List = null;
  let cq_min_security: Index = 0;
  let lc: ListCell = null;
  // The child rel's targetlist might contain non-Var expressions, which
  // means that substitution into the quals could produce opportunities for
  // const-simplification, and perhaps even pseudoconstant quals. Therefore,
  // transform each RestrictInfo separately to see if it reduces to a
  // constant or pseudoconstant.  (We must process them separately to keep
  // track of the security level of each qual.)
  childquals = null;
  cq_min_security = UINT_MAX;
  for (let lc__state = { l: parentrel.baserestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    let childqual: Node = null;
    let lc2: ListCell = null;
    childqual = adjust_appendrel_attrs(root, rinfo.clause as any as Node, 1, appinfo);
    childqual = eval_const_expressions(root, childqual);
    // check for flat-out constant
    if (childqual !== null && childqual.type === T_Const) {
      if ((childqual as any as Const).constisnull || !DatumGetBool((childqual as any as Const).constvalue)) {
        // Restriction reduces to constant FALSE or NULL
        return false;
      }
      // Restriction reduces to constant TRUE, so drop it
      continue;
    }
    // might have gotten an AND clause, if so flatten it
    for (let lc2__state = { l: make_ands_implicit(childqual as any as Expr), i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const onecq: Node = lc2.ptr_value;
      let pseudoconstant: boolean = false;
      let childrinfo: RestrictInfo = null;
      // check for pseudoconstant (no Vars or volatile functions)
      pseudoconstant = !contain_vars_of_level(onecq, 0) && !contain_volatile_functions(onecq);
      if (pseudoconstant) {
        // tell createplan.c to check for gating quals
        root.hasPseudoConstantQuals = true;
      }
      // reconstitute RestrictInfo with appropriate properties
      childrinfo = make_restrictinfo(root, onecq as any as Expr, rinfo.is_pushed_down, rinfo.has_clone, rinfo.is_clone, pseudoconstant, rinfo.security_level, null, null, null);
      childquals = lappend(childquals, childrinfo);
      // track minimum security level among child quals
      cq_min_security = cq_min_security < childrinfo.security_level ? cq_min_security : childrinfo.security_level;
    }
  }
  // In addition to the quals inherited from the parent, we might have
  // securityQuals associated with this particular child node.  (Currently
  // this can only happen in appendrels originating from UNION ALL;
  // inheritance child tables don't have their own securityQuals, see
  // expand_single_inheritance_child().)  Pull any such securityQuals up
  // into the baserestrictinfo for the child.  This is similar to
  // process_security_barrier_quals() for the parent rel, except that we
  // can't make any general deductions from such quals, since they don't
  // hold for the whole appendrel.
  if (childRTE.securityQuals) {
    let security_level: Index = 0;
    for (let lc__state = { l: childRTE.securityQuals, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const qualset: List = lc.ptr_value;
      let lc2: ListCell = null;
      for (let lc2__state = { l: qualset, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
        const qual: Expr = lc2.ptr_value;
        // not likely that we'd see constants here, so no check
        childquals = lappend(childquals, make_restrictinfo(root, qual, true, false, false, false, security_level, null, null, null));
        cq_min_security = cq_min_security < security_level ? cq_min_security : security_level;
      }
      security_level = (security_level + 1) >>> 0;
    }
  }
  // OK, we've got all the baserestrictinfo quals for this child.
  childrel.baserestrictinfo = childquals;
  childrel.baserestrict_min_security = cq_min_security;
  return true;
}
