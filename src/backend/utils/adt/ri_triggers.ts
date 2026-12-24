// ri_triggers.c
//
// Generic trigger procedures for referential integrity constraint
// checks.
//
// Note about memory management: the private hashtables kept here live
// across query and transaction boundaries, in fact they live as long as
// the backend does.  This works because the hashtable structures
// themselves are allocated by dynahash.c in its permanent DynaHashCxt,
// and the SPI plans they point to are saved using SPI_keepplan().
// There is not currently any provision for throwing away a no-longer-needed
// plan --- consider improving this someday.
//
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
//
// src/backend/utils/adt/ri_triggers.c
import { heap_deform_tuple } from '../../access/common/heaptuple.ts';
import { ScanKeyEntryInitialize } from '../../access/common/scankey.ts';
import { index_beginscan, index_close, index_endscan, index_getnext_slot, index_open, index_rescan } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { table_slot_create } from '../../access/table/tableam.ts';
import { CommandCounterIncrement, XactIsoLevel, XactReadOnly } from '../../access/transam/xact.ts';
import { aclcheck_error, has_bypassrls_privilege, object_aclcheck, object_ownercheck, pg_attribute_aclcheck, pg_class_aclcheck } from '../../catalog/aclchk.ts';
import { BuildIndexInfo, FormIndexDatum } from '../../catalog/index.ts';
import { isTempNamespace } from '../../catalog/namespace.ts';
import { RunFunctionExecuteHook, object_access_hook } from '../../catalog/objectaccess.ts';
import { DeconstructFkConstraintRow, FindFKPeriodOpers } from '../../catalog/pg_constraint.ts';
import { ExecCheckPermissions } from '../../executor/execMain.ts';
import { ExecDropSingleTupleTableSlot, ExecStoreVirtualTuple, MakeSingleTupleTableSlot, TTSOpsVirtual } from '../../executor/execTuples.ts';
import { SPI_connect, SPI_execute_snapshot, SPI_finish, SPI_freeplan, SPI_keepplan, SPI_plan_is_valid, SPI_prepare, SPI_processed, SPI_result, SPI_result_code_string, SPI_tuptable } from '../../executor/spi.ts';
import { bms_add_member } from '../../nodes/bitmapset.ts';
import { lappend, list_delete_nth_cell, list_make1_impl } from '../../nodes/list.ts';
import { IsBinaryCoercible, find_coercion_pathway } from '../../parser/parse_coerce.ts';
import { attnumAttName, attnumCollationId, attnumTypeId } from '../../parser/parse_relation.ts';
import { PreventCommandIfReadOnly } from '../../tcop/utility.ts';
import { datum_image_eq } from './datum.ts';
import { format_type_be } from './format_type.ts';
import { generate_operator_clause, pg_get_partconstrdef_string } from './ruleutils.ts';
import { CacheRegisterSyscacheCallback } from '../cache/inval.ts';
import { getTypeOutputInfo, get_func_name, get_index_column_opclass, get_namespace_name, get_op_opfamily_properties, get_op_opfamily_strategy, get_opcode, get_rel_relkind, op_input_types } from '../cache/lsyscache.ts';
import { errtableconstraint } from '../cache/relcache.ts';
import { GetSysCacheHashValue, ReleaseSysCache, SearchSysCache1 } from '../cache/syscache.ts';
import { errcode, errdetail, errhint, errmsg } from '../error/elog.ts';
import { FunctionCall2Coll, FunctionCall3Coll, OidOutputFunctionCall, fmgr_info_cxt } from '../fmgr/fmgr.ts';
import { maintenance_work_mem } from '../init/globals.ts';
import { GetUserId, GetUserIdAndSecContext, SetUserIdAndSecContext } from '../init/miscinit.ts';
import { AtEOXact_GUC, NewGUCNestLevel, set_config_option } from '../misc/guc.ts';
import { InjectionPointRun } from '../misc/injection_point.ts';
import { check_enable_rls } from '../misc/rls.ts';
import { TopMemoryContext } from '../mmgr/mcxt.ts';
import { GetLatestSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, RegisterSnapshot, SnapshotSelfData, UnregisterSnapshot } from '../time/snapmgr.ts';
import { appendBinaryStringInfo, appendStringInfo, appendStringInfoChar, appendStringInfoString, initStringInfo } from '../../../common/stringinfo.ts';
import { GETSTRUCT } from '../../../include/access/htup_details.inline.ts';
import { ForwardScanDirection } from '../../../include/access/sdir.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber } from '../../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { SO_NONE, TM_Deleted, TM_FailureData, TM_Invisible, TM_Ok, TM_SelfModified, TM_Updated, TUPLE_LOCK_FLAG_FIND_LAST_VERSION, TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS } from '../../../include/access/tableam.ts';
import { table_tuple_lock, table_tuple_satisfies_snapshot } from '../../../include/access/tableam.inline.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { NameData } from '../../../include/c.ts';
import { BTREE_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { RELKIND_PARTITIONED_TABLE, RelationRelationId } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_collation } from '../../../include/catalog/pg_collation.ts';
import { FormData_pg_constraint } from '../../../include/catalog/pg_constraint.ts';
import { CONSTRAINT_FOREIGN } from '../../../include/catalog/pg_constraint_d.ts';
import { NamespaceRelationId } from '../../../include/catalog/pg_namespace_d.ts';
import { ProcedureRelationId } from '../../../include/catalog/pg_proc_d.ts';
import { ANYMULTIRANGEOID } from '../../../include/catalog/pg_type_d.ts';
import { AMOPOPID, CASTSOURCETARGET, COLLOID, CONSTROID } from '../../../include/catalog/syscache_ids.ts';
import { RI_TRIGGER_FK, RI_TRIGGER_NONE, RI_TRIGGER_PK } from '../../../include/commands/trigger.ts';
import { SPI_OK_DELETE, SPI_OK_FINISH, SPI_OK_SELECT, SPI_OK_UPDATE } from '../../../include/executor/spi.ts';
import { slot_attisnull, slot_getattr, slot_is_current_xact_tuple } from '../../../include/executor/tuptable.inline.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { dclist_head, dlist_mutable_iter, dlist_node } from '../../../include/lib/ilist.ts';
import { dclist_count, dclist_delete_from, dclist_push_tail } from '../../../include/lib/ilist.inline.ts';
import { StringInfoData } from '../../../include/lib/stringinfo.ts';
import { SECURITY_LOCAL_USERID_CHANGE, SECURITY_NOFORCE_RLS } from '../../../include/miscadmin.ts';
import { LockTupleKeyShare, LockWaitBlock } from '../../../include/nodes/lockoptions.ts';
import { T_List, T_RTEPermissionInfo, T_RangeTblEntry, T_TriggerData } from '../../../include/nodes/nodes.ts';
import { ACL_EXECUTE, ACL_SELECT, ACL_SELECT_FOR_UPDATE, ACL_USAGE, FKCONSTR_MATCH_FULL, FKCONSTR_MATCH_PARTIAL, FKCONSTR_MATCH_SIMPLE, OBJECT_FUNCTION, OBJECT_SCHEMA, RTEPermissionInfo, RTE_RELATION, RangeTblEntry } from '../../../include/nodes/parsenodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_length, list_make_ptr_cell } from '../../../include/nodes/pg_list.inline.ts';
import { COERCION_IMPLICIT } from '../../../include/nodes/primnodes.ts';
import { COERCION_PATH_FUNC, COERCION_PATH_RELABELTYPE } from '../../../include/parser/parse_coerce.ts';
import { InvalidOid } from '../../../include/postgres_ext.ts';
import { AccessShareLock, NoLock, RowExclusiveLock, RowShareLock } from '../../../include/storage/lockdefs.ts';
import { ACLCHECK_OK } from '../../../include/utils/acl.ts';
import { F_RI_FKEY_CASCADE_DEL, F_RI_FKEY_CASCADE_UPD, F_RI_FKEY_CHECK_INS, F_RI_FKEY_CHECK_UPD, F_RI_FKEY_NOACTION_DEL, F_RI_FKEY_NOACTION_UPD, F_RI_FKEY_RESTRICT_DEL, F_RI_FKEY_RESTRICT_UPD, F_RI_FKEY_SETDEFAULT_DEL, F_RI_FKEY_SETDEFAULT_UPD, F_RI_FKEY_SETNULL_DEL, F_RI_FKEY_SETNULL_UPD } from '../../../include/utils/fmgroids.ts';
import { GUC_ACTION_SAVE, PGC_S_SESSION, PGC_USERSET } from '../../../include/utils/guc.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { RLS_ENABLED } from '../../../include/utils/rls.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, allocArray, bare, containerOf, elemAt, fieldBox, firstOf, makeNode, memOf, memcpy, memset, newArray, newBytes, numbers, offOf, owned, ptrTo, reallocArr, samePtr, scalarBox, setArr, sizeof, subArr, toInt16, toInt8, typed, zeroArr } from '../../../runtime/c.ts';
import { BoolGetDatum, DatumGetBool, Int32GetDatum, ObjectIdGetDatum } from '../../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../../runtime/error.ts';
import { hash_create, hash_search } from '../../../runtime/hash.ts';
import { strcpy, strlen } from '../../../runtime/libc.ts';
import { pfree } from '../../../runtime/memory.ts';
import { pg_snprintf, pg_sprintf } from '../../../runtime/printf.ts';
import { giveSlot, takeSlot } from '../../../runtime/slots.ts';
import { testing } from '../../../runtime/testing.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { HeapTupleData } from '../../../include/access/htup.ts';
import type { IndexScanDescData } from '../../../include/access/relscan.ts';
import type { TM_Result } from '../../../include/access/tableam.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { RegProcedure } from '../../../include/c.ts';
import type { FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import type { SysCacheIdentifier } from '../../../include/catalog/syscache_ids.ts';
import type { TriggerData } from '../../../include/commands/trigger.ts';
import type { _SPI_plan } from '../../../include/executor/spi_priv.ts';
import type { TupleTableSlot } from '../../../include/executor/tuptable.ts';
import type { FunctionCallInfoBaseData } from '../../../include/fmgr.ts';
import type { IndexInfo } from '../../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { AclMode } from '../../../include/nodes/parsenodes.ts';
import type { ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { CoercionPathType } from '../../../include/parser/parse_coerce.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { AclResult } from '../../../include/utils/acl.ts';
import type { RelationData } from '../../../include/utils/rel.ts';
import type { Trigger } from '../../../include/utils/reltrigger.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';
import type { HTAB } from '../../../runtime/hash.ts';

export const RI_KEYS_ALL_NULL = 0;
export const RI_KEYS_SOME_NULL = 1;
export const RI_KEYS_NONE_NULL = 2;
export const RI_PLAN_CHECK_LOOKUPPK = 1;
export const RI_TRIGTYPE_INSERT = 1;
export const RI_TRIGTYPE_UPDATE = 2;
export const RI_PLAN_CHECK_LOOKUPPK_FROM_PK = 2;
export const RI_TRIGTYPE_DELETE = 3;
export const RI_PLAN_NO_ACTION = 5;
export const RI_PLAN_RESTRICT = 6;
export const RI_PLAN_CASCADE_ONDELETE = 3;
export const RI_PLAN_CASCADE_ONUPDATE = 4;
export const RI_PLAN_SETNULL_ONUPDATE = 8;
export const RI_PLAN_SETDEFAULT_ONUPDATE = 10;
export const RI_PLAN_SETNULL_ONDELETE = 7;
export const RI_PLAN_SETDEFAULT_ONDELETE = 9;
export const RI_PLAN_LAST_ON_PK = 2;
export const RI_INIT_CONSTRAINTHASHSIZE = 64;
export const RI_INIT_QUERYHASHSIZE = 256;

/** Eligibility checks that require the referenced table and index to be open. */

export const RI_FASTPATH_UNKNOWN: number = 0;
export const RI_FASTPATH_USABLE: number = 1;
export const RI_FASTPATH_UNUSABLE: number = 2;

export type RI_FastPathState = number;

/**
 * RI_ConstraintInfo
 *
 * Information extracted from an FK pg_constraint entry.  This is cached in
 * ri_constraint_cache.
 *
 * Note that pf/pp/ff_eq_oprs may hold the overlaps operator instead of equals
 * for the PERIOD part of a temporal foreign key.
 */
export class RI_ConstraintInfo extends Struct {
  /** OID of pg_constraint entry (hash key) */
  constraint_id: Oid = 0;
  /** successfully initialized? */
  valid: boolean = false;
  constraint_root_id: Oid = 0;
  /** hash value of constraint_id */
  oidHashValue: number = 0;
  /** hash value of constraint_root_id */
  rootHashValue: number = 0;
  /** name of the FK constraint */
  conname: NameData = NameData.alloc();
  /** referenced relation */
  pk_relid: Oid = 0;
  /** referencing relation */
  fk_relid: Oid = 0;
  /** foreign key's ON UPDATE action */
  confupdtype: number = 0;
  /** foreign key's ON DELETE action */
  confdeltype: number = 0;
  ndelsetcols$v: number = 0;
  ndelsetcols$p: Arr<number> = null;
  get ndelsetcols(): number { const p = this.ndelsetcols$p; return p === null ? this.ndelsetcols$v : p[0]; }
  set ndelsetcols(v: number) { const p = this.ndelsetcols$p; if (p === null) this.ndelsetcols$v = v; else p[0] = v; }
  get ndelsetcols$(): Arr<number> { return (this.ndelsetcols$p ??= fieldBox(this.ndelsetcols$v, "i32")); }
  confdelsetcols: Arr<number> = new Int16Array(32);
  /** foreign key's match type */
  confmatchtype: number = 0;
  /** if the foreign key uses PERIOD */
  hasperiod: boolean = false;
  /** number of key columns */
  nkeys$v: number = 0;
  nkeys$p: Arr<number> = null;
  get nkeys(): number { const p = this.nkeys$p; return p === null ? this.nkeys$v : p[0]; }
  set nkeys(v: number) { const p = this.nkeys$p; if (p === null) this.nkeys$v = v; else p[0] = v; }
  get nkeys$(): Arr<number> { return (this.nkeys$p ??= fieldBox(this.nkeys$v, "i32")); }
  /** attnums of referenced cols */
  pk_attnums: Arr<number> = new Int16Array(32);
  /** attnums of referencing cols */
  fk_attnums: Arr<number> = new Int16Array(32);
  /** equality operators (PK = FK) */
  pf_eq_oprs: Arr<Oid> = numbers(Uint32Array, 32);
  /** equality operators (PK = PK) */
  pp_eq_oprs: Arr<Oid> = numbers(Uint32Array, 32);
  /** equality operators (FK = FK) */
  ff_eq_oprs: Arr<Oid> = numbers(Uint32Array, 32);
  period_contained_by_oper$v: Oid = 0;
  period_contained_by_oper$p: Arr<Oid> = null;
  get period_contained_by_oper(): Oid { const p = this.period_contained_by_oper$p; return p === null ? this.period_contained_by_oper$v : p[0]; }
  set period_contained_by_oper(v: Oid) { const p = this.period_contained_by_oper$p; if (p === null) this.period_contained_by_oper$v = v; else p[0] = v; }
  get period_contained_by_oper$(): Arr<Oid> { return (this.period_contained_by_oper$p ??= fieldBox(this.period_contained_by_oper$v, "u32")); }
  /** fkattr <@ range_agg(pkattr) */
  agged_period_contained_by_oper$v: Oid = 0;
  agged_period_contained_by_oper$p: Arr<Oid> = null;
  get agged_period_contained_by_oper(): Oid { const p = this.agged_period_contained_by_oper$p; return p === null ? this.agged_period_contained_by_oper$v : p[0]; }
  set agged_period_contained_by_oper(v: Oid) { const p = this.agged_period_contained_by_oper$p; if (p === null) this.agged_period_contained_by_oper$v = v; else p[0] = v; }
  get agged_period_contained_by_oper$(): Arr<Oid> { return (this.agged_period_contained_by_oper$p ??= fieldBox(this.agged_period_contained_by_oper$v, "u32")); }
  period_intersect_oper$v: Oid = 0;
  period_intersect_oper$p: Arr<Oid> = null;
  get period_intersect_oper(): Oid { const p = this.period_intersect_oper$p; return p === null ? this.period_intersect_oper$v : p[0]; }
  set period_intersect_oper(v: Oid) { const p = this.period_intersect_oper$p; if (p === null) this.period_intersect_oper$v = v; else p[0] = v; }
  get period_intersect_oper$(): Arr<Oid> { return (this.period_intersect_oper$p ??= fieldBox(this.period_intersect_oper$v, "u32")); }
  /** Link in list of valid entries */
  valid_link: dlist_node = owned(new dlist_node(), this);
  conindid: Oid = 0;
  pk_is_partitioned: boolean = false;
  /** populated lazily under lock */
  fastpath_state: number = 0;
  fpmeta: FastPathMeta = null;
  $copy(s: any): void { this.constraint_id = s.constraint_id; this.valid = s.valid; this.constraint_root_id = s.constraint_root_id; this.oidHashValue = s.oidHashValue; this.rootHashValue = s.rootHashValue; this.conname.$set(s.conname); this.pk_relid = s.pk_relid; this.fk_relid = s.fk_relid; this.confupdtype = s.confupdtype; this.confdeltype = s.confdeltype; this.ndelsetcols = s.ndelsetcols; setArr(this.confdelsetcols, s.confdelsetcols, 32); this.confmatchtype = s.confmatchtype; this.hasperiod = s.hasperiod; this.nkeys = s.nkeys; setArr(this.pk_attnums, s.pk_attnums, 32); setArr(this.fk_attnums, s.fk_attnums, 32); setArr(this.pf_eq_oprs, s.pf_eq_oprs, 32); setArr(this.pp_eq_oprs, s.pp_eq_oprs, 32); setArr(this.ff_eq_oprs, s.ff_eq_oprs, 32); this.period_contained_by_oper = s.period_contained_by_oper; this.agged_period_contained_by_oper = s.agged_period_contained_by_oper; this.period_intersect_oper = s.period_intersect_oper; this.valid_link.$set(s.valid_link); this.conindid = s.conindid; this.pk_is_partitioned = s.pk_is_partitioned; this.fastpath_state = s.fastpath_state; this.fpmeta = s.fpmeta; }
  $clear(): void { this.constraint_id = 0; this.valid = false; this.constraint_root_id = 0; this.oidHashValue = 0; this.rootHashValue = 0; memset(this.conname, 0, NameData.$size); this.pk_relid = 0; this.fk_relid = 0; this.confupdtype = 0; this.confdeltype = 0; this.ndelsetcols = 0; zeroArr(this.confdelsetcols, "i16", 32, null); this.confmatchtype = 0; this.hasperiod = false; this.nkeys = 0; zeroArr(this.pk_attnums, "i16", 32, null); zeroArr(this.fk_attnums, "i16", 32, null); zeroArr(this.pf_eq_oprs, "u32", 32, null); zeroArr(this.pp_eq_oprs, "u32", 32, null); zeroArr(this.ff_eq_oprs, "u32", 32, null); this.period_contained_by_oper = 0; this.agged_period_contained_by_oper = 0; this.period_intersect_oper = 0; this.valid_link.$zero(); this.conindid = 0; this.pk_is_partitioned = false; this.fastpath_state = 0; this.fpmeta = null; }
  static at(p: RI_ConstraintInfo, i: number): RI_ConstraintInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 736;
  static $layout: Layout = [["constraint_id", 0, "u32", 0], ["valid", 4, "bool", 0], ["constraint_root_id", 8, "u32", 0], ["oidHashValue", 12, "u32", 0], ["rootHashValue", 16, "u32", 0], ["conname", 20, "mem", 0, () => NameData], ["pk_relid", 84, "u32", 0], ["fk_relid", 88, "u32", 0], ["confupdtype", 92, "i8", 0], ["confdeltype", 93, "i8", 0], ["ndelsetcols", 96, "i32", 0], ["confdelsetcols", 100, "i16[]", 32], ["confmatchtype", 164, "i8", 0], ["hasperiod", 165, "bool", 0], ["nkeys", 168, "i32", 0], ["pk_attnums", 172, "i16[]", 32], ["fk_attnums", 236, "i16[]", 32], ["pf_eq_oprs", 300, "u32[]", 32], ["pp_eq_oprs", 428, "u32[]", 32], ["ff_eq_oprs", 556, "u32[]", 32], ["period_contained_by_oper", 684, "u32", 0], ["agged_period_contained_by_oper", 688, "u32", 0], ["period_intersect_oper", 692, "u32", 0], ["valid_link", 696, "obj", 0, () => dlist_node], ["conindid", 712, "u32", 0], ["pk_is_partitioned", 716, "bool", 0], ["fastpath_state", 720, "e32", 0], ["fpmeta", 728, "ptr", 0]];
}

/** Fast-path metadata for RI checks on foreign key referencing tables */
export class FastPathMeta extends Struct {
  regops: Arr<RegProcedure> = numbers(Uint32Array, 32);
  subtypes: Arr<Oid> = numbers(Uint32Array, 32);
  strats: Arr<number> = numbers(Int32Array, 32);
  /** index column positions */
  index_attnos: Arr<AttrNumber> = new Int16Array(32);
  next_dead: FastPathMeta = null;
  $copy(s: any): void { setArr(this.regops, s.regops, 32); setArr(this.subtypes, s.subtypes, 32); setArr(this.strats, s.strats, 32); setArr(this.index_attnos, s.index_attnos, 32); this.next_dead = s.next_dead; }
  $clear(): void { zeroArr(this.regops, "u32", 32, null); zeroArr(this.subtypes, "u32", 32, null); zeroArr(this.strats, "i32", 32, null); zeroArr(this.index_attnos, "i16", 32, null); this.next_dead = null; }
  static at(p: FastPathMeta, i: number): FastPathMeta { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 456;
  static $layout: Layout = [["regops", 0, "u32[]", 32], ["subtypes", 128, "u32[]", 32], ["strats", 256, "i32[]", 32], ["index_attnos", 384, "i16[]", 32], ["next_dead", 448, "ptr", 0]];
}

/**
 * RI_QueryKey
 *
 * The key identifying a prepared SPI plan in our query hashtable
 */
export class RI_QueryKey extends Struct {
  /** OID of pg_constraint entry */
  constr_id: Oid = 0;
  /** query type ID, see RI_PLAN_XXX above */
  constr_queryno: number = 0;
  $copy(s: any): void { this.constr_id = s.constr_id; this.constr_queryno = s.constr_queryno; }
  $clear(): void { this.constr_id = 0; this.constr_queryno = 0; }
  static at(p: RI_QueryKey, i: number): RI_QueryKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["constr_id", 0, "u32", 0], ["constr_queryno", 4, "i32", 0]];
}

/** RI_QueryHashEntry */
export class RI_QueryHashEntry extends bare(RI_QueryKey) {
  plan: _SPI_plan = null;
  constructor() { super(); this.constr_id = 0; this.constr_queryno = 0; }
  $copy(s: any): void { super.$copy(s); this.plan = s.plan; }
  $clear(): void { super.$clear(); this.plan = null; }
  static at(p: RI_QueryHashEntry, i: number): RI_QueryHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["plan", 8, "ptr", 0]];
}

/**
 * RI_CompareKey
 *
 * The key identifying an entry showing how to compare two values
 */
export class RI_CompareKey extends Struct {
  /** the equality operator to apply */
  eq_opr: Oid = 0;
  /** the data type to apply it to */
  typeid: Oid = 0;
  $copy(s: any): void { this.eq_opr = s.eq_opr; this.typeid = s.typeid; }
  $clear(): void { this.eq_opr = 0; this.typeid = 0; }
  static at(p: RI_CompareKey, i: number): RI_CompareKey { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["eq_opr", 0, "u32", 0], ["typeid", 4, "u32", 0]];
}

/** RI_CompareHashEntry */
export class RI_CompareHashEntry extends bare(RI_CompareKey) {
  /** successfully initialized? */
  valid: boolean = false;
  /** call info for equality fn */
  eq_opr_finfo: FmgrInfo = new FmgrInfo();
  /** in case we must coerce input */
  cast_func_finfo: FmgrInfo = new FmgrInfo();
  constructor() { super(); this.eq_opr = 0; this.typeid = 0; }
  $copy(s: any): void { super.$copy(s); this.valid = s.valid; this.eq_opr_finfo.$set(s.eq_opr_finfo); this.cast_func_finfo.$set(s.cast_func_finfo); }
  $clear(): void { super.$clear(); this.valid = false; this.eq_opr_finfo.$zero(); this.cast_func_finfo.$zero(); }
  static at(p: RI_CompareHashEntry, i: number): RI_CompareHashEntry { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 112;
  static $layout: Layout = [["valid", 8, "bool", 0], ["eq_opr_finfo", 16, "obj", 0, () => FmgrInfo], ["cast_func_finfo", 64, "obj", 0, () => FmgrInfo]];
}

/** For error reports. */
const $c = 'ri_triggers.c';

// FastPathMeta objects detached from their cache entry by invalidation, but
// possibly still referenced by an RI check further up the stack.  Released
// by AtEOXact_RI(), where no such reference can exist.  See
// InvalidateConstraintCacheCallBack().
export let ri_fpmeta_dead_list: FastPathMeta = null;
export function set_ri_fpmeta_dead_list(v: FastPathMeta): FastPathMeta { return (ri_fpmeta_dead_list = v); }

// Local definitions
// RI query type codes
// these queries are executed against the PK (referenced) table:
// these queries are executed against the FK (referencing) table:
// For RESTRICT, the same plan can be used for both ON DELETE and ON UPDATE triggers.
// Eligibility checks that require the referenced table and index to be open.
// RI_ConstraintInfo
//
// Information extracted from an FK pg_constraint entry.  This is cached in
// ri_constraint_cache.
//
// Note that pf/pp/ff_eq_oprs may hold the overlaps operator instead of equals
// for the PERIOD part of a temporal foreign key.
// OID of pg_constraint entry (hash key)
// successfully initialized?
// OID of topmost ancestor constraint;
// same as constraint_id if not inherited
// hash value of constraint_id
// hash value of constraint_root_id
// name of the FK constraint
// referenced relation
// referencing relation
// foreign key's ON UPDATE action
// foreign key's ON DELETE action
// number of columns referenced in ON DELETE
// SET clause
// attnums of cols to set on
// delete
// foreign key's match type
// if the foreign key uses PERIOD
// number of key columns
// attnums of referenced cols
// attnums of referencing cols
// equality operators (PK = FK)
// equality operators (PK = PK)
// equality operators (FK = FK)
// anyrange <@ anyrange (or
// multiranges)
// fkattr <@ range_agg(pkattr)
// anyrange * anyrange (or
// multiranges)
// Link in list of valid entries
// populated lazily under lock
// Fast-path metadata for RI checks on foreign key referencing tables
// index column positions
// Link in ri_fpmeta_dead_list while awaiting deferred release
// RI_QueryKey
//
// The key identifying a prepared SPI plan in our query hashtable
// OID of pg_constraint entry
// query type ID, see RI_PLAN_XXX above
// RI_QueryHashEntry
// RI_CompareKey
//
// The key identifying an entry showing how to compare two values
// the equality operator to apply
// the data type to apply it to
// RI_CompareHashEntry
// successfully initialized?
// call info for equality fn
// in case we must coerce input
// Local data
export let ri_constraint_cache: HTAB = null;
export function set_ri_constraint_cache(v: HTAB): HTAB { return (ri_constraint_cache = v); }

export let ri_query_cache: HTAB = null;
export function set_ri_query_cache(v: HTAB): HTAB { return (ri_query_cache = v); }

export let ri_compare_cache: HTAB = null;
export function set_ri_compare_cache(v: HTAB): HTAB { return (ri_compare_cache = v); }

export const ri_constraint_cache_valid_list: dclist_head = new dclist_head();

// Stack of the plans being executed by ri_PerformCheck() calls currently
// running, i.e. RI queries whose SPI_execute_snapshot() has not returned.
// Innermost of those appears last in the array.  A plan that
// ri_FetchPreparedPlan() finds invalid cannot be freed while it is on this
// stack.  It instead goes on ri_plan_dead_list and is freed by
// ri_FreeDeadPlans() once it is no longer on the stack, which is checked
// whenever a check finishes normally, or by AtEOXact_RI() at the latest.
// Both live in TopMemoryContext.
//
// ri_PerformCheck() pops its plan whether the query returns or an error
// is thrown, by restoring the depth it saw at push time, so the stack is
// exact at all times.  A plan on the stack is never freed until the stack
// is cut back past it, so no entry can dangle.
export let ri_executing_plans: Arr<_SPI_plan> = null;
export function set_ri_executing_plans(v: Arr<_SPI_plan>): Arr<_SPI_plan> { return (ri_executing_plans = v); }

export let ri_executing_depth: number = 0;
export function set_ri_executing_depth(v: number): number { return (ri_executing_depth = v); }

export let ri_executing_maxdepth: number = 0;
export function set_ri_executing_maxdepth(v: number): number { return (ri_executing_maxdepth = v); }

export let ri_plan_dead_list: List = null;
export function set_ri_plan_dead_list(v: List): List { return (ri_plan_dead_list = v); }

// Local function prototypes

/**
 * RI_FKey_check -
 *
 * Check foreign key existence (combined for INSERT and UPDATE).
 */
export function RI_FKey_check(trigdata: TriggerData): Datum {
  let riinfo: RI_ConstraintInfo = null;
  let fk_rel: RelationData = null;
  let pk_rel: RelationData = null;
  let newslot: TupleTableSlot = null;
  let qplan: _SPI_plan = null;
  riinfo = ri_FetchConstraintInfo(trigdata.tg_trigger, trigdata.tg_relation, false);
  if ((trigdata.tg_event & 0x3) === 0x2) {
    newslot = trigdata.tg_newslot;
  } else {
    newslot = trigdata.tg_trigslot;
  }
  // We should not even consider checking the row if it is no longer valid,
  // since it was either deleted (so the deferred check should be skipped)
  // or updated (in which case only the latest version of the row should be
  // checked).  Test its liveness according to SnapshotSelf.  We need pin
  // and lock on the buffer to call HeapTupleSatisfiesVisibility.  Caller
  // should be holding pin, but not lock.
  if (!table_tuple_satisfies_snapshot(trigdata.tg_relation, newslot, SnapshotSelfData)) {
    return 0;
  }
  fk_rel = trigdata.tg_relation;
  switch (ri_NullCheck(fk_rel.rd_att, newslot, riinfo, false)) {
    case RI_KEYS_ALL_NULL:
      // No further check needed - an all-NULL key passes every type of
      // foreign key constraint.
      return 0;
    case RI_KEYS_SOME_NULL:
      // This is the only case that differs between the three kinds of
      // MATCH.
      switch (riinfo.confmatchtype) {
        case FKCONSTR_MATCH_FULL:
          // Not allowed - MATCH FULL says either all or none of the
          // attributes can be NULLs
          throw ereport(21, $c, 397, 'RI_FKey_check')(errcode(50352322), errmsg("insert or update on table \"%s\" violates foreign key constraint \"%s\"", fk_rel.rd_rel.relname.data, riinfo.conname.data), errdetail("MATCH FULL does not allow mixing of null and nonnull key values."), errtableconstraint(fk_rel, riinfo.conname.data));
          return 0;
        case FKCONSTR_MATCH_SIMPLE:
          // MATCH SIMPLE - if ANY column is null, the key passes
          // the constraint.
          return 0;
      }
    case RI_KEYS_NONE_NULL:
      // Have a full qualified key - continue below for all three kinds
      // of MATCH.
      break;
  }
  // Fast path: probe the PK unique index directly, bypassing SPI.
  //
  // For non-partitioned, non-temporal FKs, we can skip the SPI machinery
  // (plan cache, executor setup, etc.) and do a direct index scan + tuple
  // lock.  This is semantically equivalent to the SPI path below but avoids
  // the per-row executor overhead.
  //
  // ri_FastPathCheck() reports the violation itself if no matching PK row
  // is found.  It returns false if the checks made after opening the
  // relations, on the index and on whether the FK values need a coercion to
  // reach the equality operator's input type, require a SPI fallback.
  if (ri_fastpath_is_applicable(riinfo) && ri_FastPathCheck(riinfo, fk_rel, newslot)) {
    return 0;
  }
  SPI_connect();
  // pk_rel is opened in RowShareLock mode since that's what our eventual
  // SELECT FOR KEY SHARE will get on it.
  pk_rel = table_open(riinfo.pk_relid, RowShareLock);
  const qkey = new RI_QueryKey();
  // Fetch or prepare a saved plan for the real check
  ri_BuildQueryKey(qkey, riinfo, RI_PLAN_CHECK_LOOKUPPK);
  if ((qplan = ri_FetchPreparedPlan(qkey)) === null) {
    let querysep: Ptr = null;
    let pk_only: Ptr = null;
    const querybuf = new StringInfoData();
    // The query string built is
    // SELECT 1 FROM [ONLY] <pktable> x WHERE pkatt1 = $1 [AND ...]
    //      FOR KEY SHARE OF x
    // The type id's for the $ parameters are those of the
    // corresponding FK attributes.
    //
    // But for temporal FKs we need to make sure
    // the FK's range is completely covered.
    // So we use this query instead:
    //  SELECT 1
    // FROM  (
    //   SELECT pkperiodatt AS r
    //   FROM   [ONLY] pktable x
    //   WHERE  pkatt1 = $1 [AND ...]
    //   AND    pkperiodatt && $n
    //   FOR KEY SHARE OF x
    // ) x1
    //  HAVING $n <@ range_agg(x1.r)
    // Note if FOR KEY SHARE ever allows GROUP BY and HAVING
    // we can make this a bit simpler.
    initStringInfo(querybuf);
    pk_only = pk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
    const pkrelname = newBytes(262);
    quoteRelationName(pkrelname, pk_rel);
    const attname = newBytes(131);
    if (riinfo.hasperiod) {
      quoteOneName(attname, attnumAttName(pk_rel, riinfo.pk_attnums[riinfo.nkeys - 1]).data);
      appendStringInfo(querybuf, "SELECT 1 FROM (SELECT %s AS r FROM %s%s x", attname, pk_only, pkrelname);
    } else {
      appendStringInfo(querybuf, "SELECT 1 FROM %s%s x", pk_only, pkrelname);
    }
    querysep = $("WHERE");
    const queryoids = numbers(Uint32Array, 32);
    const paramname = newBytes(16);
    for (let i: number = 0; i < riinfo.nkeys; i++) {
      const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
      const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
      quoteOneName(attname, attnumAttName(pk_rel, riinfo.pk_attnums[i]).data);
      pg_sprintf(paramname, "$%d", i + 1);
      ri_GenerateQual(querybuf, querysep, attname, pk_type, riinfo.pf_eq_oprs[i], paramname, fk_type);
      querysep = $("AND");
      queryoids[i] = fk_type;
    }
    appendStringInfoString(querybuf, $(" FOR KEY SHARE OF x"));
    if (riinfo.hasperiod) {
      const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[riinfo.nkeys - 1]);
      appendStringInfoString(querybuf, $(") x1 HAVING "));
      pg_sprintf(paramname, "$%d", riinfo.nkeys);
      ri_GenerateQual(querybuf, $(""), paramname, fk_type, riinfo.agged_period_contained_by_oper, $("pg_catalog.range_agg"), ANYMULTIRANGEOID);
      appendStringInfoString(querybuf, $("(x1.r)"));
    }
    // Prepare and save the plan
    qplan = ri_PlanCheck(querybuf.data, riinfo.nkeys, queryoids, qkey, fk_rel, pk_rel);
  }
  // Now check that foreign key exists in PK table
  //
  // XXX detectNewRows must be true when a partitioned table is on the
  // referenced side.  The reason is that our snapshot must be fresh in
  // order for the hack in find_inheritance_children() to work.
  ri_PerformCheck(riinfo, qkey, qplan, fk_rel, pk_rel, null, newslot, false, pk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE, SPI_OK_SELECT);
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 566, 'RI_FKey_check')("SPI_finish failed");
  }
  table_close(pk_rel, RowShareLock);
  return 0;
}

/**
 * RI_FKey_check_ins -
 *
 * Check foreign key existence at insert event on FK table.
 */
export function RI_FKey_check_ins(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_check_ins"), RI_TRIGTYPE_INSERT);
  // Share code with UPDATE case.
  return RI_FKey_check(fcinfo.context as any as TriggerData);
}

/**
 * RI_FKey_check_upd -
 *
 * Check foreign key existence at update event on FK table.
 */
export function RI_FKey_check_upd(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_check_upd"), RI_TRIGTYPE_UPDATE);
  // Share code with INSERT case.
  return RI_FKey_check(fcinfo.context as any as TriggerData);
}

/**
 * ri_Check_Pk_Match
 *
 * Check to see if another PK row has been created that provides the same
 * key values as the "oldslot" that's been modified or deleted in our trigger
 * event.  Returns true if a match is found in the PK table.
 *
 * We assume the caller checked that the oldslot contains no NULL key values,
 * since otherwise a match is impossible.
 */
export function ri_Check_Pk_Match(pk_rel: RelationData, fk_rel: RelationData, oldslot: TupleTableSlot, riinfo: RI_ConstraintInfo): boolean {
  let qplan: _SPI_plan = null;
  let result: boolean = false;
  // Only called for non-null rows
  SPI_connect();
  const qkey = new RI_QueryKey();
  // Fetch or prepare a saved plan for checking PK table with values coming
  // from a PK row
  ri_BuildQueryKey(qkey, riinfo, RI_PLAN_CHECK_LOOKUPPK_FROM_PK);
  if ((qplan = ri_FetchPreparedPlan(qkey)) === null) {
    let querysep: Ptr = null;
    let pk_only: Ptr = null;
    const querybuf = new StringInfoData();
    // The query string built is
    // SELECT 1 FROM [ONLY] <pktable> x WHERE pkatt1 = $1 [AND ...]
    //      FOR KEY SHARE OF x
    // The type id's for the $ parameters are those of the
    // PK attributes themselves.
    //
    // But for temporal FKs we need to make sure
    // the old PK's range is completely covered.
    // So we use this query instead:
    //  SELECT 1
    //  FROM    (
    //   SELECT pkperiodatt AS r
    //   FROM   [ONLY] pktable x
    //   WHERE  pkatt1 = $1 [AND ...]
    //   AND    pkperiodatt && $n
    //   FOR KEY SHARE OF x
    //  ) x1
    //  HAVING $n <@ range_agg(x1.r)
    // Note if FOR KEY SHARE ever allows GROUP BY and HAVING
    // we can make this a bit simpler.
    initStringInfo(querybuf);
    pk_only = pk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
    const pkrelname = newBytes(262);
    quoteRelationName(pkrelname, pk_rel);
    const attname = newBytes(131);
    if (riinfo.hasperiod) {
      quoteOneName(attname, attnumAttName(pk_rel, riinfo.pk_attnums[riinfo.nkeys - 1]).data);
      appendStringInfo(querybuf, "SELECT 1 FROM (SELECT %s AS r FROM %s%s x", attname, pk_only, pkrelname);
    } else {
      appendStringInfo(querybuf, "SELECT 1 FROM %s%s x", pk_only, pkrelname);
    }
    querysep = $("WHERE");
    const queryoids = numbers(Uint32Array, 32);
    const paramname = newBytes(16);
    for (let i: number = 0; i < riinfo.nkeys; i++) {
      const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
      quoteOneName(attname, attnumAttName(pk_rel, riinfo.pk_attnums[i]).data);
      pg_sprintf(paramname, "$%d", i + 1);
      ri_GenerateQual(querybuf, querysep, attname, pk_type, riinfo.pp_eq_oprs[i], paramname, pk_type);
      querysep = $("AND");
      queryoids[i] = pk_type;
    }
    appendStringInfoString(querybuf, $(" FOR KEY SHARE OF x"));
    if (riinfo.hasperiod) {
      const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[riinfo.nkeys - 1]);
      appendStringInfoString(querybuf, $(") x1 HAVING "));
      pg_sprintf(paramname, "$%d", riinfo.nkeys);
      ri_GenerateQual(querybuf, $(""), paramname, fk_type, riinfo.agged_period_contained_by_oper, $("pg_catalog.range_agg"), ANYMULTIRANGEOID);
      appendStringInfoString(querybuf, $("(x1.r)"));
    }
    // Prepare and save the plan
    qplan = ri_PlanCheck(querybuf.data, riinfo.nkeys, queryoids, qkey, fk_rel, pk_rel);
  }
  // We have a plan now. Run it.
  result = ri_PerformCheck(riinfo, qkey, qplan, fk_rel, pk_rel, oldslot, null, false, true, SPI_OK_SELECT);
  // treat like update
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 731, 'ri_Check_Pk_Match')("SPI_finish failed");
  }
  return result;
}

/**
 * RI_FKey_noaction_del -
 *
 * Give an error and roll back the current transaction if the
 * delete has resulted in a violation of the given referential
 * integrity constraint.
 */
export function RI_FKey_noaction_del(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_noaction_del"), RI_TRIGTYPE_DELETE);
  // Share code with RESTRICT/UPDATE cases.
  return ri_restrict(fcinfo.context as any as TriggerData, true);
}

/**
 * RI_FKey_restrict_del -
 *
 * Restrict delete from PK table to rows unreferenced by foreign key.
 *
 * The SQL standard intends that this referential action occur exactly when
 * the delete is performed, rather than after.  This appears to be
 * the only difference between "NO ACTION" and "RESTRICT".  In Postgres
 * we still implement this as an AFTER trigger, but it's non-deferrable.
 */
export function RI_FKey_restrict_del(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_restrict_del"), RI_TRIGTYPE_DELETE);
  // Share code with NO ACTION/UPDATE cases.
  return ri_restrict(fcinfo.context as any as TriggerData, false);
}

/**
 * RI_FKey_noaction_upd -
 *
 * Give an error and roll back the current transaction if the
 * update has resulted in a violation of the given referential
 * integrity constraint.
 */
export function RI_FKey_noaction_upd(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_noaction_upd"), RI_TRIGTYPE_UPDATE);
  // Share code with RESTRICT/DELETE cases.
  return ri_restrict(fcinfo.context as any as TriggerData, true);
}

/**
 * RI_FKey_restrict_upd -
 *
 * Restrict update of PK to rows unreferenced by foreign key.
 *
 * The SQL standard intends that this referential action occur exactly when
 * the update is performed, rather than after.  This appears to be
 * the only difference between "NO ACTION" and "RESTRICT".  In Postgres
 * we still implement this as an AFTER trigger, but it's non-deferrable.
 */
export function RI_FKey_restrict_upd(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_restrict_upd"), RI_TRIGTYPE_UPDATE);
  // Share code with NO ACTION/DELETE cases.
  return ri_restrict(fcinfo.context as any as TriggerData, false);
}

/**
 * ri_restrict -
 *
 * Common code for ON DELETE RESTRICT, ON DELETE NO ACTION,
 * ON UPDATE RESTRICT, and ON UPDATE NO ACTION.
 */
export function ri_restrict(trigdata: TriggerData, is_no_action: boolean): Datum {
  let riinfo: RI_ConstraintInfo = null;
  let fk_rel: RelationData = null;
  let pk_rel: RelationData = null;
  let oldslot: TupleTableSlot = null;
  let qplan: _SPI_plan = null;
  riinfo = ri_FetchConstraintInfo(trigdata.tg_trigger, trigdata.tg_relation, true);
  // Get the relation descriptors of the FK and PK tables and the old tuple.
  //
  // fk_rel is opened in RowShareLock mode since that's what our eventual
  // SELECT FOR KEY SHARE will get on it.
  fk_rel = table_open(riinfo.fk_relid, RowShareLock);
  pk_rel = trigdata.tg_relation;
  oldslot = trigdata.tg_trigslot;
  // If another PK row now exists providing the old key values, we should
  // not do anything.  However, this check should only be made in the NO
  // ACTION case; in RESTRICT cases we don't wish to allow another row to be
  // substituted.
  //
  // If the foreign key has PERIOD, we incorporate looking for replacement
  // rows in the main SQL query below, so we needn't do it here.
  if (is_no_action && !riinfo.hasperiod && ri_Check_Pk_Match(pk_rel, fk_rel, oldslot, riinfo)) {
    table_close(fk_rel, RowShareLock);
    return 0;
  }
  SPI_connect();
  const qkey = new RI_QueryKey();
  // Fetch or prepare a saved plan for the restrict lookup (it's the same
  // query for delete and update cases)
  ri_BuildQueryKey(qkey, riinfo, is_no_action ? RI_PLAN_NO_ACTION : RI_PLAN_RESTRICT);
  if ((qplan = ri_FetchPreparedPlan(qkey)) === null) {
    let querysep: Ptr = null;
    let fk_only: Ptr = null;
    const querybuf = new StringInfoData();
    // The query string built is
    // SELECT 1 FROM [ONLY] <fktable> x WHERE $1 = fkatt1 [AND ...]
    //      FOR KEY SHARE OF x
    // The type id's for the $ parameters are those of the
    // corresponding PK attributes.
    initStringInfo(querybuf);
    fk_only = fk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
    const fkrelname = newBytes(262);
    quoteRelationName(fkrelname, fk_rel);
    appendStringInfo(querybuf, "SELECT 1 FROM %s%s x", fk_only, fkrelname);
    querysep = $("WHERE");
    const queryoids = numbers(Uint32Array, 32);
    const paramname = newBytes(16);
    const attname = newBytes(131);
    for (let i: number = 0; i < riinfo.nkeys; i++) {
      const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
      const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
      quoteOneName(attname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
      pg_sprintf(paramname, "$%d", i + 1);
      ri_GenerateQual(querybuf, querysep, paramname, pk_type, riinfo.pf_eq_oprs[i], attname, fk_type);
      querysep = $("AND");
      queryoids[i] = pk_type;
    }
    // For temporal foreign keys, a reference could still be valid if the
    // referenced range didn't change too much.  Also if a referencing
    // range extends past the current PK row, we don't want to check that
    // part: some other PK row should fulfill it.  We only want to check
    // the part matching the PK record we've changed.  Therefore to find
    // invalid records we do this:
    //
    // SELECT 1 FROM [ONLY] <fktable> x WHERE $1 = x.fkatt1 [AND ...]
    // -- begin temporal
    // AND $n && x.fkperiod
    // AND NOT coalesce((x.fkperiod * $n) <@
    //  (SELECT range_agg(r)
    //   FROM (SELECT y.pkperiod r
    //         FROM [ONLY] <pktable> y
    //         WHERE $1 = y.pkatt1 [AND ...] AND $n && y.pkperiod
    //         FOR KEY SHARE OF y) y2), false)
    // -- end temporal
    // FOR KEY SHARE OF x
    //
    // We need the coalesce in case the first subquery returns no rows.
    // We need the second subquery because FOR KEY SHARE doesn't support
    // aggregate queries.
    if (riinfo.hasperiod && is_no_action) {
      const pk_period_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[riinfo.nkeys - 1]);
      const fk_period_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[riinfo.nkeys - 1]);
      const pk_only: Ptr = pk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
      quoteOneName(attname, attnumAttName(fk_rel, riinfo.fk_attnums[riinfo.nkeys - 1]).data);
      pg_sprintf(paramname, "$%d", riinfo.nkeys);
      appendStringInfoString(querybuf, $(" AND NOT coalesce("));
      const intersectbuf = new StringInfoData();
      // Intersect the fk with the old pk range
      initStringInfo(intersectbuf);
      appendStringInfoChar(intersectbuf, 40 /* '(' */);
      ri_GenerateQual(intersectbuf, $(""), attname, fk_period_type, riinfo.period_intersect_oper, paramname, pk_period_type);
      appendStringInfoChar(intersectbuf, 41 /* ')' */);
      const replacementsbuf = new StringInfoData();
      // Find the remaining history
      initStringInfo(replacementsbuf);
      appendStringInfoString(replacementsbuf, $("(SELECT pg_catalog.range_agg(r) FROM "));
      const periodattname = newBytes(131);
      quoteOneName(periodattname, attnumAttName(pk_rel, riinfo.pk_attnums[riinfo.nkeys - 1]).data);
      const pkrelname = newBytes(262);
      quoteRelationName(pkrelname, pk_rel);
      appendStringInfo(replacementsbuf, "(SELECT y.%s r FROM %s%s y", periodattname, pk_only, pkrelname);
      // Restrict pk rows to what matches
      querysep = $("WHERE");
      for (let i: number = 0; i < riinfo.nkeys; i++) {
        const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
        quoteOneName(attname, attnumAttName(pk_rel, riinfo.pk_attnums[i]).data);
        pg_sprintf(paramname, "$%d", i + 1);
        ri_GenerateQual(replacementsbuf, querysep, paramname, pk_type, riinfo.pp_eq_oprs[i], attname, pk_type);
        querysep = $("AND");
        queryoids[i] = pk_type;
      }
      appendStringInfoString(replacementsbuf, $(" FOR KEY SHARE OF y) y2)"));
      ri_GenerateQual(querybuf, $(""), intersectbuf.data, fk_period_type, riinfo.agged_period_contained_by_oper, replacementsbuf.data, ANYMULTIRANGEOID);
      // end of coalesce:
      appendStringInfoString(querybuf, $(", false)"));
    }
    appendStringInfoString(querybuf, $(" FOR KEY SHARE OF x"));
    // Prepare and save the plan
    qplan = ri_PlanCheck(querybuf.data, riinfo.nkeys, queryoids, qkey, fk_rel, pk_rel);
  }
  // We have a plan now. Run it to check for existing references.
  ri_PerformCheck(riinfo, qkey, qplan, fk_rel, pk_rel, oldslot, null, !is_no_action, true, SPI_OK_SELECT);
  // must detect new rows
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 1007, 'ri_restrict')("SPI_finish failed");
  }
  table_close(fk_rel, RowShareLock);
  return 0;
}

/**
 * RI_FKey_cascade_del -
 *
 * Cascaded delete foreign key references at delete event on PK table.
 */
export function RI_FKey_cascade_del(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  let riinfo: RI_ConstraintInfo = null;
  let fk_rel: RelationData = null;
  let pk_rel: RelationData = null;
  let oldslot: TupleTableSlot = null;
  let qplan: _SPI_plan = null;
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_cascade_del"), RI_TRIGTYPE_DELETE);
  riinfo = ri_FetchConstraintInfo(trigdata.tg_trigger, trigdata.tg_relation, true);
  // Get the relation descriptors of the FK and PK tables and the old tuple.
  //
  // fk_rel is opened in RowExclusiveLock mode since that's what our
  // eventual DELETE will get on it.
  fk_rel = table_open(riinfo.fk_relid, RowExclusiveLock);
  pk_rel = trigdata.tg_relation;
  oldslot = trigdata.tg_trigslot;
  SPI_connect();
  const qkey = new RI_QueryKey();
  // Fetch or prepare a saved plan for the cascaded delete
  ri_BuildQueryKey(qkey, riinfo, RI_PLAN_CASCADE_ONDELETE);
  if ((qplan = ri_FetchPreparedPlan(qkey)) === null) {
    let querysep: Ptr = null;
    let fk_only: Ptr = null;
    const querybuf = new StringInfoData();
    // The query string built is
    // DELETE FROM [ONLY] <fktable> WHERE $1 = fkatt1 [AND ...]
    // The type id's for the $ parameters are those of the
    // corresponding PK attributes.
    initStringInfo(querybuf);
    fk_only = fk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
    const fkrelname = newBytes(262);
    quoteRelationName(fkrelname, fk_rel);
    appendStringInfo(querybuf, "DELETE FROM %s%s", fk_only, fkrelname);
    querysep = $("WHERE");
    const queryoids = numbers(Uint32Array, 32);
    const paramname = newBytes(16);
    const attname = newBytes(131);
    for (let i: number = 0; i < riinfo.nkeys; i++) {
      const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
      const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
      quoteOneName(attname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
      pg_sprintf(paramname, "$%d", i + 1);
      ri_GenerateQual(querybuf, querysep, paramname, pk_type, riinfo.pf_eq_oprs[i], attname, fk_type);
      querysep = $("AND");
      queryoids[i] = pk_type;
    }
    // Prepare and save the plan
    qplan = ri_PlanCheck(querybuf.data, riinfo.nkeys, queryoids, qkey, fk_rel, pk_rel);
  }
  // We have a plan now. Build up the arguments from the key values in the
  // deleted PK tuple and delete the referencing rows
  ri_PerformCheck(riinfo, qkey, qplan, fk_rel, pk_rel, oldslot, null, false, true, SPI_OK_DELETE);
  // must detect new rows
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 1109, 'RI_FKey_cascade_del')("SPI_finish failed");
  }
  table_close(fk_rel, RowExclusiveLock);
  return 0;
}

/**
 * RI_FKey_cascade_upd -
 *
 * Cascaded update foreign key references at update event on PK table.
 */
export function RI_FKey_cascade_upd(fcinfo: FunctionCallInfoBaseData): Datum {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  let riinfo: RI_ConstraintInfo = null;
  let fk_rel: RelationData = null;
  let pk_rel: RelationData = null;
  let newslot: TupleTableSlot = null;
  let oldslot: TupleTableSlot = null;
  let qplan: _SPI_plan = null;
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_cascade_upd"), RI_TRIGTYPE_UPDATE);
  riinfo = ri_FetchConstraintInfo(trigdata.tg_trigger, trigdata.tg_relation, true);
  // Get the relation descriptors of the FK and PK tables and the new and
  // old tuple.
  //
  // fk_rel is opened in RowExclusiveLock mode since that's what our
  // eventual UPDATE will get on it.
  fk_rel = table_open(riinfo.fk_relid, RowExclusiveLock);
  pk_rel = trigdata.tg_relation;
  newslot = trigdata.tg_newslot;
  oldslot = trigdata.tg_trigslot;
  SPI_connect();
  const qkey = new RI_QueryKey();
  // Fetch or prepare a saved plan for the cascaded update
  ri_BuildQueryKey(qkey, riinfo, RI_PLAN_CASCADE_ONUPDATE);
  if ((qplan = ri_FetchPreparedPlan(qkey)) === null) {
    let querysep: Ptr = null;
    let qualsep: Ptr = null;
    let fk_only: Ptr = null;
    const querybuf = new StringInfoData();
    // The query string built is
    // UPDATE [ONLY] <fktable> SET fkatt1 = $1 [, ...]
    //     WHERE $n = fkatt1 [AND ...]
    // The type id's for the $ parameters are those of the
    // corresponding PK attributes.  Note that we are assuming
    // there is an assignment cast from the PK to the FK type;
    // else the parser will fail.
    initStringInfo(querybuf);
    const qualbuf = new StringInfoData();
    initStringInfo(qualbuf);
    fk_only = fk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
    const fkrelname = newBytes(262);
    quoteRelationName(fkrelname, fk_rel);
    appendStringInfo(querybuf, "UPDATE %s%s SET", fk_only, fkrelname);
    querysep = $("");
    qualsep = $("WHERE");
    const queryoids = numbers(Uint32Array, 64);
    const paramname = newBytes(16);
    const attname = newBytes(131);
    {
      let i: number = 0;
      let j: number = riinfo.nkeys;
      for (; i < riinfo.nkeys; i++, j++) {
        const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
        const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
        quoteOneName(attname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
        appendStringInfo(querybuf, "%s %s = $%d", querysep, attname, i + 1);
        pg_sprintf(paramname, "$%d", j + 1);
        ri_GenerateQual(qualbuf, qualsep, paramname, pk_type, riinfo.pf_eq_oprs[i], attname, fk_type);
        querysep = $(",");
        qualsep = $("AND");
        queryoids[i] = pk_type;
        queryoids[j] = pk_type;
      }
    }
    appendBinaryStringInfo(querybuf, qualbuf.data, qualbuf.len);
    // Prepare and save the plan
    qplan = ri_PlanCheck(querybuf.data, riinfo.nkeys * 2, queryoids, qkey, fk_rel, pk_rel);
  }
  // We have a plan now. Run it to update the existing references.
  ri_PerformCheck(riinfo, qkey, qplan, fk_rel, pk_rel, oldslot, newslot, false, true, SPI_OK_UPDATE);
  // must detect new rows
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 1226, 'RI_FKey_cascade_upd')("SPI_finish failed");
  }
  table_close(fk_rel, RowExclusiveLock);
  return 0;
}

/**
 * RI_FKey_setnull_del -
 *
 * Set foreign key references to NULL values at delete event on PK table.
 */
export function RI_FKey_setnull_del(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_setnull_del"), RI_TRIGTYPE_DELETE);
  // Share code with UPDATE case
  return ri_set(fcinfo.context as any as TriggerData, true, RI_TRIGTYPE_DELETE);
}

/**
 * RI_FKey_setnull_upd -
 *
 * Set foreign key references to NULL at update event on PK table.
 */
export function RI_FKey_setnull_upd(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_setnull_upd"), RI_TRIGTYPE_UPDATE);
  // Share code with DELETE case
  return ri_set(fcinfo.context as any as TriggerData, true, RI_TRIGTYPE_UPDATE);
}

/**
 * RI_FKey_setdefault_del -
 *
 * Set foreign key references to defaults at delete event on PK table.
 */
export function RI_FKey_setdefault_del(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_setdefault_del"), RI_TRIGTYPE_DELETE);
  // Share code with UPDATE case
  return ri_set(fcinfo.context as any as TriggerData, false, RI_TRIGTYPE_DELETE);
}

/**
 * RI_FKey_setdefault_upd -
 *
 * Set foreign key references to defaults at update event on PK table.
 */
export function RI_FKey_setdefault_upd(fcinfo: FunctionCallInfoBaseData): Datum {
  // Check that this is a valid trigger call on the right time and event.
  ri_CheckTrigger(fcinfo, $("RI_FKey_setdefault_upd"), RI_TRIGTYPE_UPDATE);
  // Share code with DELETE case
  return ri_set(fcinfo.context as any as TriggerData, false, RI_TRIGTYPE_UPDATE);
}

/**
 * ri_set -
 *
 * Common code for ON DELETE SET NULL, ON DELETE SET DEFAULT, ON UPDATE SET
 * NULL, and ON UPDATE SET DEFAULT.
 */
export function ri_set(trigdata: TriggerData, is_set_null: boolean, tgkind: number): Datum {
  let riinfo: RI_ConstraintInfo = null;
  let fk_rel: RelationData = null;
  let pk_rel: RelationData = null;
  let oldslot: TupleTableSlot = null;
  let qplan: _SPI_plan = null;
  let queryno: number = 0;
  riinfo = ri_FetchConstraintInfo(trigdata.tg_trigger, trigdata.tg_relation, true);
  // Get the relation descriptors of the FK and PK tables and the old tuple.
  //
  // fk_rel is opened in RowExclusiveLock mode since that's what our
  // eventual UPDATE will get on it.
  fk_rel = table_open(riinfo.fk_relid, RowExclusiveLock);
  pk_rel = trigdata.tg_relation;
  oldslot = trigdata.tg_trigslot;
  SPI_connect();
  // Fetch or prepare a saved plan for the trigger.
  switch (tgkind) {
    case RI_TRIGTYPE_UPDATE:
      queryno = is_set_null ? RI_PLAN_SETNULL_ONUPDATE : RI_PLAN_SETDEFAULT_ONUPDATE;
      break;
    case RI_TRIGTYPE_DELETE:
      queryno = is_set_null ? RI_PLAN_SETNULL_ONDELETE : RI_PLAN_SETDEFAULT_ONDELETE;
      break;
    default:
      throw elog(21, $c, 1342, 'ri_set')("invalid tgkind passed to ri_set");
  }
  const qkey = new RI_QueryKey();
  ri_BuildQueryKey(qkey, riinfo, queryno);
  if ((qplan = ri_FetchPreparedPlan(qkey)) === null) {
    let querysep: Ptr = null;
    let qualsep: Ptr = null;
    let fk_only: Ptr = null;
    let num_cols_to_set: number = 0;
    let set_cols: Arr<number> = null;
    switch (tgkind) {
      case RI_TRIGTYPE_UPDATE:
        num_cols_to_set = riinfo.nkeys;
        set_cols = riinfo.fk_attnums;
        break;
      case RI_TRIGTYPE_DELETE:
        // If confdelsetcols are present, then we only update the
        // columns specified in that array, otherwise we update all
        // the referencing columns.
        if (riinfo.ndelsetcols !== 0) {
          num_cols_to_set = riinfo.ndelsetcols;
          set_cols = riinfo.confdelsetcols;
        } else {
          num_cols_to_set = riinfo.nkeys;
          set_cols = riinfo.fk_attnums;
        }
        break;
      default:
        throw elog(21, $c, 1385, 'ri_set')("invalid tgkind passed to ri_set");
    }
    const querybuf = new StringInfoData();
    // The query string built is
    // UPDATE [ONLY] <fktable> SET fkatt1 = {NULL|DEFAULT} [, ...]
    //     WHERE $1 = fkatt1 [AND ...]
    // The type id's for the $ parameters are those of the
    // corresponding PK attributes.
    initStringInfo(querybuf);
    fk_only = fk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
    const fkrelname = newBytes(262);
    quoteRelationName(fkrelname, fk_rel);
    appendStringInfo(querybuf, "UPDATE %s%s SET", fk_only, fkrelname);
    // Add assignment clauses
    querysep = $("");
    const attname = newBytes(131);
    for (let i: number = 0; i < num_cols_to_set; i++) {
      quoteOneName(attname, attnumAttName(fk_rel, set_cols[i]).data);
      appendStringInfo(querybuf, "%s %s = %s", querysep, attname, is_set_null ? $("NULL") : $("DEFAULT"));
      querysep = $(",");
    }
    // Add WHERE clause
    qualsep = $("WHERE");
    const queryoids = numbers(Uint32Array, 32);
    const paramname = newBytes(16);
    for (let i: number = 0; i < riinfo.nkeys; i++) {
      const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
      const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
      quoteOneName(attname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
      pg_sprintf(paramname, "$%d", i + 1);
      ri_GenerateQual(querybuf, qualsep, paramname, pk_type, riinfo.pf_eq_oprs[i], attname, fk_type);
      qualsep = $("AND");
      queryoids[i] = pk_type;
    }
    // Prepare and save the plan
    qplan = ri_PlanCheck(querybuf.data, riinfo.nkeys, queryoids, qkey, fk_rel, pk_rel);
  }
  // We have a plan now. Run it to update the existing references.
  ri_PerformCheck(riinfo, qkey, qplan, fk_rel, pk_rel, oldslot, null, false, true, SPI_OK_UPDATE);
  // must detect new rows
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 1454, 'ri_set')("SPI_finish failed");
  }
  table_close(fk_rel, RowExclusiveLock);
  if (is_set_null) {
    return 0;
  } else {
    // If we just deleted or updated the PK row whose key was equal to the
    // FK columns' default values, and a referencing row exists in the FK
    // table, we would have updated that row to the same values it already
    // had --- and RI_FKey_fk_upd_check_required would hence believe no
    // check is necessary.  So we need to do another lookup now and in
    // case a reference still exists, abort the operation.  That is
    // already implemented in the NO ACTION trigger, so just run it. (This
    // recheck is only needed in the SET DEFAULT case, since CASCADE would
    // remove such rows in case of a DELETE operation or would change the
    // FK key values in case of an UPDATE, while SET NULL is certain to
    // result in rows that satisfy the FK constraint.)
    return ri_restrict(trigdata, true);
  }
}

/**
 * RI_FKey_pk_upd_check_required -
 *
 * Check if we really need to fire the RI trigger for an update or delete to a PK
 * relation.  This is called by the AFTER trigger queue manager to see if
 * it can skip queuing an instance of an RI trigger.  Returns true if the
 * trigger must be fired, false if we can prove the constraint will still
 * be satisfied.
 *
 * newslot will be NULL if this is called for a delete.
 */
export function RI_FKey_pk_upd_check_required(trigger: Trigger, pk_rel: RelationData, oldslot: TupleTableSlot, newslot: TupleTableSlot): boolean {
  let riinfo: RI_ConstraintInfo = null;
  riinfo = ri_FetchConstraintInfo(trigger, pk_rel, true);
  // If any old key value is NULL, the row could not have been referenced by
  // an FK row, so no check is needed.
  if (ri_NullCheck(pk_rel.rd_att, oldslot, riinfo, true) !== RI_KEYS_NONE_NULL) {
    return false;
  }
  // If all old and new key values are equal, no check is needed
  if (newslot !== null && ri_KeysEqual(pk_rel, oldslot, newslot, riinfo, true)) {
    return false;
  }
  // Else we need to fire the trigger.
  return true;
}

/**
 * RI_FKey_fk_upd_check_required -
 *
 * Check if we really need to fire the RI trigger for an update to an FK
 * relation.  This is called by the AFTER trigger queue manager to see if
 * it can skip queuing an instance of an RI trigger.  Returns true if the
 * trigger must be fired, false if we can prove the constraint will still
 * be satisfied.
 */
export function RI_FKey_fk_upd_check_required(trigger: Trigger, fk_rel: RelationData, oldslot: TupleTableSlot, newslot: TupleTableSlot): boolean {
  let riinfo: RI_ConstraintInfo = null;
  let ri_nullcheck: number = 0;
  // AfterTriggerSaveEvent() handles things such that this function is never
  // called for partitioned tables.
  riinfo = ri_FetchConstraintInfo(trigger, fk_rel, false);
  ri_nullcheck = ri_NullCheck(fk_rel.rd_att, newslot, riinfo, false);
  // If all new key values are NULL, the row satisfies the constraint, so no
  // check is needed.
  if (ri_nullcheck === RI_KEYS_ALL_NULL) {
    return false;
  // If some new key values are NULL, the behavior depends on the match
  // type.
  } else if (ri_nullcheck === RI_KEYS_SOME_NULL) {
    switch (riinfo.confmatchtype) {
      case FKCONSTR_MATCH_SIMPLE:
        // If any new key value is NULL, the row must satisfy the
        // constraint, so no check is needed.
        return false;
      case FKCONSTR_MATCH_PARTIAL:
        // Don't know, must run full check.
        break;
      case FKCONSTR_MATCH_FULL:
        // If some new key values are NULL, the row fails the
        // constraint.  We must not throw error here, because the row
        // might get invalidated before the constraint is to be
        // checked, but we should queue the event to apply the check
        // later.
        return true;
    }
  }
  // Continues here for no new key values are NULL, or we couldn't decide
  // yet.
  // If the original row was inserted by our own transaction, we must fire
  // the trigger whether or not the keys are equal.  This is because our
  // UPDATE will invalidate the INSERT so that the INSERT RI trigger will
  // not do anything; so we had better do the UPDATE check.  (We could skip
  // this if we knew the INSERT trigger already fired, but there is no easy
  // way to know that.)
  if (slot_is_current_xact_tuple(oldslot)) {
    return true;
  }
  // If all old and new key values are equal, no check is needed
  if (ri_KeysEqual(fk_rel, oldslot, newslot, riinfo, false)) {
    return false;
  }
  // Else we need to fire the trigger.
  return true;
}

/**
 * RI_Initial_Check -
 *
 * Check an entire table for non-matching values using a single query.
 * This is not a trigger procedure, but is called during ALTER TABLE
 * ADD FOREIGN KEY to validate the initial table contents.
 *
 * We expect that the caller has made provision to prevent any problems
 * caused by concurrent actions. This could be either by locking rel and
 * pkrel at ShareRowExclusiveLock or higher, or by otherwise ensuring
 * that triggers implementing the checks are already active.
 * Hence, we do not need to lock individual rows for the check.
 *
 * If the check fails because the current user doesn't have permissions
 * to read both tables, return false to let our caller know that they will
 * need to do something else to check the constraint.
 */
export function RI_Initial_Check(trigger: Trigger, fk_rel: RelationData, pk_rel: RelationData): boolean {
  let riinfo: RI_ConstraintInfo = null;
  let rte: RangeTblEntry = null;
  let pk_perminfo: RTEPermissionInfo = null;
  let fk_perminfo: RTEPermissionInfo = null;
  let rtes: List = null;
  let perminfos: List = null;
  let sep: Ptr = null;
  let fk_only: Ptr = null;
  let pk_only: Ptr = null;
  let save_nestlevel: number = 0;
  let spi_result: number = 0;
  let qplan: _SPI_plan = null;
  riinfo = ri_FetchConstraintInfo(trigger, fk_rel, false);
  // Check to make sure current user has enough permissions to do the test
  // query.  (If not, caller can fall back to the trigger method, which
  // works because it changes user IDs on the fly.)
  //
  // XXX are there any other show-stopper conditions to check?
  pk_perminfo = makeNode(RTEPermissionInfo, T_RTEPermissionInfo);
  pk_perminfo.relid = pk_rel.rd_id;
  pk_perminfo.requiredPerms = 2n;
  perminfos = lappend(perminfos, pk_perminfo);
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = pk_rel.rd_id;
  rte.relkind = pk_rel.rd_rel.relkind;
  rte.rellockmode = AccessShareLock;
  rte.perminfoindex = list_length(perminfos) >>> 0;
  rtes = lappend(rtes, rte);
  fk_perminfo = makeNode(RTEPermissionInfo, T_RTEPermissionInfo);
  fk_perminfo.relid = fk_rel.rd_id;
  fk_perminfo.requiredPerms = 2n;
  perminfos = lappend(perminfos, fk_perminfo);
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = fk_rel.rd_id;
  rte.relkind = fk_rel.rd_rel.relkind;
  rte.rellockmode = AccessShareLock;
  rte.perminfoindex = list_length(perminfos) >>> 0;
  rtes = lappend(rtes, rte);
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    let attno: number = 0;
    attno = riinfo.pk_attnums[i] - FirstLowInvalidHeapAttributeNumber;
    pk_perminfo.selectedCols = bms_add_member(pk_perminfo.selectedCols, attno);
    attno = riinfo.fk_attnums[i] - FirstLowInvalidHeapAttributeNumber;
    fk_perminfo.selectedCols = bms_add_member(fk_perminfo.selectedCols, attno);
  }
  if (!ExecCheckPermissions(rtes, perminfos, false)) {
    return false;
  }
  // Also punt if RLS is enabled on either table unless this role has the
  // bypassrls right or is the table owner of the table(s) involved which
  // have RLS enabled.
  if (!has_bypassrls_privilege(GetUserId()) && (pk_rel.rd_rel.relrowsecurity && !object_ownercheck(RelationRelationId, pk_rel.rd_id, GetUserId()) || fk_rel.rd_rel.relrowsecurity && !object_ownercheck(RelationRelationId, fk_rel.rd_id, GetUserId()))) {
    return false;
  }
  const querybuf = new StringInfoData();
  // The query string built is:
  // SELECT fk.keycols FROM [ONLY] relname fk
  //  LEFT OUTER JOIN [ONLY] pkrelname pk
  //  ON (pk.pkkeycol1=fk.keycol1 [AND ...])
  //  WHERE pk.pkkeycol1 IS NULL AND
  // For MATCH SIMPLE:
  //  (fk.keycol1 IS NOT NULL [AND ...])
  // For MATCH FULL:
  //  (fk.keycol1 IS NOT NULL [OR ...])
  //
  // We attach COLLATE clauses to the operators when comparing columns
  // that have different collations.
  initStringInfo(querybuf);
  appendStringInfoString(querybuf, $("SELECT "));
  sep = $("");
  const fkattname = newBytes(134);
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    quoteOneName(fkattname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
    appendStringInfo(querybuf, "%sfk.%s", sep, fkattname);
    sep = $(", ");
  }
  const pkrelname = newBytes(262);
  quoteRelationName(pkrelname, pk_rel);
  const fkrelname = newBytes(262);
  quoteRelationName(fkrelname, fk_rel);
  fk_only = fk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
  pk_only = pk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
  appendStringInfo(querybuf, " FROM %s%s fk LEFT OUTER JOIN %s%s pk ON", fk_only, fkrelname, pk_only, pkrelname);
  const pkattname = newBytes(134);
  strcpy(pkattname, $("pk."));
  strcpy(fkattname, $("fk."));
  sep = $("(");
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
    const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
    const pk_coll: Oid = attnumCollationId(pk_rel, riinfo.pk_attnums[i]);
    const fk_coll: Oid = attnumCollationId(fk_rel, riinfo.fk_attnums[i]);
    quoteOneName(pkattname.$add(3), attnumAttName(pk_rel, riinfo.pk_attnums[i]).data);
    quoteOneName(fkattname.$add(3), attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
    ri_GenerateQual(querybuf, sep, pkattname, pk_type, riinfo.pf_eq_oprs[i], fkattname, fk_type);
    if (pk_coll !== fk_coll) {
      ri_GenerateQualCollation(querybuf, pk_coll);
    }
    sep = $("AND");
  }
  // It's sufficient to test any one pk attribute for null to detect a join
  // failure.
  quoteOneName(pkattname, attnumAttName(pk_rel, riinfo.pk_attnums[0]).data);
  appendStringInfo(querybuf, ") WHERE pk.%s IS NULL AND (", pkattname);
  sep = $("");
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    quoteOneName(fkattname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
    appendStringInfo(querybuf, "%sfk.%s IS NOT NULL", sep, fkattname);
    switch (riinfo.confmatchtype) {
      case FKCONSTR_MATCH_SIMPLE:
        sep = $(" AND ");
        break;
      case FKCONSTR_MATCH_FULL:
        sep = $(" OR ");
        break;
    }
  }
  appendStringInfoChar(querybuf, 41 /* ')' */);
  // Temporarily increase work_mem so that the check query can be executed
  // more efficiently.  It seems okay to do this because the query is simple
  // enough to not use a multiple of work_mem, and one typically would not
  // have many large foreign-key validations happening concurrently.  So
  // this seems to meet the criteria for being considered a "maintenance"
  // operation, and accordingly we use maintenance_work_mem.  However, we
  // must also set hash_mem_multiplier to 1, since it is surely not okay to
  // let that get applied to the maintenance_work_mem value.
  //
  // We use the equivalent of a function SET option to allow the setting to
  // persist for exactly the duration of the check query.  guc.c also takes
  // care of undoing the setting on error.
  save_nestlevel = NewGUCNestLevel();
  const workmembuf = newBytes(32);
  pg_snprintf(workmembuf, 32, "%d", maintenance_work_mem);
  set_config_option($("work_mem"), workmembuf, PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  set_config_option($("hash_mem_multiplier"), $("1"), PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  SPI_connect();
  // Generate the plan.  We don't need to cache it, and there are no
  // arguments to the plan.
  qplan = SPI_prepare(querybuf.data, 0, null);
  if (qplan === null) {
    throw elog(21, $c, 1825, 'RI_Initial_Check')("SPI_prepare returned %s for %s", SPI_result_code_string(SPI_result), querybuf.data);
  }
  // Run the plan.  For safety we force a current snapshot to be used. (In
  // transaction-snapshot mode, this arguably violates transaction isolation
  // rules, but we really haven't got much choice.) We don't need to
  // register the snapshot, because SPI_execute_snapshot will see to it. We
  // need at most one tuple returned, so pass limit = 1.
  spi_result = SPI_execute_snapshot(qplan, null, null, GetLatestSnapshot(), null, true, false, 1);
  // Check result
  if (spi_result !== SPI_OK_SELECT) {
    throw elog(21, $c, 1843, 'RI_Initial_Check')("SPI_execute_snapshot returned %s", SPI_result_code_string(spi_result));
  }
  // Did we find a tuple violating the constraint?
  if (SPI_processed > 0n) {
    let slot: TupleTableSlot = null;
    const tuple: HeapTupleData = SPI_tuptable.vals[0];
    const tupdesc: TupleDescData = SPI_tuptable.tupdesc;
    slot = MakeSingleTupleTableSlot(tupdesc, TTSOpsVirtual);
    heap_deform_tuple(tuple, tupdesc, slot.tts_values, slot.tts_isnull);
    ExecStoreVirtualTuple(slot);
    const fake_riinfo = new RI_ConstraintInfo();
    // The columns to look at in the result tuple are 1..N, not whatever
    // they are in the fk_rel.  Hack up riinfo so that the subroutines
    // called here will behave properly.
    //
    // In addition to this, we have to pass the correct tupdesc to
    // ri_ReportViolation, overriding its normal habit of using the pk_rel
    // or fk_rel's tupdesc.
    fake_riinfo.$set(riinfo);
    for (let i: number = 0; i < fake_riinfo.nkeys; i++) {
      fake_riinfo.fk_attnums[i] = toInt16(i + 1);
    }
    // If it's MATCH FULL, and there are any nulls in the FK keys,
    // complain about that rather than the lack of a match.  MATCH FULL
    // disallows partially-null FK rows.
    if (fake_riinfo.confmatchtype === FKCONSTR_MATCH_FULL && ri_NullCheck(tupdesc, slot, fake_riinfo, false) !== RI_KEYS_NONE_NULL) {
      throw ereport(21, $c, 1879, 'RI_Initial_Check')(errcode(50352322), errmsg("insert or update on table \"%s\" violates foreign key constraint \"%s\"", fk_rel.rd_rel.relname.data, fake_riinfo.conname.data), errdetail("MATCH FULL does not allow mixing of null and nonnull key values."), errtableconstraint(fk_rel, fake_riinfo.conname.data));
    }
    // We tell ri_ReportViolation we were doing the RI_PLAN_CHECK_LOOKUPPK
    // query, which isn't true, but will cause it to use
    // fake_riinfo.fk_attnums as we need.
    ri_ReportViolation(fake_riinfo, pk_rel, fk_rel, slot, tupdesc, RI_PLAN_CHECK_LOOKUPPK, false, false);
    ExecDropSingleTupleTableSlot(slot);
  }
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 1902, 'RI_Initial_Check')("SPI_finish failed");
  }
  // Restore work_mem and hash_mem_multiplier.
  AtEOXact_GUC(true, save_nestlevel);
  return true;
}

/**
 * RI_PartitionRemove_Check -
 *
 * Verify no referencing values exist, when a partition is detached on
 * the referenced side of a foreign key constraint.
 */
export function RI_PartitionRemove_Check(trigger: Trigger, fk_rel: RelationData, pk_rel: RelationData): void {
  let riinfo: RI_ConstraintInfo = null;
  let constraintDef: Ptr = null;
  let sep: Ptr = null;
  let fk_only: Ptr = null;
  let save_nestlevel: number = 0;
  let spi_result: number = 0;
  let qplan: _SPI_plan = null;
  let i: number = 0;
  riinfo = ri_FetchConstraintInfo(trigger, fk_rel, false);
  const querybuf = new StringInfoData();
  // We don't check permissions before displaying the error message, on the
  // assumption that the user detaching the partition must have enough
  // privileges to examine the table contents anyhow.
  // The query string built is:
  //  SELECT fk.keycols FROM [ONLY] relname fk
  //    JOIN pkrelname pk
  //    ON (pk.pkkeycol1=fk.keycol1 [AND ...])
  //    WHERE (<partition constraint>) AND
  // For MATCH SIMPLE:
  //   (fk.keycol1 IS NOT NULL [AND ...])
  // For MATCH FULL:
  //   (fk.keycol1 IS NOT NULL [OR ...])
  //
  // We attach COLLATE clauses to the operators when comparing columns
  // that have different collations.
  initStringInfo(querybuf);
  appendStringInfoString(querybuf, $("SELECT "));
  sep = $("");
  const fkattname = newBytes(134);
  for (i = 0; i < riinfo.nkeys; i++) {
    quoteOneName(fkattname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
    appendStringInfo(querybuf, "%sfk.%s", sep, fkattname);
    sep = $(", ");
  }
  const pkrelname = newBytes(262);
  quoteRelationName(pkrelname, pk_rel);
  const fkrelname = newBytes(262);
  quoteRelationName(fkrelname, fk_rel);
  fk_only = fk_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE ? $("") : $("ONLY ");
  appendStringInfo(querybuf, " FROM %s%s fk JOIN %s pk ON", fk_only, fkrelname, pkrelname);
  const pkattname = newBytes(134);
  strcpy(pkattname, $("pk."));
  strcpy(fkattname, $("fk."));
  sep = $("(");
  for (i = 0; i < riinfo.nkeys; i++) {
    const pk_type: Oid = attnumTypeId(pk_rel, riinfo.pk_attnums[i]);
    const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
    const pk_coll: Oid = attnumCollationId(pk_rel, riinfo.pk_attnums[i]);
    const fk_coll: Oid = attnumCollationId(fk_rel, riinfo.fk_attnums[i]);
    quoteOneName(pkattname.$add(3), attnumAttName(pk_rel, riinfo.pk_attnums[i]).data);
    quoteOneName(fkattname.$add(3), attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
    ri_GenerateQual(querybuf, sep, pkattname, pk_type, riinfo.pf_eq_oprs[i], fkattname, fk_type);
    if (pk_coll !== fk_coll) {
      ri_GenerateQualCollation(querybuf, pk_coll);
    }
    sep = $("AND");
  }
  // Start the WHERE clause with the partition constraint (except if this is
  // the default partition and there's no other partition, because the
  // partition constraint is the empty string in that case.)
  constraintDef = pg_get_partconstrdef_string(pk_rel.rd_id, $("pk"));
  if (constraintDef !== null && constraintDef.$m.i8[constraintDef.$o] !== 0 /* \x0 */) {
    appendStringInfo(querybuf, ") WHERE %s AND (", constraintDef);
  } else {
    appendStringInfoString(querybuf, $(") WHERE ("));
  }
  sep = $("");
  for (i = 0; i < riinfo.nkeys; i++) {
    quoteOneName(fkattname, attnumAttName(fk_rel, riinfo.fk_attnums[i]).data);
    appendStringInfo(querybuf, "%sfk.%s IS NOT NULL", sep, fkattname);
    switch (riinfo.confmatchtype) {
      case FKCONSTR_MATCH_SIMPLE:
        sep = $(" AND ");
        break;
      case FKCONSTR_MATCH_FULL:
        sep = $(" OR ");
        break;
    }
  }
  appendStringInfoChar(querybuf, 41 /* ')' */);
  // Temporarily increase work_mem so that the check query can be executed
  // more efficiently.  It seems okay to do this because the query is simple
  // enough to not use a multiple of work_mem, and one typically would not
  // have many large foreign-key validations happening concurrently.  So
  // this seems to meet the criteria for being considered a "maintenance"
  // operation, and accordingly we use maintenance_work_mem.  However, we
  // must also set hash_mem_multiplier to 1, since it is surely not okay to
  // let that get applied to the maintenance_work_mem value.
  //
  // We use the equivalent of a function SET option to allow the setting to
  // persist for exactly the duration of the check query.  guc.c also takes
  // care of undoing the setting on error.
  save_nestlevel = NewGUCNestLevel();
  const workmembuf = newBytes(32);
  pg_snprintf(workmembuf, 32, "%d", maintenance_work_mem);
  set_config_option($("work_mem"), workmembuf, PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  set_config_option($("hash_mem_multiplier"), $("1"), PGC_USERSET, PGC_S_SESSION, GUC_ACTION_SAVE, true, 0, false);
  SPI_connect();
  // Generate the plan.  We don't need to cache it, and there are no
  // arguments to the plan.
  qplan = SPI_prepare(querybuf.data, 0, null);
  if (qplan === null) {
    throw elog(21, $c, 2064, 'RI_PartitionRemove_Check')("SPI_prepare returned %s for %s", SPI_result_code_string(SPI_result), querybuf.data);
  }
  // Run the plan.  For safety we force a current snapshot to be used. (In
  // transaction-snapshot mode, this arguably violates transaction isolation
  // rules, but we really haven't got much choice.) We don't need to
  // register the snapshot, because SPI_execute_snapshot will see to it. We
  // need at most one tuple returned, so pass limit = 1.
  spi_result = SPI_execute_snapshot(qplan, null, null, GetLatestSnapshot(), null, true, false, 1);
  // Check result
  if (spi_result !== SPI_OK_SELECT) {
    throw elog(21, $c, 2082, 'RI_PartitionRemove_Check')("SPI_execute_snapshot returned %s", SPI_result_code_string(spi_result));
  }
  // Did we find a tuple that would violate the constraint?
  if (SPI_processed > 0n) {
    let slot: TupleTableSlot = null;
    const tuple: HeapTupleData = SPI_tuptable.vals[0];
    const tupdesc: TupleDescData = SPI_tuptable.tupdesc;
    slot = MakeSingleTupleTableSlot(tupdesc, TTSOpsVirtual);
    heap_deform_tuple(tuple, tupdesc, slot.tts_values, slot.tts_isnull);
    ExecStoreVirtualTuple(slot);
    const fake_riinfo = new RI_ConstraintInfo();
    // The columns to look at in the result tuple are 1..N, not whatever
    // they are in the fk_rel.  Hack up riinfo so that ri_ReportViolation
    // will behave properly.
    //
    // In addition to this, we have to pass the correct tupdesc to
    // ri_ReportViolation, overriding its normal habit of using the pk_rel
    // or fk_rel's tupdesc.
    fake_riinfo.$set(riinfo);
    for (i = 0; i < fake_riinfo.nkeys; i++) {
      fake_riinfo.pk_attnums[i] = toInt16(i + 1);
    }
    ri_ReportViolation(fake_riinfo, pk_rel, fk_rel, slot, tupdesc, 0, false, true);
  }
  if (SPI_finish() !== SPI_OK_FINISH) {
    throw elog(21, $c, 2116, 'RI_PartitionRemove_Check')("SPI_finish failed");
  }
  // Restore work_mem and hash_mem_multiplier.
  AtEOXact_GUC(true, save_nestlevel);
}

// Local functions below

/**
 * quoteOneName --- safely quote a single SQL name
 *
 * buffer must be MAX_QUOTED_NAME_LEN long (includes room for \0)
 */
export function quoteOneName(buffer_in: Ptr, name_in: Ptr): void {
  let buffer$ = memOf(buffer_in), buffer = offOf(buffer_in);
  let name$ = memOf(name_in), name = offOf(name_in);
  // Rather than trying to be smart, just always quote it.
  buffer$.i8[buffer++] = 34 /* '"' */;
  while (name$.i8[name]) {
    if (name$.i8[name] === 34 /* '"' */) {
      buffer$.i8[buffer++] = 34 /* '"' */;
    }
    buffer$.i8[buffer++] = name$.i8[name++];
  }
  buffer$.i8[buffer++] = 34 /* '"' */;
  buffer$.i8[buffer] = 0 /* \x0 */;
}

/**
 * quoteRelationName --- safely quote a fully qualified relation name
 *
 * buffer must be MAX_QUOTED_REL_NAME_LEN long (includes room for \0)
 */
export function quoteRelationName(buffer_in: Ptr, rel: RelationData): void {
  let buffer$ = memOf(buffer_in), buffer = offOf(buffer_in);
  quoteOneName(ptrTo(buffer$, buffer), get_namespace_name(rel.rd_rel.relnamespace));
  buffer += strlen(ptrTo(buffer$, buffer));
  buffer$.i8[buffer++] = 46 /* '.' */;
  quoteOneName(ptrTo(buffer$, buffer), rel.rd_rel.relname.data);
}

/**
 * ri_GenerateQual --- generate a WHERE clause equating two variables
 *
 * This basically appends " sep leftop op rightop" to buf, adding casts
 * and schema qualification as needed to ensure that the parser will select
 * the operator we specify.  leftop and rightop should be parenthesized
 * if they aren't variables or parameters.
 */
export function ri_GenerateQual(buf: StringInfoData, sep: Ptr, leftop: Ptr, leftoptype: Oid, opoid: Oid, rightop: Ptr, rightoptype: Oid): void {
  appendStringInfo(buf, " %s ", sep);
  generate_operator_clause(buf, leftop, leftoptype, opoid, rightop, rightoptype);
}

/**
 * ri_GenerateQualCollation --- add a COLLATE spec to a WHERE clause
 *
 * We only have to use this function when directly comparing the referencing
 * and referenced columns, if they are of different collations; else the
 * parser will fail to resolve the collation to use.  We don't need to use
 * this function for RI queries that compare a variable to a $n parameter.
 * Since parameter symbols always have default collation, the effect will be
 * to use the variable's collation.
 *
 * Note that we require that the collations of the referencing and the
 * referenced column have the same notion of equality: Either they have to
 * both be deterministic or else they both have to be the same.  (See also
 * ATAddForeignKeyConstraint().)
 */
export function ri_GenerateQualCollation(buf: StringInfoData, collation: Oid): void {
  let tp: HeapTupleData = null;
  let colltup: FormData_pg_collation = null;
  let collname: Ptr = null;
  // Nothing to do if it's a noncollatable data type
  if (collation === 0) {
    return;
  }
  tp = SearchSysCache1(COLLOID, ObjectIdGetDatum(collation));
  if (tp === null) {
    throw elog(21, $c, 2214, 'ri_GenerateQualCollation')("cache lookup failed for collation %u", collation);
  }
  colltup = FormData_pg_collation.of(GETSTRUCT(tp));
  collname = colltup.collname.data;
  const onename = newBytes(131);
  // We qualify the name always, for simplicity and to ensure the query is
  // not search-path-dependent.
  quoteOneName(onename, get_namespace_name(colltup.collnamespace));
  appendStringInfo(buf, " COLLATE %s", onename);
  quoteOneName(onename, collname);
  appendStringInfo(buf, ".%s", onename);
  ReleaseSysCache(tp);
}

/**
 * ri_BuildQueryKey -
 *
 * Construct a hashtable key for a prepared SPI plan of an FK constraint.
 *
 *   key: output argument, *key is filled in based on the other arguments
 *   riinfo: info derived from pg_constraint entry
 *   constr_queryno: an internal number identifying the query type
 *     (see RI_PLAN_XXX constants at head of file)
 */
export function ri_BuildQueryKey(key: RI_QueryKey, riinfo: RI_ConstraintInfo, constr_queryno: number): void {
  // Inherited constraints with a common ancestor can share ri_query_cache
  // entries for all query types except RI_PLAN_CHECK_LOOKUPPK_FROM_PK.
  // Except in that case, the query processes the other table involved in
  // the FK constraint (i.e., not the table on which the trigger has been
  // fired), and so it will be the same for all members of the inheritance
  // tree.  So we may use the root constraint's OID in the hash key, rather
  // than the constraint's own OID.  This avoids creating duplicate SPI
  // plans, saving lots of work and memory when there are many partitions
  // with similar FK constraints.
  //
  // (Note that we must still have a separate RI_ConstraintInfo for each
  // constraint, because partitions can have different column orders,
  // resulting in different pk_attnums[] or fk_attnums[] array contents.)
  //
  // We assume struct RI_QueryKey contains no padding bytes, else we'd need
  // to use memset to clear them.
  if (constr_queryno !== RI_PLAN_CHECK_LOOKUPPK_FROM_PK) {
    key.constr_id = riinfo.constraint_root_id;
  } else {
    key.constr_id = riinfo.constraint_id;
  }
  key.constr_queryno = constr_queryno;
}

/** Check that RI trigger function was called in expected context */
export function ri_CheckTrigger(fcinfo: FunctionCallInfoBaseData, funcname: Ptr, tgkind: number): void {
  const trigdata: TriggerData = fcinfo.context as any as TriggerData;
  if (!(fcinfo.context !== null && fcinfo.context.type === T_TriggerData)) {
    throw ereport(21, $c, 2279, 'ri_CheckTrigger')(errcode(16908867), errmsg("function \"%s\" was not called by trigger manager", funcname));
  }
  // Check proper event
  if (!((trigdata.tg_event & 0x18) === 0x0) || (trigdata.tg_event & 0x4) === 0) {
    throw ereport(21, $c, 2288, 'ri_CheckTrigger')(errcode(16908867), errmsg("function \"%s\" must be fired AFTER ROW", funcname));
  }
  switch (tgkind) {
    case RI_TRIGTYPE_INSERT:
      if (!((trigdata.tg_event & 0x3) === 0x0)) {
        throw ereport(21, $c, 2296, 'ri_CheckTrigger')(errcode(16908867), errmsg("function \"%s\" must be fired for INSERT", funcname));
      }
      break;
    case RI_TRIGTYPE_UPDATE:
      if (!((trigdata.tg_event & 0x3) === 0x2)) {
        throw ereport(21, $c, 2302, 'ri_CheckTrigger')(errcode(16908867), errmsg("function \"%s\" must be fired for UPDATE", funcname));
      }
      break;
    case RI_TRIGTYPE_DELETE:
      if (!((trigdata.tg_event & 0x3) === 0x1)) {
        throw ereport(21, $c, 2308, 'ri_CheckTrigger')(errcode(16908867), errmsg("function \"%s\" must be fired for DELETE", funcname));
      }
      break;
  }
}

/** Fetch the RI_ConstraintInfo struct for the trigger's FK constraint. */
export function ri_FetchConstraintInfo(trigger: Trigger, trig_rel: RelationData, rel_is_pk: boolean): RI_ConstraintInfo {
  const constraintOid: Oid = trigger.tgconstraint;
  let riinfo: RI_ConstraintInfo = null;
  // Check that the FK constraint's OID is available; it might not be if
  // we've been invoked via an ordinary trigger or an old-style "constraint
  // trigger".
  if (constraintOid === 0) {
    throw ereport(21, $c, 2331, 'ri_FetchConstraintInfo')(errcode(117833860), errmsg("no pg_constraint entry for trigger \"%s\" on table \"%s\"", trigger.tgname, trig_rel.rd_rel.relname.data), errhint("Remove this referential integrity trigger and its mates, then do ALTER TABLE ADD CONSTRAINT."));
  }
  // Find or create a hashtable entry for the constraint
  riinfo = ri_LoadConstraintInfo(constraintOid);
  // Do some easy cross-checks against the trigger call data
  if (rel_is_pk) {
    if (riinfo.fk_relid !== trigger.tgconstrrelid || riinfo.pk_relid !== trig_rel.rd_id) {
      throw elog(21, $c, 2345, 'ri_FetchConstraintInfo')("wrong pg_constraint entry for trigger \"%s\" on table \"%s\"", trigger.tgname, trig_rel.rd_rel.relname.data);
    }
  } else {
    if (riinfo.fk_relid !== trig_rel.rd_id || riinfo.pk_relid !== trigger.tgconstrrelid) {
      throw elog(21, $c, 2352, 'ri_FetchConstraintInfo')("wrong pg_constraint entry for trigger \"%s\" on table \"%s\"", trigger.tgname, trig_rel.rd_rel.relname.data);
    }
  }
  if (riinfo.confmatchtype !== FKCONSTR_MATCH_FULL && riinfo.confmatchtype !== FKCONSTR_MATCH_PARTIAL && riinfo.confmatchtype !== FKCONSTR_MATCH_SIMPLE) {
    throw elog(21, $c, 2359, 'ri_FetchConstraintInfo')("unrecognized confmatchtype: %d", riinfo.confmatchtype);
  }
  if (riinfo.confmatchtype === FKCONSTR_MATCH_PARTIAL) {
    throw ereport(21, $c, 2363, 'ri_FetchConstraintInfo')(errcode(1088), errmsg("MATCH PARTIAL not yet implemented"));
  }
  return riinfo;
}

/** Fetch or create the RI_ConstraintInfo struct for an FK constraint. */
export function ri_LoadConstraintInfo(constraintOid_in: Oid): RI_ConstraintInfo {
  const constraintOid = scalarBox("u32", constraintOid_in);
  let riinfo: RI_ConstraintInfo = null;
  const found = [false];
  let tup: HeapTupleData = null;
  let conForm: FormData_pg_constraint = null;
  // On the first call initialize the hashtable
  if (ri_constraint_cache === null) {
    ri_InitHashTables();
  }
  // Find or create a hash entry.  If we find a valid one, just return it.
  riinfo = hash_search(ri_constraint_cache, typed(constraintOid, "u32"), HASH_ENTER, found);
  if (!found[0]) {
    riinfo.valid = false;
  } else if (riinfo.valid) {
    return riinfo;
  }
  // Fetch the pg_constraint row so we can fill in the entry.
  tup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(constraintOid[0]));
  if (tup === null) { // should not happen
    throw elog(21, $c, 2403, 'ri_LoadConstraintInfo')("cache lookup failed for constraint %u", constraintOid[0]);
  }
  conForm = FormData_pg_constraint.of(GETSTRUCT(tup));
  if (conForm.contype !== CONSTRAINT_FOREIGN) {
    // should not happen
    throw elog(21, $c, 2407, 'ri_LoadConstraintInfo')("constraint %u is not a foreign key constraint", constraintOid[0]);
  }
  // And extract data
  if (conForm.conparentid !== 0) {
    riinfo.constraint_root_id = get_ri_constraint_root(conForm.conparentid);
  } else {
    riinfo.constraint_root_id = constraintOid[0];
  }
  riinfo.oidHashValue = GetSysCacheHashValue(CONSTROID, ObjectIdGetDatum(constraintOid[0]), 0, 0, 0);
  riinfo.rootHashValue = GetSysCacheHashValue(CONSTROID, ObjectIdGetDatum(riinfo.constraint_root_id), 0, 0, 0);
  memcpy(riinfo.conname, conForm.conname, NameData.$size);
  riinfo.pk_relid = conForm.confrelid;
  riinfo.fk_relid = conForm.conrelid;
  riinfo.confupdtype = conForm.confupdtype;
  riinfo.confdeltype = conForm.confdeltype;
  riinfo.confmatchtype = conForm.confmatchtype;
  riinfo.hasperiod = conForm.conperiod;
  DeconstructFkConstraintRow(tup, riinfo.nkeys$, riinfo.fk_attnums, riinfo.pk_attnums, riinfo.pf_eq_oprs, riinfo.pp_eq_oprs, riinfo.ff_eq_oprs, riinfo.ndelsetcols$, riinfo.confdelsetcols);
  // For temporal FKs, get the operators and functions we need. We ask the
  // opclass of the PK element for these. This all gets cached (as does the
  // generated plan), so there's no performance issue.
  if (riinfo.hasperiod) {
    const opclass: Oid = get_index_column_opclass(conForm.conindid, riinfo.nkeys);
    FindFKPeriodOpers(opclass, riinfo.period_contained_by_oper$, riinfo.agged_period_contained_by_oper$, riinfo.period_intersect_oper$);
  }
  // Metadata used by fast path.
  riinfo.conindid = conForm.conindid;
  riinfo.pk_is_partitioned = get_rel_relkind(riinfo.pk_relid) === RELKIND_PARTITIONED_TABLE;
  riinfo.fastpath_state = RI_FASTPATH_UNKNOWN;
  ReleaseSysCache(tup);
  // For efficient processing of invalidation messages below, we keep a
  // doubly-linked count list of all currently valid entries.
  dclist_push_tail(ri_constraint_cache_valid_list, riinfo.valid_link);
  riinfo.valid = true;
  riinfo.fpmeta = null;
  return riinfo;
}

/**
 * get_ri_constraint_root
 *   Returns the OID of the constraint's root parent
 */
export function get_ri_constraint_root(constrOid: Oid): Oid {
  for (;;) {
    let tuple: HeapTupleData = null;
    let constrParentOid: Oid = 0;
    tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(constrOid));
    if (tuple === null) {
      throw elog(21, $c, 2489, 'get_ri_constraint_root')("cache lookup failed for constraint %u", constrOid);
    }
    constrParentOid = FormData_pg_constraint.of(GETSTRUCT(tuple)).conparentid;
    ReleaseSysCache(tuple);
    if (constrParentOid === 0) {
      break;
    }
    // we reached the root constraint
    constrOid = constrParentOid;
  }
  return constrOid;
}

/**
 * Callback for pg_constraint, pg_amop and pg_cast inval events
 *
 * While most syscache callbacks just flush all their entries, pg_constraint
 * gets enough update traffic that it's probably worth being smarter.
 * Invalidate any ri_constraint_cache entry associated with the syscache
 * entry with the specified hash value, or all entries if hashvalue == 0.
 *
 * Note: at the time a cache invalidation message is processed there may be
 * active references to the cache.  Because of this we never remove entries
 * from the cache, but only mark them invalid, which is harmless to active
 * uses.  (Any query using an entry should hold a lock sufficient to keep that
 * data from changing under it --- but we may get cache flushes anyway.)
 *
 * The fast-path metadata hanging off an entry is subject to the same rule.
 * We unlink it so that the next check rebuilds it, but the object itself is
 * only queued here and is actually released by AtEOXact_RI().
 */
export function InvalidateConstraintCacheCallBack(arg: Datum, cacheid: SysCacheIdentifier, hashvalue: number): void {
  // pg_amop changes can affect any constraint's fast-path metadata, and
  // this pg_amop hashvalue can't be matched against the pg_constraint-keyed
  // cache entries, so flush them all via the match-everything path below as
  // the large-list reset below does.  Being selective would mean mapping
  // the change back to the affected constraints, not worth it for DDL this
  // rare.
  if ((cacheid | 0) === AMOPOPID) {
    hashvalue = 0;
  }
  // Likewise for pg_cast: whether a constraint's FK values are
  // binary-coercible to the operator's input type, which decides fast-path
  // eligibility, can depend on a binary cast, which may be replaced.
  if ((cacheid | 0) === CASTSOURCETARGET) {
    hashvalue = 0;
  }
  // If the list of currently valid entries gets excessively large, we mark
  // them all invalid so we can empty the list.  This arrangement avoids
  // O(N^2) behavior in situations where a session touches many foreign keys
  // and also does many ALTER TABLEs, such as a restore from pg_dump.
  if (dclist_count(ri_constraint_cache_valid_list) > 1000) {
    hashvalue = 0; // pretend it's a cache reset
  }
  const iter = new dlist_mutable_iter();
  for (iter.end = ri_constraint_cache_valid_list, iter.cur = iter.end.next ? iter.end.next : iter.end, iter.next = iter.cur.next; !samePtr(iter.cur, iter.end); iter.cur = iter.next, iter.next = iter.cur.next) {
    const riinfo: RI_ConstraintInfo = containerOf(iter.cur, RI_ConstraintInfo, 696);
    // We must invalidate not only entries directly matching the given
    // hash value, but also child entries, in case the invalidation
    // affects a root constraint.
    if (hashvalue === 0 || riinfo.oidHashValue === hashvalue || riinfo.rootHashValue === hashvalue) {
      riinfo.valid = false;
      // Detach any fast-path metadata so that the next check
      // repopulates it, but do not free it here.  ri_FastPathCheck()
      // copies riinfo->fpmeta into a local and then does catalog
      // lookups, index scans, tuple locking, and calls equality
      // functions, all of which can accept invalidation messages and
      // reach this callback.  Freeing now would leave it reading freed
      // memory.  Queue it instead; AtEOXact_RI() releases it once no RI
      // check can be running.
      if (riinfo.fpmeta) {
        riinfo.fpmeta.next_dead = ri_fpmeta_dead_list;
        ri_fpmeta_dead_list = riinfo.fpmeta;
        riinfo.fpmeta = null;
      }
      // Remove invalidated entries from the list, too
      dclist_delete_from(ri_constraint_cache_valid_list, iter.cur);
    }
  }
}

/** Prepare execution plan for a query to enforce an RI restriction */
export function ri_PlanCheck(querystr: Ptr, nargs: number, argtypes: Arr<Oid>, qkey: RI_QueryKey, fk_rel: RelationData, pk_rel: RelationData): _SPI_plan {
  let qplan: _SPI_plan = null;
  let query_rel: RelationData = null;
  const save_userid = [0];
  const save_sec_context = [0];
  // Use the query type code to determine whether the query is run against
  // the PK or FK table; we'll do the check as that table's owner
  if (qkey.constr_queryno <= RI_PLAN_LAST_ON_PK) {
    query_rel = pk_rel;
  } else {
    query_rel = fk_rel;
  }
  // Switch to proper UID to perform check as
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(query_rel.rd_rel.relowner, save_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE | SECURITY_NOFORCE_RLS);
  // Create the plan
  qplan = SPI_prepare(querystr, nargs, argtypes);
  if (qplan === null) {
    throw elog(21, $c, 2624, 'ri_PlanCheck')("SPI_prepare returned %s for %s", SPI_result_code_string(SPI_result), querystr);
  }
  // Restore UID and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Save the plan
  SPI_keepplan(qplan);
  ri_HashPreparedPlan(qkey, qplan);
  return qplan;
}

/** Perform a query to enforce an RI restriction */
export function ri_PerformCheck(riinfo: RI_ConstraintInfo, qkey: RI_QueryKey, qplan: _SPI_plan, fk_rel: RelationData, pk_rel: RelationData, oldslot: TupleTableSlot, newslot: TupleTableSlot, is_restrict: boolean, detectNewRows: boolean, expect_OK: number): boolean {
  let query_rel: RelationData = null;
  let source_rel: RelationData = null;
  let source_is_pk: boolean = false;
  let test_snapshot: SnapshotData = null;
  let crosscheck_snapshot: SnapshotData = null;
  let limit: number = 0;
  let spi_result: number = 0;
  let exec_depth: number = 0;
  const save_userid = [0];
  const save_sec_context = [0];
  // Use the query type code to determine whether the query is run against
  // the PK or FK table; we'll do the check as that table's owner
  if (qkey.constr_queryno <= RI_PLAN_LAST_ON_PK) {
    query_rel = pk_rel;
  } else {
    query_rel = fk_rel;
  }
  // The values for the query are taken from the table on which the trigger
  // is called - it is normally the other one with respect to query_rel. An
  // exception is ri_Check_Pk_Match(), which uses the PK table for both (and
  // sets queryno to RI_PLAN_CHECK_LOOKUPPK_FROM_PK).  We might eventually
  // need some less klugy way to determine this.
  if (qkey.constr_queryno === RI_PLAN_CHECK_LOOKUPPK) {
    source_rel = fk_rel;
    source_is_pk = false;
  } else {
    source_rel = pk_rel;
    source_is_pk = true;
  }
  const nulls = newBytes(64);
  const vals = newArray<Datum>(64, 0);
  // Extract the parameters to be passed into the query
  if (newslot) {
    ri_ExtractValues(source_rel, newslot, riinfo, source_is_pk, vals, nulls);
    if (oldslot) {
      ri_ExtractValues(source_rel, oldslot, riinfo, source_is_pk, subArr(vals, riinfo.nkeys), nulls.$add(riinfo.nkeys));
    }
  } else {
    ri_ExtractValues(source_rel, oldslot, riinfo, source_is_pk, vals, nulls);
  }
  // In READ COMMITTED mode, we just need to use an up-to-date regular
  // snapshot, and we will see all rows that could be interesting. But in
  // transaction-snapshot mode, we can't change the transaction snapshot. If
  // the caller passes detectNewRows == false then it's okay to do the query
  // with the transaction snapshot; otherwise we use a current snapshot, and
  // tell the executor to error out if it finds any rows under the current
  // snapshot that wouldn't be visible per the transaction snapshot.  Note
  // that SPI_execute_snapshot will register the snapshots, so we don't need
  // to bother here.
  if (XactIsoLevel >= 2 && detectNewRows) {
    CommandCounterIncrement(); // be sure all my own work is visible
    test_snapshot = GetLatestSnapshot();
    crosscheck_snapshot = GetTransactionSnapshot();
  } else {
    // the default SPI behavior is okay
    test_snapshot = null;
    crosscheck_snapshot = null;
  }
  // If this is a select query (e.g., for a 'no action' or 'restrict'
  // trigger), we only need to see if there is a single row in the table,
  // matching the key.  Otherwise, limit = 0 - because we want the query to
  // affect ALL the matching rows.
  limit = expect_OK === SPI_OK_SELECT ? 1 : 0;
  // Switch to proper UID to perform check as
  GetUserIdAndSecContext(save_userid, save_sec_context);
  SetUserIdAndSecContext(query_rel.rd_rel.relowner, save_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE | SECURITY_NOFORCE_RLS);
  // Finally we can run the query.
  //
  // Set fire_triggers to false to ensure that AFTER triggers are queued in
  // the outer query's after-trigger context and fire after all RI updates
  // on the same row are complete, rather than immediately.
  //
  // The plan is on the stack of executing plans while the query runs, so
  // that a nested check finding it invalid does not free it; see
  // ri_FetchPreparedPlan().  Pop it even if the query throws an error, so
  // that, whatever catches the error, the stack holds only the plans still
  // executing.  We don't free anything in the finally block, so if the
  // query throws an error, whatever was queued while it ran stays queued.
  // The next check that finishes normally frees it, once no check is
  // executing it, or at the latest AtEOXact_RI() does.
  exec_depth = ri_PushExecutingPlan(qplan);
  const $ctx1 = tryStart();
  try {
    {
      spi_result = SPI_execute_snapshot(qplan, vals, nulls, test_snapshot, crosscheck_snapshot, false, false, limit);
    }
  } finally {
    finallyError($ctx1);
    {
      // Pop qplan, whether the query returned normally or threw an error.
      ri_executing_depth = exec_depth;
    }
  }
  // Restore UID and security context
  SetUserIdAndSecContext(save_userid[0], save_sec_context[0]);
  // Free the queued plans that no check is executing any more, which may
  // include qplan itself now that it is popped.  Checks further up the
  // stack may still be executing others, which stay queued.
  if (ri_plan_dead_list !== null) {
    ri_FreeDeadPlans();
  }
  // Check result
  if (spi_result < 0) {
    throw elog(21, $c, 2784, 'ri_PerformCheck')("SPI_execute_snapshot returned %s", SPI_result_code_string(spi_result));
  }
  if (expect_OK >= 0 && spi_result !== expect_OK) {
    throw ereport(21, $c, 2787, 'ri_PerformCheck')(errcode(2600), errmsg("referential integrity query on \"%s\" from constraint \"%s\" on \"%s\" gave unexpected result", pk_rel.rd_rel.relname.data, riinfo.conname.data, fk_rel.rd_rel.relname.data), errhint("This is most likely due to a rule having rewritten the query."));
  }
  // XXX wouldn't it be clearer to do this part at the caller?
  if (qkey.constr_queryno !== RI_PLAN_CHECK_LOOKUPPK_FROM_PK && expect_OK === SPI_OK_SELECT && SPI_processed === 0n === (qkey.constr_queryno === RI_PLAN_CHECK_LOOKUPPK)) {
    ri_ReportViolation(riinfo, pk_rel, fk_rel, newslot ? newslot : oldslot, null, qkey.constr_queryno, is_restrict, false);
  }
  return SPI_processed !== 0n;
}

/**
 * ri_FastPathCheck
 *   Perform per row FK existence check via direct index probe,
 *   bypassing SPI.
 *
 * Return false if the index is unsuitable, so the caller can use SPI.
 * Otherwise, report any violation via ri_ReportViolation(), or return true
 * after a successful check.
 */
export function ri_FastPathCheck(riinfo: RI_ConstraintInfo, fk_rel: RelationData, newslot: TupleTableSlot): boolean {
  let pk_rel: RelationData = null;
  let idx_rel: RelationData = null;
  let scandesc: IndexScanDescData = null;
  let slot: TupleTableSlot = null;
  let found: boolean = false;
  const saved_userid = [0];
  const saved_sec_context = [0];
  let snapshot: SnapshotData = null;
  let fpmeta: FastPathMeta = null;
  if (testing) {
    InjectionPointRun($("ri-before-pk-lock"), null);
  }
  pk_rel = table_open(riinfo.pk_relid, RowShareLock);
  // The row lock taken below is refused in a read-only transaction unless
  // the referenced table is temporary, as ExecCheckXactReadOnly() refuses
  // the SPI path's SELECT ... FOR KEY SHARE.
  if (XactReadOnly && !isTempNamespace(pk_rel.rd_rel.relnamespace)) {
    PreventCommandIfReadOnly($("SELECT FOR KEY SHARE"));
  }
  // Advance the command counter so the check sees the effects of prior
  // triggers in this statement, as SPI does when executing the query issued
  // by ri_PerformCheck().  Do this after locking the referenced relation
  // and before reloading the constraint information, so local invalidations
  // are processed under the lock.
  CommandCounterIncrement();
  // Re-read the constraint under that lock.
  riinfo = ri_LoadConstraintInfo(riinfo.constraint_id);
  idx_rel = index_open(riinfo.conindid, AccessShareLock);
  if (!ri_check_fastpath_index(riinfo, fk_rel, pk_rel, idx_rel)) {
    index_close(idx_rel, NoLock);
    table_close(pk_rel, NoLock);
    return false;
  }
  // Only now take the snapshot the scan will use.  Acquiring it before
  // table_open() would let an unbounded amount of time pass while we wait
  // for the lock, during which another transaction can commit the very row
  // we are about to look for.  The scan would not see it and the check
  // would report a violation for a key that exists.
  //
  // The SPI path does not have this problem: for this check it passes
  // InvalidSnapshot, so SPI takes the snapshot after the
  // referenced-relation lock has been acquired.
  //
  // Make this snapshot active too, as SPI does.  STABLE equality functions
  // use the active snapshot, so leaving the outer query's snapshot active
  // could hide changes made by earlier triggers even though the index scan
  // can see them.
  snapshot = RegisterSnapshot(GetTransactionSnapshot());
  PushActiveSnapshot(snapshot);
  slot = takeSlot(pk_rel);
  GetUserIdAndSecContext(saved_userid, saved_sec_context);
  SetUserIdAndSecContext(pk_rel.rd_rel.relowner, saved_sec_context[0] | SECURITY_LOCAL_USERID_CHANGE | SECURITY_NOFORCE_RLS);
  ri_CheckPermissions(riinfo, pk_rel);
  // Begin the scan under the switched user id, so that any access method
  // code invoked by index_beginscan() runs as the PK relation's owner.  For
  // btree this has no functional consequence, but it keeps the ordering
  // correct for out-of-tree access methods.
  scandesc = index_beginscan(pk_rel, idx_rel, snapshot, null, riinfo.nkeys, 0, SO_NONE);
  if (riinfo.fpmeta === null) {
    // Reload to ensure it's valid.
    riinfo = ri_LoadConstraintInfo(riinfo.constraint_id);
    ri_populate_fastpath_metadata(riinfo, idx_rel);
  }
  // Use our own pointer to the metadata from here on.  The permission
  // checks below look up catalog entries and so can process invalidation
  // messages, which detach riinfo->fpmeta (see
  // InvalidateConstraintCacheCallBack()); the detached object stays valid
  // until AtEOXact_RI().
  fpmeta = riinfo.fpmeta;
  ri_CheckFunctionPermissions(riinfo, fpmeta);
  const pk_nulls = newBytes(32);
  const pk_vals = newArray<Datum>(32, 0);
  ri_ExtractValues(fk_rel, newslot, riinfo, false, pk_vals, pk_nulls);
  const skey = allocArray(ScanKeyData, riinfo.nkeys);
  build_index_scankeys(riinfo, fpmeta, idx_rel, pk_vals, firstOf(skey));
  found = ri_FastPathProbeOne(pk_rel, idx_rel, scandesc, slot, snapshot, riinfo, firstOf(skey), riinfo.nkeys);
  SetUserIdAndSecContext(saved_userid[0], saved_sec_context[0]);
  index_endscan(scandesc);
  giveSlot(pk_rel, slot);
  UnregisterSnapshot(snapshot);
  PopActiveSnapshot();
  if (!found) {
    ri_ReportViolation(riinfo, pk_rel, fk_rel, newslot, null, RI_PLAN_CHECK_LOOKUPPK, false, false);
  }
  index_close(idx_rel, NoLock);
  table_close(pk_rel, NoLock);
  return true;
}

/**
 * ri_FastPathProbeOne
 *   Probe the PK index for one set of scan keys, lock the matching
 *   tuple
 *
 * Returns true if a matching PK row was found, locked, and (if
 * applicable) visible to the transaction snapshot.
 */
export function ri_FastPathProbeOne(pk_rel: RelationData, idx_rel: RelationData, scandesc: IndexScanDescData, slot: TupleTableSlot, snapshot: SnapshotData, riinfo: RI_ConstraintInfo, skey: ScanKeyData, nkeys: number): boolean {
  let found: boolean = false;
  index_rescan(scandesc, skey, nkeys, null, 0);
  if (index_getnext_slot(scandesc, ForwardScanDirection, slot)) {
    const concurrently_updated = [false];
    if (ri_LockPKTuple(pk_rel, slot, snapshot, concurrently_updated)) {
      if (concurrently_updated[0]) {
        found = recheck_matched_pk_tuple(idx_rel, skey, nkeys, slot);
      } else {
        found = true;
      }
    }
  }
  return found;
}

/**
 * ri_LockPKTuple
 *   Lock a PK tuple found by the fast-path index scan.
 *
 * Calls table_tuple_lock() directly with handling specific to RI checks.
 * Returns true if the tuple was successfully locked.
 *
 * Sets *concurrently_updated to true if the locked tuple was reached
 * by following an update chain (tmfd.traversed), indicating the caller
 * should recheck the key.
 */
export function ri_LockPKTuple(pk_rel: RelationData, slot: TupleTableSlot, snap: SnapshotData, concurrently_updated: Arr<boolean>): boolean {
  let result: TM_Result = 0;
  let lockflags: number = TUPLE_LOCK_FLAG_LOCK_UPDATE_IN_PROGRESS;
  concurrently_updated[0] = false;
  if (!(XactIsoLevel >= 2)) {
    lockflags |= TUPLE_LOCK_FLAG_FIND_LAST_VERSION;
  }
  const tmfd = new TM_FailureData();
  // Lock as of the command ID the scan's snapshot was taken with, as
  // ExecLockRows() uses the es_output_cid fixed when its query started.
  // User code run during the scan, such as an equality function, may have
  // advanced the current command ID since; with that, a row it updated
  // would look updated by an earlier command (TM_Invisible) rather than by
  // this one (TM_SelfModified).
  result = table_tuple_lock(pk_rel, slot.tts_tid, snap, slot, snap.curcid, LockTupleKeyShare, LockWaitBlock, lockflags & 0xff, tmfd);
  switch (result) {
    case TM_Ok:
      if (tmfd.traversed) {
        concurrently_updated[0] = true;
      }
      return true;
    case TM_Deleted:
      if (XactIsoLevel >= 2) {
        throw ereport(21, $c, 3024, 'ri_LockPKTuple')(errcode(16777220), errmsg("could not serialize access due to concurrent delete"));
      }
      return false;
    case TM_Updated:
      if (XactIsoLevel >= 2) {
        throw ereport(21, $c, 3031, 'ri_LockPKTuple')(errcode(16777220), errmsg("could not serialize access due to concurrent update"));
      }
      // In READ COMMITTED, FIND_LAST_VERSION should have chased the
      // chain rather than returning TM_Updated.  As in ExecLockRows(),
      // treat this as an unexpected result.
      throw elog(21, $c, 3040, 'ri_LockPKTuple')("unexpected table_tuple_lock status: %u", result);
      break;
    case TM_SelfModified:
      // As in ExecLockRows(), ignore a tuple updated or deleted by the
      // current command or a later command in this transaction.
      return false;
    case TM_Invisible:
      throw elog(21, $c, 3052, 'ri_LockPKTuple')("attempted to lock invisible tuple");
      break;
    default:
      throw elog(21, $c, 3056, 'ri_LockPKTuple')("unrecognized table_tuple_lock status: %u", result);
      break;
  }
  return false; // keep compiler quiet
}

/**
 * Apply the cheap checks that depend only on riinfo; this runs for every
 * row.  Checks that need the referenced index or catalog lookups are made
 * once by ri_check_fastpath_index(), which caches the result in
 * fastpath_state; an unknown state still needs it before using the fast
 * path.
 */
export function ri_fastpath_is_applicable(riinfo: RI_ConstraintInfo): boolean {
  // Partitioned referenced tables are skipped for simplicity, since they
  // require routing the probe through the correct partition using
  // PartitionDirectory.
  if (riinfo.pk_is_partitioned) {
    return false;
  }
  // Temporal foreign keys use range overlap and containment semantics (&&,
  // <@, range_agg()) that inherently involve aggregation and multiple-row
  // reasoning, so they stay on the SPI path.
  if (riinfo.hasperiod) {
    return false;
  }
  return riinfo.fastpath_state !== RI_FASTPATH_UNUSABLE;
}

/**
 * Check eligibility that depends on the index or on the FK column types
 * lazily, like fast-path scan metadata.  Cache both success and failure until
 * the constraint information is reloaded.
 *
 * The caller has locked the referenced table, reloaded conindid, and opened
 * the index.  Looking up index properties in ri_LoadConstraintInfo() would
 * race with REINDEX CONCURRENTLY dropping an index read before that lock.
 * The index-property checks use the held relation descriptors, and the check
 * of the FK column types uses fk_rel.
 */
export function ri_check_fastpath_index(riinfo: RI_ConstraintInfo, fk_rel: RelationData, pk_rel: RelationData, idx_rel: RelationData): boolean {
  // Opening the index can have processed further invalidations.
  if (!riinfo.valid) {
    riinfo = ri_LoadConstraintInfo(riinfo.constraint_id);
  }
  if (riinfo.fastpath_state !== RI_FASTPATH_UNKNOWN) {
    return riinfo.fastpath_state === RI_FASTPATH_USABLE;
  }
  // The fast path probes the referenced index directly.  A foreign key's
  // referenced index need not be a primary key; transformFkeyCheckAttrs()
  // accepts any unique index, so an out-of-tree amcanunique access method
  // could reach here.  Restrict the fast path to btree; other access
  // methods fall back to SPI.
  if (idx_rel.rd_rel.relam !== BTREE_AM_OID) {
    riinfo.fastpath_state = RI_FASTPATH_UNUSABLE;
    return false;
  }
  // Leave comparisons with a different index and referenced-column
  // collation to SPI.  Map index keys to table attributes because the FK
  // columns need not be listed in index order.  Ignore INCLUDE columns.
  for (let i: number = 0; i < idx_rel.rd_index.indnkeyatts; i++) {
    const attnum: AttrNumber = idx_rel.rd_index.indkey.values$at(i);
    if (idx_rel.rd_indcollation[i] !== attnumCollationId(pk_rel, attnum)) {
      riinfo.fastpath_state = RI_FASTPATH_UNUSABLE;
      return false;
    }
  }
  // The equality operator stored in pg_constraint must still be an equality
  // member of the index opfamily.  When it is not, the direct fast-path
  // probe errors, so mark the fast path unusable and fall back to SPI,
  // which uses the same operator in a query where the planner simply
  // declines the index.
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    let idx_col: number = 0;
    for (idx_col = 0; idx_col < idx_rel.rd_index.indnkeyatts; idx_col++) {
      if (idx_rel.rd_index.indkey.values$at(idx_col) === riinfo.pk_attnums[i]) {
        break;
      }
    }
    if (get_op_opfamily_strategy(riinfo.pf_eq_oprs[i], idx_rel.rd_opfamily[idx_col]) !== BTEqualStrategyNumber) {
      riinfo.fastpath_state = RI_FASTPATH_UNUSABLE;
      return false;
    }
  }
  // The fast path passes FK values to the equality operator as they are, so
  // it needs the FK type to be binary-coercible to the operator's right
  // input type.  That covers cross-type operators, which take the FK type
  // directly, domains, and binary-compatible types.  Any other coercion is
  // left to SPI, which applies it as part of the query.
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    const fk_type: Oid = attnumTypeId(fk_rel, riinfo.fk_attnums[i]);
    const lefttype = [0];
    const righttype = [0];
    op_input_types(riinfo.pf_eq_oprs[i], lefttype, righttype);
    if (!IsBinaryCoercible(fk_type, righttype[0])) {
      riinfo.fastpath_state = RI_FASTPATH_UNUSABLE;
      return false;
    }
  }
  riinfo.fastpath_state = RI_FASTPATH_USABLE;
  return true;
}

/**
 * ri_CheckPermissions
 *   Check permissions for the SELECT ... FOR KEY SHARE used by the SPI
 *   path, as the referenced table's owner.
 *
 * Go through ExecCheckPermissions() with a manufactured range table so that
 * ExecutorCheckPerms_hook gets control, as it does for the query the SPI
 * path executes.
 */
export function ri_CheckPermissions(riinfo: RI_ConstraintInfo, query_rel: RelationData): void {
  let aclresult: AclResult = 0;
  const requiredPerms: AclMode = 6n;
  let rte: RangeTblEntry = null;
  let perminfo: RTEPermissionInfo = null;
  // USAGE on schema.
  aclresult = object_aclcheck(NamespaceRelationId, query_rel.rd_rel.relnamespace, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(query_rel.rd_rel.relnamespace));
  }
  // SELECT is needed only on the referenced key columns.  FOR KEY SHARE
  // also needs UPDATE privilege, which may be granted on any column; leave
  // updatedCols empty as the SPI query does.
  perminfo = makeNode(RTEPermissionInfo, T_RTEPermissionInfo);
  perminfo.relid = query_rel.rd_id;
  perminfo.requiredPerms = requiredPerms;
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    const attno: number = riinfo.pk_attnums[i] - FirstLowInvalidHeapAttributeNumber;
    perminfo.selectedCols = bms_add_member(perminfo.selectedCols, attno);
  }
  rte = makeNode(RangeTblEntry, T_RangeTblEntry);
  rte.rtekind = RTE_RELATION;
  rte.relid = query_rel.rd_id;
  rte.relkind = query_rel.rd_rel.relkind;
  rte.rellockmode = RowShareLock;
  rte.perminfoindex = 1;
  ExecCheckPermissions(list_make1_impl(T_List, list_make_ptr_cell(rte)), list_make1_impl(T_List, list_make_ptr_cell(perminfo)), true);
}

/**
 * recheck_matched_pk_tuple
 *   After following an update chain (tmfd.traversed), verify that
 *   the locked PK tuple still matches the original search keys.
 *
 * A non-key update (e.g. changing a non-PK column) creates a new tuple version
 * that we've now locked, but the key is unchanged -- that's fine.  A key
 * update means the value we were looking for is gone, so we should treat it as
 * not found.
 */
export function recheck_matched_pk_tuple(idxrel: RelationData, skeys: ScanKeyData, nkeys: number, new_slot: TupleTableSlot): boolean {
  // TODO: BuildIndexInfo does a syscache lookup + palloc on every call.
  // This only fires on the concurrent-update path (tmfd.traversed), which
  // should be rare, so the cost is acceptable for now.  If profiling shows
  // otherwise, cache the IndexInfo in FastPathMeta.
  const indexInfo: IndexInfo = BuildIndexInfo(idxrel);
  let matched: boolean = true;
  // PK indexes never have these.
  // Form the index values and isnull flags given the table tuple.
  const isnull = newArray(32, false);
  const values = newArray<Datum>(32, 0);
  FormIndexDatum(indexInfo, new_slot, null, values, isnull);
  for (let i: number = 0; i < nkeys; i++) {
    const skey: ScanKeyData = ScanKeyData.at(skeys, i);
    // A foreign key may reference a nullable unique column, so the
    // version we chased the update chain to may have a NULL in a key
    // column.  A NULL never equals the value we searched for, so treat it
    // as no match, as the SPI path's requalification would.
    if (isnull[i] || !DatumGetBool(FunctionCall2Coll(skey.sk_func, skey.sk_collation, values[i], skey.sk_argument))) {
      matched = false;
      break;
    }
  }
  return matched;
}

/**
 * ri_CheckFunctionPermissions
 *   Check EXECUTE privilege on the functions the fast path invokes on the
 *   FK values, as the referenced table's owner.
 *
 * This parallels the checks ExecInitFunc() performs when the SPI path
 * initializes its generated query, where the equality operator's function
 * appears in the WHERE clause.  The fast path is not used when the FK values
 * need coercion (see ri_check_fastpath_index()), so that is the only function
 * to check.  Call with the user id already switched to the referenced table's
 * owner.
 */
export function ri_CheckFunctionPermissions(riinfo: RI_ConstraintInfo, fpmeta: FastPathMeta): void {
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    const funcid: Oid = fpmeta.regops[i];
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(ProcedureRelationId, funcid, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(funcid));
    }
    if (object_access_hook) {
      RunFunctionExecuteHook(funcid);
    }
  }
}

/**
 * build_index_scankeys
 *   Build ScanKeys for a direct index probe of the PK's unique index.
 *
 * Uses operator procedures and strategy numbers cached by
 * ri_populate_fastpath_metadata() rather than looking them up on each
 * invocation.  The FK values are used as they are: the fast path is only
 * used when they need no coercion to the operator's input type.
 */
export function build_index_scankeys(riinfo: RI_ConstraintInfo, fpmeta: FastPathMeta, idx_rel: RelationData, pk_vals: Arr<Datum>, skeys: ScanKeyData): void {
  // Set up ScanKeys for the index scan. This is essentially how
  // ExecIndexBuildScanKeys() sets them up.  Use the cached index_attnos and
  // the corresponding collation since FK columns may be in a different
  // order than PK index columns.  Place each scan key at the array position
  // corresponding to its index column, since btree requires keys to be
  // ordered by attribute number.
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    const pkattrno: AttrNumber = fpmeta.index_attnos[i];
    const skey_pos: number = pkattrno - 1; // 0-based array position
    ScanKeyEntryInitialize(ScanKeyData.at(skeys, skey_pos), 0, pkattrno, fpmeta.strats[i] & 0xffff, fpmeta.subtypes[i], idx_rel.rd_indcollation[skey_pos], fpmeta.regops[i], pk_vals[i]);
  }
}

/**
 * ri_populate_fastpath_metadata
 *   Cache per-key metadata needed by build_index_scankeys().
 *
 * Looks up the operator procedure OID and index strategy/subtype for each
 * key column.  Called lazily on first use and persists for the lifetime of
 * the RI_ConstraintInfo entry.
 */
export function ri_populate_fastpath_metadata(riinfo: RI_ConstraintInfo, idx_rel: RelationData): void {
  let fpmeta: FastPathMeta = null;
  const oldcxt: MemoryContextData = MemoryContextSwitchTo(TopMemoryContext);
  fpmeta = new FastPathMeta();
  fpmeta.next_dead = null;
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    const eq_opr: Oid = riinfo.pf_eq_oprs[i];
    const lefttype = [0];
    let idx_col: number = 0;
    // Find the index column position for this constraint key.  The FK
    // constraint may reference columns in a different order than they
    // appear in the PK index, so we must map pk_attnums[i] to the
    // corresponding index column position.
    for (idx_col = 0; idx_col < riinfo.nkeys; idx_col++) {
      if (idx_rel.rd_index.indkey.values$at(idx_col) === riinfo.pk_attnums[i]) {
        break;
      }
    }
    // 1-based attribute number
    fpmeta.index_attnos[i] = toInt16(idx_col + 1);
    fpmeta.regops[i] = get_opcode(eq_opr);
    get_op_opfamily_properties(eq_opr, idx_rel.rd_opfamily[idx_col], false, subArr(fpmeta.strats, i), lefttype, subArr(fpmeta.subtypes, i));
  }
  riinfo.fpmeta = fpmeta;
  MemoryContextSwitchTo(oldcxt);
}

/** Extract fields from a tuple into Datum/nulls arrays */
export function ri_ExtractValues(rel: RelationData, slot: TupleTableSlot, riinfo: RI_ConstraintInfo, rel_is_pk: boolean, vals: Arr<Datum>, nulls: Ptr): void {
  let attnums: Arr<number> = null;
  const isnull = [false];
  if (rel_is_pk) {
    attnums = riinfo.pk_attnums;
  } else {
    attnums = riinfo.fk_attnums;
  }
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    vals[i] = slot_getattr(slot, attnums[i], isnull);
    nulls.$m.i8[nulls.$o + i] = toInt8(isnull[0] ? 110 /* 'n' */ : 32 /* ' ' */);
  }
}

/**
 * Produce an error report
 *
 * If the failed constraint was on insert/update to the FK table,
 * we want the key names and values extracted from there, and the error
 * message to look like 'key blah is not present in PK'.
 * Otherwise, the attr names and values come from the PK table and the
 * message looks like 'key blah is still referenced from FK'.
 */
export function ri_ReportViolation(riinfo: RI_ConstraintInfo, pk_rel: RelationData, fk_rel: RelationData, violatorslot: TupleTableSlot, tupdesc: TupleDescData, queryno: number, is_restrict: boolean, partgone: boolean): never {
  let onfk: boolean = false;
  let attnums: Arr<number> = null;
  let rel_oid: Oid = 0;
  let aclresult: AclResult = 0;
  let has_perm: boolean = true;
  // Determine which relation to complain about.  If tupdesc wasn't passed
  // by caller, assume the violator tuple came from there.
  onfk = queryno === RI_PLAN_CHECK_LOOKUPPK;
  if (onfk) {
    attnums = riinfo.fk_attnums;
    rel_oid = fk_rel.rd_id;
    if (tupdesc === null) {
      tupdesc = fk_rel.rd_att;
    }
  } else {
    attnums = riinfo.pk_attnums;
    rel_oid = pk_rel.rd_id;
    if (tupdesc === null) {
      tupdesc = pk_rel.rd_att;
    }
  }
  // Check permissions- if the user does not have access to view the data in
  // any of the key columns then we don't include the errdetail() below.
  //
  // Check if RLS is enabled on the relation first.  If so, we don't return
  // any specifics to avoid leaking data.
  //
  // Check table-level permissions next and, failing that, column-level
  // privileges.
  //
  // When a partition at the referenced side is being detached/dropped, we
  // needn't check, since the user must be the table owner anyway.
  if (partgone) {
    has_perm = true;
  } else if (check_enable_rls(rel_oid, InvalidOid, true) !== RLS_ENABLED) {
    aclresult = pg_class_aclcheck(rel_oid, GetUserId(), 2n);
    if (aclresult !== ACLCHECK_OK) {
      // Try for column-level permissions
      for (let idx: number = 0; idx < riinfo.nkeys; idx++) {
        aclresult = pg_attribute_aclcheck(rel_oid, attnums[idx], GetUserId(), 2n);
        // No access to the key
        if (aclresult !== ACLCHECK_OK) {
          has_perm = false;
          break;
        }
      }
    }
  } else {
    has_perm = false;
  }
  const key_values = new StringInfoData();
  const key_names = new StringInfoData();
  if (has_perm) {
    // Get printable versions of the keys involved
    initStringInfo(key_names);
    initStringInfo(key_values);
    for (let idx: number = 0; idx < riinfo.nkeys; idx++) {
      const fnum: number = attnums[idx];
      const att: FormData_pg_attribute = TupleDescAttr(tupdesc, fnum - 1);
      let name: Ptr = null;
      let val: Ptr = null;
      let datum: Datum = 0;
      const isnull = [false];
      name = att.attname.data;
      datum = slot_getattr(violatorslot, fnum, isnull);
      if (!isnull[0]) {
        const foutoid = [0];
        const typisvarlena = [false];
        getTypeOutputInfo(att.atttypid, foutoid, typisvarlena);
        val = OidOutputFunctionCall(foutoid[0], datum);
      } else {
        val = $("null");
      }
      if (idx > 0) {
        appendStringInfoString(key_names, $(", "));
        appendStringInfoString(key_values, $(", "));
      }
      appendStringInfoString(key_names, name);
      appendStringInfoString(key_values, val);
    }
  }
  if (partgone) {
    throw ereport(21, $c, 3568, 'ri_ReportViolation')(errcode(50352322), errmsg("removing partition \"%s\" violates foreign key constraint \"%s\"", pk_rel.rd_rel.relname.data, riinfo.conname.data), errdetail("Key (%s)=(%s) is still referenced from table \"%s\".", key_names.data, key_values.data, fk_rel.rd_rel.relname.data), errtableconstraint(fk_rel, riinfo.conname.data));
  } else if (onfk) {
    throw ereport(21, $c, 3578, 'ri_ReportViolation')(errcode(50352322), errmsg("insert or update on table \"%s\" violates foreign key constraint \"%s\"", fk_rel.rd_rel.relname.data, riinfo.conname.data), has_perm ? errdetail("Key (%s)=(%s) is not present in table \"%s\".", key_names.data, key_values.data, pk_rel.rd_rel.relname.data) : errdetail("Key is not present in table \"%s\".", pk_rel.rd_rel.relname.data), errtableconstraint(fk_rel, riinfo.conname.data));
  } else if (is_restrict) {
    throw ereport(21, $c, 3591, 'ri_ReportViolation')(errcode(16777410), errmsg("update or delete on table \"%s\" violates RESTRICT setting of foreign key constraint \"%s\" on table \"%s\"", pk_rel.rd_rel.relname.data, riinfo.conname.data, fk_rel.rd_rel.relname.data), has_perm ? errdetail("Key (%s)=(%s) is referenced from table \"%s\".", key_names.data, key_values.data, fk_rel.rd_rel.relname.data) : errdetail("Key is referenced from table \"%s\".", fk_rel.rd_rel.relname.data), errtableconstraint(fk_rel, riinfo.conname.data));
  } else {
    throw ereport(21, $c, 3605, 'ri_ReportViolation')(errcode(50352322), errmsg("update or delete on table \"%s\" violates foreign key constraint \"%s\" on table \"%s\"", pk_rel.rd_rel.relname.data, riinfo.conname.data, fk_rel.rd_rel.relname.data), has_perm ? errdetail("Key (%s)=(%s) is still referenced from table \"%s\".", key_names.data, key_values.data, fk_rel.rd_rel.relname.data) : errdetail("Key is still referenced from table \"%s\".", fk_rel.rd_rel.relname.data), errtableconstraint(fk_rel, riinfo.conname.data));
  }
}

/**
 * ri_NullCheck -
 *
 * Determine the NULL state of all key values in a tuple
 *
 * Returns one of RI_KEYS_ALL_NULL, RI_KEYS_NONE_NULL or RI_KEYS_SOME_NULL.
 */
export function ri_NullCheck(tupDesc: TupleDescData, slot: TupleTableSlot, riinfo: RI_ConstraintInfo, rel_is_pk: boolean): number {
  let attnums: Arr<number> = null;
  let allnull: boolean = true;
  let nonenull: boolean = true;
  if (rel_is_pk) {
    attnums = riinfo.pk_attnums;
  } else {
    attnums = riinfo.fk_attnums;
  }
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    if (slot_attisnull(slot, attnums[i])) {
      nonenull = false;
    } else {
      allnull = false;
    }
  }
  if (allnull) {
    return RI_KEYS_ALL_NULL;
  }
  if (nonenull) {
    return RI_KEYS_NONE_NULL;
  }
  return RI_KEYS_SOME_NULL;
}

/**
 * ri_InitHashTables -
 *
 * Initialize our internal hash tables.
 */
export function ri_InitHashTables(): void {
  const ctl = new HASHCTL();
  ctl.keysize = 4;
  ctl.entrysize = RI_ConstraintInfo.$size, ctl.$entry = RI_ConstraintInfo;
  ri_constraint_cache = hash_create($("RI constraint cache"), 64n, ctl, HASH_ELEM | HASH_BLOBS);
  // Arrange to flush cache on pg_constraint, pg_amop or pg_cast changes
  CacheRegisterSyscacheCallback(CONSTROID, InvalidateConstraintCacheCallBack, 0);
  CacheRegisterSyscacheCallback(AMOPOPID, InvalidateConstraintCacheCallBack, 0);
  CacheRegisterSyscacheCallback(CASTSOURCETARGET, InvalidateConstraintCacheCallBack, 0);
  ctl.keysize = RI_QueryKey.$size;
  ctl.entrysize = sizeof(RI_QueryHashEntry), ctl.$entry = RI_QueryHashEntry;
  ri_query_cache = hash_create($("RI query cache"), 256n, ctl, HASH_ELEM | HASH_BLOBS);
  ctl.keysize = RI_CompareKey.$size;
  ctl.entrysize = sizeof(RI_CompareHashEntry), ctl.$entry = RI_CompareHashEntry;
  ri_compare_cache = hash_create($("RI compare cache"), 256n, ctl, HASH_ELEM | HASH_BLOBS);
}

/**
 * ri_FetchPreparedPlan -
 *
 * Lookup for a query key in our private hash table of prepared
 * and saved SPI execution plans. Return the plan if found or NULL.
 */
export function ri_FetchPreparedPlan(key: RI_QueryKey): _SPI_plan {
  let entry: RI_QueryHashEntry = null;
  let plan: _SPI_plan = null;
  // On the first call initialize the hashtable
  if (ri_query_cache === null) {
    ri_InitHashTables();
  }
  // Lookup for the key
  entry = hash_search(ri_query_cache, key, HASH_FIND, null);
  if (entry === null) {
    return null;
  }
  // Check whether the plan is still valid.  If it isn't, we don't want to
  // simply rely on plancache.c to regenerate it; rather we should start
  // from scratch and rebuild the query text too.  This is to cover cases
  // such as table/column renames.  We depend on the plancache machinery to
  // detect possible invalidations, though.
  //
  // CAUTION: this check is only trustworthy if the caller has already
  // locked both FK and PK rels.
  plan = entry.plan;
  if (plan !== null && SPI_plan_is_valid(plan)) {
    return plan;
  }
  // Otherwise, detach the stale plan from the entry so that the caller's
  // replacement can be hashed under the same key, and free it if we can.
  //
  // We can't if an RI check further up the stack is executing this very
  // plan.  The check's query can run user-defined code (a cast function
  // applied to the FK values, or a trigger fired by a cascaded update or
  // delete, say) whose DML fires another RI check for the same constraint,
  // and hence the same query key, before the outer SPI_execute_snapshot()
  // returns.  If the plan has been invalidated in between, freeing it here
  // would pull the SPIPlan out from under the outer _SPI_execute_plan(). So
  // in that case queue it on ri_plan_dead_list, to be freed once no check
  // is executing it any more.
  entry.plan = null;
  if (plan) {
    if (!ri_PlanIsExecuting(plan)) {
      SPI_freeplan(plan);
    } else {
      const oldcxt: MemoryContextData = MemoryContextSwitchTo(TopMemoryContext);
      ri_plan_dead_list = lappend(ri_plan_dead_list, plan);
      MemoryContextSwitchTo(oldcxt);
    }
  }
  return null;
}

/**
 * ri_HashPreparedPlan -
 *
 * Add another plan to our private SPI query plan hashtable.
 */
export function ri_HashPreparedPlan(key: RI_QueryKey, plan: _SPI_plan): void {
  let entry: RI_QueryHashEntry = null;
  const found = [false];
  // On the first call initialize the hashtable
  if (ri_query_cache === null) {
    ri_InitHashTables();
  }
  // Add the new plan.  We might be overwriting an entry previously found
  // invalid by ri_FetchPreparedPlan.
  entry = hash_search(ri_query_cache, key, HASH_ENTER, found);
  entry.plan = plan;
}

/**
 * ri_PushExecutingPlan -
 *
 * Record that ri_PerformCheck() is about to execute plan.  Returns the depth
 * of the stack before the push; the caller pops by setting
 * ri_executing_depth back to it when SPI_execute_snapshot() returns or
 * throws an error.
 */
export function ri_PushExecutingPlan(plan: _SPI_plan): number {
  const depth: number = ri_executing_depth;
  if (ri_executing_depth >= ri_executing_maxdepth) {
    const newmax: number = 8 > ri_executing_maxdepth * 2 ? 8 : ri_executing_maxdepth * 2;
    if (ri_executing_plans === null) {
      ri_executing_plans = newArray(newmax, null);
    } else {
      ri_executing_plans = reallocArr(ri_executing_plans, "ptr", newmax * 8);
    }
    ri_executing_maxdepth = newmax;
  }
  ri_executing_plans[ri_executing_depth++] = plan;
  return depth;
}

/**
 * ri_PlanIsExecuting -
 *
 * Is plan being executed by an ri_PerformCheck() call in progress?  The
 * stack is as deep as RI checks nest, so a linear scan is fine.
 */
export function ri_PlanIsExecuting(plan: _SPI_plan): boolean {
  for (let i: number = 0; i < ri_executing_depth; i++) {
    if (ri_executing_plans[i] === plan) {
      return true;
    }
  }
  return false;
}

/**
 * ri_FreeDeadPlans -
 *
 * Free the plans queued on ri_plan_dead_list that no RI check is executing
 * any more, keeping the others queued.  With the stack empty, that is all of
 * them.
 */
export function ri_FreeDeadPlans(): void {
  let plans: List = ri_plan_dead_list;
  let lc: ListCell = null;
  // Detach the list from the static before freeing, so that an error while
  // freeing a plan does not leave a dangling pointer to a half-freed plan
  // in it.  Not expected, but we may be called from the abort path, where
  // no further cleanup pass would come to fix that up.
  ri_plan_dead_list = null;
  for (let lc__state = { l: plans, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const plan: _SPI_plan = lc.ptr_value;
    if (ri_PlanIsExecuting(plan)) {
      continue;
    }
    SPI_freeplan(plan);
    plans = lc__state.l = list_delete_nth_cell(plans, lc__state.i--);
  }
  // Put back whatever is still executing, if any.
  ri_plan_dead_list = plans;
}

/**
 * ri_KeysEqual -
 *
 * Check if all key values in OLD and NEW are "equivalent":
 * For normal FKs we check for equality.
 * For temporal FKs we check that the PK side is a superset of its old value,
 * or the FK side is a subset of its old value.
 *
 * Note: at some point we might wish to redefine this as checking for
 * "IS NOT DISTINCT" rather than "=", that is, allow two nulls to be
 * considered equal.  Currently there is no need since all callers have
 * previously found at least one of the rows to contain no nulls.
 */
export function ri_KeysEqual(rel: RelationData, oldslot: TupleTableSlot, newslot: TupleTableSlot, riinfo: RI_ConstraintInfo, rel_is_pk: boolean): boolean {
  let attnums: Arr<number> = null;
  if (rel_is_pk) {
    attnums = riinfo.pk_attnums;
  } else {
    attnums = riinfo.fk_attnums;
  }
  // XXX: could be worthwhile to fetch all necessary attrs at once
  for (let i: number = 0; i < riinfo.nkeys; i++) {
    let oldvalue: Datum = 0;
    let newvalue: Datum = 0;
    const isnull = [false];
    // Get one attribute's oldvalue. If it is NULL - they're not equal.
    oldvalue = slot_getattr(oldslot, attnums[i], isnull);
    if (isnull[0]) {
      return false;
    }
    // Get one attribute's newvalue. If it is NULL - they're not equal.
    newvalue = slot_getattr(newslot, attnums[i], isnull);
    if (isnull[0]) {
      return false;
    }
    if (rel_is_pk) {
      // If we are looking at the PK table, then do a bytewise
      // comparison.  We must propagate PK changes if the value is
      // changed to one that "looks" different but would compare as
      // equal using the equality operator.  This only makes a
      // difference for ON UPDATE CASCADE, but for consistency we treat
      // all changes to the PK the same.
      const att: CompactAttribute = TupleDescCompactAttr(oldslot.tts_tupleDescriptor, attnums[i] - 1);
      if (!datum_image_eq(oldvalue, newvalue, att.attbyval, att.attlen)) {
        return false;
      }
    } else {
      let eq_opr: Oid = 0;
      // When comparing the PERIOD columns we can skip the check
      // whenever the referencing column stayed equal or shrank, so test
      // with the contained-by operator instead.
      if (riinfo.hasperiod && i === riinfo.nkeys - 1) {
        eq_opr = riinfo.period_contained_by_oper;
      } else {
        eq_opr = riinfo.ff_eq_oprs[i];
      }
      // For the FK table, compare with the appropriate equality
      // operator.  Changes that compare equal will still satisfy the
      // constraint after the update.
      if (!ri_CompareWithCast(eq_opr, attnumTypeId(rel, attnums[i]), attnumCollationId(rel, attnums[i]), newvalue, oldvalue)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * ri_CompareWithCast -
 *
 * Call the appropriate comparison operator for two values.
 * Normally this is equality, but for the PERIOD part of foreign keys
 * it is ContainedBy, so the order of lhs vs rhs is significant.
 * See below for how the collation is applied.
 *
 * NB: we have already checked that neither value is null.
 */
export function ri_CompareWithCast(eq_opr: Oid, typeid: Oid, collid: Oid, lhs: Datum, rhs: Datum): boolean {
  const entry: RI_CompareHashEntry = ri_HashCompareOp(eq_opr, typeid);
  // Do we need to cast the values?
  if (entry.cast_func_finfo.fn_oid !== 0) {
    const castfunc: Oid = entry.cast_func_finfo.fn_oid;
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(ProcedureRelationId, castfunc, GetUserId(), 128n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_FUNCTION, get_func_name(castfunc));
    }
    if (object_access_hook) {
      RunFunctionExecuteHook(castfunc);
    }
    lhs = FunctionCall3Coll(entry.cast_func_finfo, 0, lhs, Int32GetDatum(-1), BoolGetDatum(false));
    // typmod
    // implicit coercion
    rhs = FunctionCall3Coll(entry.cast_func_finfo, 0, rhs, Int32GetDatum(-1), BoolGetDatum(false));
    // typmod
    // implicit coercion
  }
  // Apply the comparison operator.
  //
  // Note: This function is part of a call stack that determines whether an
  // update to a row is significant enough that it needs checking or action
  // on the other side of a foreign-key constraint.  Therefore, the
  // comparison here would need to be done with the collation of the *other*
  // table.  For simplicity (e.g., we might not even have the other table
  // open), we'll use our own collation.  This is fine because we require
  // that both collations have the same notion of equality (either they are
  // both deterministic or else they are both the same).
  //
  // With range/multirangetypes, the collation of the base type is stored as
  // part of the rangetype (pg_range.rngcollation), and always used, so
  // there is no danger of inconsistency even using a non-equals operator.
  // But if we support arbitrary types with PERIOD, we should perhaps just
  // always force a re-check.
  return DatumGetBool(FunctionCall2Coll(entry.eq_opr_finfo, collid, lhs, rhs));
}

/**
 * ri_HashCompareOp -
 *
 * See if we know how to compare two values, and create a new hash entry
 * if not.
 */
export function ri_HashCompareOp(eq_opr: Oid, typeid: Oid): RI_CompareHashEntry {
  let entry: RI_CompareHashEntry = null;
  const found = [false];
  // On the first call initialize the hashtable
  if (ri_compare_cache === null) {
    ri_InitHashTables();
  }
  const key = new RI_CompareKey();
  // Find or create a hash entry.  Note we're assuming RI_CompareKey
  // contains no struct padding.
  key.eq_opr = eq_opr;
  key.typeid = typeid;
  entry = hash_search(ri_compare_cache, key, HASH_ENTER, found);
  if (!found[0]) {
    entry.valid = false;
  }
  // If not already initialized, do so.  Since we'll keep this hash entry
  // for the life of the backend, put any subsidiary info for the function
  // cache structs into TopMemoryContext.
  if (!entry.valid) {
    const lefttype = [0];
    const righttype = [0];
    const castfunc = [0];
    let pathtype: CoercionPathType = 0;
    // We always need to know how to call the equality operator
    fmgr_info_cxt(get_opcode(eq_opr), entry.eq_opr_finfo, TopMemoryContext);
    // If we chose to use a cast from FK to PK type, we may have to apply
    // the cast function to get to the operator's input type.
    //
    // XXX eventually it would be good to support array-coercion cases
    // here and in ri_CompareWithCast().  At the moment there is no point
    // because cases involving nonidentical array types will be rejected
    // at constraint creation time.
    //
    // XXX perhaps also consider supporting CoerceViaIO?  No need at the
    // moment since that will never be generated for implicit coercions.
    op_input_types(eq_opr, lefttype, righttype);
    if (typeid === lefttype[0]) {
      castfunc[0] = InvalidOid; // simplest case
    } else {
      pathtype = find_coercion_pathway(lefttype[0], typeid, COERCION_IMPLICIT, castfunc);
      if (pathtype !== COERCION_PATH_FUNC && pathtype !== COERCION_PATH_RELABELTYPE) {
        // The declared input type of the eq_opr might be a
        // polymorphic type such as ANYARRAY or ANYENUM, or other
        // special cases such as RECORD; find_coercion_pathway
        // currently doesn't subsume these special cases.
        if (!IsBinaryCoercible(typeid, lefttype[0])) {
          throw elog(21, $c, 4115, 'ri_HashCompareOp')("no conversion function from %s to %s", format_type_be(typeid), format_type_be(lefttype[0]));
        }
      }
    }
    if (castfunc[0] !== 0) {
      fmgr_info_cxt(castfunc[0], entry.cast_func_finfo, TopMemoryContext);
    } else {
      entry.cast_func_finfo.fn_oid = InvalidOid;
    }
    entry.valid = true;
  }
  return entry;
}

/**
 * Given a trigger function OID, determine whether it is an RI trigger,
 * and if so whether it is attached to PK or FK relation.
 */
export function RI_FKey_trigger_type(tgfoid: Oid): number {
  switch (tgfoid) {
    case F_RI_FKEY_CASCADE_DEL:
    case F_RI_FKEY_CASCADE_UPD:
    case F_RI_FKEY_RESTRICT_DEL:
    case F_RI_FKEY_RESTRICT_UPD:
    case F_RI_FKEY_SETNULL_DEL:
    case F_RI_FKEY_SETNULL_UPD:
    case F_RI_FKEY_SETDEFAULT_DEL:
    case F_RI_FKEY_SETDEFAULT_UPD:
    case F_RI_FKEY_NOACTION_DEL:
    case F_RI_FKEY_NOACTION_UPD:
      return RI_TRIGGER_PK;
    case F_RI_FKEY_CHECK_INS:
    case F_RI_FKEY_CHECK_UPD:
      return RI_TRIGGER_FK;
  }
  return RI_TRIGGER_NONE;
}

/**
 * AtEOXact_RI
 *   End-of-transaction cleanup for referential integrity.
 *
 * This releases objects that were detached from the RI caches during the
 * transaction but could not be freed on the spot, because an RI check
 * further up the stack might still have been using them:
 *
 * - fast-path metadata detached by InvalidateConstraintCacheCallBack(),
 *   queued on ri_fpmeta_dead_list;
 *
 * - SPI plans found invalid by ri_FetchPreparedPlan() while a check was
 *   executing them, queued on ri_plan_dead_list.  These are normally freed
 *   as soon as the check executing them finishes; we only see them here if
 *   an error interrupted that check and no later check finished normally in
 *   the transaction.
 *
 * Here no RI check can be in progress, so both can be released.  The
 * release is the same on the commit and the abort path; isCommit only
 * decides whether we can assert that the stack of executing plans is empty.
 *
 * There is no AtEOSubXact_RI() counterpart.  Nothing here is scoped to a
 * subtransaction: a detached object stays reachable from its dead list
 * whichever subtransaction detached it, and a check using one may be
 * running at an outer level, so releasing at subtransaction end would be
 * unsafe as well as unnecessary.
 */
export function AtEOXact_RI(isCommit: boolean): void {
  while (ri_fpmeta_dead_list !== null) {
    const dead: FastPathMeta = ri_fpmeta_dead_list;
    ri_fpmeta_dead_list = dead.next_dead;
    pfree(dead);
  }
  // No RI check can be in progress here, so clear the stack.  On commit it
  // must be empty already, since ri_PerformCheck() pops its plan whether
  // the query returns or throws.  On abort it may not be, because a FATAL
  // error skips those pops.
  ri_executing_depth = 0;
  if (ri_plan_dead_list !== null) {
    ri_FreeDeadPlans();
  }
}
