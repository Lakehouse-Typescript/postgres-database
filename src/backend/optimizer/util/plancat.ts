// plancat.c
//    routines for accessing the system catalogs
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/optimizer/util/plancat.c
import { index_can_return, index_close, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { RecoveryInProgress } from '../../access/transam/xlog.ts';
import { IsSystemRelation } from '../../catalog/catalog.ts';
import { SystemAttributeDefinition } from '../../catalog/heap.ts';
import { IsIndexCompatibleAsArbiter } from '../../catalog/index.ts';
import { errdetail_relkind_not_supported } from '../../catalog/pg_class.ts';
import { GetFdwRoutineForRelation, GetForeignServerIdByRelId } from '../../foreign/foreign.ts';
import { bms_add_member, bms_copy, bms_equal, bms_free, bms_overlap } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_oid, lcons, list_concat, list_difference, list_free, list_make1_impl, list_member } from '../../nodes/list.ts';
import { makeTargetEntry, makeVar, makeVarFromTargetEntry, make_ands_explicit, make_ands_implicit } from '../../nodes/makefuncs.ts';
import { fix_opfuncids } from '../../nodes/nodeFuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { clamp_width_est, cpu_operator_cost } from '../path/costsize.ts';
import { expression_planner } from '../plan/planner.ts';
import { canonicalize_qual } from '../prep/prepqual.ts';
import { contain_mutable_functions, eval_const_expressions } from './clauses.ts';
import { predicate_implied_by, predicate_refuted_by } from './predtest.ts';
import { pull_varattnos } from './var.ts';
import { expandRTE } from '../../parser/parse_relation.ts';
import { CreatePartitionDirectory, PartitionDirectoryLookup } from '../../partitioning/partdesc.ts';
import { expand_generated_columns_in_expr } from '../../rewrite/rewriteHandler.ts';
import { ChangeVarNodes } from '../../rewrite/rewriteManip.ts';
import { statext_is_kind_built } from '../../statistics/extended_stats.ts';
import { RelationGetNumberOfBlocksInFork } from '../../storage/buffer/bufmgr.ts';
import { restrict_nonsystem_relation_kind } from '../../tcop/postgres.ts';
import { text_to_cstring } from '../../utils/adt/varlena.ts';
import { get_attavgwidth, get_constraint_index, get_func_support, get_opclass_family, get_opclass_input_type, get_opfamily_member_for_cmptype, get_oprjoin, get_oprrest, get_ordering_op_properties, get_typavgwidth } from '../../utils/cache/lsyscache.ts';
import { RelationGetPartitionKey, RelationGetPartitionQual } from '../../utils/cache/partcache.ts';
import { RelationGetFKeyList, RelationGetIndexAttOptions, RelationGetIndexExpressions, RelationGetIndexList, RelationGetIndexPredicate, RelationGetStatExtList } from '../../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SysCacheGetAttr } from '../../utils/cache/syscache.ts';
import { errcode, errmsg } from '../../utils/error/elog.ts';
import { OidFunctionCall1Coll, OidFunctionCall4Coll, OidFunctionCall5Coll, fmgr_info_copy } from '../../utils/fmgr/fmgr.ts';
import { IgnoreSystemIndexes } from '../../utils/init/miscinit.ts';
import { CurrentMemoryContext } from '../../utils/mmgr/mcxt.ts';
import { TransactionXmin } from '../../utils/time/snapmgr.ts';
import { InvalidAttrNumber } from '../../../include/access/attnum.ts';
import { COMPARE_LT } from '../../../include/access/cmptype.ts';
import { GETSTRUCT, HeapTupleHeaderGetXmin } from '../../../include/access/htup_details.inline.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { table_relation_estimate_size } from '../../../include/access/tableam.inline.ts';
import { TransactionIdPrecedes } from '../../../include/access/transam.inline.ts';
import { ATTNULLABLE_VALID, AttrDefault, ConstrCheck } from '../../../include/access/tupdesc.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { BTREE_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { INDOPTION_DESC, INDOPTION_NULLS_FIRST } from '../../../include/catalog/pg_index_d.ts';
import { FormData_pg_proc } from '../../../include/catalog/pg_proc.ts';
import { FormData_pg_statistic_ext } from '../../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxexprs, STATS_EXT_DEPENDENCIES, STATS_EXT_EXPRESSIONS, STATS_EXT_MCV, STATS_EXT_NDISTINCT } from '../../../include/catalog/pg_statistic_ext_d.ts';
import { FormData_pg_statistic_ext_data } from '../../../include/catalog/pg_statistic_ext_data.ts';
import { PROCOID, STATEXTDATASTXOID, STATEXTOID } from '../../../include/catalog/syscache_ids.ts';
import { MAIN_FORKNUM } from '../../../include/common/relpath.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_UPDATE, ONCONFLICT_SELECT, ONCONFLICT_UPDATE, T_Const, T_ForeignKeyOptInfo, T_IndexOptInfo, T_List, T_NullTest, T_StatisticExtInfo, T_SupportRequestCost, T_SupportRequestRows, T_SupportRequestSelectivity, T_Var } from '../../../include/nodes/nodes.ts';
import { RTE_CTE, RTE_FUNCTION, RTE_NAMEDTUPLESTORE, RTE_RELATION, RTE_RESULT, RTE_SUBQUERY, RTE_TABLEFUNC, RTE_VALUES } from '../../../include/nodes/parsenodes.ts';
import { AMFLAG_HAS_TID_RANGE, ForeignKeyOptInfo, IndexOptInfo, PartitionSchemeData, RELOPT_BASEREL, RELOPT_OTHER_MEMBER_REL, StatisticExtInfo } from '../../../include/nodes/pathnodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_head, list_length, list_make_ptr_cell, list_nth, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { IS_NOT_NULL, NullTest, VAR_RETURNING_DEFAULT } from '../../../include/nodes/primnodes.ts';
import { SupportRequestCost, SupportRequestRows, SupportRequestSelectivity } from '../../../include/nodes/supportnodes.ts';
import { CONSTRAINT_EXCLUSION_OFF, CONSTRAINT_EXCLUSION_ON, CONSTRAINT_EXCLUSION_PARTITION } from '../../../include/optimizer/cost.ts';
import { BLCKSZ } from '../../../include/pg_config.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { SizeOfPageHeaderData } from '../../../include/storage/bufpage.ts';
import { ItemIdData } from '../../../include/storage/itemid.ts';
import { NoLock } from '../../../include/storage/lockdefs.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { StdRdOptions } from '../../../include/utils/rel.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocObjs, compareAs, copyAs, copyNumbers, elemAt, fillAs, intPtr, makeNode, newArray, numbers, scalarBox, subArr, toInt16, toInt8, typed } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, DatumGetFloat8, DatumGetPointer, Int16GetDatum, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { rint } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import type { IndexAmRoutine } from '../../../include/access/amapi.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { CompareType } from '../../../include/access/cmptype.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { CompactAttribute, TupleConstr, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { Index, RegProcedure } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { CmdType, JoinType, Node, Selectivity } from '../../../include/nodes/nodes.ts';
import type { Query, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import type { PlannerInfo, QualCost, RelOptInfo, RestrictInfo, SpecialJoinInfo } from '../../../include/nodes/pathnodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Const, Expr, InferenceElem, OnConflictExpr, TargetEntry, Var } from '../../../include/nodes/primnodes.ts';
import type { PartitionDescData } from '../../../include/partitioning/partdesc.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { BlockNumber } from '../../../include/storage/block.ts';
import type { LOCKMODE } from '../../../include/storage/lockdefs.ts';
import type { PartitionKeyData } from '../../../include/utils/partcache.ts';
import type { ForeignKeyCacheInfo, RelationData } from '../../../include/utils/rel.ts';
import type { TriggerDesc } from '../../../include/utils/reltrigger.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export class NotnullHashEntry extends Struct {
  /** OID of the relation */
  relid: Oid = 0;
  /** attnums of NOT NULL columns */
  notnullattnums: Bitmapset = null;
  $copy(s: any): void { this.relid = s.relid; this.notnullattnums = s.notnullattnums; }
  $clear(): void { this.relid = 0; this.notnullattnums = null; }
  static at(p: NotnullHashEntry, i: number): NotnullHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["relid", 0, "u32", 0], ["notnullattnums", 8, "ptr", 0]];
}

/** For error reports. */
const $c = 'plancat.c';

// GUC parameter
export let constraint_exclusion: number = CONSTRAINT_EXCLUSION_PARTITION;
export function set_constraint_exclusion(v: number): number { return (constraint_exclusion = v); }

// OID of the relation

// attnums of NOT NULL columns

/**
 * get_relation_info -
 *   Retrieves catalog information for a given relation.
 *
 * Given the Oid of the relation, return the following info into fields
 * of the RelOptInfo struct:
 *
 * min_attr  lowest valid AttrNumber
 * max_attr  highest valid AttrNumber
 * indexlist  list of IndexOptInfos for relation's indexes
 * statlist  list of StatisticExtInfo for relation's statistic objects
 * serverid  if it's a foreign table, the server OID
 * fdwroutine  if it's a foreign table, the FDW function pointers
 * pages    number of pages
 * tuples    number of tuples
 * rel_parallel_workers user-defined number of parallel workers
 *
 * Also, add information about the relation's foreign keys to root->fkey_list.
 *
 * Also, initialize the attr_needed[] and attr_widths[] arrays.  In most
 * cases these are left as zeroes, but sometimes we need to compute attr
 * widths here, and we may as well cache the results for costsize.c.
 *
 * If inhparent is true, all we need to do is set up the attr arrays:
 * the RelOptInfo actually represents the appendrel formed by an inheritance
 * tree, and so the parent rel's physical size and index information isn't
 * important for it, however, for partitioned tables, we do populate the
 * indexlist as the planner uses unique indexes as unique proofs for certain
 * optimizations.
 */
export function get_relation_info(root: PlannerInfo, relationObjectId: Oid, inhparent: boolean, rel: RelOptInfo): void {
  const varno: Index = rel.relid;
  let relation: RelationData = null;
  let hasindex: boolean = false;
  let indexinfos: List = null;
  // We need not lock the relation since it was already locked, either by
  // the rewriter or when expand_inherited_rtentry() added it to the query's
  // rangetable.
  relation = table_open(relationObjectId, NoLock);
  // Relations without a table AM can be used in a query only if they are of
  // special-cased relkinds.  This check prevents us from crashing later if,
  // for example, a view's ON SELECT rule has gone missing.  Note that
  // table_open() already rejected indexes and composite types; spell the
  // error the same way it does.
  if (relation.rd_tableam === null) {
    if (!(relation.rd_rel.relkind === RELKIND_FOREIGN_TABLE || relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE)) {
      throw ereport(21, $c, 148, 'get_relation_info')(errcode(151027844), errmsg("cannot open relation \"%s\"", relation.rd_rel.relname.data), errdetail_relkind_not_supported(relation.rd_rel.relkind));
    }
  }
  // Temporary and unlogged relations are inaccessible during recovery.
  if (relation.rd_rel.relpersistence !== 112 /* 'p' */ && RecoveryInProgress()) {
    throw ereport(21, $c, 157, 'get_relation_info')(errcode(1088), errmsg("cannot access temporary or unlogged relations during recovery"));
  }
  rel.min_attr = FirstLowInvalidHeapAttributeNumber + 1;
  rel.max_attr = relation.rd_rel.relnatts;
  rel.reltablespace = relation.rd_rel.reltablespace;
  rel.attr_needed = newArray(rel.max_attr - rel.min_attr + 1, null);
  rel.attr_widths = numbers(Int32Array, rel.max_attr - rel.min_attr + 1);
  // Record which columns are defined as NOT NULL.  We leave this
  // unpopulated for non-partitioned inheritance parent relations as it's
  // ambiguous as to what it means.  Some child tables may have a NOT NULL
  // constraint for a column while others may not.  We could work harder and
  // build a unioned set of all child relations notnullattnums, but there's
  // currently no need.  The RelOptInfo corresponding to the !inh
  // RangeTblEntry does get populated.
  if (!inhparent || relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    rel.notnullattnums = find_relation_notnullatts(root, relationObjectId);
  }
  // Estimate relation size --- unless it's an inheritance parent, in which
  // case the size we want is not the rel's own size but the size of its
  // inheritance tree.  That will be computed in set_append_rel_size().
  if (!inhparent) {
    estimate_rel_size(relation, subArr(rel.attr_widths, -rel.min_attr), rel.pages$, rel.tuples$, rel.allvisfrac$);
  }
  // Retrieve the parallel_workers reloption, or -1 if not set.
  rel.rel_parallel_workers = relation.rd_options ? StdRdOptions.of(relation.rd_options).parallel_workers : -1;
  // Make list of indexes.  Ignore indexes on system catalogs if told to.
  // Don't bother with indexes from traditional inheritance parents.  For
  // partitioned tables, we need a list of at least unique indexes as these
  // serve as unique proofs for certain planner optimizations.  However,
  // let's not discriminate here and just record all partitioned indexes
  // whether they're unique indexes or not.
  if (inhparent && relation.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE || IgnoreSystemIndexes && IsSystemRelation(relation)) {
    hasindex = false;
  } else {
    hasindex = relation.rd_rel.relhasindex;
  }
  if (hasindex) {
    let indexoidlist: List = null;
    let lmode: LOCKMODE = 0;
    let l: ListCell = null;
    indexoidlist = RelationGetIndexList(relation);
    // For each index, we get the same type of lock that the executor will
    // need, and do not release it.  This saves a couple of trips to the
    // shared lock manager while not creating any real loss of
    // concurrency, because no schema changes could be happening on the
    // index while we hold lock on the parent rel, and no lock type used
    // for queries blocks any other kind of index operation.
    lmode = root.simple_rte_array[varno].rellockmode;
    for (let l__state = { l: indexoidlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const indexoid: Oid = l.oid_value;
      let indexRelation: RelationData = null;
      let index: FormData_pg_index = null;
      let amroutine: IndexAmRoutine = null;
      let info: IndexOptInfo = null;
      let ncolumns: number = 0;
      let nkeycolumns: number = 0;
      let i: number = 0;
      // Extract info from the relation descriptor for the index.
      indexRelation = index_open(indexoid, lmode);
      index = indexRelation.rd_index;
      // Ignore invalid indexes, since they can't safely be used for
      // queries.  Note that this is OK because the data structure we
      // are constructing is only used by the planner --- the executor
      // still needs to insert into "invalid" indexes, if they're marked
      // indisready.
      if (!index.indisvalid) {
        index_close(indexRelation, NoLock);
        continue;
      }
      // If the index is valid, but cannot yet be used, ignore it; but
      // mark the plan we are generating as transient. See
      // src/backend/access/heap/README.HOT for discussion.
      if (index.indcheckxmin && !TransactionIdPrecedes(HeapTupleHeaderGetXmin(indexRelation.rd_indextuple.t_data), TransactionXmin)) {
        root.glob.transientPlan = true;
        index_close(indexRelation, NoLock);
        continue;
      }
      info = makeNode(IndexOptInfo, T_IndexOptInfo);
      info.indexoid = index.indexrelid;
      info.reltablespace = indexRelation.rd_rel.reltablespace;
      info.rel = rel;
      info.ncolumns = ncolumns = index.indnatts;
      info.nkeycolumns = nkeycolumns = index.indnkeyatts;
      info.indexkeys = numbers(Int32Array, ncolumns);
      info.indexcollations = numbers(Uint32Array, nkeycolumns);
      info.opfamily = numbers(Uint32Array, nkeycolumns);
      info.opcintype = numbers(Uint32Array, nkeycolumns);
      info.canreturn = newArray(ncolumns, false);
      for (i = 0; i < ncolumns; i++) {
        info.indexkeys[i] = index.indkey.values$at(i);
        info.canreturn[i] = index_can_return(indexRelation, i + 1);
      }
      for (i = 0; i < nkeycolumns; i++) {
        info.opfamily[i] = indexRelation.rd_opfamily[i];
        info.opcintype[i] = indexRelation.rd_opcintype[i];
        info.indexcollations[i] = indexRelation.rd_indcollation[i];
      }
      info.relam = indexRelation.rd_rel.relam;
      // We don't have an AM for partitioned indexes, so we'll just
      // NULLify the AM related fields for those.
      if (indexRelation.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
        // We copy just the fields we need, not all of rd_indam
        amroutine = indexRelation.rd_indam;
        info.amcanorderbyop = amroutine.amcanorderbyop;
        info.amoptionalkey = amroutine.amoptionalkey;
        info.amsearcharray = amroutine.amsearcharray;
        info.amsearchnulls = amroutine.amsearchnulls;
        info.amcanparallel = amroutine.amcanparallel;
        info.amhasgettuple = amroutine.amgettuple !== null;
        info.amhasgetbitmap = amroutine.amgetbitmap !== null && relation.rd_tableam.scan_bitmap_next_tuple !== null;
        info.amcanmarkpos = amroutine.ammarkpos !== null && amroutine.amrestrpos !== null;
        info.amcostestimate = amroutine.amcostestimate;
        // Fetch index opclass options
        info.opclassoptions = RelationGetIndexAttOptions(indexRelation, true);
        // Fetch the ordering information for the index, if any.
        if (info.relam === BTREE_AM_OID) {
          // If it's a btree index, we can use its opfamily OIDs
          // directly as the sort ordering opfamily OIDs.
          info.sortopfamily = info.opfamily;
          info.reverse_sort = newArray(nkeycolumns, false);
          info.nulls_first = newArray(nkeycolumns, false);
          for (i = 0; i < nkeycolumns; i++) {
            const opt: number = indexRelation.rd_indoption[i];
            info.reverse_sort[i] = (opt & INDOPTION_DESC) !== 0;
            info.nulls_first[i] = (opt & INDOPTION_NULLS_FIRST) !== 0;
          }
        } else if (amroutine.amcanorder) {
          // Otherwise, identify the corresponding btree opfamilies
          // by trying to map this index's "<" operators into btree.
          // Since "<" uniquely defines the behavior of a sort
          // order, this is a sufficient test.
          //
          // XXX This method is rather slow and complicated.  It'd
          // be better to have a way to explicitly declare the
          // corresponding btree opfamily for each opfamily of the
          // other index type.
          info.sortopfamily = numbers(Uint32Array, nkeycolumns);
          info.reverse_sort = newArray(nkeycolumns, false);
          info.nulls_first = newArray(nkeycolumns, false);
          for (i = 0; i < nkeycolumns; i++) {
            const opt: number = indexRelation.rd_indoption[i];
            let ltopr: Oid = 0;
            const opfamily = [0];
            const opcintype = [0];
            const cmptype = [0];
            info.reverse_sort[i] = (opt & INDOPTION_DESC) !== 0;
            info.nulls_first[i] = (opt & INDOPTION_NULLS_FIRST) !== 0;
            ltopr = get_opfamily_member_for_cmptype(info.opfamily[i], info.opcintype[i], info.opcintype[i], COMPARE_LT);
            if (ltopr !== 0 && get_ordering_op_properties(ltopr, opfamily, opcintype, cmptype) && opcintype[0] === info.opcintype[i] && cmptype[0] === COMPARE_LT) {
              // Successful mapping
              info.sortopfamily[i] = opfamily[0];
            } else {
              // Fail ... quietly treat index as unordered
              info.sortopfamily = null;
              info.reverse_sort = null;
              info.nulls_first = null;
              break;
            }
          }
        } else {
          info.sortopfamily = null;
          info.reverse_sort = null;
          info.nulls_first = null;
        }
      } else {
        info.amcanorderbyop = false;
        info.amoptionalkey = false;
        info.amsearcharray = false;
        info.amsearchnulls = false;
        info.amcanparallel = false;
        info.amhasgettuple = false;
        info.amhasgetbitmap = false;
        info.amcanmarkpos = false;
        info.amcostestimate = null;
        info.sortopfamily = null;
        info.reverse_sort = null;
        info.nulls_first = null;
      }
      // Fetch the index expressions and predicate, if any.  We must
      // modify the copies we obtain from the relcache to have the
      // correct varno for the parent relation, so that they match up
      // correctly against qual clauses.
      //
      // After fixing the varnos, we need to run the index expressions
      // and predicate through const-simplification again, using a valid
      // "root".  This ensures that NullTest quals for Vars can be
      // properly reduced.
      info.indexprs = RelationGetIndexExpressions(indexRelation);
      info.indpred = RelationGetIndexPredicate(indexRelation);
      if (info.indexprs) {
        if (varno !== 1) {
          ChangeVarNodes(info.indexprs as any as Node, 1, varno | 0, 0);
        }
        info.indexprs = eval_const_expressions(root, info.indexprs as any as Node) as any as List;
      }
      if (info.indpred) {
        if (varno !== 1) {
          ChangeVarNodes(info.indpred as any as Node, 1, varno | 0, 0);
        }
        info.indpred = eval_const_expressions(root, make_ands_explicit(info.indpred) as any as Node) as any as List;
        info.indpred = make_ands_implicit(info.indpred as any as Expr);
      }
      // Build targetlist using the completed indexprs data
      info.indextlist = build_index_tlist(root, info, relation);
      info.indrestrictinfo = null; // set later, in indxpath.c
      info.predOK = false; // set later, in indxpath.c
      info.unique = index.indisunique;
      info.nullsnotdistinct = index.indnullsnotdistinct;
      info.immediate = index.indimmediate;
      info.hypothetical = false;
      // Estimate the index size.  If it's not a partial index, we lock
      // the number-of-tuples estimate to equal the parent table; if it
      // is partial then we have to use the same methods as we would for
      // a table, except we can be sure that the index is not larger
      // than the table.  We must ignore partitioned indexes here as
      // there are not physical indexes.
      if (indexRelation.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
        if (info.indpred === null) {
          info.pages = RelationGetNumberOfBlocksInFork(indexRelation, MAIN_FORKNUM);
          info.tuples = rel.tuples;
        } else {
          const allvisfrac = [0]; // dummy
          estimate_rel_size(indexRelation, null, info.pages$, info.tuples$, allvisfrac);
          if (info.tuples > rel.tuples) {
            info.tuples = rel.tuples;
          }
        }
        // Get tree height while we have the index open
        if (amroutine.amgettreeheight) {
          info.tree_height = amroutine.amgettreeheight(indexRelation);
        } else {
          // For other index types, just set it to "unknown" for now
          info.tree_height = -1;
        }
      } else {
        // Zero these out for partitioned indexes
        info.pages = 0;
        info.tuples = 0;
        info.tree_height = -1;
      }
      index_close(indexRelation, NoLock);
      // We've historically used lcons() here.  It'd make more sense to
      // use lappend(), but that causes the planner to change behavior
      // in cases where two indexes seem equally attractive.  For now,
      // stick with lcons() --- few tables should have so many indexes
      // that the O(N^2) behavior of lcons() is really a problem.
      indexinfos = lcons(info, indexinfos);
    }
    list_free(indexoidlist);
  }
  rel.indexlist = indexinfos;
  rel.statlist = get_relation_statistics(root, rel, relation);
  // Grab foreign-table info using the relcache, while we have it
  if (relation.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    // Check if the access to foreign tables is restricted
    if ((restrict_nonsystem_relation_kind & 0x2) !== 0) {
      // there must not be built-in foreign tables
      throw ereport(21, $c, 541, 'get_relation_info')(errcode(325), errmsg("access to non-system foreign table is restricted"));
    }
    rel.serverid = GetForeignServerIdByRelId(relation.rd_id);
    rel.fdwroutine = GetFdwRoutineForRelation(relation, true);
  } else {
    rel.serverid = InvalidOid;
    rel.fdwroutine = null;
  }
  // Collect info about relation's foreign keys, if relevant
  get_relation_foreign_keys(root, rel, relation, inhparent);
  // Collect info about functions implemented by the rel's table AM.
  if (relation.rd_tableam !== null && relation.rd_tableam.scan_set_tidrange !== null && relation.rd_tableam.scan_getnextslot_tidrange !== null) {
    rel.amflags = (rel.amflags | AMFLAG_HAS_TID_RANGE) >>> 0;
  }
  // Collect info about relation's partitioning scheme, if any. Only
  // inheritance parents may be partitioned.
  if (inhparent && relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    set_relation_partition_info(root, rel, relation);
  }
  table_close(relation, NoLock);
}

/**
 * get_relation_foreign_keys -
 *   Retrieves foreign key information for a given relation.
 *
 * ForeignKeyOptInfos for relevant foreign keys are created and added to
 * root->fkey_list.  We do this now while we have the relcache entry open.
 * We could sometimes avoid making useless ForeignKeyOptInfos if we waited
 * until all RelOptInfos have been built, but the cost of re-opening the
 * relcache entries would probably exceed any savings.
 */
export function get_relation_foreign_keys(root: PlannerInfo, rel: RelOptInfo, relation: RelationData, inhparent: boolean): void {
  const rtable: List = root.parse.rtable;
  let cachedfkeys: List = null;
  let lc: ListCell = null;
  // If it's not a baserel, we don't care about its FKs.  Also, if the query
  // references only a single relation, we can skip the lookup since no FKs
  // could satisfy the requirements below.
  if (rel.reloptkind !== RELOPT_BASEREL || list_length(rtable) < 2) {
    return;
  }
  // If it's the parent of an inheritance tree, ignore its FKs.  We could
  // make useful FK-based deductions if we found that all members of the
  // inheritance tree have equivalent FK constraints, but detecting that
  // would require code that hasn't been written.
  if (inhparent) {
    return;
  }
  // Extract data about relation's FKs from the relcache.  Note that this
  // list belongs to the relcache and might disappear in a cache flush, so
  // we must not do any further catalog access within this function.
  cachedfkeys = RelationGetFKeyList(relation);
  // Figure out which FKs are of interest for this query, and create
  // ForeignKeyOptInfos for them.  We want only FKs that reference some
  // other RTE of the current query.  In queries containing self-joins,
  // there might be more than one other RTE for a referenced table, and we
  // should make a ForeignKeyOptInfo for each occurrence.
  //
  // Ideally, we would ignore RTEs that correspond to non-baserels, but it's
  // too hard to identify those here, so we might end up making some useless
  // ForeignKeyOptInfos.  If so, match_foreign_keys_to_quals() will remove
  // them again.
  for (let lc__state = { l: cachedfkeys, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cachedfk: ForeignKeyCacheInfo = lc.ptr_value;
    let rti: Index = 0;
    let lc2: ListCell = null;
    // conrelid should always be that of the table we're considering
    // skip constraints currently not enforced
    if (!cachedfk.conenforced) {
      continue;
    }
    // Scan to find other RTEs matching confrelid
    rti = 0;
    for (let lc2__state = { l: rtable, i: 0 } as ForEachState; lc2__state.l !== null && lc2__state.i < lc2__state.l.length ? (lc2 = ListCell.at(lc2__state.l.elements, lc2__state.i), 1) : (lc2 = null, 0); lc2__state.i++) {
      const rte: RangeTblEntry = lc2.ptr_value;
      let info: ForeignKeyOptInfo = null;
      rti = (rti + 1) >>> 0;
      // Ignore if not the correct table
      if (rte.rtekind !== RTE_RELATION || rte.relid !== cachedfk.confrelid) {
        continue;
      }
      // Ignore if it's an inheritance parent; doesn't really match
      if (rte.inh) {
        continue;
      }
      // Ignore self-referential FKs; we only care about joins
      if (rti === rel.relid) {
        continue;
      }
      // OK, let's make an entry
      info = makeNode(ForeignKeyOptInfo, T_ForeignKeyOptInfo);
      info.con_relid = rel.relid;
      info.ref_relid = rti;
      info.nkeys = cachedfk.nkeys;
      copyNumbers(info.conkey, 0, cachedfk.conkey, 0, "i16", 64);
      copyNumbers(info.confkey, 0, cachedfk.confkey, 0, "i16", 64);
      copyNumbers(info.conpfeqop, 0, cachedfk.conpfeqop, 0, "u32", 128);
      // zero out fields to be filled by match_foreign_keys_to_quals
      info.nmatched_ec = 0;
      info.nconst_ec = 0;
      info.nmatched_rcols = 0;
      info.nmatched_ri = 0;
      fillAs(info.eclass, "ptr", 0, 256);
      fillAs(info.fk_eclass_member, "ptr", 0, 256);
      fillAs(info.rinfos, "ptr", 0, 256);
      root.fkey_list = lappend(root.fkey_list, info);
    }
  }
}

/**
 * get_relation_notnullatts -
 *   Retrieves column not-null constraint information for a given relation.
 *
 * We do this while we have the relcache entry open, and store the column
 * not-null constraint information in a hash table based on the relation OID.
 */
export function get_relation_notnullatts(root: PlannerInfo, relation: RelationData): void {
  const relid = scalarBox("u32", relation.rd_id);
  let hentry: NotnullHashEntry = null;
  const found = [false];
  let notnullattnums: Bitmapset = null;
  // bail out if the relation has no not-null constraints
  if (relation.rd_att.constr === null || !relation.rd_att.constr.has_not_null) {
    return;
  }
  // create the hash table if it hasn't been created yet
  if (root.glob.rel_notnullatts_hash === null) {
    let hashtab: HTAB = null;
    const hash_ctl = new HASHCTL();
    hash_ctl.keysize = 4;
    hash_ctl.entrysize = NotnullHashEntry.$size, hash_ctl.$entry = NotnullHashEntry;
    hash_ctl.hcxt = CurrentMemoryContext;
    hashtab = hash_create($("Relation NOT NULL attnums"), 64n, hash_ctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
    // arbitrary initial size
    root.glob.rel_notnullatts_hash = hashtab;
  }
  // Create a hash entry for this relation OID, if we don't have one
  // already.
  hentry = hash_search(root.glob.rel_notnullatts_hash, typed(relid, "u32"), HASH_ENTER, found);
  // bail out if a hash entry already exists for this relation OID
  if (found[0]) {
    return;
  }
  // collect the column not-null constraint information for this relation
  for (let i: number = 0; i < relation.rd_att.natts; i++) {
    const attr: CompactAttribute = TupleDescCompactAttr(relation.rd_att, i);
    if (attr.attnullability === ATTNULLABLE_VALID) {
      notnullattnums = bms_add_member(notnullattnums, i + 1);
      // Per RemoveAttributeById(), dropped columns will have their
      // attnotnull unset, so we needn't check for dropped columns in
      // the above condition.
    }
  }
  // ... and initialize the new hash entry
  hentry.notnullattnums = notnullattnums;
}

/**
 * find_relation_notnullatts -
 *   Searches the hash table and returns the column not-null constraint
 *   information for a given relation.
 */
export function find_relation_notnullatts(root: PlannerInfo, relid_in: Oid): Bitmapset {
  const relid = scalarBox("u32", relid_in);
  let hentry: NotnullHashEntry = null;
  const found = [false];
  if (root.glob.rel_notnullatts_hash === null) {
    return null;
  }
  hentry = hash_search(root.glob.rel_notnullatts_hash, typed(relid, "u32"), HASH_FIND, found);
  if (!found[0]) {
    return null;
  }
  return hentry.notnullattnums;
}

/**
 * infer_arbiter_indexes -
 *   Determine the unique indexes used to arbitrate speculative insertion.
 *
 * Uses user-supplied inference clause expressions and predicate to match a
 * unique index from those defined and ready on the heap relation (target).
 * An exact match is required on columns/expressions (although they can appear
 * in any order).  However, the predicate given by the user need only restrict
 * insertion to a subset of some part of the table covered by some particular
 * unique index (in particular, a partial unique index) in order to be
 * inferred.
 *
 * The implementation does not consider which B-Tree operator class any
 * particular available unique index attribute uses, unless one was specified
 * in the inference specification. The same is true of collations.  In
 * particular, there is no system dependency on the default operator class for
 * the purposes of inference.  If no opclass (or collation) is specified, then
 * all matching indexes (that may or may not match the default in terms of
 * each attribute opclass/collation) are used for inference.
 *
 * If a named constraint was specified, none of that matching happens: the
 * constraint's index is used, along with any index that is an exact
 * structural equivalent of it.  Such equivalents exist transiently while
 * REINDEX CONCURRENTLY processes the constraint's index, and they must all
 * arbitrate together so that every concurrent session resolves conflicts
 * against the same set of indexes.
 */
export function infer_arbiter_indexes(root: PlannerInfo): List {
  const onconflict: OnConflictExpr = root.parse.onConflict;
  // Iteration state
  let varno: Index = 0;
  let rte: RangeTblEntry = null;
  let relation: RelationData = null;
  let indexRelFromConstraint: RelationData = null;
  let indexOidFromConstraint: Oid = InvalidOid;
  let indexList: List = null;
  let indexRelList: List = null;
  // Normalized inference attributes and inference expressions:
  let inferAttrs: Bitmapset = null;
  let inferElems: List = null;
  // Results
  let results: List = null;
  let foundValid: boolean = false;
  // Quickly return NIL for ON CONFLICT DO NOTHING without an inference
  // specification or named constraint.  ON CONFLICT DO SELECT/UPDATE
  // statements must always provide one or the other (but parser ought to
  // have caught that already).
  if (onconflict.arbiterElems === null && onconflict.constraint === InvalidOid) {
    return null;
  }
  // We need not lock the relation since it was already locked, either by
  // the rewriter or when expand_inherited_rtentry() added it to the query's
  // rangetable.
  varno = root.parse.resultRelation >>> 0;
  rte = list_nth(root.parse.rtable, (varno - 1) >>> 0 | 0);
  relation = table_open(rte.relid, NoLock);
  // Build normalized/BMS representation of plain indexed attributes, as
  // well as a separate list of expression items.  This simplifies matching
  // the cataloged definition of indexes.
  {
    let elem: InferenceElem = null;
    let elem__outerloop: InferenceElem = intPtr(1);
    for (; elem__outerloop; elem__outerloop = null) {
      for (let elem__state = { l: onconflict.arbiterElems, i: 0 } as ForEachState; elem__state.l !== null && elem__state.i < elem__state.l.length && (elem = ListCell.at(elem__state.l.elements, elem__state.i).ptr_value, true); elem__state.i++) {
        let var_: Var = null;
        let attno: number = 0;
        // we cannot also have a constraint name, per grammar
        if (elem.expr.type !== T_Var) {
          // If not a plain Var, just shove it in inferElems for now
          inferElems = lappend(inferElems, elem.expr);
          continue;
        }
        var_ = elem.expr as any as Var;
        attno = var_.varattno;
        if (attno === 0) {
          throw ereport(21, $c, 875, 'infer_arbiter_indexes')(errcode(1088), errmsg("whole row unique index inference specifications are not supported"));
        }
        inferAttrs = bms_add_member(inferAttrs, attno - FirstLowInvalidHeapAttributeNumber);
      }
    }
  }
  // Next, open all the indexes.  We need this list for two things: first,
  // if an ON CONSTRAINT clause was given, and that constraint's index is
  // undergoing REINDEX CONCURRENTLY, then we need to consider all matches
  // for that index.  Second, if an attribute list was specified in the ON
  // CONFLICT clause, we use the list to find the indexes whose attributes
  // match that list.
  indexList = RelationGetIndexList(relation);
  {
    let indexoid: Oid = 0;
    let indexoid__outerloop: Oid = 1;
    for (; indexoid__outerloop; indexoid__outerloop = 0) {
      for (let indexoid__state = { l: indexList, i: 0 } as ForEachState; indexoid__state.l !== null && indexoid__state.i < indexoid__state.l.length && (indexoid = ListCell.at(indexoid__state.l.elements, indexoid__state.i).oid_value, true); indexoid__state.i++) {
        let idxRel: RelationData = null;
        // obtain the same lock type that the executor will ultimately use
        idxRel = index_open(indexoid, rte.rellockmode);
        indexRelList = lappend(indexRelList, idxRel);
      }
    }
  }
  // If a constraint was named in the command, look up its index.  We don't
  // return it immediately because we need some additional sanity checks,
  // and also because we need to include other indexes as arbiters to
  // account for REINDEX CONCURRENTLY processing it.
  if (onconflict.constraint !== InvalidOid) {
    // we cannot also have an explicit list of elements, per grammar
    indexOidFromConstraint = get_constraint_index(onconflict.constraint);
    if (indexOidFromConstraint === InvalidOid) {
      throw ereport(21, $c, 914, 'infer_arbiter_indexes')(errcode(151027844), errmsg("constraint in ON CONFLICT clause has no associated index"));
    }
    // Find that index in the list, so that candidate indexes can be
    // compared against it below.
    {
      let idxRel: RelationData = null;
      let idxRel__outerloop: RelationData = intPtr(1);
      for (; idxRel__outerloop; idxRel__outerloop = null) {
        for (let idxRel__state = { l: indexRelList, i: 0 } as ForEachState; idxRel__state.l !== null && idxRel__state.i < idxRel__state.l.length && (idxRel = ListCell.at(idxRel__state.l.elements, idxRel__state.i).ptr_value, true); idxRel__state.i++) {
          if (indexOidFromConstraint === idxRel.rd_id) {
            indexRelFromConstraint = idxRel;
            break;
          }
        }
      }
    }
    if (indexRelFromConstraint === null) {
      throw elog(21, $c, 932, 'infer_arbiter_indexes')("could not find index %u of ON CONFLICT constraint", indexOidFromConstraint);
    }
  }
  // Using that representation, iterate through the list of indexes on the
  // target relation to find matches.
  {
    let idxRel: RelationData = null;
    let idxRel__outerloop: RelationData = intPtr(1);
    for (; idxRel__outerloop; idxRel__outerloop = null) {
      for (let idxRel__state = { l: indexRelList, i: 0 } as ForEachState; idxRel__state.l !== null && idxRel__state.i < idxRel__state.l.length && (idxRel = ListCell.at(idxRel__state.l.elements, idxRel__state.i).ptr_value, true); idxRel__state.i++) {
        let idxForm: FormData_pg_index = null;
        let indexedAttrs: Bitmapset = null;
        let idxExprs: List = null;
        let idxNonVarExprs: List = null;
        let idxExprItem: ListCell = null;
        let predExprs: List = null;
        let natt: AttrNumber = 0;
        let match: boolean = false;
        // Extract info from the relation descriptor for the index.
        //
        // Let executor complain about !indimmediate case directly, because
        // enforcement needs to occur there anyway when an inference clause is
        // omitted.
        idxForm = idxRel.rd_index;
        // Ignore indexes that aren't indisready, because we cannot trust
        // their catalog structure yet.  However, if any indexes are marked
        // indisready but not yet indisvalid, we still consider them, because
        // they might turn valid while we're running.  Doing it this way
        // allows a concurrent transaction with a slightly later catalog
        // snapshot infer the same set of indexes, which is critical to
        // prevent spurious 'duplicate key' errors.
        //
        // However, another critical aspect is that a unique index that isn't
        // yet marked indisvalid=true might not be complete yet, meaning it
        // wouldn't detect possible duplicate rows.  In order to prevent false
        // negatives, we require that we include in the set of inferred
        // indexes at least one index that is marked valid.
        if (!idxForm.indisready) {
          continue;
        }
        // Ignore invalid indexes for partitioned tables.  It's possible that
        // some partitions don't have the index (yet), and then we would not
        // find a match during ExecInitPartitionInfo.
        if (relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && !idxForm.indisvalid) {
          continue;
        }
        // Note that we do not perform a check against indcheckxmin (like e.g.
        // get_relation_info()) here to eliminate candidates, because
        // uniqueness checking only cares about the most recently committed
        // tuple versions.
        // Look for match for "ON constraint_name" variant, which may not be a
        // unique constraint.  This can only be a constraint name.
        if (indexOidFromConstraint === idxForm.indexrelid) {
          // ON CONFLICT DO UPDATE and ON CONFLICT DO SELECT are not
          // supported with exclusion constraints.
          if (idxForm.indisexclusion && (onconflict.action === ONCONFLICT_UPDATE || onconflict.action === ONCONFLICT_SELECT)) {
            throw ereport(21, $c, 1007, 'infer_arbiter_indexes')(errcode(151027844), errmsg("%s not supported with exclusion constraints", onconflict.action === ONCONFLICT_UPDATE ? $("ON CONFLICT DO UPDATE") : $("ON CONFLICT DO SELECT")));
          }
          // translator: %s is an ON CONFLICT clause
          // Consider this one a match already
          results = lappend_oid(results, idxForm.indexrelid);
          foundValid = (+foundValid | +idxForm.indisvalid) !== 0;
          continue;
        } else if (indexOidFromConstraint !== InvalidOid) {
          // When a constraint is named, the only other index that may
          // arbitrate is an exact structural equivalents of its index,
          // which exists while REINDEX CONCURRENTLY is processing it.
          if (IsIndexCompatibleAsArbiter(indexRelFromConstraint, idxRel)) {
            results = lappend_oid(results, idxForm.indexrelid);
            foundValid = (+foundValid | +idxForm.indisvalid) !== 0;
          }
          continue;
        } else {
          // Only considering conventional inference at this point (not
          // named constraints), so index under consideration can be
          // immediately skipped if it's not unique.
          if (!idxForm.indisunique) {
            continue;
          }
        }
        // So-called unique constraints with WITHOUT OVERLAPS are really
        // exclusion constraints, so skip those too.
        if (idxForm.indisexclusion) {
          continue;
        }
        // Simplify the index expressions the same way arbiterElems were
        idxExprs = RelationGetIndexExpressions(idxRel);
        if (idxExprs) {
          if (varno !== 1) {
            ChangeVarNodes(idxExprs as any as Node, 1, varno | 0, 0);
          }
          idxExprs = eval_const_expressions(root, idxExprs as any as Node) as any as List;
        }
        // Build BMS representation of plain index attrs.  An index expression
        // that was simplified to a plain Var is treated as a plain attr too,
        // to match how arbiterElems are classified above.
        indexedAttrs = null;
        idxNonVarExprs = null;
        idxExprItem = list_head(idxExprs);
        for (natt = 0; natt < idxForm.indnkeyatts; natt++) {
          let attno: number = idxRel.rd_index.indkey.values$at(natt);
          if (attno === 0) {
            let idxExpr: Node = null;
            if (idxExprItem === null) {
              throw elog(21, $c, 1078, 'infer_arbiter_indexes')("wrong number of index expressions");
            }
            idxExpr = idxExprItem.ptr_value;
            idxExprItem = lnext(idxExprs, idxExprItem);
            if (idxExpr.type !== T_Var || (idxExpr as any as Var).varattno === 0) {
              idxNonVarExprs = lappend(idxNonVarExprs, idxExpr);
              continue;
            }
            attno = (idxExpr as any as Var).varattno;
          }
          indexedAttrs = bms_add_member(indexedAttrs, attno - FirstLowInvalidHeapAttributeNumber);
        }
        // Plain attributes (if any) must match
        if (!bms_equal(indexedAttrs, inferAttrs)) {
          continue;
        }
        // Check the arbiterElems against this index.
        match = true;
        {
          let elem: InferenceElem = null;
          let elem__outerloop: InferenceElem = intPtr(1);
          for (; elem__outerloop; elem__outerloop = null) {
            for (let elem__state = { l: onconflict.arbiterElems, i: 0 } as ForEachState; elem__state.l !== null && elem__state.i < elem__state.l.length && (elem = ListCell.at(elem__state.l.elements, elem__state.i).ptr_value, true); elem__state.i++) {
              // Ensure that collation/opclass aspects of inference expression
              // element match.  Even though this loop is primarily concerned
              // with matching expressions, it is a convenient point to check
              // this for both expressions and ordinary (non-expression)
              // attributes appearing as inference elements.
              if (!infer_collation_opclass_match(elem, idxRel, idxExprs)) {
                match = false;
                break;
              }
              // Plain Vars don't factor into count of expression elements, and
              // the question of whether or not they satisfy the index
              // definition has already been considered (they must).
              if (elem.expr.type === T_Var) {
                continue;
              }
              // Might as well avoid redundant check in the rare cases where
              // infer_collation_opclass_match() is required to do real work.
              // Otherwise, check that element expression appears in cataloged
              // index definition.
              if (elem.infercollid !== InvalidOid || elem.inferopclass !== InvalidOid || list_member(idxExprs, elem.expr)) {
                continue;
              }
              match = false;
              break;
            }
          }
        }
        if (!match) {
          continue;
        }
        // Now that all inference elements were matched, ensure that the
        // expression elements from inference clause are not missing any
        // cataloged expressions.  This does the right thing when unique
        // indexes redundantly repeat the same attribute, or if attributes
        // redundantly appear multiple times within an inference clause.
        if (list_difference(idxNonVarExprs, inferElems) !== null) {
          continue;
        }
        predExprs = RelationGetIndexPredicate(idxRel);
        if (predExprs) {
          if (varno !== 1) {
            ChangeVarNodes(predExprs as any as Node, 1, varno | 0, 0);
          }
          predExprs = eval_const_expressions(root, make_ands_explicit(predExprs) as any as Node) as any as List;
          predExprs = make_ands_implicit(predExprs as any as Expr);
        }
        // If it's a partial index, its predicate must be implied by the ON
        // CONFLICT's WHERE clause.
        if (!predicate_implied_by(predExprs, onconflict.arbiterWhere as any as List, false)) {
          continue;
        }
        // All good -- consider this index a match
        results = lappend_oid(results, idxForm.indexrelid);
        foundValid = (+foundValid | +idxForm.indisvalid) !== 0;
      }
    }
  }
  // Close all indexes
  {
    let idxRel: RelationData = null;
    let idxRel__outerloop: RelationData = intPtr(1);
    for (; idxRel__outerloop; idxRel__outerloop = null) {
      for (let idxRel__state = { l: indexRelList, i: 0 } as ForEachState; idxRel__state.l !== null && idxRel__state.i < idxRel__state.l.length && (idxRel = ListCell.at(idxRel__state.l.elements, idxRel__state.i).ptr_value, true); idxRel__state.i++) {
        index_close(idxRel, NoLock);
      }
    }
  }
  list_free(indexList);
  list_free(indexRelList);
  table_close(relation, NoLock);
  // We require at least one indisvalid index
  if (results === null || !foundValid) {
    throw ereport(21, $c, 1188, 'infer_arbiter_indexes')(errcode(393348), errmsg("there is no unique or exclusion constraint matching the ON CONFLICT specification"));
  }
  return results;
}

/**
 * infer_collation_opclass_match - ensure infer element opclass/collation match
 *
 * Given unique index inference element from inference specification, if
 * collation was specified, or if opclass was specified, verify that there is
 * at least one matching indexed attribute (occasionally, there may be more).
 * Skip this in the common case where inference specification does not include
 * collation or opclass (instead matching everything, regardless of cataloged
 * collation/opclass of indexed attribute).
 *
 * At least historically, Postgres has not offered collations or opclasses
 * with alternative-to-default notions of equality, so these additional
 * criteria should only be required infrequently.  XXX That is no longer
 * true: nondeterministic collations, supported since PostgreSQL 12, do
 * equate values that the default notion of equality keeps distinct.
 *
 * Don't give up immediately when an inference element matches some attribute
 * cataloged as indexed but not matching additional opclass/collation
 * criteria.  This is done so that the implementation is as forgiving as
 * possible of redundancy within cataloged index attributes (or, less
 * usefully, within inference specification elements).  If collations actually
 * differ between apparently redundantly indexed attributes (redundant within
 * or across indexes), then there really is no redundancy as such.
 *
 * Note that if an inference element specifies an opclass and a collation at
 * once, both must match in at least one particular attribute within index
 * catalog definition in order for that inference element to be considered
 * inferred/satisfied.
 */
export function infer_collation_opclass_match(elem: InferenceElem, idxRel: RelationData, idxExprs: List): boolean {
  let natt: AttrNumber = 0;
  let inferopfamily: Oid = InvalidOid; // OID of opclass opfamily
  let inferopcinputtype: Oid = InvalidOid; // OID of opclass input type
  let nplain: number = 0; // # plain attrs observed
  // If inference specification element lacks collation/opclass, then no
  // need to check for exact match.
  if (elem.infercollid === InvalidOid && elem.inferopclass === InvalidOid) {
    return true;
  }
  // Lookup opfamily and input type, for matching indexes
  if (elem.inferopclass) {
    inferopfamily = get_opclass_family(elem.inferopclass);
    inferopcinputtype = get_opclass_input_type(elem.inferopclass);
  }
  for (natt = 1; natt <= idxRel.rd_att.natts; natt++) {
    const opfamily: Oid = idxRel.rd_opfamily[natt - 1];
    const opcinputtype: Oid = idxRel.rd_opcintype[natt - 1];
    const collation: Oid = idxRel.rd_indcollation[natt - 1];
    const attno: number = idxRel.rd_index.indkey.values$at(natt - 1);
    if (attno !== 0) {
      nplain++;
    }
    if (elem.inferopclass !== InvalidOid && (inferopfamily !== opfamily || inferopcinputtype !== opcinputtype)) {
      // Attribute needed to match opclass, but didn't
      continue;
    }
    if (elem.infercollid !== InvalidOid && elem.infercollid !== collation) {
      // Attribute needed to match collation, but didn't
      continue;
    }
    // If one matching index att found, good enough -- return true
    if (attno !== 0) {
      if (elem.expr.type === T_Var && (elem.expr as any as Var).varattno === attno) {
        return true;
      }
    } else {
      const nattExpr: Node = list_nth(idxExprs, natt - 1 - nplain);
      // Note that unlike routines like match_index_to_operand() we
      // don't need to care about RelabelType.  Neither the index
      // definition nor the inference clause should contain them.
      if (equal(elem.expr, nattExpr)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * estimate_rel_size - estimate # pages and # tuples in a table or index
 *
 * We also estimate the fraction of the pages that are marked all-visible in
 * the visibility map, for use in estimation of index-only scans.
 *
 * If attr_widths isn't NULL, it points to the zero-index entry of the
 * relation's attr_widths[] cache; we fill this in if we have need to compute
 * the attribute widths for estimation purposes.
 */
export function estimate_rel_size(rel: RelationData, attr_widths: Arr<number>, pages: Arr<BlockNumber>, tuples: Arr<number>, allvisfrac: Arr<number>): void {
  let curpages: BlockNumber = 0;
  let relpages: BlockNumber = 0;
  let reltuples: number = 0;
  let relallvisible: BlockNumber = 0;
  let density: number = 0;
  if (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */) {
    table_relation_estimate_size(rel, attr_widths, pages, tuples, allvisfrac);
  } else if (rel.rd_rel.relkind === RELKIND_INDEX) {
    // XXX: It'd probably be good to move this into a callback, individual
    // index types e.g. know if they have a metapage.
    // it has storage, ok to call the smgr
    curpages = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
    // report estimated # pages
    pages[0] = curpages;
    // quick exit if rel is clearly empty
    if (curpages === 0) {
      tuples[0] = 0;
      allvisfrac[0] = 0;
      return;
    }
    // coerce values in pg_class to more desirable types
    relpages = rel.rd_rel.relpages >>> 0;
    reltuples = rel.rd_rel.reltuples;
    relallvisible = rel.rd_rel.relallvisible >>> 0;
    // Discount the metapage while estimating the number of tuples. This
    // is a kluge because it assumes more than it ought to about index
    // structure.  Currently it's OK for btree, hash, and GIN indexes but
    // suspect for GiST indexes.
    if (relpages > 0) {
      curpages = (curpages - 1) >>> 0;
      relpages = (relpages - 1) >>> 0;
    }
    // estimate number of tuples from previous tuple density
    if (reltuples >= 0 && relpages > 0) {
      density = reltuples / relpages;
    } else {
      // If we have no data because the relation was never vacuumed,
      // estimate tuple width from attribute datatypes.  We assume here
      // that the pages are completely full, which is OK for tables
      // (since they've presumably not been VACUUMed yet) but is
      // probably an overestimate for indexes.  Fortunately
      // get_relation_info() can clamp the overestimate to the parent
      // table's size.
      //
      // Note: this code intentionally disregards alignment
      // considerations, because (a) that would be gilding the lily
      // considering how crude the estimate is, and (b) it creates
      // platform dependencies in the default plans which are kind of a
      // headache for regression testing.
      //
      // XXX: Should this logic be more index specific?
      let tuple_width: number = 0;
      tuple_width = get_rel_data_width(rel, attr_widths);
      tuple_width = tuple_width + 24 | 0;
      tuple_width = tuple_width + ItemIdData.$size | 0;
      // note: integer division is intentional here
      density = Math.trunc((BLCKSZ - SizeOfPageHeaderData) / tuple_width);
    }
    tuples[0] = rint(density * curpages);
    // We use relallvisible as-is, rather than scaling it up like we do
    // for the pages and tuples counts, on the theory that any pages added
    // since the last VACUUM are most likely not marked all-visible.  But
    // costsize.c wants it converted to a fraction.
    if (relallvisible === 0 || curpages <= 0) {
      allvisfrac[0] = 0;
    } else if (relallvisible >= curpages) {
      allvisfrac[0] = 1;
    } else {
      allvisfrac[0] = relallvisible / curpages;
    }
  } else {
    // Just use whatever's in pg_class.  This covers foreign tables,
    // sequences, and also relkinds without storage (shouldn't get here?);
    // see initializations in AddNewRelationTuple().  Note that FDW must
    // cope if reltuples is -1!
    pages[0] = rel.rd_rel.relpages >>> 0;
    tuples[0] = rel.rd_rel.reltuples;
    allvisfrac[0] = 0;
  }
}

/**
 * get_rel_data_width
 *
 * Estimate the average width of (the data part of) the relation's tuples.
 *
 * If attr_widths isn't NULL, it points to the zero-index entry of the
 * relation's attr_widths[] cache; use and update that cache as appropriate.
 *
 * Currently we ignore dropped columns.  Ideally those should be included
 * in the result, but we haven't got any way to get info about them; and
 * since they might be mostly NULLs, treating them as zero-width is not
 * necessarily the wrong thing anyway.
 */
export function get_rel_data_width(rel: RelationData, attr_widths: Arr<number>): number {
  let tuple_width: bigint = 0n;
  let i: number = 0;
  for (i = 1; i <= rel.rd_rel.relnatts; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(rel.rd_att, i - 1);
    let item_width: number = 0;
    if (att.attisdropped) {
      continue;
    }
    // use previously cached data, if any
    if (attr_widths !== null && attr_widths[i] > 0) {
      tuple_width = BigInt.asIntN(64, tuple_width + BigInt(attr_widths[i]));
      continue;
    }
    // This should match set_rel_width() in costsize.c
    item_width = get_attavgwidth(rel.rd_id, toInt16(i));
    if (item_width <= 0) {
      item_width = get_typavgwidth(att.atttypid, att.atttypmod);
    }
    if (attr_widths !== null) {
      attr_widths[i] = item_width;
    }
    tuple_width = BigInt.asIntN(64, tuple_width + BigInt(item_width));
  }
  return clamp_width_est(tuple_width);
}

/**
 * get_relation_data_width
 *
 * External API for get_rel_data_width: same behavior except we have to
 * open the relcache entry.
 */
export function get_relation_data_width(relid: Oid, attr_widths: Arr<number>): number {
  let result: number = 0;
  let relation: RelationData = null;
  // As above, assume relation is already locked
  relation = table_open(relid, NoLock);
  result = get_rel_data_width(relation, attr_widths);
  table_close(relation, NoLock);
  return result;
}

/**
 * get_relation_constraints
 *
 * Retrieve the applicable constraint expressions of the given relation.
 * Only constraints that have been validated are considered.
 *
 * Returns a List (possibly empty) of constraint expressions.  Each one
 * has been canonicalized, and its Vars are changed to have the varno
 * indicated by rel->relid.  This allows the expressions to be easily
 * compared to expressions taken from WHERE.
 *
 * If include_noinherit is true, it's okay to include constraints that
 * are marked NO INHERIT.
 *
 * If include_notnull is true, "col IS NOT NULL" expressions are generated
 * and added to the result for each column that's marked attnotnull.
 *
 * If include_partition is true, and the relation is a partition,
 * also include the partitioning constraints.
 *
 * Note: at present this is invoked at most once per relation per planner
 * run, and in many cases it won't be invoked at all, so there seems no
 * point in caching the data in RelOptInfo.
 */
export function get_relation_constraints(root: PlannerInfo, relationObjectId: Oid, rel: RelOptInfo, include_noinherit: boolean, include_notnull: boolean, include_partition: boolean): List {
  let result: List = null;
  const varno: Index = rel.relid;
  let relation: RelationData = null;
  let constr: TupleConstr = null;
  // We assume the relation has already been safely locked.
  relation = table_open(relationObjectId, NoLock);
  constr = relation.rd_att.constr;
  if (constr !== null) {
    const num_check: number = constr.num_check;
    let i: number = 0;
    for (i = 0; i < num_check; i++) {
      let cexpr: Node = null;
      // If this constraint hasn't been fully validated yet, we must
      // ignore it here.
      if (!ConstrCheck.at(constr.check, i).ccvalid) {
        continue;
      }
      // NOT ENFORCED constraints are always marked as invalid, which
      // should have been ignored.
      // Also ignore if NO INHERIT and we weren't told that that's safe.
      if (ConstrCheck.at(constr.check, i).ccnoinherit && !include_noinherit) {
        continue;
      }
      cexpr = stringToNode(ConstrCheck.at(constr.check, i).ccbin);
      // Fix Vars to have the desired varno.  This must be done before
      // const-simplification because eval_const_expressions reduces
      // NullTest for Vars based on varno.
      if (varno !== 1) {
        ChangeVarNodes(cexpr, 1, varno | 0, 0);
      }
      // Run each expression through const-simplification and
      // canonicalization.  This is not just an optimization, but is
      // necessary, because we will be comparing it to
      // similarly-processed qual clauses, and may fail to detect valid
      // matches without this.  This must match the processing done to
      // qual clauses in preprocess_expression()!  (We can skip the
      // stuff involving subqueries, however, since we don't allow any
      // in check constraints.)
      cexpr = eval_const_expressions(root, cexpr);
      cexpr = canonicalize_qual(cexpr as any as Expr, true) as any as Node;
      // Finally, convert to implicit-AND format (that is, a List) and
      // append the resulting item(s) to our output list.
      result = list_concat(result, make_ands_implicit(cexpr as any as Expr));
    }
    // Add NOT NULL constraints in expression form, if requested
    if (include_notnull && constr.has_not_null) {
      const natts: number = relation.rd_att.natts;
      for (i = 1; i <= natts; i++) {
        const att: CompactAttribute = TupleDescCompactAttr(relation.rd_att, i - 1);
        if (att.attnullability === ATTNULLABLE_VALID && !att.attisdropped) {
          const wholeatt: FormData_pg_attribute = TupleDescAttr(relation.rd_att, i - 1);
          const ntest: NullTest = makeNode(NullTest, T_NullTest);
          ntest.arg = makeVar(varno | 0, toInt16(i), wholeatt.atttypid, wholeatt.atttypmod, wholeatt.attcollation, 0);
          ntest.nulltesttype = IS_NOT_NULL;
          // argisrow=false is correct even for a composite column,
          // because attnotnull does not represent a SQL-spec IS NOT
          // NULL test in such a case, just IS DISTINCT FROM NULL.
          ntest.argisrow = false;
          ntest.location = -1;
          result = lappend(result, ntest);
        }
      }
    }
  }
  // Add partitioning constraints, if requested.
  if (include_partition && relation.rd_rel.relispartition) {
    // make sure rel->partition_qual is set
    set_baserel_partition_constraint(relation, rel);
    result = list_concat(result, rel.partition_qual);
  }
  // Expand virtual generated columns in the constraint expressions.
  if (result) {
    result = expand_generated_columns_in_expr(result as any as Node, relation, varno | 0) as any as List;
  }
  table_close(relation, NoLock);
  return result;
}

/**
 * Try loading data for the statistics object.
 *
 * We don't know if the data (specified by statOid and inh value) exist.
 * The result is stored in stainfos list.
 */
export function get_relation_statistics_worker(stainfos: Arr<List>, rel: RelOptInfo, statOid: Oid, inh: boolean, keys: Bitmapset, exprs: List): void {
  let dataForm: FormData_pg_statistic_ext_data = null;
  let dtup: HeapTupleData = null;
  dtup = SearchSysCache2(STATEXTDATASTXOID, ObjectIdGetDatum(statOid), BoolGetDatum(inh));
  if (dtup === null) {
    return;
  }
  dataForm = FormData_pg_statistic_ext_data.of(GETSTRUCT(dtup));
  // add one StatisticExtInfo for each kind built
  if (statext_is_kind_built(dtup, STATS_EXT_NDISTINCT)) {
    const info: StatisticExtInfo = makeNode(StatisticExtInfo, T_StatisticExtInfo);
    info.statOid = statOid;
    info.inherit = dataForm.stxdinherit;
    info.rel = rel;
    info.kind = STATS_EXT_NDISTINCT;
    info.keys = bms_copy(keys);
    info.exprs = exprs;
    stainfos[0] = lappend(stainfos[0], info);
  }
  if (statext_is_kind_built(dtup, STATS_EXT_DEPENDENCIES)) {
    const info: StatisticExtInfo = makeNode(StatisticExtInfo, T_StatisticExtInfo);
    info.statOid = statOid;
    info.inherit = dataForm.stxdinherit;
    info.rel = rel;
    info.kind = STATS_EXT_DEPENDENCIES;
    info.keys = bms_copy(keys);
    info.exprs = exprs;
    stainfos[0] = lappend(stainfos[0], info);
  }
  if (statext_is_kind_built(dtup, STATS_EXT_MCV)) {
    const info: StatisticExtInfo = makeNode(StatisticExtInfo, T_StatisticExtInfo);
    info.statOid = statOid;
    info.inherit = dataForm.stxdinherit;
    info.rel = rel;
    info.kind = STATS_EXT_MCV;
    info.keys = bms_copy(keys);
    info.exprs = exprs;
    stainfos[0] = lappend(stainfos[0], info);
  }
  if (statext_is_kind_built(dtup, STATS_EXT_EXPRESSIONS)) {
    const info: StatisticExtInfo = makeNode(StatisticExtInfo, T_StatisticExtInfo);
    info.statOid = statOid;
    info.inherit = dataForm.stxdinherit;
    info.rel = rel;
    info.kind = STATS_EXT_EXPRESSIONS;
    info.keys = bms_copy(keys);
    info.exprs = exprs;
    stainfos[0] = lappend(stainfos[0], info);
  }
  ReleaseSysCache(dtup);
}

/**
 * get_relation_statistics
 *   Retrieve extended statistics defined on the table.
 *
 * Returns a List (possibly empty) of StatisticExtInfo objects describing
 * the statistics.  Note that this doesn't load the actual statistics data,
 * just the identifying metadata.  Only stats actually built are considered.
 */
export function get_relation_statistics(root: PlannerInfo, rel: RelOptInfo, relation: RelationData): List {
  const varno: Index = rel.relid;
  let statoidlist: List = null;
  const stainfos = [null] as Arr<List>;
  let l: ListCell = null;
  statoidlist = RelationGetStatExtList(relation);
  for (let l__state = { l: statoidlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const statOid: Oid = l.oid_value;
    let staForm: FormData_pg_statistic_ext = null;
    let htup: HeapTupleData = null;
    let keys: Bitmapset = null;
    let exprs: List = null;
    let i: number = 0;
    htup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(statOid));
    if (htup === null) {
      throw elog(21, $c, 1762, 'get_relation_statistics')("cache lookup failed for statistics object %u", statOid);
    }
    staForm = FormData_pg_statistic_ext.of(GETSTRUCT(htup));
    // First, build the array of columns covered.  This is ultimately
    // wasted if no stats within the object have actually been built, but
    // it doesn't seem worth troubling over that case.
    for (i = 0; i < staForm.$m.getI32(staForm.$o + 96 /* stxkeys.dim1 */); i++) {
      keys = bms_add_member(keys, staForm.stxkeys.values$at(i));
    }
    {
      // Preprocess expressions (if any). We read the expressions, fix the
      // varnos, and run them through eval_const_expressions.
      //
      // XXX We don't know yet if there are any data for this stats object,
      // with either stxdinherit value. But it's reasonable to assume there
      // is at least one of those, possibly both. So it's better to process
      // keys and expressions here.
      const isnull = [false];
      let datum: Datum = 0;
      // decode expression (if any)
      datum = SysCacheGetAttr(STATEXTOID, htup, Anum_pg_statistic_ext_stxexprs, isnull);
      if (!isnull[0]) {
        let exprsString: Ptr = null;
        exprsString = text_to_cstring(DatumGetPointer(datum));
        exprs = stringToNode(exprsString);
        pfree(exprsString);
        // Expand virtual generated columns in the expressions
        exprs = expand_generated_columns_in_expr(exprs as any as Node, relation, 1) as any as List;
        // Modify the copies we obtain from the relcache to have the
        // correct varno for the parent relation, so that they match
        // up correctly against qual clauses.
        //
        // This must be done before const-simplification because
        // eval_const_expressions reduces NullTest for Vars based on
        // varno.
        if (varno !== 1) {
          ChangeVarNodes(exprs as any as Node, 1, varno | 0, 0);
        }
        // Run the expressions through eval_const_expressions. This is
        // not just an optimization, but is necessary, because the
        // planner will be comparing them to similarly-processed qual
        // clauses, and may fail to detect valid matches without this.
        // We must not use canonicalize_qual, however, since these
        // aren't qual expressions.
        exprs = eval_const_expressions(root, exprs as any as Node) as any as List;
        // May as well fix opfuncids too
        fix_opfuncids(exprs as any as Node);
      }
    }
    // extract statistics for possible values of stxdinherit flag
    get_relation_statistics_worker(stainfos, rel, statOid, true, keys, exprs);
    get_relation_statistics_worker(stainfos, rel, statOid, false, keys, exprs);
    ReleaseSysCache(htup);
    bms_free(keys);
  }
  list_free(statoidlist);
  return stainfos[0];
}

/**
 * relation_excluded_by_constraints
 *
 * Detect whether the relation need not be scanned because it has either
 * self-inconsistent restrictions, or restrictions inconsistent with the
 * relation's applicable constraints.
 *
 * Note: this examines only rel->relid, rel->reloptkind, and
 * rel->baserestrictinfo; therefore it can be called before filling in
 * other fields of the RelOptInfo.
 */
export function relation_excluded_by_constraints(root: PlannerInfo, rel: RelOptInfo, rte: RangeTblEntry): boolean {
  let include_noinherit: boolean = false;
  let include_notnull: boolean = false;
  let include_partition: boolean = false;
  let safe_restrictions: List = null;
  let constraint_pred: List = null;
  let safe_constraints: List = null;
  let lc: ListCell = null;
  // As of now, constraint exclusion works only with simple relations.
  // If there are no base restriction clauses, we have no hope of proving
  // anything below, so fall out quickly.
  if (rel.baserestrictinfo === null) {
    return false;
  }
  // Regardless of the setting of constraint_exclusion, detect
  // constant-FALSE-or-NULL restriction clauses.  Although const-folding
  // will reduce "anything AND FALSE" to just "FALSE", the baserestrictinfo
  // list can still have other members besides the FALSE constant, due to
  // qual pushdown and other mechanisms; so check them all.  This doesn't
  // fire very often, but it seems cheap enough to be worth doing anyway.
  // (Without this, we'd miss some optimizations that 9.5 and earlier found
  // via much more roundabout methods.)
  for (let lc__state = { l: rel.baserestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    const clause: Expr = rinfo.clause;
    if (clause !== null && (clause as any as Node).type === T_Const && ((clause as any as Const).constisnull || !DatumGetBool((clause as any as Const).constvalue))) {
      return true;
    }
  }
  // Skip further tests, depending on constraint_exclusion.
  switch (constraint_exclusion) {
    case CONSTRAINT_EXCLUSION_OFF:
      // In 'off' mode, never make any further tests
      return false;
    case CONSTRAINT_EXCLUSION_PARTITION:
      // When constraint_exclusion is set to 'partition' we only handle
      // appendrel members.  Partition pruning has already been applied,
      // so there is no need to consider the rel's partition constraints
      // here.
      if (rel.reloptkind === RELOPT_OTHER_MEMBER_REL) {
        break;
      }
      // appendrel member, so process it
      return false;
    case CONSTRAINT_EXCLUSION_ON:
      // In 'on' mode, always apply constraint exclusion.  If we are
      // considering a baserel that is a partition (i.e., it was
      // directly named rather than expanded from a parent table), then
      // its partition constraints haven't been considered yet, so
      // include them in the processing here.
      if (rel.reloptkind === RELOPT_BASEREL) {
        include_partition = true;
      }
      break;
  }
  // always try to exclude
  // Check for self-contradictory restriction clauses.  We dare not make
  // deductions with non-immutable functions, but any immutable clauses that
  // are self-contradictory allow us to conclude the scan is unnecessary.
  //
  // Note: strip off RestrictInfo because predicate_refuted_by() isn't
  // expecting to see any in its predicate argument.
  safe_restrictions = null;
  for (let lc__state = { l: rel.baserestrictinfo, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rinfo: RestrictInfo = lc.ptr_value;
    if (!contain_mutable_functions(rinfo.clause as any as Node)) {
      safe_restrictions = lappend(safe_restrictions, rinfo.clause);
    }
  }
  // We can use weak refutation here, since we're comparing restriction
  // clauses with restriction clauses.
  if (predicate_refuted_by(safe_restrictions, safe_restrictions, true)) {
    return true;
  }
  // Only plain relations have constraints, so stop here for other rtekinds.
  if (rte.rtekind !== RTE_RELATION) {
    return false;
  }
  // If we are scanning just this table, we can use NO INHERIT constraints,
  // but not if we're scanning its children too.  (Note that partitioned
  // tables should never have NO INHERIT constraints; but it's not necessary
  // for us to assume that here.)
  include_noinherit = !rte.inh;
  // Currently, attnotnull constraints must be treated as NO INHERIT unless
  // this is a partitioned table.  In future we might track their
  // inheritance status more accurately, allowing this to be refined.
  //
  // XXX do we need/want to change this?
  include_notnull = !rte.inh || rte.relkind === RELKIND_PARTITIONED_TABLE;
  // Fetch the appropriate set of constraint expressions.
  constraint_pred = get_relation_constraints(root, rte.relid, rel, include_noinherit, include_notnull, include_partition);
  // We do not currently enforce that CHECK constraints contain only
  // immutable functions, so it's necessary to check here. We daren't draw
  // conclusions from plan-time evaluation of non-immutable functions. Since
  // they're ANDed, we can just ignore any mutable constraints in the list,
  // and reason about the rest.
  safe_constraints = null;
  for (let lc__state = { l: constraint_pred, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pred: Node = lc.ptr_value;
    if (!contain_mutable_functions(pred)) {
      safe_constraints = lappend(safe_constraints, pred);
    }
  }
  // The constraints are effectively ANDed together, so we can just try to
  // refute the entire collection at once.  This may allow us to make proofs
  // that would fail if we took them individually.
  //
  // Note: we use rel->baserestrictinfo, not safe_restrictions as might seem
  // an obvious optimization.  Some of the clauses might be OR clauses that
  // have volatile and nonvolatile subclauses, and it's OK to make
  // deductions with the nonvolatile parts.
  //
  // We need strong refutation because we have to prove that the constraints
  // would yield false, not just NULL.
  if (predicate_refuted_by(safe_constraints, rel.baserestrictinfo, false)) {
    return true;
  }
  return false;
}

/**
 * build_physical_tlist
 *
 * Build a targetlist consisting of exactly the relation's user attributes,
 * in order.  The executor can special-case such tlists to avoid a projection
 * step at runtime, so we use such tlists preferentially for scan nodes.
 *
 * Exception: if there are any dropped or missing columns, we punt and return
 * NIL.  Ideally we would like to handle these cases too.  However this
 * creates problems for ExecTypeFromTL, which may be asked to build a tupdesc
 * for a tlist that includes vars of no-longer-existent types.  In theory we
 * could dig out the required info from the pg_attribute entries of the
 * relation, but that data is not readily available to ExecTypeFromTL.
 * For now, we don't apply the physical-tlist optimization when there are
 * dropped cols.
 *
 * We also support building a "physical" tlist for subqueries, functions,
 * values lists, table expressions, and CTEs, since the same optimization can
 * occur in SubqueryScan, FunctionScan, ValuesScan, CteScan, TableFunc,
 * NamedTuplestoreScan, and WorkTableScan nodes.
 */
export function build_physical_tlist(root: PlannerInfo, rel: RelOptInfo): List {
  let tlist: List = null;
  const varno: Index = rel.relid;
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[varno] : list_nth(root.parse.rtable, (varno - 1) >>> 0 | 0);
  let relation: RelationData = null;
  let subquery: Query = null;
  let var_: Var = null;
  let l: ListCell = null;
  let attrno: number = 0;
  let numattrs: number = 0;
  const colvars = [null] as Arr<List>;
  switch (rte.rtekind) {
    case RTE_RELATION:
      // Assume we already have adequate lock
      relation = table_open(rte.relid, NoLock);
      numattrs = relation.rd_rel.relnatts;
      for (attrno = 1; attrno <= numattrs; attrno++) {
        const att_tup: FormData_pg_attribute = TupleDescAttr(relation.rd_att, attrno - 1);
        if (att_tup.attisdropped || att_tup.atthasmissing) {
          // found a dropped or missing col, so punt
          tlist = null;
          break;
        }
        var_ = makeVar(varno | 0, toInt16(attrno), att_tup.atttypid, att_tup.atttypmod, att_tup.attcollation, 0);
        tlist = lappend(tlist, makeTargetEntry(var_, toInt16(attrno), null, false));
      }
      table_close(relation, NoLock);
      break;
    case RTE_SUBQUERY:
      subquery = rte.subquery;
      for (let l__state = { l: subquery.targetList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const tle: TargetEntry = l.ptr_value;
        // A resjunk column of the subquery can be reflected as
        // resjunk in the physical tlist; we need not punt.
        var_ = makeVarFromTargetEntry(varno | 0, tle);
        tlist = lappend(tlist, makeTargetEntry(var_, tle.resno, null, tle.resjunk));
      }
      break;
    case RTE_FUNCTION:
    case RTE_TABLEFUNC:
    case RTE_VALUES:
    case RTE_CTE:
    case RTE_NAMEDTUPLESTORE:
    case RTE_RESULT:
      // Not all of these can have dropped cols, but share code anyway
      expandRTE(rte, varno | 0, 0, VAR_RETURNING_DEFAULT, -1, true, null, colvars); // include dropped
      for (let l__state = { l: colvars[0], i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        var_ = l.ptr_value;
        // A non-Var in expandRTE's output means a dropped column;
        // must punt.
        if ((var_ as any as Node).type !== T_Var) {
          tlist = null;
          break;
        }
        tlist = lappend(tlist, makeTargetEntry(var_, var_.varattno, null, false));
      }
      break;
    default:
      // caller error
      throw elog(21, $c, 2147, 'build_physical_tlist')("unsupported RTE kind %d in build_physical_tlist", rte.rtekind | 0);
      break;
  }
  return tlist;
}

/**
 * build_index_tlist
 *
 * Build a targetlist representing the columns of the specified index.
 * Each column is represented by a Var for the corresponding base-relation
 * column, or an expression in base-relation Vars, as appropriate.
 *
 * There are never any dropped columns in indexes, so unlike
 * build_physical_tlist, we need no failure case.
 */
export function build_index_tlist(root: PlannerInfo, index: IndexOptInfo, heapRelation: RelationData): List {
  let tlist: List = null;
  const varno: Index = index.rel.relid;
  let indexpr_item: ListCell = null;
  let i: number = 0;
  indexpr_item = list_head(index.indexprs);
  for (i = 0; i < index.ncolumns; i++) {
    const indexkey: number = index.indexkeys[i];
    let indexvar: Expr = null;
    if (indexkey !== 0) {
      // simple column
      let att_tup: FormData_pg_attribute = null;
      if (indexkey < 0) {
        att_tup = SystemAttributeDefinition(toInt16(indexkey));
      } else {
        att_tup = TupleDescAttr(heapRelation.rd_att, indexkey - 1);
      }
      indexvar = makeVar(varno | 0, toInt16(indexkey), att_tup.atttypid, att_tup.atttypmod, att_tup.attcollation, 0);
    } else {
      // expression column
      if (indexpr_item === null) {
        throw elog(21, $c, 2201, 'build_index_tlist')("wrong number of index expressions");
      }
      indexvar = indexpr_item.ptr_value;
      indexpr_item = lnext(index.indexprs, indexpr_item);
    }
    tlist = lappend(tlist, makeTargetEntry(indexvar, toInt16(i + 1), null, false));
  }
  if (indexpr_item !== null) {
    throw elog(21, $c, 2213, 'build_index_tlist')("wrong number of index expressions");
  }
  return tlist;
}

/**
 * restriction_selectivity
 *
 * Returns the selectivity of a specified restriction operator clause.
 * This code executes registered procedures stored in the
 * operator relation, by calling the function manager.
 *
 * See clause_selectivity() for the meaning of the additional parameters.
 */
export function restriction_selectivity(root: PlannerInfo, operatorid: Oid, args: List, inputcollid: Oid, varRelid: number): Selectivity {
  const oprrest: RegProcedure = get_oprrest(operatorid);
  let result: number = 0;
  // if the oprrest procedure is missing for whatever reason, use a
  // selectivity of 0.5
  if (oprrest === 0) {
    return 0.5;
  }
  result = DatumGetFloat8(OidFunctionCall4Coll(oprrest, inputcollid, root ?? 0, ObjectIdGetDatum(operatorid), args ?? 0, Int32GetDatum(varRelid)));
  if (result < 0 || result > 1) {
    throw elog(21, $c, 2252, 'restriction_selectivity')("invalid restriction selectivity: %f", result);
  }
  return result;
}

/**
 * join_selectivity
 *
 * Returns the selectivity of a specified join operator clause.
 * This code executes registered procedures stored in the
 * operator relation, by calling the function manager.
 *
 * See clause_selectivity() for the meaning of the additional parameters.
 */
export function join_selectivity(root: PlannerInfo, operatorid: Oid, args: List, inputcollid: Oid, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  const oprjoin: RegProcedure = get_oprjoin(operatorid);
  let result: number = 0;
  // if the oprjoin procedure is missing for whatever reason, use a
  // selectivity of 0.5
  if (oprjoin === 0) {
    return 0.5;
  }
  result = DatumGetFloat8(OidFunctionCall5Coll(oprjoin, inputcollid, root ?? 0, ObjectIdGetDatum(operatorid), args ?? 0, Int16GetDatum(toInt16(jointype)), sjinfo ?? 0));
  if (result < 0 || result > 1) {
    throw elog(21, $c, 2293, 'join_selectivity')("invalid join selectivity: %f", result);
  }
  return result;
}

/**
 * function_selectivity
 *
 * Attempt to estimate the selectivity of a specified boolean function clause
 * by asking its support function.  If the function lacks support, return -1.
 *
 * See clause_selectivity() for the meaning of the additional parameters.
 */
export function function_selectivity(root: PlannerInfo, funcid: Oid, args: List, inputcollid: Oid, is_join: boolean, varRelid: number, jointype: JoinType, sjinfo: SpecialJoinInfo): Selectivity {
  const prosupport: RegProcedure = get_func_support(funcid);
  let sresult: SupportRequestSelectivity = null;
  if (prosupport === 0) {
    return -1; // no support function
  }
  const req = new SupportRequestSelectivity();
  req.type = T_SupportRequestSelectivity;
  req.root = root;
  req.funcid = funcid;
  req.args = args;
  req.inputcollid = inputcollid;
  req.is_join = is_join;
  req.varRelid = varRelid;
  req.jointype = jointype;
  req.sjinfo = sjinfo;
  req.selectivity = -1; // to catch failure to set the value
  sresult = DatumGetPointer(OidFunctionCall1Coll(prosupport, 0, req ?? 0));
  if (sresult !== req) {
    return -1; // function did not honor request
  }
  if (req.selectivity < 0 || req.selectivity > 1) {
    throw elog(21, $c, 2342, 'function_selectivity')("invalid function selectivity: %f", req.selectivity);
  }
  return req.selectivity;
}

/**
 * add_function_cost
 *
 * Get an estimate of the execution cost of a function, and *add* it to
 * the contents of *cost.  The estimate may include both one-time and
 * per-tuple components, since QualCost does.
 *
 * The funcid must always be supplied.  If it is being called as the
 * implementation of a specific parsetree node (FuncExpr, OpExpr,
 * WindowFunc, etc), pass that as "node", else pass NULL.
 *
 * In some usages root might be NULL, too.
 */
export function add_function_cost(root: PlannerInfo, funcid: Oid, node: Node, cost: QualCost): void {
  let proctup: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    throw elog(21, $c, 2369, 'add_function_cost')("cache lookup failed for function %u", funcid);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(proctup));
  if (procform.prosupport !== 0) {
    let sresult: SupportRequestCost = null;
    const req = new SupportRequestCost();
    req.type = T_SupportRequestCost;
    req.root = root;
    req.funcid = funcid;
    req.node = node;
    // Initialize cost fields so that support function doesn't have to
    req.startup = 0;
    req.per_tuple = 0;
    sresult = DatumGetPointer(OidFunctionCall1Coll(procform.prosupport, 0, req ?? 0));
    if (sresult === req) {
      // Success, so accumulate support function's estimate into *cost
      cost.startup += req.startup;
      cost.per_tuple += req.per_tuple;
      ReleaseSysCache(proctup);
      return;
    }
  }
  // No support function, or it failed, so rely on procost
  cost.per_tuple += procform.procost * cpu_operator_cost;
  ReleaseSysCache(proctup);
}

/**
 * get_function_rows
 *
 * Get an estimate of the number of rows returned by a set-returning function.
 *
 * The funcid must always be supplied.  In current usage, the calling node
 * will always be supplied, and will be either a FuncExpr or OpExpr.
 * But it's a good idea to not fail if it's NULL.
 *
 * In some usages root might be NULL, too.
 *
 * Note: this returns the unfiltered result of the support function, if any.
 * It's usually a good idea to apply clamp_row_est() to the result, but we
 * leave it to the caller to do so.
 */
export function get_function_rows(root: PlannerInfo, funcid: Oid, node: Node): number {
  let proctup: HeapTupleData = null;
  let procform: FormData_pg_proc = null;
  let result: number = 0;
  proctup = SearchSysCache1(PROCOID, ObjectIdGetDatum(funcid));
  if (proctup === null) {
    throw elog(21, $c, 2430, 'get_function_rows')("cache lookup failed for function %u", funcid);
  }
  procform = FormData_pg_proc.of(GETSTRUCT(proctup)); // else caller error
  if (procform.prosupport !== 0) {
    let sresult: SupportRequestRows = null;
    const req = new SupportRequestRows();
    req.type = T_SupportRequestRows;
    req.root = root;
    req.funcid = funcid;
    req.node = node;
    req.rows = 0; // just for sanity
    sresult = DatumGetPointer(OidFunctionCall1Coll(procform.prosupport, 0, req ?? 0));
    if (sresult === req) {
      // Success
      ReleaseSysCache(proctup);
      return req.rows;
    }
  }
  // No support function, or it failed, so rely on prorows
  result = procform.prorows;
  ReleaseSysCache(proctup);
  return result;
}

/**
 * has_unique_index
 *
 * Detect whether there is a unique index on the specified attribute
 * of the specified relation, thus allowing us to conclude that all
 * the (non-null) values of the attribute are distinct.
 *
 * This function does not check the index's indimmediate property, which
 * means that uniqueness may transiently fail to hold intra-transaction.
 * That's appropriate when we are making statistical estimates, but beware
 * of using this for any correctness proofs.
 */
export function has_unique_index(rel: RelOptInfo, attno: AttrNumber): boolean {
  let ilist: ListCell = null;
  for (let ilist__state = { l: rel.indexlist, i: 0 } as ForEachState; ilist__state.l !== null && ilist__state.i < ilist__state.l.length ? (ilist = ListCell.at(ilist__state.l.elements, ilist__state.i), 1) : (ilist = null, 0); ilist__state.i++) {
    const index: IndexOptInfo = ilist.ptr_value;
    // Note: ignore partial indexes, since they don't allow us to conclude
    // that all attr values are distinct, *unless* they are marked predOK
    // which means we know the index's predicate is satisfied by the
    // query. We don't take any interest in expressional indexes either.
    // Also, a multicolumn unique index doesn't allow us to conclude that
    // just the specified attr is unique.
    if (index.unique && index.nkeycolumns === 1 && index.indexkeys[0] === attno && (index.indpred === null || index.predOK)) {
      return true;
    }
  }
  return false;
}

/**
 * has_row_triggers
 *
 * Detect whether the specified relation has any row-level triggers for event.
 */
export function has_row_triggers(root: PlannerInfo, rti: Index, event: CmdType): boolean {
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rti] : list_nth(root.parse.rtable, (rti - 1) >>> 0 | 0);
  let relation: RelationData = null;
  let trigDesc: TriggerDesc = null;
  let result: boolean = false;
  // Assume we already have adequate lock
  relation = table_open(rte.relid, NoLock);
  trigDesc = relation.trigdesc;
  switch (event) {
    case CMD_INSERT:
      if (trigDesc !== null && (trigDesc.trig_insert_after_row || trigDesc.trig_insert_before_row)) {
        result = true;
      }
      break;
    case CMD_UPDATE:
      if (trigDesc !== null && (trigDesc.trig_update_after_row || trigDesc.trig_update_before_row)) {
        result = true;
      }
      break;
    case CMD_DELETE:
      if (trigDesc !== null && (trigDesc.trig_delete_after_row || trigDesc.trig_delete_before_row)) {
        result = true;
      }
      break;
    // There is no separate event for MERGE, only INSERT/UPDATE/DELETE
    case CMD_MERGE:
      result = false;
      break;
    default:
      throw elog(21, $c, 2548, 'has_row_triggers')("unrecognized CmdType: %d", event | 0);
      break;
  }
  table_close(relation, NoLock);
  return result;
}

/**
 * has_transition_tables
 *
 * Detect whether the specified relation has any transition tables for event.
 */
export function has_transition_tables(root: PlannerInfo, rti: Index, event: CmdType): boolean {
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rti] : list_nth(root.parse.rtable, (rti - 1) >>> 0 | 0);
  let relation: RelationData = null;
  let trigDesc: TriggerDesc = null;
  let result: boolean = false;
  // Currently foreign tables cannot have transition tables
  if (rte.relkind === RELKIND_FOREIGN_TABLE) {
    return result;
  }
  // Assume we already have adequate lock
  relation = table_open(rte.relid, NoLock);
  trigDesc = relation.trigdesc;
  switch (event) {
    case CMD_INSERT:
      if (trigDesc !== null && trigDesc.trig_insert_new_table) {
        result = true;
      }
      break;
    case CMD_UPDATE:
      if (trigDesc !== null && (trigDesc.trig_update_old_table || trigDesc.trig_update_new_table)) {
        result = true;
      }
      break;
    case CMD_DELETE:
      if (trigDesc !== null && trigDesc.trig_delete_old_table) {
        result = true;
      }
      break;
    // There is no separate event for MERGE, only INSERT/UPDATE/DELETE
    case CMD_MERGE:
      result = false;
      break;
    default:
      throw elog(21, $c, 2602, 'has_transition_tables')("unrecognized CmdType: %d", event | 0);
      break;
  }
  table_close(relation, NoLock);
  return result;
}

/**
 * has_stored_generated_columns
 *
 * Does table identified by RTI have any STORED GENERATED columns?
 */
export function has_stored_generated_columns(root: PlannerInfo, rti: Index): boolean {
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rti] : list_nth(root.parse.rtable, (rti - 1) >>> 0 | 0);
  let relation: RelationData = null;
  let tupdesc: TupleDescData = null;
  let result: boolean = false;
  // Assume we already have adequate lock
  relation = table_open(rte.relid, NoLock);
  tupdesc = relation.rd_att;
  result = tupdesc.constr !== null && tupdesc.constr.has_generated_stored;
  table_close(relation, NoLock);
  return result;
}

/**
 * get_dependent_generated_columns
 *
 * Get the column numbers of any STORED GENERATED columns of the relation
 * that depend on any column listed in target_cols.  Both the input and
 * result bitmapsets contain column numbers offset by
 * FirstLowInvalidHeapAttributeNumber.
 */
export function get_dependent_generated_columns(root: PlannerInfo, rti: Index, target_cols: Bitmapset): Bitmapset {
  let dependentCols: Bitmapset = null;
  const rte: RangeTblEntry = root.simple_rte_array ? root.simple_rte_array[rti] : list_nth(root.parse.rtable, (rti - 1) >>> 0 | 0);
  let relation: RelationData = null;
  let tupdesc: TupleDescData = null;
  let constr: TupleConstr = null;
  // Assume we already have adequate lock
  relation = table_open(rte.relid, NoLock);
  tupdesc = relation.rd_att;
  constr = tupdesc.constr;
  if (constr !== null && constr.has_generated_stored) {
    for (let i: number = 0; i < constr.num_defval; i++) {
      const defval: AttrDefault = AttrDefault.at(constr.defval, i);
      let expr: Node = null;
      const attrs_used = [null] as Arr<Bitmapset>;
      // skip if not generated column
      if (!TupleDescCompactAttr(tupdesc, defval.adnum - 1).attgenerated) {
        continue;
      }
      // identify columns this generated column depends on
      expr = stringToNode(defval.adbin);
      pull_varattnos(expr, 1, attrs_used);
      if (bms_overlap(target_cols, attrs_used[0])) {
        dependentCols = bms_add_member(dependentCols, defval.adnum - FirstLowInvalidHeapAttributeNumber);
      }
    }
  }
  table_close(relation, NoLock);
  return dependentCols;
}

/**
 * set_relation_partition_info
 *
 * Set partitioning scheme and related information for a partitioned table.
 */
export function set_relation_partition_info(root: PlannerInfo, rel: RelOptInfo, relation: RelationData): void {
  let partdesc: PartitionDescData = null;
  // Create the PartitionDirectory infrastructure if we didn't already.
  if (root.glob.partition_directory === null) {
    root.glob.partition_directory = CreatePartitionDirectory(CurrentMemoryContext, true);
  }
  partdesc = PartitionDirectoryLookup(root.glob.partition_directory, relation);
  rel.part_scheme = find_partition_scheme(root, relation);
  rel.boundinfo = partdesc.boundinfo;
  rel.nparts = partdesc.nparts;
  set_baserel_partition_key_exprs(relation, rel);
  set_baserel_partition_constraint(relation, rel);
}

/**
 * find_partition_scheme
 *
 * Find or create a PartitionScheme for this Relation.
 */
export function find_partition_scheme(root: PlannerInfo, relation: RelationData): PartitionSchemeData {
  const partkey: PartitionKeyData = RelationGetPartitionKey(relation);
  let lc: ListCell = null;
  let partnatts: number = 0;
  let i: number = 0;
  let part_scheme: PartitionSchemeData = null;
  // A partitioned table should have a partition key.
  partnatts = partkey.partnatts;
  // Search for a matching partition scheme and return if found one.
  for (let lc__state = { l: root.part_schemes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    part_scheme = lc.ptr_value;
    // Match partitioning strategy and number of keys.
    if (partkey.strategy !== part_scheme.strategy >>> 0 || partnatts !== part_scheme.partnatts) {
      continue;
    }
    // Match partition key type properties.
    if (compareAs(partkey.partopfamily, "u32", part_scheme.partopfamily, "u32", 4 * partnatts) !== 0 || compareAs(partkey.partopcintype, "u32", part_scheme.partopcintype, "u32", 4 * partnatts) !== 0 || compareAs(partkey.partcollation, "u32", part_scheme.partcollation, "u32", 4 * partnatts) !== 0) {
      continue;
    }
    // Length and byval information should match when partopcintype
    // matches.
    // If partopfamily and partopcintype matched, must have the same
    // partition comparison functions.  Note that we cannot reliably
    // Assert the equality of function structs themselves for they might
    // be different across PartitionKey's, so just Assert for the function
    // OIDs.
    // Found matching partition scheme.
    return part_scheme;
  }
  // Did not find matching partition scheme. Create one copying relevant
  // information from the relcache. We need to copy the contents of the
  // array since the relcache entry may not survive after we have closed the
  // relation.
  part_scheme = new PartitionSchemeData();
  part_scheme.strategy = toInt8(partkey.strategy);
  part_scheme.partnatts = partkey.partnatts;
  part_scheme.partopfamily = numbers(Uint32Array, partnatts);
  copyNumbers(part_scheme.partopfamily, 0, partkey.partopfamily, 0, "u32", 4 * partnatts);
  part_scheme.partopcintype = numbers(Uint32Array, partnatts);
  copyNumbers(part_scheme.partopcintype, 0, partkey.partopcintype, 0, "u32", 4 * partnatts);
  part_scheme.partcollation = numbers(Uint32Array, partnatts);
  copyNumbers(part_scheme.partcollation, 0, partkey.partcollation, 0, "u32", 4 * partnatts);
  part_scheme.parttyplen = numbers(Int16Array, partnatts);
  copyNumbers(part_scheme.parttyplen, 0, partkey.parttyplen, 0, "i16", 2 * partnatts);
  part_scheme.parttypbyval = newArray(partnatts, false);
  copyAs(part_scheme.parttypbyval, "bool", partkey.parttypbyval, "bool", 1 * partnatts);
  part_scheme.partsupfunc = allocObjs(FmgrInfo, partnatts);
  for (i = 0; i < partnatts; i++) {
    fmgr_info_copy(FmgrInfo.at(part_scheme.partsupfunc, i), FmgrInfo.at(partkey.partsupfunc, i), CurrentMemoryContext);
  }
  // Add the partitioning scheme to PlannerInfo.
  root.part_schemes = lappend(root.part_schemes, part_scheme);
  return part_scheme;
}

/**
 * set_baserel_partition_key_exprs
 *
 * Builds partition key expressions for the given base relation and fills
 * rel->partexprs.
 */
export function set_baserel_partition_key_exprs(relation: RelationData, rel: RelOptInfo): void {
  const partkey: PartitionKeyData = RelationGetPartitionKey(relation);
  let partnatts: number = 0;
  let cnt: number = 0;
  let partexprs: Arr<List> = null;
  let lc: ListCell = null;
  const varno: Index = rel.relid;
  // A partitioned table should have a partition key.
  partnatts = partkey.partnatts;
  partexprs = newArray(partnatts, null);
  lc = list_head(partkey.partexprs);
  for (cnt = 0; cnt < partnatts; cnt++) {
    let partexpr: Expr = null;
    const attno: AttrNumber = partkey.partattrs[cnt];
    if (attno !== InvalidAttrNumber) {
      // Single column partition key is stored as a Var node.
      partexpr = makeVar(varno | 0, attno, partkey.parttypid[cnt], partkey.parttypmod[cnt], partkey.parttypcoll[cnt], 0);
    } else {
      if (lc === null) {
        throw elog(21, $c, 2864, 'set_baserel_partition_key_exprs')("wrong number of partition key expressions");
      }
      // Re-stamp the expression with given varno.
      partexpr = copyObjectImpl(lc.ptr_value);
      ChangeVarNodes(partexpr as any as Node, 1, varno | 0, 0);
      lc = lnext(partkey.partexprs, lc);
    }
    // Base relations have a single expression per key.
    partexprs[cnt] = list_make1_impl(T_List, list_make_ptr_cell(partexpr));
  }
  rel.partexprs = partexprs;
  // A base relation does not have nullable partition key expressions, since
  // no outer join is involved.  We still allocate an array of empty
  // expression lists to keep partition key expression handling code simple.
  // See build_joinrel_partition_info() and match_expr_to_partition_keys().
  rel.nullable_partexprs = newArray(partnatts, null);
}

/**
 * set_baserel_partition_constraint
 *
 * Builds the partition constraint for the given base relation and sets it
 * in the given RelOptInfo.  All Var nodes are restamped with the relid of the
 * given relation.
 */
export function set_baserel_partition_constraint(relation: RelationData, rel: RelOptInfo): void {
  let partconstr: List = null;
  if (rel.partition_qual) { // already done
    return;
  }
  // Run the partition quals through const-simplification similar to check
  // constraints.  We skip canonicalize_qual, though, because partition
  // quals should be in canonical form already; also, since the qual is in
  // implicit-AND format, we'd have to explicitly convert it to explicit-AND
  // format and back again.
  partconstr = RelationGetPartitionQual(relation);
  if (partconstr) {
    partconstr = expression_planner(partconstr as any as Expr) as any as List;
    if (rel.relid !== 1) {
      ChangeVarNodes(partconstr as any as Node, 1, rel.relid | 0, 0);
    }
    rel.partition_qual = partconstr;
  }
}
