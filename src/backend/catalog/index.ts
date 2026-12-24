// index.c
//   code to create and destroy POSTGRES index relations
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/catalog/index.c
//
//
// INTERFACE ROUTINES
//   index_create()      - Create a cataloged index relation
//   index_drop()      - Removes index relation from catalogs
//   BuildIndexInfo()    - Prepare to insert index tuples
//   FormIndexDatum()    - Construct datum vector for one index tuple
import { heap_attisnull, heap_copytuple, heap_form_tuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { CreateTemplateTupleDesc, TupleDescFinalize, populate_compact_attribute } from '../access/common/tupdesc.ts';
import { visibilitymap_count } from '../access/heap/visibilitymap.ts';
import { GetIndexAmRoutineByAmId, IndexAmTranslateCompareType } from '../access/index/amapi.ts';
import { systable_beginscan, systable_endscan, systable_getnext, systable_inplace_update_begin, systable_inplace_update_cancel, systable_inplace_update_finish } from '../access/index/genam.ts';
import { index_bulk_delete, index_close, index_insert_cleanup, index_opclass_options, index_open, try_index_open } from '../access/index/indexam.ts';
import { table_close, table_open, try_table_open } from '../access/table/table.ts';
import { table_slot_create } from '../access/table/tableam.ts';
import { CommandCounterIncrement, CommitTransactionCommand, GetCurrentTransactionNestLevel, GetTopTransactionIdIfAny, IsInParallelMode, StartTransactionCommand } from '../access/transam/xact.ts';
import { index_register } from '../bootstrap/bootstrap.ts';
import { GetNewRelFileNumber, IsCatalogRelation, IsSystemRelation, IsToastNamespace } from './catalog.ts';
import { add_exact_object_address, free_object_addresses, new_object_addresses, recordDependencyOnSingleRelExpr, record_object_address_dependencies } from './dependency.ts';
import { CheckAttributeType, CopyStatistics, DeleteAttributeTuples, DeleteRelationTuple, InsertPgAttributeTuples, InsertPgClassTuple, RemoveStatistics, heap_create } from './heap.ts';
import { CatalogCloseIndexes, CatalogOpenIndexes, CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from './indexing.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from './objectaccess.ts';
import { InvalidObjectAddress } from './objectaddress.ts';
import { get_partition_ancestors } from './partition.ts';
import { ConstraintNameIsUsed, CreateConstraintEntry } from './pg_constraint.ts';
import { changeDependenciesOf, changeDependenciesOn, deleteDependencyRecordsForClass, get_index_constraint, get_index_ref_constraints, recordDependencyOn } from './pg_depend.ts';
import { DeleteInheritsTuple, StoreSingleInheritance } from './pg_inherits.ts';
import { RelationDropStorage, log_smgrcreate } from './storage.ts';
import { EventTriggerCollectSimpleCommand } from '../commands/event_trigger.ts';
import { CheckRelationTableSpaceMove, CheckTableNotInUse, SetRelationHasSubclass, SetRelationTableSpace } from '../commands/tablecmds.ts';
import { CreateTrigger } from '../commands/trigger.ts';
import { ExecPrepareExprList, ExecPrepareQual } from '../executor/execExpr.ts';
import { check_exclusion_constraint } from '../executor/execIndexing.ts';
import { ExecDropSingleTupleTableSlot } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_oid, list_copy, list_delete_oid, list_free, list_member_oid } from '../nodes/list.ts';
import { makeIndexInfo, make_ands_explicit, make_ands_implicit } from '../nodes/makefuncs.ts';
import { exprType, exprTypmod } from '../nodes/nodeFuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { plan_create_index_workers } from '../optimizer/plan/planner.ts';
import { SystemFuncName } from '../parser/gram.ts';
import { AutoVacuumingActive } from '../postmaster/autovacuum.ts';
import { map_variable_attnos } from '../rewrite/rewriteManip.ts';
import { RelationGetNumberOfBlocksInFork } from '../storage/buffer/bufmgr.ts';
import { LockRelation, LockRelationIdForSession, LockRelationOid, UnlockRelationIdForSession, WaitForLockers } from '../storage/lmgr/lmgr.ts';
import { TransferPredicateLocksToHeapRelation } from '../storage/lmgr/predicate.ts';
import { smgrcreate, smgrexists } from '../storage/smgr/smgr.ts';
import { pgstat_progress_end_command, pgstat_progress_start_command, pgstat_progress_update_multi_param, pgstat_progress_update_param } from '../utils/activity/backend_progress.ts';
import { pgstat_copy_relation_stats, pgstat_drop_relation } from '../utils/activity/pgstat_relation.ts';
import { buildint2vector } from '../utils/adt/int.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { buildoidvector } from '../utils/adt/oid.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelcache, CacheInvalidateRelcacheByTuple } from '../utils/cache/inval.ts';
import { get_attoptions, get_base_element_type, get_collation_isdeterministic, get_index_isvalid, get_namespace_name, get_opcode, get_opfamily_member, get_rel_name, get_rel_namespace, get_rel_relispartition, get_relname_relid } from '../utils/cache/lsyscache.ts';
import { RelationAssumeNewRelfilelocator, RelationForgetRelation, RelationGetDummyIndexExpressions, RelationGetExclusionInfo, RelationGetIndexExpressions, RelationGetIndexList, RelationGetIndexPredicate, RelationInitIndexAccessInfo, RelationSetNewRelfilenumber } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheCopy, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { errcode, errdetail_internal, errmsg, errmsg_internal } from '../utils/error/elog.ts';
import { IsBinaryUpgrade, maintenance_work_mem } from '../utils/init/globals.ts';
import { GetUserIdAndSecContext, Mode, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, RestrictSearchPath } from '../utils/misc/guc.ts';
import { pg_rusage_init, pg_rusage_show } from '../utils/misc/pg_rusage.ts';
import { MemoryContextReset, TopMemoryContext, mul_size } from '../utils/mmgr/mcxt.ts';
import { tuplesort_end, tuplesort_performsort } from '../utils/sort/tuplesort.ts';
import { tuplesort_begin_datum, tuplesort_putdatum } from '../utils/sort/tuplesortvariants.ts';
import { GetLatestSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, RegisterSnapshot, UnregisterSnapshot } from '../utils/time/snapmgr.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { COMPARE_EQ } from '../../include/access/cmptype.ts';
import { IndexVacuumInfo } from '../../include/access/genam.ts';
import { GETSTRUCT } from '../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { table_beginscan_strat, table_endscan, table_index_validate_scan, table_scan_getnextslot } from '../../include/access/tableam.inline.ts';
import { InvalidCompressionMethod } from '../../include/access/toast_compression.ts';
import { InvalidTransactionId } from '../../include/access/transam.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { int2vector, oidvector } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL, DEPENDENCY_PARTITION_PRI, DEPENDENCY_PARTITION_SEC } from '../../include/catalog/dependency.ts';
import { INDEX_CONSTR_CREATE_DEFERRABLE, INDEX_CONSTR_CREATE_INIT_DEFERRED, INDEX_CONSTR_CREATE_MARK_AS_PRIMARY, INDEX_CONSTR_CREATE_REMOVE_OLD_DEPS, INDEX_CONSTR_CREATE_UPDATE_INDEX, INDEX_CONSTR_CREATE_WITHOUT_OVERLAPS, INDEX_CREATE_ADD_CONSTRAINT, INDEX_CREATE_CONCURRENT, INDEX_CREATE_DEFERRABLE, INDEX_CREATE_IF_NOT_EXISTS, INDEX_CREATE_INVALID, INDEX_CREATE_IS_PRIMARY, INDEX_CREATE_PARTITIONED, INDEX_CREATE_SET_READY, INDEX_CREATE_SET_VALID, INDEX_CREATE_SKIP_BUILD, INDEX_CREATE_SUPPRESS_PROGRESS, INDEX_DROP_CLEAR_VALID, INDEX_DROP_SET_DEAD, REINDEXOPT_MISSING_OK, REINDEXOPT_REPORT_PROGRESS, REINDEXOPT_VERBOSE, REINDEX_REL_CHECK_CONSTRAINTS, REINDEX_REL_FORCE_INDEXES_PERMANENT, REINDEX_REL_FORCE_INDEXES_UNLOGGED, REINDEX_REL_PROCESS_TOAST, REINDEX_REL_SUPPRESS_INDEX_USE, ReindexParams, ValidateIndexState } from '../../include/catalog/index.ts';
import { itemptr_encode } from '../../include/catalog/index.inline.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { FormData_pg_attribute, FormExtraData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { Anum_pg_attribute_attstattarget, AttributeRelationId } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_oid, Anum_pg_class_reloptions, ClassOidIndexId, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_TOASTVALUE, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_UNLOGGED, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { CONSTRAINT_RELATION, FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { CONSTRAINT_EXCLUSION, CONSTRAINT_PRIMARY, CONSTRAINT_UNIQUE, ConstraintRelationId } from '../../include/catalog/pg_constraint_d.ts';
import { Anum_pg_description_classoid, Anum_pg_description_objoid, Anum_pg_description_objsubid, DescriptionObjIndexId, DescriptionRelationId } from '../../include/catalog/pg_description_d.ts';
import { FormData_pg_index } from '../../include/catalog/pg_index.ts';
import { Anum_pg_index_indcheckxmin, Anum_pg_index_indclass, Anum_pg_index_indcollation, Anum_pg_index_indexprs, Anum_pg_index_indexrelid, Anum_pg_index_indimmediate, Anum_pg_index_indisclustered, Anum_pg_index_indisexclusion, Anum_pg_index_indislive, Anum_pg_index_indisprimary, Anum_pg_index_indisready, Anum_pg_index_indisreplident, Anum_pg_index_indisunique, Anum_pg_index_indisvalid, Anum_pg_index_indkey, Anum_pg_index_indnatts, Anum_pg_index_indnkeyatts, Anum_pg_index_indnullsnotdistinct, Anum_pg_index_indoption, Anum_pg_index_indpred, Anum_pg_index_indrelid, IndexRelationId } from '../../include/catalog/pg_index_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { BPCHAR_BTREE_PATTERN_OPS_OID, TEXT_BTREE_PATTERN_OPS_OID, VARCHAR_BTREE_PATTERN_OPS_OID } from '../../include/catalog/pg_opclass_d.ts';
import { Int8LessOperator } from '../../include/catalog/pg_operator_d.ts';
import { GLOBALTABLESPACE_OID } from '../../include/catalog/pg_tablespace_d.ts';
import { FormData_pg_trigger } from '../../include/catalog/pg_trigger.ts';
import { Anum_pg_trigger_tgconstraint, TRIGGER_TYPE_AFTER, TRIGGER_TYPE_INSERT, TRIGGER_TYPE_UPDATE, TriggerConstraintIndexId, TriggerRelationId } from '../../include/catalog/pg_trigger_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { ANYARRAYOID, ANYELEMENTOID, INT8OID } from '../../include/catalog/pg_type_d.ts';
import { ATTNUM, CLAOID, CONSTROID, INDEXRELID, RELOID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { PROGRESS_CREATEIDX_ACCESS_METHOD_OID, PROGRESS_CREATEIDX_COMMAND, PROGRESS_CREATEIDX_COMMAND_REINDEX, PROGRESS_CREATEIDX_INDEX_OID, PROGRESS_CREATEIDX_PHASE, PROGRESS_CREATEIDX_PHASE_BUILD, PROGRESS_CREATEIDX_PHASE_VALIDATE_IDXSCAN, PROGRESS_CREATEIDX_PHASE_VALIDATE_SORT, PROGRESS_CREATEIDX_PHASE_VALIDATE_TABLESCAN, PROGRESS_CREATEIDX_SUBPHASE, PROGRESS_CREATEIDX_SUBPHASE_INITIALIZE, PROGRESS_CREATEIDX_TUPLES_DONE, PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_REPACK_INDEX_REBUILD_COUNT, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL } from '../../include/commands/progress.ts';
import { INIT_FORKNUM, InvalidRelFileNumber, MAIN_FORKNUM } from '../../include/common/relpath.ts';
import { ExecEvalExprSwitchContext, ExecQual } from '../../include/executor/executor.inline.ts';
import { slot_getattr, slot_getsysattr } from '../../include/executor/tuptable.inline.ts';
import { BootstrapProcessing, NormalProcessing, SECURITY_RESTRICTED_OPERATION } from '../../include/miscadmin.ts';
import { T_CreateTrigStmt } from '../../include/nodes/nodes.ts';
import { CreateTrigStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_head, list_length, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { INDEX_MAX_KEYS } from '../../include/pg_config_manual.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { AccessExclusiveLock, NoLock, RowExclusiveLock, ShareLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { LOCKTAG, LOCKTAG_RELATION } from '../../include/storage/locktag.ts';
import { PROGRESS_COMMAND_CREATE_INDEX } from '../../include/utils/backend_progress.ts';
import { DEBUG2 } from '../../include/utils/elog.ts';
import { F_INT4EQ, F_OIDEQ } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { PGRUsage } from '../../include/utils/pg_rusage.ts';
import { LockRelId, StdRdOptions } from '../../include/utils/rel.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { TUPLESORT_NONE } from '../../include/utils/tuplesort.ts';
import { $, Arr, Datum, Mem, Ptr, View, allocArray, allocObjs, allocator, arrIn, asView, assignAs, cloneAs, firstOf, makeNode, memset, newArray, numbers, padArray, reserve, reserved, setArr, setPlain, sizeof, toInt16, toInt8 } from '../../runtime/c.ts';
import { BoolGetDatum, DatumGetPointer, Int16GetDatum, Int32GetDatum, Int64GetDatum, ObjectIdGetDatum } from '../../runtime/datum.ts';
import { elog, ereport } from '../../runtime/error.ts';
import { pfree } from '../../runtime/memory.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import type { ObjectAddresses } from './dependency.ts';
import type { IndexAmRoutine } from '../../include/access/amapi.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { IndexBuildResult } from '../../include/access/genam.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { MultiXactId, TransactionId } from '../../include/c.ts';
import type { IndexStateFlagsAction } from '../../include/catalog/index.ts';
import type { RelFileNumber } from '../../include/common/relpath.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EState, ExprContext, ExprState, IndexInfo, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { Node } from '../../include/nodes/nodes.ts';
import type { IndexStmt, ReindexStmt } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr } from '../../include/nodes/primnodes.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { BlockNumber } from '../../include/storage/block.ts';
import type { ItemPointerData } from '../../include/storage/itemptr.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';

/**
 * Pointer-free representation of variables used when reindexing system
 * catalogs; we use this to propagate those values to parallel workers.
 */
export class SerializedReindexState extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get currentlyReindexedHeap(): Oid { return this.$m.getU32(this.$o); }
  set currentlyReindexedHeap(v: Oid) { this.$m.setU32(this.$o, v); }
  get currentlyReindexedIndex(): Oid { return this.$m.getU32(this.$o + 4); }
  set currentlyReindexedIndex(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  get numPendingReindexedIndexes(): number { return this.$m.getI32(this.$o + 8); }
  set numPendingReindexedIndexes(v: number) { this.$m.setI32(this.$o + 8, v); }
  pendingReindexedIndexes$at(i: number): Oid { return this.$m.getU32(this.$o + 12 + i * 4); }
  pendingReindexedIndexes$put(i: number, v: Oid): Oid { this.$m.setU32(this.$o + 12 + i * 4, v); return v; }
  get pendingReindexedIndexes(): Arr<Oid> { return arrIn(this.$m, this.$o + 12, "u32", -1) as any; }
  set pendingReindexedIndexes(v: Arr<Oid>) { setArr(this.pendingReindexedIndexes, v, -1); }
  static of(p: any): SerializedReindexState { return p === null || p.constructor === SerializedReindexState ? p : p.$m !== undefined ? new SerializedReindexState(p.$m, p.$o) : asView(SerializedReindexState, p); }
  static at(p: Ptr, i: number): SerializedReindexState { return new SerializedReindexState(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): SerializedReindexState { return new SerializedReindexState(p.$m, p.$o + n); }
  static alloc(n: number = 12): SerializedReindexState { const o = reserve(n); return new SerializedReindexState(reserved, o); }
  static palloc(n: number = 12): SerializedReindexState { const o = allocator.take(allocator.current(), n); return new SerializedReindexState(reserved, o); }
  static $size = 12;
}

/** For error reports. */
const $c = 'index.c';

// Potentially set by pg_upgrade_support functions
export let binary_upgrade_next_index_pg_class_oid: Oid = InvalidOid;
export function set_binary_upgrade_next_index_pg_class_oid(v: Oid): Oid { return (binary_upgrade_next_index_pg_class_oid = v); }

export let binary_upgrade_next_index_pg_class_relfilenumber: RelFileNumber = InvalidRelFileNumber;
export function set_binary_upgrade_next_index_pg_class_relfilenumber(v: RelFileNumber): RelFileNumber { return (binary_upgrade_next_index_pg_class_relfilenumber = v); }

// Pointer-free representation of variables used when reindexing system
// catalogs; we use this to propagate those values to parallel workers.

// non-export function prototypes

/**
 * relationHasPrimaryKey
 *   See whether an existing relation has a primary key.
 *
 * Caller must have suitable lock on the relation.
 *
 * Note: we intentionally do not check indisvalid here; that's because this
 * is used to enforce the rule that there can be only one indisprimary index,
 * and we want that to be true even if said index is invalid.
 */
export function relationHasPrimaryKey(rel: RelationData): boolean {
  let result: boolean = false;
  let indexoidlist: List = null;
  let indexoidscan: ListCell = null;
  // Get the list of index OIDs for the table from the relcache, and look up
  // each one in the pg_index syscache until we find one marked primary key
  // (hopefully there isn't more than one such).
  indexoidlist = RelationGetIndexList(rel);
  for (let indexoidscan__state = { l: indexoidlist, i: 0 } as ForEachState; indexoidscan__state.l !== null && indexoidscan__state.i < indexoidscan__state.l.length ? (indexoidscan = ListCell.at(indexoidscan__state.l.elements, indexoidscan__state.i), 1) : (indexoidscan = null, 0); indexoidscan__state.i++) {
    const indexoid: Oid = indexoidscan.oid_value;
    let indexTuple: HeapTupleData = null;
    indexTuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexoid));
    if (indexTuple === null) { // should not happen
      throw elog(21, $c, 169, 'relationHasPrimaryKey')("cache lookup failed for index %u", indexoid);
    }
    result = FormData_pg_index.of(GETSTRUCT(indexTuple)).indisprimary;
    ReleaseSysCache(indexTuple);
    if (result) {
      break;
    }
  }
  list_free(indexoidlist);
  return result;
}

/**
 * index_check_primary_key
 *   Apply special checks needed before creating a PRIMARY KEY index
 *
 * This processing used to be in DefineIndex(), but has been split out
 * so that it can be applied during ALTER TABLE ADD PRIMARY KEY USING INDEX.
 *
 * We check for a pre-existing primary key, and that all columns of the index
 * are simple column references (not expressions), and that all those
 * columns are marked NOT NULL.  If not, fail.
 *
 * We used to automatically change unmarked columns to NOT NULL here by doing
 * our own local ALTER TABLE command.  But that doesn't work well if we're
 * executing one subcommand of an ALTER TABLE: the operations may not get
 * performed in the right order overall.  Now we expect that the parser
 * inserted any required ALTER TABLE SET NOT NULL operations before trying
 * to create a primary-key index.
 *
 * Caller had better have at least ShareLock on the table, else the not-null
 * checking isn't trustworthy.
 */
export function index_check_primary_key(heapRel: RelationData, indexInfo: IndexInfo, is_alter_table: boolean, stmt: IndexStmt): void {
  let i: number = 0;
  // If ALTER TABLE or CREATE TABLE .. PARTITION OF, check that there isn't
  // already a PRIMARY KEY.  In CREATE TABLE for an ordinary relation, we
  // have faith that the parser rejected multiple pkey clauses; and CREATE
  // INDEX doesn't have a way to say PRIMARY KEY, so it's no problem either.
  if ((is_alter_table || heapRel.rd_rel.relispartition) && relationHasPrimaryKey(heapRel)) {
    throw ereport(21, $c, 219, 'index_check_primary_key')(errcode(101056644), errmsg("multiple primary keys for table \"%s\" are not allowed", heapRel.rd_rel.relname.data));
  }
  // Indexes created with NULLS NOT DISTINCT cannot be used for primary key
  // constraints. While there is no direct syntax to reach here, it can be
  // done by creating a separate index and attaching it via ALTER TABLE ..
  // USING INDEX.
  if (indexInfo.ii_NullsNotDistinct) {
    throw ereport(21, $c, 233, 'index_check_primary_key')(errcode(101056644), errmsg("primary keys cannot use NULLS NOT DISTINCT indexes"));
  }
  // Check that all of the attributes in a primary key are marked as not
  // null.  (We don't really expect to see that; it'd mean the parser messed
  // up.  But it seems wise to check anyway.)
  for (i = 0; i < indexInfo.ii_NumIndexKeyAttrs; i++) {
    const attnum: AttrNumber = indexInfo.ii_IndexAttrNumbers[i];
    let atttuple: HeapTupleData = null;
    let attform: FormData_pg_attribute = null;
    if (attnum === 0) {
      throw ereport(21, $c, 250, 'index_check_primary_key')(errcode(1088), errmsg("primary keys cannot be expressions"));
    }
    // System attributes are never null, so no need to check
    if (attnum < 0) {
      continue;
    }
    atttuple = SearchSysCache2(ATTNUM, ObjectIdGetDatum(heapRel.rd_id), Int16GetDatum(attnum));
    if (atttuple === null) {
      throw elog(21, $c, 262, 'index_check_primary_key')("cache lookup failed for attribute %d of relation %u", attnum, heapRel.rd_id);
    }
    attform = FormData_pg_attribute.of(GETSTRUCT(atttuple));
    if (!attform.attnotnull) {
      throw ereport(21, $c, 267, 'index_check_primary_key')(errcode(101056644), errmsg("primary key column \"%s\" is not marked NOT NULL", attform.attname.data));
    }
    ReleaseSysCache(atttuple);
  }
}

/**
 *   ConstructTupleDescriptor
 *
 * Build an index tuple descriptor for a new index
 */
export function ConstructTupleDescriptor(heapRelation: RelationData, indexInfo: IndexInfo, indexColNames: List, accessMethodId: Oid, collationIds: Arr<Oid>, opclassIds: Arr<Oid>): TupleDescData {
  const numatts: number = indexInfo.ii_NumIndexAttrs;
  const numkeyatts: number = indexInfo.ii_NumIndexKeyAttrs;
  let colnames_item: ListCell = list_head(indexColNames);
  let indexpr_item: ListCell = list_head(indexInfo.ii_Expressions);
  let amroutine: IndexAmRoutine = null;
  let heapTupDesc: TupleDescData = null;
  let indexTupDesc: TupleDescData = null;
  let natts: number = 0; // #atts in heap rel --- for error checks
  let i: number = 0;
  // We need access to the index AM's API struct
  amroutine = GetIndexAmRoutineByAmId(accessMethodId, false);
  // ... and to the table's tuple descriptor
  heapTupDesc = heapRelation.rd_att;
  natts = heapRelation.rd_rel.relnatts;
  // allocate the new tuple descriptor
  indexTupDesc = CreateTemplateTupleDesc(numatts);
  // Fill in the pg_attribute row.
  for (i = 0; i < numatts; i++) {
    const atnum: AttrNumber = indexInfo.ii_IndexAttrNumbers[i];
    const to: FormData_pg_attribute = TupleDescAttr(indexTupDesc, i);
    let tuple: HeapTupleData = null;
    let typeTup: FormData_pg_type = null;
    let opclassTup: FormData_pg_opclass = null;
    let keyType: Oid = 0;
    memset(to, 0, 100);
    to.attnum = toInt16(i + 1);
    to.attislocal = true;
    to.attcollation = i < numkeyatts ? collationIds[i] : InvalidOid;
    // Set the attribute name as specified by caller.
    if (colnames_item === null) {
      // shouldn't happen
      throw elog(21, $c, 332, 'ConstructTupleDescriptor')("too few entries in colnames list");
    }
    namestrcpy(to.attname, colnames_item.ptr_value);
    colnames_item = lnext(indexColNames, colnames_item);
    // For simple index columns, we copy some pg_attribute fields from the
    // parent relation.  For expressions we have to look at the expression
    // result.
    if (atnum !== 0) {
      // Simple index column
      let from: FormData_pg_attribute = null; // should've been caught above
      if (atnum > natts) {
        // safety check
        throw elog(21, $c, 349, 'ConstructTupleDescriptor')("invalid column number %d", atnum);
      }
      from = TupleDescAttr(heapTupDesc, atnum - 1);
      to.atttypid = from.atttypid;
      to.attlen = from.attlen;
      to.attndims = from.attndims;
      to.atttypmod = from.atttypmod;
      to.attbyval = from.attbyval;
      to.attalign = from.attalign;
      to.attstorage = from.attstorage;
      to.attcompression = from.attcompression;
    } else {
      // Expressional index
      let indexkey: Node = null;
      if (indexpr_item === null) {
        // shouldn't happen
        throw elog(21, $c, 368, 'ConstructTupleDescriptor')("too few entries in indexprs list");
      }
      indexkey = indexpr_item.ptr_value;
      indexpr_item = lnext(indexInfo.ii_Expressions, indexpr_item);
      // Lookup the expression type in pg_type for the type length etc.
      keyType = exprType(indexkey);
      tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(keyType));
      if (tuple === null) {
        throw elog(21, $c, 378, 'ConstructTupleDescriptor')("cache lookup failed for type %u", keyType);
      }
      typeTup = FormData_pg_type.of(GETSTRUCT(tuple));
      // Assign some of the attributes values. Leave the rest.
      to.atttypid = keyType;
      to.attlen = typeTup.typlen;
      to.atttypmod = exprTypmod(indexkey);
      to.attbyval = typeTup.typbyval;
      to.attalign = typeTup.typalign;
      to.attstorage = typeTup.typstorage;
      // For expression columns, set attcompression invalid, since
      // there's no table column from which to copy the value. Whenever
      // we actually need to compress a value, we'll use whatever the
      // current value of default_toast_compression is at that point in
      // time.
      to.attcompression = InvalidCompressionMethod;
      ReleaseSysCache(tuple);
      // Make sure the expression yields a type that's safe to store in
      // an index.  We need this defense because we have index opclasses
      // for pseudo-types such as "record", and the actually stored type
      // had better be safe; eg, a named composite type is okay, an
      // anonymous record type is not.  The test is the same as for
      // whether a table column is of a safe type (which is why we
      // needn't check for the non-expression case).
      CheckAttributeType(to.attname.data, to.atttypid, to.attcollation, null, 0);
    }
    // We do not yet have the correct relation OID for the index, so just
    // set it invalid for now.  InitializeAttributeOids() will fix it
    // later.
    to.attrelid = InvalidOid;
    // Check the opclass and index AM to see if either provides a keytype
    // (overriding the attribute type).  Opclass (if exists) takes
    // precedence.
    keyType = amroutine.amkeytype;
    if (i < indexInfo.ii_NumIndexKeyAttrs) {
      tuple = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclassIds[i]));
      if (tuple === null) {
        throw elog(21, $c, 434, 'ConstructTupleDescriptor')("cache lookup failed for opclass %u", opclassIds[i]);
      }
      opclassTup = FormData_pg_opclass.of(GETSTRUCT(tuple));
      if (opclassTup.opckeytype !== 0) {
        keyType = opclassTup.opckeytype;
      }
      // If keytype is specified as ANYELEMENT, and opcintype is
      // ANYARRAY, then the attribute type must be an array (else it'd
      // not have matched this opclass); use its element type.
      //
      // We could also allow ANYCOMPATIBLE/ANYCOMPATIBLEARRAY here, but
      // there seems no need to do so; there's no reason to declare an
      // opclass as taking ANYCOMPATIBLEARRAY rather than ANYARRAY.
      if (keyType === ANYELEMENTOID && opclassTup.opcintype === ANYARRAYOID) {
        keyType = get_base_element_type(to.atttypid);
        if (keyType === 0) {
          throw elog(21, $c, 452, 'ConstructTupleDescriptor')("could not get element type of array type %u", to.atttypid);
        }
      }
      ReleaseSysCache(tuple);
    }
    // If a key type different from the heap value is specified, update
    // the type-related fields in the index tupdesc.
    if (keyType !== 0 && keyType !== to.atttypid) {
      tuple = SearchSysCache1(TYPEOID, ObjectIdGetDatum(keyType));
      if (tuple === null) {
        throw elog(21, $c, 467, 'ConstructTupleDescriptor')("cache lookup failed for type %u", keyType);
      }
      typeTup = FormData_pg_type.of(GETSTRUCT(tuple));
      to.atttypid = keyType;
      to.atttypmod = -1;
      to.attlen = typeTup.typlen;
      to.attbyval = typeTup.typbyval;
      to.attalign = typeTup.typalign;
      to.attstorage = typeTup.typstorage;
      // As above, use the default compression method in this case
      to.attcompression = InvalidCompressionMethod;
      ReleaseSysCache(tuple);
    }
    populate_compact_attribute(indexTupDesc, i);
  }
  TupleDescFinalize(indexTupDesc);
  return indexTupDesc;
}

/** InitializeAttributeOids */
export function InitializeAttributeOids(indexRelation: RelationData, numatts: number, indexoid: Oid): void {
  let tupleDescriptor: TupleDescData = null;
  let i: number = 0;
  tupleDescriptor = indexRelation.rd_att;
  for (i = 0; i < numatts; i += 1) {
    TupleDescAttr(tupleDescriptor, i).attrelid = indexoid;
  }
}

/** AppendAttributeTuples */
export function AppendAttributeTuples(indexRelation: RelationData, attopts: Arr<Datum>, stattargets: NullableDatum): void {
  let pg_attribute: RelationData = null;
  let indstate: ResultRelInfo = null;
  let indexTupDesc: TupleDescData = null;
  let attrs_extra: FormExtraData_pg_attribute = null;
  if (attopts) {
    attrs_extra = allocObjs(FormExtraData_pg_attribute, indexRelation.rd_att.natts);
    for (let i: number = 0; i < indexRelation.rd_att.natts; i++) {
      if (attopts[i]) {
        FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.value = attopts[i];
      } else {
        FormExtraData_pg_attribute.at(attrs_extra, i).attoptions.isnull = true;
      }
      if (stattargets) {
        assignAs(NullableDatum, FormExtraData_pg_attribute.at(attrs_extra, i), NullableDatum.at(stattargets, i));
      } else {
        FormExtraData_pg_attribute.at(attrs_extra, i).isnull = true;
      }
    }
  }
  // open the attribute relation and its indexes
  pg_attribute = table_open(AttributeRelationId, RowExclusiveLock);
  indstate = CatalogOpenIndexes(pg_attribute);
  // insert data from new index's tupdesc into pg_attribute
  indexTupDesc = indexRelation.rd_att;
  InsertPgAttributeTuples(pg_attribute, indexTupDesc, InvalidOid, attrs_extra, indstate);
  CatalogCloseIndexes(indstate);
  table_close(pg_attribute, RowExclusiveLock);
}

/**
 *   UpdateIndexRelation
 *
 * Construct and insert a new entry in the pg_index catalog
 */
export function UpdateIndexRelation(indexoid: Oid, heapoid: Oid, parentIndexId: Oid, indexInfo: IndexInfo, collationOids: Arr<Oid>, opclassOids: Arr<Oid>, coloptions: Arr<number>, primary: boolean, isexclusion: boolean, immediate: boolean, isvalid: boolean, isready: boolean): void {
  let indkey: int2vector = null;
  let indcollation: oidvector = null;
  let indclass: oidvector = null;
  let indoption: int2vector = null;
  let exprsDatum: Datum = 0;
  let predDatum: Datum = 0;
  let pg_index: RelationData = null;
  let tuple: HeapTupleData = null;
  let i: number = 0;
  // Copy the index key, opclass, and indoption info into arrays (should we
  // make the caller pass them like this to start with?)
  indkey = buildint2vector(null, indexInfo.ii_NumIndexAttrs);
  for (i = 0; i < indexInfo.ii_NumIndexAttrs; i++) {
    indkey.values$put(i, indexInfo.ii_IndexAttrNumbers[i]);
  }
  indcollation = buildoidvector(collationOids, indexInfo.ii_NumIndexKeyAttrs);
  indclass = buildoidvector(opclassOids, indexInfo.ii_NumIndexKeyAttrs);
  indoption = buildint2vector(coloptions, indexInfo.ii_NumIndexKeyAttrs);
  // Convert the index expressions (if any) to a text datum
  if (indexInfo.ii_Expressions !== null) {
    let exprsString: Ptr = null;
    exprsString = nodeToString(indexInfo.ii_Expressions);
    exprsDatum = cstring_to_text(exprsString) ?? 0;
    pfree(exprsString);
  } else {
    exprsDatum = 0;
  }
  // Convert the index predicate (if any) to a text datum.  Note we convert
  // implicit-AND format to normal explicit-AND for storage.
  if (indexInfo.ii_Predicate !== null) {
    let predString: Ptr = null;
    predString = nodeToString(make_ands_explicit(indexInfo.ii_Predicate));
    predDatum = cstring_to_text(predString) ?? 0;
    pfree(predString);
  } else {
    predDatum = 0;
  }
  // open the system catalog index relation
  pg_index = table_open(IndexRelationId, RowExclusiveLock);
  const values = newArray<Datum>(21, 0);
  // Build a pg_index tuple
  values[Anum_pg_index_indexrelid - 1] = ObjectIdGetDatum(indexoid);
  values[Anum_pg_index_indrelid - 1] = ObjectIdGetDatum(heapoid);
  values[Anum_pg_index_indnatts - 1] = Int16GetDatum(toInt16(indexInfo.ii_NumIndexAttrs));
  values[Anum_pg_index_indnkeyatts - 1] = Int16GetDatum(toInt16(indexInfo.ii_NumIndexKeyAttrs));
  values[Anum_pg_index_indisunique - 1] = BoolGetDatum(indexInfo.ii_Unique);
  values[Anum_pg_index_indnullsnotdistinct - 1] = BoolGetDatum(indexInfo.ii_NullsNotDistinct);
  values[Anum_pg_index_indisprimary - 1] = BoolGetDatum(primary);
  values[Anum_pg_index_indisexclusion - 1] = BoolGetDatum(isexclusion);
  values[Anum_pg_index_indimmediate - 1] = BoolGetDatum(immediate);
  values[Anum_pg_index_indisclustered - 1] = BoolGetDatum(false);
  values[Anum_pg_index_indisvalid - 1] = BoolGetDatum(isvalid);
  values[Anum_pg_index_indcheckxmin - 1] = BoolGetDatum(false);
  values[Anum_pg_index_indisready - 1] = BoolGetDatum(isready);
  values[Anum_pg_index_indislive - 1] = BoolGetDatum(true);
  values[Anum_pg_index_indisreplident - 1] = BoolGetDatum(false);
  values[Anum_pg_index_indkey - 1] = indkey ?? 0;
  values[Anum_pg_index_indcollation - 1] = indcollation ?? 0;
  values[Anum_pg_index_indclass - 1] = indclass ?? 0;
  values[Anum_pg_index_indoption - 1] = indoption ?? 0;
  values[Anum_pg_index_indexprs - 1] = exprsDatum;
  const nulls = padArray(newArray(21, false), [false]);
  if (exprsDatum === 0) {
    nulls[Anum_pg_index_indexprs - 1] = true;
  }
  values[Anum_pg_index_indpred - 1] = predDatum;
  if (predDatum === 0) {
    nulls[Anum_pg_index_indpred - 1] = true;
  }
  tuple = heap_form_tuple(pg_index.rd_att, values, nulls);
  // insert the tuple into the pg_index catalog
  CatalogTupleInsert(pg_index, tuple);
  // close the relation and free the tuple
  table_close(pg_index, RowExclusiveLock);
  heap_freetuple(tuple);
}

/**
 * index_create
 *
 * heapRelation: table to build index on (suitably locked by caller)
 * indexRelationName: what it say
 * indexRelationId: normally, pass InvalidOid to let this routine
 *   generate an OID for the index.  During bootstrap this may be
 *   nonzero to specify a preselected OID.
 * parentIndexRelid: if creating an index partition, the OID of the
 *   parent index; otherwise InvalidOid.
 * parentConstraintId: if creating a constraint on a partition, the OID
 *   of the constraint in the parent; otherwise InvalidOid.
 * relFileNumber: normally, pass InvalidRelFileNumber to get new storage.
 *   May be nonzero to attach an existing valid build.
 * indexInfo: same info executor uses to insert into the index
 * indexColNames: column names to use for index (List of char *)
 * accessMethodId: OID of index AM to use
 * tableSpaceId: OID of tablespace to use
 * collationIds: array of collation OIDs, one per index column
 * opclassIds: array of index opclass OIDs, one per index column
 * coloptions: array of per-index-column indoption settings
 * reloptions: AM-specific options
 * flags: bitmask that can include any combination of these bits:
 *   INDEX_CREATE_IS_PRIMARY
 *     the index is a primary key
 *   INDEX_CREATE_ADD_CONSTRAINT:
 *     invoke index_constraint_create also
 *   INDEX_CREATE_SKIP_BUILD:
 *     skip the index_build() step for the moment; caller must do it
 *     later (typically via reindex_index())
 *   INDEX_CREATE_CONCURRENT:
 *     do not lock the table against writers.  The index will be
 *     marked "invalid" and the caller must take additional steps
 *     to fix it up.
 *   INDEX_CREATE_IF_NOT_EXISTS:
 *     do not throw an error if a relation with the same name
 *     already exists.
 *   INDEX_CREATE_PARTITIONED:
 *     create a partitioned index (table must be partitioned)
 *   INDEX_CREATE_SUPPRESS_PROGRESS:
 *     don't report progress during the index build.
 *   INDEX_CREATE_DEFERRABLE:
 *     index supports a deferrable constraint, mark it as
 *     non-immediate (indimmediate = false).
 *
 * constr_flags: flags passed to index_constraint_create
 *   (only if INDEX_CREATE_ADD_CONSTRAINT is set)
 * allow_system_table_mods: allow table to be a system catalog
 * is_internal: if true, post creation hook for new index
 * constraintId: if not NULL, receives OID of created constraint
 *
 * Returns the OID of the created index.
 *
 * NB: Caller is responsible for ensuring the user has USAGE on all types
 * indexInfo->ii_{Expressions,Predicate} depend on.
 */
export function index_create(heapRelation: RelationData, indexRelationName: Ptr, indexRelationId: Oid, parentIndexRelid: Oid, parentConstraintId: Oid, relFileNumber: RelFileNumber, indexInfo: IndexInfo, indexColNames: List, accessMethodId: Oid, tableSpaceId: Oid, collationIds: Arr<Oid>, opclassIds: Arr<Oid>, opclassOptions: Arr<Datum>, coloptions: Arr<number>, stattargets: NullableDatum, reloptions: Datum, flags: number, constr_flags: number, allow_system_table_mods: boolean, is_internal: boolean, constraintId: Arr<Oid>): Oid {
  const heapRelationId: Oid = heapRelation.rd_id;
  let pg_class: RelationData = null;
  let indexRelation: RelationData = null;
  let indexTupDesc: TupleDescData = null;
  let shared_relation: boolean = false;
  let mapped_relation: boolean = false;
  let is_exclusion: boolean = false;
  let namespaceId: Oid = 0;
  let i: number = 0;
  let relpersistence: number = 0;
  const isprimary: boolean = (flags & INDEX_CREATE_IS_PRIMARY) !== 0;
  const invalid: boolean = (flags & INDEX_CREATE_INVALID) !== 0;
  const concurrent: boolean = (flags & INDEX_CREATE_CONCURRENT) !== 0;
  const partitioned: boolean = (flags & INDEX_CREATE_PARTITIONED) !== 0;
  const progress: boolean = (flags & INDEX_CREATE_SUPPRESS_PROGRESS) === 0;
  let relkind: number = 0;
  const relfrozenxid = [0];
  const relminmxid = [0];
  const create_storage: boolean = relFileNumber === 0;
  // constraint flags can only be set when a constraint is requested
  // partitioned indexes must never be "built" by themselves
  relkind = toInt8(partitioned ? RELKIND_PARTITIONED_INDEX : RELKIND_INDEX);
  is_exclusion = indexInfo.ii_ExclusionOps !== null;
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  // The index will be in the same namespace as its parent table, and is
  // shared across databases if and only if the parent is.  Likewise, it
  // will use the relfilenumber map if and only if the parent does; and it
  // inherits the parent's relpersistence.
  namespaceId = heapRelation.rd_rel.relnamespace;
  shared_relation = heapRelation.rd_rel.relisshared;
  mapped_relation = (heapRelation.rd_rel.relkind === 114 /* 'r' */ || heapRelation.rd_rel.relkind === 105 /* 'i' */ || heapRelation.rd_rel.relkind === 83 /* 'S' */ || heapRelation.rd_rel.relkind === 116 /* 't' */ || heapRelation.rd_rel.relkind === 109 /* 'm' */) && heapRelation.rd_rel.relfilenode === 0;
  relpersistence = heapRelation.rd_rel.relpersistence;
  // check parameters
  if (indexInfo.ii_NumIndexAttrs < 1) {
    throw elog(21, $c, 804, 'index_create')("must index at least one column");
  }
  if (!allow_system_table_mods && IsSystemRelation(heapRelation) && Mode === NormalProcessing) {
    throw ereport(21, $c, 809, 'index_create')(errcode(1088), errmsg("user-defined indexes on system catalog tables are not supported"));
  }
  // Btree text_pattern_ops uses texteq as the equality operator, which is
  // fine as long as the collation is deterministic; texteq then reduces to
  // bitwise equality and so it is semantically compatible with the other
  // operators and functions in that opclass.  But with a nondeterministic
  // collation, texteq could yield results that are incompatible with the
  // actual behavior of the index (which is determined by the opclass's
  // comparison function).  We prevent such problems by refusing creation of
  // an index with that opclass and a nondeterministic collation.
  //
  // The same applies to varchar_pattern_ops and bpchar_pattern_ops.  If we
  // find more cases, we might decide to create a real mechanism for marking
  // opclasses as incompatible with nondeterminism; but for now, this small
  // hack suffices.
  //
  // Another solution is to use a special operator, not texteq, as the
  // equality opclass member; but that is undesirable because it would
  // prevent index usage in many queries that work fine today.
  for (i = 0; i < indexInfo.ii_NumIndexKeyAttrs; i++) {
    const collation: Oid = collationIds[i];
    const opclass: Oid = opclassIds[i];
    if (collation) {
      if ((opclass === TEXT_BTREE_PATTERN_OPS_OID || opclass === VARCHAR_BTREE_PATTERN_OPS_OID || opclass === BPCHAR_BTREE_PATTERN_OPS_OID) && !get_collation_isdeterministic(collation)) {
        let classtup: HeapTupleData = null;
        classtup = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclass));
        if (classtup === null) {
          throw elog(21, $c, 848, 'index_create')("cache lookup failed for operator class %u", opclass);
        }
        throw ereport(21, $c, 849, 'index_create')(errcode(1088), errmsg("nondeterministic collations are not supported for operator class \"%s\"", FormData_pg_opclass.of(GETSTRUCT(classtup)).opcname.data));
        ReleaseSysCache(classtup);
      }
    }
  }
  // Concurrent index build on a system catalog is unsafe because we tend to
  // release locks before committing in catalogs.
  if (concurrent && IsCatalogRelation(heapRelation)) {
    throw ereport(21, $c, 864, 'index_create')(errcode(1088), errmsg("concurrent index creation on system catalog tables is not supported"));
  }
  // This case is currently not supported.  There's no way to ask for it in
  // the grammar with CREATE INDEX, but it can happen with REINDEX.
  if (concurrent && is_exclusion) {
    throw ereport(21, $c, 873, 'index_create')(errcode(1088), errmsg("concurrent index creation for exclusion constraints is not supported"));
  }
  // We cannot allow indexing a shared relation after initdb (because
  // there's no way to make the entry in other databases' pg_class).
  if (shared_relation && Mode !== BootstrapProcessing) {
    throw ereport(21, $c, 882, 'index_create')(errcode(325), errmsg("shared indexes cannot be created after initdb"));
  }
  // Shared relations must be in pg_global, too (last-ditch check)
  if (shared_relation && tableSpaceId !== GLOBALTABLESPACE_OID) {
    throw elog(21, $c, 890, 'index_create')("shared relations must be placed in pg_global tablespace");
  }
  // Check for duplicate name (both as to the index, and as to the
  // associated constraint if any).  Such cases would fail on the relevant
  // catalogs' unique indexes anyway, but we prefer to give a friendlier
  // error message.
  if (get_relname_relid(indexRelationName, namespaceId)) {
    if ((flags & INDEX_CREATE_IF_NOT_EXISTS) !== 0) {
      ereport(18, $c, 902, 'index_create')?.(errcode(117571716), errmsg("relation \"%s\" already exists, skipping", indexRelationName));
      table_close(pg_class, RowExclusiveLock);
      return InvalidOid;
    }
    throw ereport(21, $c, 910, 'index_create')(errcode(117571716), errmsg("relation \"%s\" already exists", indexRelationName));
  }
  if ((flags & INDEX_CREATE_ADD_CONSTRAINT) !== 0 && ConstraintNameIsUsed(CONSTRAINT_RELATION, heapRelationId, indexRelationName)) {
    // INDEX_CREATE_IF_NOT_EXISTS does not apply here, since the
    // conflicting constraint is not an index.
    throw ereport(21, $c, 924, 'index_create')(errcode(290948), errmsg("constraint \"%s\" for relation \"%s\" already exists", indexRelationName, heapRelation.rd_rel.relname.data));
  }
  // construct tuple descriptor for index tuples
  indexTupDesc = ConstructTupleDescriptor(heapRelation, indexInfo, indexColNames, accessMethodId, collationIds, opclassIds);
  // Allocate an OID for the index, unless we were told what to use.
  //
  // The OID will be the relfilenumber as well, so make sure it doesn't
  // collide with either pg_class OIDs or existing physical files.
  if (indexRelationId === 0) {
    // Use binary-upgrade override for pg_class.oid and relfilenumber
    if (IsBinaryUpgrade) {
      if (binary_upgrade_next_index_pg_class_oid === 0) {
        throw ereport(21, $c, 952, 'index_create')(errcode(50856066), errmsg("pg_class index OID value not set when in binary upgrade mode"));
      }
      indexRelationId = binary_upgrade_next_index_pg_class_oid;
      binary_upgrade_next_index_pg_class_oid = InvalidOid;
      // Override the index relfilenumber
      if (relkind === RELKIND_INDEX && binary_upgrade_next_index_pg_class_relfilenumber === 0) {
        throw ereport(21, $c, 962, 'index_create')(errcode(50856066), errmsg("index relfilenumber value not set when in binary upgrade mode"));
      }
      relFileNumber = binary_upgrade_next_index_pg_class_relfilenumber;
      binary_upgrade_next_index_pg_class_relfilenumber = InvalidRelFileNumber;
      // Note that we want create_storage = true for binary upgrade. The
      // storage we create here will be replaced later, but we need to
      // have something on disk in the meanwhile.
    } else {
      indexRelationId = GetNewRelFileNumber(tableSpaceId, pg_class, relpersistence);
    }
  }
  // create the index relation's relcache entry and, if necessary, the
  // physical disk file. (If we fail further down, it's the smgr's
  // responsibility to remove the disk file again, if any.)
  indexRelation = heap_create(indexRelationName, namespaceId, tableSpaceId, indexRelationId, relFileNumber, accessMethodId, indexTupDesc, relkind, relpersistence, shared_relation, mapped_relation, allow_system_table_mods, relfrozenxid, relminmxid, create_storage);
  // Obtain exclusive lock on it.  Although no other transactions can see it
  // until we commit, this prevents deadlock-risk complaints from lock
  // manager in cases such as CLUSTER.
  LockRelation(indexRelation, AccessExclusiveLock);
  // Fill in fields of the index's pg_class entry that are not set correctly
  // by heap_create.
  //
  // XXX should have a cleaner way to create cataloged indexes
  indexRelation.rd_rel.relowner = heapRelation.rd_rel.relowner;
  indexRelation.rd_rel.relam = accessMethodId;
  indexRelation.rd_rel.relispartition = parentIndexRelid !== 0;
  // store index's pg_class entry
  InsertPgClassTuple(pg_class, indexRelation, indexRelation.rd_id, 0, reloptions);
  // done with pg_class
  table_close(pg_class, RowExclusiveLock);
  // now update the object id's of all the attribute tuple forms in the
  // index relation's tuple descriptor
  InitializeAttributeOids(indexRelation, indexInfo.ii_NumIndexAttrs, indexRelationId);
  // append ATTRIBUTE tuples for the index
  AppendAttributeTuples(indexRelation, opclassOptions, stattargets);
  //   update pg_index
  //   (append INDEX tuple)
  //
  //   Note that this stows away a representation of "predicate".
  //   (Or, could define a rule to maintain the predicate) --Nels, Feb '92
  UpdateIndexRelation(indexRelationId, heapRelationId, parentIndexRelid, indexInfo, collationIds, opclassIds, coloptions, isprimary, is_exclusion, (constr_flags & INDEX_CONSTR_CREATE_DEFERRABLE) === 0 && (flags & INDEX_CREATE_DEFERRABLE) === 0, !concurrent && !invalid, !concurrent);
  // Register relcache invalidation on the indexes' heap relation, to
  // maintain consistency of its index list
  CacheInvalidateRelcache(heapRelation);
  // update pg_inherits and the parent's relhassubclass, if needed
  if (parentIndexRelid !== 0) {
    StoreSingleInheritance(indexRelationId, parentIndexRelid, 1);
    LockRelationOid(parentIndexRelid, ShareUpdateExclusiveLock);
    SetRelationHasSubclass(parentIndexRelid, true);
  }
  // Register constraint and dependencies for the index.
  //
  // If the index is from a CONSTRAINT clause, construct a pg_constraint
  // entry.  The index will be linked to the constraint, which in turn is
  // linked to the table.  If it's not a CONSTRAINT, we need to make a
  // dependency directly on the table.
  //
  // We don't need a dependency on the namespace, because there'll be an
  // indirect dependency via our parent table.
  //
  // During bootstrap we can't register any dependencies, and we don't try
  // to make a constraint either.
  if (Mode !== BootstrapProcessing) {
    let addrs: ObjectAddresses = null;
    const myself = new ObjectAddress();
    myself.classId = 1259;
    myself.objectId = indexRelationId;
    myself.objectSubId = 0;
    const referenced = new ObjectAddress();
    if ((flags & INDEX_CREATE_ADD_CONSTRAINT) !== 0) {
      let constraintType: number = 0;
      if (isprimary) {
        constraintType = CONSTRAINT_PRIMARY;
      } else if (indexInfo.ii_Unique) {
        constraintType = CONSTRAINT_UNIQUE;
      } else if (is_exclusion) {
        constraintType = CONSTRAINT_EXCLUSION;
      } else {
        throw elog(21, $c, 1114, 'index_create')("constraint must be PRIMARY, UNIQUE or EXCLUDE");
        constraintType = 0; // keep compiler quiet
      }
      let localaddr = new ObjectAddress();
      assignAs(ObjectAddress, localaddr, index_constraint_create(heapRelation, indexRelationId, parentConstraintId, indexInfo, indexRelationName, constraintType, constr_flags, allow_system_table_mods, is_internal));
      if (constraintId) {
        constraintId[0] = localaddr.objectId;
      }
    } else {
      let have_simple_col: boolean = false;
      addrs = new_object_addresses();
      // Create auto dependencies on simply-referenced columns
      for (i = 0; i < indexInfo.ii_NumIndexAttrs; i++) {
        if (indexInfo.ii_IndexAttrNumbers[i] !== 0) {
          referenced.classId = 1259;
          referenced.objectId = heapRelationId;
          referenced.objectSubId = indexInfo.ii_IndexAttrNumbers[i];
          add_exact_object_address(referenced, addrs);
          have_simple_col = true;
        }
      }
      // If there are no simply-referenced columns, give the index an
      // auto dependency on the whole table.  In most cases, this will
      // be redundant, but it might not be if the index expressions and
      // predicate contain no Vars or only whole-row Vars.
      if (!have_simple_col) {
        referenced.classId = 1259;
        referenced.objectId = heapRelationId;
        referenced.objectSubId = 0;
        add_exact_object_address(referenced, addrs);
      }
      record_object_address_dependencies(myself, addrs, DEPENDENCY_AUTO);
      free_object_addresses(addrs);
    }
    // If this is an index partition, create partition dependencies on
    // both the parent index and the table.  (Note: these must be *in
    // addition to*, not instead of, all other dependencies.  Otherwise
    // we'll be short some dependencies after DETACH PARTITION.)
    if (parentIndexRelid !== 0) {
      referenced.classId = 1259;
      referenced.objectId = parentIndexRelid;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_PARTITION_PRI);
      referenced.classId = 1259;
      referenced.objectId = heapRelationId;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_PARTITION_SEC);
    }
    // placeholder for normal dependencies
    addrs = new_object_addresses();
    // Store dependency on collations
    // The default collation is pinned, so don't bother recording it
    for (i = 0; i < indexInfo.ii_NumIndexKeyAttrs; i++) {
      if (collationIds[i] !== 0 && collationIds[i] !== DEFAULT_COLLATION_OID) {
        referenced.classId = 3456;
        referenced.objectId = collationIds[i];
        referenced.objectSubId = 0;
        add_exact_object_address(referenced, addrs);
      }
    }
    // Store dependency on operator classes
    for (i = 0; i < indexInfo.ii_NumIndexKeyAttrs; i++) {
      referenced.classId = 2616;
      referenced.objectId = opclassIds[i];
      referenced.objectSubId = 0;
      add_exact_object_address(referenced, addrs);
    }
    record_object_address_dependencies(myself, addrs, DEPENDENCY_NORMAL);
    free_object_addresses(addrs);
    // Store dependencies on anything mentioned in index expressions
    if (indexInfo.ii_Expressions) {
      recordDependencyOnSingleRelExpr(myself, indexInfo.ii_Expressions as any as Node, heapRelationId, DEPENDENCY_NORMAL, DEPENDENCY_AUTO, false);
    }
    // Store dependencies on anything mentioned in predicate
    if (indexInfo.ii_Predicate) {
      recordDependencyOnSingleRelExpr(myself, indexInfo.ii_Predicate as any as Node, heapRelationId, DEPENDENCY_NORMAL, DEPENDENCY_AUTO, false);
    }
  } else {
    // Bootstrap mode - assert we weren't asked for constraint support
  }
  // Post creation hook for new index
  if (object_access_hook) {
    RunObjectPostCreateHook(1259, indexRelationId, 0, is_internal);
  }
  // Advance the command counter so that we can see the newly-entered
  // catalog tuples for the index.
  CommandCounterIncrement();
  // In bootstrap mode, we have to fill in the index strategy structure with
  // information from the catalogs.  If we aren't bootstrapping, then the
  // relcache entry has already been rebuilt thanks to sinval update during
  // CommandCounterIncrement.
  if (Mode === BootstrapProcessing) {
    RelationInitIndexAccessInfo(indexRelation);
  } else {
  }
  indexRelation.rd_index.indnkeyatts = toInt16(indexInfo.ii_NumIndexKeyAttrs);
  // Validate opclass-specific options
  if (opclassOptions) {
    for (i = 0; i < indexInfo.ii_NumIndexKeyAttrs; i++) {
      index_opclass_options(indexRelation, toInt16(i + 1), opclassOptions[i], true);
    }
  }
  // If this is bootstrap (initdb) time, then we don't actually fill in the
  // index yet.  We'll be creating more indexes and classes later, so we
  // delay filling them in until just before we're done with bootstrapping.
  // Similarly, if the caller specified to skip the build then filling the
  // index is delayed till later (ALTER TABLE can save work in some cases
  // with this).  Otherwise, we call the AM routine that constructs the
  // index.
  if (Mode === BootstrapProcessing) {
    index_register(heapRelationId, indexRelationId, indexInfo);
  } else if ((flags & INDEX_CREATE_SKIP_BUILD) !== 0) {
    // Caller is responsible for filling the index later on.  However,
    // we'd better make sure that the heap relation is correctly marked as
    // having an index.
    index_update_stats(heapRelation, true, -1);
    // Make the above update visible
    CommandCounterIncrement();
  } else {
    index_build(heapRelation, indexRelation, indexInfo, false, true, progress);
  }
  // Close the index; but we keep the lock that we acquired above until end
  // of transaction.  Closing the heap is caller's responsibility.
  index_close(indexRelation, NoLock);
  return indexRelationId;
}

/**
 * index_create_copy
 *
 * Create an index based on the definition of the one provided by caller.  The
 * index is inserted into catalogs.  'flags' are passed directly to
 * index_create.
 *
 * "tablespaceOid" is the tablespace to use for this index.
 */
export function index_create_copy(heapRelation: RelationData, flags: number, oldIndexId: Oid, tablespaceOid: Oid, newName: Ptr): Oid {
  let indexRelation: RelationData = null;
  let oldInfo: IndexInfo = null;
  let newInfo: IndexInfo = null;
  let newIndexId: Oid = InvalidOid;
  const concurrently: boolean = (flags & INDEX_CREATE_CONCURRENT) !== 0;
  let indexTuple: HeapTupleData = null;
  let classTuple: HeapTupleData = null;
  let indclassDatum: Datum = 0;
  let colOptionDatum: Datum = 0;
  let reloptionsDatum: Datum = 0;
  let opclassOptions: Arr<Datum> = null;
  let indclass: oidvector = null;
  let indcoloptions: int2vector = null;
  let stattargets: NullableDatum = null;
  const isnull = [false];
  let indexColNames: List = null;
  let indexExprs: List = null;
  let indexPreds: List = null;
  let indexForm: FormData_pg_index = null;
  indexRelation = index_open(oldIndexId, RowExclusiveLock);
  // The new index needs some information from the old index
  oldInfo = BuildIndexInfo(indexRelation);
  // Concurrent build of an index with exclusion constraints is not
  // supported.
  if (oldInfo.ii_ExclusionOps !== null && concurrently) {
    throw ereport(21, $c, 1346, 'index_create_copy')(errcode(1088), errmsg("concurrent index creation for exclusion constraints is not supported"));
  }
  // Get the array of class and column options IDs from index info
  indexTuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(oldIndexId));
  if (indexTuple === null) {
    throw elog(21, $c, 1353, 'index_create_copy')("cache lookup failed for index %u", oldIndexId);
  }
  indexForm = FormData_pg_index.of(GETSTRUCT(indexTuple));
  // Old index is deferrable, do the same for the new index
  if (!indexForm.indimmediate) {
    flags |= INDEX_CREATE_DEFERRABLE;
  }
  indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, indexTuple, Anum_pg_index_indclass);
  indclass = oidvector.of(DatumGetPointer(indclassDatum));
  colOptionDatum = SysCacheGetAttrNotNull(INDEXRELID, indexTuple, Anum_pg_index_indoption);
  indcoloptions = int2vector.of(DatumGetPointer(colOptionDatum));
  // Fetch reloptions of index if any
  classTuple = SearchSysCache1(RELOID, ObjectIdGetDatum(oldIndexId));
  if (classTuple === null) {
    throw elog(21, $c, 1372, 'index_create_copy')("cache lookup failed for relation %u", oldIndexId);
  }
  reloptionsDatum = SysCacheGetAttr(RELOID, classTuple, Anum_pg_class_reloptions, isnull);
  // Fetch the list of expressions and predicates directly from the
  // catalogs.  This cannot rely on the information from IndexInfo of the
  // old index as these have been flattened for the planner.
  if (oldInfo.ii_Expressions !== null) {
    let exprDatum: Datum = 0;
    let exprString: Ptr = null;
    exprDatum = SysCacheGetAttrNotNull(INDEXRELID, indexTuple, Anum_pg_index_indexprs);
    exprString = text_to_cstring(DatumGetPointer(exprDatum));
    indexExprs = stringToNode(exprString);
    pfree(exprString);
  }
  if (oldInfo.ii_Predicate !== null) {
    let predDatum: Datum = 0;
    let predString: Ptr = null;
    predDatum = SysCacheGetAttrNotNull(INDEXRELID, indexTuple, Anum_pg_index_indpred);
    predString = text_to_cstring(DatumGetPointer(predDatum));
    indexPreds = stringToNode(predString);
    // Also convert to implicit-AND format
    indexPreds = make_ands_implicit(indexPreds as any as Expr);
    pfree(predString);
  }
  // Build the index information for the new index.
  newInfo = makeIndexInfo(oldInfo.ii_NumIndexAttrs, oldInfo.ii_NumIndexKeyAttrs, oldInfo.ii_Am, indexExprs, indexPreds, oldInfo.ii_Unique, oldInfo.ii_NullsNotDistinct, !concurrently, concurrently, indexRelation.rd_indam.amsummarizing, oldInfo.ii_WithoutOverlaps);
  // isready
  // concurrent
  // fetch exclusion constraint info if any
  if (indexRelation.rd_index.indisexclusion) {
    // XXX Beware: we're making newInfo point to oldInfo-owned memory.  It
    // would be more orthodox to palloc+memcpy, but we don't need that
    // here at present.
    newInfo.ii_ExclusionOps = oldInfo.ii_ExclusionOps;
    newInfo.ii_ExclusionProcs = oldInfo.ii_ExclusionProcs;
    newInfo.ii_ExclusionStrats = oldInfo.ii_ExclusionStrats;
  }
  // Extract the list of column names and the column numbers for the new
  // index information.  All this information will be used for the index
  // creation.
  for (let i: number = 0; i < oldInfo.ii_NumIndexAttrs; i++) {
    const indexTupDesc: TupleDescData = indexRelation.rd_att;
    const att: FormData_pg_attribute = TupleDescAttr(indexTupDesc, i);
    indexColNames = lappend(indexColNames, att.attname.data);
    newInfo.ii_IndexAttrNumbers[i] = oldInfo.ii_IndexAttrNumbers[i];
  }
  // Extract opclass options for each attribute
  opclassOptions = newArray<Datum>(newInfo.ii_NumIndexAttrs, 0);
  for (let i: number = 0; i < newInfo.ii_NumIndexAttrs; i++) {
    opclassOptions[i] = get_attoptions(oldIndexId, toInt16(i + 1));
  }
  // Extract statistic targets for each attribute
  stattargets = allocObjs(NullableDatum, newInfo.ii_NumIndexAttrs);
  for (let i: number = 0; i < newInfo.ii_NumIndexAttrs; i++) {
    let tp: HeapTupleData = null;
    let dat: Datum = 0;
    tp = SearchSysCache2(ATTNUM, ObjectIdGetDatum(oldIndexId), Int16GetDatum(toInt16(i + 1)));
    if (tp === null) {
      throw elog(21, $c, 1463, 'index_create_copy')("cache lookup failed for attribute %d of relation %u", i + 1, oldIndexId);
    }
    dat = SysCacheGetAttr(ATTNUM, tp, Anum_pg_attribute_attstattarget, isnull);
    ReleaseSysCache(tp);
    NullableDatum.at(stattargets, i).value = dat;
    NullableDatum.at(stattargets, i).isnull = isnull[0];
  }
  // Now create the new index.
  //
  // For a partition index, we adjust the partition dependency later, to
  // ensure a consistent state at all times.  That is why parentIndexRelid
  // is not set here.
  newIndexId = index_create(heapRelation, newName, InvalidOid, InvalidOid, InvalidOid, InvalidRelFileNumber, newInfo, indexColNames, indexRelation.rd_rel.relam, tablespaceOid, indexRelation.rd_indcollation, indclass.values, opclassOptions, indcoloptions.values, stattargets, reloptionsDatum, flags, 0, true, false, null);
  // indexRelationId
  // parentIndexRelid
  // parentConstraintId
  // relFileNumber
  // constr_flags
  // allow table to be a system catalog?
  // is_internal?
  // Close the relations used and clean up
  index_close(indexRelation, NoLock);
  ReleaseSysCache(indexTuple);
  ReleaseSysCache(classTuple);
  return newIndexId;
}

/**
 * index_concurrently_build
 *
 * Build index for a concurrent operation.  Low-level locks are taken when
 * this operation is performed to prevent only schema changes, but they need
 * to be kept until the end of the transaction performing this operation.
 * 'indexOid' refers to an index relation OID already created as part of
 * previous processing, and 'heapOid' refers to its parent heap relation.
 */
export function index_concurrently_build(heapRelationId: Oid, indexRelationId: Oid): void {
  let heapRel: RelationData = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  let indexRelation: RelationData = null;
  let indexInfo: IndexInfo = null;
  // This had better make sure that a snapshot is active
  // Open and lock the parent heap relation
  heapRel = table_open(heapRelationId, ShareUpdateExclusiveLock);
  // Switch to the table owner's userid, so that any index functions are run
  // as that user.  Also lock down security-restricted operations and
  // arrange to make GUC variable changes local to this command.
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(heapRel.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  indexRelation = index_open(indexRelationId, RowExclusiveLock);
  // We have to re-build the IndexInfo struct, since it was lost in the
  // commit of the transaction where this concurrent index was created at
  // the catalog level.
  indexInfo = BuildIndexInfo(indexRelation);
  indexInfo.ii_Concurrent = true;
  indexInfo.ii_BrokenHotChain = false;
  // Now build the index
  index_build(heapRel, indexRelation, indexInfo, false, true, true);
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Close both the relations, but keep the locks
  table_close(heapRel, NoLock);
  index_close(indexRelation, NoLock);
  // Update the pg_index row to mark the index as ready for inserts. Once we
  // commit this transaction, any new transactions that open the table must
  // insert new entries into the index for insertions and non-HOT updates.
  index_set_state_flags(indexRelationId, INDEX_CREATE_SET_READY);
}

/**
 * index_concurrently_swap
 *
 * Swap name, dependencies, and constraints of the old index over to the new
 * index, while marking the old index as invalid and the new as valid.
 */
export function index_concurrently_swap(newIndexId: Oid, oldIndexId: Oid, oldName: Ptr): void {
  let pg_class: RelationData = null;
  let pg_index: RelationData = null;
  let pg_constraint: RelationData = null;
  let pg_trigger: RelationData = null;
  let oldClassRel: RelationData = null;
  let newClassRel: RelationData = null;
  let oldClassTuple: HeapTupleData = null;
  let newClassTuple: HeapTupleData = null;
  let oldClassForm: FormData_pg_class = null;
  let newClassForm: FormData_pg_class = null;
  let oldIndexTuple: HeapTupleData = null;
  let newIndexTuple: HeapTupleData = null;
  let oldIndexForm: FormData_pg_index = null;
  let newIndexForm: FormData_pg_index = null;
  let isPartition: boolean = false;
  let indexConstraintOid: Oid = 0;
  let constraintOids: List = null;
  let lc: ListCell = null;
  // Take a necessary lock on the old and new index before swapping them.
  oldClassRel = relation_open(oldIndexId, ShareUpdateExclusiveLock);
  newClassRel = relation_open(newIndexId, ShareUpdateExclusiveLock);
  // Now swap names and dependencies of those indexes
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  oldClassTuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(oldIndexId), 0, 0, 0);
  if (oldClassTuple === null) {
    throw elog(21, $c, 1618, 'index_concurrently_swap')("could not find tuple for relation %u", oldIndexId);
  }
  newClassTuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(newIndexId), 0, 0, 0);
  if (newClassTuple === null) {
    throw elog(21, $c, 1622, 'index_concurrently_swap')("could not find tuple for relation %u", newIndexId);
  }
  oldClassForm = FormData_pg_class.of(GETSTRUCT(oldClassTuple));
  newClassForm = FormData_pg_class.of(GETSTRUCT(newClassTuple));
  // Swap the names
  namestrcpy(newClassForm.relname, oldClassForm.relname.data);
  namestrcpy(oldClassForm.relname, oldName);
  // Swap the partition flags to track inheritance properly
  isPartition = newClassForm.relispartition;
  newClassForm.relispartition = oldClassForm.relispartition;
  oldClassForm.relispartition = isPartition;
  CatalogTupleUpdate(pg_class, oldClassTuple.t_self, oldClassTuple);
  CatalogTupleUpdate(pg_class, newClassTuple.t_self, newClassTuple);
  heap_freetuple(oldClassTuple);
  heap_freetuple(newClassTuple);
  // Now swap index info
  pg_index = table_open(IndexRelationId, RowExclusiveLock);
  oldIndexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(oldIndexId), 0, 0, 0);
  if (oldIndexTuple === null) {
    throw elog(21, $c, 1648, 'index_concurrently_swap')("could not find tuple for relation %u", oldIndexId);
  }
  newIndexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(newIndexId), 0, 0, 0);
  if (newIndexTuple === null) {
    throw elog(21, $c, 1652, 'index_concurrently_swap')("could not find tuple for relation %u", newIndexId);
  }
  oldIndexForm = FormData_pg_index.of(GETSTRUCT(oldIndexTuple));
  newIndexForm = FormData_pg_index.of(GETSTRUCT(newIndexTuple));
  // Copy constraint flags from the old index. This is safe because the old
  // index guaranteed uniqueness.
  newIndexForm.indisprimary = oldIndexForm.indisprimary;
  oldIndexForm.indisprimary = false;
  newIndexForm.indisexclusion = oldIndexForm.indisexclusion;
  oldIndexForm.indisexclusion = false;
  newIndexForm.indimmediate = oldIndexForm.indimmediate;
  oldIndexForm.indimmediate = true;
  // Preserve indisreplident in the new index
  newIndexForm.indisreplident = oldIndexForm.indisreplident;
  // Preserve indisclustered in the new index
  newIndexForm.indisclustered = oldIndexForm.indisclustered;
  // Mark the new index as valid, and the old index as invalid similarly to
  // what index_set_state_flags() does.
  newIndexForm.indisvalid = true;
  oldIndexForm.indisvalid = false;
  oldIndexForm.indisclustered = false;
  oldIndexForm.indisreplident = false;
  CatalogTupleUpdate(pg_index, oldIndexTuple.t_self, oldIndexTuple);
  CatalogTupleUpdate(pg_index, newIndexTuple.t_self, newIndexTuple);
  heap_freetuple(oldIndexTuple);
  heap_freetuple(newIndexTuple);
  // Move constraints and triggers over to the new index
  constraintOids = get_index_ref_constraints(oldIndexId);
  indexConstraintOid = get_index_constraint(oldIndexId);
  if (indexConstraintOid !== 0) {
    constraintOids = lappend_oid(constraintOids, indexConstraintOid);
  }
  pg_constraint = table_open(ConstraintRelationId, RowExclusiveLock);
  pg_trigger = table_open(TriggerRelationId, RowExclusiveLock);
  for (let lc__state = { l: constraintOids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    let constraintTuple: HeapTupleData = null;
    let triggerTuple: HeapTupleData = null;
    let conForm: FormData_pg_constraint = null;
    let scan: SysScanDescData = null;
    const constraintOid: Oid = lc.oid_value;
    // Move the constraint from the old to the new index
    constraintTuple = SearchSysCacheCopy(CONSTROID, ObjectIdGetDatum(constraintOid), 0, 0, 0);
    if (constraintTuple === null) {
      throw elog(21, $c, 1716, 'index_concurrently_swap')("could not find tuple for constraint %u", constraintOid);
    }
    conForm = FormData_pg_constraint.of(GETSTRUCT(constraintTuple));
    if (conForm.conindid === oldIndexId) {
      conForm.conindid = newIndexId;
      CatalogTupleUpdate(pg_constraint, constraintTuple.t_self, constraintTuple);
    }
    heap_freetuple(constraintTuple);
    const key = allocArray(ScanKeyData, 1);
    // Search for trigger records
    ScanKeyInit(key[0], Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(constraintOid));
    scan = systable_beginscan(pg_trigger, TriggerConstraintIndexId, true, null, 1, firstOf(key));
    while ((triggerTuple = systable_getnext(scan)) !== null) {
      let tgForm: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(triggerTuple));
      if (tgForm.tgconstrindid !== oldIndexId) {
        continue;
      }
      // Make a modifiable copy
      triggerTuple = heap_copytuple(triggerTuple);
      tgForm = FormData_pg_trigger.of(GETSTRUCT(triggerTuple));
      tgForm.tgconstrindid = newIndexId;
      CatalogTupleUpdate(pg_trigger, triggerTuple.t_self, triggerTuple);
      heap_freetuple(triggerTuple);
    }
    systable_endscan(scan);
  }
  {
    // Move comment if any
    let description: RelationData = null;
    let sd: SysScanDescData = null;
    let tuple: HeapTupleData = null;
    const values = padArray(newArray<Datum>(4, 0), [0]);
    values[Anum_pg_description_objoid - 1] = ObjectIdGetDatum(newIndexId);
    const replaces = padArray(newArray(4, false), [false]);
    replaces[Anum_pg_description_objoid - 1] = true;
    const skey = allocArray(ScanKeyData, 3);
    ScanKeyInit(skey[0], Anum_pg_description_objoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(oldIndexId));
    ScanKeyInit(skey[1], Anum_pg_description_classoid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
    ScanKeyInit(skey[2], Anum_pg_description_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(0));
    description = table_open(DescriptionRelationId, RowExclusiveLock);
    sd = systable_beginscan(description, DescriptionObjIndexId, true, null, 3, firstOf(skey));
    const nulls = padArray(newArray(4, false), [false]);
    while ((tuple = systable_getnext(sd)) !== null) {
      tuple = heap_modify_tuple(tuple, description.rd_att, values, nulls, replaces);
      CatalogTupleUpdate(description, tuple.t_self, tuple);
      break;
      // Assume there can be only one match
    }
    systable_endscan(sd);
    table_close(description, NoLock);
  }
  // Swap inheritance relationship with parent index
  if (get_rel_relispartition(oldIndexId)) {
    const ancestors: List = get_partition_ancestors(oldIndexId);
    const parentIndexRelid: Oid = list_nth_cell(ancestors, 0).oid_value;
    DeleteInheritsTuple(oldIndexId, parentIndexRelid, false, null);
    StoreSingleInheritance(newIndexId, parentIndexRelid, 1);
    list_free(ancestors);
  }
  // Swap all dependencies of and on the old index to the new one, and
  // vice-versa.  Note that a call to CommandCounterIncrement() would cause
  // duplicate entries in pg_depend, so this should not be done.
  changeDependenciesOf(RelationRelationId, newIndexId, oldIndexId);
  changeDependenciesOn(RelationRelationId, newIndexId, oldIndexId);
  changeDependenciesOf(RelationRelationId, oldIndexId, newIndexId);
  changeDependenciesOn(RelationRelationId, oldIndexId, newIndexId);
  // copy over statistics from old to new index
  pgstat_copy_relation_stats(newClassRel, oldClassRel);
  // Copy data of pg_statistic from the old index to the new one
  CopyStatistics(oldIndexId, newIndexId);
  // Close relations
  table_close(pg_class, RowExclusiveLock);
  table_close(pg_index, RowExclusiveLock);
  table_close(pg_constraint, RowExclusiveLock);
  table_close(pg_trigger, RowExclusiveLock);
  // The lock taken previously is not released until the end of transaction
  relation_close(oldClassRel, NoLock);
  relation_close(newClassRel, NoLock);
}

/**
 * index_concurrently_set_dead
 *
 * Perform the last invalidation stage of DROP INDEX CONCURRENTLY or REINDEX
 * CONCURRENTLY before actually dropping the index.  After calling this
 * function, the index is seen by all the backends as dead.  Low-level locks
 * taken here are kept until the end of the transaction calling this function.
 */
export function index_concurrently_set_dead(heapId: Oid, indexId: Oid): void {
  let userHeapRelation: RelationData = null;
  let userIndexRelation: RelationData = null;
  // No more predicate locks will be acquired on this index, and we're about
  // to stop doing inserts into the index which could show conflicts with
  // existing predicate locks, so now is the time to move them to the heap
  // relation.
  userHeapRelation = table_open(heapId, ShareUpdateExclusiveLock);
  userIndexRelation = index_open(indexId, ShareUpdateExclusiveLock);
  TransferPredicateLocksToHeapRelation(userIndexRelation);
  // Now we are sure that nobody uses the index for queries; they just might
  // have it open for updating it.  So now we can unset indisready and
  // indislive, then wait till nobody could be using it at all anymore.
  index_set_state_flags(indexId, INDEX_DROP_SET_DEAD);
  // Invalidate the relcache for the table, so that after this commit all
  // sessions will refresh the table's index list.  Forgetting just the
  // index's relcache entry is not enough.
  CacheInvalidateRelcache(userHeapRelation);
  // Close the relations again, though still holding session lock.
  table_close(userHeapRelation, NoLock);
  index_close(userIndexRelation, NoLock);
}

/**
 * index_constraint_create
 *
 * Set up a constraint associated with an index.  Return the new constraint's
 * address.
 *
 * heapRelation: table owning the index (must be suitably locked by caller)
 * indexRelationId: OID of the index
 * parentConstraintId: if constraint is on a partition, the OID of the
 *   constraint in the parent.
 * indexInfo: same info executor uses to insert into the index
 * constraintName: what it say (generally, should match name of index)
 * constraintType: one of CONSTRAINT_PRIMARY, CONSTRAINT_UNIQUE, or
 *   CONSTRAINT_EXCLUSION
 * flags: bitmask that can include any combination of these bits:
 *   INDEX_CONSTR_CREATE_MARK_AS_PRIMARY: index is a PRIMARY KEY
 *   INDEX_CONSTR_CREATE_DEFERRABLE: constraint is DEFERRABLE
 *   INDEX_CONSTR_CREATE_INIT_DEFERRED: constraint is INITIALLY DEFERRED
 *   INDEX_CONSTR_CREATE_UPDATE_INDEX: update the pg_index row
 *   INDEX_CONSTR_CREATE_REMOVE_OLD_DEPS: remove existing dependencies
 *     of index on table's columns
 *   INDEX_CONSTR_CREATE_WITHOUT_OVERLAPS: constraint uses WITHOUT OVERLAPS
 * allow_system_table_mods: allow table to be a system catalog
 * is_internal: index is constructed due to internal process
 */
export function index_constraint_create(heapRelation: RelationData, indexRelationId: Oid, parentConstraintId: Oid, indexInfo: IndexInfo, constraintName: Ptr, constraintType: number, constr_flags: number, allow_system_table_mods: boolean, is_internal: boolean): ObjectAddress {
  const namespaceId: Oid = heapRelation.rd_rel.relnamespace;
  let conOid: Oid = 0;
  let deferrable: boolean = false;
  let initdeferred: boolean = false;
  let mark_as_primary: boolean = false;
  let islocal: boolean = false;
  let noinherit: boolean = false;
  let is_without_overlaps: boolean = false;
  let inhcount: number = 0;
  deferrable = (constr_flags & INDEX_CONSTR_CREATE_DEFERRABLE) !== 0;
  initdeferred = (constr_flags & INDEX_CONSTR_CREATE_INIT_DEFERRED) !== 0;
  mark_as_primary = (constr_flags & INDEX_CONSTR_CREATE_MARK_AS_PRIMARY) !== 0;
  is_without_overlaps = (constr_flags & INDEX_CONSTR_CREATE_WITHOUT_OVERLAPS) !== 0;
  // constraint creation support doesn't work while bootstrapping
  // enforce system-table restriction
  if (!allow_system_table_mods && IsSystemRelation(heapRelation) && Mode === NormalProcessing) {
    throw ereport(21, $c, 1952, 'index_constraint_create')(errcode(1088), errmsg("user-defined indexes on system catalog tables are not supported"));
  }
  // primary/unique constraints shouldn't have any expressions
  if (indexInfo.ii_Expressions !== null && constraintType !== CONSTRAINT_EXCLUSION) {
    throw elog(21, $c, 1959, 'index_constraint_create')("constraints cannot have index expressions");
  }
  // If we're manufacturing a constraint for a pre-existing index, we need
  // to get rid of the existing auto dependencies for the index (the ones
  // that index_create() would have made instead of calling this function).
  //
  // Note: this code would not necessarily do the right thing if the index
  // has any expressions or predicate, but we'd never be turning such an
  // index into a UNIQUE or PRIMARY KEY constraint.
  if (constr_flags & INDEX_CONSTR_CREATE_REMOVE_OLD_DEPS) {
    deleteDependencyRecordsForClass(RelationRelationId, indexRelationId, RelationRelationId, DEPENDENCY_AUTO);
  }
  if (parentConstraintId !== 0) {
    islocal = false;
    inhcount = 1;
    noinherit = false;
  } else {
    islocal = true;
    inhcount = 0;
    noinherit = true;
  }
  // Construct a pg_constraint entry.
  conOid = CreateConstraintEntry(constraintName, namespaceId, constraintType, deferrable, initdeferred, true, true, parentConstraintId, heapRelation.rd_id, indexInfo.ii_IndexAttrNumbers, indexInfo.ii_NumIndexKeyAttrs, indexInfo.ii_NumIndexAttrs, InvalidOid, indexRelationId, InvalidOid, null, null, null, null, 0, 32 /* ' ' */, 32 /* ' ' */, null, 0, 32 /* ' ' */, indexInfo.ii_ExclusionOps, null, null, islocal, inhcount, noinherit, is_without_overlaps, is_internal);
  const myself = new ObjectAddress();
  // Is Enforced
  // no domain
  // index OID
  // no foreign key
  // no check constraint
  // Register the index as internally dependent on the constraint.
  //
  // Note that the constraint has a dependency on the table, so we don't
  // need (or want) any direct dependency from the index to the table.
  myself.classId = 2606;
  myself.objectId = conOid;
  myself.objectSubId = 0;
  const idxaddr = new ObjectAddress();
  idxaddr.classId = 1259;
  idxaddr.objectId = indexRelationId;
  idxaddr.objectSubId = 0;
  recordDependencyOn(idxaddr, myself, DEPENDENCY_INTERNAL);
  // Also, if this is a constraint on a partition, give it partition-type
  // dependencies on the parent constraint as well as the table.
  if (parentConstraintId !== 0) {
    const referenced = new ObjectAddress();
    referenced.classId = 2606;
    referenced.objectId = parentConstraintId;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_PARTITION_PRI);
    referenced.classId = 1259;
    referenced.objectId = heapRelation.rd_id;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_PARTITION_SEC);
  }
  // If the constraint is deferrable, create the deferred uniqueness
  // checking trigger.  (The trigger will be given an internal dependency on
  // the constraint by CreateTrigger.)
  if (deferrable) {
    const trigger: CreateTrigStmt = makeNode(CreateTrigStmt, T_CreateTrigStmt);
    trigger.replace = false;
    trigger.isconstraint = true;
    trigger.trigname = constraintType === CONSTRAINT_PRIMARY ? $("PK_ConstraintTrigger") : $("Unique_ConstraintTrigger");
    trigger.relation = null;
    trigger.funcname = SystemFuncName($("unique_key_recheck"));
    trigger.args = null;
    trigger.row = true;
    trigger.timing = TRIGGER_TYPE_AFTER;
    trigger.events = TRIGGER_TYPE_INSERT | TRIGGER_TYPE_UPDATE;
    trigger.columns = null;
    trigger.whenClause = null;
    trigger.transitionRels = null;
    trigger.deferrable = true;
    trigger.initdeferred = initdeferred;
    trigger.constrrel = null;
    CreateTrigger(trigger, null, heapRelation.rd_id, InvalidOid, conOid, indexRelationId, InvalidOid, InvalidOid, null, true, false);
  }
  // If needed, mark the index as primary and/or deferred in pg_index.
  //
  // Note: When making an existing index into a constraint, caller must have
  // a table lock that prevents concurrent table updates; otherwise, there
  // is a risk that concurrent readers of the table will miss seeing this
  // index at all.
  if ((constr_flags & INDEX_CONSTR_CREATE_UPDATE_INDEX) !== 0 && (mark_as_primary || deferrable)) {
    let pg_index: RelationData = null;
    let indexTuple: HeapTupleData = null;
    let indexForm: FormData_pg_index = null;
    let dirty: boolean = false;
    let marked_as_primary: boolean = false;
    pg_index = table_open(IndexRelationId, RowExclusiveLock);
    indexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(indexRelationId), 0, 0, 0);
    if (indexTuple === null) {
      throw elog(21, $c, 2103, 'index_constraint_create')("cache lookup failed for index %u", indexRelationId);
    }
    indexForm = FormData_pg_index.of(GETSTRUCT(indexTuple));
    if (mark_as_primary && !indexForm.indisprimary) {
      indexForm.indisprimary = true;
      dirty = true;
      marked_as_primary = true;
    }
    if (deferrable && indexForm.indimmediate) {
      indexForm.indimmediate = false;
      dirty = true;
    }
    if (dirty) {
      CatalogTupleUpdate(pg_index, indexTuple.t_self, indexTuple);
      // When we mark an existing index as primary, force a relcache
      // flush on its parent table, so that all sessions will become
      // aware that the table now has a primary key.  This is important
      // because it affects some replication behaviors.
      if (marked_as_primary) {
        CacheInvalidateRelcache(heapRelation);
      }
      if (object_access_hook) {
        RunObjectPostAlterHook(2610, indexRelationId, 0, 0, is_internal);
      }
    }
    heap_freetuple(indexTuple);
    table_close(pg_index, RowExclusiveLock);
  }
  return myself;
}

/**
 *   index_drop
 *
 * NOTE: this routine should now only be called through performDeletion(),
 * else associated dependencies won't be cleaned up.
 *
 * If concurrent is true, do a DROP INDEX CONCURRENTLY.  If concurrent is
 * false but concurrent_lock_mode is true, then do a normal DROP INDEX but
 * take a lock for CONCURRENTLY processing.  That is used as part of REINDEX
 * CONCURRENTLY.
 */
export function index_drop(indexId: Oid, concurrent: boolean, concurrent_lock_mode: boolean): void {
  let heapId: Oid = 0;
  let userHeapRelation: RelationData = null;
  let userIndexRelation: RelationData = null;
  let indexRelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let hasexprs: boolean = false;
  let lockmode: LOCKMODE = 0;
  // A temporary relation uses a non-concurrent DROP.  Other backends can't
  // access a temporary relation, so there's no harm in grabbing a stronger
  // lock (see comments in RemoveRelations), and a non-concurrent DROP is
  // more efficient.
  // To drop an index safely, we must grab exclusive lock on its parent
  // table.  Exclusive lock on the index alone is insufficient because
  // another backend might be about to execute a query on the parent table.
  // If it relies on a previously cached list of index OIDs, then it could
  // attempt to access the just-dropped index.  We must therefore take a
  // table lock strong enough to prevent all queries on the table from
  // proceeding until we commit and send out a shared-cache-inval notice
  // that will make them update their index lists.
  //
  // In the concurrent case we avoid this requirement by disabling index use
  // in multiple steps and waiting out any transactions that might be using
  // the index, so we don't need exclusive lock on the parent table. Instead
  // we take ShareUpdateExclusiveLock, to ensure that two sessions aren't
  // doing CREATE/DROP INDEX CONCURRENTLY on the same index.  (We will get
  // AccessExclusiveLock on the index below, once we're sure nobody else is
  // using it.)
  heapId = IndexGetRelation(indexId, false);
  lockmode = concurrent || concurrent_lock_mode ? ShareUpdateExclusiveLock : AccessExclusiveLock;
  userHeapRelation = table_open(heapId, lockmode);
  userIndexRelation = index_open(indexId, lockmode);
  // We might still have open queries using it in our own session, which the
  // above locking won't prevent, so test explicitly.
  CheckTableNotInUse(userIndexRelation, $("DROP INDEX"));
  let heaprelid = LockRelId.alloc();
  let indexrelid = LockRelId.alloc();
  // Drop Index Concurrently is more or less the reverse process of Create
  // Index Concurrently.
  //
  // First we unset indisvalid so queries starting afterwards don't use the
  // index to answer queries anymore.  We have to keep indisready = true so
  // transactions that are still scanning the index can continue to see
  // valid index contents.  For instance, if they are using READ COMMITTED
  // mode, and another transaction makes changes and commits, they need to
  // see those new tuples in the index.
  //
  // After all transactions that could possibly have used the index for
  // queries end, we can unset indisready and indislive, then wait till
  // nobody could be touching it anymore.  (Note: we need indislive because
  // this state must be distinct from the initial state during CREATE INDEX
  // CONCURRENTLY, which has indislive true while indisready and indisvalid
  // are false.  That's because in that state, transactions must examine the
  // index for HOT-safety decisions, while in this state we don't want them
  // to open it at all.)
  //
  // Since all predicate locks on the index are about to be made invalid, we
  // must promote them to predicate locks on the heap.  In the
  // non-concurrent case we can just do that now.  In the concurrent case
  // it's a bit trickier.  The predicate locks must be moved when there are
  // no index scans in progress on the index and no more can subsequently
  // start, so that no new predicate locks can be made on the index.  Also,
  // they must be moved before heap inserts stop maintaining the index, else
  // the conflict with the predicate lock on the index gap could be missed
  // before the lock on the heap relation is in place to detect a conflict
  // based on the heap tuple insert.
  if (concurrent) {
    // We must commit our transaction in order to make the first pg_index
    // state update visible to other sessions.  If the DROP machinery has
    // already performed any other actions (removal of other objects,
    // pg_depend entries, etc), the commit would make those actions
    // permanent, which would leave us with inconsistent catalog state if
    // we fail partway through the following sequence.  Since DROP INDEX
    // CONCURRENTLY is restricted to dropping just one index that has no
    // dependencies, we should get here before anything's been done ---
    // but let's check that to be sure.  We can verify that the current
    // transaction has not executed any transactional updates by checking
    // that no XID has been assigned.
    if (GetTopTransactionIdIfAny() !== InvalidTransactionId) {
      throw ereport(21, $c, 2253, 'index_drop')(errcode(1088), errmsg("DROP INDEX CONCURRENTLY must be first action in transaction"));
    }
    // Mark index invalid by updating its pg_index entry
    index_set_state_flags(indexId, INDEX_DROP_CLEAR_VALID);
    // Invalidate the relcache for the table, so that after this commit
    // all sessions will refresh any cached plans that might reference the
    // index.
    CacheInvalidateRelcache(userHeapRelation);
    // save lockrelid and locktag for below, then close but keep locks
    setPlain(heaprelid, userHeapRelation.rd_lockInfo.lockRelId, 8);
    const heaplocktag = LOCKTAG.alloc();
    heaplocktag.locktag_field1 = heaprelid.dbId, heaplocktag.locktag_field2 = heaprelid.relId, heaplocktag.locktag_field3 = 0, heaplocktag.locktag_field4 = 0, heaplocktag.locktag_type = LOCKTAG_RELATION, heaplocktag.locktag_lockmethodid = 1;
    setPlain(indexrelid, userIndexRelation.rd_lockInfo.lockRelId, 8);
    table_close(userHeapRelation, NoLock);
    index_close(userIndexRelation, NoLock);
    // We must commit our current transaction so that the indisvalid
    // update becomes visible to other transactions; then start another.
    // Note that any previously-built data structures are lost in the
    // commit.  The only data we keep past here are the relation IDs.
    //
    // Before committing, get a session-level lock on the table, to ensure
    // that neither it nor the index can be dropped before we finish. This
    // cannot block, even if someone else is waiting for access, because
    // we already have the same lock within our transaction.
    LockRelationIdForSession(heaprelid, ShareUpdateExclusiveLock);
    LockRelationIdForSession(indexrelid, ShareUpdateExclusiveLock);
    PopActiveSnapshot();
    CommitTransactionCommand();
    StartTransactionCommand();
    // Now we must wait until no running transaction could be using the
    // index for a query.  Use AccessExclusiveLock here to check for
    // running transactions that hold locks of any kind on the table. Note
    // we do not need to worry about xacts that open the table for reading
    // after this point; they will see the index as invalid when they open
    // the relation.
    //
    // Note: the reason we use actual lock acquisition here, rather than
    // just checking the ProcArray and sleeping, is that deadlock is
    // possible if one of the transactions in question is blocked trying
    // to acquire an exclusive lock on our table.  The lock code will
    // detect deadlock and error out properly.
    //
    // Note: we report progress through WaitForLockers() unconditionally
    // here, even though it will only be used when we're called by REINDEX
    // CONCURRENTLY and not when called by DROP INDEX CONCURRENTLY.
    WaitForLockers(setPlain(LOCKTAG.alloc(), heaplocktag, 16), AccessExclusiveLock, true);
    // Updating pg_index might involve TOAST table access, so ensure we
    // have a valid snapshot.
    PushActiveSnapshot(GetTransactionSnapshot());
    // Finish invalidation of index and mark it as dead
    index_concurrently_set_dead(heapId, indexId);
    PopActiveSnapshot();
    // Again, commit the transaction to make the pg_index update visible
    // to other sessions.
    CommitTransactionCommand();
    StartTransactionCommand();
    // Wait till every transaction that saw the old index state has
    // finished.  See above about progress reporting.
    WaitForLockers(setPlain(LOCKTAG.alloc(), heaplocktag, 16), AccessExclusiveLock, true);
    // Re-open relations to allow us to complete our actions.
    //
    // At this point, nothing should be accessing the index, but lets
    // leave nothing to chance and grab AccessExclusiveLock on the index
    // before the physical deletion.
    userHeapRelation = table_open(heapId, ShareUpdateExclusiveLock);
    userIndexRelation = index_open(indexId, AccessExclusiveLock);
  } else {
    // Not concurrent, so just transfer predicate locks and we're good
    TransferPredicateLocksToHeapRelation(userIndexRelation);
  }
  // Schedule physical removal of the files (if any)
  if (userIndexRelation.rd_rel.relkind === 114 /* 'r' */ || userIndexRelation.rd_rel.relkind === 105 /* 'i' */ || userIndexRelation.rd_rel.relkind === 83 /* 'S' */ || userIndexRelation.rd_rel.relkind === 116 /* 't' */ || userIndexRelation.rd_rel.relkind === 109 /* 'm' */) {
    RelationDropStorage(userIndexRelation);
  }
  // ensure that stats are dropped if transaction commits
  pgstat_drop_relation(userIndexRelation);
  // Close and flush the index's relcache entry, to ensure relcache doesn't
  // try to rebuild it while we're deleting catalog entries. We keep the
  // lock though.
  index_close(userIndexRelation, NoLock);
  RelationForgetRelation(indexId);
  // Updating pg_index might involve TOAST table access, so ensure we have a
  // valid snapshot.
  PushActiveSnapshot(GetTransactionSnapshot());
  // fix INDEX relation, and check for expressional index
  indexRelation = table_open(IndexRelationId, RowExclusiveLock);
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexId));
  if (tuple === null) {
    throw elog(21, $c, 2386, 'index_drop')("cache lookup failed for index %u", indexId);
  }
  hasexprs = !heap_attisnull(tuple, Anum_pg_index_indexprs, indexRelation.rd_att);
  CatalogTupleDelete(indexRelation, tuple.t_self);
  ReleaseSysCache(tuple);
  table_close(indexRelation, RowExclusiveLock);
  PopActiveSnapshot();
  // if it has any expression columns, we might have stored statistics about
  // them.
  if (hasexprs) {
    RemoveStatistics(indexId, 0);
  }
  // fix ATTRIBUTE relation
  DeleteAttributeTuples(indexId);
  // fix RELATION relation
  DeleteRelationTuple(indexId);
  // fix INHERITS relation
  DeleteInheritsTuple(indexId, InvalidOid, false, null);
  // We are presently too lazy to attempt to compute the new correct value
  // of relhasindex (the next VACUUM will fix it if necessary). So there is
  // no need to update the pg_class tuple for the owning relation. But we
  // must send out a shared-cache-inval notice on the owning relation to
  // ensure other backends update their relcache lists of indexes.  (In the
  // concurrent case, this is redundant but harmless.)
  CacheInvalidateRelcache(userHeapRelation);
  // Close owning rel, but keep lock
  table_close(userHeapRelation, NoLock);
  // Release the session locks before we go.
  if (concurrent) {
    UnlockRelationIdForSession(heaprelid, ShareUpdateExclusiveLock);
    UnlockRelationIdForSession(indexrelid, ShareUpdateExclusiveLock);
  }
}

// index_build support

/**
 *   BuildIndexInfo
 *     Construct an IndexInfo record for an open index
 *
 * IndexInfo stores the information about the index that's needed by
 * FormIndexDatum, which is used for both index_build() and later insertion
 * of individual index tuples.  Normally we build an IndexInfo for an index
 * just once per command, and then use it for (potentially) many tuples.
 */
export function BuildIndexInfo(index: RelationData): IndexInfo {
  let ii: IndexInfo = null;
  const indexStruct: FormData_pg_index = index.rd_index;
  let i: number = 0;
  let numAtts: number = 0;
  // check the number of keys, and copy attr numbers into the IndexInfo
  numAtts = indexStruct.indnatts;
  if (numAtts < 1 || numAtts > INDEX_MAX_KEYS) {
    throw elog(21, $c, 2471, 'BuildIndexInfo')("invalid indnatts %d for index %u", numAtts, index.rd_id);
  }
  // Create the node, fetching any expressions needed for expressional
  // indexes and index predicate if any.
  ii = makeIndexInfo(indexStruct.indnatts, indexStruct.indnkeyatts, index.rd_rel.relam, RelationGetIndexExpressions(index), RelationGetIndexPredicate(index), indexStruct.indisunique, indexStruct.indnullsnotdistinct, indexStruct.indisready, false, index.rd_indam.amsummarizing, indexStruct.indisexclusion && indexStruct.indisunique);
  // fill in attribute numbers
  for (i = 0; i < numAtts; i++) {
    ii.ii_IndexAttrNumbers[i] = indexStruct.indkey.values$at(i);
  }
  // fetch exclusion constraint info if any
  if (indexStruct.indisexclusion) {
    RelationGetExclusionInfo(index, ii.ii_ExclusionOps$, ii.ii_ExclusionProcs$, ii.ii_ExclusionStrats$);
  }
  return ii;
}

/**
 *   BuildDummyIndexInfo
 *     Construct a dummy IndexInfo record for an open index
 *
 * This differs from the real BuildIndexInfo in that it will never run any
 * user-defined code that might exist in index expressions or predicates.
 * Instead of the real index expressions, we return null constants that have
 * the right types/typmods/collations.  Predicates and exclusion clauses are
 * just ignored.  This is sufficient for the purpose of truncating an index,
 * since we will not need to actually evaluate the expressions or predicates;
 * the only thing that's likely to be done with the data is construction of
 * a tupdesc describing the index's rowtype.
 */
export function BuildDummyIndexInfo(index: RelationData): IndexInfo {
  let ii: IndexInfo = null;
  const indexStruct: FormData_pg_index = index.rd_index;
  let i: number = 0;
  let numAtts: number = 0;
  // check the number of keys, and copy attr numbers into the IndexInfo
  numAtts = indexStruct.indnatts;
  if (numAtts < 1 || numAtts > INDEX_MAX_KEYS) {
    throw elog(21, $c, 2531, 'BuildDummyIndexInfo')("invalid indnatts %d for index %u", numAtts, index.rd_id);
  }
  // Create the node, using dummy index expressions, and pretending there is
  // no predicate.
  ii = makeIndexInfo(indexStruct.indnatts, indexStruct.indnkeyatts, index.rd_rel.relam, RelationGetDummyIndexExpressions(index), null, indexStruct.indisunique, indexStruct.indnullsnotdistinct, indexStruct.indisready, false, index.rd_indam.amsummarizing, indexStruct.indisexclusion && indexStruct.indisunique);
  // fill in attribute numbers
  for (i = 0; i < numAtts; i++) {
    ii.ii_IndexAttrNumbers[i] = indexStruct.indkey.values$at(i);
  }
  // We ignore the exclusion constraint if any
  return ii;
}

/**
 * CompareIndexInfo
 *   Return whether the properties of two indexes (in different tables)
 *   indicate that they have the "same" definitions.
 *
 * Note: passing collations and opfamilies separately is a kludge.  Adding
 * them to IndexInfo may result in better coding here and elsewhere.
 *
 * Use build_attrmap_by_name(index2, index1) to build the attmap.
 */
export function CompareIndexInfo(info1: IndexInfo, info2: IndexInfo, collations1: Arr<Oid>, collations2: Arr<Oid>, opfamilies1: Arr<Oid>, opfamilies2: Arr<Oid>, attmap: AttrMap): boolean {
  let i: number = 0;
  if (info1.ii_Unique !== info2.ii_Unique) {
    return false;
  }
  if (info1.ii_NullsNotDistinct !== info2.ii_NullsNotDistinct) {
    return false;
  }
  // indexes are only equivalent if they have the same access method
  if (info1.ii_Am !== info2.ii_Am) {
    return false;
  }
  // and same number of attributes
  if (info1.ii_NumIndexAttrs !== info2.ii_NumIndexAttrs) {
    return false;
  }
  // and same number of key attributes
  if (info1.ii_NumIndexKeyAttrs !== info2.ii_NumIndexKeyAttrs) {
    return false;
  }
  // and columns match through the attribute map (actual attribute numbers
  // might differ!)  Note that this checks that index columns that are
  // expressions appear in the same positions.  We will next compare the
  // expressions themselves.
  for (i = 0; i < info1.ii_NumIndexAttrs; i++) {
    if (attmap.maplen < info2.ii_IndexAttrNumbers[i]) {
      throw elog(21, $c, 2604, 'CompareIndexInfo')("incorrect attribute map");
    }
    // ignore expressions for now (but check their collation/opfamily)
    if (!(info1.ii_IndexAttrNumbers[i] === InvalidAttrNumber && info2.ii_IndexAttrNumbers[i] === InvalidAttrNumber)) {
      // fail if just one index has an expression in this column
      if (info1.ii_IndexAttrNumbers[i] === InvalidAttrNumber || info2.ii_IndexAttrNumbers[i] === InvalidAttrNumber) {
        return false;
      }
      // both are columns, so check for match after mapping
      if (attmap.attnums[info2.ii_IndexAttrNumbers[i] - 1] !== info1.ii_IndexAttrNumbers[i]) {
        return false;
      }
    }
    // collation and opfamily are not valid for included columns
    if (i >= info1.ii_NumIndexKeyAttrs) {
      continue;
    }
    if (collations1[i] !== collations2[i]) {
      return false;
    }
    if (opfamilies1[i] !== opfamilies2[i]) {
      return false;
    }
  }
  // For expression indexes: either both are expression indexes, or neither
  // is; if they are, make sure the expressions match.
  if (info1.ii_Expressions !== null !== (info2.ii_Expressions !== null)) {
    return false;
  }
  if (info1.ii_Expressions !== null) {
    const found_whole_row = [false];
    let mapped: Node = null;
    mapped = map_variable_attnos(info2.ii_Expressions as any as Node, 1, 0, attmap, InvalidOid, found_whole_row);
    if (found_whole_row[0]) {
      // we could throw an error here, but seems out of scope for this
      // routine.
      return false;
    }
    if (!equal(info1.ii_Expressions, mapped)) {
      return false;
    }
  }
  // Partial index predicates must be identical, if they exist
  if (info1.ii_Predicate === null !== (info2.ii_Predicate === null)) {
    return false;
  }
  if (info1.ii_Predicate !== null) {
    const found_whole_row = [false];
    let mapped: Node = null;
    mapped = map_variable_attnos(info2.ii_Predicate as any as Node, 1, 0, attmap, InvalidOid, found_whole_row);
    if (found_whole_row[0]) {
      // we could throw an error here, but seems out of scope for this
      // routine.
      return false;
    }
    if (!equal(info1.ii_Predicate, mapped)) {
      return false;
    }
  }
  // If they're exclusion indexes, their properties must be identical
  if (info1.ii_ExclusionOps === null !== (info2.ii_ExclusionOps === null)) {
    return false;
  }
  if (info1.ii_ExclusionOps !== null) {
    for (i = 0; i < info1.ii_NumIndexKeyAttrs; i++) {
      if (info1.ii_ExclusionOps[i] !== info2.ii_ExclusionOps[i]) {
        return false;
      }
      if (info1.ii_ExclusionProcs[i] !== info2.ii_ExclusionProcs[i]) {
        return false;
      }
      if (info1.ii_ExclusionStrats[i] !== info2.ii_ExclusionStrats[i]) {
        return false;
      }
    }
  }
  return true;
}

/**
 *   BuildSpeculativeIndexInfo
 *     Add extra state to IndexInfo record
 *
 * For unique indexes, we usually don't want to add info to the IndexInfo for
 * checking uniqueness, since the B-Tree AM handles that directly.  However, in
 * the case of speculative insertion and conflict detection in logical
 * replication, additional support is required.
 *
 * Do this processing here rather than in BuildIndexInfo() to not incur the
 * overhead in the common non-speculative cases.
 */
export function BuildSpeculativeIndexInfo(index: RelationData, ii: IndexInfo): void {
  let indnkeyatts: number = 0;
  let i: number = 0;
  indnkeyatts = index.rd_index.indnkeyatts;
  // fetch info for checking unique indexes
  ii.ii_UniqueOps = numbers(Uint32Array, indnkeyatts);
  ii.ii_UniqueProcs = numbers(Uint32Array, indnkeyatts);
  ii.ii_UniqueStrats = numbers(Uint16Array, indnkeyatts);
  // We have to look up the operator's strategy number.  This provides a
  // cross-check that the operator does match the index.
  // We need the func OIDs and strategy numbers too
  for (i = 0; i < indnkeyatts; i++) {
    ii.ii_UniqueStrats[i] = IndexAmTranslateCompareType(COMPARE_EQ, index.rd_rel.relam, index.rd_opfamily[i], false);
    ii.ii_UniqueOps[i] = get_opfamily_member(index.rd_opfamily[i], index.rd_opcintype[i], index.rd_opcintype[i], toInt16(ii.ii_UniqueStrats[i]));
    if (ii.ii_UniqueOps[i] === 0) {
      throw elog(21, $c, 2748, 'BuildSpeculativeIndexInfo')("missing operator %d(%u,%u) in opfamily %u", ii.ii_UniqueStrats[i], index.rd_opcintype[i], index.rd_opcintype[i], index.rd_opfamily[i]);
    }
    ii.ii_UniqueProcs[i] = get_opcode(ii.ii_UniqueOps[i]);
  }
}

/**
 * IsIndexCompatibleAsArbiter
 *   Return true if two indexes of the same table are interchangeable as
 *   speculative insertion arbiters for INSERT ON CONFLICT.
 *
 * To be interchangeable, the two indexes must agree on which tuples conflict,
 * so every property bearing on that must be identical.  Indexes that merely
 * index the same columns can each have their own notion of what a duplicate
 * is, and treating one as arbiter in place of the other would resolve
 * conflicts the other does not have.
 *
 * This is built for REINDEX CONCURRENTLY: while it processes an arbiter
 * index, an exact copy of it built by index_create_copy() exists alongside,
 * and both copies must arbitrate together for all concurrent sessions to
 * agree on the set of arbiters.
 *
 * Properties that do not affect which tuples conflict, such as validity,
 * are deliberately not examined here; callers must check them as needed.
 */
export function IsIndexCompatibleAsArbiter(indexRel1: RelationData, indexRel2: RelationData): boolean {
  const indexForm1: FormData_pg_index = indexRel1.rd_index;
  const indexForm2: FormData_pg_index = indexRel2.rd_index;
  // Only indexes of the same relation can be compared.
  // must match whether they're unique
  if (indexForm1.indisunique !== indexForm2.indisunique) {
    return false;
  }
  // No support currently for comparing exclusion indexes.
  if (indexForm1.indisexclusion || indexForm2.indisexclusion) {
    return false;
  }
  // a deferrable index detects conflicts at a different time
  if (indexForm1.indimmediate !== indexForm2.indimmediate) {
    return false;
  }
  // the "nulls not distinct" criterion must match
  if (indexForm1.indnullsnotdistinct !== indexForm2.indnullsnotdistinct) {
    return false;
  }
  // number of key attributes must match
  if (indexForm1.indnkeyatts !== indexForm2.indnkeyatts) {
    return false;
  }
  // key columns, and their collations and opfamilies, must match
  for (let i: number = 0; i < indexForm1.indnkeyatts; i++) {
    if (indexForm1.indkey.values$at(i) !== indexForm2.indkey.values$at(i)) {
      return false;
    }
    if (indexRel1.rd_indcollation[i] !== indexRel2.rd_indcollation[i]) {
      return false;
    }
    if (indexRel1.rd_opfamily[i] !== indexRel2.rd_opfamily[i]) {
      return false;
    }
  }
  // index expressions and predicate must match
  if (!equal(RelationGetIndexExpressions(indexRel1), RelationGetIndexExpressions(indexRel2))) {
    return false;
  }
  if (!equal(RelationGetIndexPredicate(indexRel1), RelationGetIndexPredicate(indexRel2))) {
    return false;
  }
  return true;
}

/**
 *   FormIndexDatum
 *     Construct values[] and isnull[] arrays for a new index tuple.
 *
 * indexInfo    Info about the index
 * slot      Heap tuple for which we must prepare an index entry
 * estate      executor state for evaluating any index expressions
 * values      Array of index Datums (output area)
 * isnull      Array of is-null indicators (output area)
 *
 * When there are no index expressions, estate may be NULL.  Otherwise it
 * must be supplied, *and* the ecxt_scantuple slot of its per-tuple expr
 * context must point to the heap tuple passed in.
 *
 * Notice we don't actually call index_form_tuple() here; we just prepare
 * its input arrays values[] and isnull[].  This is because the index AM
 * may wish to alter the data before storage.
 */
export function FormIndexDatum(indexInfo: IndexInfo, slot: TupleTableSlot, estate: EState, values: Arr<Datum>, isnull: Arr<boolean>): void {
  let indexpr_item: ListCell = null;
  let i: number = 0;
  if (indexInfo.ii_Expressions !== null && indexInfo.ii_ExpressionsState === null) {
    // First time through, set up expression evaluation state
    indexInfo.ii_ExpressionsState = ExecPrepareExprList(indexInfo.ii_Expressions, estate);
    // Check caller has set up context correctly
  }
  indexpr_item = list_head(indexInfo.ii_ExpressionsState);
  for (i = 0; i < indexInfo.ii_NumIndexAttrs; i++) {
    const keycol: number = indexInfo.ii_IndexAttrNumbers[i];
    let iDatum: Datum = 0;
    const isNull = [false];
    if (keycol < 0) {
      iDatum = slot_getsysattr(slot, keycol, isNull);
    } else if (keycol !== 0) {
      // Plain index column; get the value we need directly from the
      // heap tuple.
      iDatum = slot_getattr(slot, keycol, isNull);
    } else {
      // Index expression --- need to evaluate it.
      if (indexpr_item === null) {
        throw elog(21, $c, 2891, 'FormIndexDatum')("wrong number of index expressions");
      }
      iDatum = ExecEvalExprSwitchContext(indexpr_item.ptr_value, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), isNull);
      indexpr_item = lnext(indexInfo.ii_ExpressionsState, indexpr_item);
    }
    values[i] = iDatum;
    isnull[i] = isNull[0];
  }
  if (indexpr_item !== null) {
    throw elog(21, $c, 2902, 'FormIndexDatum')("wrong number of index expressions");
  }
}

/**
 * index_update_stats --- update pg_class entry after CREATE INDEX or REINDEX
 *
 * This routine updates the pg_class row of either an index or its parent
 * relation after CREATE INDEX or REINDEX.  Its rather bizarre API is designed
 * to ensure we can do all the necessary work in just one update.
 *
 * hasindex: set relhasindex to this value
 * reltuples: if >= 0, set reltuples to this value; else no change
 *
 * If reltuples >= 0, relpages, relallvisible, and relallfrozen are also
 * updated (using RelationGetNumberOfBlocks() and visibilitymap_count()).
 *
 * NOTE: an important side-effect of this operation is that an SI invalidation
 * message is sent out to all backends --- including me --- causing relcache
 * entries to be flushed or updated with the new data.  This must happen even
 * if we find that no change is needed in the pg_class row.  When updating
 * a heap entry, this ensures that other backends find out about the new
 * index.  When updating an index, it's important because some index AMs
 * expect a relcache flush to occur after REINDEX.
 */
export function index_update_stats(rel: RelationData, hasindex: boolean, reltuples: number): void {
  let update_stats: boolean = false;
  let relpages: BlockNumber = 0; // keep compiler quiet
  const relallvisible = [0];
  const relallfrozen = [0];
  const relid: Oid = rel.rd_id;
  let pg_class: RelationData = null;
  const tuple = [null] as Arr<HeapTupleData>;
  const state_ = [null] as Arr<any>;
  let rd_rel: FormData_pg_class = null;
  let dirty: boolean = false;
  // As a special hack, if we are dealing with an empty table and the
  // existing reltuples is -1, we leave that alone.  This ensures that
  // creating an index as part of CREATE TABLE doesn't cause the table to
  // prematurely look like it's been vacuumed.  The rd_rel we modify may
  // differ from rel->rd_rel due to e.g. commit of concurrent GRANT, but the
  // commands that change reltuples take locks conflicting with ours.  (Even
  // if a command changed reltuples under a weaker lock, this affects only
  // statistics for an empty table.)
  if (reltuples === 0 && rel.rd_rel.reltuples < Math.fround(0)) {
    reltuples = -1;
  }
  // Don't update statistics during binary upgrade, because the indexes are
  // created before the data is moved into place.
  update_stats = reltuples >= 0 && !IsBinaryUpgrade;
  // If autovacuum is off, user may not be expecting table relstats to
  // change.  This can be important when restoring a dump that includes
  // statistics, as the table statistics may be restored before the index is
  // created, and we want to preserve the restored table statistics.
  if (rel.rd_rel.relkind === RELKIND_RELATION || rel.rd_rel.relkind === RELKIND_TOASTVALUE || rel.rd_rel.relkind === RELKIND_MATVIEW) {
    if (AutoVacuumingActive()) {
      const options: StdRdOptions = StdRdOptions.of(rel.rd_options);
      if (options !== null && !options.$m.getBool(options.$o + 16 /* autovacuum.enabled */)) {
        update_stats = false;
      }
    } else {
      update_stats = false;
    }
  }
  // Finish I/O and visibility map buffer locks before
  // systable_inplace_update_begin() locks the pg_class buffer.  The rd_rel
  // we modify may differ from rel->rd_rel due to e.g. commit of concurrent
  // GRANT, but no command changes a relkind from non-index to index.  (Even
  // if one did, relallvisible doesn't break functionality.)
  if (update_stats) {
    relpages = RelationGetNumberOfBlocksInFork(rel, MAIN_FORKNUM);
    if (rel.rd_rel.relkind !== RELKIND_INDEX) {
      visibilitymap_count(rel, relallvisible, relallfrozen);
    }
  }
  // We always update the pg_class row using a non-transactional,
  // overwrite-in-place update.  There are several reasons for this:
  //
  // 1. In bootstrap mode, we have no choice --- UPDATE wouldn't work.
  //
  // 2. We could be reindexing pg_class itself, in which case we can't move
  // its pg_class row because CatalogTupleInsert/CatalogTupleUpdate might
  // not know about all the indexes yet (see reindex_relation).
  //
  // 3. Because we execute CREATE INDEX with just share lock on the parent
  // rel (to allow concurrent index creations), an ordinary update could
  // suffer a tuple-concurrently-updated failure against another CREATE
  // INDEX committing at about the same time.  We can avoid that by having
  // them both do nontransactional updates (we assume they will both be
  // trying to change the pg_class row to the same thing, so it doesn't
  // matter which goes first).
  //
  // It is safe to use a non-transactional update even though our
  // transaction could still fail before committing.  Setting relhasindex
  // true is safe even if there are no indexes (VACUUM will eventually fix
  // it).  And of course the new relpages and reltuples counts are correct
  // regardless.  However, we don't want to change relpages (or
  // relallvisible) if the caller isn't providing an updated reltuples
  // count, because that would bollix the reltuples/relpages ratio which is
  // what's really important.
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_class_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  systable_inplace_update_begin(pg_class, ClassOidIndexId, true, null, 1, firstOf(key), tuple, state_);
  if (tuple[0] === null) {
    throw elog(21, $c, 3037, 'index_update_stats')("could not find tuple for relation %u", relid);
  }
  rd_rel = FormData_pg_class.of(GETSTRUCT(tuple[0]));
  // Should this be a more comprehensive test?
  // Apply required updates, if any, to copied tuple
  dirty = false;
  if (rd_rel.relhasindex !== hasindex) {
    rd_rel.relhasindex = hasindex;
    dirty = true;
  }
  if (update_stats) {
    if (rd_rel.relpages !== (relpages | 0)) {
      rd_rel.relpages = relpages | 0;
      dirty = true;
    }
    if (rd_rel.reltuples !== Math.fround(reltuples)) {
      rd_rel.reltuples = Math.fround(reltuples);
      dirty = true;
    }
    if (rd_rel.relallvisible !== (relallvisible[0] | 0)) {
      rd_rel.relallvisible = relallvisible[0] | 0;
      dirty = true;
    }
    if (rd_rel.relallfrozen !== (relallfrozen[0] | 0)) {
      rd_rel.relallfrozen = relallfrozen[0] | 0;
      dirty = true;
    }
  }
  // If anything changed, write out the tuple
  if (dirty) {
    systable_inplace_update_finish(state_[0], tuple[0]);
    // the above sends transactional and immediate cache inval messages
  } else {
    systable_inplace_update_cancel(state_[0]);
    // While we didn't change relhasindex, CREATE INDEX needs a
    // transactional inval for when the new index's catalog rows become
    // visible.  Other CREATE INDEX and REINDEX code happens to also queue
    // this inval, but keep this in case rare callers rely on this part of
    // our API contract.
    CacheInvalidateRelcacheByTuple(tuple[0]);
  }
  heap_freetuple(tuple[0]);
  table_close(pg_class, RowExclusiveLock);
}

/**
 * index_build - invoke access-method-specific index build procedure
 *
 * On entry, the index's catalog entries are valid, and its physical disk
 * file has been created but is empty.  We call the AM-specific build
 * procedure to fill in the index contents.  We then update the pg_class
 * entries of the index and heap relation as needed, using statistics
 * returned by ambuild as well as data passed by the caller.
 *
 * isreindex indicates we are recreating a previously-existing index.
 * parallel indicates if parallelism may be useful.
 * progress indicates if the backend should update its progress info.
 *
 * Note: before Postgres 8.2, the passed-in heap and index Relations
 * were automatically closed by this routine.  This is no longer the case.
 * The caller opened 'em, and the caller should close 'em.
 */
export function index_build(heapRelation: RelationData, indexRelation: RelationData, indexInfo: IndexInfo, isreindex: boolean, parallel: boolean, progress: boolean): void {
  let stats: IndexBuildResult = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  // sanity checks
  // Determine worker process details for parallel CREATE INDEX.  Currently,
  // only btree, GIN, and BRIN have support for parallel builds.
  //
  // Note that planner considers parallel safety for us.
  if (parallel && Mode === NormalProcessing && indexRelation.rd_indam.amcanbuildparallel) {
    indexInfo.ii_ParallelWorkers = plan_create_index_workers(heapRelation.rd_id, indexRelation.rd_id);
  }
  if (indexInfo.ii_ParallelWorkers === 0) {
    ereport(14, $c, 3155, 'index_build')?.(errmsg_internal("building index \"%s\" on table \"%s\" serially", indexRelation.rd_rel.relname.data, heapRelation.rd_rel.relname.data));
  } else {
    ereport(14, $c, 3160, 'index_build')?.(errmsg_internal("building index \"%s\" on table \"%s\" with request for %d parallel workers", indexRelation.rd_rel.relname.data, heapRelation.rd_rel.relname.data, indexInfo.ii_ParallelWorkers));
  }
  // Switch to the table owner's userid, so that any index functions are run
  // as that user.  Also lock down security-restricted operations and
  // arrange to make GUC variable changes local to this command.
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(heapRelation.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  // Set up initial progress report status
  if (progress) {
    const progress_vals = new BigInt64Array([2n, 1n, 0n, 0n, 0n, 0n]);
    const progress_index = new Int32Array([PROGRESS_CREATEIDX_PHASE, PROGRESS_CREATEIDX_SUBPHASE, PROGRESS_CREATEIDX_TUPLES_DONE, PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL]);
    pgstat_progress_update_multi_param(6, progress_index, progress_vals);
  }
  // Call the access method's build procedure
  stats = indexRelation.rd_indam.ambuild(heapRelation, indexRelation, indexInfo);
  // If this is an unlogged index, we may need to write out an init fork for
  // it -- but we must first check whether one already exists.  If, for
  // example, an unlogged relation is truncated in the transaction that
  // created it, or truncated twice in a subsequent transaction, the
  // relfilenumber won't change, and nothing needs to be done here.
  if (indexRelation.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED && !smgrexists(RelationGetSmgr(indexRelation), INIT_FORKNUM)) {
    smgrcreate(RelationGetSmgr(indexRelation), INIT_FORKNUM, false);
    log_smgrcreate(indexRelation.rd_locator, INIT_FORKNUM);
    indexRelation.rd_indam.ambuildempty(indexRelation);
  }
  // If we found any potentially broken HOT chains, mark the index as not
  // being usable until the current transaction is below the event horizon.
  // See src/backend/access/heap/README.HOT for discussion.  While it might
  // become safe to use the index earlier based on actual cleanup activity
  // and other active transactions, the test for that would be much more
  // complex and would require some form of blocking, so keep it simple and
  // fast by just using the current transaction.
  //
  // However, when reindexing an existing index, we should do nothing here.
  // Any HOT chains that are broken with respect to the index must predate
  // the index's original creation, so there is no need to change the
  // index's usability horizon.  Moreover, we *must not* try to change the
  // index's pg_index entry while reindexing pg_index itself, and this
  // optimization nicely prevents that.  The more complex rules needed for a
  // reindex are handled separately after this function returns.
  //
  // We also need not set indcheckxmin during a concurrent index build,
  // because we won't set indisvalid true until all transactions that care
  // about the broken HOT chains are gone.
  //
  // Therefore, this code path can only be taken during non-concurrent
  // CREATE INDEX.  Thus the fact that heap_update will set the pg_index
  // tuple's xmin doesn't matter, because that tuple was created in the
  // current transaction anyway.  That also means we don't need to worry
  // about any concurrent readers of the tuple; no other transaction can see
  // it yet.
  if (indexInfo.ii_BrokenHotChain && !isreindex && !indexInfo.ii_Concurrent) {
    const indexId: Oid = indexRelation.rd_id;
    let pg_index: RelationData = null;
    let indexTuple: HeapTupleData = null;
    let indexForm: FormData_pg_index = null;
    pg_index = table_open(IndexRelationId, RowExclusiveLock);
    indexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(indexId), 0, 0, 0);
    if (indexTuple === null) {
      throw elog(21, $c, 3261, 'index_build')("cache lookup failed for index %u", indexId);
    }
    indexForm = FormData_pg_index.of(GETSTRUCT(indexTuple));
    // If it's a new index, indcheckxmin shouldn't be set ...
    indexForm.indcheckxmin = true;
    CatalogTupleUpdate(pg_index, indexTuple.t_self, indexTuple);
    heap_freetuple(indexTuple);
    table_close(pg_index, RowExclusiveLock);
  }
  // Update heap and index pg_class rows
  index_update_stats(heapRelation, true, stats.heap_tuples);
  index_update_stats(indexRelation, false, stats.index_tuples);
  // Make the updated catalog row versions visible
  CommandCounterIncrement();
  // If it's for an exclusion constraint, make a second pass over the heap
  // to verify that the constraint is satisfied.  We must not do this until
  // the index is fully valid.  (Broken HOT chains shouldn't matter, though;
  // see comments for IndexCheckExclusion.)
  if (indexInfo.ii_ExclusionOps !== null) {
    IndexCheckExclusion(heapRelation, indexRelation, indexInfo);
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
}

/**
 * IndexCheckExclusion - verify that a new exclusion constraint is satisfied
 *
 * When creating an exclusion constraint, we first build the index normally
 * and then rescan the heap to check for conflicts.  We assume that we only
 * need to validate tuples that are live according to an up-to-date snapshot,
 * and that these were correctly indexed even in the presence of broken HOT
 * chains.  This should be OK since we are holding at least ShareLock on the
 * table, meaning there can be no uncommitted updates from other transactions.
 * (Note: that wouldn't necessarily work for system catalogs, since many
 * operations release write lock early on the system catalogs.)
 */
export function IndexCheckExclusion(heapRelation: RelationData, indexRelation: RelationData, indexInfo: IndexInfo): void {
  let scan: TableScanDescData = null;
  let predicate: ExprState = null;
  let slot: TupleTableSlot = null;
  let estate: EState = null;
  let econtext: ExprContext = null;
  let snapshot: SnapshotData = null;
  // If we are reindexing the target index, mark it as no longer being
  // reindexed, to forestall an Assert in index_beginscan when we try to use
  // the index for probes.  This is OK because the index is now fully valid.
  if (ReindexIsCurrentlyProcessingIndex(indexRelation.rd_id)) {
    ResetReindexProcessing();
  }
  // Need an EState for evaluation of index expressions and partial-index
  // predicates.  Also a slot to hold the current tuple.
  estate = CreateExecutorState();
  econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
  slot = table_slot_create(heapRelation, null);
  // Arrange for econtext's scan tuple to be the tuple under test
  econtext.ecxt_scantuple = slot;
  // Set up execution state for predicate, if any.
  predicate = ExecPrepareQual(indexInfo.ii_Predicate, estate);
  // Scan all live tuples in the base relation.
  snapshot = RegisterSnapshot(GetLatestSnapshot());
  scan = table_beginscan_strat(heapRelation, snapshot, 0, null, true, true);
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  // relation
  // snapshot
  // number of keys
  // scan key
  // buffer access strategy OK
  // syncscan OK
  while (table_scan_getnextslot(scan, ForwardScanDirection, slot)) {
    CHECK_FOR_INTERRUPTS();
    // In a partial index, ignore tuples that don't satisfy the predicate.
    if (predicate !== null) {
      if (!ExecQual(predicate, econtext)) {
        continue;
      }
    }
    // Extract index column values, including computing expressions.
    FormIndexDatum(indexInfo, slot, estate, values, isnull);
    // Check that this tuple has no conflicts.
    check_exclusion_constraint(heapRelation, indexRelation, indexInfo, slot.tts_tid, values, isnull, estate, true);
    MemoryContextReset(econtext.ecxt_per_tuple_memory);
  }
  table_endscan(scan);
  UnregisterSnapshot(snapshot);
  ExecDropSingleTupleTableSlot(slot);
  FreeExecutorState(estate);
  // These may have been pointing to the now-gone estate
  indexInfo.ii_ExpressionsState = null;
  indexInfo.ii_PredicateState = null;
}

/**
 * validate_index - support code for concurrent index builds
 *
 * We do a concurrent index build by first inserting the catalog entry for the
 * index via index_create(), marking it not indisready and not indisvalid.
 * Then we commit our transaction and start a new one, then we wait for all
 * transactions that could have been modifying the table to terminate.  Now
 * we know that any subsequently-started transactions will see the index and
 * honor its constraints on HOT updates; so while existing HOT-chains might
 * be broken with respect to the index, no currently live tuple will have an
 * incompatible HOT update done to it.  We now build the index normally via
 * index_build(), while holding a weak lock that allows concurrent
 * insert/update/delete.  Also, we index only tuples that are valid
 * as of the start of the scan (see table_index_build_scan), whereas a normal
 * build takes care to include recently-dead tuples.  This is OK because
 * we won't mark the index valid until all transactions that might be able
 * to see those tuples are gone.  The reason for doing that is to avoid
 * bogus unique-index failures due to concurrent UPDATEs (we might see
 * different versions of the same row as being valid when we pass over them,
 * if we used HeapTupleSatisfiesVacuum).  This leaves us with an index that
 * does not contain any tuples added to the table while we built the index.
 *
 * Next, we mark the index "indisready" (but still not "indisvalid") and
 * commit the second transaction and start a third.  Again we wait for all
 * transactions that could have been modifying the table to terminate.  Now
 * we know that any subsequently-started transactions will see the index and
 * insert their new tuples into it.  We then take a new reference snapshot
 * which is passed to validate_index().  Any tuples that are valid according
 * to this snap, but are not in the index, must be added to the index.
 * (Any tuples committed live after the snap will be inserted into the
 * index by their originating transaction.  Any tuples committed dead before
 * the snap need not be indexed, because we will wait out all transactions
 * that might care about them before we mark the index valid.)
 *
 * validate_index() works by first gathering all the TIDs currently in the
 * index, using a bulkdelete callback that just stores the TIDs and doesn't
 * ever say "delete it".  (This should be faster than a plain indexscan;
 * also, not all index AMs support full-index indexscan.)  Then we sort the
 * TIDs, and finally scan the table doing a "merge join" against the TID list
 * to see which tuples are missing from the index.  Thus we will ensure that
 * all tuples valid according to the reference snapshot are in the index.
 *
 * Building a unique index this way is tricky: we might try to insert a
 * tuple that is already dead or is in process of being deleted, and we
 * mustn't have a uniqueness failure against an updated version of the same
 * row.  We could try to check the tuple to see if it's already dead and tell
 * index_insert() not to do the uniqueness check, but that still leaves us
 * with a race condition against an in-progress update.  To handle that,
 * we expect the index AM to recheck liveness of the to-be-inserted tuple
 * before it declares a uniqueness error.
 *
 * After completing validate_index(), we wait until all transactions that
 * were alive at the time of the reference snapshot are gone; this is
 * necessary to be sure there are none left with a transaction snapshot
 * older than the reference (and hence possibly able to see tuples we did
 * not index).  Then we mark the index "indisvalid" and commit.  Subsequent
 * transactions will be able to use it for queries.
 *
 * Doing two full table scans is a brute-force strategy.  We could try to be
 * cleverer, eg storing new tuples in a special area of the table (perhaps
 * making the table append-only by setting use_fsm).  However that would
 * add yet more locking issues.
 */
export function validate_index(heapId: Oid, indexId: Oid, snapshot: SnapshotData): void {
  let heapRelation: RelationData = null;
  let indexRelation: RelationData = null;
  let indexInfo: IndexInfo = null;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  {
    const progress_vals = new BigInt64Array([4n, 0n, 0n, 0n, 0n]);
    const progress_index = new Int32Array([PROGRESS_CREATEIDX_PHASE, PROGRESS_CREATEIDX_TUPLES_DONE, PROGRESS_CREATEIDX_TUPLES_TOTAL, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL]);
    pgstat_progress_update_multi_param(5, progress_index, progress_vals);
  }
  // Open and lock the parent heap relation
  heapRelation = table_open(heapId, ShareUpdateExclusiveLock);
  // Switch to the table owner's userid, so that any index functions are run
  // as that user.  Also lock down security-restricted operations and
  // arrange to make GUC variable changes local to this command.
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(heapRelation.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  indexRelation = index_open(indexId, RowExclusiveLock);
  // Fetch info needed for index_insert.  (You might think this should be
  // passed in from DefineIndex, but its copy is long gone due to having
  // been built in a previous transaction.)
  indexInfo = BuildIndexInfo(indexRelation);
  // mark build is concurrent just for consistency
  indexInfo.ii_Concurrent = true;
  const ivinfo = new IndexVacuumInfo();
  // Scan the index and gather up all the TIDs into a tuplesort object.
  ivinfo.index = indexRelation;
  ivinfo.heaprel = heapRelation;
  ivinfo.analyze_only = false;
  ivinfo.is_autovacuum = false;
  ivinfo.report_progress = true;
  ivinfo.estimated_count = true;
  ivinfo.message_level = DEBUG2;
  ivinfo.num_heap_tuples = heapRelation.rd_rel.reltuples;
  ivinfo.strategy = null;
  const state_ = new ValidateIndexState();
  // Encode TIDs as int8 values for the sort, rather than directly sorting
  // item pointers.  This can be significantly faster, primarily because TID
  // is a pass-by-reference type on all platforms, whereas int8 is
  // pass-by-value on most platforms.
  state_.tuplesort = tuplesort_begin_datum(INT8OID, Int8LessOperator, InvalidOid, false, maintenance_work_mem, null, TUPLESORT_NONE);
  state_.htups = state_.itups = state_.tups_inserted = 0;
  // ambulkdelete updates progress metrics
  index_bulk_delete(ivinfo, null, validate_index_callback, state_);
  {
    // Execute the sort
    const progress_vals = new BigInt64Array([5n, 0n, 0n]);
    const progress_index = new Int32Array([PROGRESS_CREATEIDX_PHASE, PROGRESS_SCAN_BLOCKS_DONE, PROGRESS_SCAN_BLOCKS_TOTAL]);
    pgstat_progress_update_multi_param(3, progress_index, progress_vals);
  }
  tuplesort_performsort(state_.tuplesort);
  // Now scan the heap and "merge" it with the index
  pgstat_progress_update_param(PROGRESS_CREATEIDX_PHASE, 6n);
  table_index_validate_scan(heapRelation, indexRelation, indexInfo, snapshot, state_);
  // Done with tuplesort object
  tuplesort_end(state_.tuplesort);
  // Make sure to release resources cached in indexInfo (if needed).
  index_insert_cleanup(indexRelation, indexInfo);
  elog(13, $c, 3587, 'validate_index')?.("validate_index found %.0f heap tuples, %.0f index tuples; inserted %.0f missing tuples", state_.htups, state_.itups, state_.tups_inserted);
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Close rels, but keep locks
  index_close(indexRelation, NoLock);
  table_close(heapRelation, NoLock);
}

/** validate_index_callback - bulkdelete callback to collect the index TIDs */
export function validate_index_callback(itemptr: ItemPointerData, opaque: any): boolean {
  const state_: ValidateIndexState = opaque;
  const encoded: bigint = itemptr_encode(itemptr);
  tuplesort_putdatum(state_.tuplesort, Int64GetDatum(encoded), false);
  state_.itups += 1;
  return false; // never actually delete anything
}

/**
 * index_set_state_flags - adjust pg_index state flags
 *
 * This is used during CREATE/DROP INDEX CONCURRENTLY to adjust the pg_index
 * flags that denote the index's state.
 *
 * Note that CatalogTupleUpdate() sends a cache invalidation message for the
 * tuple, so other sessions will hear about the update as soon as we commit.
 */
export function index_set_state_flags(indexId: Oid, action: IndexStateFlagsAction): void {
  let pg_index: RelationData = null;
  let indexTuple: HeapTupleData = null;
  let indexForm: FormData_pg_index = null;
  // Open pg_index and fetch a writable copy of the index's tuple
  pg_index = table_open(IndexRelationId, RowExclusiveLock);
  indexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(indexId), 0, 0, 0);
  if (indexTuple === null) {
    throw elog(21, $c, 3638, 'index_set_state_flags')("cache lookup failed for index %u", indexId);
  }
  indexForm = FormData_pg_index.of(GETSTRUCT(indexTuple));
  // Perform the requested state change on the copy
  switch (action) {
    case INDEX_CREATE_SET_READY:
      // Set indisready during a CREATE INDEX CONCURRENTLY sequence
      indexForm.indisready = true;
      break;
    case INDEX_CREATE_SET_VALID:
      // Set indisvalid during a CREATE INDEX CONCURRENTLY sequence
      indexForm.indisvalid = true;
      break;
    case INDEX_DROP_CLEAR_VALID:
      // Clear indisvalid during a DROP INDEX CONCURRENTLY sequence
      //
      // If indisready == true we leave it set so the index still gets
      // maintained by active transactions.  We only need to ensure that
      // indisvalid is false.  (We don't assert that either is initially
      // true, though, since we want to be able to retry a DROP INDEX
      // CONCURRENTLY that failed partway through.)
      //
      // Note: the CLUSTER logic assumes that indisclustered cannot be
      // set on any invalid index, so clear that flag too.  For
      // cleanliness, also clear indisreplident.
      indexForm.indisvalid = false;
      indexForm.indisclustered = false;
      indexForm.indisreplident = false;
      break;
    case INDEX_DROP_SET_DEAD:
      // Clear indisready/indislive during DROP INDEX CONCURRENTLY
      //
      // We clear both indisready and indislive, because we not only
      // want to stop updates, we want to prevent sessions from touching
      // the index at all.
      indexForm.indisready = false;
      indexForm.indislive = false;
      break;
  }
  // ... and update it
  CatalogTupleUpdate(pg_index, indexTuple.t_self, indexTuple);
  table_close(pg_index, RowExclusiveLock);
}

/**
 * IndexGetRelation: given an index's relation OID, get the OID of the
 * relation it is an index on.  Uses the system cache.
 */
export function IndexGetRelation(indexId: Oid, missing_ok: boolean): Oid {
  let tuple: HeapTupleData = null;
  let index: FormData_pg_index = null;
  let result: Oid = 0;
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexId));
  if (tuple === null) {
    if (missing_ok) {
      return InvalidOid;
    }
    throw elog(21, $c, 3717, 'IndexGetRelation')("cache lookup failed for index %u", indexId);
  }
  index = FormData_pg_index.of(GETSTRUCT(tuple));
  result = index.indrelid;
  ReleaseSysCache(tuple);
  return result;
}

/** reindex_index - This routine is used to recreate a single index */
export function reindex_index(stmt: ReindexStmt, indexId: Oid, skip_constraint_checks: boolean, persistence: number, params: ReindexParams): void {
  let iRel: RelationData = null;
  let heapRelation: RelationData = null;
  let heapId: Oid = 0;
  const save_userid = [0];
  const save_sec_context = [0];
  let save_nestlevel: number = 0;
  let indexInfo: IndexInfo = null;
  let skipped_constraint: boolean = false;
  const progress: boolean = (params.options & REINDEXOPT_REPORT_PROGRESS) !== 0;
  let set_tablespace: boolean = false;
  const ru0 = new PGRUsage();
  pg_rusage_init(ru0);
  // Open and lock the parent heap relation.  ShareLock is sufficient since
  // we only need to be sure no schema or data changes are going on.
  heapId = IndexGetRelation(indexId, (params.options & REINDEXOPT_MISSING_OK) !== 0);
  // if relation is missing, leave
  if (heapId === 0) {
    return;
  }
  if ((params.options & REINDEXOPT_MISSING_OK) !== 0) {
    heapRelation = try_table_open(heapId, ShareLock);
  } else {
    heapRelation = table_open(heapId, ShareLock);
  }
  // if relation is gone, leave
  if (heapRelation === null) {
    return;
  }
  // Switch to the table owner's userid, so that any index functions are run
  // as that user.  Also lock down security-restricted operations and
  // arrange to make GUC variable changes local to this command.
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(heapRelation.rd_rel.relowner, save_sec_context[0] | SECURITY_RESTRICTED_OPERATION);
  save_nestlevel = NewGUCNestLevel();
  RestrictSearchPath();
  if (progress) {
    const progress_vals = new BigInt64Array([3n, BigInt(indexId)]);
    pgstat_progress_start_command(PROGRESS_COMMAND_CREATE_INDEX, heapId);
    const progress_cols = new Int32Array([PROGRESS_CREATEIDX_COMMAND, PROGRESS_CREATEIDX_INDEX_OID]);
    pgstat_progress_update_multi_param(2, progress_cols, progress_vals);
  }
  // Open the target index relation and get an exclusive lock on it, to
  // ensure that no one else is touching this particular index.
  if ((params.options & REINDEXOPT_MISSING_OK) !== 0) {
    iRel = try_index_open(indexId, AccessExclusiveLock);
  } else {
    iRel = index_open(indexId, AccessExclusiveLock);
  }
  // if index relation is gone, leave
  if (iRel === null) {
    // Roll back any GUC changes
    AtEOXact_GUC(false, save_nestlevel);
    // Restore userid and security context
    SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
    // Close parent heap relation, but keep locks
    table_close(heapRelation, NoLock);
    return;
  }
  if (progress) {
    pgstat_progress_update_param(PROGRESS_CREATEIDX_ACCESS_METHOD_OID, BigInt(iRel.rd_rel.relam));
  }
  // If a statement is available, telling that this comes from a REINDEX
  // command, collect the index for event triggers.
  if (stmt) {
    const address = new ObjectAddress();
    address.classId = 1259;
    address.objectId = indexId;
    address.objectSubId = 0;
    EventTriggerCollectSimpleCommand(cloneAs(ObjectAddress, address), cloneAs(ObjectAddress, InvalidObjectAddress), stmt as any as Node);
  }
  // Partitioned indexes should never get processed here, as they have no
  // physical storage.
  if (iRel.rd_rel.relkind === RELKIND_PARTITIONED_INDEX) {
    throw elog(21, $c, 3841, 'reindex_index')("cannot reindex partitioned index \"%s.%s\"", get_namespace_name(iRel.rd_rel.relnamespace), iRel.rd_rel.relname.data);
  }
  // Don't allow reindex on temp tables of other backends ... their local
  // buffer manager is not going to cope.
  if (iRel.rd_rel.relpersistence === 116 /* 't' */ && !iRel.rd_islocaltemp) {
    throw ereport(21, $c, 3850, 'reindex_index')(errcode(1088), errmsg("cannot reindex temporary tables of other sessions"));
  }
  // Don't allow reindex of an invalid index on TOAST table.  This is a
  // leftover from a failed REINDEX CONCURRENTLY, and if rebuilt it would
  // not be possible to drop it anymore.
  if (IsToastNamespace(iRel.rd_rel.relnamespace) && !get_index_isvalid(indexId)) {
    throw ereport(21, $c, 3861, 'reindex_index')(errcode(1088), errmsg("cannot reindex invalid index on TOAST table"));
  }
  // System relations cannot be moved even if allow_system_table_mods is
  // enabled to keep things consistent with the concurrent case where all
  // the indexes of a relation are processed in series, including indexes of
  // toast relations.
  //
  // Note that this check is not part of CheckRelationTableSpaceMove() as it
  // gets used for ALTER TABLE SET TABLESPACE that could cascade across
  // toast relations.
  if (params.tablespaceOid !== 0 && IsSystemRelation(iRel)) {
    throw ereport(21, $c, 3877, 'reindex_index')(errcode(1088), errmsg("cannot move system relation \"%s\"", iRel.rd_rel.relname.data));
  }
  // Check if the tablespace of this index needs to be changed
  if (params.tablespaceOid !== 0 && CheckRelationTableSpaceMove(iRel, params.tablespaceOid)) {
    set_tablespace = true;
  }
  // Also check for active uses of the index in the current transaction; we
  // don't want to reindex underneath an open indexscan.
  CheckTableNotInUse(iRel, $("REINDEX INDEX"));
  // Set new tablespace, if requested
  if (set_tablespace) {
    // Update its pg_class row
    SetRelationTableSpace(iRel, params.tablespaceOid, InvalidOid);
    // Schedule unlinking of the old index storage at transaction commit.
    RelationDropStorage(iRel);
    RelationAssumeNewRelfilelocator(iRel);
    // Make sure the reltablespace change is visible
    CommandCounterIncrement();
  }
  // All predicate locks on the index are about to be made invalid. Promote
  // them to relation locks on the heap.
  TransferPredicateLocksToHeapRelation(iRel);
  // Fetch info needed for index_build
  indexInfo = BuildIndexInfo(iRel);
  // If requested, skip checking uniqueness/exclusion constraints
  if (skip_constraint_checks) {
    if (indexInfo.ii_Unique || indexInfo.ii_ExclusionOps !== null) {
      skipped_constraint = true;
    }
    indexInfo.ii_Unique = false;
    indexInfo.ii_ExclusionOps = null;
    indexInfo.ii_ExclusionProcs = null;
    indexInfo.ii_ExclusionStrats = null;
  }
  // Suppress use of the target index while rebuilding it
  SetReindexProcessing(heapId, indexId);
  // Create a new physical relation for the index
  RelationSetNewRelfilenumber(iRel, persistence);
  // Initialize the index and rebuild
  // Note: we do not need to re-establish pkey setting
  index_build(heapRelation, iRel, indexInfo, true, true, progress);
  // Re-allow use of target index
  ResetReindexProcessing();
  // If the index is marked invalid/not-ready/dead (ie, it's from a failed
  // CREATE INDEX CONCURRENTLY, or a DROP INDEX CONCURRENTLY failed midway),
  // and we didn't skip a uniqueness check, we can now mark it valid.  This
  // allows REINDEX to be used to clean up in such cases.
  //
  // We can also reset indcheckxmin, because we have now done a
  // non-concurrent index build, *except* in the case where index_build
  // found some still-broken HOT chains. If it did, and we don't have to
  // change any of the other flags, we just leave indcheckxmin alone (note
  // that index_build won't have changed it, because this is a reindex).
  // This is okay and desirable because not updating the tuple leaves the
  // index's usability horizon (recorded as the tuple's xmin value) the same
  // as it was.
  //
  // But, if the index was invalid/not-ready/dead and there were broken HOT
  // chains, we had better force indcheckxmin true, because the normal
  // argument that the HOT chains couldn't conflict with the index is
  // suspect for an invalid index.  (A conflict is definitely possible if
  // the index was dead.  It probably shouldn't happen otherwise, but let's
  // be conservative.)  In this case advancing the usability horizon is
  // appropriate.
  //
  // Another reason for avoiding unnecessary updates here is that while
  // reindexing pg_index itself, we must not try to update tuples in it.
  // pg_index's indexes should always have these flags in their clean state,
  // so that won't happen.
  if (!skipped_constraint) {
    let pg_index: RelationData = null;
    let indexTuple: HeapTupleData = null;
    let indexForm: FormData_pg_index = null;
    let index_bad: boolean = false;
    pg_index = table_open(IndexRelationId, RowExclusiveLock);
    indexTuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(indexId), 0, 0, 0);
    if (indexTuple === null) {
      throw elog(21, $c, 3982, 'reindex_index')("cache lookup failed for index %u", indexId);
    }
    indexForm = FormData_pg_index.of(GETSTRUCT(indexTuple));
    index_bad = !indexForm.indisvalid || !indexForm.indisready || !indexForm.indislive;
    if (index_bad || indexForm.indcheckxmin && !indexInfo.ii_BrokenHotChain) {
      if (!indexInfo.ii_BrokenHotChain) {
        indexForm.indcheckxmin = false;
      } else if (index_bad) {
        indexForm.indcheckxmin = true;
      }
      indexForm.indisvalid = true;
      indexForm.indisready = true;
      indexForm.indislive = true;
      CatalogTupleUpdate(pg_index, indexTuple.t_self, indexTuple);
      // Invalidate the relcache for the table, so that after we commit
      // all sessions will refresh the table's index list.  This ensures
      // that if anyone misses seeing the pg_index row during this
      // update, they'll refresh their list before attempting any update
      // on the table.
      CacheInvalidateRelcache(heapRelation);
    }
    table_close(pg_index, RowExclusiveLock);
  }
  // Log what we did
  if ((params.options & REINDEXOPT_VERBOSE) !== 0) {
    ereport(17, $c, 4015, 'reindex_index')?.(errmsg("index \"%s\" was reindexed", get_rel_name(indexId)), errdetail_internal("%s", pg_rusage_show(ru0)));
  }
  // Roll back any GUC changes executed by index functions
  AtEOXact_GUC(false, save_nestlevel);
  // Restore userid and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Close rels, but keep locks
  index_close(iRel, NoLock);
  table_close(heapRelation, NoLock);
  if (progress) {
    pgstat_progress_end_command();
  }
}

/**
 * reindex_relation - This routine is used to recreate all indexes
 * of a relation (and optionally its toast relation too, if any).
 *
 * "flags" is a bitmask that can include any combination of these bits:
 *
 * REINDEX_REL_PROCESS_TOAST: if true, process the toast table too (if any).
 *
 * REINDEX_REL_SUPPRESS_INDEX_USE: if true, the relation was just completely
 * rebuilt by an operation such as VACUUM FULL or CLUSTER, and therefore its
 * indexes are inconsistent with it.  This makes things tricky if the relation
 * is a system catalog that we might consult during the reindexing.  To deal
 * with that case, we mark all of the indexes as pending rebuild so that they
 * won't be trusted until rebuilt.  The caller is required to call us *without*
 * having made the rebuilt table visible by doing CommandCounterIncrement;
 * we'll do CCI after having collected the index list.  (This way we can still
 * use catalog indexes while collecting the list.)
 *
 * REINDEX_REL_CHECK_CONSTRAINTS: if true, recheck unique and exclusion
 * constraint conditions, else don't.  To avoid deadlocks, VACUUM FULL or
 * CLUSTER on a system catalog must omit this flag.  REINDEX should be used to
 * rebuild an index if constraint inconsistency is suspected.  For optimal
 * performance, other callers should include the flag only after transforming
 * the data in a manner that risks a change in constraint validity.
 *
 * REINDEX_REL_FORCE_INDEXES_UNLOGGED: if true, set the persistence of the
 * rebuilt indexes to unlogged.
 *
 * REINDEX_REL_FORCE_INDEXES_PERMANENT: if true, set the persistence of the
 * rebuilt indexes to permanent.
 *
 * Returns true if any indexes were rebuilt (including toast table's index
 * when relevant).  Note that a CommandCounterIncrement will occur after each
 * index rebuild.
 */
export function reindex_relation(stmt: ReindexStmt, relid: Oid, flags: number, params: ReindexParams): boolean {
  let rel: RelationData = null;
  let toast_relid: Oid = 0;
  let indexIds: List = null;
  let persistence: number = 0;
  let result: boolean = false;
  let indexId: ListCell = null;
  let i: number = 0;
  // Open and lock the relation.  ShareLock is sufficient since we only need
  // to prevent schema and data changes in it.  The lock level used here
  // should match ReindexTable().
  if ((params.options & REINDEXOPT_MISSING_OK) !== 0) {
    rel = try_table_open(relid, ShareLock);
  } else {
    rel = table_open(relid, ShareLock);
  }
  // if relation is gone, leave
  if (rel === null) {
    return false;
  }
  // Partitioned tables should never get processed here, as they have no
  // physical storage.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw elog(21, $c, 4101, 'reindex_relation')("cannot reindex partitioned table \"%s.%s\"", get_namespace_name(rel.rd_rel.relnamespace), rel.rd_rel.relname.data);
  }
  toast_relid = rel.rd_rel.reltoastrelid;
  // Get the list of index OIDs for this relation.  (We trust the relcache
  // to get this with a sequential scan if ignoring system indexes.)
  indexIds = RelationGetIndexList(rel);
  if (flags & REINDEX_REL_SUPPRESS_INDEX_USE) {
    // Suppress use of all the indexes until they are rebuilt
    SetReindexPending(indexIds);
    // Make the new heap contents visible --- now things might be
    // inconsistent!
    CommandCounterIncrement();
  }
  // Reindex the toast table, if any, before the main table.
  //
  // This helps in cases where a corruption in the toast table's index would
  // otherwise error and stop REINDEX TABLE command when it tries to fetch a
  // toasted datum.  This way. the toast table's index is rebuilt and fixed
  // before it is used for reindexing the main table.
  //
  // It is critical to call reindex_relation() *after* the call to
  // RelationGetIndexList() returning the list of indexes on the relation,
  // because reindex_relation() will call CommandCounterIncrement() after
  // every reindex_index().  See REINDEX_REL_SUPPRESS_INDEX_USE for more
  // details.
  if ((flags & REINDEX_REL_PROCESS_TOAST) !== 0 && toast_relid !== 0) {
    // Note that this should fail if the toast relation is missing, so
    // reset REINDEXOPT_MISSING_OK.  Even if a new tablespace is set for
    // the parent relation, the indexes on its toast table are not moved.
    // This rule is enforced by setting tablespaceOid to InvalidOid.
    const newparams = cloneAs(ReindexParams, params);
    newparams.options = (newparams.options & 4294967291) >>> 0;
    newparams.tablespaceOid = InvalidOid;
    result = (+result | +reindex_relation(stmt, toast_relid, flags, newparams)) !== 0;
  }
  // Compute persistence of indexes: same as that of owning rel, unless
  // caller specified otherwise.
  if (flags & REINDEX_REL_FORCE_INDEXES_UNLOGGED) {
    persistence = RELPERSISTENCE_UNLOGGED;
  } else if (flags & REINDEX_REL_FORCE_INDEXES_PERMANENT) {
    persistence = RELPERSISTENCE_PERMANENT;
  } else {
    persistence = rel.rd_rel.relpersistence;
  }
  // Reindex all the indexes.
  i = 1;
  for (let indexId__state = { l: indexIds, i: 0 } as ForEachState; indexId__state.l !== null && indexId__state.i < indexId__state.l.length ? (indexId = ListCell.at(indexId__state.l.elements, indexId__state.i), 1) : (indexId = null, 0); indexId__state.i++) {
    const indexOid: Oid = indexId.oid_value;
    const indexNamespaceId: Oid = get_rel_namespace(indexOid);
    // Skip any invalid indexes on a TOAST table.  These can only be
    // duplicate leftovers from a failed REINDEX CONCURRENTLY, and if
    // rebuilt it would not be possible to drop them anymore.
    if (IsToastNamespace(indexNamespaceId) && !get_index_isvalid(indexOid)) {
      ereport(19, $c, 4180, 'reindex_relation')?.(errcode(1088), errmsg("cannot reindex invalid index \"%s.%s\" on TOAST table, skipping", get_namespace_name(indexNamespaceId), get_rel_name(indexOid)));
      // Remove this invalid toast index from the reindex pending list,
      // as it is skipped here due to the hard failure that would happen
      // in reindex_index(), should we try to process it.
      if (flags & REINDEX_REL_SUPPRESS_INDEX_USE) {
        RemoveReindexPending(indexOid);
      }
      continue;
    }
    reindex_index(stmt, indexOid, (flags & REINDEX_REL_CHECK_CONSTRAINTS) === 0, persistence, params);
    CommandCounterIncrement();
    // Index should no longer be in the pending list
    // Set index rebuild count
    pgstat_progress_update_param(PROGRESS_REPACK_INDEX_REBUILD_COUNT, BigInt(i));
    i++;
  }
  // Close rel, but continue to hold the lock.
  table_close(rel, NoLock);
  result = (+result | +(indexIds !== null)) !== 0;
  return result;
}

//   System index reindexing support
//
// When we are busy reindexing a system index, this code provides support
// for preventing catalog lookups from using that index.  We also make use
// of this to catch attempted uses of user indexes during reindexing of
// those indexes.  This information is propagated to parallel workers;
// attempting to change it during a parallel operation is not permitted.
export let currentlyReindexedHeap: Oid = InvalidOid;
export function set_currentlyReindexedHeap(v: Oid): Oid { return (currentlyReindexedHeap = v); }

export let currentlyReindexedIndex: Oid = InvalidOid;
export function set_currentlyReindexedIndex(v: Oid): Oid { return (currentlyReindexedIndex = v); }

export let pendingReindexedIndexes: List = null;
export function set_pendingReindexedIndexes(v: List): List { return (pendingReindexedIndexes = v); }

export let reindexingNestLevel: number = 0;
export function set_reindexingNestLevel(v: number): number { return (reindexingNestLevel = v); }

/**
 * ReindexIsProcessingHeap
 *   True if heap specified by OID is currently being reindexed.
 */
export function ReindexIsProcessingHeap(heapOid: Oid): boolean {
  return heapOid === currentlyReindexedHeap;
}

/**
 * ReindexIsCurrentlyProcessingIndex
 *   True if index specified by OID is currently being reindexed.
 */
export function ReindexIsCurrentlyProcessingIndex(indexOid: Oid): boolean {
  return indexOid === currentlyReindexedIndex;
}

/**
 * ReindexIsProcessingIndex
 *   True if index specified by OID is currently being reindexed,
 *   or should be treated as invalid because it is awaiting reindex.
 */
export function ReindexIsProcessingIndex(indexOid: Oid): boolean {
  return indexOid === currentlyReindexedIndex || list_member_oid(pendingReindexedIndexes, indexOid);
}

/**
 * SetReindexProcessing
 *   Set flag that specified heap/index are being reindexed.
 */
export function SetReindexProcessing(heapOid: Oid, indexOid: Oid): void {
  // Reindexing is not re-entrant.
  if (currentlyReindexedHeap !== 0) {
    throw elog(21, $c, 4279, 'SetReindexProcessing')("cannot reindex while reindexing");
  }
  currentlyReindexedHeap = heapOid;
  currentlyReindexedIndex = indexOid;
  // Index is no longer "pending" reindex.
  RemoveReindexPending(indexOid);
  // This may have been set already, but in case it isn't, do so now.
  reindexingNestLevel = GetCurrentTransactionNestLevel();
}

/**
 * ResetReindexProcessing
 *   Unset reindexing status.
 */
export function ResetReindexProcessing(): void {
  currentlyReindexedHeap = InvalidOid;
  currentlyReindexedIndex = InvalidOid;
  // reindexingNestLevel remains set till end of (sub)transaction
}

/**
 * SetReindexPending
 *   Mark the given indexes as pending reindex.
 *
 * NB: we assume that the current memory context stays valid throughout.
 */
export function SetReindexPending(indexes: List): void {
  // Reindexing is not re-entrant.
  if (pendingReindexedIndexes) {
    throw elog(21, $c, 4311, 'SetReindexPending')("cannot reindex while reindexing");
  }
  if (IsInParallelMode()) {
    throw elog(21, $c, 4313, 'SetReindexPending')("cannot modify reindex state during a parallel operation");
  }
  pendingReindexedIndexes = list_copy(indexes);
  reindexingNestLevel = GetCurrentTransactionNestLevel();
}

/**
 * RemoveReindexPending
 *   Remove the given index from the pending list.
 */
export function RemoveReindexPending(indexOid: Oid): void {
  if (IsInParallelMode()) {
    throw elog(21, $c, 4326, 'RemoveReindexPending')("cannot modify reindex state during a parallel operation");
  }
  pendingReindexedIndexes = list_delete_oid(pendingReindexedIndexes, indexOid);
}

/**
 * ResetReindexState
 *   Clear all reindexing state during (sub)transaction abort.
 */
export function ResetReindexState(nestLevel: number): void {
  // Because reindexing is not re-entrant, we don't need to cope with nested
  // reindexing states.  We just need to avoid messing up the outer-level
  // state in case a subtransaction fails within a REINDEX.  So checking the
  // current nest level against that of the reindex operation is sufficient.
  if (reindexingNestLevel >= nestLevel) {
    currentlyReindexedHeap = InvalidOid;
    currentlyReindexedIndex = InvalidOid;
    // We needn't try to release the contents of pendingReindexedIndexes;
    // that list should be in a transaction-lifespan context, so it will
    // go away automatically.
    pendingReindexedIndexes = null;
    reindexingNestLevel = 0;
  }
}

/**
 * EstimateReindexStateSpace
 *   Estimate space needed to pass reindex state to parallel workers.
 */
export function EstimateReindexStateSpace(): number {
  return 12 /* pendingReindexedIndexes */ + mul_size(4, list_length(pendingReindexedIndexes));
}

/**
 * SerializeReindexState
 *   Serialize reindex state for parallel workers.
 */
export function SerializeReindexState(maxsize: number, start_address: Ptr): void {
  const sistate: SerializedReindexState = SerializedReindexState.of(start_address);
  let c: number = 0;
  let lc: ListCell = null;
  sistate.currentlyReindexedHeap = currentlyReindexedHeap;
  sistate.currentlyReindexedIndex = currentlyReindexedIndex;
  sistate.numPendingReindexedIndexes = list_length(pendingReindexedIndexes);
  for (let lc__state = { l: pendingReindexedIndexes, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    sistate.pendingReindexedIndexes$put(c++, lc.oid_value);
  }
}

/**
 * RestoreReindexState
 *   Restore reindex state in a parallel worker.
 */
export function RestoreReindexState(reindexstate: any): void {
  const sistate: SerializedReindexState = SerializedReindexState.of(reindexstate);
  let c: number = 0;
  let oldcontext: MemoryContextData = null;
  currentlyReindexedHeap = sistate.currentlyReindexedHeap;
  currentlyReindexedIndex = sistate.currentlyReindexedIndex;
  oldcontext = MemoryContextSwitchTo(TopMemoryContext);
  for (c = 0; c < sistate.numPendingReindexedIndexes; ++c) {
    pendingReindexedIndexes = lappend_oid(pendingReindexedIndexes, sistate.pendingReindexedIndexes$at(c));
  }
  MemoryContextSwitchTo(oldcontext);
  // Note the worker has its own transaction nesting level
  reindexingNestLevel = GetCurrentTransactionNestLevel();
}
