// partition.c
//     Partitioning related data structures and functions.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//     src/backend/catalog/partition.c
import { build_attrmap_by_name } from '../access/common/attmap.ts';
import { heap_freetuple } from '../access/common/heaptuple.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open } from '../access/table/table.ts';
import { CatalogTupleUpdate } from './indexing.ts';
import { bms_is_member, bms_overlap } from '../nodes/bitmapset.ts';
import { lappend_oid, list_free, list_make1_impl } from '../nodes/list.ts';
import { makeBoolExpr, make_ands_explicit, make_ands_implicit } from '../nodes/makefuncs.ts';
import { canonicalize_qual } from '../optimizer/prep/prepqual.ts';
import { eval_const_expressions } from '../optimizer/util/clauses.ts';
import { pull_varattnos } from '../optimizer/util/var.ts';
import { map_variable_attnos } from '../rewrite/rewriteManip.ts';
import { RelationGetPartitionKey } from '../utils/cache/partcache.ts';
import { RelationGetIndexList } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy } from '../utils/cache/syscache.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELKIND_PARTITIONED_TABLE } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_inherits } from '../../include/catalog/pg_inherits.ts';
import { Anum_pg_inherits_inhrelid, Anum_pg_inherits_inhseqno, InheritsRelationId, InheritsRelidSeqnoIndexId } from '../../include/catalog/pg_inherits_d.ts';
import { FormData_pg_partitioned_table } from '../../include/catalog/pg_partitioned_table.ts';
import { PartitionedRelationId } from '../../include/catalog/pg_partitioned_table_d.ts';
import { PARTRELID, RELOID } from '../../include/catalog/syscache_ids.ts';
import { T_List } from '../../include/nodes/nodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_make_ptr_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { NOT_EXPR } from '../../include/nodes/primnodes.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessShareLock, RowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { get_partition_col_attnum, get_partition_exprs, get_partition_natts } from '../../include/utils/partcache.inline.ts';
import { Arr, allocArray, firstOf } from '../../runtime/c.ts';
import { Int32GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog } from '../../runtime/error.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { PartitionKeyData } from '../../include/utils/partcache.ts';
import type { RelationData } from '../../include/utils/rel.ts';

/** For error reports. */
const $c = 'partition.c';

/**
 * get_partition_parent
 *   Obtain direct parent of given relation
 *
 * Returns inheritance parent of a partition by scanning pg_inherits
 *
 * If the partition is in the process of being detached, an error is thrown,
 * unless even_if_detached is passed as true.
 *
 * Note: Because this function assumes that the relation whose OID is passed
 * as an argument will have precisely one parent, it should only be called
 * when it is known that the relation is a partition.
 */
export function get_partition_parent(relid: Oid, even_if_detached: boolean): Oid {
  let catalogRelation: RelationData = null;
  let result: Oid = 0;
  const detach_pending = [false];
  catalogRelation = table_open(InheritsRelationId, AccessShareLock);
  result = get_partition_parent_worker(catalogRelation, relid, detach_pending);
  if (result === 0) {
    throw elog(21, $c, 65, 'get_partition_parent')("could not find tuple for parent of relation %u", relid);
  }
  if (detach_pending[0] && !even_if_detached) {
    throw elog(21, $c, 68, 'get_partition_parent')("relation %u has no parent because it's being detached", relid);
  }
  table_close(catalogRelation, AccessShareLock);
  return result;
}

/**
 * get_partition_parent_worker
 *   Scan the pg_inherits relation to return the OID of the parent of the
 *   given relation
 *
 * If the partition is being detached, *detach_pending is set true (but the
 * original parent is still returned.)
 */
export function get_partition_parent_worker(inhRel: RelationData, relid: Oid, detach_pending: Arr<boolean>): Oid {
  let scan: SysScanDescData = null;
  let result: Oid = InvalidOid;
  let tuple: HeapTupleData = null;
  detach_pending[0] = false;
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(key[1], Anum_pg_inherits_inhseqno, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(1));
  scan = systable_beginscan(inhRel, InheritsRelidSeqnoIndexId, true, null, 2, firstOf(key));
  tuple = systable_getnext(scan);
  if (tuple !== null) {
    const form: FormData_pg_inherits = FormData_pg_inherits.of(GETSTRUCT(tuple));
    // Let caller know of partition being detached
    if (form.inhdetachpending) {
      detach_pending[0] = true;
    }
    result = form.inhparent;
  }
  systable_endscan(scan);
  return result;
}

/**
 * get_partition_ancestors
 *   Obtain ancestors of given relation
 *
 * Returns a list of ancestors of the given relation.  The list is ordered:
 * The first element is the immediate parent and the last one is the topmost
 * parent in the partition hierarchy.
 *
 * A partition pending concurrent detach is treated as having no parent. The
 * list can therefore be empty even if the relation is still marked as a
 * partition in pg_class. If an ancestor is pending detach, the list ends at
 * that ancestor.
 *
 * Note: Because this function assumes that the relation whose OID is passed
 * as an argument and each ancestor will have precisely one parent, it should
 * only be called when it is known that the relation is a partition.
 */
export function get_partition_ancestors(relid: Oid): List {
  const result = [null] as Arr<List>;
  let inhRel: RelationData = null;
  inhRel = table_open(InheritsRelationId, AccessShareLock);
  get_partition_ancestors_worker(inhRel, relid, result);
  table_close(inhRel, AccessShareLock);
  return result[0];
}

/**
 * get_partition_ancestors_worker
 *   recursive worker for get_partition_ancestors
 */
export function get_partition_ancestors_worker(inhRel: RelationData, relid: Oid, ancestors: Arr<List>): void {
  let parentOid: Oid = 0;
  const detach_pending = [false];
  // Recursion ends at the topmost level, ie., when there's no parent; also
  // when the partition is being detached.
  parentOid = get_partition_parent_worker(inhRel, relid, detach_pending);
  if (parentOid === InvalidOid || detach_pending[0]) {
    return;
  }
  ancestors[0] = lappend_oid(ancestors[0], parentOid);
  get_partition_ancestors_worker(inhRel, parentOid, ancestors);
}

/**
 * index_get_partition
 *   Return the OID of index of the given partition that is a child
 *   of the given index, or InvalidOid if there isn't one.
 */
export function index_get_partition(partition: RelationData, indexId: Oid): Oid {
  const idxlist: List = RelationGetIndexList(partition);
  let l: ListCell = null;
  for (let l__state = { l: idxlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const partIdx: Oid = l.oid_value;
    let tup: HeapTupleData = null;
    let classForm: FormData_pg_class = null;
    let ispartition: boolean = false;
    tup = SearchSysCache1(RELOID, ObjectIdGetDatum(partIdx));
    if (tup === null) {
      throw elog(21, $c, 195, 'index_get_partition')("cache lookup failed for relation %u", partIdx);
    }
    classForm = FormData_pg_class.of(GETSTRUCT(tup));
    ispartition = classForm.relispartition;
    ReleaseSysCache(tup);
    if (!ispartition) {
      continue;
    }
    if (get_partition_parent(partIdx, false) === indexId) {
      list_free(idxlist);
      return partIdx;
    }
  }
  list_free(idxlist);
  return InvalidOid;
}

/**
 * map_partition_varattnos - maps varattnos of all Vars in 'expr' (that have
 * varno 'fromrel_varno') from the attnums of 'from_rel' to the attnums of
 * 'to_rel', each of which may be either a leaf partition or a partitioned
 * table, but both of which must be from the same partitioning hierarchy.
 *
 * We need this because even though all of the same column names must be
 * present in all relations in the hierarchy, and they must also have the
 * same types, the attnums may be different.
 *
 * Note: this will work on any node tree, so really the argument and result
 * should be declared "Node *".  But a substantial majority of the callers
 * are working on Lists, so it's less messy to do the casts internally.
 */
export function map_partition_varattnos(expr: List, fromrel_varno: number, to_rel: RelationData, from_rel: RelationData): List {
  if (expr !== null) {
    let part_attmap: AttrMap = null;
    const found_whole_row = [false];
    part_attmap = build_attrmap_by_name(to_rel.rd_att, from_rel.rd_att, false);
    expr = map_variable_attnos(expr as any as Node, fromrel_varno, 0, part_attmap, to_rel.rd_rel.reltype, found_whole_row) as any as List;
    // Since we provided a to_rowtype, we may ignore found_whole_row.
  }
  return expr;
}

/**
 * Checks if any of the 'attnums' is a partition key attribute for rel
 *
 * Sets *used_in_expr if any of the 'attnums' is found to be referenced in some
 * partition key expression.  It's possible for a column to be both used
 * directly and as part of an expression; if that happens, *used_in_expr may
 * end up as either true or false.  That's OK for current uses of this
 * function, because *used_in_expr is only used to tailor the error message
 * text.
 */
export function has_partition_attrs(rel: RelationData, attnums: Bitmapset, used_in_expr: Arr<boolean>): boolean {
  let key: PartitionKeyData = null;
  let partnatts: number = 0;
  let partexprs: List = null;
  let partexprs_item: ListCell = null;
  let i: number = 0;
  if (attnums === null || rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    return false;
  }
  key = RelationGetPartitionKey(rel);
  partnatts = get_partition_natts(key);
  partexprs = get_partition_exprs(key);
  partexprs_item = list_head(partexprs);
  for (i = 0; i < partnatts; i++) {
    const partattno: AttrNumber = get_partition_col_attnum(key, i);
    if (partattno !== 0) {
      if (bms_is_member(partattno - FirstLowInvalidHeapAttributeNumber, attnums)) {
        if (used_in_expr) {
          used_in_expr[0] = false;
        }
        return true;
      }
    } else {
      // Arbitrary expression
      const expr: Node = partexprs_item.ptr_value;
      const expr_attrs = [null] as Arr<Bitmapset>;
      // Find all attributes referenced
      pull_varattnos(expr, 1, expr_attrs);
      partexprs_item = lnext(partexprs, partexprs_item);
      if (bms_overlap(attnums, expr_attrs[0])) {
        if (used_in_expr) {
          used_in_expr[0] = true;
        }
        return true;
      }
    }
  }
  return false;
}

/**
 * get_default_partition_oid
 *
 * Given a relation OID, return the OID of the default partition, if one
 * exists.  Use get_default_oid_from_partdesc where possible, for
 * efficiency.
 */
export function get_default_partition_oid(parentId: Oid): Oid {
  let tuple: HeapTupleData = null;
  let defaultPartId: Oid = InvalidOid;
  tuple = SearchSysCache1(PARTRELID, ObjectIdGetDatum(parentId));
  if (tuple !== null) {
    let part_table_form: FormData_pg_partitioned_table = null;
    part_table_form = FormData_pg_partitioned_table.of(GETSTRUCT(tuple));
    defaultPartId = part_table_form.partdefid;
    ReleaseSysCache(tuple);
  }
  return defaultPartId;
}

/**
 * update_default_partition_oid
 *
 * Update pg_partitioned_table.partdefid with a new default partition OID.
 */
export function update_default_partition_oid(parentId: Oid, defaultPartId: Oid): void {
  let tuple: HeapTupleData = null;
  let pg_partitioned_table: RelationData = null;
  let part_table_form: FormData_pg_partitioned_table = null;
  pg_partitioned_table = table_open(PartitionedRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(PARTRELID, ObjectIdGetDatum(parentId), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 356, 'update_default_partition_oid')("cache lookup failed for partition key of relation %u", parentId);
  }
  part_table_form = FormData_pg_partitioned_table.of(GETSTRUCT(tuple));
  part_table_form.partdefid = defaultPartId;
  CatalogTupleUpdate(pg_partitioned_table, tuple.t_self, tuple);
  heap_freetuple(tuple);
  table_close(pg_partitioned_table, RowExclusiveLock);
}

/**
 * get_proposed_default_constraint
 *
 * This function returns the negation of new_part_constraints, which
 * would be an integral part of the default partition constraints after
 * addition of the partition to which the new_part_constraints belongs.
 */
export function get_proposed_default_constraint(new_part_constraints: List): List {
  let defPartConstraint: Expr = null;
  defPartConstraint = make_ands_explicit(new_part_constraints);
  // Derive the partition constraints of default partition by negating the
  // given partition constraints. The partition constraint never evaluates
  // to NULL, so negating it like this is safe.
  defPartConstraint = makeBoolExpr(NOT_EXPR, list_make1_impl(T_List, list_make_ptr_cell(defPartConstraint)), -1);
  // Simplify, to put the negated expression into canonical form
  defPartConstraint = eval_const_expressions(null, defPartConstraint as any as Node) as any as Expr;
  defPartConstraint = canonicalize_qual(defPartConstraint, true);
  return make_ands_implicit(defPartConstraint);
}
