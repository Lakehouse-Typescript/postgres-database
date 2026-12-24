// appendinfo.c
//   Routines for mapping between append parent(s) and children
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/appendinfo.c
import { table_close, table_open } from '../../access/table/table.ts';
import { GetFdwRoutineForRelation } from '../../foreign/foreign.ts';
import { bms_add_member, bms_add_members, bms_copy, bms_del_member, bms_is_member, bms_make_singleton, bms_next_member, bms_num_members, bms_overlap } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_int } from '../../nodes/list.ts';
import { makeNullConst, makeTargetEntry, makeVar } from '../../nodes/makefuncs.ts';
import { exprType, exprTypmod, expression_tree_mutator_impl } from '../../nodes/nodeFuncs.ts';
import { build_base_rel_tlists } from '../plan/initsplan.ts';
import { find_base_rel, find_base_rel_ignore_join } from './relnode.ts';
import { get_rel_name, get_typavgwidth } from '../../utils/cache/lsyscache.ts';
import { ReleaseSysCache, SearchSysCacheAttName } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { pstrdup } from '../../utils/mmgr/mcxt.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { SelfItemPointerAttributeNumber } from '../../../include/access/sysattr.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_MATVIEW, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION } from '../../../include/catalog/pg_class_d.ts';
import { RECORDOID, TIDOID } from '../../../include/catalog/pg_type_d.ts';
import { CMD_DELETE, CMD_MERGE, CMD_UPDATE, T_AppendRelInfo, T_ConvertRowtypeExpr, T_CurrentOfExpr, T_PathTarget, T_PlaceHolderVar, T_RelAggInfo, T_RestrictInfo, T_RowExpr, T_RowIdentityVarInfo, T_Var } from '../../../include/nodes/nodes.ts';
import { AppendRelInfo, PathTarget, RelAggInfo, RestrictInfo, RowIdentityVarInfo } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_nth } from '../../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, ConvertRowtypeExpr, ROWID_VAR, RowExpr, VAR_RETURNING_DEFAULT } from '../../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { $, Arr, Layout, Ptr, Struct, allocArr, copyNumbers, elemAt, makeNode, newArray, numbers, toInt16 } from '../../../runtime/c.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { strcmp } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index } from '../../../include/c.ts';
import type { FdwRoutine } from '../../../include/foreign/fdwapi.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { CmdType, Node } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { PlaceHolderVar, PlannerInfo, RelOptInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { CurrentOfExpr, Expr, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

export class adjust_appendrel_attrs_context extends Struct {
  root: PlannerInfo = null;
  nappinfos: number = 0;
  appinfos: Arr<AppendRelInfo> = null;
  $copy(s: any): void { this.root = s.root; this.nappinfos = s.nappinfos; this.appinfos = s.appinfos; }
  $clear(): void { this.root = null; this.nappinfos = 0; this.appinfos = null; }
  static at(p: adjust_appendrel_attrs_context, i: number): adjust_appendrel_attrs_context { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["root", 0, "ptr", 0], ["nappinfos", 8, "i32", 0], ["appinfos", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'appendinfo.c';

/**
 * make_append_rel_info
 *   Build an AppendRelInfo for the parent-child pair
 */
export function make_append_rel_info(parentrel: RelationData, childrel: RelationData, parentRTindex: Index, childRTindex: Index): AppendRelInfo {
  const appinfo: AppendRelInfo = makeNode(AppendRelInfo, T_AppendRelInfo);
  appinfo.parent_relid = parentRTindex;
  appinfo.child_relid = childRTindex;
  appinfo.parent_reltype = parentrel.rd_rel.reltype;
  appinfo.child_reltype = childrel.rd_rel.reltype;
  make_inh_translation_list(parentrel, childrel, childRTindex, appinfo);
  appinfo.parent_reloid = parentrel.rd_id;
  return appinfo;
}

/**
 * make_inh_translation_list
 *   Build the list of translations from parent Vars to child Vars for
 *   an inheritance child, as well as a reverse-translation array.
 *
 * The reverse-translation array has an entry for each child relation
 * column, which is either the 1-based index of the corresponding parent
 * column, or 0 if there's no match (that happens for dropped child columns,
 * as well as child columns beyond those of the parent, which are allowed in
 * traditional inheritance though not partitioning).
 *
 * For paranoia's sake, we match type/collation as well as attribute name.
 */
export function make_inh_translation_list(oldrelation: RelationData, newrelation: RelationData, newvarno: Index, appinfo: AppendRelInfo): void {
  let vars_: List = null;
  let pcolnos: Arr<AttrNumber> = null;
  const old_tupdesc: TupleDescData = oldrelation.rd_att;
  const new_tupdesc: TupleDescData = newrelation.rd_att;
  const new_relid: Oid = newrelation.rd_id;
  const oldnatts: number = old_tupdesc.natts;
  const newnatts: number = new_tupdesc.natts;
  let old_attno: number = 0;
  let new_attno: number = 0;
  // Initialize reverse-translation array with all entries zero
  appinfo.num_child_cols = newnatts;
  appinfo.parent_colnos = pcolnos = numbers(Int16Array, newnatts);
  for (old_attno = 0; old_attno < oldnatts; old_attno++) {
    let att: FormData_pg_attribute = null;
    let attname: Ptr = null;
    let atttypid: Oid = 0;
    let atttypmod: number = 0;
    let attcollation: Oid = 0;
    att = TupleDescAttr(old_tupdesc, old_attno);
    if (att.attisdropped) {
      // Just put NULL into this list entry
      vars_ = lappend(vars_, null);
      continue;
    }
    attname = att.attname.data;
    atttypid = att.atttypid;
    atttypmod = att.atttypmod;
    attcollation = att.attcollation;
    // When we are generating the "translation list" for the parent table
    // of an inheritance set, no need to search for matches.
    if (oldrelation === newrelation) {
      vars_ = lappend(vars_, makeVar(newvarno | 0, toInt16(old_attno + 1), atttypid, atttypmod, attcollation, 0));
      pcolnos[old_attno] = toInt16(old_attno + 1);
      continue;
    }
    // Otherwise we have to search for the matching column by name.
    // There's no guarantee it'll have the same column position, because
    // of cases like ALTER TABLE ADD COLUMN and multiple inheritance.
    // However, in simple cases, the relative order of columns is mostly
    // the same in both relations, so try the column of newrelation that
    // follows immediately after the one that we just found, and if that
    // fails, let syscache handle it.
    if (new_attno >= newnatts || (att = TupleDescAttr(new_tupdesc, new_attno)).attisdropped || strcmp(attname, att.attname.data) !== 0) {
      let newtup: HeapTupleData = null;
      newtup = SearchSysCacheAttName(new_relid, attname);
      if (newtup === null) {
        throw elog(21, $c, 153, 'make_inh_translation_list')("could not find inherited attribute \"%s\" of relation \"%s\"", attname, newrelation.rd_rel.relname.data);
      }
      new_attno = FormData_pg_attribute.of(GETSTRUCT(newtup)).attnum - 1;
      ReleaseSysCache(newtup);
      att = TupleDescAttr(new_tupdesc, new_attno);
    }
    // Found it, check type and collation match
    if (atttypid !== att.atttypid || atttypmod !== att.atttypmod) {
      throw ereport(21, $c, 164, 'make_inh_translation_list')(errcode(17064068), errmsg("attribute \"%s\" of relation \"%s\" does not match parent's type", attname, newrelation.rd_rel.relname.data));
    }
    if (attcollation !== att.attcollation) {
      throw ereport(21, $c, 169, 'make_inh_translation_list')(errcode(17064068), errmsg("attribute \"%s\" of relation \"%s\" does not match parent's collation", attname, newrelation.rd_rel.relname.data));
    }
    vars_ = lappend(vars_, makeVar(newvarno | 0, toInt16(new_attno + 1), atttypid, atttypmod, attcollation, 0));
    pcolnos[new_attno] = toInt16(old_attno + 1);
    new_attno++;
  }
  appinfo.translated_vars = vars_;
}

/**
 * adjust_appendrel_attrs
 *   Copy the specified query or expression and translate Vars referring to a
 *   parent rel to refer to the corresponding child rel instead.  We also
 *   update rtindexes appearing outside Vars, such as resultRelation and
 *   jointree relids.
 *
 * Note: this is only applied after conversion of sublinks to subplans,
 * so we don't need to cope with recursion into sub-queries.
 *
 * Note: this is not hugely different from what pullup_replace_vars() does;
 * maybe we should try to fold the two routines together.
 */
export function adjust_appendrel_attrs(root: PlannerInfo, node: Node, nappinfos: number, appinfos: Arr<AppendRelInfo>): Node {
  const context = new adjust_appendrel_attrs_context();
  context.root = root;
  context.nappinfos = nappinfos;
  context.appinfos = appinfos;
  // If there's nothing to adjust, don't call this function.
  // Should never be translating a Query tree.
  return adjust_appendrel_attrs_mutator(node, context);
}

export function adjust_appendrel_attrs_mutator(node: Node, context: adjust_appendrel_attrs_context): Node {
  const appinfos: Arr<AppendRelInfo> = context.appinfos;
  const nappinfos: number = context.nappinfos;
  let cnt: number = 0;
  if (node === null) {
    return null;
  }
  if (node.type === T_Var) {
    let var_: Var = copyObjectImpl(node);
    let appinfo: AppendRelInfo = null;
    if (var_.varlevelsup !== 0) {
      return var_ as any as Node; // no changes needed
    }
    // You might think we need to adjust var->varnullingrels, but that
    // shouldn't need any changes.  It will contain outer-join relids,
    // while the transformation we are making affects only baserels.
    // Below, we just merge var->varnullingrels into the translated Var.
    // (We must merge not just copy: the child Var could have some
    // nullingrel bits set already, and we mustn't drop those.)
    //
    // If var->varnullingrels isn't empty, and the translation wouldn't be
    // a Var, we have to fail.  One could imagine wrapping the translated
    // expression in a PlaceHolderVar, but that won't work because this is
    // typically used after freezing placeholders.  Fortunately, the case
    // appears unreachable at the moment.  We can see nonempty
    // var->varnullingrels here, but only in cases involving partitionwise
    // joining, and in such cases the translations will always be Vars.
    // (Non-Var translations occur only for appendrels made by flattening
    // UNION ALL subqueries.)  Should we need to make this work in future,
    // a possible fix is to mandate that prepjointree.c create PHVs for
    // all non-Var outputs of such subqueries, and then we could look up
    // the pre-existing PHV here.  Or perhaps just wrap the translations
    // that way to begin with?
    //
    // If var->varreturningtype is not VAR_RETURNING_DEFAULT, then that
    // also needs to be copied to the translated Var.  That too would fail
    // if the translation wasn't a Var, but that should never happen since
    // a non-default var->varreturningtype is only used for Vars referring
    // to the result relation, which should never be a flattened UNION ALL
    // subquery.
    for (cnt = 0; cnt < nappinfos; cnt++) {
      if (var_.varno >>> 0 === appinfos[cnt].parent_relid) {
        appinfo = appinfos[cnt];
        break;
      }
    }
    if (appinfo) {
      var_.varno = appinfo.child_relid | 0;
      // it's now a generated Var, so drop any syntactic labeling
      var_.varnosyn = 0;
      var_.varattnosyn = 0;
      if (var_.varattno > 0) {
        let newnode: Node = null;
        if (var_.varattno > list_length(appinfo.translated_vars)) {
          throw elog(21, $c, 287, 'adjust_appendrel_attrs_mutator')("attribute %d of relation \"%s\" does not exist", var_.varattno, get_rel_name(appinfo.parent_reloid));
        }
        newnode = copyObjectImpl(list_nth(appinfo.translated_vars, var_.varattno - 1));
        if (newnode === null) {
          throw elog(21, $c, 292, 'adjust_appendrel_attrs_mutator')("attribute %d of relation \"%s\" does not exist", var_.varattno, get_rel_name(appinfo.parent_reloid));
        }
        if (newnode.type === T_Var) {
          const newvar: Var = newnode as any as Var;
          newvar.varreturningtype = var_.varreturningtype;
          newvar.varnullingrels = bms_add_members(newvar.varnullingrels, var_.varnullingrels);
        } else {
          if (var_.varreturningtype !== VAR_RETURNING_DEFAULT) {
            throw elog(21, $c, 305, 'adjust_appendrel_attrs_mutator')("failed to apply returningtype to a non-Var");
          }
          if (var_.varnullingrels !== null) {
            throw elog(21, $c, 307, 'adjust_appendrel_attrs_mutator')("failed to apply nullingrels to a non-Var");
          }
        }
        return newnode;
      } else if (var_.varattno === 0) {
        // Whole-row Var: if we are dealing with named rowtypes, we
        // can use a whole-row Var for the child table plus a coercion
        // step to convert the tuple layout to the parent's rowtype.
        // Otherwise we have to generate a RowExpr.
        if (appinfo.child_reltype !== 0) {
          if (appinfo.parent_reltype !== appinfo.child_reltype) {
            const r: ConvertRowtypeExpr = makeNode(ConvertRowtypeExpr, T_ConvertRowtypeExpr);
            r.arg = var_;
            r.resulttype = appinfo.parent_reltype;
            r.convertformat = COERCE_IMPLICIT_CAST;
            r.location = -1;
            // Make sure the Var node has the right type ID, too
            var_.vartype = appinfo.child_reltype;
            return r as any as Node;
          }
        } else {
          // Build a RowExpr containing the translated variables.
          //
          // In practice var->vartype will always be RECORDOID here,
          // so we need to come up with some suitable column names.
          // We use the parent RTE's column names.
          //
          // Note: we can't get here for inheritance cases, so there
          // is no need to worry that translated_vars might contain
          // some dummy NULLs.
          let rowexpr: RowExpr = null;
          let fields: List = null;
          let rte: RangeTblEntry = null;
          rte = list_nth(context.root.parse.rtable, (appinfo.parent_relid - 1) >>> 0 | 0);
          fields = copyObjectImpl(appinfo.translated_vars);
          rowexpr = makeNode(RowExpr, T_RowExpr);
          rowexpr.args = fields;
          rowexpr.row_typeid = var_.vartype;
          rowexpr.row_format = COERCE_IMPLICIT_CAST;
          rowexpr.colnames = copyObjectImpl(rte.eref.colnames);
          rowexpr.location = -1;
          if (var_.varreturningtype !== VAR_RETURNING_DEFAULT) {
            throw elog(21, $c, 363, 'adjust_appendrel_attrs_mutator')("failed to apply returningtype to a non-Var");
          }
          if (var_.varnullingrels !== null) {
            throw elog(21, $c, 365, 'adjust_appendrel_attrs_mutator')("failed to apply nullingrels to a non-Var");
          }
          return rowexpr as any as Node;
        }
      }
      // system attributes don't need any other translation
    } else if (var_.varno === ROWID_VAR) {
      // If it's a ROWID_VAR placeholder, see if we've reached a leaf
      // target rel, for which we can translate the Var to a specific
      // instantiation.  We should never be asked to translate to a set
      // of relids containing more than one leaf target rel, so the
      // answer will be unique.  If we're still considering non-leaf
      // inheritance levels, return the ROWID_VAR Var as-is.
      const leaf_result_relids: Bitmapset = context.root.leaf_result_relids;
      let leaf_relid: Index = 0;
      for (cnt = 0; cnt < nappinfos; cnt++) {
        if (bms_is_member(appinfos[cnt].child_relid | 0, leaf_result_relids)) {
          if (leaf_relid) {
            throw elog(21, $c, 391, 'adjust_appendrel_attrs_mutator')("cannot translate to multiple leaf relids");
          }
          leaf_relid = appinfos[cnt].child_relid;
        }
      }
      if (leaf_relid) {
        const ridinfo: RowIdentityVarInfo = list_nth(context.root.row_identity_vars, var_.varattno - 1);
        if (bms_is_member(leaf_relid | 0, ridinfo.rowidrels)) {
          // Substitute the Var given in the RowIdentityVarInfo
          var_ = copyObjectImpl(ridinfo.rowidvar);
          // ... but use the correct relid
          var_.varno = leaf_relid | 0;
          // identity vars shouldn't have nulling rels
          // varnosyn in the RowIdentityVarInfo is probably wrong
          var_.varnosyn = 0;
          var_.varattnosyn = 0;
        } else {
          // This leaf rel can't return the desired value, so
          // substitute a NULL of the correct type.
          return makeNullConst(var_.vartype, var_.vartypmod, var_.varcollid) as any as Node;
        }
      }
    }
    return var_ as any as Node;
  }
  if (node.type === T_CurrentOfExpr) {
    const cexpr: CurrentOfExpr = copyObjectImpl(node);
    for (cnt = 0; cnt < nappinfos; cnt++) {
      const appinfo: AppendRelInfo = appinfos[cnt];
      if (cexpr.cvarno === appinfo.parent_relid) {
        cexpr.cvarno = appinfo.child_relid;
        break;
      }
    }
    return cexpr as any as Node;
  }
  if (node.type === T_PlaceHolderVar) {
    // Copy the PlaceHolderVar node with correct mutation of subnodes
    let phv: PlaceHolderVar = null;
    phv = expression_tree_mutator_impl(node, adjust_appendrel_attrs_mutator as any, context) as any as PlaceHolderVar;
    // now fix PlaceHolderVar's relid sets
    if (phv.phlevelsup === 0) {
      phv.phrels = adjust_child_relids(phv.phrels, nappinfos, appinfos);
      // as above, we needn't touch phnullingrels
    }
    return phv as any as Node;
  }
  // Shouldn't need to handle planner auxiliary nodes here
  // We have to process RestrictInfo nodes specially.  (Note: although
  // set_append_rel_pathlist will hide RestrictInfos in the parent's
  // baserestrictinfo list from us, it doesn't hide those in joininfo.)
  if (node.type === T_RestrictInfo) {
    const oldinfo: RestrictInfo = node as any as RestrictInfo;
    const newinfo: RestrictInfo = makeNode(RestrictInfo, T_RestrictInfo);
    // Copy all flat-copiable fields, notably including rinfo_serial
    newinfo.$set(oldinfo);
    // Recursively fix the clause itself
    newinfo.clause = adjust_appendrel_attrs_mutator(oldinfo.clause as any as Node, context) as any as Expr;
    // and the modified version, if an OR clause
    newinfo.orclause = adjust_appendrel_attrs_mutator(oldinfo.orclause as any as Node, context) as any as Expr;
    // adjust relid sets too
    newinfo.clause_relids = adjust_child_relids(oldinfo.clause_relids, context.nappinfos, context.appinfos);
    newinfo.required_relids = adjust_child_relids(oldinfo.required_relids, context.nappinfos, context.appinfos);
    newinfo.outer_relids = adjust_child_relids(oldinfo.outer_relids, context.nappinfos, context.appinfos);
    newinfo.left_relids = adjust_child_relids(oldinfo.left_relids, context.nappinfos, context.appinfos);
    newinfo.right_relids = adjust_child_relids(oldinfo.right_relids, context.nappinfos, context.appinfos);
    // Reset cached derivative fields, since these might need to have
    // different values when considering the child relation.  Note we
    // don't reset left_ec/right_ec: each child variable is implicitly
    // equivalent to its parent, so still a member of the same EC if any.
    newinfo.eval_cost.startup = -1;
    newinfo.norm_selec = -1;
    newinfo.outer_selec = -1;
    newinfo.left_em = null;
    newinfo.right_em = null;
    newinfo.scansel_cache = null;
    newinfo.left_bucketsize = -1;
    newinfo.right_bucketsize = -1;
    newinfo.left_mcvfreq = -1;
    newinfo.right_mcvfreq = -1;
    return newinfo as any as Node;
  }
  // We have to process RelAggInfo nodes specially.
  if (node.type === T_RelAggInfo) {
    const oldinfo: RelAggInfo = node as any as RelAggInfo;
    const newinfo: RelAggInfo = makeNode(RelAggInfo, T_RelAggInfo);
    newinfo.target = adjust_appendrel_attrs_mutator(oldinfo.target as any as Node, context) as any as PathTarget;
    newinfo.agg_input = adjust_appendrel_attrs_mutator(oldinfo.agg_input as any as Node, context) as any as PathTarget;
    newinfo.group_clauses = oldinfo.group_clauses;
    newinfo.group_exprs = adjust_appendrel_attrs_mutator(oldinfo.group_exprs as any as Node, context) as any as List;
    return newinfo as any as Node;
  }
  // We have to process PathTarget nodes specially.
  if (node.type === T_PathTarget) {
    const oldtarget: PathTarget = node as any as PathTarget;
    const newtarget: PathTarget = makeNode(PathTarget, T_PathTarget);
    // Copy all flat-copiable fields
    newtarget.$set(oldtarget);
    newtarget.exprs = adjust_appendrel_attrs_mutator(oldtarget.exprs as any as Node, context) as any as List;
    if (oldtarget.sortgrouprefs) {
      const nbytes: number = list_length(oldtarget.exprs) * 4;
      newtarget.sortgrouprefs = allocArr("u32", nbytes);
      copyNumbers(newtarget.sortgrouprefs, 0, oldtarget.sortgrouprefs, 0, "u32", nbytes);
    }
    return newtarget as any as Node;
  }
  // NOTE: we do not need to recurse into sublinks, because they should
  // already have been converted to subplans before we see them.
  // We should never see these Query substructures, either.
  return expression_tree_mutator_impl(node, adjust_appendrel_attrs_mutator as any, context);
}

/**
 * adjust_appendrel_attrs_multilevel
 *   Apply Var translations from an appendrel parent down to a child.
 *
 * Replace Vars in the "node" expression that reference "parentrel" with
 * the appropriate Vars for "childrel".  childrel can be more than one
 * inheritance level removed from parentrel.
 */
export function adjust_appendrel_attrs_multilevel(root: PlannerInfo, node: Node, childrel: RelOptInfo, parentrel: RelOptInfo): Node {
  let appinfos: Arr<AppendRelInfo> = null;
  const nappinfos = [0];
  // Recurse if immediate parent is not the top parent.
  if (childrel.parent !== parentrel) {
    if (childrel.parent) {
      node = adjust_appendrel_attrs_multilevel(root, node, childrel.parent, parentrel);
    } else {
      throw elog(21, $c, 612, 'adjust_appendrel_attrs_multilevel')("childrel is not a child of parentrel");
    }
  }
  // Now translate for this child.
  appinfos = find_appinfos_by_relids(root, childrel.relids, nappinfos);
  node = adjust_appendrel_attrs(root, node, nappinfos[0], appinfos);
  pfree(appinfos);
  return node;
}

/**
 * Substitute child relids for parent relids in a Relid set.  The array of
 * appinfos specifies the substitutions to be performed.
 */
export function adjust_child_relids(relids: Bitmapset, nappinfos: number, appinfos: Arr<AppendRelInfo>): Bitmapset {
  let result: Bitmapset = null;
  let cnt: number = 0;
  for (cnt = 0; cnt < nappinfos; cnt++) {
    const appinfo: AppendRelInfo = appinfos[cnt];
    // Remove parent, add child
    if (bms_is_member(appinfo.parent_relid | 0, relids)) {
      // Make a copy if we are changing the set.
      if (result === null) {
        result = bms_copy(relids);
      }
      result = bms_del_member(result, appinfo.parent_relid | 0);
      result = bms_add_member(result, appinfo.child_relid | 0);
    }
  }
  // If we made any changes, return the modified copy.
  if (result) {
    return result;
  }
  // Otherwise, return the original set without modification.
  return relids;
}

/**
 * Substitute child's relids for parent's relids in a Relid set.
 * The childrel can be multiple inheritance levels below the parent.
 */
export function adjust_child_relids_multilevel(root: PlannerInfo, relids: Bitmapset, childrel: RelOptInfo, parentrel: RelOptInfo): Bitmapset {
  let appinfos: Arr<AppendRelInfo> = null;
  const nappinfos = [0];
  // If the given relids set doesn't contain any of the parent relids, it
  // will remain unchanged.
  if (!bms_overlap(relids, parentrel.relids)) {
    return relids;
  }
  // Recurse if immediate parent is not the top parent.
  if (childrel.parent !== parentrel) {
    if (childrel.parent) {
      relids = adjust_child_relids_multilevel(root, relids, childrel.parent, parentrel);
    } else {
      throw elog(21, $c, 686, 'adjust_child_relids_multilevel')("childrel is not a child of parentrel");
    }
  }
  // Now translate for this child.
  appinfos = find_appinfos_by_relids(root, childrel.relids, nappinfos);
  relids = adjust_child_relids(relids, nappinfos[0], appinfos);
  pfree(appinfos);
  return relids;
}

/**
 * adjust_inherited_attnums
 *   Translate an integer list of attribute numbers from parent to child.
 */
export function adjust_inherited_attnums(attnums: List, context: AppendRelInfo): List {
  let result: List = null;
  let lc: ListCell = null;
  // This should only happen for an inheritance case, not UNION ALL
  // Look up each attribute in the AppendRelInfo's translated_vars list
  for (let lc__state = { l: attnums, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const parentattno: AttrNumber = toInt16(lc.int_value);
    let childvar: Var = null;
    // Look up the translation of this column: it must be a Var
    if (parentattno <= 0 || parentattno > list_length(context.translated_vars)) {
      throw elog(21, $c, 721, 'adjust_inherited_attnums')("attribute %d of relation \"%s\" does not exist", parentattno, get_rel_name(context.parent_reloid));
    }
    childvar = list_nth(context.translated_vars, parentattno - 1);
    if (childvar === null || (childvar as any as Node).type !== T_Var) {
      throw elog(21, $c, 725, 'adjust_inherited_attnums')("attribute %d of relation \"%s\" does not exist", parentattno, get_rel_name(context.parent_reloid));
    }
    result = lappend_int(result, childvar.varattno);
  }
  return result;
}

/**
 * adjust_inherited_attnums_multilevel
 *   As above, but traverse multiple inheritance levels as needed.
 */
export function adjust_inherited_attnums_multilevel(root: PlannerInfo, attnums: List, child_relid: Index, top_parent_relid: Index): List {
  const appinfo: AppendRelInfo = root.append_rel_array[child_relid];
  if (appinfo === null) {
    throw elog(21, $c, 744, 'adjust_inherited_attnums_multilevel')("child rel %d not found in append_rel_array", child_relid);
  }
  // Recurse if immediate parent is not the top parent.
  if (appinfo.parent_relid !== top_parent_relid) {
    attnums = adjust_inherited_attnums_multilevel(root, attnums, appinfo.parent_relid, top_parent_relid);
  }
  // Now translate for this child
  return adjust_inherited_attnums(attnums, appinfo);
}

/**
 * get_translated_update_targetlist
 *   Get the processed_tlist of an UPDATE query, translated as needed to
 *   match a child target relation.
 *
 * Optionally also return the list of target column numbers translated
 * to this target relation.  (The resnos in processed_tlist MUST NOT be
 * relied on for this purpose.)
 */
export function get_translated_update_targetlist(root: PlannerInfo, relid: Index, processed_tlist: Arr<List>, update_colnos: Arr<List>): void {
  // This is pretty meaningless for commands other than UPDATE.
  if (relid === root.parse.resultRelation >>> 0) {
    // Non-inheritance case, so it's easy.  The caller might be expecting
    // a tree it can scribble on, though, so copy.
    processed_tlist[0] = copyObjectImpl(root.processed_tlist);
    if (update_colnos) {
      update_colnos[0] = copyObjectImpl(root.update_colnos);
    }
  } else {
    processed_tlist[0] = adjust_appendrel_attrs_multilevel(root, root.processed_tlist as any as Node, find_base_rel(root, relid | 0), find_base_rel(root, root.parse.resultRelation)) as any as List;
    if (update_colnos) {
      update_colnos[0] = adjust_inherited_attnums_multilevel(root, root.update_colnos, relid, root.parse.resultRelation >>> 0);
    }
  }
}

/**
 * find_appinfos_by_relids
 *     Find AppendRelInfo structures for base relations listed in relids.
 *
 * The relids argument is typically a join relation's relids, which can
 * include outer-join RT indexes in addition to baserels.  We silently
 * ignore the outer joins.
 *
 * The AppendRelInfos are returned in an array, which can be pfree'd by the
 * caller. *nappinfos is set to the number of entries in the array.
 */
export function find_appinfos_by_relids(root: PlannerInfo, relids: Bitmapset, nappinfos: Arr<number>): Arr<AppendRelInfo> {
  let appinfos: Arr<AppendRelInfo> = null;
  let cnt: number = 0;
  let i: number = 0;
  // Allocate an array that's certainly big enough
  appinfos = newArray(bms_num_members(relids), null);
  i = -1;
  while ((i = bms_next_member(relids, i)) >= 0) {
    const appinfo: AppendRelInfo = root.append_rel_array[i];
    if (appinfo === null) {
      // Probably i is an OJ index, but let's check
      if (find_base_rel_ignore_join(root, i) === null) {
        continue;
      }
      // It's a base rel, but we lack an append_rel_array entry
      throw elog(21, $c, 829, 'find_appinfos_by_relids')("child rel %d not found in append_rel_array", i);
    }
    appinfos[cnt++] = appinfo;
  }
  nappinfos[0] = cnt;
  return appinfos;
}

//   ROW-IDENTITY VARIABLE MANAGEMENT
//
// This code lacks a good home, perhaps.  We choose to keep it here because
// adjust_appendrel_attrs_mutator() is its principal co-conspirator.  That
// function does most of what is needed to expand ROWID_VAR Vars into the
// right things.

/**
 * add_row_identity_var
 *   Register a row-identity column to be used in UPDATE/DELETE/MERGE.
 *
 * The Var must be equal(), aside from varno, to any other row-identity
 * column with the same rowid_name.  Thus, for example, "wholerow"
 * row identities had better use vartype == RECORDOID.
 *
 * rtindex is currently redundant with rowid_var->varno, but we specify
 * it as a separate parameter in case this is ever generalized to support
 * non-Var expressions.  (We could reasonably handle expressions over
 * Vars of the specified rtindex, but for now that seems unnecessary.)
 */
export function add_row_identity_var(root: PlannerInfo, orig_var: Var, rtindex: Index, rowid_name: Ptr): void {
  let tle: TargetEntry = null;
  let rowid_var: Var = null;
  let ridinfo: RowIdentityVarInfo = null;
  let lc: ListCell = null;
  // For now, the argument must be just a Var of the given rtindex
  // If we're doing non-inherited UPDATE/DELETE/MERGE, there's little need
  // for ROWID_VAR shenanigans.  Just shove the presented Var into the
  // processed_tlist, and we're done.
  if (rtindex === root.parse.resultRelation >>> 0) {
    tle = makeTargetEntry(orig_var, toInt16(list_length(root.processed_tlist) + 1), pstrdup(rowid_name), true);
    root.processed_tlist = lappend(root.processed_tlist, tle);
    return;
  }
  // Otherwise, rtindex should reference a leaf target relation that's being
  // added to the query during expand_inherited_rtentry().
  // We have to find a matching RowIdentityVarInfo, or make one if there is
  // none.  To allow using equal() to match the vars, change the varno to
  // ROWID_VAR, leaving all else alone.
  rowid_var = copyObjectImpl(orig_var);
  // This could eventually become ChangeVarNodes()
  rowid_var.varno = ROWID_VAR;
  // Look for an existing row-id column of the same name
  for (let lc__state = { l: root.row_identity_vars, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    ridinfo = lc.ptr_value;
    if (strcmp(rowid_name, ridinfo.rowidname) !== 0) {
      continue;
    }
    if (equal(rowid_var, ridinfo.rowidvar)) {
      // Found a match; we need only record that rtindex needs it too
      ridinfo.rowidrels = bms_add_member(ridinfo.rowidrels, rtindex | 0);
      return;
    } else {
      // Ooops, can't handle this
      throw elog(21, $c, 924, 'add_row_identity_var')("conflicting uses of row-identity name \"%s\"", rowid_name);
    }
  }
  // No request yet, so add a new RowIdentityVarInfo
  ridinfo = makeNode(RowIdentityVarInfo, T_RowIdentityVarInfo);
  ridinfo.rowidvar = copyObjectImpl(rowid_var);
  // for the moment, estimate width using just the datatype info
  ridinfo.rowidwidth = get_typavgwidth(exprType(rowid_var as any as Node), exprTypmod(rowid_var as any as Node));
  ridinfo.rowidname = pstrdup(rowid_name);
  ridinfo.rowidrels = bms_make_singleton(rtindex | 0);
  root.row_identity_vars = lappend(root.row_identity_vars, ridinfo);
  // Change rowid_var into a reference to this row_identity_vars entry
  rowid_var.varattno = toInt16(list_length(root.row_identity_vars));
  // Push the ROWID_VAR reference variable into processed_tlist
  tle = makeTargetEntry(rowid_var, toInt16(list_length(root.processed_tlist) + 1), pstrdup(rowid_name), true);
  root.processed_tlist = lappend(root.processed_tlist, tle);
}

/**
 * add_row_identity_columns
 *
 * This function adds the row identity columns needed by the core code.
 * FDWs might call add_row_identity_var() for themselves to add nonstandard
 * columns.  (Duplicate requests are fine.)
 */
export function add_row_identity_columns(root: PlannerInfo, rtindex: Index, target_rte: RangeTblEntry, target_relation: RelationData): void {
  const commandType: CmdType = root.parse.commandType;
  const relkind: number = target_relation.rd_rel.relkind;
  let var_: Var = null;
  if (relkind === RELKIND_RELATION || relkind === RELKIND_MATVIEW || relkind === RELKIND_PARTITIONED_TABLE) {
    // Emit CTID so that executor can find the row to merge, update or
    // delete.
    var_ = makeVar(rtindex | 0, SelfItemPointerAttributeNumber, TIDOID, -1, InvalidOid, 0);
    add_row_identity_var(root, var_, rtindex, $("ctid"));
  } else if (relkind === RELKIND_FOREIGN_TABLE) {
    // Let the foreign table's FDW add whatever junk TLEs it wants.
    let fdwroutine: FdwRoutine = null;
    fdwroutine = GetFdwRoutineForRelation(target_relation, false);
    if (fdwroutine.AddForeignUpdateTargets !== null) {
      fdwroutine.AddForeignUpdateTargets(root, rtindex, target_rte, target_relation);
    }
    // For UPDATE, we need to make the FDW fetch unchanged columns by
    // asking it to fetch a whole-row Var.  That's because the top-level
    // targetlist only contains entries for changed columns, but
    // ExecUpdate will need to build the complete new tuple.  (Actually,
    // we only really need this in UPDATEs that are not pushed to the
    // remote side, but it's hard to tell if that will be the case at the
    // point when this function is called.)
    //
    // We will also need the whole row if there are any row triggers, so
    // that the executor will have the "old" row to pass to the trigger.
    // Alas, this misses system columns.
    if (commandType === CMD_UPDATE || target_relation.trigdesc !== null && (target_relation.trigdesc.trig_delete_after_row || target_relation.trigdesc.trig_delete_before_row)) {
      var_ = makeVar(rtindex | 0, InvalidAttrNumber, RECORDOID, -1, InvalidOid, 0);
      add_row_identity_var(root, var_, rtindex, $("wholerow"));
    }
  }
}

/**
 * distribute_row_identity_vars
 *
 * After we have finished identifying all the row identity columns
 * needed by an inherited UPDATE/DELETE/MERGE query, make sure that
 * these columns will be generated by all the target relations.
 *
 * This is more or less like what build_base_rel_tlists() does,
 * except that it would not understand what to do with ROWID_VAR Vars.
 * Since that function runs before inheritance relations are expanded,
 * it will never see any such Vars anyway.
 */
export function distribute_row_identity_vars(root: PlannerInfo): void {
  const parse: Query = root.parse;
  const result_relation: number = parse.resultRelation;
  let target_rte: RangeTblEntry = null;
  let target_rel: RelOptInfo = null;
  let lc: ListCell = null;
  // There's nothing to do if this isn't an inherited UPDATE/DELETE/MERGE.
  if (parse.commandType !== CMD_UPDATE && parse.commandType !== CMD_DELETE && parse.commandType !== CMD_MERGE) {
    return;
  }
  target_rte = list_nth(parse.rtable, result_relation - 1);
  if (!target_rte.inh) {
    return;
  }
  // Ordinarily, we expect that leaf result relation(s) will have added some
  // ROWID_VAR Vars to the query.  However, it's possible that constraint
  // exclusion suppressed every leaf relation.  The executor will get upset
  // if the plan has no row identity columns at all, even though it will
  // certainly process no rows.  Handle this edge case by re-opening the top
  // result relation and adding the row identity columns it would have used,
  // as preprocess_targetlist() would have done if it weren't marked "inh".
  // Then re-run build_base_rel_tlists() to ensure that the added columns
  // get propagated to the relation's reltarget.  (This is a bit ugly, but
  // it seems better to confine the ugliness and extra cycles to this
  // unusual corner case.)
  if (root.row_identity_vars === null) {
    let target_relation: RelationData = null;
    target_relation = table_open(target_rte.relid, NoLock);
    add_row_identity_columns(root, result_relation >>> 0, target_rte, target_relation);
    table_close(target_relation, NoLock);
    build_base_rel_tlists(root, root.processed_tlist);
    // There are no ROWID_VAR Vars in this case, so we're done.
    return;
  }
  // Dig through the processed_tlist to find the ROWID_VAR reference Vars,
  // and forcibly copy them into the reltarget list of the topmost target
  // relation.  That's sufficient because they'll be copied to the
  // individual leaf target rels (with appropriate translation) later,
  // during appendrel expansion --- see set_append_rel_size().
  target_rel = find_base_rel(root, result_relation);
  for (let lc__state = { l: root.processed_tlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const tle: TargetEntry = lc.ptr_value;
    const var_: Var = tle.expr as any as Var;
    if (var_ !== null && (var_ as any as Node).type === T_Var && var_.varno === ROWID_VAR) {
      target_rel.reltarget.exprs = lappend(target_rel.reltarget.exprs, copyObjectImpl(var_));
      // reltarget cost and width will be computed later
    }
  }
}
