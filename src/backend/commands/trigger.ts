// trigger.c
//   PostgreSQL TRIGGERs support code.
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
// IDENTIFICATION
//   src/backend/commands/trigger.c
import { heap_attisnull, heap_copytuple, heap_form_tuple, heap_freetuple, heap_modify_tuple_by_cols } from '../access/common/heaptuple.ts';
import { relation_close, relation_open } from '../access/common/relation.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { execute_attr_map_slot } from '../access/common/tupconvert.ts';
import { CreateTupleDescCopy } from '../access/common/tupdesc.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { table_close, table_open, table_openrv } from '../access/table/table.ts';
import { CommandCounterIncrement, GetCurrentTransactionNestLevel, IsSubTransaction, XactIsoLevel } from '../access/transam/xact.ts';
import { aclcheck_error, object_aclcheck, object_ownercheck, pg_class_aclcheck } from '../catalog/aclchk.ts';
import { GetNewOidWithIndex, IsSystemClass, IsSystemRelation } from '../catalog/catalog.ts';
import { CheckUsageOnTypesInExpr, recordDependencyOnExpr } from '../catalog/dependency.ts';
import { CatalogTupleDelete, CatalogTupleInsert, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { LookupExplicitNamespace, NameListToString, RangeVarGetRelidExtended, fetch_search_path } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { get_relkind_objtype } from '../catalog/objectaddress.ts';
import { get_partition_parent, map_partition_varattnos } from '../catalog/partition.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { CreateConstraintEntry } from '../catalog/pg_constraint.ts';
import { deleteDependencyRecordsFor, deleteDependencyRecordsForClass, recordDependencyOn } from '../catalog/pg_depend.ts';
import { find_all_inheritors, has_superclass } from '../catalog/pg_inherits.ts';
import { ExecPrepareQual } from '../executor/execExpr.ts';
import { EvalPlanQual, ExecCloseResultRelations, ExecGetTriggerResultRel, ExecPartitionCheck, ExecUpdateLockMode } from '../executor/execMain.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple, ExecForceStoreHeapTuple, ExecResetTupleTable, MakeSingleTupleTableSlot, TTSOpsMinimalTuple, TTSOpsVirtual } from '../executor/execTuples.ts';
import { CreateExecutorState, ExecGetAllUpdatedCols, ExecGetChildToRootMap, ExecGetTriggerNewSlot, ExecGetTriggerOldSlot, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { InstrStartTrigger, InstrStopTrigger } from '../executor/instrument.ts';
import { ExecGetUpdateNewTuple } from '../executor/nodeModifyTable.ts';
import { bms_copy, bms_equal, bms_is_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { lappend, lappend_oid, list_free, list_free_deep, list_make1_impl, list_member_oid } from '../nodes/list.ts';
import { makeAlias, make_ands_implicit } from '../nodes/makefuncs.ts';
import { nodeToString } from '../nodes/outfuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { pull_var_clause } from '../optimizer/util/var.ts';
import { transformWhereClause } from '../parser/parse_clause.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { LookupFuncName } from '../parser/parse_func.ts';
import { free_parsestate, make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation, attnameAttNum } from '../parser/parse_relation.ts';
import { RelationGetPartitionDesc } from '../partitioning/partdesc.ts';
import { expand_generated_columns_in_expr } from '../rewrite/rewriteHandler.ts';
import { ChangeVarNodes } from '../rewrite/rewriteManip.ts';
import { LockRelationOid } from '../storage/lmgr/lmgr.ts';
import { pgstat_end_function_usage, pgstat_init_function_usage } from '../utils/activity/pgstat_function.ts';
import { byteain } from '../utils/adt/bytea.ts';
import { buildint2vector } from '../utils/adt/int.ts';
import { namein, nameout, namestrcpy } from '../utils/adt/name.ts';
import { RI_FKey_fk_upd_check_required, RI_FKey_pk_upd_check_required, RI_FKey_trigger_type } from '../utils/adt/ri_triggers.ts';
import { cstring_to_text, text_to_cstring } from '../utils/adt/varlena.ts';
import { CacheInvalidateRelcache, CacheInvalidateRelcacheByTuple } from '../utils/cache/inval.ts';
import { get_database_name, get_func_rettype, get_namespace_name, get_rel_name, get_rel_relkind } from '../utils/cache/lsyscache.ts';
import { ResetPlanCache } from '../utils/cache/plancache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCacheCopy } from '../utils/cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_plural } from '../utils/error/elog.ts';
import { DirectFunctionCall1Coll, fmgr_info, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { MyDatabaseId, allowSystemTableMods, work_mem } from '../utils/init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, InSecurityRestrictedOperation, SetUserIdAndSecContext } from '../utils/init/miscinit.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { CacheMemoryContext, CurTransactionContext, CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, TopTransactionContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { CurTransactionResourceOwner, CurrentResourceOwner, set_CurrentResourceOwner } from '../utils/resowner/resowner.ts';
import { tuplestore_begin_heap, tuplestore_end, tuplestore_gettupleslot, tuplestore_puttupleslot } from '../utils/sort/tuplestore.ts';
import { GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, SnapshotAnyData } from '../utils/time/snapmgr.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { GETSTRUCT, fastgetattr } from '../../include/access/htup_details.inline.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { TM_Deleted, TM_FailureData, TM_Invisible, TM_Ok, TM_SelfModified, TM_Updated, TUPLE_LOCK_FLAG_FIND_LAST_VERSION } from '../../include/access/tableam.ts';
import { table_tuple_fetch_row_version, table_tuple_lock } from '../../include/access/tableam.inline.ts';
import { TupleDescAttr } from '../../include/access/tupdesc.inline.ts';
import { PG_INT16_MAX } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL, DEPENDENCY_PARTITION_PRI, DEPENDENCY_PARTITION_SEC } from '../../include/catalog/dependency.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { ATTRIBUTE_GENERATED_VIRTUAL } from '../../include/catalog/pg_attribute_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { RELKIND_FOREIGN_TABLE, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_VIEW, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conname, Anum_pg_constraint_connamespace, Anum_pg_constraint_conparentid, CONSTRAINT_TRIGGER, ConstraintNameNspIndexId, ConstraintParentIndexId, ConstraintRelationId } from '../../include/catalog/pg_constraint_d.ts';
import { ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { FormData_pg_trigger } from '../../include/catalog/pg_trigger.ts';
import { Anum_pg_trigger_oid, Anum_pg_trigger_tgargs, Anum_pg_trigger_tgattr, Anum_pg_trigger_tgconstraint, Anum_pg_trigger_tgconstrindid, Anum_pg_trigger_tgconstrrelid, Anum_pg_trigger_tgdeferrable, Anum_pg_trigger_tgenabled, Anum_pg_trigger_tgfoid, Anum_pg_trigger_tginitdeferred, Anum_pg_trigger_tgisinternal, Anum_pg_trigger_tgname, Anum_pg_trigger_tgnargs, Anum_pg_trigger_tgnewtable, Anum_pg_trigger_tgoldtable, Anum_pg_trigger_tgparentid, Anum_pg_trigger_tgqual, Anum_pg_trigger_tgrelid, Anum_pg_trigger_tgtype, TRIGGER_TYPE_AFTER, TRIGGER_TYPE_BEFORE, TRIGGER_TYPE_DELETE, TRIGGER_TYPE_INSERT, TRIGGER_TYPE_INSTEAD, TRIGGER_TYPE_ROW, TRIGGER_TYPE_STATEMENT, TRIGGER_TYPE_TRUNCATE, TRIGGER_TYPE_UPDATE, TriggerConstraintIndexId, TriggerOidIndexId, TriggerRelationId, TriggerRelidNameIndexId } from '../../include/catalog/pg_trigger_d.ts';
import { TRIGGEROID } from '../../include/catalog/pg_type_d.ts';
import { RELOID } from '../../include/catalog/syscache_ids.ts';
import { AFTER_TRIGGER_DEFERRABLE, AFTER_TRIGGER_INITDEFERRED, RI_TRIGGER_FK, RI_TRIGGER_NONE, RI_TRIGGER_PK, SESSION_REPLICATION_ROLE_ORIGIN, SESSION_REPLICATION_ROLE_REPLICA, TRIGGER_DISABLED, TRIGGER_EVENT_BEFORE, TRIGGER_EVENT_DELETE, TRIGGER_EVENT_INSERT, TRIGGER_EVENT_INSTEAD, TRIGGER_EVENT_OPMASK, TRIGGER_EVENT_ROW, TRIGGER_EVENT_TRUNCATE, TRIGGER_EVENT_UPDATE, TRIGGER_FIRES_ON_ORIGIN, TRIGGER_FIRES_ON_REPLICA, TransitionCaptureState, TriggerData } from '../../include/commands/trigger.ts';
import { ExecQual } from '../../include/executor/executor.inline.ts';
import { TriggerInstrumentation } from '../../include/executor/instrument.ts';
import { ExecClearTuple, ExecCopySlot, ExecMaterializeSlot } from '../../include/executor/tuptable.inline.ts';
import { FmgrInfo, FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { SECURITY_LOCAL_USERID_CHANGE } from '../../include/miscadmin.ts';
import { Bitmapset } from '../../include/nodes/bitmapset.ts';
import { LockTupleExclusive, LockWaitBlock } from '../../include/nodes/lockoptions.ts';
import { CMD_DELETE, CMD_INSERT, CMD_MERGE, CMD_UPDATE, T_OidList, T_TriggerData } from '../../include/nodes/nodes.ts';
import { ACL_EXECUTE, ACL_TRIGGER, OBJECT_FUNCTION } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { list_length, list_make_oid_cell } from '../../include/nodes/pg_list.inline.ts';
import { INNER_VAR, OUTER_VAR, PRS2_NEW_VARNO, PRS2_OLD_VARNO } from '../../include/nodes/primnodes.ts';
import { EXPR_KIND_TRIGGER_WHEN } from '../../include/parser/parse_node.ts';
import { PgStat_FunctionCallUsage } from '../../include/pgstat.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { ItemPointerCopy, ItemPointerIsValid, ItemPointerSetInvalid } from '../../include/storage/itemptr.inline.ts';
import { AccessExclusiveLock, AccessShareLock, NoLock, RowExclusiveLock, ShareRowExclusiveLock } from '../../include/storage/lockdefs.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { F_NAMEEQ, F_OIDEQ, F_UNIQUE_KEY_RECHECK } from '../../include/utils/fmgroids.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { Trigger, TriggerDesc } from '../../include/utils/reltrigger.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, View, allocArray, allocObjs, allocOf, allocSome, allocator, asView, assignAs, bare, copyAs, copyNumbers, elemAt, fillAs, firstOf, getPtr, indexOf, memOf, memcpy, newArray, newBytes, numbers, offOf, or64, ptrTo, rawOf, reallocOf, reserve, reserved, setPtr, sizeof, subArr, toInt16, typed } from '../../runtime/c.ts';
import { BoolGetDatum, CStringGetDatum, CharGetDatum, DatumGetCString, DatumGetPointer, Int16GetDatum, Int32GetDatum, NameGetDatum, ObjectIdGetDatum, VARDATA_ANY, callInfo } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { strcmp, strcpy, strlen } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, palloc, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import type { Tuplestorestate } from '../utils/sort/tuplestore.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData } from '../../include/access/relscan.ts';
import type { TM_Result } from '../../include/access/tableam.ts';
import type { TupleConversionMap } from '../../include/access/tupconvert.ts';
import type { TupleDescData } from '../../include/access/tupdesc.ts';
import type { CommandId, int2vector } from '../../include/c.ts';
import type { TriggerEvent } from '../../include/commands/trigger.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { EPQState, EState, ExprContext, ExprState, ResultRelInfo } from '../../include/nodes/execnodes.ts';
import type { LockTupleMode } from '../../include/nodes/lockoptions.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { CmdType, Node } from '../../include/nodes/nodes.ts';
import type { ConstraintsSetStmt, CreateTrigStmt, RenameStmt, TriggerTransition } from '../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../include/nodes/pg_list.ts';
import type { Expr, RangeVar, Var } from '../../include/nodes/primnodes.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { PartitionDescData } from '../../include/partitioning/partdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { RelationData } from '../../include/utils/rel.ts';
import type { ResourceOwnerData } from '../../include/utils/resowner.ts';

export const MIN_CHUNK_SIZE = 1024;
export const AFTER_TRIGGER_OFFSET = 134217727;
export const AFTER_TRIGGER_TUP_BITS = 939524096;
export const AFTER_TRIGGER_FDW_FETCH = 536870912;
export const AFTER_TRIGGER_FDW_REUSE = 0;
export const AFTER_TRIGGER_2CTID = 805306368;
export const AFTER_TRIGGER_CP_UPDATE = 134217728;
export const AFTER_TRIGGER_DONE = 2147483648;
export const AFTER_TRIGGER_IN_PROGRESS = 1073741824;
export const AFTER_TRIGGER_1CTID = 268435456;

export type TriggerFlags = number;

/** Per-trigger SET CONSTRAINT status */
export class SetConstraintTriggerData extends Struct {
  sct_tgoid: Oid = 0;
  sct_tgisdeferred: boolean = false;
  $copy(s: any): void { this.sct_tgoid = s.sct_tgoid; this.sct_tgisdeferred = s.sct_tgisdeferred; }
  $clear(): void { this.sct_tgoid = 0; this.sct_tgisdeferred = false; }
  static at(p: SetConstraintTriggerData, i: number): SetConstraintTriggerData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["sct_tgoid", 0, "u32", 0], ["sct_tgisdeferred", 4, "bool", 0]];
}

/**
 * SET CONSTRAINT intra-transaction status.
 *
 * We make this a single palloc'd object so it can be copied and freed easily.
 *
 * all_isset and all_isdeferred are used to keep track
 * of SET CONSTRAINTS ALL {DEFERRED, IMMEDIATE}.
 *
 * trigstates[] stores per-trigger tgisdeferred settings.
 */
export class SetConstraintStateData extends Struct {
  all_isset: boolean = false;
  all_isdeferred: boolean = false;
  /** number of trigstates[] entries in use */
  numstates: number = 0;
  /** allocated size of trigstates[] */
  numalloc: number = 0;
  trigstates: SetConstraintTriggerData[] = null;
  $copy(s: any): void { this.all_isset = s.all_isset; this.all_isdeferred = s.all_isdeferred; this.numstates = s.numstates; this.numalloc = s.numalloc; }
  $clear(): void { this.all_isset = false; this.all_isdeferred = false; this.numstates = 0; this.numalloc = 0; }
  static at(p: SetConstraintStateData, i: number): SetConstraintStateData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["all_isset", 0, "bool", 0], ["all_isdeferred", 1, "bool", 0], ["numstates", 4, "i32", 0], ["numalloc", 8, "i32", 0], ["trigstates", 12, "obj[]", -1, () => SetConstraintTriggerData]];
}

export class AfterTriggerSharedData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** event type indicator, see trigger.h */
  get ats_event(): TriggerEvent { return this.$m.getU32(this.$o); }
  set ats_event(v: TriggerEvent) { this.$m.setU32(this.$o, v); }
  /** the trigger's ID */
  get ats_tgoid(): Oid { return this.$m.getU32(this.$o + 4); }
  set ats_tgoid(v: Oid) { this.$m.setU32(this.$o + 4, v); }
  /** the relation it's on */
  get ats_relid(): Oid { return this.$m.getU32(this.$o + 8); }
  set ats_relid(v: Oid) { this.$m.setU32(this.$o + 8, v); }
  /** role to execute the trigger */
  get ats_rolid(): Oid { return this.$m.getU32(this.$o + 12); }
  set ats_rolid(v: Oid) { this.$m.setU32(this.$o + 12, v); }
  /** ID for firing cycle */
  get ats_firing_id(): CommandId { return this.$m.getU32(this.$o + 16); }
  set ats_firing_id(v: CommandId) { this.$m.setU32(this.$o + 16, v); }
  /** transition table access */
  get ats_table(): AfterTriggersTableData { return getPtr(this.$m, this.$o + 24, AfterTriggersTableData) as any; }
  set ats_table(v: AfterTriggersTableData) { setPtr(this.$m, this.$o + 24, v); }
  /** modified columns */
  get ats_modifiedcols(): Bitmapset { return getPtr(this.$m, this.$o + 32, Bitmapset) as any; }
  set ats_modifiedcols(v: Bitmapset) { setPtr(this.$m, this.$o + 32, v); }
  static of(p: any): AfterTriggerSharedData { return p === null || p.constructor === AfterTriggerSharedData ? p : p.$m !== undefined ? new AfterTriggerSharedData(p.$m, p.$o) : asView(AfterTriggerSharedData, p); }
  static at(p: Ptr, i: number): AfterTriggerSharedData { return new AfterTriggerSharedData(p.$m, p.$o + i * 40); }
  static from(p: Ptr, n: number): AfterTriggerSharedData { return new AfterTriggerSharedData(p.$m, p.$o + n); }
  static alloc(n: number = 40): AfterTriggerSharedData { const o = reserve(n); return new AfterTriggerSharedData(reserved, o); }
  static palloc(n: number = 40): AfterTriggerSharedData { const o = allocator.take(allocator.current(), n); return new AfterTriggerSharedData(reserved, o); }
  static $size = 40;
}

export class AfterTriggerEventData extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** status bits and offset to shared data */
  get ate_flags(): number { return this.$m.getU32(this.$o); }
  set ate_flags(v: number) { this.$m.setU32(this.$o, v); }
  /** inserted, deleted, or old updated tuple */
  get ate_ctid1(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 4); }
  set ate_ctid1(v: ItemPointerData) { this.ate_ctid1.$set(v); }
  /** new updated tuple */
  get ate_ctid2(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 10); }
  set ate_ctid2(v: ItemPointerData) { this.ate_ctid2.$set(v); }
  get ate_src_part(): Oid { return this.$m.getU32(this.$o + 16); }
  set ate_src_part(v: Oid) { this.$m.setU32(this.$o + 16, v); }
  get ate_dst_part(): Oid { return this.$m.getU32(this.$o + 20); }
  set ate_dst_part(v: Oid) { this.$m.setU32(this.$o + 20, v); }
  static of(p: any): AfterTriggerEventData { return p === null || p.constructor === AfterTriggerEventData ? p : p.$m !== undefined ? new AfterTriggerEventData(p.$m, p.$o) : asView(AfterTriggerEventData, p); }
  static at(p: Ptr, i: number): AfterTriggerEventData { return new AfterTriggerEventData(p.$m, p.$o + i * 24); }
  static from(p: Ptr, n: number): AfterTriggerEventData { return new AfterTriggerEventData(p.$m, p.$o + n); }
  static alloc(n: number = 24): AfterTriggerEventData { const o = reserve(n); return new AfterTriggerEventData(reserved, o); }
  static palloc(n: number = 24): AfterTriggerEventData { const o = allocator.take(allocator.current(), n); return new AfterTriggerEventData(reserved, o); }
  static $size = 24;
}

/** AfterTriggerEventData, minus ate_src_part, ate_dst_part */
export class AfterTriggerEventDataNoOids extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  get ate_flags(): number { return this.$m.getU32(this.$o); }
  set ate_flags(v: number) { this.$m.setU32(this.$o, v); }
  get ate_ctid1(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 4); }
  set ate_ctid1(v: ItemPointerData) { this.ate_ctid1.$set(v); }
  get ate_ctid2(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 10); }
  set ate_ctid2(v: ItemPointerData) { this.ate_ctid2.$set(v); }
  static of(p: any): AfterTriggerEventDataNoOids { return p === null || p.constructor === AfterTriggerEventDataNoOids ? p : p.$m !== undefined ? new AfterTriggerEventDataNoOids(p.$m, p.$o) : asView(AfterTriggerEventDataNoOids, p); }
  static at(p: Ptr, i: number): AfterTriggerEventDataNoOids { return new AfterTriggerEventDataNoOids(p.$m, p.$o + i * 16); }
  static from(p: Ptr, n: number): AfterTriggerEventDataNoOids { return new AfterTriggerEventDataNoOids(p.$m, p.$o + n); }
  static alloc(n: number = 16): AfterTriggerEventDataNoOids { const o = reserve(n); return new AfterTriggerEventDataNoOids(reserved, o); }
  static palloc(n: number = 16): AfterTriggerEventDataNoOids { const o = allocator.take(allocator.current(), n); return new AfterTriggerEventDataNoOids(reserved, o); }
  static $size = 16;
}

/** AfterTriggerEventData, minus ate_*_part and ate_ctid2 */
export class AfterTriggerEventDataOneCtid extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** status bits and offset to shared data */
  get ate_flags(): number { return this.$m.getU32(this.$o); }
  set ate_flags(v: number) { this.$m.setU32(this.$o, v); }
  /** inserted, deleted, or old updated tuple */
  get ate_ctid1(): ItemPointerData { return new ItemPointerData(this.$m, this.$o + 4); }
  set ate_ctid1(v: ItemPointerData) { this.ate_ctid1.$set(v); }
  static of(p: any): AfterTriggerEventDataOneCtid { return p === null || p.constructor === AfterTriggerEventDataOneCtid ? p : p.$m !== undefined ? new AfterTriggerEventDataOneCtid(p.$m, p.$o) : asView(AfterTriggerEventDataOneCtid, p); }
  static at(p: Ptr, i: number): AfterTriggerEventDataOneCtid { return new AfterTriggerEventDataOneCtid(p.$m, p.$o + i * 12); }
  static from(p: Ptr, n: number): AfterTriggerEventDataOneCtid { return new AfterTriggerEventDataOneCtid(p.$m, p.$o + n); }
  static alloc(n: number = 12): AfterTriggerEventDataOneCtid { const o = reserve(n); return new AfterTriggerEventDataOneCtid(reserved, o); }
  static palloc(n: number = 12): AfterTriggerEventDataOneCtid { const o = allocator.take(allocator.current(), n); return new AfterTriggerEventDataOneCtid(reserved, o); }
  static $size = 12;
}

/** AfterTriggerEventData, minus ate_*_part, ate_ctid1 and ate_ctid2 */
export class AfterTriggerEventDataZeroCtids extends View {
  constructor(m: Mem, o: number) { super(); this.$m = m; this.$o = o; }
  /** status bits and offset to shared data */
  get ate_flags(): number { return this.$m.getU32(this.$o); }
  set ate_flags(v: number) { this.$m.setU32(this.$o, v); }
  static of(p: any): AfterTriggerEventDataZeroCtids { return p === null || p.constructor === AfterTriggerEventDataZeroCtids ? p : p.$m !== undefined ? new AfterTriggerEventDataZeroCtids(p.$m, p.$o) : asView(AfterTriggerEventDataZeroCtids, p); }
  static at(p: Ptr, i: number): AfterTriggerEventDataZeroCtids { return new AfterTriggerEventDataZeroCtids(p.$m, p.$o + i * 4); }
  static from(p: Ptr, n: number): AfterTriggerEventDataZeroCtids { return new AfterTriggerEventDataZeroCtids(p.$m, p.$o + n); }
  static alloc(n: number = 4): AfterTriggerEventDataZeroCtids { const o = reserve(n); return new AfterTriggerEventDataZeroCtids(reserved, o); }
  static palloc(n: number = 4): AfterTriggerEventDataZeroCtids { const o = allocator.take(allocator.current(), n); return new AfterTriggerEventDataZeroCtids(reserved, o); }
  static $size = 4;
}

/**
 * To avoid palloc overhead, we keep trigger events in arrays in successively-
 * larger chunks (a slightly more sophisticated version of an expansible
 * array).  The space between CHUNK_DATA_START and freeptr is occupied by
 * AfterTriggerEventData records; the space between endfree and endptr is
 * occupied by AfterTriggerSharedData records.
 */
export class AfterTriggerEventChunk extends Struct {
  /** list link */
  next: AfterTriggerEventChunk = null;
  /** start of free space in chunk */
  freeptr: Ptr = null;
  /** end of free space in chunk */
  endfree: Ptr = null;
  /** end of chunk */
  endptr: Ptr = null;
  $copy(s: any): void { this.next = s.next; this.freeptr = s.freeptr; this.endfree = s.endfree; this.endptr = s.endptr; }
  $clear(): void { this.next = null; this.freeptr = null; this.endfree = null; this.endptr = null; }
  static at(p: AfterTriggerEventChunk, i: number): AfterTriggerEventChunk { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["next", 0, "ptr", 0], ["freeptr", 8, "ptr", 0], ["endfree", 16, "ptr", 0], ["endptr", 24, "ptr", 0]];
}

/** A list of events */
export class AfterTriggerEventList extends Struct {
  head: AfterTriggerEventChunk = null;
  tail: AfterTriggerEventChunk = null;
  /** freeptr of tail chunk */
  tailfree: Ptr = null;
  $copy(s: any): void { this.head = s.head; this.tail = s.tail; this.tailfree = s.tailfree; }
  $clear(): void { this.head = null; this.tail = null; this.tailfree = null; }
  static at(p: AfterTriggerEventList, i: number): AfterTriggerEventList { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["head", 0, "ptr", 0], ["tail", 8, "ptr", 0], ["tailfree", 16, "ptr", 0]];
}

export class AfterTriggersData extends Struct {
  /** next firing ID to assign */
  firing_counter: CommandId = 0;
  /** the active S C state */
  state: SetConstraintStateData = null;
  /** deferred-event list */
  events: AfterTriggerEventList = new AfterTriggerEventList();
  /** memory context for events, if any */
  event_cxt: MemoryContextData = null;
  /** array of structs shown below */
  query_stack: AfterTriggersQueryData = null;
  /** current index in above array */
  query_depth: number = 0;
  /** allocated len of above array */
  maxquerydepth: number = 0;
  /** array of structs shown below */
  trans_stack: AfterTriggersTransData = null;
  /** allocated len of above array */
  maxtransdepth: number = 0;
  $copy(s: any): void { this.firing_counter = s.firing_counter; this.state = s.state; this.events.$set(s.events); this.event_cxt = s.event_cxt; this.query_stack = s.query_stack; this.query_depth = s.query_depth; this.maxquerydepth = s.maxquerydepth; this.trans_stack = s.trans_stack; this.maxtransdepth = s.maxtransdepth; }
  $clear(): void { this.firing_counter = 0; this.state = null; this.events.$zero(); this.event_cxt = null; this.query_stack = null; this.query_depth = 0; this.maxquerydepth = 0; this.trans_stack = null; this.maxtransdepth = 0; }
  static at(p: AfterTriggersData, i: number): AfterTriggersData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 80;
  static $layout: Layout = [["firing_counter", 0, "u32", 0], ["state", 8, "ptr", 0], ["events", 16, "obj", 0, () => AfterTriggerEventList], ["event_cxt", 40, "ptr", 0], ["query_stack", 48, "ptr", 0], ["query_depth", 56, "i32", 0], ["maxquerydepth", 60, "i32", 0], ["trans_stack", 64, "ptr", 0], ["maxtransdepth", 72, "i32", 0]];
}

export class AfterTriggersQueryData extends bare(AfterTriggerEventList) {
  /** foreign tuples for said events */
  fdw_tuplestore: Tuplestorestate = null;
  /** list of AfterTriggersTableData, see below */
  tables: List = null;
  constructor() { super(); this.head = null; this.tail = null; this.tailfree = null; }
  $copy(s: any): void { super.$copy(s); this.fdw_tuplestore = s.fdw_tuplestore; this.tables = s.tables; }
  $clear(): void { super.$clear(); this.fdw_tuplestore = null; this.tables = null; }
  static at(p: AfterTriggersQueryData, i: number): AfterTriggersQueryData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["fdw_tuplestore", 24, "ptr", 0], ["tables", 32, "ptr", 0]];
}

export class AfterTriggersTransData extends Struct {
  /** saved S C state, or NULL if not yet saved */
  state: SetConstraintStateData = null;
  /** saved list pointer */
  events: AfterTriggerEventList = new AfterTriggerEventList();
  /** saved query_depth */
  query_depth: number = 0;
  /** saved firing_counter */
  firing_counter: CommandId = 0;
  $copy(s: any): void { this.state = s.state; this.events.$set(s.events); this.query_depth = s.query_depth; this.firing_counter = s.firing_counter; }
  $clear(): void { this.state = null; this.events.$zero(); this.query_depth = 0; this.firing_counter = 0; }
  static at(p: AfterTriggersTransData, i: number): AfterTriggersTransData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["state", 0, "ptr", 0], ["events", 8, "obj", 0, () => AfterTriggerEventList], ["query_depth", 32, "i32", 0], ["firing_counter", 36, "u32", 0]];
}

export class AfterTriggersTableData extends Struct {
  /** target table's OID */
  relid: Oid = 0;
  /** event type, CMD_INSERT/UPDATE/DELETE */
  cmdType: CmdType = 0;
  /** true when no longer OK to add tuples */
  closed: boolean = false;
  /** did we already queue BS triggers? */
  before_trig_done: boolean = false;
  /** did we already queue AS triggers? */
  after_trig_done: boolean = false;
  /** if so, saved list pointer */
  after_trig_events: AfterTriggerEventList = new AfterTriggerEventList();
  old_tuplestore: Tuplestorestate = null;
  new_tuplestore: Tuplestorestate = null;
  /** for converting to tuplestore's format */
  storeslot: TupleTableSlot = null;
  $copy(s: any): void { this.relid = s.relid; this.cmdType = s.cmdType; this.closed = s.closed; this.before_trig_done = s.before_trig_done; this.after_trig_done = s.after_trig_done; this.after_trig_events.$set(s.after_trig_events); this.old_tuplestore = s.old_tuplestore; this.new_tuplestore = s.new_tuplestore; this.storeslot = s.storeslot; }
  $clear(): void { this.relid = 0; this.cmdType = 0; this.closed = false; this.before_trig_done = false; this.after_trig_done = false; this.after_trig_events.$zero(); this.old_tuplestore = null; this.new_tuplestore = null; this.storeslot = null; }
  static at(p: AfterTriggersTableData, i: number): AfterTriggersTableData { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 64;
  static $layout: Layout = [["relid", 0, "u32", 0], ["cmdType", 4, "e32", 0], ["closed", 8, "bool", 0], ["before_trig_done", 9, "bool", 0], ["after_trig_done", 10, "bool", 0], ["after_trig_events", 16, "obj", 0, () => AfterTriggerEventList], ["old_tuplestore", 40, "ptr", 0], ["new_tuplestore", 48, "ptr", 0], ["storeslot", 56, "ptr", 0]];
}

/** For error reports. */
const $c = 'trigger.c';

// GUC variables
export let SessionReplicationRole: number = SESSION_REPLICATION_ROLE_ORIGIN;
export function set_SessionReplicationRole(v: number): number { return (SessionReplicationRole = v); }

// How many levels deep into trigger execution are we?
export let MyTriggerDepth: number = 0;
export function set_MyTriggerDepth(v: number): number { return (MyTriggerDepth = v); }

// Local function prototypes

/**
 * Create a trigger.  Returns the address of the created trigger.
 *
 * queryString is the source text of the CREATE TRIGGER command.
 * This must be supplied if a whenClause is specified, else it can be NULL.
 *
 * relOid, if nonzero, is the relation on which the trigger should be
 * created.  If zero, the name provided in the statement will be looked up.
 *
 * refRelOid, if nonzero, is the relation to which the constraint trigger
 * refers.  If zero, the constraint relation name provided in the statement
 * will be looked up as needed.
 *
 * constraintOid, if nonzero, says that this trigger is being created
 * internally to implement that constraint.  A suitable pg_depend entry will
 * be made to link the trigger to that constraint.  constraintOid is zero when
 * executing a user-entered CREATE TRIGGER command.  (For CREATE CONSTRAINT
 * TRIGGER, we build a pg_constraint entry internally.)
 *
 * indexOid, if nonzero, is the OID of an index associated with the constraint.
 * We do nothing with this except store it into pg_trigger.tgconstrindid;
 * but when creating a trigger for a deferrable unique constraint on a
 * partitioned table, its children are looked up.  Note we don't cope with
 * invalid indexes in that case.
 *
 * funcoid, if nonzero, is the OID of the function to invoke.  When this is
 * given, stmt->funcname is ignored.
 *
 * parentTriggerOid, if nonzero, is a trigger that begets this one; so that
 * if that trigger is dropped, this one should be too.  There are two cases
 * when a nonzero value is passed for this: 1) when this function recurses to
 * create the trigger on partitions, 2) when creating child foreign key
 * triggers; see CreateFKCheckTrigger() and createForeignKeyActionTriggers().
 *
 * If whenClause is passed, it is an already-transformed expression for
 * WHEN.  In this case, we ignore any that may come in stmt->whenClause.
 *
 * If isInternal is true then this is an internally-generated trigger.
 * This argument sets the tgisinternal field of the pg_trigger entry, and
 * if true causes us to modify the given trigger name to ensure uniqueness.
 *
 * When isInternal is not true we require ACL_TRIGGER permissions on the
 * relation, as well as ACL_EXECUTE on the trigger function.  For internal
 * triggers the caller must apply any required permission checks.
 *
 * When called on partitioned tables, this function recurses to create the
 * trigger on all the partitions, except if isInternal is true, in which
 * case caller is expected to execute recursion on its own.  in_partition
 * indicates such a recursive call; outside callers should pass "false"
 * (but see CloneRowTriggersToPartition).
 */
export function CreateTrigger(stmt: CreateTrigStmt, queryString: Ptr, relOid: Oid, refRelOid: Oid, constraintOid: Oid, indexOid: Oid, funcoid: Oid, parentTriggerOid: Oid, whenClause: Node, isInternal: boolean, in_partition: boolean): ObjectAddress {
  return CreateTriggerFiringOn(stmt, queryString, relOid, refRelOid, constraintOid, indexOid, funcoid, parentTriggerOid, whenClause, isInternal, in_partition, TRIGGER_FIRES_ON_ORIGIN);
}

/**
 * Like the above; additionally the firing condition
 * (always/origin/replica/disabled) can be specified.
 */
export function CreateTriggerFiringOn(stmt: CreateTrigStmt, queryString: Ptr, relOid: Oid, refRelOid: Oid, constraintOid: Oid, indexOid: Oid, funcoid: Oid, parentTriggerOid: Oid, whenClause: Node, isInternal: boolean, in_partition: boolean, trigger_fires_when: number): ObjectAddress {
  let $tmp: Ptr;
  let tgtype: number = 0;
  let ncolumns: number = 0;
  let columns: Arr<number> = null;
  let tgattr: int2vector = null;
  let whenRtable: List = null;
  let qual: Ptr = null;
  let rel: RelationData = null;
  let aclresult: AclResult = 0;
  let tgrel: RelationData = null;
  let pgrel: RelationData = null;
  let tuple: HeapTupleData = null;
  let funcrettype: Oid = 0;
  let trigoid: Oid = InvalidOid;
  let trigname: Ptr = null;
  let constrrelid: Oid = InvalidOid;
  let oldtablename: Ptr = null;
  let newtablename: Ptr = null;
  let partition_recurse: boolean = false;
  let trigger_exists: boolean = false;
  let existing_constraint_oid: Oid = InvalidOid;
  let existing_isInternal: boolean = false;
  let existing_isClone: boolean = false;
  if (relOid !== 0) {
    rel = table_open(relOid, ShareRowExclusiveLock);
  } else {
    rel = table_openrv(stmt.relation, ShareRowExclusiveLock);
  }
  // Triggers must be on tables or views, and there are additional
  // relation-type-specific restrictions.
  if (rel.rd_rel.relkind === RELKIND_RELATION) {
    // Tables can't have INSTEAD OF triggers
    if (stmt.timing !== TRIGGER_TYPE_BEFORE && stmt.timing !== TRIGGER_TYPE_AFTER) {
      throw ereport(21, $c, 227, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a table", rel.rd_rel.relname.data), errdetail("Tables cannot have INSTEAD OF triggers."));
    }
  } else if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    // Partitioned tables can't have INSTEAD OF triggers
    if (stmt.timing !== TRIGGER_TYPE_BEFORE && stmt.timing !== TRIGGER_TYPE_AFTER) {
      throw ereport(21, $c, 238, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a table", rel.rd_rel.relname.data), errdetail("Tables cannot have INSTEAD OF triggers."));
    }
    // FOR EACH ROW triggers have further restrictions
    if (stmt.row) {
      // Disallow use of transition tables.
      //
      // Note that we have another restriction about transition tables
      // in partitions; search for 'has_superclass' below for an
      // explanation.  The check here is just to protect from the fact
      // that if we allowed it here, the creation would succeed for a
      // partitioned table with no partitions, but would be blocked by
      // the other restriction when the first partition was created,
      // which is very unfriendly behavior.
      if (stmt.transitionRels !== null) {
        throw ereport(21, $c, 261, 'CreateTriggerFiringOn')(errcode(1088), errmsg("\"%s\" is a partitioned table", rel.rd_rel.relname.data), errdetail("ROW triggers with transition tables are not supported on partitioned tables."));
      }
    }
  } else if (rel.rd_rel.relkind === RELKIND_VIEW) {
    // Views can have INSTEAD OF triggers (which we check below are
    // row-level), or statement-level BEFORE/AFTER triggers.
    if (stmt.timing !== TRIGGER_TYPE_INSTEAD && stmt.row) {
      throw ereport(21, $c, 275, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a view", rel.rd_rel.relname.data), errdetail("Views cannot have row-level BEFORE or AFTER triggers."));
    }
    // Disallow TRUNCATE triggers on VIEWs
    if (stmt.events & 32) {
      throw ereport(21, $c, 282, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a view", rel.rd_rel.relname.data), errdetail("Views cannot have TRUNCATE triggers."));
    }
  } else if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    if (stmt.timing !== TRIGGER_TYPE_BEFORE && stmt.timing !== TRIGGER_TYPE_AFTER) {
      throw ereport(21, $c, 292, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a foreign table", rel.rd_rel.relname.data), errdetail("Foreign tables cannot have INSTEAD OF triggers."));
    }
    // We disallow constraint triggers to protect the assumption that
    // triggers on FKs can't be deferred.  See notes with AfterTriggers
    // data structures, below.
    if (stmt.isconstraint) {
      throw ereport(21, $c, 304, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a foreign table", rel.rd_rel.relname.data), errdetail("Foreign tables cannot have constraint triggers."));
    }
  } else {
    throw ereport(21, $c, 311, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("relation \"%s\" cannot have triggers", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
  if (!allowSystemTableMods && IsSystemRelation(rel)) {
    throw ereport(21, $c, 318, 'CreateTriggerFiringOn')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rel.rd_rel.relname.data));
  }
  if (stmt.isconstraint) {
    // We must take a lock on the target relation to protect against
    // concurrent drop.  It's not clear that AccessShareLock is strong
    // enough, but we certainly need at least that much... otherwise, we
    // might end up creating a pg_constraint entry referencing a
    // nonexistent table.
    if (refRelOid !== 0) {
      LockRelationOid(refRelOid, AccessShareLock);
      constrrelid = refRelOid;
    } else if (stmt.constrrel !== null) {
      constrrelid = RangeVarGetRelidExtended(stmt.constrrel, 1, 0, null, null);
    }
  }
  // permission checks
  if (!isInternal) {
    aclresult = pg_class_aclcheck(rel.rd_id, GetUserId(), 64n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
    }
    if (constrrelid !== 0) {
      aclresult = pg_class_aclcheck(constrrelid, GetUserId(), 64n);
      if (aclresult !== ACLCHECK_OK) {
        aclcheck_error(aclresult, get_relkind_objtype(get_rel_relkind(constrrelid)), get_rel_name(constrrelid));
      }
    }
  }
  // When called on a partitioned table to create a FOR EACH ROW trigger
  // that's not internal, we create one trigger for each partition, too.
  //
  // For that, we'd better hold lock on all of them ahead of time.
  partition_recurse = !isInternal && stmt.row && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
  if (partition_recurse) {
    list_free(find_all_inheritors(rel.rd_id, ShareRowExclusiveLock, null));
  }
  // Compute tgtype
  tgtype = 0;
  if (stmt.row) {
    tgtype |= 1;
  }
  tgtype |= stmt.timing;
  tgtype |= stmt.events;
  // Disallow ROW-level TRUNCATE triggers
  if ((tgtype & 1) !== 0 && (tgtype & 32) !== 0) {
    throw ereport(21, $c, 382, 'CreateTriggerFiringOn')(errcode(1088), errmsg("TRUNCATE FOR EACH ROW triggers are not supported"));
  }
  // INSTEAD triggers must be row-level, and can't have WHEN or columns
  if ((tgtype & 66) === 64) {
    if ((tgtype & 1) === 0) {
      throw ereport(21, $c, 390, 'CreateTriggerFiringOn')(errcode(1088), errmsg("INSTEAD OF triggers must be FOR EACH ROW"));
    }
    if (stmt.whenClause) {
      throw ereport(21, $c, 394, 'CreateTriggerFiringOn')(errcode(1088), errmsg("INSTEAD OF triggers cannot have WHEN conditions"));
    }
    if (stmt.columns !== null) {
      throw ereport(21, $c, 398, 'CreateTriggerFiringOn')(errcode(1088), errmsg("INSTEAD OF triggers cannot have column lists"));
    }
  }
  // We don't yet support naming ROW transition variables, but the parser
  // recognizes the syntax so we can give a nicer message here.
  //
  // Per standard, REFERENCING TABLE names are only allowed on AFTER
  // triggers.  Per standard, REFERENCING ROW names are not allowed with FOR
  // EACH STATEMENT.  Per standard, each OLD/NEW, ROW/TABLE permutation is
  // only allowed once.  Per standard, OLD may not be specified when
  // creating a trigger only for INSERT, and NEW may not be specified when
  // creating a trigger only for DELETE.
  //
  // Notice that the standard allows an AFTER ... FOR EACH ROW trigger to
  // reference both ROW and TABLE transition data.
  if (stmt.transitionRels !== null) {
    const varList: List = stmt.transitionRels;
    let lc: ListCell = null;
    for (let lc__state = { l: varList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const tt: TriggerTransition = lc.ptr_value;
      if (!tt.isTable) {
        throw ereport(21, $c, 427, 'CreateTriggerFiringOn')(errcode(1088), errmsg("ROW variable naming in the REFERENCING clause is not supported"), errhint("Use OLD TABLE or NEW TABLE for naming transition tables."));
      }
      // Because of the above test, we omit further ROW-related testing
      // below.  If we later allow naming OLD and NEW ROW variables,
      // adjustments will be needed below.
      if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
        throw ereport(21, $c, 439, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a foreign table", rel.rd_rel.relname.data), errdetail("Triggers on foreign tables cannot have transition tables."));
      }
      if (rel.rd_rel.relkind === RELKIND_VIEW) {
        throw ereport(21, $c, 446, 'CreateTriggerFiringOn')(errcode(151027844), errmsg("\"%s\" is a view", rel.rd_rel.relname.data), errdetail("Triggers on views cannot have transition tables."));
      }
      // We currently don't allow row-level triggers with transition
      // tables on partition or inheritance children.  Such triggers
      // would somehow need to see tuples converted to the format of the
      // table they're attached to, and it's not clear which subset of
      // tuples each child should see.  See also the prohibitions in
      // ATExecAttachPartition() and ATExecAddInherit().
      if ((tgtype & 1) !== 0 && has_superclass(rel.rd_id)) {
        // Use appropriate error message.
        if (rel.rd_rel.relispartition) {
          throw ereport(21, $c, 464, 'CreateTriggerFiringOn')(errcode(1088), errmsg("ROW triggers with transition tables are not supported on partitions"));
        } else {
          throw ereport(21, $c, 468, 'CreateTriggerFiringOn')(errcode(1088), errmsg("ROW triggers with transition tables are not supported on inheritance children"));
        }
      }
      if (stmt.timing !== TRIGGER_TYPE_AFTER) {
        throw ereport(21, $c, 474, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("transition table name can only be specified for an AFTER trigger"));
      }
      if (tgtype & 32) {
        throw ereport(21, $c, 479, 'CreateTriggerFiringOn')(errcode(1088), errmsg("TRUNCATE triggers with transition tables are not supported"));
      }
      // We currently don't allow multi-event triggers ("INSERT OR
      // UPDATE") with transition tables, because it's not clear how to
      // handle INSERT ... ON CONFLICT statements which can fire both
      // INSERT and UPDATE triggers.  We show the inserted tuples to
      // INSERT triggers and the updated tuples to UPDATE triggers, but
      // it's not yet clear what INSERT OR UPDATE trigger should see.
      // This restriction could be lifted if we can decide on the right
      // semantics in a later release.
      if ((tgtype & 4 ? 1 : 0) + (tgtype & 16 ? 1 : 0) + (tgtype & 8 ? 1 : 0) !== 1) {
        throw ereport(21, $c, 496, 'CreateTriggerFiringOn')(errcode(1088), errmsg("transition tables cannot be specified for triggers with more than one event"));
      }
      // We currently don't allow column-specific triggers with
      // transition tables.  Per spec, that seems to require
      // accumulating separate transition tables for each combination of
      // columns, which is a lot of work for a rather marginal feature.
      if (stmt.columns !== null) {
        throw ereport(21, $c, 507, 'CreateTriggerFiringOn')(errcode(1088), errmsg("transition tables cannot be specified for triggers with column lists"));
      }
      // We disallow constraint triggers with transition tables, to
      // protect the assumption that such triggers can't be deferred.
      // See notes with AfterTriggers data structures, below.
      //
      // Currently this is enforced by the grammar, so just Assert here.
      if (tt.isNew) {
        if (!((tgtype & 4) !== 0 || (tgtype & 16) !== 0)) {
          throw ereport(21, $c, 524, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("NEW TABLE can only be specified for an INSERT or UPDATE trigger"));
        }
        if (newtablename !== null) {
          throw ereport(21, $c, 529, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("NEW TABLE cannot be specified multiple times"));
        }
        newtablename = tt.name;
      } else {
        if (!((tgtype & 8) !== 0 || (tgtype & 16) !== 0)) {
          throw ereport(21, $c, 539, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("OLD TABLE can only be specified for a DELETE or UPDATE trigger"));
        }
        if (oldtablename !== null) {
          throw ereport(21, $c, 544, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("OLD TABLE cannot be specified multiple times"));
        }
        oldtablename = tt.name;
      }
    }
    if (newtablename !== null && oldtablename !== null && strcmp(newtablename, oldtablename) === 0) {
      throw ereport(21, $c, 554, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("OLD TABLE name and NEW TABLE name cannot be the same"));
    }
  }
  // Parse the WHEN clause, if any and we weren't passed an already
  // transformed one.
  //
  // Note that as a side effect, we fill whenRtable when parsing.  If we got
  // an already parsed clause, this does not occur, which is what we want --
  // no point in adding redundant dependencies below.
  if (whenClause === null && stmt.whenClause !== null) {
    let pstate: ParseState = null;
    let nsitem: ParseNamespaceItem = null;
    let varList: List = null;
    let lc: ListCell = null;
    // Set up a pstate to parse with
    pstate = make_parsestate(null);
    pstate.p_sourcetext = queryString;
    // Set up nsitems for OLD and NEW references.
    //
    // 'OLD' must always have varno equal to 1 and 'NEW' equal to 2.
    nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, makeAlias($("old"), null), false, false);
    addNSItemToQuery(pstate, nsitem, false, true, true);
    nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, makeAlias($("new"), null), false, false);
    addNSItemToQuery(pstate, nsitem, false, true, true);
    // Transform expression.  Copy to be sure we don't modify original
    whenClause = transformWhereClause(pstate, copyObjectImpl(stmt.whenClause), EXPR_KIND_TRIGGER_WHEN, $("WHEN"));
    // we have to fix its collations too
    assign_expr_collations(pstate, whenClause);
    // Check for disallowed references to OLD/NEW.
    //
    // NB: pull_var_clause is okay here only because we don't allow
    // subselects in WHEN clauses; it would fail to examine the contents
    // of subselects.
    varList = pull_var_clause(whenClause, 0);
    for (let lc__state = { l: varList, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const var_: Var = lc.ptr_value;
      switch (var_.varno) {
        case PRS2_OLD_VARNO:
          if ((tgtype & 1) === 0) {
            throw ereport(21, $c, 618, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("statement trigger's WHEN condition cannot reference column values"), parser_errposition(pstate, var_.location));
          }
          if (tgtype & 4) {
            throw ereport(21, $c, 623, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("INSERT trigger's WHEN condition cannot reference OLD values"), parser_errposition(pstate, var_.location));
          }
          // system columns are okay here
          break;
        case PRS2_NEW_VARNO:
          if ((tgtype & 1) === 0) {
            throw ereport(21, $c, 631, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("statement trigger's WHEN condition cannot reference column values"), parser_errposition(pstate, var_.location));
          }
          if (tgtype & 8) {
            throw ereport(21, $c, 636, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("DELETE trigger's WHEN condition cannot reference NEW values"), parser_errposition(pstate, var_.location));
          }
          if (var_.varattno < 0 && (tgtype & 66) === 2) {
            throw ereport(21, $c, 641, 'CreateTriggerFiringOn')(errcode(1088), errmsg("BEFORE trigger's WHEN condition cannot reference NEW system columns"), parser_errposition(pstate, var_.location));
          }
          if ((tgtype & 66) === 2 && var_.varattno === 0 && rel.rd_att.constr !== null && (rel.rd_att.constr.has_generated_stored || rel.rd_att.constr.has_generated_virtual)) {
            throw ereport(21, $c, 650, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("BEFORE trigger's WHEN condition cannot reference NEW generated columns"), errdetail("A whole-row reference is used and the table contains generated columns."), parser_errposition(pstate, var_.location));
          }
          if ((tgtype & 66) === 2 && var_.varattno > 0 && TupleDescAttr(rel.rd_att, var_.varattno - 1).attgenerated !== 0) {
            throw ereport(21, $c, 658, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("BEFORE trigger's WHEN condition cannot reference NEW generated columns"), errdetail("Column \"%s\" is a generated column.", TupleDescAttr(rel.rd_att, var_.varattno - 1).attname.data), parser_errposition(pstate, var_.location));
          }
          break;
        default:
          // can't happen without add_missing_from, so just elog
          throw elog(21, $c, 667, 'CreateTriggerFiringOn')("trigger WHEN condition cannot contain references to other relations");
          break;
      }
    }
    // we'll need the rtable for recordDependencyOnExpr
    whenRtable = pstate.p_rtable;
    qual = nodeToString(whenClause);
    free_parsestate(pstate);
  } else if (whenClause === null) {
    whenClause = null;
    whenRtable = null;
    qual = null;
  } else {
    qual = nodeToString(whenClause);
    whenRtable = null;
  }
  // Find and validate the trigger function.
  if (funcoid === 0) {
    funcoid = LookupFuncName(stmt.funcname, 0, null, false);
  }
  if (!isInternal) {
    aclresult = object_aclcheck(ProcedureRelationId, funcoid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, NameListToString(stmt.funcname));
    }
  }
  funcrettype = get_func_rettype(funcoid);
  if (funcrettype !== TRIGGEROID) {
    throw ereport(21, $c, 705, 'CreateTriggerFiringOn')(errcode(117833860), errmsg("function %s must return type %s", NameListToString(stmt.funcname), "trigger"));
  }
  // Scan pg_trigger to see if there is already a trigger of the same name.
  // Skip this for internally generated triggers, since we'll modify the
  // name to be unique below.
  //
  // NOTE that this is cool only because we have ShareRowExclusiveLock on
  // the relation, so the trigger set won't be changing underneath us.
  tgrel = table_open(TriggerRelationId, RowExclusiveLock);
  if (!isInternal) {
    let tgscan: SysScanDescData = null;
    const skeys = allocArray(ScanKeyData, 2);
    ScanKeyInit(skeys[0], Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
    ScanKeyInit(skeys[1], Anum_pg_trigger_tgname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(stmt.trigname));
    tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 2, firstOf(skeys));
    // There should be at most one matching tuple
    if ((tuple = systable_getnext(tgscan)) !== null) {
      const oldtrigger: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(tuple));
      trigoid = oldtrigger.oid;
      existing_constraint_oid = oldtrigger.tgconstraint;
      existing_isInternal = oldtrigger.tgisinternal;
      existing_isClone = oldtrigger.tgparentid !== 0;
      trigger_exists = true;
      // copy the tuple to use in CatalogTupleUpdate()
      tuple = heap_copytuple(tuple);
    }
    systable_endscan(tgscan);
  }
  if (!trigger_exists) {
    // Generate the OID for the new trigger.
    trigoid = GetNewOidWithIndex(tgrel, TriggerOidIndexId, Anum_pg_trigger_oid);
  } else {
    // If OR REPLACE was specified, we'll replace the old trigger;
    // otherwise complain about the duplicate name.
    if (!stmt.replace) {
      throw ereport(21, $c, 766, 'CreateTriggerFiringOn')(errcode(290948), errmsg("trigger \"%s\" for relation \"%s\" already exists", stmt.trigname, rel.rd_rel.relname.data));
    }
    // An internal trigger or a child trigger (isClone) cannot be replaced
    // by a user-defined trigger.  However, skip this test when
    // in_partition, because then we're recursing from a partitioned table
    // and the check was made at the parent level.
    if ((existing_isInternal || existing_isClone) && !isInternal && !in_partition) {
      throw ereport(21, $c, 779, 'CreateTriggerFiringOn')(errcode(290948), errmsg("trigger \"%s\" for relation \"%s\" is an internal or a child trigger", stmt.trigname, rel.rd_rel.relname.data));
    }
    // It is not allowed to replace with a constraint trigger; gram.y
    // should have enforced this already.
    // It is not allowed to replace an existing constraint trigger,
    // either.  (The reason for these restrictions is partly that it seems
    // difficult to deal with pending trigger events in such cases, and
    // partly that the command might imply changing the constraint's
    // properties as well, which doesn't seem nice.)
    if (existing_constraint_oid !== 0) {
      throw ereport(21, $c, 798, 'CreateTriggerFiringOn')(errcode(290948), errmsg("trigger \"%s\" for relation \"%s\" is a constraint trigger", stmt.trigname, rel.rd_rel.relname.data));
    }
  }
  // If it's a user-entered CREATE CONSTRAINT TRIGGER command, make a
  // corresponding pg_constraint entry.
  if (stmt.isconstraint && constraintOid === 0) {
    // Internal callers should have made their own constraints
    constraintOid = CreateConstraintEntry(stmt.trigname, rel.rd_rel.relnamespace, CONSTRAINT_TRIGGER, stmt.deferrable, stmt.initdeferred, true, true, InvalidOid, rel.rd_id, null, 0, 0, InvalidOid, InvalidOid, InvalidOid, null, null, null, null, 0, 32 /* ' ' */, 32 /* ' ' */, null, 0, 32 /* ' ' */, null, null, null, true, 0, true, false, isInternal);
    // Is Enforced
    // no parent
    // no conkey
    // no domain
    // no index
    // no foreign key
    // no exclusion
    // no check constraint
    // islocal
    // inhcount
    // noinherit
    // conperiod
    // is_internal
  }
  // If trigger is internally generated, modify the provided trigger name to
  // ensure uniqueness by appending the trigger OID.  (Callers will usually
  // supply a simple constant trigger name in these cases.)
  if (isInternal) {
    const internaltrigname = newBytes(64);
    pg_snprintf(internaltrigname, 64, "%s_%u", stmt.trigname, trigoid);
    trigname = internaltrigname;
  } else {
    // user-defined trigger; use the specified trigger name as-is
    trigname = stmt.trigname;
  }
  const nulls = newArray(19, false);
  // Build the new pg_trigger tuple.
  fillAs(nulls, "bool", 0, 19);
  const values = newArray<Datum>(19, 0);
  values[Anum_pg_trigger_oid - 1] = ObjectIdGetDatum(trigoid);
  values[Anum_pg_trigger_tgrelid - 1] = ObjectIdGetDatum(rel.rd_id);
  values[Anum_pg_trigger_tgparentid - 1] = ObjectIdGetDatum(parentTriggerOid);
  values[Anum_pg_trigger_tgname - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(trigname));
  values[Anum_pg_trigger_tgfoid - 1] = ObjectIdGetDatum(funcoid);
  values[Anum_pg_trigger_tgtype - 1] = Int16GetDatum(tgtype);
  values[Anum_pg_trigger_tgenabled - 1] = CharGetDatum(trigger_fires_when);
  values[Anum_pg_trigger_tgisinternal - 1] = BoolGetDatum(isInternal);
  values[Anum_pg_trigger_tgconstrrelid - 1] = ObjectIdGetDatum(constrrelid);
  values[Anum_pg_trigger_tgconstrindid - 1] = ObjectIdGetDatum(indexOid);
  values[Anum_pg_trigger_tgconstraint - 1] = ObjectIdGetDatum(constraintOid);
  values[Anum_pg_trigger_tgdeferrable - 1] = BoolGetDatum(stmt.deferrable);
  values[Anum_pg_trigger_tginitdeferred - 1] = BoolGetDatum(stmt.initdeferred);
  if (stmt.args) {
    let le: ListCell = null;
    let args: Ptr = null;
    const nargs: number = list_length(stmt.args);
    let len: number = 0;
    if (nargs > PG_INT16_MAX) {
      throw ereport(21, $c, 893, 'CreateTriggerFiringOn')(errcode(50856197), errmsg_plural($("triggers cannot have more than %d argument"), $("triggers cannot have more than %d arguments"), 32767, 32767));
    }
    for (let le__state = { l: stmt.args, i: 0 } as ForEachState; le__state.l !== null && le__state.i < le__state.l.length ? (le = ListCell.at(le__state.l.elements, le__state.i), 1) : (le = null, 0); le__state.i++) {
      let ar$: Mem = memOf($tmp = le.ptr_value.sval), ar = offOf($tmp);
      len = len + (strlen(ptrTo(ar$, ar)) + 4) | 0;
      for (; ar$.i8[ar]; ptrTo(ar$, ar++)) {
        if (ar$.i8[ar] === 92 /* '\' */) {
          len++;
        }
      }
    }
    args = palloc(len + 1);
    args.$m.i8[args.$o] = 0 /* \x0 */;
    for (let le__state = { l: stmt.args, i: 0 } as ForEachState; le__state.l !== null && le__state.i < le__state.l.length ? (le = ListCell.at(le__state.l.elements, le__state.i), 1) : (le = null, 0); le__state.i++) {
      let s$: Mem = memOf($tmp = le.ptr_value.sval), s = offOf($tmp);
      let d$: Mem = memOf($tmp = args.$add(strlen(args))), d = offOf($tmp);
      while (s$.i8[s]) {
        if (s$.i8[s] === 92 /* '\' */) {
          d$.i8[d++] = 92 /* '\' */;
        }
        d$.i8[d++] = s$.i8[s++];
      }
      strcpy(ptrTo(d$, d), $("\\000"));
    }
    values[Anum_pg_trigger_tgnargs - 1] = Int16GetDatum(toInt16(nargs));
    values[Anum_pg_trigger_tgargs - 1] = DirectFunctionCall1Coll(byteain, 0, CStringGetDatum(args));
  } else {
    values[Anum_pg_trigger_tgnargs - 1] = Int16GetDatum(0);
    values[Anum_pg_trigger_tgargs - 1] = DirectFunctionCall1Coll(byteain, 0, CStringGetDatum($("")));
  }
  // build column number array if it's a column-specific trigger
  ncolumns = list_length(stmt.columns);
  if (ncolumns === 0) {
    columns = null;
  } else {
    let cell: ListCell = null;
    let i: number = 0;
    columns = numbers(Int16Array, ncolumns);
    for (let cell__state = { l: stmt.columns, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const name: Ptr = cell.ptr_value.sval;
      let attnum: number = 0;
      let j: number = 0;
      // Lookup column name.  System columns are not allowed
      attnum = toInt16(attnameAttNum(rel, name, false));
      if (attnum === InvalidAttrNumber) {
        throw ereport(21, $c, 956, 'CreateTriggerFiringOn')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", name, rel.rd_rel.relname.data));
      }
      // Check for duplicates
      for (j = i - 1; j >= 0; j--) {
        if (columns[j] === attnum) {
          throw ereport(21, $c, 965, 'CreateTriggerFiringOn')(errcode(16806020), errmsg("column \"%s\" specified more than once", name));
        }
      }
      columns[i++] = attnum;
    }
  }
  tgattr = buildint2vector(columns, ncolumns);
  values[Anum_pg_trigger_tgattr - 1] = tgattr ?? 0;
  // set tgqual if trigger has WHEN clause
  if (qual) {
    values[Anum_pg_trigger_tgqual - 1] = cstring_to_text(qual) ?? 0;
  } else {
    nulls[Anum_pg_trigger_tgqual - 1] = true;
  }
  if (oldtablename) {
    values[Anum_pg_trigger_tgoldtable - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(oldtablename));
  } else {
    nulls[Anum_pg_trigger_tgoldtable - 1] = true;
  }
  if (newtablename) {
    values[Anum_pg_trigger_tgnewtable - 1] = DirectFunctionCall1Coll(namein, 0, CStringGetDatum(newtablename));
  } else {
    nulls[Anum_pg_trigger_tgnewtable - 1] = true;
  }
  // Insert or replace tuple in pg_trigger.
  if (!trigger_exists) {
    tuple = heap_form_tuple(tgrel.rd_att, values, nulls);
    CatalogTupleInsert(tgrel, tuple);
  } else {
    let newtup: HeapTupleData = null;
    newtup = heap_form_tuple(tgrel.rd_att, values, nulls);
    CatalogTupleUpdate(tgrel, tuple.t_self, newtup);
    heap_freetuple(newtup);
  }
  heap_freetuple(tuple); // free either original or new tuple
  table_close(tgrel, RowExclusiveLock);
  pfree(DatumGetPointer(values[Anum_pg_trigger_tgname - 1]));
  pfree(DatumGetPointer(values[Anum_pg_trigger_tgargs - 1]));
  pfree(DatumGetPointer(values[Anum_pg_trigger_tgattr - 1]));
  if (oldtablename) {
    pfree(DatumGetPointer(values[Anum_pg_trigger_tgoldtable - 1]));
  }
  if (newtablename) {
    pfree(DatumGetPointer(values[Anum_pg_trigger_tgnewtable - 1]));
  }
  // Update relation's pg_class entry; if necessary; and if not, send an SI
  // message to make other backends (and this one) rebuild relcache entries.
  pgrel = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(rel.rd_id), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 1030, 'CreateTriggerFiringOn')("cache lookup failed for relation %u", rel.rd_id);
  }
  if (!FormData_pg_class.of(GETSTRUCT(tuple)).relhastriggers) {
    FormData_pg_class.of(GETSTRUCT(tuple)).relhastriggers = true;
    CatalogTupleUpdate(pgrel, tuple.t_self, tuple);
    CommandCounterIncrement();
  } else {
    CacheInvalidateRelcacheByTuple(tuple);
  }
  heap_freetuple(tuple);
  table_close(pgrel, RowExclusiveLock);
  // If we're replacing a trigger, flush all the old dependencies before
  // recording new ones.
  if (trigger_exists) {
    deleteDependencyRecordsFor(TriggerRelationId, trigoid, true);
  }
  const myself = new ObjectAddress();
  // Record dependencies for trigger.  Always place a normal dependency on
  // the function.
  myself.classId = TriggerRelationId;
  myself.objectId = trigoid;
  myself.objectSubId = 0;
  const referenced = new ObjectAddress();
  referenced.classId = ProcedureRelationId;
  referenced.objectId = funcoid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  if (isInternal && constraintOid !== 0) {
    // Internally-generated trigger for a constraint, so make it an
    // internal dependency of the constraint.  We can skip depending on
    // the relation(s), as there'll be an indirect dependency via the
    // constraint.
    referenced.classId = ConstraintRelationId;
    referenced.objectId = constraintOid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_INTERNAL);
  } else {
    // User CREATE TRIGGER, so place dependencies.  We make trigger be
    // auto-dropped if its relation is dropped or if the FK relation is
    // dropped.  (Auto drop is compatible with our pre-7.3 behavior.)
    referenced.classId = RelationRelationId;
    referenced.objectId = rel.rd_id;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
    if (constrrelid !== 0) {
      referenced.classId = RelationRelationId;
      referenced.objectId = constrrelid;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_AUTO);
    }
    // Not possible to have an index dependency in this case
    // If it's a user-specified constraint trigger, make the constraint
    // internally dependent on the trigger instead of vice versa.
    if (constraintOid !== 0) {
      referenced.classId = ConstraintRelationId;
      referenced.objectId = constraintOid;
      referenced.objectSubId = 0;
      recordDependencyOn(referenced, myself, DEPENDENCY_INTERNAL);
    }
    // If it's a partition trigger, create the partition dependencies.
    if (parentTriggerOid !== 0) {
      referenced.classId = 2620;
      referenced.objectId = parentTriggerOid;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_PARTITION_PRI);
      referenced.classId = 1259;
      referenced.objectId = rel.rd_id;
      referenced.objectSubId = 0;
      recordDependencyOn(myself, referenced, DEPENDENCY_PARTITION_SEC);
    }
  }
  // If column-specific trigger, add normal dependencies on columns
  if (columns !== null) {
    let i: number = 0;
    referenced.classId = RelationRelationId;
    referenced.objectId = rel.rd_id;
    for (i = 0; i < ncolumns; i++) {
      referenced.objectSubId = columns[i];
      recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
    }
  }
  // If it has a WHEN clause, add dependencies on objects mentioned in the
  // expression (eg, functions, as well as any columns used).
  if (whenRtable !== null) {
    if (!isInternal) {
      CheckUsageOnTypesInExpr(whenClause, whenRtable, GetUserId());
    }
    recordDependencyOnExpr(myself, whenClause, whenRtable, DEPENDENCY_NORMAL);
  }
  // Post creation hook for new trigger
  if (object_access_hook) {
    RunObjectPostCreateHook(2620, trigoid, 0, isInternal);
  }
  // Lastly, create the trigger on child relations, if needed.
  if (partition_recurse) {
    const partdesc: PartitionDescData = RelationGetPartitionDesc(rel, true);
    let i: number = 0;
    let oldcxt: MemoryContextData = null;
    let perChildCxt: MemoryContextData = null;
    perChildCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("part trig clone"), 0, 1024, 8192);
    // We don't currently expect to be called with a valid indexOid.  If
    // that ever changes then we'll need to write code here to find the
    // corresponding child index.
    oldcxt = MemoryContextSwitchTo(perChildCxt);
    // Iterate to create the trigger on each existing partition
    for (i = 0; i < partdesc.nparts; i++) {
      let childStmt: CreateTrigStmt = null;
      let childTbl: RelationData = null;
      let qual: Node = null;
      childTbl = table_open(partdesc.oids[i], ShareRowExclusiveLock);
      // Initialize our fabricated parse node by copying the original
      // one, then resetting fields that we pass separately.
      childStmt = copyObjectImpl(stmt);
      childStmt.funcname = null;
      childStmt.whenClause = null;
      // If there is a WHEN clause, create a modified copy of it
      qual = copyObjectImpl(whenClause);
      qual = map_partition_varattnos(qual as any as List, PRS2_OLD_VARNO, childTbl, rel) as any as Node;
      qual = map_partition_varattnos(qual as any as List, PRS2_NEW_VARNO, childTbl, rel) as any as Node;
      CreateTriggerFiringOn(childStmt, queryString, partdesc.oids[i], refRelOid, InvalidOid, InvalidOid, funcoid, trigoid, qual, isInternal, true, trigger_fires_when);
      table_close(childTbl, NoLock);
      MemoryContextReset(perChildCxt);
    }
    MemoryContextSwitchTo(oldcxt);
    MemoryContextDelete(perChildCxt);
  }
  // Keep lock on target rel until end of xact
  table_close(rel, NoLock);
  return myself;
}

/**
 * TriggerSetParentTrigger
 *   Set a partition's trigger as child of its parent trigger,
 *   or remove the linkage if parentTrigId is InvalidOid.
 *
 * This updates the constraint's pg_trigger row to show it as inherited, and
 * adds PARTITION dependencies to prevent the trigger from being deleted
 * on its own.  Alternatively, reverse that.
 */
export function TriggerSetParentTrigger(trigRel: RelationData, childTrigId: Oid, parentTrigId: Oid, childTableId: Oid): void {
  let tgscan: SysScanDescData = null;
  let trigForm: FormData_pg_trigger = null;
  let tuple: HeapTupleData = null;
  let newtup: HeapTupleData = null;
  const skey = allocArray(ScanKeyData, 1);
  // Find the trigger to delete.
  ScanKeyInit(skey[0], Anum_pg_trigger_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(childTrigId));
  tgscan = systable_beginscan(trigRel, TriggerOidIndexId, true, null, 1, firstOf(skey));
  tuple = systable_getnext(tgscan);
  if (tuple === null) {
    throw elog(21, $c, 1262, 'TriggerSetParentTrigger')("could not find tuple for trigger %u", childTrigId);
  }
  newtup = heap_copytuple(tuple);
  trigForm = FormData_pg_trigger.of(GETSTRUCT(newtup));
  if (parentTrigId !== 0) {
    // don't allow setting parent for a constraint that already has one
    if (trigForm.tgparentid !== 0) {
      throw elog(21, $c, 1269, 'TriggerSetParentTrigger')("trigger %u already has a parent trigger", childTrigId);
    }
    trigForm.tgparentid = parentTrigId;
    CatalogTupleUpdate(trigRel, tuple.t_self, newtup);
    const depender = new ObjectAddress();
    depender.classId = 2620;
    depender.objectId = childTrigId;
    depender.objectSubId = 0;
    const referenced = new ObjectAddress();
    referenced.classId = 2620;
    referenced.objectId = parentTrigId;
    referenced.objectSubId = 0;
    recordDependencyOn(depender, referenced, DEPENDENCY_PARTITION_PRI);
    referenced.classId = 1259;
    referenced.objectId = childTableId;
    referenced.objectSubId = 0;
    recordDependencyOn(depender, referenced, DEPENDENCY_PARTITION_SEC);
  } else {
    trigForm.tgparentid = InvalidOid;
    CatalogTupleUpdate(trigRel, tuple.t_self, newtup);
    deleteDependencyRecordsForClass(TriggerRelationId, childTrigId, TriggerRelationId, DEPENDENCY_PARTITION_PRI);
    deleteDependencyRecordsForClass(TriggerRelationId, childTrigId, RelationRelationId, DEPENDENCY_PARTITION_SEC);
  }
  heap_freetuple(newtup);
  systable_endscan(tgscan);
}

/** Guts of trigger deletion. */
export function RemoveTriggerById(trigOid: Oid): void {
  let tgrel: RelationData = null;
  let tgscan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let relid: Oid = 0;
  let rel: RelationData = null;
  tgrel = table_open(TriggerRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 1);
  // Find the trigger to delete.
  ScanKeyInit(skey[0], Anum_pg_trigger_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(trigOid));
  tgscan = systable_beginscan(tgrel, TriggerOidIndexId, true, null, 1, firstOf(skey));
  tup = systable_getnext(tgscan);
  if (tup === null) {
    throw elog(21, $c, 1331, 'RemoveTriggerById')("could not find tuple for trigger %u", trigOid);
  }
  // Open and exclusive-lock the relation the trigger belongs to.
  relid = FormData_pg_trigger.of(GETSTRUCT(tup)).tgrelid;
  rel = table_open(relid, AccessExclusiveLock);
  if (rel.rd_rel.relkind !== RELKIND_RELATION && rel.rd_rel.relkind !== RELKIND_VIEW && rel.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 1344, 'RemoveTriggerById')(errcode(151027844), errmsg("relation \"%s\" cannot have triggers", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
  }
  if (!allowSystemTableMods && IsSystemRelation(rel)) {
    throw ereport(21, $c, 1351, 'RemoveTriggerById')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rel.rd_rel.relname.data));
  }
  // Delete the pg_trigger tuple.
  CatalogTupleDelete(tgrel, tup.t_self);
  systable_endscan(tgscan);
  table_close(tgrel, RowExclusiveLock);
  // We do not bother to try to determine whether any other triggers remain,
  // which would be needed in order to decide whether it's safe to clear the
  // relation's relhastriggers.  (In any case, there might be a concurrent
  // process adding new triggers.)  Instead, just force a relcache inval to
  // make other backends (and this one too!) rebuild their relcache entries.
  // There's no great harm in leaving relhastriggers true even if there are
  // no triggers left.
  CacheInvalidateRelcache(rel);
  // Keep lock on trigger's rel until end of xact
  table_close(rel, NoLock);
}

/**
 * get_trigger_oid - Look up a trigger by name to find its OID.
 *
 * If missing_ok is false, throw an error if trigger not found.  If
 * true, just return InvalidOid.
 */
export function get_trigger_oid(relid: Oid, trigname: Ptr, missing_ok: boolean): Oid {
  let tgrel: RelationData = null;
  let tgscan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  let oid: Oid = 0;
  // Find the trigger, verify permissions, set up object address
  tgrel = table_open(TriggerRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 2);
  ScanKeyInit(skey[0], Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(skey[1], Anum_pg_trigger_tgname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(trigname));
  tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 2, firstOf(skey));
  tup = systable_getnext(tgscan);
  if (tup === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 1416, 'get_trigger_oid')(errcode(67137668), errmsg("trigger \"%s\" for table \"%s\" does not exist", trigname, get_rel_name(relid)));
    }
    oid = InvalidOid;
  } else {
    oid = FormData_pg_trigger.of(GETSTRUCT(tup)).oid;
  }
  systable_endscan(tgscan);
  table_close(tgrel, AccessShareLock);
  return oid;
}

/** Perform permissions and integrity checks before acquiring a relation lock. */
export function RangeVarCallbackForRenameTrigger(rv: RangeVar, relid: Oid, oldrelid: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  let form: FormData_pg_class = null;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    return; // concurrently dropped
  }
  form = FormData_pg_class.of(GETSTRUCT(tuple));
  // only tables and views can have triggers
  if (form.relkind !== RELKIND_RELATION && form.relkind !== RELKIND_VIEW && form.relkind !== RELKIND_FOREIGN_TABLE && form.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 1451, 'RangeVarCallbackForRenameTrigger')(errcode(151027844), errmsg("relation \"%s\" cannot have triggers", rv.relname), errdetail_relkind_not_supported(form.relkind));
  }
  // you must own the table to rename one of its triggers
  if (!object_ownercheck(RelationRelationId, relid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relid)), rv.relname);
  }
  if (!allowSystemTableMods && IsSystemClass(relid, form)) {
    throw ereport(21, $c, 1461, 'RangeVarCallbackForRenameTrigger')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rv.relname));
  }
  ReleaseSysCache(tuple);
}

/**
 *   renametrig    - changes the name of a trigger on a relation
 *
 *   trigger name is changed in trigger catalog.
 *   No record of the previous name is kept.
 *
 *   get proper relrelation from relation catalog (if not arg)
 *   scan trigger catalog
 *       for name conflict (within rel)
 *       for original trigger (if not arg)
 *   modify tgname in trigger tuple
 *   update row in catalog
 */
export function renametrig(stmt: RenameStmt): ObjectAddress {
  let tgoid: Oid = 0;
  let targetrel: RelationData = null;
  let tgrel: RelationData = null;
  let tuple: HeapTupleData = null;
  let tgscan: SysScanDescData = null;
  let relid: Oid = 0;
  // Look up name, check permissions, and acquire lock (which we will NOT
  // release until end of transaction).
  relid = RangeVarGetRelidExtended(stmt.relation, AccessExclusiveLock, 0, RangeVarCallbackForRenameTrigger, null);
  // Have lock already, so just need to build relcache entry.
  targetrel = relation_open(relid, NoLock);
  // On partitioned tables, this operation recurses to partitions.  Lock all
  // tables upfront.
  if (targetrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    find_all_inheritors(relid, AccessExclusiveLock, null);
  }
  tgrel = table_open(TriggerRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 2);
  // Search for the trigger to modify.
  ScanKeyInit(key[0], Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(key[1], Anum_pg_trigger_tgname, BTEqualStrategyNumber, F_NAMEEQ, stmt.subname ?? 0);
  tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 2, firstOf(key));
  if ((tuple = systable_getnext(tgscan)) !== null) {
    let trigform: FormData_pg_trigger = null;
    trigform = FormData_pg_trigger.of(GETSTRUCT(tuple));
    tgoid = trigform.oid;
    // If the trigger descends from a trigger on a parent partitioned
    // table, reject the rename.  We don't allow a trigger in a partition
    // to differ in name from that of its parent: that would lead to an
    // inconsistency that pg_dump would not reproduce.
    if (trigform.tgparentid !== 0) {
      throw ereport(21, $c, 1542, 'renametrig')(errcode(1088), errmsg("cannot rename trigger \"%s\" on table \"%s\"", stmt.subname, targetrel.rd_rel.relname.data), errhint("Rename the trigger on the partitioned table \"%s\" instead.", get_rel_name(get_partition_parent(relid, false))));
    }
    // Rename the trigger on this relation ...
    renametrig_internal(tgrel, targetrel, tuple, stmt.newname, stmt.subname);
    // ... and if it is partitioned, recurse to its partitions
    if (targetrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      const partdesc: PartitionDescData = RelationGetPartitionDesc(targetrel, true);
      for (let i: number = 0; i < partdesc.nparts; i++) {
        const partitionId: Oid = partdesc.oids[i];
        renametrig_partition(tgrel, partitionId, trigform.oid, stmt.newname, stmt.subname);
      }
    }
  } else {
    throw ereport(21, $c, 1570, 'renametrig')(errcode(67137668), errmsg("trigger \"%s\" for table \"%s\" does not exist", stmt.subname, targetrel.rd_rel.relname.data));
  }
  const address = new ObjectAddress();
  address.classId = 2620;
  address.objectId = tgoid;
  address.objectSubId = 0;
  systable_endscan(tgscan);
  table_close(tgrel, RowExclusiveLock);
  // Close rel, but keep exclusive lock!
  relation_close(targetrel, NoLock);
  return address;
}

/**
 * Subroutine for renametrig -- perform the actual work of renaming one
 * trigger on one table.
 *
 * If the trigger has a name different from the expected one, raise a
 * NOTICE about it.
 */
export function renametrig_internal(tgrel: RelationData, targetrel: RelationData, trigtup: HeapTupleData, newname: Ptr, expected_name: Ptr): void {
  let tuple: HeapTupleData = null;
  let tgform: FormData_pg_trigger = null;
  let tgscan: SysScanDescData = null;
  // If the trigger already has the new name, nothing to do.
  tgform = FormData_pg_trigger.of(GETSTRUCT(trigtup));
  if (strcmp(tgform.tgname.data, newname) === 0) {
    return;
  }
  const key = allocArray(ScanKeyData, 2);
  // Before actually trying the rename, search for triggers with the same
  // name.  The update would fail with an ugly message in that case, and it
  // is better to throw a nicer error.
  ScanKeyInit(key[0], Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(targetrel.rd_id));
  ScanKeyInit(key[1], Anum_pg_trigger_tgname, BTEqualStrategyNumber, F_NAMEEQ, newname ?? 0);
  tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 2, firstOf(key));
  if ((tuple = systable_getnext(tgscan)) !== null) {
    throw ereport(21, $c, 1627, 'renametrig_internal')(errcode(290948), errmsg("trigger \"%s\" for relation \"%s\" already exists", newname, targetrel.rd_rel.relname.data));
  }
  systable_endscan(tgscan);
  // The target name is free; update the existing pg_trigger tuple with it.
  tuple = heap_copytuple(trigtup); // need a modifiable copy
  tgform = FormData_pg_trigger.of(GETSTRUCT(tuple));
  // If the trigger has a name different from what we expected, let the user
  // know. (We can proceed anyway, since we must have reached here following
  // a tgparentid link.)
  if (strcmp(tgform.tgname.data, expected_name) !== 0) {
    ereport(18, $c, 1645, 'renametrig_internal')?.(errmsg("renamed trigger \"%s\" on relation \"%s\"", tgform.tgname.data, targetrel.rd_rel.relname.data));
  }
  namestrcpy(tgform.tgname, newname);
  CatalogTupleUpdate(tgrel, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(2620, tgform.oid, 0, 0, false);
  }
  // Invalidate relation's relcache entry so that other backends (and this
  // one too!) are sent SI message to make them rebuild relcache entries.
  // (Ideally this should happen automatically...)
  CacheInvalidateRelcache(targetrel);
}

/**
 * Subroutine for renametrig -- Helper for recursing to partitions when
 * renaming triggers on a partitioned table.
 */
export function renametrig_partition(tgrel: RelationData, partitionId: Oid, parentTriggerOid: Oid, newname: Ptr, expected_name: Ptr): void {
  let tgscan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  const key = new ScanKeyData();
  // Given a relation and the OID of a trigger on parent relation, find the
  // corresponding trigger in the child and rename that trigger to the given
  // name.
  ScanKeyInit(key, Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(partitionId));
  tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 1, key);
  while ((tuple = systable_getnext(tgscan)) !== null) {
    const tgform: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(tuple));
    let partitionRel: RelationData = null;
    if (tgform.tgparentid !== parentTriggerOid) {
      continue;
    }
    // not our trigger
    partitionRel = table_open(partitionId, NoLock);
    // Rename the trigger on this partition
    renametrig_internal(tgrel, partitionRel, tuple, newname, expected_name);
    // And if this relation is partitioned, recurse to its partitions
    if (partitionRel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      const partdesc: PartitionDescData = RelationGetPartitionDesc(partitionRel, true);
      for (let i: number = 0; i < partdesc.nparts; i++) {
        const partoid: Oid = partdesc.oids[i];
        renametrig_partition(tgrel, partoid, tgform.oid, newname, tgform.tgname.data);
      }
    }
    table_close(partitionRel, NoLock);
    // There should be at most one matching tuple
    break;
  }
  systable_endscan(tgscan);
}

/**
 * EnableDisableTrigger()
 *
 * Called by ALTER TABLE ENABLE/DISABLE [ REPLICA | ALWAYS ] TRIGGER
 * to change 'tgenabled' field for the specified trigger(s)
 *
 * rel: relation to process (caller must hold suitable lock on it)
 * tgname: name of trigger to process, or NULL to scan all triggers
 * tgparent: if not zero, process only triggers with this tgparentid
 * fires_when: new value for tgenabled field. In addition to generic
 *        enablement/disablement, this also defines when the trigger
 *        should be fired in session replication roles.
 * skip_system: if true, skip "system" triggers (constraint triggers)
 * recurse: if true, recurse to partitions
 *
 * Caller should have checked permissions for the table; here we also
 * enforce that superuser privilege is required to alter the state of
 * system triggers
 */
export function EnableDisableTrigger(rel: RelationData, tgname: Ptr, tgparent: Oid, fires_when: number, skip_system: boolean, recurse: boolean, lockmode: LOCKMODE): void {
  let tgrel: RelationData = null;
  let nkeys: number = 0;
  let tgscan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let found: boolean = false;
  let changed: boolean = false;
  // Scan the relevant entries in pg_triggers
  tgrel = table_open(TriggerRelationId, RowExclusiveLock);
  const keys = allocArray(ScanKeyData, 2);
  ScanKeyInit(keys[0], Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  if (tgname) {
    ScanKeyInit(keys[1], Anum_pg_trigger_tgname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(tgname));
    nkeys = 2;
  } else {
    nkeys = 1;
  }
  tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, nkeys, firstOf(keys));
  found = changed = false;
  while ((tuple = systable_getnext(tgscan)) !== null) {
    const oldtrig: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(tuple));
    if (tgparent !== 0 && tgparent !== oldtrig.tgparentid) {
      continue;
    }
    if (oldtrig.tgisinternal) {
      // system trigger ... ok to process?
      if (skip_system) {
        continue;
      }
      if (!superuser()) {
        throw ereport(21, $c, 1790, 'EnableDisableTrigger')(errcode(16797828), errmsg("permission denied: \"%s\" is a system trigger", oldtrig.tgname.data));
      }
    }
    found = true;
    if (oldtrig.tgenabled !== fires_when) {
      // need to change this one ... make a copy to scribble on
      const newtup: HeapTupleData = heap_copytuple(tuple);
      const newtrig: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(newtup));
      newtrig.tgenabled = fires_when;
      CatalogTupleUpdate(tgrel, newtup.t_self, newtup);
      heap_freetuple(newtup);
      changed = true;
    }
    // When altering FOR EACH ROW triggers on a partitioned table, do the
    // same on the partitions as well, unless ONLY is specified.
    //
    // Note that we recurse even if we didn't change the trigger above,
    // because the partitions' copy of the trigger may have a different
    // value of tgenabled than the parent's trigger and thus might need to
    // be changed.
    if (recurse && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && (oldtrig.tgtype & 1) !== 0) {
      const partdesc: PartitionDescData = RelationGetPartitionDesc(rel, true);
      let i: number = 0;
      for (i = 0; i < partdesc.nparts; i++) {
        let part: RelationData = null;
        part = relation_open(partdesc.oids[i], lockmode);
        // Match on child triggers' tgparentid, not their name
        EnableDisableTrigger(part, null, oldtrig.oid, fires_when, skip_system, recurse, lockmode);
        table_close(part, NoLock); // keep lock till commit
      }
    }
    if (object_access_hook) {
      RunObjectPostAlterHook(2620, oldtrig.oid, 0, 0, false);
    }
  }
  systable_endscan(tgscan);
  table_close(tgrel, RowExclusiveLock);
  if (tgname !== null && !found) {
    throw ereport(21, $c, 1851, 'EnableDisableTrigger')(errcode(67137668), errmsg("trigger \"%s\" for table \"%s\" does not exist", tgname, rel.rd_rel.relname.data));
  }
  // If we changed anything, broadcast a SI inval message to force each
  // backend (including our own!) to rebuild relation's relcache entry.
  // Otherwise they will fail to apply the change promptly.
  if (changed) {
    CacheInvalidateRelcache(rel);
  }
}

/**
 * Build trigger data to attach to the given relcache entry.
 *
 * Note that trigger data attached to a relcache entry must be stored in
 * CacheMemoryContext to ensure it survives as long as the relcache entry.
 * But we should be running in a less long-lived working context.  To avoid
 * leaking cache memory if this routine fails partway through, we build a
 * temporary TriggerDesc in working memory and then copy the completed
 * structure into cache memory.
 */
export function RelationBuildTriggers(relation: RelationData): void {
  let $tmp: Ptr;
  let trigdesc: TriggerDesc = null;
  let numtrigs: number = 0;
  let maxtrigs: number = 0;
  let triggers: Trigger = null;
  let tgrel: RelationData = null;
  let tgscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let oldContext: MemoryContextData = null;
  let i: number = 0;
  // Allocate a working array to hold the triggers (the array is extended if
  // necessary)
  maxtrigs = 16;
  triggers = allocObjs(Trigger, maxtrigs);
  numtrigs = 0;
  const skey = new ScanKeyData();
  // Note: since we scan the triggers using TriggerRelidNameIndexId, we will
  // be reading the triggers in name order, except possibly during
  // emergency-recovery operations (ie, IgnoreSystemIndexes). This in turn
  // ensures that triggers will be fired in name order.
  ScanKeyInit(skey, Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  tgrel = table_open(TriggerRelationId, AccessShareLock);
  tgscan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(tgscan)) !== null) {
    const pg_trigger: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(htup));
    let build: Trigger = null;
    let datum: Datum = 0;
    const isnull = [false];
    if (numtrigs >= maxtrigs) {
      maxtrigs = maxtrigs * 2;
      triggers = reallocOf(triggers, Trigger, maxtrigs * Trigger.$size);
    }
    build = Trigger.at(triggers, numtrigs);
    build.tgoid = pg_trigger.oid;
    build.tgname = DatumGetCString(DirectFunctionCall1Coll(nameout, 0, NameGetDatum(pg_trigger.tgname)));
    build.tgfoid = pg_trigger.tgfoid;
    build.tgtype = pg_trigger.tgtype;
    build.tgenabled = pg_trigger.tgenabled;
    build.tgisinternal = pg_trigger.tgisinternal;
    build.tgisclone = pg_trigger.tgparentid !== 0;
    build.tgconstrrelid = pg_trigger.tgconstrrelid;
    build.tgconstrindid = pg_trigger.tgconstrindid;
    build.tgconstraint = pg_trigger.tgconstraint;
    build.tgdeferrable = pg_trigger.tgdeferrable;
    build.tginitdeferred = pg_trigger.tginitdeferred;
    build.tgnargs = pg_trigger.tgnargs;
    // tgattr is first var-width field, so OK to access directly
    build.tgnattr = toInt16(pg_trigger.$m.getI32(pg_trigger.$o + 116 /* tgattr.dim1 */));
    if (build.tgnattr > 0) {
      build.tgattr = numbers(Int16Array, build.tgnattr);
      copyNumbers(build.tgattr, 0, pg_trigger.tgattr.values, 0, "i16", build.tgnattr * 2);
    } else {
      build.tgattr = null;
    }
    if (build.tgnargs > 0) {
      let val: Ptr = null;
      let p$: Mem = null, p = 0;
      val = pg_detoast_datum_packed(DatumGetPointer(fastgetattr(htup, 16, tgrel.rd_att, isnull)));
      if (isnull[0]) {
        throw elog(21, $c, 1960, 'RelationBuildTriggers')("tgargs is null in trigger for relation \"%s\"", relation.rd_rel.relname.data);
      }
      p$ = memOf($tmp = VARDATA_ANY(val)), p = offOf($tmp);
      build.tgargs = newArray(build.tgnargs, null);
      for (i = 0; i < build.tgnargs; i++) {
        build.tgargs[i] = pstrdup(ptrTo(p$, p));
        p += strlen(ptrTo(p$, p)) + 1;
      }
    } else {
      build.tgargs = null;
    }
    datum = fastgetattr(htup, Anum_pg_trigger_tgoldtable, tgrel.rd_att, isnull);
    if (!isnull[0]) {
      build.tgoldtable = DatumGetCString(DirectFunctionCall1Coll(nameout, 0, datum));
    } else {
      build.tgoldtable = null;
    }
    datum = fastgetattr(htup, Anum_pg_trigger_tgnewtable, tgrel.rd_att, isnull);
    if (!isnull[0]) {
      build.tgnewtable = DatumGetCString(DirectFunctionCall1Coll(nameout, 0, datum));
    } else {
      build.tgnewtable = null;
    }
    datum = fastgetattr(htup, Anum_pg_trigger_tgqual, tgrel.rd_att, isnull);
    if (!isnull[0]) {
      build.tgqual = text_to_cstring(DatumGetPointer(datum));
    } else {
      build.tgqual = null;
    }
    numtrigs++;
  }
  systable_endscan(tgscan);
  table_close(tgrel, AccessShareLock);
  // There might not be any triggers
  if (numtrigs === 0) {
    pfree(triggers);
    return;
  }
  // Build trigdesc
  trigdesc = new TriggerDesc();
  trigdesc.triggers = triggers;
  trigdesc.numtriggers = numtrigs;
  for (i = 0; i < numtrigs; i++) {
    SetTriggerFlags(trigdesc, Trigger.at(triggers, i));
  }
  // Copy completed trigdesc into cache storage
  oldContext = MemoryContextSwitchTo(CacheMemoryContext);
  relation.trigdesc = CopyTriggerDesc(trigdesc);
  MemoryContextSwitchTo(oldContext);
  // Release working memory
  FreeTriggerDesc(trigdesc);
}

/** Update the TriggerDesc's hint flags to include the specified trigger */
export function SetTriggerFlags(trigdesc: TriggerDesc, trigger: Trigger): void {
  const tgtype: number = trigger.tgtype;
  trigdesc.trig_insert_before_row = (+trigdesc.trig_insert_before_row | +((tgtype & 71) === 7)) !== 0;
  trigdesc.trig_insert_after_row = (+trigdesc.trig_insert_after_row | +((tgtype & 71) === 5)) !== 0;
  trigdesc.trig_insert_instead_row = (+trigdesc.trig_insert_instead_row | +((tgtype & 71) === 69)) !== 0;
  trigdesc.trig_insert_before_statement = (+trigdesc.trig_insert_before_statement | +((tgtype & 71) === 6)) !== 0;
  trigdesc.trig_insert_after_statement = (+trigdesc.trig_insert_after_statement | +((tgtype & 71) === 4)) !== 0;
  trigdesc.trig_update_before_row = (+trigdesc.trig_update_before_row | +((tgtype & 83) === 19)) !== 0;
  trigdesc.trig_update_after_row = (+trigdesc.trig_update_after_row | +((tgtype & 83) === 17)) !== 0;
  trigdesc.trig_update_instead_row = (+trigdesc.trig_update_instead_row | +((tgtype & 83) === 81)) !== 0;
  trigdesc.trig_update_before_statement = (+trigdesc.trig_update_before_statement | +((tgtype & 83) === 18)) !== 0;
  trigdesc.trig_update_after_statement = (+trigdesc.trig_update_after_statement | +((tgtype & 83) === 16)) !== 0;
  trigdesc.trig_delete_before_row = (+trigdesc.trig_delete_before_row | +((tgtype & 75) === 11)) !== 0;
  trigdesc.trig_delete_after_row = (+trigdesc.trig_delete_after_row | +((tgtype & 75) === 9)) !== 0;
  trigdesc.trig_delete_instead_row = (+trigdesc.trig_delete_instead_row | +((tgtype & 75) === 73)) !== 0;
  trigdesc.trig_delete_before_statement = (+trigdesc.trig_delete_before_statement | +((tgtype & 75) === 10)) !== 0;
  trigdesc.trig_delete_after_statement = (+trigdesc.trig_delete_after_statement | +((tgtype & 75) === 8)) !== 0;
  // there are no row-level truncate triggers
  trigdesc.trig_truncate_before_statement = (+trigdesc.trig_truncate_before_statement | +((tgtype & 99) === 34)) !== 0;
  trigdesc.trig_truncate_after_statement = (+trigdesc.trig_truncate_after_statement | +((tgtype & 99) === 32)) !== 0;
  trigdesc.trig_insert_new_table = (+trigdesc.trig_insert_new_table | +((tgtype & 4) !== 0 && trigger.tgnewtable !== null)) !== 0;
  trigdesc.trig_update_old_table = (+trigdesc.trig_update_old_table | +((tgtype & 16) !== 0 && trigger.tgoldtable !== null)) !== 0;
  trigdesc.trig_update_new_table = (+trigdesc.trig_update_new_table | +((tgtype & 16) !== 0 && trigger.tgnewtable !== null)) !== 0;
  trigdesc.trig_delete_old_table = (+trigdesc.trig_delete_old_table | +((tgtype & 8) !== 0 && trigger.tgoldtable !== null)) !== 0;
}

/**
 * Copy a TriggerDesc data structure.
 *
 * The copy is allocated in the current memory context.
 */
export function CopyTriggerDesc(trigdesc: TriggerDesc): TriggerDesc {
  let newdesc: TriggerDesc = null;
  let trigger: Trigger = null;
  let i: number = 0;
  if (trigdesc === null || trigdesc.numtriggers <= 0) {
    return null;
  }
  newdesc = new TriggerDesc();
  newdesc.$set(trigdesc);
  trigger = allocObjs(Trigger, trigdesc.numtriggers);
  copyAs(trigger, "obj", trigdesc.triggers, "obj", trigdesc.numtriggers * Trigger.$size);
  newdesc.triggers = trigger;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    trigger.tgname = pstrdup(trigger.tgname);
    if (trigger.tgnattr > 0) {
      let newattr: Arr<number> = null;
      newattr = numbers(Int16Array, trigger.tgnattr);
      copyNumbers(newattr, 0, trigger.tgattr, 0, "i16", trigger.tgnattr * 2);
      trigger.tgattr = newattr;
    }
    if (trigger.tgnargs > 0) {
      let newargs: Arr<Ptr> = null;
      let j: number = 0;
      newargs = newArray(trigger.tgnargs, null);
      for (j = 0; j < trigger.tgnargs; j++) {
        newargs[j] = pstrdup(trigger.tgargs[j]);
      }
      trigger.tgargs = newargs;
    }
    if (trigger.tgqual) {
      trigger.tgqual = pstrdup(trigger.tgqual);
    }
    if (trigger.tgoldtable) {
      trigger.tgoldtable = pstrdup(trigger.tgoldtable);
    }
    if (trigger.tgnewtable) {
      trigger.tgnewtable = pstrdup(trigger.tgnewtable);
    }
    trigger = Trigger.at(trigger, 1);
  }
  return newdesc;
}

/** Free a TriggerDesc data structure. */
export function FreeTriggerDesc(trigdesc: TriggerDesc): void {
  let trigger: Trigger = null;
  let i: number = 0;
  if (trigdesc === null) {
    return;
  }
  trigger = trigdesc.triggers;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    pfree(trigger.tgname);
    if (trigger.tgnattr > 0) {
      pfree(typed(trigger.tgattr, "i16"));
    }
    if (trigger.tgnargs > 0) {
      while (--trigger.tgnargs >= 0) {
        pfree(trigger.tgargs[trigger.tgnargs]);
      }
      pfree(trigger.tgargs);
    }
    if (trigger.tgqual) {
      pfree(trigger.tgqual);
    }
    if (trigger.tgoldtable) {
      pfree(trigger.tgoldtable);
    }
    if (trigger.tgnewtable) {
      pfree(trigger.tgnewtable);
    }
    trigger = Trigger.at(trigger, 1);
  }
  pfree(trigdesc.triggers);
  pfree(trigdesc);
}

// Compare two TriggerDesc structures for logical equality.

// NOT_USED

/**
 * Check if there is a row-level trigger with transition tables that prevents
 * a table from becoming an inheritance child or partition.  Return the name
 * of the first such incompatible trigger, or NULL if there is none.
 */
export function FindTriggerIncompatibleWithInheritance(trigdesc: TriggerDesc): Ptr {
  if (trigdesc !== null) {
    let i: number = 0;
    for (i = 0; i < trigdesc.numtriggers; ++i) {
      const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
      if ((trigger.tgtype & 1) === 0) {
        continue;
      }
      if (trigger.tgoldtable !== null || trigger.tgnewtable !== null) {
        return trigger.tgname;
      }
    }
  }
  return null;
}

/**
 * Call a trigger function.
 *
 *   trigdata: trigger descriptor.
 *   tgindx: trigger's index in finfo and instr arrays.
 *   finfo: array of cached trigger function call information.
 *   instr: optional array of EXPLAIN ANALYZE instrumentation state.
 *   per_tuple_context: memory context to execute the function in.
 *
 * Returns the tuple (or NULL) as returned by the function.
 */
export function ExecCallTriggerFunc(trigdata: TriggerData, tgindx: number, finfo: FmgrInfo, instr: TriggerInstrumentation, per_tuple_context: MemoryContextData): HeapTupleData {
  const fcinfo: FunctionCallInfoBaseData = callInfo(0);
  let result: Datum = 0;
  let oldContext: MemoryContextData = null;
  // Protect against code paths that may fail to initialize transition table
  // info.
  finfo = FmgrInfo.at(finfo, tgindx);
  // We cache fmgr lookup info, to avoid making the lookup again on each
  // call.
  if (finfo.fn_oid === InvalidOid) {
    fmgr_info(trigdata.tg_trigger.tgfoid, finfo);
  }
  // If doing EXPLAIN ANALYZE, start charging time to this trigger.
  if (instr) {
    InstrStartTrigger(TriggerInstrumentation.at(instr, tgindx));
  }
  // Do the function evaluation in the per-tuple memory context, so that
  // leaked memory will be reclaimed once per tuple. Note in particular that
  // any new tuple created by the trigger function will live till the end of
  // the tuple cycle.
  oldContext = MemoryContextSwitchTo(per_tuple_context);
  // Call the function, passing no arguments but setting a context.
  fcinfo.flinfo = finfo;
  fcinfo.context = trigdata as any as Node;
  fcinfo.resultinfo = null;
  fcinfo.fncollation = 0;
  fcinfo.isnull = false;
  fcinfo.nargs = 0;
  const fcusage = new PgStat_FunctionCallUsage();
  pgstat_init_function_usage(fcinfo, fcusage);
  MyTriggerDepth++;
  const $ctx1 = tryStart();
  try {
    {
      result = fcinfo.flinfo.fn_addr(fcinfo);
    }
  } finally {
    finallyError($ctx1);
    {
      MyTriggerDepth--;
    }
  }
  pgstat_end_function_usage(fcusage, true);
  MemoryContextSwitchTo(oldContext);
  // Trigger protocol allows function to return a null pointer, but NOT to
  // set the isnull result flag.
  if (fcinfo.isnull) {
    throw ereport(21, $c, 2401, 'ExecCallTriggerFunc')(errcode(16908867), errmsg("trigger function %u returned null value", fcinfo.flinfo.fn_oid));
  }
  // If doing EXPLAIN ANALYZE, stop charging time to this trigger, and count
  // the firing of the trigger.
  if (instr) {
    InstrStopTrigger(TriggerInstrumentation.at(instr, tgindx), 1n);
  }
  return DatumGetPointer(result);
}

export function ExecBSInsertTriggers(estate: EState, relinfo: ResultRelInfo): void {
  let trigdesc: TriggerDesc = null;
  let i: number = 0;
  trigdesc = relinfo.ri_TrigDesc;
  if (trigdesc === null) {
    return;
  }
  if (!trigdesc.trig_insert_before_statement) {
    return;
  }
  // no-op if we already fired BS triggers in this context
  if (before_stmt_triggers_fired(relinfo.ri_RelationDesc.rd_id, CMD_INSERT)) {
    return;
  }
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_INSERT | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let newtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 71) === 6)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, null, null)) {
      continue;
    }
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple) {
      throw ereport(21, $c, 2461, 'ExecBSInsertTriggers')(errcode(16908867), errmsg("BEFORE STATEMENT trigger cannot return a value"));
    }
  }
}

export function ExecASInsertTriggers(estate: EState, relinfo: ResultRelInfo, transition_capture: TransitionCaptureState): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  if (trigdesc !== null && trigdesc.trig_insert_after_statement) {
    AfterTriggerSaveEvent(estate, relinfo, null, null, TRIGGER_EVENT_INSERT, false, null, null, null, null, transition_capture, false);
  }
}

export function ExecBRInsertTriggers(estate: EState, relinfo: ResultRelInfo, slot: TupleTableSlot): boolean {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  let newtuple: HeapTupleData = null;
  const should_free = [false];
  let i: number = 0;
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_INSERT | TRIGGER_EVENT_ROW | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let oldtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 71) === 7)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, null, slot)) {
      continue;
    }
    if (newtuple === null) {
      newtuple = ExecFetchSlotHeapTuple(slot, true, should_free);
    }
    LocTriggerData.tg_trigslot = slot;
    LocTriggerData.tg_trigtuple = oldtuple = newtuple;
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple === null) {
      if (should_free[0]) {
        heap_freetuple(oldtuple);
      }
      return false; // "do nothing"
    } else if (newtuple !== oldtuple) {
      newtuple = check_modified_virtual_generated(relinfo.ri_RelationDesc.rd_att, newtuple);
      ExecForceStoreHeapTuple(newtuple, slot, false);
      // After a tuple in a partition goes through a trigger, the user
      // could have changed the partition key enough that the tuple no
      // longer fits the partition.  Verify that.
      if (trigger.tgisclone && !ExecPartitionCheck(relinfo, slot, estate, false)) {
        throw ereport(21, $c, 2539, 'ExecBRInsertTriggers')(errcode(1088), errmsg("moving row to another partition during a BEFORE FOR EACH ROW trigger is not supported"), errdetail("Before executing trigger \"%s\", the row was to be in partition \"%s.%s\".", trigger.tgname, get_namespace_name(relinfo.ri_RelationDesc.rd_rel.relnamespace), relinfo.ri_RelationDesc.rd_rel.relname.data));
      }
      if (should_free[0]) {
        heap_freetuple(oldtuple);
      }
      // signal tuple should be re-fetched if used
      newtuple = null;
    }
  }
  return true;
}

export function ExecARInsertTriggers(estate: EState, relinfo: ResultRelInfo, slot: TupleTableSlot, recheckIndexes: List, transition_capture: TransitionCaptureState): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  if (relinfo.ri_FdwRoutine !== null && transition_capture !== null && transition_capture.tcs_insert_new_table) {
    throw ereport(21, $c, 2569, 'ExecARInsertTriggers')(errcode(1088), errmsg("cannot collect transition tuples from child foreign tables"));
  }
  if (trigdesc !== null && trigdesc.trig_insert_after_row || transition_capture !== null && transition_capture.tcs_insert_new_table) {
    AfterTriggerSaveEvent(estate, relinfo, null, null, TRIGGER_EVENT_INSERT, true, null, slot, recheckIndexes, null, transition_capture, false);
  }
}

export function ExecIRInsertTriggers(estate: EState, relinfo: ResultRelInfo, slot: TupleTableSlot): boolean {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  let newtuple: HeapTupleData = null;
  const should_free = [false];
  let i: number = 0;
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_INSERT | TRIGGER_EVENT_ROW | TRIGGER_EVENT_INSTEAD;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let oldtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 71) === 69)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, null, slot)) {
      continue;
    }
    if (newtuple === null) {
      newtuple = ExecFetchSlotHeapTuple(slot, true, should_free);
    }
    LocTriggerData.tg_trigslot = slot;
    LocTriggerData.tg_trigtuple = oldtuple = newtuple;
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple === null) {
      if (should_free[0]) {
        heap_freetuple(oldtuple);
      }
      return false; // "do nothing"
    } else if (newtuple !== oldtuple) {
      ExecForceStoreHeapTuple(newtuple, slot, false);
      if (should_free[0]) {
        heap_freetuple(oldtuple);
      }
      // signal tuple should be re-fetched if used
      newtuple = null;
    }
  }
  return true;
}

export function ExecBSDeleteTriggers(estate: EState, relinfo: ResultRelInfo): void {
  let trigdesc: TriggerDesc = null;
  let i: number = 0;
  trigdesc = relinfo.ri_TrigDesc;
  if (trigdesc === null) {
    return;
  }
  if (!trigdesc.trig_delete_before_statement) {
    return;
  }
  // no-op if we already fired BS triggers in this context
  if (before_stmt_triggers_fired(relinfo.ri_RelationDesc.rd_id, CMD_DELETE)) {
    return;
  }
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_DELETE | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let newtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 75) === 10)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, null, null)) {
      continue;
    }
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple) {
      throw ereport(21, $c, 2690, 'ExecBSDeleteTriggers')(errcode(16908867), errmsg("BEFORE STATEMENT trigger cannot return a value"));
    }
  }
}

export function ExecASDeleteTriggers(estate: EState, relinfo: ResultRelInfo, transition_capture: TransitionCaptureState): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  if (trigdesc !== null && trigdesc.trig_delete_after_statement) {
    AfterTriggerSaveEvent(estate, relinfo, null, null, TRIGGER_EVENT_DELETE, false, null, null, null, null, transition_capture, false);
  }
}

/**
 * Execute BEFORE ROW DELETE triggers.
 *
 * True indicates caller can proceed with the delete.  False indicates caller
 * need to suppress the delete and additionally if requested, we need to pass
 * back the concurrently updated tuple if any.
 */
export function ExecBRDeleteTriggers(estate: EState, epqstate: EPQState, relinfo: ResultRelInfo, tupleid: ItemPointerData, fdw_trigtuple: HeapTupleData, epqslot: Arr<TupleTableSlot>, tmresult: Arr<TM_Result>, tmfd: TM_FailureData, is_merge_delete: boolean): boolean {
  const slot: TupleTableSlot = ExecGetTriggerOldSlot(estate, relinfo);
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  let result: boolean = true;
  let trigtuple: HeapTupleData = null;
  const should_free = [false];
  let i: number = 0;
  if (fdw_trigtuple === null) {
    const epqslot_candidate = [null] as Arr<TupleTableSlot>;
    // Get a copy of the on-disk tuple we are planning to delete.  In
    // general, if the tuple has been concurrently updated, we should
    // recheck it using EPQ.  However, if this is a MERGE DELETE action,
    // we skip this EPQ recheck and leave it to the caller (it must do
    // additional rechecking, and might end up executing a different
    // action entirely).
    if (!GetTupleForTrigger(estate, epqstate, relinfo, tupleid, LockTupleExclusive, slot, !is_merge_delete, epqslot_candidate, tmresult, tmfd)) {
      return false;
    }
    // If the tuple was concurrently updated and the caller of this
    // function requested for the updated tuple, skip the trigger
    // execution.
    if (epqslot_candidate[0] !== null && epqslot !== null) {
      epqslot[0] = epqslot_candidate[0];
      return false;
    }
    trigtuple = ExecFetchSlotHeapTuple(slot, true, should_free);
  } else {
    trigtuple = fdw_trigtuple;
    ExecForceStoreHeapTuple(trigtuple, slot, false);
  }
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_DELETE | TRIGGER_EVENT_ROW | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    let newtuple: HeapTupleData = null;
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    if (!((trigger.tgtype & 75) === 11)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, slot, null)) {
      continue;
    }
    LocTriggerData.tg_trigslot = slot;
    LocTriggerData.tg_trigtuple = trigtuple;
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple === null) {
      result = false; // tell caller to suppress delete
      break;
    }
    if (newtuple !== trigtuple) {
      heap_freetuple(newtuple);
    }
  }
  if (should_free[0]) {
    heap_freetuple(trigtuple);
  }
  return result;
}

/**
 * Note: is_crosspart_update must be true if the DELETE is being performed
 * as part of a cross-partition update.
 */
export function ExecARDeleteTriggers(estate: EState, relinfo: ResultRelInfo, tupleid: ItemPointerData, fdw_trigtuple: HeapTupleData, transition_capture: TransitionCaptureState, is_crosspart_update: boolean): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  if (relinfo.ri_FdwRoutine !== null && transition_capture !== null && transition_capture.tcs_delete_old_table) {
    throw ereport(21, $c, 2830, 'ExecARDeleteTriggers')(errcode(1088), errmsg("cannot collect transition tuples from child foreign tables"));
  }
  if (trigdesc !== null && trigdesc.trig_delete_after_row || transition_capture !== null && transition_capture.tcs_delete_old_table) {
    const slot: TupleTableSlot = ExecGetTriggerOldSlot(estate, relinfo);
    if (fdw_trigtuple === null) {
      GetTupleForTrigger(estate, null, relinfo, tupleid, LockTupleExclusive, slot, false, null, null, null);
    } else {
      ExecForceStoreHeapTuple(fdw_trigtuple, slot, false);
    }
    AfterTriggerSaveEvent(estate, relinfo, null, null, TRIGGER_EVENT_DELETE, true, slot, null, null, null, transition_capture, is_crosspart_update);
  }
}

export function ExecIRDeleteTriggers(estate: EState, relinfo: ResultRelInfo, trigtuple: HeapTupleData): boolean {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  const slot: TupleTableSlot = ExecGetTriggerOldSlot(estate, relinfo);
  let i: number = 0;
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_DELETE | TRIGGER_EVENT_ROW | TRIGGER_EVENT_INSTEAD;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  ExecForceStoreHeapTuple(trigtuple, slot, false);
  for (i = 0; i < trigdesc.numtriggers; i++) {
    let rettuple: HeapTupleData = null;
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    if (!((trigger.tgtype & 75) === 73)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, slot, null)) {
      continue;
    }
    LocTriggerData.tg_trigslot = slot;
    LocTriggerData.tg_trigtuple = trigtuple;
    LocTriggerData.tg_trigger = trigger;
    rettuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (rettuple === null) {
      return false; // Delete was suppressed
    }
    if (rettuple !== trigtuple) {
      heap_freetuple(rettuple);
    }
  }
  return true;
}

export function ExecBSUpdateTriggers(estate: EState, relinfo: ResultRelInfo): void {
  let trigdesc: TriggerDesc = null;
  let i: number = 0;
  let updatedCols: Bitmapset = null;
  trigdesc = relinfo.ri_TrigDesc;
  if (trigdesc === null) {
    return;
  }
  if (!trigdesc.trig_update_before_statement) {
    return;
  }
  // no-op if we already fired BS triggers in this context
  if (before_stmt_triggers_fired(relinfo.ri_RelationDesc.rd_id, CMD_UPDATE)) {
    return;
  }
  // statement-level triggers operate on the parent table
  updatedCols = ExecGetAllUpdatedCols(relinfo, estate);
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_UPDATE | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  LocTriggerData.tg_updatedcols = updatedCols;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let newtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 83) === 18)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, updatedCols, null, null)) {
      continue;
    }
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple) {
      throw ereport(21, $c, 2962, 'ExecBSUpdateTriggers')(errcode(16908867), errmsg("BEFORE STATEMENT trigger cannot return a value"));
    }
  }
}

export function ExecASUpdateTriggers(estate: EState, relinfo: ResultRelInfo, transition_capture: TransitionCaptureState): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  // statement-level triggers operate on the parent table
  if (trigdesc !== null && trigdesc.trig_update_after_statement) {
    AfterTriggerSaveEvent(estate, relinfo, null, null, TRIGGER_EVENT_UPDATE, false, null, null, null, ExecGetAllUpdatedCols(relinfo, estate), transition_capture, false);
  }
}

export function ExecBRUpdateTriggers(estate: EState, epqstate: EPQState, relinfo: ResultRelInfo, tupleid: ItemPointerData, fdw_trigtuple: HeapTupleData, newslot: TupleTableSlot, tmresult: Arr<TM_Result>, tmfd: TM_FailureData, is_merge_update: boolean): boolean {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  const oldslot: TupleTableSlot = ExecGetTriggerOldSlot(estate, relinfo);
  let newtuple: HeapTupleData = null;
  let trigtuple: HeapTupleData = null;
  const should_free_trig = [false];
  const should_free_new = [false];
  let i: number = 0;
  let updatedCols: Bitmapset = null;
  let lockmode: LockTupleMode = 0;
  // Determine lock mode to use
  lockmode = ExecUpdateLockMode(estate, relinfo);
  if (fdw_trigtuple === null) {
    const epqslot_candidate = [null] as Arr<TupleTableSlot>;
    // Get a copy of the on-disk tuple we are planning to update.  In
    // general, if the tuple has been concurrently updated, we should
    // recheck it using EPQ.  However, if this is a MERGE UPDATE action,
    // we skip this EPQ recheck and leave it to the caller (it must do
    // additional rechecking, and might end up executing a different
    // action entirely).
    if (!GetTupleForTrigger(estate, epqstate, relinfo, tupleid, lockmode, oldslot, !is_merge_update, epqslot_candidate, tmresult, tmfd)) {
      return false; // cancel the update action
    }
    // In READ COMMITTED isolation level it's possible that target tuple
    // was changed due to concurrent update.  In that case we have a raw
    // subplan output tuple in epqslot_candidate, and need to form a new
    // insertable tuple using ExecGetUpdateNewTuple to replace the one we
    // received in newslot.  Neither we nor our callers have any further
    // interest in the passed-in tuple, so it's okay to overwrite newslot
    // with the newer data.
    if (epqslot_candidate[0] !== null) {
      let epqslot_clean: TupleTableSlot = null;
      epqslot_clean = ExecGetUpdateNewTuple(relinfo, epqslot_candidate[0], oldslot);
      // Typically, the caller's newslot was also generated by
      // ExecGetUpdateNewTuple, so that epqslot_clean will be the same
      // slot and copying is not needed.  But do the right thing if it
      // isn't.
      if (newslot !== epqslot_clean) {
        ExecCopySlot(newslot, epqslot_clean);
      }
      // At this point newslot contains a virtual tuple that may
      // reference some fields of oldslot's tuple in some disk buffer.
      // If that tuple is in a different page than the original target
      // tuple, then our only pin on that buffer is oldslot's, and we're
      // about to release it.  Hence we'd better materialize newslot to
      // ensure it doesn't contain references into an unpinned buffer.
      // (We'd materialize it below anyway, but too late for safety.)
      ExecMaterializeSlot(newslot);
    }
    // Here we convert oldslot to a materialized slot holding trigtuple.
    // Neither slot passed to the triggers will hold any buffer pin.
    trigtuple = ExecFetchSlotHeapTuple(oldslot, true, should_free_trig);
  } else {
    // Put the FDW-supplied tuple into oldslot to unify the cases
    ExecForceStoreHeapTuple(fdw_trigtuple, oldslot, false);
    trigtuple = fdw_trigtuple;
  }
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_UPDATE | TRIGGER_EVENT_ROW | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  updatedCols = ExecGetAllUpdatedCols(relinfo, estate);
  LocTriggerData.tg_updatedcols = updatedCols;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let oldtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 83) === 19)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, updatedCols, oldslot, newslot)) {
      continue;
    }
    if (newtuple === null) {
      newtuple = ExecFetchSlotHeapTuple(newslot, true, should_free_new);
    }
    LocTriggerData.tg_trigslot = oldslot;
    LocTriggerData.tg_trigtuple = trigtuple;
    LocTriggerData.tg_newtuple = oldtuple = newtuple;
    LocTriggerData.tg_newslot = newslot;
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple === null) {
      if (should_free_trig[0]) {
        heap_freetuple(trigtuple);
      }
      if (should_free_new[0]) {
        heap_freetuple(oldtuple);
      }
      return false; // "do nothing"
    } else if (newtuple !== oldtuple) {
      newtuple = check_modified_virtual_generated(relinfo.ri_RelationDesc.rd_att, newtuple);
      ExecForceStoreHeapTuple(newtuple, newslot, false);
      // If the tuple returned by the trigger / being stored, is the old
      // row version, and the heap tuple passed to the trigger was
      // allocated locally, materialize the slot. Otherwise we might
      // free it while still referenced by the slot.
      if (should_free_trig[0] && newtuple === trigtuple) {
        ExecMaterializeSlot(newslot);
      }
      if (should_free_new[0]) {
        heap_freetuple(oldtuple);
      }
      // signal tuple should be re-fetched if used
      newtuple = null;
    }
  }
  if (should_free_trig[0]) {
    heap_freetuple(trigtuple);
  }
  return true;
}

/**
 * Note: 'src_partinfo' and 'dst_partinfo', when non-NULL, refer to the source
 * and destination partitions, respectively, of a cross-partition update of
 * the root partitioned table mentioned in the query, given by 'relinfo'.
 * 'tupleid' in that case refers to the ctid of the "old" tuple in the source
 * partition, and 'newslot' contains the "new" tuple in the destination
 * partition.  This interface allows to support the requirements of
 * ExecCrossPartitionUpdateForeignKey(); is_crosspart_update must be true in
 * that case.
 */
export function ExecARUpdateTriggers(estate: EState, relinfo: ResultRelInfo, src_partinfo: ResultRelInfo, dst_partinfo: ResultRelInfo, tupleid: ItemPointerData, fdw_trigtuple: HeapTupleData, newslot: TupleTableSlot, recheckIndexes: List, transition_capture: TransitionCaptureState, is_crosspart_update: boolean): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  if (relinfo.ri_FdwRoutine !== null && transition_capture !== null && (transition_capture.tcs_update_old_table || transition_capture.tcs_update_new_table)) {
    throw ereport(21, $c, 3177, 'ExecARUpdateTriggers')(errcode(1088), errmsg("cannot collect transition tuples from child foreign tables"));
  }
  if (trigdesc !== null && trigdesc.trig_update_after_row || transition_capture !== null && (transition_capture.tcs_update_old_table || transition_capture.tcs_update_new_table)) {
    // Note: if the UPDATE is converted into a DELETE+INSERT as part of
    // update-partition-key operation, then this function is also called
    // separately for DELETE and INSERT to capture transition table rows.
    // In such case, either old tuple or new tuple can be NULL.
    let oldslot: TupleTableSlot = null;
    let tupsrc: ResultRelInfo = null;
    tupsrc = src_partinfo ? src_partinfo : relinfo;
    oldslot = ExecGetTriggerOldSlot(estate, tupsrc);
    if (fdw_trigtuple === null && ItemPointerIsValid(tupleid)) {
      GetTupleForTrigger(estate, null, tupsrc, tupleid, LockTupleExclusive, oldslot, false, null, null, null);
    } else if (fdw_trigtuple !== null) {
      ExecForceStoreHeapTuple(fdw_trigtuple, oldslot, false);
    } else {
      ExecClearTuple(oldslot);
    }
    AfterTriggerSaveEvent(estate, relinfo, src_partinfo, dst_partinfo, TRIGGER_EVENT_UPDATE, true, oldslot, newslot, recheckIndexes, ExecGetAllUpdatedCols(relinfo, estate), transition_capture, is_crosspart_update);
  }
}

export function ExecIRUpdateTriggers(estate: EState, relinfo: ResultRelInfo, trigtuple: HeapTupleData, newslot: TupleTableSlot): boolean {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  const oldslot: TupleTableSlot = ExecGetTriggerOldSlot(estate, relinfo);
  let newtuple: HeapTupleData = null;
  const should_free = [false];
  let i: number = 0;
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_UPDATE | TRIGGER_EVENT_ROW | TRIGGER_EVENT_INSTEAD;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  ExecForceStoreHeapTuple(trigtuple, oldslot, false);
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let oldtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 83) === 81)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, oldslot, newslot)) {
      continue;
    }
    if (newtuple === null) {
      newtuple = ExecFetchSlotHeapTuple(newslot, true, should_free);
    }
    LocTriggerData.tg_trigslot = oldslot;
    LocTriggerData.tg_trigtuple = trigtuple;
    LocTriggerData.tg_newslot = newslot;
    LocTriggerData.tg_newtuple = oldtuple = newtuple;
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple === null) {
      return false; // "do nothing"
    } else if (newtuple !== oldtuple) {
      ExecForceStoreHeapTuple(newtuple, newslot, false);
      if (should_free[0]) {
        heap_freetuple(oldtuple);
      }
      // signal tuple should be re-fetched if used
      newtuple = null;
    }
  }
  return true;
}

export function ExecBSTruncateTriggers(estate: EState, relinfo: ResultRelInfo): void {
  let trigdesc: TriggerDesc = null;
  let i: number = 0;
  trigdesc = relinfo.ri_TrigDesc;
  if (trigdesc === null) {
    return;
  }
  if (!trigdesc.trig_truncate_before_statement) {
    return;
  }
  const LocTriggerData = new TriggerData();
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = TRIGGER_EVENT_TRUNCATE | TRIGGER_EVENT_BEFORE;
  LocTriggerData.tg_relation = relinfo.ri_RelationDesc;
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    let newtuple: HeapTupleData = null;
    if (!((trigger.tgtype & 99) === 34)) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, LocTriggerData.tg_event, null, null, null)) {
      continue;
    }
    LocTriggerData.tg_trigger = trigger;
    newtuple = ExecCallTriggerFunc(LocTriggerData, i, relinfo.ri_TrigFunctions, relinfo.ri_TrigInstrument, (estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    if (newtuple) {
      throw ereport(21, $c, 3336, 'ExecBSTruncateTriggers')(errcode(16908867), errmsg("BEFORE STATEMENT trigger cannot return a value"));
    }
  }
}

export function ExecASTruncateTriggers(estate: EState, relinfo: ResultRelInfo): void {
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  if (trigdesc !== null && trigdesc.trig_truncate_after_statement) {
    AfterTriggerSaveEvent(estate, relinfo, null, null, TRIGGER_EVENT_TRUNCATE, false, null, null, null, null, null, false);
  }
}

/** Fetch tuple into "oldslot", dealing with locking and EPQ if necessary */
export function GetTupleForTrigger(estate: EState, epqstate: EPQState, relinfo: ResultRelInfo, tid: ItemPointerData, lockmode: LockTupleMode, oldslot: TupleTableSlot, do_epq_recheck: boolean, epqslot: Arr<TupleTableSlot>, tmresultp: Arr<TM_Result>, tmfdp: TM_FailureData): boolean {
  const relation: RelationData = relinfo.ri_RelationDesc;
  if (epqslot !== null) {
    let test: TM_Result = 0;
    let lockflags: number = 0;
    epqslot[0] = null;
    // caller must pass an epqstate if EvalPlanQual is possible
    // lock tuple for update
    if (!(XactIsoLevel >= 2)) {
      lockflags |= TUPLE_LOCK_FLAG_FIND_LAST_VERSION;
    }
    const tmfd = new TM_FailureData();
    test = table_tuple_lock(relation, tid, estate.es_snapshot, oldslot, estate.es_output_cid, lockmode, LockWaitBlock, lockflags & 0xff, tmfd);
    // Let the caller know about the status of this operation
    if (tmresultp) {
      tmresultp[0] = test;
    }
    if (tmfdp) {
      tmfdp.$set(tmfd);
    }
    switch (test) {
      case TM_SelfModified:
        // The target tuple was already updated or deleted by the
        // current command, or by a later command in the current
        // transaction.  We ignore the tuple in the former case, and
        // throw error in the latter case, for the same reasons
        // enumerated in ExecUpdate and ExecDelete in
        // nodeModifyTable.c.
        if (tmfd.cmax !== estate.es_output_cid) {
          throw ereport(21, $c, 3414, 'GetTupleForTrigger')(errcode(450), errmsg("tuple to be updated was already modified by an operation triggered by the current command"), errhint("Consider using an AFTER trigger instead of a BEFORE trigger to propagate changes to other rows."));
        }
        // treat it as deleted; do not process
        return false;
      case TM_Ok:
        if (tmfd.traversed) {
          // Recheck the tuple using EPQ, if requested.  Otherwise,
          // just return that it was concurrently updated.
          if (do_epq_recheck) {
            epqslot[0] = EvalPlanQual(epqstate, relation, relinfo.ri_RangeTableIndex, oldslot);
            // If PlanQual failed for updated tuple - we must not
            // process this tuple!
            if (epqslot[0] === null || (epqslot[0].tts_flags & 2) !== 0) {
              epqslot[0] = null;
              return false;
            }
          } else {
            if (tmresultp) {
              tmresultp[0] = TM_Updated;
            }
            return false;
          }
        }
        break;
      case TM_Updated:
        if (XactIsoLevel >= 2) {
          throw ereport(21, $c, 3457, 'GetTupleForTrigger')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
        }
        throw elog(21, $c, 3460, 'GetTupleForTrigger')("unexpected table_tuple_lock status: %u", test);
        break;
      case TM_Deleted:
        if (XactIsoLevel >= 2) {
          throw ereport(21, $c, 3465, 'GetTupleForTrigger')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
        }
        // tuple was deleted
        return false;
      case TM_Invisible:
        throw elog(21, $c, 3472, 'GetTupleForTrigger')("attempted to lock invisible tuple");
        break;
      default:
        throw elog(21, $c, 3476, 'GetTupleForTrigger')("unrecognized table_tuple_lock status: %u", test);
        return false; // keep compiler quiet
    }
  } else {
    // We expect the tuple to be present, thus very simple error handling
    // suffices.
    if (!table_tuple_fetch_row_version(relation, tid, SnapshotAnyData, oldslot)) {
      throw elog(21, $c, 3488, 'GetTupleForTrigger')("failed to fetch tuple for trigger");
    }
  }
  return true;
}

/** Is trigger enabled to fire? */
export function TriggerEnabled(estate: EState, relinfo: ResultRelInfo, trigger: Trigger, event: TriggerEvent, modifiedCols: Bitmapset, oldslot: TupleTableSlot, newslot: TupleTableSlot): boolean {
  // Check replication-role-dependent enable state
  if (SessionReplicationRole === SESSION_REPLICATION_ROLE_REPLICA) {
    if (trigger.tgenabled === TRIGGER_FIRES_ON_ORIGIN || trigger.tgenabled === TRIGGER_DISABLED) {
      return false;
    }
  } else {
    // ORIGIN or LOCAL role
    if (trigger.tgenabled === TRIGGER_FIRES_ON_REPLICA || trigger.tgenabled === TRIGGER_DISABLED) {
      return false;
    }
  }
  // Check for column-specific trigger (only possible for UPDATE, and in
  // fact we *must* ignore tgattr for other event types)
  if (trigger.tgnattr > 0 && (event & 0x3) === 0x2) {
    let i: number = 0;
    let modified: boolean = false;
    modified = false;
    for (i = 0; i < trigger.tgnattr; i++) {
      if (bms_is_member(trigger.tgattr[i] - FirstLowInvalidHeapAttributeNumber, modifiedCols)) {
        modified = true;
        break;
      }
    }
    if (!modified) {
      return false;
    }
  }
  // Check for WHEN clause
  if (trigger.tgqual) {
    let predicate: Arr<ExprState> = null;
    let econtext: ExprContext = null;
    let oldContext: MemoryContextData = null;
    let i: number = 0;
    // trigger is an element of relinfo->ri_TrigDesc->triggers[]; find the
    // matching element of relinfo->ri_TrigWhenExprs[]
    i = indexOf(trigger) - indexOf(relinfo.ri_TrigDesc.triggers) | 0;
    predicate = subArr(relinfo.ri_TrigWhenExprs, i);
    // If first time through for this WHEN expression, build expression
    // nodetrees for it.  Keep them in the per-query memory context so
    // they'll survive throughout the query.
    if (predicate[0] === null) {
      let tgqual: Node = null;
      oldContext = MemoryContextSwitchTo(estate.es_query_cxt);
      tgqual = stringToNode(trigger.tgqual);
      tgqual = expand_generated_columns_in_expr(tgqual, relinfo.ri_RelationDesc, PRS2_OLD_VARNO);
      tgqual = expand_generated_columns_in_expr(tgqual, relinfo.ri_RelationDesc, PRS2_NEW_VARNO);
      // Change references to OLD and NEW to INNER_VAR and OUTER_VAR
      ChangeVarNodes(tgqual, PRS2_OLD_VARNO, INNER_VAR, 0);
      ChangeVarNodes(tgqual, PRS2_NEW_VARNO, OUTER_VAR, 0);
      // ExecPrepareQual wants implicit-AND form
      tgqual = make_ands_implicit(tgqual as any as Expr) as any as Node;
      predicate[0] = ExecPrepareQual(tgqual as any as List, estate);
      MemoryContextSwitchTo(oldContext);
    }
    // We will use the EState's per-tuple context for evaluating WHEN
    // expressions (creating it if it's not already there).
    econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
    // Finally evaluate the expression, making the old and/or new tuples
    // available as INNER_VAR/OUTER_VAR respectively.
    econtext.ecxt_innertuple = oldslot;
    econtext.ecxt_outertuple = newslot;
    if (!ExecQual(predicate[0], econtext)) {
      return false;
    }
  }
  return true;
}

// After-trigger stuff
//
// The AfterTriggersData struct holds data about pending AFTER trigger events
// during the current transaction tree.  (BEFORE triggers are fired
// immediately so we don't need any persistent state about them.)  The struct
// and most of its subsidiary data are kept in TopTransactionContext; however
// some data that can be discarded sooner appears in the CurTransactionContext
// of the relevant subtransaction.  Also, the individual event records are
// kept in a separate sub-context of TopTransactionContext.  This is done
// mainly so that it's easy to tell from a memory context dump how much space
// is being eaten by trigger events.
//
// Because the list of pending events can grow large, we go to some
// considerable effort to minimize per-event memory consumption.  The event
// records are grouped into chunks and common data for similar events in the
// same chunk is only stored once.
//
// XXX We need to be able to save the per-event data in a file if it grows too
// large.
// Per-trigger SET CONSTRAINT status
// SET CONSTRAINT intra-transaction status.
//
// We make this a single palloc'd object so it can be copied and freed easily.
//
// all_isset and all_isdeferred are used to keep track
// of SET CONSTRAINTS ALL {DEFERRED, IMMEDIATE}.
//
// trigstates[] stores per-trigger tgisdeferred settings.
// number of trigstates[] entries in use
// allocated size of trigstates[]
// Per-trigger-event data
//
// The actual per-event data, AfterTriggerEventData, includes DONE/IN_PROGRESS
// status bits, up to two tuple CTIDs, and optionally two OIDs of partitions.
// Each event record also has an associated AfterTriggerSharedData that is
// shared across all instances of similar events within a "chunk".
//
// For row-level triggers, we arrange not to waste storage on unneeded ctid
// fields.  Updates of regular tables use two; inserts and deletes of regular
// tables use one; foreign tables always use zero and save the tuple(s) to a
// tuplestore.  AFTER_TRIGGER_FDW_FETCH directs AfterTriggerExecute() to
// retrieve a fresh tuple or pair of tuples from that tuplestore, while
// AFTER_TRIGGER_FDW_REUSE directs it to use the most-recently-retrieved
// tuple(s).  This permits storing tuples once regardless of the number of
// row-level triggers on a foreign table.
//
// When updates on partitioned tables cause rows to move between partitions,
// the OIDs of both partitions are stored too, so that the tuples can be
// fetched; such entries are marked AFTER_TRIGGER_CP_UPDATE (for "cross-
// partition update").
//
// Note that we need triggers on foreign tables to be fired in exactly the
// order they were queued, so that the tuples come out of the tuplestore in
// the right order.  To ensure that, we forbid deferrable (constraint)
// triggers on foreign tables.  This also ensures that such triggers do not
// get deferred into outer trigger query levels, meaning that it's okay to
// destroy the tuplestore at the end of the query level.
//
// Statement-level triggers always bear AFTER_TRIGGER_1CTID, though they
// require no ctid field.  We lack the flag bit space to neatly represent that
// distinct case, and it seems unlikely to be worth much trouble.
//
// Note: ats_firing_id is initially zero and is set to something else when
// AFTER_TRIGGER_IN_PROGRESS is set.  It indicates which trigger firing
// cycle the trigger will be fired in (or was fired in, if DONE is set).
// Although this is mutable state, we can keep it in AfterTriggerSharedData
// because all instances of the same type of event in a given event list will
// be fired at the same time, if they were queued between the same firing
// cycles.  So we need only ensure that ats_firing_id is zero when attaching
// a new event to an existing AfterTriggerSharedData record.
// must be low-order bits
// bits describing the size and tuple sources of this event
// event type indicator, see trigger.h
// the trigger's ID
// the relation it's on
// role to execute the trigger
// ID for firing cycle
// transition table access
// modified columns
// status bits and offset to shared data
// inserted, deleted, or old updated tuple
// new updated tuple
// During a cross-partition update of a partitioned table, we also store
// the OIDs of source and destination partitions that are needed to fetch
// the old (ctid1) and the new tuple (ctid2) from, respectively.
// AfterTriggerEventData, minus ate_src_part, ate_dst_part
// AfterTriggerEventData, minus ate_*_part and ate_ctid2
// status bits and offset to shared data
// inserted, deleted, or old updated tuple
// AfterTriggerEventData, minus ate_*_part, ate_ctid1 and ate_ctid2
// status bits and offset to shared data
// To avoid palloc overhead, we keep trigger events in arrays in successively-
// larger chunks (a slightly more sophisticated version of an expansible
// array).  The space between CHUNK_DATA_START and freeptr is occupied by
// AfterTriggerEventData records; the space between endfree and endptr is
// occupied by AfterTriggerSharedData records.
// list link
// start of free space in chunk
// end of free space in chunk
// end of chunk
// event data follows here
// A list of events
// freeptr of tail chunk
// Macros to help in iterating over a list of events
// Use this if no special per-chunk processing is needed
// Macros for iterating from a start point that might not be list start
// All per-transaction data for the AFTER TRIGGERS module.
//
// AfterTriggersData has the following fields:
//
// firing_counter is incremented for each call of afterTriggerInvokeEvents.
// We mark firable events with the current firing cycle's ID so that we can
// tell which ones to work on.  This ensures sane behavior if a trigger
// function chooses to do SET CONSTRAINTS: the inner SET CONSTRAINTS will
// only fire those events that weren't already scheduled for firing.
//
// state keeps track of the transaction-local effects of SET CONSTRAINTS.
// This is saved and restored across failed subtransactions.
//
// events is the current list of deferred events.  This is global across
// all subtransactions of the current transaction.  In a subtransaction
// abort, we know that the events added by the subtransaction are at the
// end of the list, so it is relatively easy to discard them.  The event
// list chunks themselves are stored in event_cxt.
//
// query_depth is the current depth of nested AfterTriggerBeginQuery calls
// (-1 when the stack is empty).
//
// query_stack[query_depth] is the per-query-level data, including these fields:
//
// events is a list of AFTER trigger events queued by the current query.
// None of these are valid until the matching AfterTriggerEndQuery call
// occurs.  At that point we fire immediate-mode triggers, and append any
// deferred events to the main events list.
//
// fdw_tuplestore is a tuplestore containing the foreign-table tuples
// needed by events queued by the current query.  (Note: we use just one
// tuplestore even though more than one foreign table might be involved.
// This is okay because tuplestores don't really care what's in the tuples
// they store; but it's possible that someday it'd break.)
//
// tables is a List of AfterTriggersTableData structs for target tables
// of the current query (see below).
//
// maxquerydepth is just the allocated length of query_stack.
//
// trans_stack holds per-subtransaction data, including these fields:
//
// state is NULL or a pointer to a saved copy of the SET CONSTRAINTS
// state data.  Each subtransaction level that modifies that state first
// saves a copy, which we use to restore the state if we abort.
//
// events is a copy of the events head/tail pointers,
// which we use to restore those values during subtransaction abort.
//
// query_depth is the subtransaction-start-time value of query_depth,
// which we similarly use to clean up at subtransaction abort.
//
// firing_counter is the subtransaction-start-time value of firing_counter.
// We use this to recognize which deferred triggers were fired (or marked
// for firing) within an aborted subtransaction.
//
// We use GetCurrentTransactionNestLevel() to determine the correct array
// index in trans_stack.  maxtransdepth is the number of allocated entries in
// trans_stack.  (By not keeping our own stack pointer, we can avoid trouble
// in cases where errors during subxact abort cause multiple invocations
// of AfterTriggerEndSubXact() at the same nesting depth.)
//
// We create an AfterTriggersTableData struct for each target table of the
// current query, and each operation mode (INSERT/UPDATE/DELETE), that has
// either transition tables or statement-level triggers.  This is used to
// hold the relevant transition tables, as well as info tracking whether
// we already queued the statement triggers.  (We use that info to prevent
// firing the same statement triggers more than once per statement, or really
// once per transition table set.)  These structs, along with the transition
// table tuplestores, live in the (sub)transaction's CurTransactionContext.
// That's sufficient lifespan because we don't allow transition tables to be
// used by deferrable triggers, so they only need to survive until
// AfterTriggerEndQuery.
// next firing ID to assign
// the active S C state
// deferred-event list
// memory context for events, if any
// per-query-level data:
// array of structs shown below
// current index in above array
// allocated len of above array
// per-subtransaction-level data:
// array of structs shown below
// allocated len of above array
// events pending from this query
// foreign tuples for said events
// list of AfterTriggersTableData, see below
// these fields are just for resetting at subtrans abort:
// saved S C state, or NULL if not yet saved
// saved list pointer
// saved query_depth
// saved firing_counter
// relid + cmdType form the lookup key for these structs:
// target table's OID
// event type, CMD_INSERT/UPDATE/DELETE
// true when no longer OK to add tuples
// did we already queue BS triggers?
// did we already queue AS triggers?
// if so, saved list pointer
// "old" transition table for UPDATE/DELETE, if any
// "new" transition table for INSERT/UPDATE, if any
// for converting to tuplestore's format
export const afterTriggers: AfterTriggersData = new AfterTriggersData();

/**
 * Get the FDW tuplestore for the current trigger query level, creating it
 * if necessary.
 */
export function GetCurrentFDWTuplestore(): Tuplestorestate {
  let ret: Tuplestorestate = null;
  ret = AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth).fdw_tuplestore;
  if (ret === null) {
    let oldcxt: MemoryContextData = null;
    let saveResourceOwner: ResourceOwnerData = null;
    // Make the tuplestore valid until end of subtransaction.  We really
    // only need it until AfterTriggerEndQuery().
    oldcxt = MemoryContextSwitchTo(CurTransactionContext);
    saveResourceOwner = CurrentResourceOwner;
    set_CurrentResourceOwner(CurTransactionResourceOwner);
    ret = tuplestore_begin_heap(false, false, work_mem);
    set_CurrentResourceOwner(saveResourceOwner);
    MemoryContextSwitchTo(oldcxt);
    AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth).fdw_tuplestore = ret;
  }
  return ret;
}

/**
 * afterTriggerCheckState()
 *
 * Returns true if the trigger event is actually in state DEFERRED.
 */
export function afterTriggerCheckState(evtshared: AfterTriggerSharedData): boolean {
  const tgoid: Oid = evtshared.ats_tgoid;
  const state_: SetConstraintStateData = afterTriggers.state;
  let i: number = 0;
  // For not-deferrable triggers (i.e. normal AFTER ROW triggers and
  // constraints declared NOT DEFERRABLE), the state is always false.
  if ((evtshared.ats_event & AFTER_TRIGGER_DEFERRABLE) === 0) {
    return false;
  }
  // If constraint state exists, SET CONSTRAINTS might have been executed
  // either for this trigger or for all triggers.
  if (state_ !== null) {
    // Check for SET CONSTRAINTS for this specific trigger.
    for (i = 0; i < state_.numstates; i++) {
      if (state_.trigstates[i].sct_tgoid === tgoid) {
        return state_.trigstates[i].sct_tgisdeferred;
      }
    }
    // Check for SET CONSTRAINTS ALL.
    if (state_.all_isset) {
      return state_.all_isdeferred;
    }
  }
  // Otherwise return the default state for the trigger.
  return (evtshared.ats_event & AFTER_TRIGGER_INITDEFERRED) !== 0;
}

/**
 * afterTriggerCopyBitmap()
 *
 * Copy bitmap into AfterTriggerEvents memory context, which is where the after
 * trigger events are kept.
 */
export function afterTriggerCopyBitmap(src: Bitmapset): Bitmapset {
  let dst: Bitmapset = null;
  let oldcxt: MemoryContextData = null;
  if (src === null) {
    return null;
  }
  oldcxt = MemoryContextSwitchTo(afterTriggers.event_cxt);
  dst = bms_copy(src);
  MemoryContextSwitchTo(oldcxt);
  return dst;
}

/**
 * afterTriggerAddEvent()
 *
 * Add a new trigger event to the specified queue.
 * The passed-in event data is copied.
 */
export function afterTriggerAddEvent(events: AfterTriggerEventList, event: AfterTriggerEventData, evtshared: AfterTriggerSharedData): void {
  const eventsize: number = (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size;
  const needed: number = eventsize + AfterTriggerSharedData.$size;
  let chunk: AfterTriggerEventChunk = null;
  let newshared: AfterTriggerSharedData = null;
  let newevent: AfterTriggerEventData = null;
  // If empty list or not enough room in the tail chunk, make a new chunk.
  // We assume here that a new shared record will always be needed.
  chunk = events.tail;
  if (chunk === null || chunk.endfree.$o - chunk.freeptr.$o < needed) {
    let chunksize: number = 0;
    // Create event context if we didn't already
    if (afterTriggers.event_cxt === null) {
      afterTriggers.event_cxt = AllocSetContextCreateInternal(TopTransactionContext, $("AfterTriggerEvents"), 0, 8192, 8388608);
    }
    // Chunk size starts at 1KB and is allowed to increase up to 1MB.
    // These numbers are fairly arbitrary, though there is a hard limit at
    // AFTER_TRIGGER_OFFSET; else we couldn't link event records to their
    // shared records using the available space in ate_flags.  Another
    // constraint is that if the chunk size gets too huge, the search loop
    // below would get slow given a (not too common) usage pattern with
    // many distinct event types in a chunk.  Therefore, we double the
    // preceding chunk size only if there weren't too many shared records
    // in the preceding chunk; otherwise we halve it.  This gives us some
    // ability to adapt to the actual usage pattern of the current query
    // while still having large chunk sizes in typical usage.  All chunk
    // sizes used should be MAXALIGN multiples, to ensure that the shared
    // records will be aligned safely.
    if (chunk === null) {
      chunksize = MIN_CHUNK_SIZE;
    } else {
      // preceding chunk size...
      chunksize = chunk.endptr.$o - rawOf(chunk).$o;
      // check number of shared records in preceding chunk
      if (chunk.endptr.$o - chunk.endfree.$o <= 4000) {
        chunksize *= 2; // okay, double it
      } else {
        chunksize = Math.trunc(chunksize / 2); // too many shared records
      }
      chunksize = chunksize < 1048576 ? chunksize : 1048576;
    }
    chunk = allocSome(AfterTriggerEventChunk, chunksize);
    chunk.next = null;
    chunk.freeptr = rawOf(chunk).$add(32);
    chunk.endptr = chunk.endfree = rawOf(chunk).$add(chunksize);
    if (events.tail === null) {
      events.head = chunk;
    } else {
      events.tail.next = chunk;
    }
    events.tail = chunk;
    // events->tailfree is now out of sync, but we'll fix it below
  }
  // Try to locate a matching shared-data record already in the chunk. If
  // none, make a new one. The search begins with the most recently added
  // record, since newer ones are most likely to match.
  for (newshared = AfterTriggerSharedData.of(chunk.endfree); newshared.$o < chunk.endptr.$o; newshared = AfterTriggerSharedData.at(newshared, 1)) {
    // compare fields roughly by probability of them being different
    if (newshared.ats_tgoid === evtshared.ats_tgoid && newshared.ats_event === evtshared.ats_event && newshared.ats_firing_id === 0 && newshared.ats_table === evtshared.ats_table && newshared.ats_relid === evtshared.ats_relid && newshared.ats_rolid === evtshared.ats_rolid && bms_equal(newshared.ats_modifiedcols, evtshared.ats_modifiedcols)) {
      break;
    }
  }
  if (newshared.$o >= chunk.endptr.$o) {
    newshared = AfterTriggerSharedData.at(AfterTriggerSharedData.of(chunk.endfree), -1);
    newshared.$set(evtshared);
    // now we must make a suitably-long-lived copy of the bitmap
    newshared.ats_modifiedcols = afterTriggerCopyBitmap(evtshared.ats_modifiedcols);
    newshared.ats_firing_id = 0; // just to be sure
    chunk.endfree = newshared;
  }
  // Insert the data
  newevent = AfterTriggerEventData.of(chunk.freeptr);
  memcpy(newevent, event, eventsize);
  // ... and link the new event to its shared record
  newevent.ate_flags = (newevent.ate_flags & 4160749568) >>> 0;
  newevent.ate_flags = or64(newevent.ate_flags, newshared.$o - newevent.$o) >>> 0;
  chunk.freeptr = chunk.freeptr.$add(eventsize);
  events.tailfree = chunk.freeptr;
}

/**
 * afterTriggerFreeEventList()
 *
 * Free all the event storage in the given list.
 */
export function afterTriggerFreeEventList(events: AfterTriggerEventList): void {
  let chunk: AfterTriggerEventChunk = null;
  while ((chunk = events.head) !== null) {
    events.head = chunk.next;
    pfree(chunk);
  }
  events.tail = null;
  events.tailfree = null;
}

/**
 * afterTriggerRestoreEventList()
 *
 * Restore an event list to its prior length, removing all the events
 * added since it had the value old_events.
 */
export function afterTriggerRestoreEventList(events: AfterTriggerEventList, old_events: AfterTriggerEventList): void {
  let chunk: AfterTriggerEventChunk = null;
  let next_chunk: AfterTriggerEventChunk = null;
  if (old_events.tail === null) {
    // restoring to a completely empty state, so free everything
    afterTriggerFreeEventList(events);
  } else {
    assignAs(AfterTriggerEventList, events, old_events);
    // free any chunks after the last one we want to keep
    for (chunk = events.tail.next; chunk !== null; chunk = next_chunk) {
      next_chunk = chunk.next;
      pfree(chunk);
    }
    // and clean up the tail chunk to be the right length
    events.tail.next = null;
    events.tail.freeptr = events.tailfree;
    // We don't make any effort to remove now-unused shared data records.
    // They might still be useful, anyway.
  }
}

/**
 * afterTriggerDeleteHeadEventChunk()
 *
 * Remove the first chunk of events from the query level's event list.
 * Keep any event list pointers elsewhere in the query level's data
 * structures in sync.
 */
export function afterTriggerDeleteHeadEventChunk(qs: AfterTriggersQueryData): void {
  const target: AfterTriggerEventChunk = qs.head;
  let lc: ListCell = null;
  // First, update any pointers in the per-table data, so that they won't be
  // dangling.  Resetting obsoleted pointers to NULL will make
  // cancel_prior_stmt_triggers start from the list head, which is fine.
  for (let lc__state = { l: qs.tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const table: AfterTriggersTableData = lc.ptr_value;
    if (table.after_trig_done && table.after_trig_events.tail === target) {
      table.after_trig_events.head = null;
      table.after_trig_events.tail = null;
      table.after_trig_events.tailfree = null;
    }
  }
  // Now we can flush the head chunk
  qs.head = target.next;
  pfree(target);
}

/**
 * AfterTriggerExecute()
 *
 * Fetch the required tuples back from the heap and fire one
 * single trigger function.
 *
 * Frequently, this will be fired many times in a row for triggers of
 * a single relation.  Therefore, we cache the open relation and provide
 * fmgr lookup cache space at the caller level.  (For triggers fired at
 * the end of a query, we can even piggyback on the executor's state.)
 *
 * When fired for a cross-partition update of a partitioned table, the old
 * tuple is fetched using 'src_relInfo' (the source leaf partition) and
 * the new tuple using 'dst_relInfo' (the destination leaf partition), though
 * both are converted into the root partitioned table's format before passing
 * to the trigger function.
 *
 * event: event currently being fired.
 * relInfo: result relation for event.
 * src_relInfo: source partition of a cross-partition update
 * dst_relInfo: its destination partition
 * trigdesc: working copy of rel's trigger info.
 * finfo: array of fmgr lookup cache entries (one per trigger in trigdesc).
 * instr: array of EXPLAIN ANALYZE instrumentation nodes (one per trigger),
 *   or NULL if no instrumentation is wanted.
 * per_tuple_context: memory context to call trigger function in.
 * trig_tuple_slot1: scratch slot for tg_trigtuple (foreign tables only)
 * trig_tuple_slot2: scratch slot for tg_newtuple (foreign tables only)
 */
export function AfterTriggerExecute(estate: EState, event: AfterTriggerEventData, relInfo: ResultRelInfo, src_relInfo: ResultRelInfo, dst_relInfo: ResultRelInfo, trigdesc: TriggerDesc, finfo: FmgrInfo, instr: TriggerInstrumentation, per_tuple_context: MemoryContextData, trig_tuple_slot1: TupleTableSlot, trig_tuple_slot2: TupleTableSlot): void {
  const rel: RelationData = relInfo.ri_RelationDesc;
  const src_rel: RelationData = src_relInfo.ri_RelationDesc;
  const dst_rel: RelationData = dst_relInfo.ri_RelationDesc;
  const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
  const tgoid: Oid = evtshared.ats_tgoid;
  const save_rolid = [0];
  const save_sec_context = [0];
  let rettuple: HeapTupleData = null;
  let tgindx: number = 0;
  const should_free_trig = [false];
  const should_free_new = [false];
  // Locate trigger in trigdesc.  It might not be present, and in fact the
  // trigdesc could be NULL, if the trigger was dropped since the event was
  // queued.  In that case, silently do nothing.
  if (trigdesc === null) {
    return;
  }
  const LocTriggerData = new TriggerData();
  for (tgindx = 0; tgindx < trigdesc.numtriggers; tgindx++) {
    if (Trigger.at(trigdesc.triggers, tgindx).tgoid === tgoid) {
      LocTriggerData.tg_trigger = Trigger.at(trigdesc.triggers, tgindx);
      break;
    }
  }
  if (LocTriggerData.tg_trigger === null) {
    return;
  }
  // If doing EXPLAIN ANALYZE, start charging time to this trigger. We want
  // to include time spent re-fetching tuples in the trigger cost.
  if (instr) {
    InstrStartTrigger(TriggerInstrumentation.at(instr, tgindx));
  }
  // Fetch the required tuple(s).
  switch (event.ate_flags & AFTER_TRIGGER_TUP_BITS) {
    case AFTER_TRIGGER_FDW_FETCH:
      {
        const fdw_tuplestore: Tuplestorestate = GetCurrentFDWTuplestore();
        if (!tuplestore_gettupleslot(fdw_tuplestore, true, false, trig_tuple_slot1)) {
          throw elog(21, $c, 4403, 'AfterTriggerExecute')("failed to fetch tuple1 for AFTER trigger");
        }
        if ((evtshared.ats_event & TRIGGER_EVENT_OPMASK) === TRIGGER_EVENT_UPDATE && !tuplestore_gettupleslot(fdw_tuplestore, true, false, trig_tuple_slot2)) {
          throw elog(21, $c, 4409, 'AfterTriggerExecute')("failed to fetch tuple2 for AFTER trigger");
        }
      }
    case AFTER_TRIGGER_FDW_REUSE:
      // Store tuple in the slot so that tg_trigtuple does not reference
      // tuplestore memory.  (It is formally possible for the trigger
      // function to queue trigger events that add to the same
      // tuplestore, which can push other tuples out of memory.)  The
      // distinction is academic, because we start with a minimal tuple
      // that is stored as a heap tuple, constructed in different memory
      // context, in the slot anyway.
      LocTriggerData.tg_trigslot = trig_tuple_slot1;
      LocTriggerData.tg_trigtuple = ExecFetchSlotHeapTuple(trig_tuple_slot1, true, should_free_trig);
      if ((evtshared.ats_event & TRIGGER_EVENT_OPMASK) === TRIGGER_EVENT_UPDATE) {
        LocTriggerData.tg_newslot = trig_tuple_slot2;
        LocTriggerData.tg_newtuple = ExecFetchSlotHeapTuple(trig_tuple_slot2, true, should_free_new);
      } else {
        LocTriggerData.tg_newtuple = null;
      }
      break;
    default:
      if (ItemPointerIsValid(event.ate_ctid1)) {
        const src_slot: TupleTableSlot = ExecGetTriggerOldSlot(estate, src_relInfo);
        if (!table_tuple_fetch_row_version(src_rel, event.ate_ctid1, SnapshotAnyData, src_slot)) {
          throw elog(21, $c, 4450, 'AfterTriggerExecute')("failed to fetch tuple1 for AFTER trigger");
        }
        // Store the tuple fetched from the source partition into the
        // target (root partitioned) table slot, converting if needed.
        if (src_relInfo !== relInfo) {
          const map: TupleConversionMap = ExecGetChildToRootMap(src_relInfo);
          LocTriggerData.tg_trigslot = ExecGetTriggerOldSlot(estate, relInfo);
          if (map) {
            execute_attr_map_slot(map.attrMap, src_slot, LocTriggerData.tg_trigslot);
          } else {
            ExecCopySlot(LocTriggerData.tg_trigslot, src_slot);
          }
        } else {
          LocTriggerData.tg_trigslot = src_slot;
        }
        LocTriggerData.tg_trigtuple = ExecFetchSlotHeapTuple(LocTriggerData.tg_trigslot, false, should_free_trig);
      } else {
        LocTriggerData.tg_trigtuple = null;
      }
      // don't touch ctid2 if not there
      if (((event.ate_flags & AFTER_TRIGGER_TUP_BITS) === AFTER_TRIGGER_2CTID || (event.ate_flags & AFTER_TRIGGER_CP_UPDATE) !== 0) && ItemPointerIsValid(event.ate_ctid2)) {
        const dst_slot: TupleTableSlot = ExecGetTriggerNewSlot(estate, dst_relInfo);
        if (!table_tuple_fetch_row_version(dst_rel, event.ate_ctid2, SnapshotAnyData, dst_slot)) {
          throw elog(21, $c, 4492, 'AfterTriggerExecute')("failed to fetch tuple2 for AFTER trigger");
        }
        // Store the tuple fetched from the destination partition into
        // the target (root partitioned) table slot, converting if
        // needed.
        if (dst_relInfo !== relInfo) {
          const map: TupleConversionMap = ExecGetChildToRootMap(dst_relInfo);
          LocTriggerData.tg_newslot = ExecGetTriggerNewSlot(estate, relInfo);
          if (map) {
            execute_attr_map_slot(map.attrMap, dst_slot, LocTriggerData.tg_newslot);
          } else {
            ExecCopySlot(LocTriggerData.tg_newslot, dst_slot);
          }
        } else {
          LocTriggerData.tg_newslot = dst_slot;
        }
        LocTriggerData.tg_newtuple = ExecFetchSlotHeapTuple(LocTriggerData.tg_newslot, false, should_free_new);
      } else {
        LocTriggerData.tg_newtuple = null;
      }
  }
  // Set up the tuplestore information to let the trigger have access to
  // transition tables.  When we first make a transition table available to
  // a trigger, mark it "closed" so that it cannot change anymore.  If any
  // additional events of the same type get queued in the current trigger
  // query level, they'll go into new transition tables.
  LocTriggerData.tg_oldtable = LocTriggerData.tg_newtable = null;
  if (evtshared.ats_table) {
    if (LocTriggerData.tg_trigger.tgoldtable) {
      LocTriggerData.tg_oldtable = evtshared.ats_table.old_tuplestore;
      evtshared.ats_table.closed = true;
    }
    if (LocTriggerData.tg_trigger.tgnewtable) {
      LocTriggerData.tg_newtable = evtshared.ats_table.new_tuplestore;
      evtshared.ats_table.closed = true;
    }
  }
  // Setup the remaining trigger information
  LocTriggerData.type = T_TriggerData;
  LocTriggerData.tg_event = evtshared.ats_event & (TRIGGER_EVENT_OPMASK | TRIGGER_EVENT_ROW);
  LocTriggerData.tg_relation = rel;
  if (LocTriggerData.tg_trigger.tgtype & 16) {
    LocTriggerData.tg_updatedcols = evtshared.ats_modifiedcols;
  }
  MemoryContextReset(per_tuple_context);
  // If necessary, become the role that was active when the trigger got
  // queued.  Note that the role might have been dropped since the trigger
  // was queued, but if that is a problem, we will get an error later.
  // Checking here would still leave a race condition.
  GetUserIdAndSecContext(save_rolid, save_sec_context);
  if (save_rolid[0] !== evtshared.ats_rolid) {
    SetUserIdAndSecContext(evtshared.ats_rolid, save_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE);
  }
  // Call the trigger and throw away any possibly returned updated tuple.
  // (Don't let ExecCallTriggerFunc measure EXPLAIN time.)
  rettuple = ExecCallTriggerFunc(LocTriggerData, tgindx, finfo, null, per_tuple_context);
  if (rettuple !== null && rettuple !== LocTriggerData.tg_trigtuple && rettuple !== LocTriggerData.tg_newtuple) {
    heap_freetuple(rettuple);
  }
  // Restore the current role if necessary
  if (save_rolid[0] !== evtshared.ats_rolid) {
    SetUserIdAndSecContext(save_rolid[0], save_sec_context[0]);
  }
  // Release resources
  if (should_free_trig[0]) {
    heap_freetuple(LocTriggerData.tg_trigtuple);
  }
  if (should_free_new[0]) {
    heap_freetuple(LocTriggerData.tg_newtuple);
  }
  // don't clear slots' contents if foreign table
  if (trig_tuple_slot1 === null) {
    if (LocTriggerData.tg_trigslot) {
      ExecClearTuple(LocTriggerData.tg_trigslot);
    }
    if (LocTriggerData.tg_newslot) {
      ExecClearTuple(LocTriggerData.tg_newslot);
    }
  }
  // If doing EXPLAIN ANALYZE, stop charging time to this trigger, and count
  // the firing of the trigger.
  if (instr) {
    InstrStopTrigger(TriggerInstrumentation.at(instr, tgindx), 1n);
  }
}

/**
 * afterTriggerMarkEvents()
 *
 * Scan the given event list for not yet invoked events.  Mark the ones
 * that can be invoked now with the current firing ID.
 *
 * If move_list isn't NULL, events that are not to be invoked now are
 * transferred to move_list.
 *
 * When immediate_only is true, do not invoke currently-deferred triggers.
 * (This will be false only at main transaction exit.)
 *
 * Returns true if any invokable events were found.
 */
export function afterTriggerMarkEvents(events: AfterTriggerEventList, move_list: AfterTriggerEventList, immediate_only: boolean): boolean {
  let found: boolean = false;
  let deferred_found: boolean = false;
  let event: AfterTriggerEventData = null;
  let chunk: AfterTriggerEventChunk = null;
  for (chunk = events.head; chunk !== null; chunk = chunk.next) {
    for (event = AfterTriggerEventData.from(rawOf(chunk), 32); event.$o < chunk.freeptr.$o; event = AfterTriggerEventData.from(event, (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size)) {
      const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
      let defer_it: boolean = false;
      if ((event.ate_flags & (AFTER_TRIGGER_DONE | AFTER_TRIGGER_IN_PROGRESS) >>> 0) >>> 0 === 0) {
        // This trigger hasn't been called or scheduled yet. Check if we
        // should call it now.
        if (immediate_only && afterTriggerCheckState(evtshared)) {
          defer_it = true;
        } else {
          // Mark it as to be fired in this firing cycle.
          evtshared.ats_firing_id = afterTriggers.firing_counter;
          event.ate_flags = (event.ate_flags | AFTER_TRIGGER_IN_PROGRESS) >>> 0;
          found = true;
        }
      }
      // If it's deferred, move it to move_list, if requested.
      if (defer_it && move_list !== null) {
        deferred_found = true;
        // add it to move_list
        afterTriggerAddEvent(move_list, event, evtshared);
        // mark original copy "done" so we don't do it again
        event.ate_flags = (event.ate_flags | AFTER_TRIGGER_DONE) >>> 0;
      }
    }
  }
  // We could allow deferred triggers if, before the end of the
  // security-restricted operation, we were to verify that a SET CONSTRAINTS
  // ... IMMEDIATE has fired all such triggers.  For now, don't bother.
  if (deferred_found && InSecurityRestrictedOperation()) {
    throw ereport(21, $c, 4684, 'afterTriggerMarkEvents')(errcode(16797828), errmsg("cannot fire deferred trigger within security-restricted operation"));
  }
  return found;
}

/**
 * afterTriggerInvokeEvents()
 *
 * Scan the given event list for events that are marked as to be fired
 * in the current firing cycle, and fire them.
 *
 * If estate isn't NULL, we use its result relation info to avoid repeated
 * openings and closing of trigger target relations.  If it is NULL, we
 * make one locally to cache the info in case there are multiple trigger
 * events per rel.
 *
 * When delete_ok is true, it's safe to delete fully-processed events.
 * (We are not very tense about that: we simply reset a chunk to be empty
 * if all its events got fired.  The objective here is just to avoid useless
 * rescanning of events when a trigger queues new events during transaction
 * end, so it's not necessary to worry much about the case where only
 * some events are fired.)
 *
 * Returns true if no unfired events remain in the list (this allows us
 * to avoid repeating afterTriggerMarkEvents).
 */
export function afterTriggerInvokeEvents(events: AfterTriggerEventList, firing_id: CommandId, estate: EState, delete_ok: boolean): boolean {
  let all_fired: boolean = true;
  let chunk: AfterTriggerEventChunk = null;
  let per_tuple_context: MemoryContextData = null;
  let local_estate: boolean = false;
  let rInfo: ResultRelInfo = null;
  let rel: RelationData = null;
  let trigdesc: TriggerDesc = null;
  let finfo: FmgrInfo = null;
  let instr: TriggerInstrumentation = null;
  let slot1: TupleTableSlot = null;
  let slot2: TupleTableSlot = null;
  // Make a local EState if need be
  if (estate === null) {
    estate = CreateExecutorState();
    local_estate = true;
  }
  // Make a per-tuple memory context for trigger function calls
  per_tuple_context = AllocSetContextCreateInternal(CurrentMemoryContext, $("AfterTriggerTupleContext"), 0, 8192, 8388608);
  for (chunk = events.head; chunk !== null; chunk = chunk.next) {
    let event: AfterTriggerEventData = null;
    let all_fired_in_chunk: boolean = true;
    for (event = AfterTriggerEventData.from(rawOf(chunk), 32); event.$o < chunk.freeptr.$o; event = AfterTriggerEventData.from(event, (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size)) {
      const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
      // Is it one for me to fire?
      if ((event.ate_flags & AFTER_TRIGGER_IN_PROGRESS) !== 0 && evtshared.ats_firing_id === firing_id) {
        let src_rInfo: ResultRelInfo = null;
        let dst_rInfo: ResultRelInfo = null;
        // So let's fire it... but first, find the correct relation if
        // this is not the same relation as before.
        if (rel === null || rel.rd_id !== evtshared.ats_relid) {
          rInfo = ExecGetTriggerResultRel(estate, evtshared.ats_relid, null);
          rel = rInfo.ri_RelationDesc;
          // Catch calls with insufficient relcache refcounting
          trigdesc = rInfo.ri_TrigDesc;
          // caution: trigdesc could be NULL here
          finfo = rInfo.ri_TrigFunctions;
          instr = rInfo.ri_TrigInstrument;
          if (slot1 !== null) {
            ExecDropSingleTupleTableSlot(slot1);
            ExecDropSingleTupleTableSlot(slot2);
            slot1 = slot2 = null;
          }
          if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
            slot1 = MakeSingleTupleTableSlot(rel.rd_att, TTSOpsMinimalTuple);
            slot2 = MakeSingleTupleTableSlot(rel.rd_att, TTSOpsMinimalTuple);
          }
        }
        // Look up source and destination partition result rels of a
        // cross-partition update event.
        if ((event.ate_flags & AFTER_TRIGGER_TUP_BITS) === AFTER_TRIGGER_CP_UPDATE) {
          src_rInfo = ExecGetTriggerResultRel(estate, event.ate_src_part, rInfo);
          dst_rInfo = ExecGetTriggerResultRel(estate, event.ate_dst_part, rInfo);
        } else {
          src_rInfo = dst_rInfo = rInfo;
        }
        // Fire it.  Note that the AFTER_TRIGGER_IN_PROGRESS flag is
        // still set, so recursive examinations of the event list
        // won't try to re-fire it.
        AfterTriggerExecute(estate, event, rInfo, src_rInfo, dst_rInfo, trigdesc, finfo, instr, per_tuple_context, slot1, slot2);
        // Mark the event as done.
        event.ate_flags = (event.ate_flags & 3221225471) >>> 0;
        event.ate_flags = (event.ate_flags | AFTER_TRIGGER_DONE) >>> 0;
      } else if ((event.ate_flags & AFTER_TRIGGER_DONE) >>> 0 === 0) {
        // something remains to be done
        all_fired = all_fired_in_chunk = false;
      }
    }
    // Clear the chunk if delete_ok and nothing left of interest
    if (delete_ok && all_fired_in_chunk) {
      chunk.freeptr = rawOf(chunk).$add(32);
      chunk.endfree = chunk.endptr;
      // If it's last chunk, must sync event list's tailfree too.  Note
      // that delete_ok must NOT be passed as true if there could be
      // additional AfterTriggerEventList values pointing at this event
      // list, since we'd fail to fix their copies of tailfree.
      if (chunk === events.tail) {
        events.tailfree = chunk.freeptr;
      }
    }
  }
  if (slot1 !== null) {
    ExecDropSingleTupleTableSlot(slot1);
    ExecDropSingleTupleTableSlot(slot2);
  }
  // Release working resources
  MemoryContextDelete(per_tuple_context);
  if (local_estate) {
    ExecCloseResultRelations(estate);
    ExecResetTupleTable(estate.es_tupleTable, false);
    FreeExecutorState(estate);
  }
  return all_fired;
}

/**
 * GetAfterTriggersTableData
 *
 * Find or create an AfterTriggersTableData struct for the specified
 * trigger event (relation + operation type).  Ignore existing structs
 * marked "closed"; we don't want to put any additional tuples into them,
 * nor change their stmt-triggers-fired state.
 *
 * Note: the AfterTriggersTableData list is allocated in the current
 * (sub)transaction's CurTransactionContext.  This is OK because
 * we don't need it to live past AfterTriggerEndQuery.
 */
export function GetAfterTriggersTableData(relid: Oid, cmdType: CmdType): AfterTriggersTableData {
  let table: AfterTriggersTableData = null;
  let qs: AfterTriggersQueryData = null;
  let oldcxt: MemoryContextData = null;
  let lc: ListCell = null;
  // At this level, cmdType should not be, eg, CMD_MERGE
  // Caller should have ensured query_depth is OK.
  qs = AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth);
  for (let lc__state = { l: qs.tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    table = lc.ptr_value;
    if (table.relid === relid && table.cmdType === cmdType && !table.closed) {
      return table;
    }
  }
  oldcxt = MemoryContextSwitchTo(CurTransactionContext);
  table = new AfterTriggersTableData();
  table.relid = relid;
  table.cmdType = cmdType;
  qs.tables = lappend(qs.tables, table);
  MemoryContextSwitchTo(oldcxt);
  return table;
}

/**
 * Returns a TupleTableSlot suitable for holding the tuples to be put
 * into AfterTriggersTableData's transition table tuplestores.
 */
export function GetAfterTriggersStoreSlot(table: AfterTriggersTableData, tupdesc: TupleDescData): TupleTableSlot {
  // Create it if not already done.
  if (table.storeslot === null) {
    let oldcxt: MemoryContextData = null;
    // We need this slot only until AfterTriggerEndQuery, but making it
    // last till end-of-subxact is good enough.  It'll be freed by
    // AfterTriggerFreeQuery().  However, the passed-in tupdesc might have
    // a different lifespan, so we'd better make a copy of that.
    oldcxt = MemoryContextSwitchTo(CurTransactionContext);
    tupdesc = CreateTupleDescCopy(tupdesc);
    table.storeslot = MakeSingleTupleTableSlot(tupdesc, TTSOpsVirtual);
    MemoryContextSwitchTo(oldcxt);
  }
  return table.storeslot;
}

/**
 * MakeTransitionCaptureState
 *
 * Make a TransitionCaptureState object for the given TriggerDesc, target
 * relation, and operation type.  The TCS object holds all the state needed
 * to decide whether to capture tuples in transition tables.
 *
 * If there are no triggers in 'trigdesc' that request relevant transition
 * tables, then return NULL.
 *
 * The resulting object can be passed to the ExecAR* functions.  When
 * dealing with child tables, the caller can set tcs_original_insert_tuple
 * to avoid having to reconstruct the original tuple in the root table's
 * format.
 *
 * Note that we copy the flags from a parent table into this struct (rather
 * than subsequently using the relation's TriggerDesc directly) so that we can
 * use it to control collection of transition tuples from child tables.
 *
 * Per SQL spec, all operations of the same kind (INSERT/UPDATE/DELETE)
 * on the same table during one query should share one transition table.
 * Therefore, the Tuplestores are owned by an AfterTriggersTableData struct
 * looked up using the table OID + CmdType, and are merely referenced by
 * the TransitionCaptureState objects we hand out to callers.
 */
export function MakeTransitionCaptureState(trigdesc: TriggerDesc, relid: Oid, cmdType: CmdType): TransitionCaptureState {
  let state_: TransitionCaptureState = null;
  let need_old_upd: boolean = false;
  let need_new_upd: boolean = false;
  let need_old_del: boolean = false;
  let need_new_ins: boolean = false;
  let ins_table: AfterTriggersTableData = null;
  let upd_table: AfterTriggersTableData = null;
  let del_table: AfterTriggersTableData = null;
  let oldcxt: MemoryContextData = null;
  let saveResourceOwner: ResourceOwnerData = null;
  if (trigdesc === null) {
    return null;
  }
  // Detect which table(s) we need.
  switch (cmdType) {
    case CMD_INSERT:
      need_old_upd = need_old_del = need_new_upd = false;
      need_new_ins = trigdesc.trig_insert_new_table;
      break;
    case CMD_UPDATE:
      need_old_upd = trigdesc.trig_update_old_table;
      need_new_upd = trigdesc.trig_update_new_table;
      need_old_del = need_new_ins = false;
      break;
    case CMD_DELETE:
      need_old_del = trigdesc.trig_delete_old_table;
      need_old_upd = need_new_upd = need_new_ins = false;
      break;
    case CMD_MERGE:
      need_old_upd = trigdesc.trig_update_old_table;
      need_new_upd = trigdesc.trig_update_new_table;
      need_old_del = trigdesc.trig_delete_old_table;
      need_new_ins = trigdesc.trig_insert_new_table;
      break;
    default:
      throw elog(21, $c, 5012, 'MakeTransitionCaptureState')("unexpected CmdType: %d", cmdType | 0);
      // keep compiler quiet
      need_old_upd = need_new_upd = need_old_del = need_new_ins = false;
      break;
  }
  if (!need_old_upd && !need_new_upd && !need_new_ins && !need_old_del) {
    return null;
  }
  // Check state, like AfterTriggerSaveEvent.
  if (afterTriggers.query_depth < 0) {
    throw elog(21, $c, 5022, 'MakeTransitionCaptureState')("MakeTransitionCaptureState() called outside of query");
  }
  // Be sure we have enough space to record events at this query depth.
  if (afterTriggers.query_depth >= afterTriggers.maxquerydepth) {
    AfterTriggerEnlargeQueryState();
  }
  // Find or create AfterTriggersTableData struct(s) to hold the
  // tuplestore(s).  If there's a matching struct but it's marked closed,
  // ignore it; we need a newer one.
  //
  // Note: MERGE must use the same AfterTriggersTableData structs as INSERT,
  // UPDATE, and DELETE, so that any MERGE'd tuples are added to the same
  // tuplestores as tuples from any INSERT, UPDATE, or DELETE commands
  // running in the same top-level command (e.g., in a writable CTE).
  //
  // Note: the AfterTriggersTableData list, as well as the tuplestores, are
  // allocated in the current (sub)transaction's CurTransactionContext, and
  // the tuplestores are managed by the (sub)transaction's resource owner.
  // This is sufficient lifespan because we do not allow triggers using
  // transition tables to be deferrable; they will be fired during
  // AfterTriggerEndQuery, after which it's okay to delete the data.
  if (need_new_ins) {
    ins_table = GetAfterTriggersTableData(relid, CMD_INSERT);
  } else {
    ins_table = null;
  }
  if (need_old_upd || need_new_upd) {
    upd_table = GetAfterTriggersTableData(relid, CMD_UPDATE);
  } else {
    upd_table = null;
  }
  if (need_old_del) {
    del_table = GetAfterTriggersTableData(relid, CMD_DELETE);
  } else {
    del_table = null;
  }
  // Now create required tuplestore(s), if we don't have them already.
  oldcxt = MemoryContextSwitchTo(CurTransactionContext);
  saveResourceOwner = CurrentResourceOwner;
  set_CurrentResourceOwner(CurTransactionResourceOwner);
  if (need_old_upd && upd_table.old_tuplestore === null) {
    upd_table.old_tuplestore = tuplestore_begin_heap(false, false, work_mem);
  }
  if (need_new_upd && upd_table.new_tuplestore === null) {
    upd_table.new_tuplestore = tuplestore_begin_heap(false, false, work_mem);
  }
  if (need_old_del && del_table.old_tuplestore === null) {
    del_table.old_tuplestore = tuplestore_begin_heap(false, false, work_mem);
  }
  if (need_new_ins && ins_table.new_tuplestore === null) {
    ins_table.new_tuplestore = tuplestore_begin_heap(false, false, work_mem);
  }
  set_CurrentResourceOwner(saveResourceOwner);
  MemoryContextSwitchTo(oldcxt);
  // Now build the TransitionCaptureState struct, in caller's context
  state_ = new TransitionCaptureState();
  state_.tcs_delete_old_table = need_old_del;
  state_.tcs_update_old_table = need_old_upd;
  state_.tcs_update_new_table = need_new_upd;
  state_.tcs_insert_new_table = need_new_ins;
  state_.tcs_insert_private = ins_table;
  state_.tcs_update_private = upd_table;
  state_.tcs_delete_private = del_table;
  return state_;
}

/**
 * AfterTriggerBeginXact()
 *
 * Called at transaction start (either BEGIN or implicit for single
 * statement outside of transaction block).
 */
export function AfterTriggerBeginXact(): void {
  // Initialize after-trigger state structure to empty
  afterTriggers.firing_counter = 1; // mustn't be 0
  afterTriggers.query_depth = -1;
  // Verify that there is no leftover state remaining.  If these assertions
  // trip, it means that AfterTriggerEndXact wasn't called or didn't clean
  // up properly.
}

/**
 * AfterTriggerBeginQuery()
 *
 * Called just before we start processing a single query within a
 * transaction (or subtransaction).  Most of the real work gets deferred
 * until somebody actually tries to queue a trigger event.
 */
export function AfterTriggerBeginQuery(): void {
  // Increase the query stack depth
  afterTriggers.query_depth++;
}

/**
 * AfterTriggerEndQuery()
 *
 * Called after one query has been completely processed. At this time
 * we invoke all AFTER IMMEDIATE trigger events queued by the query, and
 * transfer deferred trigger events to the global deferred-trigger list.
 *
 * Note that this must be called BEFORE closing down the executor
 * with ExecutorEnd, because we make use of the EState's info about
 * target relations.  Normally it is called from ExecutorFinish.
 */
export function AfterTriggerEndQuery(estate: EState): void {
  let qs: AfterTriggersQueryData = null;
  // Must be inside a query, too
  // If we never even got as far as initializing the event stack, there
  // certainly won't be any events, so exit quickly.
  if (afterTriggers.query_depth >= afterTriggers.maxquerydepth) {
    afterTriggers.query_depth--;
    return;
  }
  // Process all immediate-mode triggers queued by the query, and move the
  // deferred ones to the main list of deferred events.
  //
  // Notice that we decide which ones will be fired, and put the deferred
  // ones on the main list, before anything is actually fired.  This ensures
  // reasonably sane behavior if a trigger function does SET CONSTRAINTS ...
  // IMMEDIATE: all events we have decided to defer will be available for it
  // to fire.
  //
  // We loop in case a trigger queues more events at the same query level.
  // Ordinary trigger functions, including all PL/pgSQL trigger functions,
  // will instead fire any triggers in a dedicated query level.  Foreign key
  // enforcement triggers do add to the current query level, thanks to their
  // passing fire_triggers = false to SPI_execute_snapshot().  Other
  // C-language triggers might do likewise.
  //
  // If we find no firable events, we don't have to increment
  // firing_counter.
  qs = AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth);
  for (;;) {
    if (afterTriggerMarkEvents(qs, afterTriggers.events, true)) {
      const firing_id: CommandId = afterTriggers.firing_counter++;
      const oldtail: AfterTriggerEventChunk = qs.tail;
      if (afterTriggerInvokeEvents(qs, firing_id, estate, false)) {
        break;
      }
      // all fired
      // Firing a trigger could result in query_stack being repalloc'd,
      // so we must recalculate qs after each afterTriggerInvokeEvents
      // call.  Furthermore, it's unsafe to pass delete_ok = true here,
      // because that could cause afterTriggerInvokeEvents to try to
      // access qs->events after the stack has been repalloc'd.
      qs = AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth);
      // We'll need to scan the events list again.  To reduce the cost
      // of doing so, get rid of completely-fired chunks.  We know that
      // all events were marked IN_PROGRESS or DONE at the conclusion of
      // afterTriggerMarkEvents, so any still-interesting events must
      // have been added after that, and so must be in the chunk that
      // was then the tail chunk, or in later chunks.  So, zap all
      // chunks before oldtail.  This is approximately the same set of
      // events we would have gotten rid of by passing delete_ok = true.
      while (qs.head !== oldtail) {
        afterTriggerDeleteHeadEventChunk(qs);
      }
    } else {
      break;
    }
  }
  // Release query-level-local storage, including tuplestores if any
  AfterTriggerFreeQuery(AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth));
  afterTriggers.query_depth--;
}

/**
 * AfterTriggerFreeQuery
 * Release subsidiary storage for a trigger query level.
 * This includes closing down tuplestores.
 * Note: it's important for this to be safe if interrupted by an error
 * and then called again for the same query level.
 */
export function AfterTriggerFreeQuery(qs: AfterTriggersQueryData): void {
  let ts: Tuplestorestate = null;
  let tables: List = null;
  let lc: ListCell = null;
  // Drop the trigger events
  afterTriggerFreeEventList(qs);
  // Drop FDW tuplestore if any
  ts = qs.fdw_tuplestore;
  qs.fdw_tuplestore = null;
  if (ts) {
    tuplestore_end(ts);
  }
  // Release per-table subsidiary storage
  tables = qs.tables;
  for (let lc__state = { l: tables, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const table: AfterTriggersTableData = lc.ptr_value;
    ts = table.old_tuplestore;
    table.old_tuplestore = null;
    if (ts) {
      tuplestore_end(ts);
    }
    ts = table.new_tuplestore;
    table.new_tuplestore = null;
    if (ts) {
      tuplestore_end(ts);
    }
    if (table.storeslot) {
      const slot: TupleTableSlot = table.storeslot;
      table.storeslot = null;
      ExecDropSingleTupleTableSlot(slot);
    }
  }
  // Now free the AfterTriggersTableData structs and list cells.  Reset list
  // pointer first; if list_free_deep somehow gets an error, better to leak
  // that storage than have an infinite loop.
  qs.tables = null;
  list_free_deep(tables);
}

/**
 * AfterTriggerFireDeferred()
 *
 * Called just before the current transaction is committed. At this
 * time we invoke all pending DEFERRED triggers.
 *
 * It is possible for other modules to queue additional deferred triggers
 * during pre-commit processing; therefore xact.c may have to call this
 * multiple times.
 */
export function AfterTriggerFireDeferred(): void {
  let events: AfterTriggerEventList = null;
  let snap_pushed: boolean = false;
  // Must not be inside a query
  // If there are any triggers to fire, make sure we have set a snapshot for
  // them to use.  (Since PortalRunUtility doesn't set a snap for COMMIT, we
  // can't assume ActiveSnapshot is valid on entry.)
  events = afterTriggers.events;
  if (events.head !== null) {
    PushActiveSnapshot(GetTransactionSnapshot());
    snap_pushed = true;
  }
  // Run all the remaining triggers.  Loop until they are all gone, in case
  // some trigger queues more for us to do.
  while (afterTriggerMarkEvents(events, null, false)) {
    const firing_id: CommandId = afterTriggers.firing_counter++;
    if (afterTriggerInvokeEvents(events, firing_id, null, true)) {
      break;
    }
    // all fired
  }
  // We don't bother freeing the event list, since it will go away anyway
  // (and more efficiently than via pfree) in AfterTriggerEndXact.
  if (snap_pushed) {
    PopActiveSnapshot();
  }
}

/**
 * AfterTriggerEndXact()
 *
 * The current transaction is finishing.
 *
 * Any unfired triggers are canceled so we simply throw
 * away anything we know.
 *
 * Note: it is possible for this to be called repeatedly in case of
 * error during transaction abort; therefore, do not complain if
 * already closed down.
 */
export function AfterTriggerEndXact(isCommit: boolean): void {
  // Forget the pending-events list.
  //
  // Since all the info is in TopTransactionContext or children thereof, we
  // don't really need to do anything to reclaim memory.  However, the
  // pending-events list could be large, and so it's useful to discard it as
  // soon as possible --- especially if we are aborting because we ran out
  // of memory for the list!
  if (afterTriggers.event_cxt) {
    MemoryContextDelete(afterTriggers.event_cxt);
    afterTriggers.event_cxt = null;
    afterTriggers.events.head = null;
    afterTriggers.events.tail = null;
    afterTriggers.events.tailfree = null;
  }
  // Forget any subtransaction state as well.  Since this can't be very
  // large, we let the eventual reset of TopTransactionContext free the
  // memory instead of doing it here.
  afterTriggers.trans_stack = null;
  afterTriggers.maxtransdepth = 0;
  // Forget the query stack and constraint-related state information.  As
  // with the subtransaction state information, we don't bother freeing the
  // memory here.
  afterTriggers.query_stack = null;
  afterTriggers.maxquerydepth = 0;
  afterTriggers.state = null;
  // No more afterTriggers manipulation until next transaction starts.
  afterTriggers.query_depth = -1;
}

/**
 * AfterTriggerBeginSubXact()
 *
 * Start a subtransaction.
 */
export function AfterTriggerBeginSubXact(): void {
  const my_level: number = GetCurrentTransactionNestLevel();
  // Allocate more space in the trans_stack if needed.  (Note: because the
  // minimum nest level of a subtransaction is 2, we waste the first couple
  // entries of the array; not worth the notational effort to avoid it.)
  while (my_level >= afterTriggers.maxtransdepth) {
    if (afterTriggers.maxtransdepth === 0) {
      // Arbitrarily initialize for max of 8 subtransaction levels
      afterTriggers.trans_stack = allocObjs(AfterTriggersTransData, 8);
      afterTriggers.maxtransdepth = 8;
    } else {
      // repalloc will keep the stack in the same context
      const new_alloc: number = afterTriggers.maxtransdepth * 2;
      afterTriggers.trans_stack = reallocOf(afterTriggers.trans_stack, AfterTriggersTransData, new_alloc * AfterTriggersTransData.$size);
      afterTriggers.maxtransdepth = new_alloc;
    }
  }
  // Push the current information into the stack.  The SET CONSTRAINTS state
  // is not saved until/unless changed.  Likewise, we don't make a
  // per-subtransaction event context until needed.
  AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state = null;
  assignAs(AfterTriggerEventList, AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).events, afterTriggers.events);
  AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).query_depth = afterTriggers.query_depth;
  AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).firing_counter = afterTriggers.firing_counter;
}

/**
 * AfterTriggerEndSubXact()
 *
 * The current subtransaction is ending.
 */
export function AfterTriggerEndSubXact(isCommit: boolean): void {
  const my_level: number = GetCurrentTransactionNestLevel();
  let state_: SetConstraintStateData = null;
  let event: AfterTriggerEventData = null;
  let chunk: AfterTriggerEventChunk = null;
  let subxact_firing_id: CommandId = 0;
  // Pop the prior state if needed.
  if (isCommit) {
    // If we saved a prior state, we don't need it anymore
    state_ = AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state;
    if (state_ !== null) {
      pfree(state_);
    }
    // this avoids double pfree if error later:
    AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state = null;
  } else {
    // Aborting.  It is possible subxact start failed before calling
    // AfterTriggerBeginSubXact, in which case we mustn't risk touching
    // trans_stack levels that aren't there.
    if (my_level >= afterTriggers.maxtransdepth) {
      return;
    }
    // Release query-level storage for queries being aborted, and restore
    // query_depth to its pre-subxact value.  This assumes that a
    // subtransaction will not add events to query levels started in a
    // earlier transaction state.
    while (afterTriggers.query_depth > AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).query_depth) {
      if (afterTriggers.query_depth < afterTriggers.maxquerydepth) {
        AfterTriggerFreeQuery(AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth));
      }
      afterTriggers.query_depth--;
    }
    // Restore the global deferred-event list to its former length,
    // discarding any events queued by the subxact.
    afterTriggerRestoreEventList(afterTriggers.events, AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).events);
    // Restore the trigger state.  If the saved state is NULL, then this
    // subxact didn't save it, so it doesn't need restoring.
    state_ = AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state;
    if (state_ !== null) {
      pfree(afterTriggers.state);
      afterTriggers.state = state_;
    }
    // this avoids double pfree if error later:
    AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state = null;
    // Scan for any remaining deferred events that were marked DONE or IN
    // PROGRESS by this subxact or a child, and un-mark them. We can
    // recognize such events because they have a firing ID greater than or
    // equal to the firing_counter value we saved at subtransaction start.
    // (This essentially assumes that the current subxact includes all
    // subxacts started after it.)
    subxact_firing_id = AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).firing_counter;
    for (chunk = afterTriggers.events.head; chunk !== null; chunk = chunk.next) {
      for (event = AfterTriggerEventData.from(rawOf(chunk), 32); event.$o < chunk.freeptr.$o; event = AfterTriggerEventData.from(event, (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size)) {
        const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
        if ((event.ate_flags & (AFTER_TRIGGER_DONE | AFTER_TRIGGER_IN_PROGRESS) >>> 0) >>> 0) {
          if (evtshared.ats_firing_id >= subxact_firing_id) {
            event.ate_flags = event.ate_flags & 1073741823;
          }
        }
      }
    }
  }
}

/**
 * Get the transition table for the given event and depending on whether we are
 * processing the old or the new tuple.
 */
export function GetAfterTriggersTransitionTable(event: number, oldslot: TupleTableSlot, newslot: TupleTableSlot, transition_capture: TransitionCaptureState): Tuplestorestate {
  let tuplestore: Tuplestorestate = null;
  const delete_old_table: boolean = transition_capture.tcs_delete_old_table;
  const update_old_table: boolean = transition_capture.tcs_update_old_table;
  const update_new_table: boolean = transition_capture.tcs_update_new_table;
  const insert_new_table: boolean = transition_capture.tcs_insert_new_table;
  // For INSERT events NEW should be non-NULL, for DELETE events OLD should
  // be non-NULL, whereas for UPDATE events normally both OLD and NEW are
  // non-NULL.  But for UPDATE events fired for capturing transition tuples
  // during UPDATE partition-key row movement, OLD is NULL when the event is
  // for a row being inserted, whereas NEW is NULL when the event is for a
  // row being deleted.
  if (!(oldslot === null || (oldslot.tts_flags & 2) !== 0)) {
    if (event === TRIGGER_EVENT_DELETE && delete_old_table) {
      tuplestore = transition_capture.tcs_delete_private.old_tuplestore;
    } else if (event === TRIGGER_EVENT_UPDATE && update_old_table) {
      tuplestore = transition_capture.tcs_update_private.old_tuplestore;
    }
  } else if (!(newslot === null || (newslot.tts_flags & 2) !== 0)) {
    if (event === TRIGGER_EVENT_INSERT && insert_new_table) {
      tuplestore = transition_capture.tcs_insert_private.new_tuplestore;
    } else if (event === TRIGGER_EVENT_UPDATE && update_new_table) {
      tuplestore = transition_capture.tcs_update_private.new_tuplestore;
    }
  }
  return tuplestore;
}

/**
 * Add the given heap tuple to the given tuplestore, applying the conversion
 * map if necessary.
 *
 * If original_insert_tuple is given, we can add that tuple without conversion.
 */
export function TransitionTableAddTuple(estate: EState, event: number, transition_capture: TransitionCaptureState, relinfo: ResultRelInfo, slot: TupleTableSlot, original_insert_tuple: TupleTableSlot, tuplestore: Tuplestorestate): void {
  let map: TupleConversionMap = null;
  // Nothing needs to be done if we don't have a tuplestore.
  if (tuplestore === null) {
    return;
  }
  if (original_insert_tuple) {
    tuplestore_puttupleslot(tuplestore, original_insert_tuple);
  } else if ((map = ExecGetChildToRootMap(relinfo)) !== null) {
    let table: AfterTriggersTableData = null;
    let storeslot: TupleTableSlot = null;
    switch (event) {
      case TRIGGER_EVENT_INSERT:
        table = transition_capture.tcs_insert_private;
        break;
      case TRIGGER_EVENT_UPDATE:
        table = transition_capture.tcs_update_private;
        break;
      case TRIGGER_EVENT_DELETE:
        table = transition_capture.tcs_delete_private;
        break;
      default:
        throw elog(21, $c, 5637, 'TransitionTableAddTuple')("invalid after-trigger event code: %d", event);
        table = null; // keep compiler quiet
        break;
    }
    storeslot = GetAfterTriggersStoreSlot(table, map.outdesc);
    execute_attr_map_slot(map.attrMap, slot, storeslot);
    tuplestore_puttupleslot(tuplestore, storeslot);
  } else {
    tuplestore_puttupleslot(tuplestore, slot);
  }
}

/**
 * AfterTriggerEnlargeQueryState()
 *
 * Prepare the necessary state so that we can record AFTER trigger events
 * queued by a query.  It is allowed to have nested queries within a
 * (sub)transaction, so we need to have separate state for each query
 * nesting level.
 */
export function AfterTriggerEnlargeQueryState(): void {
  let init_depth: number = afterTriggers.maxquerydepth;
  if (afterTriggers.maxquerydepth === 0) {
    const new_alloc: number = afterTriggers.query_depth + 1 > 8 ? afterTriggers.query_depth + 1 : 8;
    afterTriggers.query_stack = allocObjs(AfterTriggersQueryData, new_alloc);
    afterTriggers.maxquerydepth = new_alloc;
  } else {
    // repalloc will keep the stack in the same context
    const old_alloc: number = afterTriggers.maxquerydepth;
    const new_alloc: number = afterTriggers.query_depth + 1 > old_alloc * 2 ? afterTriggers.query_depth + 1 : old_alloc * 2;
    afterTriggers.query_stack = reallocOf(afterTriggers.query_stack, AfterTriggersQueryData, new_alloc * sizeof(AfterTriggersQueryData));
    afterTriggers.maxquerydepth = new_alloc;
  }
  // Initialize new array entries to empty
  while (init_depth < afterTriggers.maxquerydepth) {
    const qs: AfterTriggersQueryData = AfterTriggersQueryData.at(afterTriggers.query_stack, init_depth);
    qs.head = null;
    qs.tail = null;
    qs.tailfree = null;
    qs.fdw_tuplestore = null;
    qs.tables = null;
    ++init_depth;
  }
}

/** Create an empty SetConstraintState with room for numalloc trigstates */
export function SetConstraintStateCreate(numalloc: number): SetConstraintStateData {
  let state_: SetConstraintStateData = null;
  // Behave sanely with numalloc == 0
  if (numalloc <= 0) {
    numalloc = 1;
  }
  // We assume that zeroing will correctly initialize the state values.
  state_ = allocOf(SetConstraintStateData, 12 /* trigstates */ + numalloc * SetConstraintTriggerData.$size);
  state_.numalloc = numalloc;
  return state_;
}

/** Copy a SetConstraintState */
export function SetConstraintStateCopy(origstate: SetConstraintStateData): SetConstraintStateData {
  let state_: SetConstraintStateData = null;
  state_ = SetConstraintStateCreate(origstate.numstates);
  state_.all_isset = origstate.all_isset;
  state_.all_isdeferred = origstate.all_isdeferred;
  state_.numstates = origstate.numstates;
  copyAs(firstOf(state_.trigstates), "obj", firstOf(origstate.trigstates), "obj", origstate.numstates * SetConstraintTriggerData.$size);
  return state_;
}

/**
 * Add a per-trigger item to a SetConstraintState.  Returns possibly-changed
 * pointer to the state object (it will change if we have to repalloc).
 */
export function SetConstraintStateAddItem(state_: SetConstraintStateData, tgoid: Oid, tgisdeferred: boolean): SetConstraintStateData {
  if (state_.numstates >= state_.numalloc) {
    let newalloc: number = state_.numalloc * 2;
    newalloc = newalloc > 8 ? newalloc : 8; // in case original has size 0
    state_ = reallocOf(state_, SetConstraintStateData, 12 /* trigstates */ + newalloc * SetConstraintTriggerData.$size);
    state_.numalloc = newalloc;
  }
  state_.trigstates[state_.numstates].sct_tgoid = tgoid;
  state_.trigstates[state_.numstates].sct_tgisdeferred = tgisdeferred;
  state_.numstates++;
  return state_;
}

/**
 * AfterTriggerSetState()
 *
 * Execute the SET CONSTRAINTS ... utility command.
 */
export function AfterTriggerSetState(stmt: ConstraintsSetStmt): void {
  const my_level: number = GetCurrentTransactionNestLevel();
  // If we haven't already done so, initialize our state.
  if (afterTriggers.state === null) {
    afterTriggers.state = SetConstraintStateCreate(8);
  }
  // If in a subtransaction, and we didn't save the current state already,
  // save it so it can be restored if the subtransaction aborts.
  if (my_level > 1 && AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state === null) {
    AfterTriggersTransData.at(afterTriggers.trans_stack, my_level).state = SetConstraintStateCopy(afterTriggers.state);
  }
  // Handle SET CONSTRAINTS ALL ...
  if (stmt.constraints === null) {
    // Forget any previous SET CONSTRAINTS commands in this transaction.
    afterTriggers.state.numstates = 0;
    // Set the per-transaction ALL state to known.
    afterTriggers.state.all_isset = true;
    afterTriggers.state.all_isdeferred = stmt.deferred;
  } else {
    let conrel: RelationData = null;
    let tgrel: RelationData = null;
    let conoidlist: List = null;
    let tgoidlist: List = null;
    let lc: ListCell = null;
    // Handle SET CONSTRAINTS constraint-name [, ...]
    //
    // First, identify all the named constraints and make a list of their
    // OIDs.  Since, unlike the SQL spec, we allow multiple constraints of
    // the same name within a schema, the specifications are not
    // necessarily unique.  Our strategy is to target all matching
    // constraints within the first search-path schema that has any
    // matches, but disregard matches in schemas beyond the first match.
    // (This is a bit odd but it's the historical behavior.)
    //
    // A constraint in a partitioned table may have corresponding
    // constraints in the partitions.  Grab those too.
    conrel = table_open(ConstraintRelationId, AccessShareLock);
    for (let lc__state = { l: stmt.constraints, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const constraint: RangeVar = lc.ptr_value;
      let found: boolean = false;
      let namespacelist: List = null;
      let nslc: ListCell = null;
      if (constraint.catalogname) {
        if (strcmp(constraint.catalogname, get_database_name(MyDatabaseId)) !== 0) {
          throw ereport(21, $c, 5851, 'AfterTriggerSetState')(errcode(1088), errmsg("cross-database references are not implemented: \"%s.%s.%s\"", constraint.catalogname, constraint.schemaname, constraint.relname));
        }
      }
      // If we're given the schema name with the constraint, look only
      // in that schema.  If given a bare constraint name, use the
      // search path to find the first matching constraint.
      if (constraint.schemaname) {
        const namespaceId: Oid = LookupExplicitNamespace(constraint.schemaname, false);
        namespacelist = list_make1_impl(T_OidList, list_make_oid_cell(namespaceId));
      } else {
        namespacelist = fetch_search_path(true);
      }
      found = false;
      for (let nslc__state = { l: namespacelist, i: 0 } as ForEachState; nslc__state.l !== null && nslc__state.i < nslc__state.l.length ? (nslc = ListCell.at(nslc__state.l.elements, nslc__state.i), 1) : (nslc = null, 0); nslc__state.i++) {
        const namespaceId: Oid = nslc.oid_value;
        let conscan: SysScanDescData = null;
        let tup: HeapTupleData = null;
        const skey = allocArray(ScanKeyData, 2);
        ScanKeyInit(skey[0], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(constraint.relname));
        ScanKeyInit(skey[1], Anum_pg_constraint_connamespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(namespaceId));
        conscan = systable_beginscan(conrel, ConstraintNameNspIndexId, true, null, 2, firstOf(skey));
        while ((tup = systable_getnext(conscan)) !== null) {
          const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tup));
          if (con.condeferrable) {
            conoidlist = lappend_oid(conoidlist, con.oid);
          } else if (stmt.deferred) {
            throw ereport(21, $c, 5902, 'AfterTriggerSetState')(errcode(151027844), errmsg("constraint \"%s\" is not deferrable", constraint.relname));
          }
          found = true;
        }
        systable_endscan(conscan);
        // Once we've found a matching constraint we do not search
        // later parts of the search path.
        if (found) {
          break;
        }
      }
      list_free(namespacelist);
      // Not found ?
      if (!found) {
        throw ereport(21, $c, 5925, 'AfterTriggerSetState')(errcode(67137668), errmsg("constraint \"%s\" does not exist", constraint.relname));
      }
    }
    // Scan for any possible descendants of the constraints.  We append
    // whatever we find to the same list that we're scanning; this has the
    // effect that we create new scans for those, too, so if there are
    // further descendents, we'll also catch them.
    for (let lc__state = { l: conoidlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const parent: Oid = lc.oid_value;
      let scan: SysScanDescData = null;
      let tuple: HeapTupleData = null;
      const key = new ScanKeyData();
      ScanKeyInit(key, Anum_pg_constraint_conparentid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parent));
      scan = systable_beginscan(conrel, ConstraintParentIndexId, true, null, 1, key);
      while ((tuple = systable_getnext(scan)) !== null) {
        const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
        conoidlist = lappend_oid(conoidlist, con.oid);
      }
      systable_endscan(scan);
    }
    table_close(conrel, AccessShareLock);
    // Now, locate the trigger(s) implementing each of these constraints,
    // and make a list of their OIDs.
    tgrel = table_open(TriggerRelationId, AccessShareLock);
    for (let lc__state = { l: conoidlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const conoid: Oid = lc.oid_value;
      let tgscan: SysScanDescData = null;
      let htup: HeapTupleData = null;
      const skey = new ScanKeyData();
      ScanKeyInit(skey, Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
      tgscan = systable_beginscan(tgrel, TriggerConstraintIndexId, true, null, 1, skey);
      while ((htup = systable_getnext(tgscan)) !== null) {
        const pg_trigger: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(htup));
        // Silently skip triggers that are marked as non-deferrable in
        // pg_trigger.  This is not an error condition, since a
        // deferrable RI constraint may have some non-deferrable
        // actions.
        if (pg_trigger.tgdeferrable) {
          tgoidlist = lappend_oid(tgoidlist, pg_trigger.oid);
        }
      }
      systable_endscan(tgscan);
    }
    table_close(tgrel, AccessShareLock);
    // Now we can set the trigger states of individual triggers for this
    // xact.
    for (let lc__state = { l: tgoidlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const tgoid: Oid = lc.oid_value;
      const state_: SetConstraintStateData = afterTriggers.state;
      let found: boolean = false;
      let i: number = 0;
      for (i = 0; i < state_.numstates; i++) {
        if (state_.trigstates[i].sct_tgoid === tgoid) {
          state_.trigstates[i].sct_tgisdeferred = stmt.deferred;
          found = true;
          break;
        }
      }
      if (!found) {
        afterTriggers.state = SetConstraintStateAddItem(state_, tgoid, stmt.deferred);
      }
    }
  }
  // SQL99 requires that when a constraint is set to IMMEDIATE, any deferred
  // checks against that constraint must be made when the SET CONSTRAINTS
  // command is executed -- i.e. the effects of the SET CONSTRAINTS command
  // apply retroactively.  We've updated the constraints state, so scan the
  // list of previously deferred events to fire any that have now become
  // immediate.
  //
  // Obviously, if this was SET ... DEFERRED then it can't have converted
  // any unfired events to immediate, so we need do nothing in that case.
  if (!stmt.deferred) {
    const events: AfterTriggerEventList = afterTriggers.events;
    let snapshot_set: boolean = false;
    while (afterTriggerMarkEvents(events, null, true)) {
      const firing_id: CommandId = afterTriggers.firing_counter++;
      // Make sure a snapshot has been established in case trigger
      // functions need one.  Note that we avoid setting a snapshot if
      // we don't find at least one trigger that has to be fired now.
      // This is so that BEGIN; SET CONSTRAINTS ...; SET TRANSACTION
      // ISOLATION LEVEL SERIALIZABLE; ... works properly.  (If we are
      // at the start of a transaction it's not possible for any trigger
      // events to be queued yet.)
      if (!snapshot_set) {
        PushActiveSnapshot(GetTransactionSnapshot());
        snapshot_set = true;
      }
      // We can delete fired events if we are at top transaction level,
      // but we'd better not if inside a subtransaction, since the
      // subtransaction could later get rolled back.
      if (afterTriggerInvokeEvents(events, firing_id, null, !IsSubTransaction())) {
        break;
      }
      // all fired
    }
    if (snapshot_set) {
      PopActiveSnapshot();
    }
  }
}

/**
 * AfterTriggerPendingOnRel()
 *   Test to see if there are any pending after-trigger events for rel.
 *
 * This is used by TRUNCATE, CLUSTER, ALTER TABLE, etc to detect whether
 * it is unsafe to perform major surgery on a relation.  Note that only
 * local pending events are examined.  We assume that having exclusive lock
 * on a rel guarantees there are no unserviced events in other backends ---
 * but having a lock does not prevent there being such events in our own.
 *
 * In some scenarios it'd be reasonable to remove pending events (more
 * specifically, mark them DONE by the current subxact) but without a lot
 * of knowledge of the trigger semantics we can't do this in general.
 */
export function AfterTriggerPendingOnRel(relid: Oid): boolean {
  let event: AfterTriggerEventData = null;
  let chunk: AfterTriggerEventChunk = null;
  let depth: number = 0;
  // Scan queued events
  for (chunk = afterTriggers.events.head; chunk !== null; chunk = chunk.next) {
    for (event = AfterTriggerEventData.from(rawOf(chunk), 32); event.$o < chunk.freeptr.$o; event = AfterTriggerEventData.from(event, (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size)) {
      const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
      // We can ignore completed events.  (Even if a DONE flag is rolled
      // back by subxact abort, it's OK because the effects of the TRUNCATE
      // or whatever must get rolled back too.)
      if ((event.ate_flags & AFTER_TRIGGER_DONE) >>> 0) {
        continue;
      }
      if (evtshared.ats_relid === relid) {
        return true;
      }
    }
  }
  // Also scan events queued by incomplete queries.  This could only matter
  // if TRUNCATE/etc is executed by a function or trigger within an updating
  // query on the same relation, which is pretty perverse, but let's check.
  for (depth = 0; depth <= afterTriggers.query_depth && depth < afterTriggers.maxquerydepth; depth++) {
    for (chunk = AfterTriggersQueryData.at(afterTriggers.query_stack, depth).head; chunk !== null; chunk = chunk.next) {
      for (event = AfterTriggerEventData.from(rawOf(chunk), 32); event.$o < chunk.freeptr.$o; event = AfterTriggerEventData.from(event, (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size)) {
        const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
        if ((event.ate_flags & AFTER_TRIGGER_DONE) >>> 0) {
          continue;
        }
        if (evtshared.ats_relid === relid) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * AfterTriggerSaveEvent()
 *
 * Called by ExecA[RS]...Triggers() to queue up the triggers that should
 * be fired for an event.
 *
 * NOTE: this is called whenever there are any triggers associated with
 * the event (even if they are disabled).  This function decides which
 * triggers actually need to be queued.  It is also called after each row,
 * even if there are no triggers for that event, if there are any AFTER
 * STATEMENT triggers for the statement which use transition tables, so that
 * the transition tuplestores can be built.  Furthermore, if the transition
 * capture is happening for UPDATEd rows being moved to another partition due
 * to the partition-key being changed, then this function is called once when
 * the row is deleted (to capture OLD row), and once when the row is inserted
 * into another partition (to capture NEW row).  This is done separately because
 * DELETE and INSERT happen on different tables.
 *
 * Transition tuplestores are built now, rather than when events are pulled
 * off of the queue because AFTER ROW triggers are allowed to select from the
 * transition tables for the statement.
 *
 * This contains special support to queue the update events for the case where
 * a partitioned table undergoing a cross-partition update may have foreign
 * keys pointing into it.  Normally, a partitioned table's row triggers are
 * not fired because the leaf partition(s) which are modified as a result of
 * the operation on the partitioned table contain the same triggers which are
 * fired instead. But that general scheme can cause problematic behavior with
 * foreign key triggers during cross-partition updates, which are implemented
 * as DELETE on the source partition followed by INSERT into the destination
 * partition.  Specifically, firing DELETE triggers would lead to the wrong
 * foreign key action to be enforced considering that the original command is
 * UPDATE; in this case, this function is called with relinfo as the
 * partitioned table, and src_partinfo and dst_partinfo referring to the
 * source and target leaf partitions, respectively.
 *
 * is_crosspart_update is true either when a DELETE event is fired on the
 * source partition (which is to be ignored) or an UPDATE event is fired on
 * the root partitioned table.
 */
export function AfterTriggerSaveEvent(estate: EState, relinfo: ResultRelInfo, src_partinfo: ResultRelInfo, dst_partinfo: ResultRelInfo, event: number, row_trigger: boolean, oldslot: TupleTableSlot, newslot: TupleTableSlot, recheckIndexes: List, modifiedCols: Bitmapset, transition_capture: TransitionCaptureState, is_crosspart_update: boolean): void {
  const rel: RelationData = relinfo.ri_RelationDesc;
  const trigdesc: TriggerDesc = relinfo.ri_TrigDesc;
  const relkind: number = rel.rd_rel.relkind;
  let tgtype_event: number = 0;
  let tgtype_level: number = 0;
  let i: number = 0;
  let fdw_tuplestore: Tuplestorestate = null;
  // Check state.  We use a normal test not Assert because it is possible to
  // reach here in the wrong state given misconfigured RI triggers, in
  // particular deferring a cascade action trigger.
  if (afterTriggers.query_depth < 0) {
    throw elog(21, $c, 6209, 'AfterTriggerSaveEvent')("AfterTriggerSaveEvent() called outside of query");
  }
  // Be sure we have enough space to record events at this query depth.
  if (afterTriggers.query_depth >= afterTriggers.maxquerydepth) {
    AfterTriggerEnlargeQueryState();
  }
  // If the directly named relation has any triggers with transition tables,
  // then we need to capture transition tuples.
  if (row_trigger && transition_capture !== null) {
    const original_insert_tuple: TupleTableSlot = transition_capture.tcs_original_insert_tuple;
    // Capture the old tuple in the appropriate transition table based on
    // the event.
    if (!(oldslot === null || (oldslot.tts_flags & 2) !== 0)) {
      let old_tuplestore: Tuplestorestate = null;
      old_tuplestore = GetAfterTriggersTransitionTable(event, oldslot, null, transition_capture);
      TransitionTableAddTuple(estate, event, transition_capture, relinfo, oldslot, null, old_tuplestore);
    }
    // Capture the new tuple in the appropriate transition table based on
    // the event.
    if (!(newslot === null || (newslot.tts_flags & 2) !== 0)) {
      let new_tuplestore: Tuplestorestate = null;
      new_tuplestore = GetAfterTriggersTransitionTable(event, null, newslot, transition_capture);
      TransitionTableAddTuple(estate, event, transition_capture, relinfo, newslot, original_insert_tuple, new_tuplestore);
    }
    // If transition tables are the only reason we're here, return. As
    // mentioned above, we can also be here during update tuple routing in
    // presence of transition tables, in which case this function is
    // called separately for OLD and NEW, so we expect exactly one of them
    // to be NULL.
    if (trigdesc === null || event === TRIGGER_EVENT_DELETE && !trigdesc.trig_delete_after_row || event === TRIGGER_EVENT_INSERT && !trigdesc.trig_insert_after_row || event === TRIGGER_EVENT_UPDATE && !trigdesc.trig_update_after_row || event === TRIGGER_EVENT_UPDATE && (+(oldslot === null || (oldslot.tts_flags & 2) !== 0) ^ +(newslot === null || (newslot.tts_flags & 2) !== 0)) !== 0) {
      return;
    }
  }
  // We normally don't see partitioned tables here for row level triggers
  // except in the special case of a cross-partition update.  In that case,
  // nodeModifyTable.c:ExecCrossPartitionUpdateForeignKey() calls here to
  // queue an update event on the root target partitioned table, also
  // passing the source and destination partitions and their tuples.
  const new_event = AfterTriggerEventData.alloc();
  // Validate the event code and collect the associated tuple CTIDs.
  //
  // The event code will be used both as a bitmask and an array offset, so
  // validation is important to make sure we don't walk off the edge of our
  // arrays.
  //
  // Also, if we're considering statement-level triggers, check whether we
  // already queued a set of them for this event, and cancel the prior set
  // if so.  This preserves the behavior that statement-level triggers fire
  // just once per statement and fire after row-level triggers.
  switch (event) {
    case TRIGGER_EVENT_INSERT:
      tgtype_event = TRIGGER_TYPE_INSERT;
      if (row_trigger) {
        ItemPointerCopy(newslot.tts_tid, new_event.ate_ctid1);
        ItemPointerSetInvalid(new_event.ate_ctid2);
      } else {
        ItemPointerSetInvalid(new_event.ate_ctid1);
        ItemPointerSetInvalid(new_event.ate_ctid2);
        cancel_prior_stmt_triggers(rel.rd_id, CMD_INSERT, event);
      }
      break;
    case TRIGGER_EVENT_DELETE:
      tgtype_event = TRIGGER_TYPE_DELETE;
      if (row_trigger) {
        ItemPointerCopy(oldslot.tts_tid, new_event.ate_ctid1);
        ItemPointerSetInvalid(new_event.ate_ctid2);
      } else {
        ItemPointerSetInvalid(new_event.ate_ctid1);
        ItemPointerSetInvalid(new_event.ate_ctid2);
        cancel_prior_stmt_triggers(rel.rd_id, CMD_DELETE, event);
      }
      break;
    case TRIGGER_EVENT_UPDATE:
      tgtype_event = TRIGGER_TYPE_UPDATE;
      if (row_trigger) {
        ItemPointerCopy(oldslot.tts_tid, new_event.ate_ctid1);
        ItemPointerCopy(newslot.tts_tid, new_event.ate_ctid2);
        // Also remember the OIDs of partitions to fetch these tuples
        // out of later in AfterTriggerExecute().
        if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
          new_event.ate_src_part = src_partinfo.ri_RelationDesc.rd_id;
          new_event.ate_dst_part = dst_partinfo.ri_RelationDesc.rd_id;
        }
      } else {
        ItemPointerSetInvalid(new_event.ate_ctid1);
        ItemPointerSetInvalid(new_event.ate_ctid2);
        cancel_prior_stmt_triggers(rel.rd_id, CMD_UPDATE, event);
      }
      break;
    case TRIGGER_EVENT_TRUNCATE:
      tgtype_event = TRIGGER_TYPE_TRUNCATE;
      ItemPointerSetInvalid(new_event.ate_ctid1);
      ItemPointerSetInvalid(new_event.ate_ctid2);
      break;
    default:
      throw elog(21, $c, 6375, 'AfterTriggerSaveEvent')("invalid after-trigger event code: %d", event);
      tgtype_event = 0; // keep compiler quiet
      break;
  }
  // Determine flags
  if (!(relkind === RELKIND_FOREIGN_TABLE && row_trigger)) {
    if (row_trigger && event === TRIGGER_EVENT_UPDATE) {
      if (relkind === RELKIND_PARTITIONED_TABLE) {
        new_event.ate_flags = AFTER_TRIGGER_CP_UPDATE;
      } else {
        new_event.ate_flags = AFTER_TRIGGER_2CTID;
      }
    } else {
      new_event.ate_flags = AFTER_TRIGGER_1CTID;
    }
  }
  // else, we'll initialize ate_flags for each trigger
  tgtype_level = row_trigger ? TRIGGER_TYPE_ROW : TRIGGER_TYPE_STATEMENT;
  // Must convert/copy the source and destination partition tuples into the
  // root partitioned table's format/slot, because the processing in the
  // loop below expects both oldslot and newslot tuples to be in that form.
  if (row_trigger && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    let rootslot: TupleTableSlot = null;
    let map: TupleConversionMap = null;
    rootslot = ExecGetTriggerOldSlot(estate, relinfo);
    map = ExecGetChildToRootMap(src_partinfo);
    if (map) {
      oldslot = execute_attr_map_slot(map.attrMap, oldslot, rootslot);
    } else {
      oldslot = ExecCopySlot(rootslot, oldslot);
    }
    rootslot = ExecGetTriggerNewSlot(estate, relinfo);
    map = ExecGetChildToRootMap(dst_partinfo);
    if (map) {
      newslot = execute_attr_map_slot(map.attrMap, newslot, rootslot);
    } else {
      newslot = ExecCopySlot(rootslot, newslot);
    }
  }
  const new_shared = AfterTriggerSharedData.alloc();
  for (i = 0; i < trigdesc.numtriggers; i++) {
    const trigger: Trigger = Trigger.at(trigdesc.triggers, i);
    if (!((trigger.tgtype & (67 | tgtype_event)) === (tgtype_level | 0 | tgtype_event))) {
      continue;
    }
    if (!TriggerEnabled(estate, relinfo, trigger, event >>> 0, modifiedCols, oldslot, newslot)) {
      continue;
    }
    if (relkind === RELKIND_FOREIGN_TABLE && row_trigger) {
      if (fdw_tuplestore === null) {
        fdw_tuplestore = GetCurrentFDWTuplestore();
        new_event.ate_flags = AFTER_TRIGGER_FDW_FETCH;
      } else {
        // subsequent event for the same tuple
        new_event.ate_flags = AFTER_TRIGGER_FDW_REUSE;
      }
    }
    // If the trigger is a foreign key enforcement trigger, there are
    // certain cases where we can skip queueing the event because we can
    // tell by inspection that the FK constraint will still pass. There
    // are also some cases during cross-partition updates of a partitioned
    // table where queuing the event can be skipped.
    if ((event & 0x3) === 0x2 || (event & 0x3) === 0x1) {
      switch (RI_FKey_trigger_type(trigger.tgfoid)) {
        case RI_TRIGGER_PK:
          // For cross-partitioned updates of partitioned PK table,
          // skip the event fired by the component delete on the
          // source leaf partition unless the constraint originates
          // in the partition itself (!tgisclone), because the
          // update event that will be fired on the root
          // (partitioned) target table will be used to perform the
          // necessary foreign key enforcement action.
          if (is_crosspart_update && (event & 0x3) === 0x1 && trigger.tgisclone) {
            continue;
          }
          // Update or delete on trigger's PK table
          if (!RI_FKey_pk_upd_check_required(trigger, rel, oldslot, newslot)) {
            // skip queuing this event
            continue;
          }
          break;
        case RI_TRIGGER_FK:
          // Update on trigger's FK table.  We can skip the update
          // event fired on a partitioned table during a
          // cross-partition of that table, because the insert event
          // that is fired on the destination leaf partition would
          // suffice to perform the necessary foreign key check.
          // Moreover, RI_FKey_fk_upd_check_required() expects to be
          // passed a tuple that contains system attributes, most of
          // which are not present in the virtual slot belonging to
          // a partitioned table.
          if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE || !RI_FKey_fk_upd_check_required(trigger, rel, oldslot, newslot)) {
            // skip queuing this event
            continue;
          }
          break;
        case RI_TRIGGER_NONE:
          // Not an FK trigger.  No need to queue the update event
          // fired during a cross-partitioned update of a
          // partitioned table, because the same row trigger must be
          // present in the leaf partition(s) that are affected as
          // part of this update and the events fired on them are
          // queued instead.
          if (row_trigger && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
            continue;
          }
          break;
      }
    }
    // If the trigger is a deferred unique constraint check trigger, only
    // queue it if the unique constraint was potentially violated, which
    // we know from index insertion time.
    if (trigger.tgfoid === F_UNIQUE_KEY_RECHECK) {
      if (!list_member_oid(recheckIndexes, trigger.tgconstrindid)) {
        continue;
      }
      // Uniqueness definitely not violated
    }
    // Fill in event structure and add it to the current query's queue.
    // Note we set ats_table to NULL whenever this trigger doesn't use
    // transition tables, to improve sharability of the shared event data.
    new_shared.ats_event = (event & TRIGGER_EVENT_OPMASK | (row_trigger ? TRIGGER_EVENT_ROW : 0) | (trigger.tgdeferrable ? AFTER_TRIGGER_DEFERRABLE : 0) | (trigger.tginitdeferred ? AFTER_TRIGGER_INITDEFERRED : 0)) >>> 0;
    new_shared.ats_tgoid = trigger.tgoid;
    new_shared.ats_relid = rel.rd_id;
    new_shared.ats_rolid = GetUserId();
    new_shared.ats_firing_id = 0;
    if ((trigger.tgoldtable !== null || trigger.tgnewtable !== null) && transition_capture !== null) {
      switch (event) {
        case TRIGGER_EVENT_INSERT:
          new_shared.ats_table = transition_capture.tcs_insert_private;
          break;
        case TRIGGER_EVENT_UPDATE:
          new_shared.ats_table = transition_capture.tcs_update_private;
          break;
        case TRIGGER_EVENT_DELETE:
          new_shared.ats_table = transition_capture.tcs_delete_private;
          break;
        default:
          // Must be TRUNCATE, see switch above
          new_shared.ats_table = null;
          break;
      }
    } else {
      new_shared.ats_table = null;
    }
    new_shared.ats_modifiedcols = modifiedCols;
    afterTriggerAddEvent(AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth), new_event, new_shared);
  }
  // Finally, spool any foreign tuple(s).  The tuplestore squashes them to
  // minimal tuples, so this loses any system columns.  The executor lost
  // those columns before us, for an unrelated reason, so this is fine.
  if (fdw_tuplestore) {
    if (oldslot !== null) {
      tuplestore_puttupleslot(fdw_tuplestore, oldslot);
    }
    if (newslot !== null) {
      tuplestore_puttupleslot(fdw_tuplestore, newslot);
    }
  }
}

/**
 * Detect whether we already queued BEFORE STATEMENT triggers for the given
 * relation + operation, and set the flag so the next call will report "true".
 */
export function before_stmt_triggers_fired(relid: Oid, cmdType: CmdType): boolean {
  let result: boolean = false;
  let table: AfterTriggersTableData = null;
  // Check state, like AfterTriggerSaveEvent.
  if (afterTriggers.query_depth < 0) {
    throw elog(21, $c, 6606, 'before_stmt_triggers_fired')("before_stmt_triggers_fired() called outside of query");
  }
  // Be sure we have enough space to record events at this query depth.
  if (afterTriggers.query_depth >= afterTriggers.maxquerydepth) {
    AfterTriggerEnlargeQueryState();
  }
  // We keep this state in the AfterTriggersTableData that also holds
  // transition tables for the relation + operation.  In this way, if we are
  // forced to make a new set of transition tables because more tuples get
  // entered after we've already fired triggers, we will allow a new set of
  // statement triggers to get queued.
  table = GetAfterTriggersTableData(relid, cmdType);
  result = table.before_trig_done;
  table.before_trig_done = true;
  return result;
}

/**
 * If we previously queued a set of AFTER STATEMENT triggers for the given
 * relation + operation, and they've not been fired yet, cancel them.  The
 * caller will queue a fresh set that's after any row-level triggers that may
 * have been queued by the current sub-statement, preserving (as much as
 * possible) the property that AFTER ROW triggers fire before AFTER STATEMENT
 * triggers, and that the latter only fire once.  This deals with the
 * situation where several FK enforcement triggers sequentially queue triggers
 * for the same table into the same trigger query level.  We can't fully
 * prevent odd behavior though: if there are AFTER ROW triggers taking
 * transition tables, we don't want to change the transition tables once the
 * first such trigger has seen them.  In such a case, any additional events
 * will result in creating new transition tables and allowing new firings of
 * statement triggers.
 *
 * This also saves the current event list location so that a later invocation
 * of this function can cheaply find the triggers we're about to queue and
 * cancel them.
 */
export function cancel_prior_stmt_triggers(relid: Oid, cmdType: CmdType, tgevent: number): void {
  let table: AfterTriggersTableData = null;
  let qs: AfterTriggersQueryData = null;
  done: {
    qs = AfterTriggersQueryData.at(afterTriggers.query_stack, afterTriggers.query_depth);
    // We keep this state in the AfterTriggersTableData that also holds
    // transition tables for the relation + operation.  In this way, if we are
    // forced to make a new set of transition tables because more tuples get
    // entered after we've already fired triggers, we will allow a new set of
    // statement triggers to get queued without canceling the old ones.
    table = GetAfterTriggersTableData(relid, cmdType);
    if (table.after_trig_done) {
      // We want to start scanning from the tail location that existed just
      // before we inserted any statement triggers.  But the events list
      // might've been entirely empty then, in which case scan from the
      // current head.
      let event: AfterTriggerEventData = null;
      let chunk: AfterTriggerEventChunk = null;
      if (table.after_trig_events.tail) {
        chunk = table.after_trig_events.tail;
        event = AfterTriggerEventData.of(table.after_trig_events.tailfree);
      } else {
        chunk = qs.head;
        event = null;
      }
      for (; chunk !== null; chunk = chunk.next) {
        if (event === null) {
          event = AfterTriggerEventData.from(rawOf(chunk), 32);
        }
        for (; event.$o < chunk.freeptr.$o; event = AfterTriggerEventData.from(event, (event.ate_flags & 0x38000000) === 0x8000000 ? AfterTriggerEventData.$size : (event.ate_flags & 0x38000000) === 0x30000000 ? AfterTriggerEventDataNoOids.$size : (event.ate_flags & 0x38000000) === 0x10000000 ? AfterTriggerEventDataOneCtid.$size : AfterTriggerEventDataZeroCtids.$size)) {
          const evtshared: AfterTriggerSharedData = AfterTriggerSharedData.from(event, event.ate_flags & 0x7ffffff);
          // Exit loop when we reach events that aren't AS triggers for
          // the target relation.
          if (evtshared.ats_relid !== relid) {
            break done;
          }
          if ((evtshared.ats_event & TRIGGER_EVENT_OPMASK) !== tgevent >>> 0) {
            break done;
          }
          if (!((evtshared.ats_event & 0x4) === 0)) {
            break done;
          }
          if (!((evtshared.ats_event & 0x18) === 0x0)) {
            break done;
          }
          // OK, mark it DONE
          event.ate_flags = (event.ate_flags & 3221225471) >>> 0;
          event.ate_flags = (event.ate_flags | AFTER_TRIGGER_DONE) >>> 0;
        }
        // signal we must reinitialize event ptr for next chunk
        event = null;
      }
    }
  }
  // In any case, save current insertion point for next time
  table.after_trig_done = true;
  assignAs(AfterTriggerEventList, table.after_trig_events, qs);
}

/** GUC assign_hook for session_replication_role */
export function assign_session_replication_role(newval: number, extra: any): void {
  // Must flush the plan cache when changing replication role; but don't
  // flush unnecessarily.
  if (SessionReplicationRole !== newval) {
    ResetPlanCache();
  }
}

/** SQL function pg_trigger_depth() */
export function pg_trigger_depth(fcinfo: FunctionCallInfoBaseData): Datum {
  return Int32GetDatum(MyTriggerDepth);
}

/**
 * Check whether a trigger modified a virtual generated column and replace the
 * value with null if so.
 *
 * We need to check this so that we don't end up storing a non-null value in a
 * virtual generated column.
 *
 * We don't need to check for stored generated columns, since those will be
 * overwritten later anyway.
 */
export function check_modified_virtual_generated(tupdesc: TupleDescData, tuple: HeapTupleData): HeapTupleData {
  if (!(tupdesc.constr !== null && tupdesc.constr.has_generated_virtual)) {
    return tuple;
  }
  for (let i: number = 0; i < tupdesc.natts; i++) {
    if (TupleDescAttr(tupdesc, i).attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      if (!heap_attisnull(tuple, i + 1, tupdesc)) {
        const replCol = [i + 1];
        const replValue: Datum[] = [0];
        const replIsnull = [true];
        tuple = heap_modify_tuple_by_cols(tuple, tupdesc, 1, replCol, replValue, replIsnull);
      }
    }
  }
  return tuple;
}
