// partcache.c
//   Support routines for manipulating partition information cached in
//   relcache
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//     src/backend/utils/cache/partcache.c
import { relation_close, relation_open } from '../../access/common/relation.ts';
import { get_partition_parent, map_partition_varattnos } from '../../catalog/partition.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { list_concat } from '../../nodes/list.ts';
import { makeBoolExpr } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, fix_opfuncids } from '../../nodes/nodeFuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { eval_const_expressions } from '../../optimizer/util/clauses.ts';
import { get_qual_from_partbound } from '../../partitioning/partbounds.ts';
import { format_type_be } from '../adt/format_type.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { get_opfamily_proc, get_rel_relispartition, get_typlenbyvalalign } from './lsyscache.ts';
import { ReleaseSysCache, SearchSysCache1, SysCacheGetAttr, SysCacheGetAttrNotNull } from './syscache.ts';
import { errcode, errmsg } from '../error/elog.ts';
import { fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { CacheMemoryContext, CurTransactionContext, MemoryContextSetIdentifier, MemoryContextSetParent, MemoryContextStrdup } from '../mmgr/mcxt.ts';
import { HASHEXTENDED_PROC } from '../../../include/access/hash.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { BTORDER_PROC } from '../../../include/access/nbtree.ts';
import { TupleDescAttr } from '../../../include/access/tupdesc.inline.ts';
import { oidvector } from '../../../include/c.ts';
import { Anum_pg_class_relpartbound, RELKIND_PARTITIONED_TABLE } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { FormData_pg_partitioned_table } from '../../../include/catalog/pg_partitioned_table.ts';
import { Anum_pg_partitioned_table_partclass, Anum_pg_partitioned_table_partcollation, Anum_pg_partitioned_table_partexprs } from '../../../include/catalog/pg_partitioned_table_d.ts';
import { CLAOID, PARTRELID, RELOID } from '../../../include/catalog/syscache_ids.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { PARTITION_STRATEGY_HASH, PARTITION_STRATEGY_LIST, PARTITION_STRATEGY_RANGE } from '../../../include/nodes/parsenodes.ts';
import { list_head, list_length, list_nth_cell, lnext } from '../../../include/nodes/pg_list.inline.ts';
import { AND_EXPR } from '../../../include/nodes/primnodes.ts';
import { AccessShareLock, NoLock } from '../../../include/storage/lockdefs.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { PartitionKeyData } from '../../../include/utils/partcache.ts';
import { $, Arr, Datum, Ptr, allocObjs, copyNumbers, newArray, numbers, subArr, toInt16 } from '../../../runtime/c.ts';
import { DatumGetPointer, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { AllocSetContextCreateInternal, palloc0_mul, pfree } from '../../../runtime/memory.ts';
import { check_stack_depth } from '../../../runtime/sys.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { PartitionBoundSpec } from '../../../include/nodes/parsenodes.ts';
import type { List, ListCell } from '../../../include/nodes/pg_list.ts';
import type { Expr } from '../../../include/nodes/primnodes.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RelationData } from '../../../include/utils/rel.ts';

/** For error reports. */
const $c = 'partcache.c';

/**
 * RelationGetPartitionKey -- get partition key, if relation is partitioned
 *
 * Note: partition keys are not allowed to change after the partitioned rel
 * is created.  RelationClearRelation knows this and preserves rd_partkey
 * across relcache rebuilds, as long as the relation is open.  Therefore,
 * even though we hand back a direct pointer into the relcache entry, it's
 * safe for callers to continue to use that pointer as long as they hold
 * the relation open.
 */
export function RelationGetPartitionKey(rel: RelationData): PartitionKeyData {
  if (rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    return null;
  }
  if (rel.rd_partkey === null) {
    RelationBuildPartitionKey(rel);
  }
  return rel.rd_partkey;
}

/**
 * RelationBuildPartitionKey
 *   Build partition key data of relation, and attach to relcache
 *
 * Partitioning key data is a complex structure; to avoid complicated logic to
 * free individual elements whenever the relcache entry is flushed, we give it
 * its own memory context, a child of CacheMemoryContext, which can easily be
 * deleted on its own.  To avoid leaking memory in that context in case of an
 * error partway through this function, the context is initially created as a
 * child of CurTransactionContext and only re-parented to CacheMemoryContext
 * at the end, when no further errors are possible.  Also, we don't make this
 * context the current context except in very brief code sections, out of fear
 * that some of our callees allocate memory on their own which would be leaked
 * permanently.
 */
export function RelationBuildPartitionKey(relation: RelationData): void {
  let form: FormData_pg_partitioned_table = null;
  let tuple: HeapTupleData = null;
  const isnull = [false];
  let i: number = 0;
  let key: PartitionKeyData = null;
  let attrs: Arr<AttrNumber> = null;
  let opclass: oidvector = null;
  let collation: oidvector = null;
  let partexprs_item: ListCell = null;
  let datum: Datum = 0;
  let partkeycxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let procnum: number = 0;
  tuple = SearchSysCache1(PARTRELID, ObjectIdGetDatum(relation.rd_id));
  if (tuple === null) {
    throw elog(21, $c, 98, 'RelationBuildPartitionKey')("cache lookup failed for partition key of relation %u", relation.rd_id);
  }
  partkeycxt = AllocSetContextCreateInternal(CurTransactionContext, $("partition key"), 0, 1024, 8192);
  MemoryContextSetIdentifier(partkeycxt, MemoryContextStrdup(partkeycxt, relation.rd_rel.relname.data));
  key = new PartitionKeyData();
  // Fixed-length attributes
  form = FormData_pg_partitioned_table.of(GETSTRUCT(tuple));
  key.strategy = form.partstrat >>> 0;
  key.partnatts = form.partnatts;
  // Validate partition strategy code
  if (key.strategy !== PARTITION_STRATEGY_LIST && key.strategy !== PARTITION_STRATEGY_RANGE && key.strategy !== PARTITION_STRATEGY_HASH) {
    throw elog(21, $c, 119, 'RelationBuildPartitionKey')("invalid partition strategy \"%c\"", key.strategy);
  }
  // We can rely on the first variable-length attribute being mapped to the
  // relevant field of the catalog's C struct, because all previous
  // attributes are non-nullable and fixed-length.
  attrs = form.partattrs.values;
  // But use the hard way to retrieve further variable-length attributes
  // Operator class
  datum = SysCacheGetAttrNotNull(PARTRELID, tuple, Anum_pg_partitioned_table_partclass);
  opclass = oidvector.of(DatumGetPointer(datum));
  // Collation
  datum = SysCacheGetAttrNotNull(PARTRELID, tuple, Anum_pg_partitioned_table_partcollation);
  collation = oidvector.of(DatumGetPointer(datum));
  // Expressions
  datum = SysCacheGetAttr(PARTRELID, tuple, Anum_pg_partitioned_table_partexprs, isnull);
  if (!isnull[0]) {
    let exprString: Ptr = null;
    let expr: Node = null;
    exprString = text_to_cstring(DatumGetPointer(datum));
    expr = stringToNode(exprString);
    pfree(exprString);
    // Run the expressions through const-simplification since the planner
    // will be comparing them to similarly-processed qual clause operands,
    // and may fail to detect valid matches without this step; fix
    // opfuncids while at it.  We don't need to bother with
    // canonicalize_qual() though, because partition expressions should be
    // in canonical form already (ie, no need for OR-merging or constant
    // elimination).
    expr = eval_const_expressions(null, expr);
    fix_opfuncids(expr);
    oldcxt = MemoryContextSwitchTo(partkeycxt);
    key.partexprs = copyObjectImpl(expr);
    MemoryContextSwitchTo(oldcxt);
  }
  // Allocate assorted arrays in the partkeycxt, which we'll fill below
  oldcxt = MemoryContextSwitchTo(partkeycxt);
  key.partattrs = numbers(Int16Array, key.partnatts);
  key.partopfamily = numbers(Uint32Array, key.partnatts);
  key.partopcintype = numbers(Uint32Array, key.partnatts);
  key.partsupfunc = allocObjs(FmgrInfo, key.partnatts);
  key.partcollation = numbers(Uint32Array, key.partnatts);
  key.parttypid = numbers(Uint32Array, key.partnatts);
  key.parttypmod = numbers(Int32Array, key.partnatts);
  key.parttyplen = numbers(Int16Array, key.partnatts);
  key.parttypbyval = newArray(key.partnatts, false);
  key.parttypalign = palloc0_mul(1, key.partnatts);
  key.parttypcoll = numbers(Uint32Array, key.partnatts);
  MemoryContextSwitchTo(oldcxt);
  // determine support function number to search for
  procnum = toInt16(key.strategy === PARTITION_STRATEGY_HASH ? HASHEXTENDED_PROC : BTORDER_PROC);
  // Copy partattrs and fill other per-attribute info
  copyNumbers(key.partattrs, 0, attrs, 0, "i16", key.partnatts * 2);
  partexprs_item = list_head(key.partexprs);
  for (i = 0; i < key.partnatts; i++) {
    const attno: AttrNumber = key.partattrs[i];
    let opclasstup: HeapTupleData = null;
    let opclassform: FormData_pg_opclass = null;
    let funcid: Oid = 0;
    // Collect opfamily information
    opclasstup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass.values$at(i)));
    if (opclasstup === null) {
      throw elog(21, $c, 202, 'RelationBuildPartitionKey')("cache lookup failed for opclass %u", opclass.values$at(i));
    }
    opclassform = FormData_pg_opclass.of(GETSTRUCT(opclasstup));
    key.partopfamily[i] = opclassform.opcfamily;
    key.partopcintype[i] = opclassform.opcintype;
    // Get a support function for the specified opfamily and datatypes
    funcid = get_opfamily_proc(opclassform.opcfamily, opclassform.opcintype, opclassform.opcintype, procnum);
    if (funcid === 0) {
      throw ereport(21, $c, 214, 'RelationBuildPartitionKey')(errcode(117833860), errmsg("operator class \"%s\" of access method %s is missing support function %d for type %s", opclassform.opcname.data, key.strategy === PARTITION_STRATEGY_HASH ? $("hash") : $("btree"), procnum, format_type_be(opclassform.opcintype)));
    }
    fmgr_info_cxt(funcid, FmgrInfo.at(key.partsupfunc, i), partkeycxt);
    // Collation
    key.partcollation[i] = collation.values$at(i);
    // Collect type information
    if (attno !== 0) {
      const att: FormData_pg_attribute = TupleDescAttr(relation.rd_att, attno - 1);
      key.parttypid[i] = att.atttypid;
      key.parttypmod[i] = att.atttypmod;
      key.parttypcoll[i] = att.attcollation;
    } else {
      if (partexprs_item === null) {
        throw elog(21, $c, 240, 'RelationBuildPartitionKey')("wrong number of partition key expressions");
      }
      key.parttypid[i] = exprType(partexprs_item.ptr_value);
      key.parttypmod[i] = exprTypmod(partexprs_item.ptr_value);
      key.parttypcoll[i] = exprCollation(partexprs_item.ptr_value);
      partexprs_item = lnext(key.partexprs, partexprs_item);
    }
    get_typlenbyvalalign(key.parttypid[i], subArr(key.parttyplen, i), subArr(key.parttypbyval, i), key.parttypalign.$add(i));
    ReleaseSysCache(opclasstup);
  }
  ReleaseSysCache(tuple);
  // Assert that we're not leaking any old data during assignments below
  // Success --- reparent our context and make the relcache point to the
  // newly constructed key
  MemoryContextSetParent(partkeycxt, CacheMemoryContext);
  relation.rd_partkeycxt = partkeycxt;
  relation.rd_partkey = key;
}

/**
 * RelationGetPartitionQual
 *
 * Returns a list of partition quals
 */
export function RelationGetPartitionQual(rel: RelationData): List {
  // Quick exit
  if (!rel.rd_rel.relispartition) {
    return null;
  }
  return generate_partition_qual(rel);
}

/**
 * get_partition_qual_relid
 *
 * Returns an expression tree describing the passed-in relation's partition
 * constraint.
 *
 * If the relation is not found, or is not a partition, or there is no
 * partition constraint, return NULL.  We must guard against the first two
 * cases because this supports a SQL function that could be passed any OID.
 * The last case can happen even if relispartition is true, when a default
 * partition is the only partition.
 */
export function get_partition_qual_relid(relid: Oid): Expr {
  let result: Expr = null;
  // Do the work only if this relation exists and is a partition.
  if (get_rel_relispartition(relid)) {
    const rel: RelationData = relation_open(relid, AccessShareLock);
    let and_args: List = null;
    and_args = generate_partition_qual(rel);
    // Convert implicit-AND list format to boolean expression
    if (and_args === null) {
      result = null;
    } else if (list_length(and_args) > 1) {
      result = makeBoolExpr(AND_EXPR, and_args, -1);
    } else {
      result = list_nth_cell(and_args, 0).ptr_value;
    }
    // Keep the lock, to allow safe deparsing against the rel by caller.
    relation_close(rel, NoLock);
  }
  return result;
}

/**
 * generate_partition_qual
 *
 * Generate partition predicate from rel's partition bound expression. The
 * function returns a NIL list if there is no predicate.
 *
 * We cache a copy of the result in the relcache entry, after constructing
 * it using the caller's context.  This approach avoids leaking any data
 * into long-lived cache contexts, especially if we fail partway through.
 */
export function generate_partition_qual(rel: RelationData): List {
  let tuple: HeapTupleData = null;
  let oldcxt: MemoryContextData = null;
  let boundDatum: Datum = 0;
  const isnull = [false];
  let my_qual: List = null;
  let result: List = null;
  let parentrelid: Oid = 0;
  let parent: RelationData = null;
  // Guard against stack overflow due to overly deep partition tree
  check_stack_depth();
  // If we already cached the result, just return a copy
  if (rel.rd_partcheckvalid) {
    return copyObjectImpl(rel.rd_partcheck);
  }
  // Grab at least an AccessShareLock on the parent table.  Must do this
  // even if the partition has been partially detached, because transactions
  // concurrent with the detach might still be trying to use a partition
  // descriptor that includes it.
  parentrelid = get_partition_parent(rel.rd_id, true);
  parent = relation_open(parentrelid, AccessShareLock);
  // Get pg_class.relpartbound
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(rel.rd_id));
  if (tuple === null) {
    throw elog(21, $c, 368, 'generate_partition_qual')("cache lookup failed for relation %u", rel.rd_id);
  }
  boundDatum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_relpartbound, isnull);
  if (!isnull[0]) {
    let bound: PartitionBoundSpec = null;
    bound = stringToNode(text_to_cstring(DatumGetPointer(boundDatum)));
    my_qual = get_qual_from_partbound(parent, bound);
  }
  ReleaseSysCache(tuple);
  // Add the parent's quals to the list (if any)
  if (parent.rd_rel.relispartition) {
    result = list_concat(generate_partition_qual(parent), my_qual);
  } else {
    result = my_qual;
  }
  // Change Vars to have partition's attnos instead of the parent's. We do
  // this after we concatenate the parent's quals, because we want every Var
  // in it to bear this relation's attnos. It's safe to assume varno = 1
  // here.
  result = map_partition_varattnos(result, 1, rel, parent);
  // Assert that we're not leaking any old data during assignments below
  // Save a copy in the relcache.  The order of these operations is fairly
  // critical to avoid memory leaks and ensure that we don't leave a corrupt
  // relcache entry if we fail partway through copyObject.
  //
  // If, as is definitely possible, the partcheck list is NIL, then we do
  // not need to make a context to hold it.
  if (result !== null) {
    rel.rd_partcheckcxt = AllocSetContextCreateInternal(CacheMemoryContext, $("partition constraint"), 0, 1024, 8192);
    MemoryContextSetIdentifier(rel.rd_partcheckcxt, MemoryContextStrdup(rel.rd_partcheckcxt, rel.rd_rel.relname.data));
    oldcxt = MemoryContextSwitchTo(rel.rd_partcheckcxt);
    rel.rd_partcheck = copyObjectImpl(result);
    MemoryContextSwitchTo(oldcxt);
  } else {
    rel.rd_partcheck = null;
  }
  rel.rd_partcheckvalid = true;
  // Keep the parent locked until commit
  relation_close(parent, NoLock);
  // Return the working copy to the caller
  return result;
}
