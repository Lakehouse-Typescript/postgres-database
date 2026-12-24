// relcache.c
//   POSTGRES relation descriptor cache code
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/utils/cache/relcache.c
import { heap_attisnull, heap_copytuple, heap_freetuple } from '../../access/common/heaptuple.ts';
import { attoptions_get_version, extractRelOptions } from '../../access/common/reloptions.ts';
import { ScanKeyInit } from '../../access/common/scankey.ts';
import { CreateTemplateTupleDesc, CreateTupleDescCopy, FreeTupleDesc, TupleDescFinalize, TupleDescGetAttrVersion, TupleDescSetAttrVersion, TupleDescSetVersion, equalTupleDescs, populate_compact_attribute } from '../../access/common/tupdesc.ts';
import { GetHeapamTableAmRoutine } from '../../access/heap/heapam_handler.ts';
import { GetIndexAmRoutine } from '../../access/index/amapi.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../../access/index/genam.ts';
import { index_close, index_opclass_options, index_open } from '../../access/index/indexam.ts';
import { table_close, table_open } from '../../access/table/table.ts';
import { GetTableAmRoutine } from '../../access/table/tableamapi.ts';
import { ParallelWorkerNumber } from '../../access/transam/parallel.ts';
import { CommandCounterIncrement, GetCurrentSubTransactionId, GetCurrentTransactionId, IsTransactionState } from '../../access/transam/xact.ts';
import { wal_level } from '../../access/transam/xlog.ts';
import { GetNewRelFileNumber, HasVersionedAttributes, IsCatalogNamespace, IsCatalogRelation, IsSharedRelation } from '../../catalog/catalog.ts';
import { CheckAttributeVersions, binary_upgrade_next_heap_pg_class_relfilenumber, set_binary_upgrade_next_heap_pg_class_relfilenumber } from '../../catalog/heap.ts';
import { binary_upgrade_next_index_pg_class_relfilenumber, set_binary_upgrade_next_index_pg_class_relfilenumber } from '../../catalog/index.ts';
import { CatalogTupleUpdate } from '../../catalog/indexing.ts';
import { GetTempNamespaceProcNumber, isTempOrTempToastNamespace } from '../../catalog/namespace.ts';
import { get_partition_ancestors } from '../../catalog/partition.ts';
import { DeconstructFkConstraintRow, extractNotNullColumn } from '../../catalog/pg_constraint.ts';
import { GetAllTablesPublications, GetRelationExcludedPublications, GetRelationIncludedPublications, GetSchemaPublications, is_publishable_relation } from '../../catalog/pg_publication.ts';
import { RelFileLocatorSkippingWAL, RelationCreateStorage, RelationDropStorage } from '../../catalog/storage.ts';
import { RelationBuildRowSecurity } from '../../commands/policy.ts';
import { pub_contains_invalid_column, pub_rf_contains_invalid_column } from '../../commands/publicationcmds.ts';
import { FreeTriggerDesc, RelationBuildTriggers } from '../../commands/trigger.ts';
import { bms_add_member, bms_copy, bms_free } from '../../nodes/bitmapset.ts';
import { copyObjectImpl } from '../../nodes/copyfuncs.ts';
import { equal } from '../../nodes/equalfuncs.ts';
import { lappend, lappend_oid, lcons, list_concat_unique_oid, list_copy, list_difference_oid, list_free, list_free_deep, list_oid_cmp, list_sort } from '../../nodes/list.ts';
import { makeConst, make_ands_implicit } from '../../nodes/makefuncs.ts';
import { exprCollation, exprType, exprTypmod, fix_opfuncids } from '../../nodes/nodeFuncs.ts';
import { stringToNode } from '../../nodes/read.ts';
import { canonicalize_qual } from '../../optimizer/prep/prepqual.ts';
import { eval_const_expressions } from '../../optimizer/util/clauses.ts';
import { pull_varattnos } from '../../optimizer/util/var.ts';
import { XLogLogicalInfo } from '../../replication/logical/logicalctl.ts';
import { setRuleCheckAsUser } from '../../rewrite/rewriteDefine.ts';
import { AllocateDir, AllocateFile, FreeDir, FreeFile, ReadDirExtended } from '../../storage/file/fd.ts';
import { LockRelationOid, RelationInitLockInfo, UnlockRelationOid, UnlockTuple } from '../../storage/lmgr/lmgr.ts';
import { LWLockAcquire, LWLockRelease, MainLWLockArray } from '../../storage/lmgr/lwlock.ts';
import { smgrclose, smgrdounlinkall, smgropen, smgrreleaseall } from '../../storage/smgr/smgr.ts';
import { pgstat_unlink_relation } from '../activity/pgstat_relation.ts';
import { array_get_element } from '../adt/arrayfuncs.ts';
import { datumCopy } from '../adt/datum.ts';
import { namestrcpy } from '../adt/name.ts';
import { text_to_cstring } from '../adt/varlena.ts';
import { CreateCacheMemoryContext } from './catcache.ts';
import { AcceptInvalidationMessages, CacheInvalidateRelcache } from './inval.ts';
import { get_attname, get_attoptions, get_namespace_name, get_op_opfamily_strategy, get_opcode, get_rel_namespace } from './lsyscache.ts';
import { RelationMapInitialize, RelationMapInitializePhase2, RelationMapInitializePhase3, RelationMapInvalidateAll, RelationMapOidToFilenumber, RelationMapUpdateMap } from './relmapper.ts';
import { InitCatalogCachePhase2, RelationSupportsSysCache, ReleaseSysCache, SearchSysCache1, SearchSysCacheLockedCopy1 } from './syscache.ts';
import { err_generic_string, errcode, errcode_for_file_access, errdetail, errmsg, errmsg_internal } from '../error/elog.ts';
import { pg_detoast_datum } from '../fmgr/fmgr.ts';
import { DatabasePath, IsBinaryUpgrade, MyDatabaseId, MyDatabaseTableSpace, MyProcNumber, MyProcPid, ParallelLeaderProcNumber } from '../init/globals.ts';
import { Mode } from '../init/miscinit.ts';
import { CacheMemoryContext, MemoryContextDelete, MemoryContextDeleteChildren, MemoryContextSetIdentifier, MemoryContextSetParent, MemoryContextStrdup } from '../mmgr/mcxt.ts';
import { CurrentResourceOwner, ResourceOwnerEnlarge, ResourceOwnerForget, ResourceOwnerRemember } from '../resowner/resowner.ts';
import { GetNonHistoricCatalogSnapshot, HistoricSnapshotActive, RegisterSnapshot, UnregisterSnapshot } from '../time/snapmgr.ts';
import { psprintf } from '../../../common/psprintf.ts';
import { HEAPTUPLESIZE, HeapTupleData } from '../../../include/access/htup.ts';
import { HeapTupleHeaderData } from '../../../include/access/htup_details.ts';
import { GETSTRUCT, HeapTupleHeaderGetXmin, HeapTupleHeaderSetXmin, fastgetattr, heap_getattr } from '../../../include/access/htup_details.inline.ts';
import { InvalidMultiXactId } from '../../../include/access/multixact.ts';
import { ScanKeyData } from '../../../include/access/skey.ts';
import { BTEqualStrategyNumber, BTGreaterStrategyNumber, InvalidStrategy } from '../../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../../include/access/sysattr.ts';
import { table_relation_set_new_filelocator } from '../../../include/access/tableam.inline.ts';
import { InvalidTransactionId } from '../../../include/access/transam.ts';
import { ATTNULLABLE_INVALID, ATTNULLABLE_UNKNOWN, ATTNULLABLE_VALID, AttrDefault, ConstrCheck, TupleConstr } from '../../../include/access/tupdesc.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../../include/access/tupdesc.inline.ts';
import { AttrMissing } from '../../../include/access/tupdesc_details.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA } from '../../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../../include/access/xlogdefs.ts';
import { InvalidSubTransactionId, TopSubTransactionId, int2vector, oidvector } from '../../../include/c.ts';
import { FormData_pg_am } from '../../../include/catalog/pg_am.ts';
import { HEAP_TABLE_AM_OID } from '../../../include/catalog/pg_am_d.ts';
import { FormData_pg_amproc } from '../../../include/catalog/pg_amproc.ts';
import { AccessMethodProcedureIndexId, AccessMethodProcedureRelationId, Anum_pg_amproc_amprocfamily, Anum_pg_amproc_amproclefttype, Anum_pg_amproc_amprocrighttype } from '../../../include/catalog/pg_amproc_d.ts';
import { FormData_pg_attrdef } from '../../../include/catalog/pg_attrdef.ts';
import { Anum_pg_attrdef_adbin, Anum_pg_attrdef_adrelid, AttrDefaultIndexId, AttrDefaultRelationId } from '../../../include/catalog/pg_attrdef_d.ts';
import { ATTRIBUTE_FIXED_PART_SIZE, FormData_pg_attribute } from '../../../include/catalog/pg_attribute.ts';
import { ATTRIBUTE_GENERATED_STORED, ATTRIBUTE_GENERATED_VIRTUAL, Anum_pg_attribute_attmissingval, Anum_pg_attribute_attnum, Anum_pg_attribute_attoptions, Anum_pg_attribute_attrelid, AttributeRelationId, AttributeRelation_Rowtype_Id, AttributeRelidNumIndexId, Natts_pg_attribute } from '../../../include/catalog/pg_attribute_d.ts';
import { AuthMemMemRoleIndexId, AuthMemRelationId, AuthMemRelation_Rowtype_Id, Natts_pg_auth_members } from '../../../include/catalog/pg_auth_members_d.ts';
import { AuthIdOidIndexId, AuthIdRelationId, AuthIdRelation_Rowtype_Id, AuthIdRolnameIndexId, BOOTSTRAP_SUPERUSERID, Natts_pg_authid } from '../../../include/catalog/pg_authid_d.ts';
import { CLASS_TUPLE_SIZE, FormData_pg_class } from '../../../include/catalog/pg_class.ts';
import { Anum_pg_class_oid, ClassOidIndexId, Natts_pg_class, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED, REPLICA_IDENTITY_DEFAULT, REPLICA_IDENTITY_INDEX, REPLICA_IDENTITY_NOTHING, RelationRelationId, RelationRelation_Rowtype_Id } from '../../../include/catalog/pg_class_d.ts';
import { FormData_pg_constraint } from '../../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_conexclop, Anum_pg_constraint_conrelid, CONSTRAINT_CHECK, CONSTRAINT_EXCLUSION, CONSTRAINT_FOREIGN, CONSTRAINT_NOTNULL, CONSTRAINT_PRIMARY, CONSTRAINT_UNIQUE, ConstraintRelationId, ConstraintRelidTypidNameIndexId } from '../../../include/catalog/pg_constraint_d.ts';
import { DatabaseNameIndexId, DatabaseOidIndexId, DatabaseRelationId, DatabaseRelation_Rowtype_Id, Natts_pg_database } from '../../../include/catalog/pg_database_d.ts';
import { FormData_pg_index } from '../../../include/catalog/pg_index.ts';
import { Anum_pg_index_indclass, Anum_pg_index_indcollation, Anum_pg_index_indexprs, Anum_pg_index_indoption, Anum_pg_index_indpred, Anum_pg_index_indrelid, IndexIndrelidIndexId, IndexRelationId, IndexRelidIndexId, Natts_pg_index } from '../../../include/catalog/pg_index_d.ts';
import { PG_CATALOG_NAMESPACE } from '../../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_opclass } from '../../../include/catalog/pg_opclass.ts';
import { Anum_pg_opclass_oid, INT2_BTREE_OPS_OID, OID_BTREE_OPS_OID, OpclassOidIndexId, OperatorClassRelationId } from '../../../include/catalog/pg_opclass_d.ts';
import { Natts_pg_parameter_acl, ParameterAclOidIndexId, ParameterAclParnameIndexId, ParameterAclRelationId, ParameterAclRelation_Rowtype_Id } from '../../../include/catalog/pg_parameter_acl_d.ts';
import { Natts_pg_proc, ProcedureRelationId, ProcedureRelation_Rowtype_Id } from '../../../include/catalog/pg_proc_d.ts';
import { FormData_pg_publication, PublicationDesc } from '../../../include/catalog/pg_publication.ts';
import { FormData_pg_rewrite } from '../../../include/catalog/pg_rewrite.ts';
import { Anum_pg_rewrite_ev_action, Anum_pg_rewrite_ev_class, Anum_pg_rewrite_ev_qual, RewriteRelRulenameIndexId, RewriteRelationId } from '../../../include/catalog/pg_rewrite_d.ts';
import { Natts_pg_shseclabel, SharedSecLabelObjectIndexId, SharedSecLabelRelationId, SharedSecLabelRelation_Rowtype_Id } from '../../../include/catalog/pg_shseclabel_d.ts';
import { FormData_pg_statistic_ext } from '../../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxrelid, StatisticExtRelationId, StatisticExtRelidIndexId } from '../../../include/catalog/pg_statistic_ext_d.ts';
import { Natts_pg_subscription, SubscriptionRelation_Rowtype_Id } from '../../../include/catalog/pg_subscription_d.ts';
import { GLOBALTABLESPACE_OID } from '../../../include/catalog/pg_tablespace_d.ts';
import { TriggerRelationId, TriggerRelidNameIndexId } from '../../../include/catalog/pg_trigger_d.ts';
import { Natts_pg_type, OIDOID, RECORDOID, TypeRelationId, TypeRelation_Rowtype_Id } from '../../../include/catalog/pg_type_d.ts';
import { AMOID, INDEXRELID, PUBLICATIONOID, RELOID } from '../../../include/catalog/syscache_ids.ts';
import { pg_cmp_s16 } from '../../../include/common/int.inline.ts';
import { InvalidRelFileNumber } from '../../../include/common/relpath.ts';
import { FmgrInfo } from '../../../include/fmgr.ts';
import { BootstrapProcessing } from '../../../include/miscadmin.ts';
import { CMD_SELECT, T_ForeignKeyCacheInfo } from '../../../include/nodes/nodes.ts';
import { ListCell } from '../../../include/nodes/pg_list.ts';
import { list_last_cell, list_length } from '../../../include/nodes/pg_list.inline.ts';
import { InvalidOid, PG_DIAG_COLUMN_NAME, PG_DIAG_CONSTRAINT_NAME, PG_DIAG_SCHEMA_NAME, PG_DIAG_TABLE_NAME } from '../../../include/postgres_ext.ts';
import { RewriteRule, RuleLock } from '../../../include/rewrite/prs2lock.ts';
import { ItemPointerData } from '../../../include/storage/itemptr.ts';
import { AccessShareLock, InplaceUpdateTupleLock, RowExclusiveLock } from '../../../include/storage/lockdefs.ts';
import { LWLockPadded, LW_EXCLUSIVE } from '../../../include/storage/lwlock.ts';
import { RelFileLocator } from '../../../include/storage/relfilelocator.ts';
import { ENOENT } from '../../../include/system.ts';
import { ArrayType } from '../../../include/utils/array.ts';
import { ERROR, LOG, WARNING } from '../../../include/utils/elog.ts';
import { F_HEAP_TABLEAM_HANDLER, F_INT2GT, F_OIDEQ } from '../../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_REMOVE, HASH_SEQ_STATUS } from '../../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../../include/utils/palloc.inline.ts';
import { ForeignKeyCacheInfo, RelationData, StdRdOptions, ViewOptions } from '../../../include/utils/rel.ts';
import { RelationCloseSmgr } from '../../../include/utils/rel.inline.ts';
import { INDEX_ATTR_BITMAP_HOT_BLOCKING, INDEX_ATTR_BITMAP_IDENTITY_KEY, INDEX_ATTR_BITMAP_KEY, INDEX_ATTR_BITMAP_PRIMARY_KEY, INDEX_ATTR_BITMAP_SUMMARIZED } from '../../../include/utils/relcache.ts';
import { AssertCouldGetRelation } from '../../../include/utils/relcache.inline.ts';
import { RELEASE_PRIO_RELCACHE_REFS, RESOURCE_RELEASE_BEFORE_LOCKS, ResourceOwnerDesc } from '../../../include/utils/resowner.ts';
import { $, Arr, Datum, Layout, Ptr, Struct, alignDown, allocArr, allocArray, allocObjs, allocSome, arrAt, charArray, copyAs, copyNumbers, elemAt, firstOf, makeNode, memcpy, newArray, newBytes, numbers, rawOf, readI32, reallocArr, reallocOf, scalarBox, setPlain, sizeof, struct, structArray, subArr, toInt16, typed } from '../../../runtime/c.ts';
import { DatumGetPointer, Int16GetDatum, ObjectIdGetDatum, VARSIZE, tupleBytes } from '../../../runtime/datum.ts';
import { elog, ereport } from '../../../runtime/error.ts';
import { hash_create, hash_search, hash_seq_init, hash_seq_search, hash_seq_term } from '../../../runtime/hash.ts';
import { rename, unlink } from '../../../runtime/io.ts';
import { errno, strcmp, strlen, strspn } from '../../../runtime/libc.ts';
import { AllocSetContextCreateInternal, MemoryContextAlloc, palloc, pfree } from '../../../runtime/memory.ts';
import { pg_snprintf } from '../../../runtime/printf.ts';
import { pg_qsort } from '../../../runtime/sort.ts';
import { fread, fwrite } from '../../../runtime/stdio.ts';
import type { amoptions_function } from '../../../include/access/amapi.ts';
import type { AttrNumber } from '../../../include/access/attnum.ts';
import type { SysScanDescData } from '../../../include/access/relscan.ts';
import type { StrategyNumber } from '../../../include/access/stratnum.ts';
import type { CompactAttribute, TupleDescData } from '../../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../../include/access/xlogdefs.ts';
import type { MultiXactId, RegProcedure, SubTransactionId, TransactionId } from '../../../include/c.ts';
import type { RelFileNumber } from '../../../include/common/relpath.ts';
import type { Bitmapset } from '../../../include/nodes/bitmapset.ts';
import type { MemoryContextData } from '../../../include/nodes/memnodes.ts';
import type { Node } from '../../../include/nodes/nodes.ts';
import type { ForBothState, ForEachState, List } from '../../../include/nodes/pg_list.ts';
import type { Expr } from '../../../include/nodes/primnodes.ts';
import type { PgStat_TableStatus } from '../../../include/pgstat.ts';
import type { Oid } from '../../../include/postgres_ext.ts';
import type { RowSecurityDesc, RowSecurityPolicy } from '../../../include/rewrite/rowsecurity.ts';
import type { SMgrRelationData } from '../../../include/storage/smgr.ts';
import type { DIR, dirent } from '../../../include/system.ts';
import type { PartitionKeyData } from '../../../include/utils/partcache.ts';
import type { IndexAttrBitmapKind } from '../../../include/utils/relcache.ts';
import type { ResourceOwnerData } from '../../../include/utils/resowner.ts';
import type { SnapshotData } from '../../../include/utils/snapshot.ts';
import type { HTAB } from '../../../runtime/hash.ts';
import type { FILE } from '../../../runtime/stdio.ts';

export const INITRELCACHESIZE = 400;
export const RELCACHE_INIT_FILEMAGIC = 5714534;
export const NUM_CRITICAL_SHARED_RELS = 6;
export const NUM_CRITICAL_SHARED_INDEXES = 8;
export const NUM_CRITICAL_LOCAL_RELS = 4;
export const NUM_CRITICAL_LOCAL_INDEXES = 7;

/**
 *   Hash tables that index the relation cache
 *
 *   We used to index the cache by both name and OID, but now there
 *   is only an index by OID.
 */
export class RelIdCacheEnt extends Struct {
  reloid: Oid = 0;
  reldesc: RelationData = null;
  $copy(s: any): void { this.reloid = s.reloid; this.reldesc = s.reldesc; }
  $clear(): void { this.reloid = 0; this.reldesc = null; }
  static at(p: RelIdCacheEnt, i: number): RelIdCacheEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["reloid", 0, "u32", 0], ["reldesc", 8, "ptr", 0]];
}

/**
 * in_progress_list is a stack of ongoing RelationBuildDesc() calls.  CREATE
 * INDEX CONCURRENTLY makes catalog changes under ShareUpdateExclusiveLock.
 * It critically relies on each backend absorbing those changes no later than
 * next transaction start.  Hence, RelationBuildDesc() loops until it finishes
 * without accepting a relevant invalidation.  (Most invalidation consumers
 * don't do this.)
 */
export class InProgressEnt extends Struct {
  /** OID of relation being built */
  reloid: Oid = 0;
  /** whether an invalidation arrived for it */
  invalidated: boolean = false;
  $copy(s: any): void { this.reloid = s.reloid; this.invalidated = s.invalidated; }
  $clear(): void { this.reloid = 0; this.invalidated = false; }
  static at(p: InProgressEnt, i: number): InProgressEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 8;
  static $layout: Layout = [["reloid", 0, "u32", 0], ["invalidated", 4, "bool", 0]];
}

/**
 * Special cache for opclass-related information
 *
 * Note: only default support procs get cached, ie, those with
 * lefttype = righttype = opcintype.
 */
export class OpClassCacheEnt extends Struct {
  /** lookup key: OID of opclass */
  opclassoid: Oid = 0;
  /** set true after successful fill-in */
  valid: boolean = false;
  /** max # of support procs (from pg_am) */
  numSupport: StrategyNumber = 0;
  /** OID of opclass's family */
  opcfamily: Oid = 0;
  /** OID of opclass's declared input type */
  opcintype: Oid = 0;
  /** OIDs of support procedures */
  supportProcs: Arr<RegProcedure> = null;
  $copy(s: any): void { this.opclassoid = s.opclassoid; this.valid = s.valid; this.numSupport = s.numSupport; this.opcfamily = s.opcfamily; this.opcintype = s.opcintype; this.supportProcs = s.supportProcs; }
  $clear(): void { this.opclassoid = 0; this.valid = false; this.numSupport = 0; this.opcfamily = 0; this.opcintype = 0; this.supportProcs = null; }
  static at(p: OpClassCacheEnt, i: number): OpClassCacheEnt { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 24;
  static $layout: Layout = [["opclassoid", 0, "u32", 0], ["valid", 4, "bool", 0], ["numSupport", 6, "u16", 0], ["opcfamily", 8, "u32", 0], ["opcintype", 12, "u32", 0], ["supportProcs", 16, "ptr", 0]];
}

/** For error reports. */
const $c = 'relcache.c';

// INTERFACE ROUTINES
//   RelationCacheInitialize      - initialize relcache (to empty)
//   RelationCacheInitializePhase2  - initialize shared-catalog entries
//   RelationCacheInitializePhase3  - finish initializing relcache
//   RelationIdGetRelation      - get a reldesc by relation id
//   RelationClose          - close an open relation
//
// NOTES
//   The following code contains many undocumented hacks.  Please be
//   careful....
// version ID value
// Whether to bother checking if relation cache memory needs to be freed
// eagerly.  See also RelationBuildDesc() and pg_config_manual.h.
// hardcoded tuple descriptors, contents generated by genbki.pl
export const Desc_pg_class: FormData_pg_attribute = structArray(FormData_pg_attribute, 34, [{ attrelid: 1259, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relname", 64) }, atttypid: 19, attlen: 64, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1259, attname: { data: charArray("relnamespace", 64) }, atttypid: 26, attlen: 4, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("reltype", 64) }, atttypid: 26, attlen: 4, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("reloftype", 64) }, atttypid: 26, attlen: 4, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relowner", 64) }, atttypid: 26, attlen: 4, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relam", 64) }, atttypid: 26, attlen: 4, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relfilenode", 64) }, atttypid: 26, attlen: 4, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("reltablespace", 64) }, atttypid: 26, attlen: 4, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relpages", 64) }, atttypid: 23, attlen: 4, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("reltuples", 64) }, atttypid: 700, attlen: 4, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relallvisible", 64) }, atttypid: 23, attlen: 4, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relallfrozen", 64) }, atttypid: 23, attlen: 4, attnum: 13, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("reltoastrelid", 64) }, atttypid: 26, attlen: 4, attnum: 14, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relhasindex", 64) }, atttypid: 16, attlen: 1, attnum: 15, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relisshared", 64) }, atttypid: 16, attlen: 1, attnum: 16, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relpersistence", 64) }, atttypid: 18, attlen: 1, attnum: 17, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relkind", 64) }, atttypid: 18, attlen: 1, attnum: 18, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relnatts", 64) }, atttypid: 21, attlen: 2, attnum: 19, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relchecks", 64) }, atttypid: 21, attlen: 2, attnum: 20, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relhasrules", 64) }, atttypid: 16, attlen: 1, attnum: 21, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relhastriggers", 64) }, atttypid: 16, attlen: 1, attnum: 22, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relhassubclass", 64) }, atttypid: 16, attlen: 1, attnum: 23, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relrowsecurity", 64) }, atttypid: 16, attlen: 1, attnum: 24, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relforcerowsecurity", 64) }, atttypid: 16, attlen: 1, attnum: 25, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relispopulated", 64) }, atttypid: 16, attlen: 1, attnum: 26, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relreplident", 64) }, atttypid: 18, attlen: 1, attnum: 27, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relispartition", 64) }, atttypid: 16, attlen: 1, attnum: 28, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relrewrite", 64) }, atttypid: 26, attlen: 4, attnum: 29, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relfrozenxid", 64) }, atttypid: 28, attlen: 4, attnum: 30, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relminmxid", 64) }, atttypid: 28, attlen: 4, attnum: 31, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("relacl", 64) }, atttypid: 1034, attlen: -1, attnum: 32, atttypmod: -1, attndims: 1, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1259, attname: { data: charArray("reloptions", 64) }, atttypid: 1009, attlen: -1, attnum: 33, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1259, attname: { data: charArray("relpartbound", 64) }, atttypid: 194, attlen: -1, attnum: 34, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }]);
export const Desc_pg_attribute: FormData_pg_attribute = structArray(FormData_pg_attribute, 25, [{ attrelid: 1249, attname: { data: charArray("attrelid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attname", 64) }, atttypid: 19, attlen: 64, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1249, attname: { data: charArray("atttypid", 64) }, atttypid: 26, attlen: 4, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attlen", 64) }, atttypid: 21, attlen: 2, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attnum", 64) }, atttypid: 21, attlen: 2, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("atttypmod", 64) }, atttypid: 23, attlen: 4, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attndims", 64) }, atttypid: 21, attlen: 2, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attbyval", 64) }, atttypid: 16, attlen: 1, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attalign", 64) }, atttypid: 18, attlen: 1, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attstorage", 64) }, atttypid: 18, attlen: 1, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attcompression", 64) }, atttypid: 18, attlen: 1, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attnotnull", 64) }, atttypid: 16, attlen: 1, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("atthasdef", 64) }, atttypid: 16, attlen: 1, attnum: 13, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("atthasmissing", 64) }, atttypid: 16, attlen: 1, attnum: 14, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attidentity", 64) }, atttypid: 18, attlen: 1, attnum: 15, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attgenerated", 64) }, atttypid: 18, attlen: 1, attnum: 16, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attisdropped", 64) }, atttypid: 16, attlen: 1, attnum: 17, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attislocal", 64) }, atttypid: 16, attlen: 1, attnum: 18, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attinhcount", 64) }, atttypid: 21, attlen: 2, attnum: 19, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attcollation", 64) }, atttypid: 26, attlen: 4, attnum: 20, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attstattarget", 64) }, atttypid: 21, attlen: 2, attnum: 21, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attacl", 64) }, atttypid: 1034, attlen: -1, attnum: 22, atttypmod: -1, attndims: 1, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1249, attname: { data: charArray("attoptions", 64) }, atttypid: 1009, attlen: -1, attnum: 23, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1249, attname: { data: charArray("attfdwoptions", 64) }, atttypid: 1009, attlen: -1, attnum: 24, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1249, attname: { data: charArray("attmissingval", 64) }, atttypid: 2277, attlen: -1, attnum: 25, atttypmod: -1, attndims: 0, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);
export const Desc_pg_proc: FormData_pg_attribute = structArray(FormData_pg_attribute, 30, [{ attrelid: 1255, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proname", 64) }, atttypid: 19, attlen: 64, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("pronamespace", 64) }, atttypid: 26, attlen: 4, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proowner", 64) }, atttypid: 26, attlen: 4, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prolang", 64) }, atttypid: 26, attlen: 4, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("procost", 64) }, atttypid: 700, attlen: 4, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prorows", 64) }, atttypid: 700, attlen: 4, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("provariadic", 64) }, atttypid: 26, attlen: 4, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prosupport", 64) }, atttypid: 24, attlen: 4, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prokind", 64) }, atttypid: 18, attlen: 1, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prosecdef", 64) }, atttypid: 16, attlen: 1, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proleakproof", 64) }, atttypid: 16, attlen: 1, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proisstrict", 64) }, atttypid: 16, attlen: 1, attnum: 13, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proretset", 64) }, atttypid: 16, attlen: 1, attnum: 14, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("provolatile", 64) }, atttypid: 18, attlen: 1, attnum: 15, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proparallel", 64) }, atttypid: 18, attlen: 1, attnum: 16, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("pronargs", 64) }, atttypid: 21, attlen: 2, attnum: 17, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("pronargdefaults", 64) }, atttypid: 21, attlen: 2, attnum: 18, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prorettype", 64) }, atttypid: 26, attlen: 4, attnum: 19, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proargtypes", 64) }, atttypid: 30, attlen: -1, attnum: 20, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proallargtypes", 64) }, atttypid: 1028, attlen: -1, attnum: 21, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proargmodes", 64) }, atttypid: 1002, attlen: -1, attnum: 22, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("proargnames", 64) }, atttypid: 1009, attlen: -1, attnum: 23, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("proargdefaults", 64) }, atttypid: 194, attlen: -1, attnum: 24, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("protrftypes", 64) }, atttypid: 1028, attlen: -1, attnum: 25, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1255, attname: { data: charArray("prosrc", 64) }, atttypid: 25, attlen: -1, attnum: 26, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("probin", 64) }, atttypid: 25, attlen: -1, attnum: 27, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("prosqlbody", 64) }, atttypid: 194, attlen: -1, attnum: 28, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("proconfig", 64) }, atttypid: 1009, attlen: -1, attnum: 29, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1255, attname: { data: charArray("proacl", 64) }, atttypid: 1034, attlen: -1, attnum: 30, atttypmod: -1, attndims: 1, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);
export const Desc_pg_type: FormData_pg_attribute = structArray(FormData_pg_attribute, 32, [{ attrelid: 1247, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typname", 64) }, atttypid: 19, attlen: 64, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1247, attname: { data: charArray("typnamespace", 64) }, atttypid: 26, attlen: 4, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typowner", 64) }, atttypid: 26, attlen: 4, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typlen", 64) }, atttypid: 21, attlen: 2, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typbyval", 64) }, atttypid: 16, attlen: 1, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typtype", 64) }, atttypid: 18, attlen: 1, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typcategory", 64) }, atttypid: 18, attlen: 1, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typispreferred", 64) }, atttypid: 16, attlen: 1, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typisdefined", 64) }, atttypid: 16, attlen: 1, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typdelim", 64) }, atttypid: 18, attlen: 1, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typrelid", 64) }, atttypid: 26, attlen: 4, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typsubscript", 64) }, atttypid: 24, attlen: 4, attnum: 13, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typelem", 64) }, atttypid: 26, attlen: 4, attnum: 14, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typarray", 64) }, atttypid: 26, attlen: 4, attnum: 15, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typinput", 64) }, atttypid: 24, attlen: 4, attnum: 16, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typoutput", 64) }, atttypid: 24, attlen: 4, attnum: 17, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typreceive", 64) }, atttypid: 24, attlen: 4, attnum: 18, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typsend", 64) }, atttypid: 24, attlen: 4, attnum: 19, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typmodin", 64) }, atttypid: 24, attlen: 4, attnum: 20, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typmodout", 64) }, atttypid: 24, attlen: 4, attnum: 21, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typanalyze", 64) }, atttypid: 24, attlen: 4, attnum: 22, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typalign", 64) }, atttypid: 18, attlen: 1, attnum: 23, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typstorage", 64) }, atttypid: 18, attlen: 1, attnum: 24, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typnotnull", 64) }, atttypid: 16, attlen: 1, attnum: 25, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typbasetype", 64) }, atttypid: 26, attlen: 4, attnum: 26, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typtypmod", 64) }, atttypid: 23, attlen: 4, attnum: 27, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typndims", 64) }, atttypid: 23, attlen: 4, attnum: 28, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typcollation", 64) }, atttypid: 26, attlen: 4, attnum: 29, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1247, attname: { data: charArray("typdefaultbin", 64) }, atttypid: 194, attlen: -1, attnum: 30, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1247, attname: { data: charArray("typdefault", 64) }, atttypid: 25, attlen: -1, attnum: 31, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1247, attname: { data: charArray("typacl", 64) }, atttypid: 1034, attlen: -1, attnum: 32, atttypmod: -1, attndims: 1, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);
export const Desc_pg_database: FormData_pg_attribute = structArray(FormData_pg_attribute, 18, [{ attrelid: 1262, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datname", 64) }, atttypid: 19, attlen: 64, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1262, attname: { data: charArray("datdba", 64) }, atttypid: 26, attlen: 4, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("encoding", 64) }, atttypid: 23, attlen: 4, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datlocprovider", 64) }, atttypid: 18, attlen: 1, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datistemplate", 64) }, atttypid: 16, attlen: 1, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datallowconn", 64) }, atttypid: 16, attlen: 1, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("dathasloginevt", 64) }, atttypid: 16, attlen: 1, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datconnlimit", 64) }, atttypid: 23, attlen: 4, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datfrozenxid", 64) }, atttypid: 28, attlen: 4, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datminmxid", 64) }, atttypid: 28, attlen: 4, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("dattablespace", 64) }, atttypid: 26, attlen: 4, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1262, attname: { data: charArray("datcollate", 64) }, atttypid: 25, attlen: -1, attnum: 13, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1262, attname: { data: charArray("datctype", 64) }, atttypid: 25, attlen: -1, attnum: 14, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1262, attname: { data: charArray("datlocale", 64) }, atttypid: 25, attlen: -1, attnum: 15, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1262, attname: { data: charArray("daticurules", 64) }, atttypid: 25, attlen: -1, attnum: 16, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1262, attname: { data: charArray("datcollversion", 64) }, atttypid: 25, attlen: -1, attnum: 17, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1262, attname: { data: charArray("datacl", 64) }, atttypid: 1034, attlen: -1, attnum: 18, atttypmod: -1, attndims: 1, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);
export const Desc_pg_authid: FormData_pg_attribute = structArray(FormData_pg_attribute, 12, [{ attrelid: 1260, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolname", 64) }, atttypid: 19, attlen: 64, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1260, attname: { data: charArray("rolsuper", 64) }, atttypid: 16, attlen: 1, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolinherit", 64) }, atttypid: 16, attlen: 1, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolcreaterole", 64) }, atttypid: 16, attlen: 1, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolcreatedb", 64) }, atttypid: 16, attlen: 1, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolcanlogin", 64) }, atttypid: 16, attlen: 1, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolreplication", 64) }, atttypid: 16, attlen: 1, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolbypassrls", 64) }, atttypid: 16, attlen: 1, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolconnlimit", 64) }, atttypid: 23, attlen: 4, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1260, attname: { data: charArray("rolpassword", 64) }, atttypid: 25, attlen: -1, attnum: 11, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 1260, attname: { data: charArray("rolvaliduntil", 64) }, atttypid: 1184, attlen: 8, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 100 /* 'd' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);
export const Desc_pg_auth_members: FormData_pg_attribute = structArray(FormData_pg_attribute, 7, [{ attrelid: 1261, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1261, attname: { data: charArray("roleid", 64) }, atttypid: 26, attlen: 4, attnum: 2, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1261, attname: { data: charArray("member", 64) }, atttypid: 26, attlen: 4, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1261, attname: { data: charArray("grantor", 64) }, atttypid: 26, attlen: 4, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1261, attname: { data: charArray("admin_option", 64) }, atttypid: 16, attlen: 1, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1261, attname: { data: charArray("inherit_option", 64) }, atttypid: 16, attlen: 1, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 1261, attname: { data: charArray("set_option", 64) }, atttypid: 16, attlen: 1, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);
export const Desc_pg_index: FormData_pg_attribute = structArray(FormData_pg_attribute, 21, [{ attrelid: 2610, attname: { data: charArray("indexrelid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indrelid", 64) }, atttypid: 26, attlen: 4, attnum: 2, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indnatts", 64) }, atttypid: 21, attlen: 2, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indnkeyatts", 64) }, atttypid: 21, attlen: 2, attnum: 4, atttypmod: -1, attndims: 0, attbyval: true, attalign: 115 /* 's' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisunique", 64) }, atttypid: 16, attlen: 1, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indnullsnotdistinct", 64) }, atttypid: 16, attlen: 1, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisprimary", 64) }, atttypid: 16, attlen: 1, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisexclusion", 64) }, atttypid: 16, attlen: 1, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indimmediate", 64) }, atttypid: 16, attlen: 1, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisclustered", 64) }, atttypid: 16, attlen: 1, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisvalid", 64) }, atttypid: 16, attlen: 1, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indcheckxmin", 64) }, atttypid: 16, attlen: 1, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisready", 64) }, atttypid: 16, attlen: 1, attnum: 13, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indislive", 64) }, atttypid: 16, attlen: 1, attnum: 14, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indisreplident", 64) }, atttypid: 16, attlen: 1, attnum: 15, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indkey", 64) }, atttypid: 22, attlen: -1, attnum: 16, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indcollation", 64) }, atttypid: 30, attlen: -1, attnum: 17, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indclass", 64) }, atttypid: 30, attlen: -1, attnum: 18, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indoption", 64) }, atttypid: 22, attlen: -1, attnum: 19, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 2610, attname: { data: charArray("indexprs", 64) }, atttypid: 194, attlen: -1, attnum: 20, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 2610, attname: { data: charArray("indpred", 64) }, atttypid: 194, attlen: -1, attnum: 21, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }]);
export const Desc_pg_shseclabel: FormData_pg_attribute = structArray(FormData_pg_attribute, 4, [{ attrelid: 3592, attname: { data: charArray("objoid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 3592, attname: { data: charArray("classoid", 64) }, atttypid: 26, attlen: 4, attnum: 2, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 3592, attname: { data: charArray("provider", 64) }, atttypid: 25, attlen: -1, attnum: 3, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 3592, attname: { data: charArray("label", 64) }, atttypid: 25, attlen: -1, attnum: 4, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }]);
export const Desc_pg_subscription: FormData_pg_attribute = structArray(FormData_pg_attribute, 23, [{ attrelid: 6100, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subdbid", 64) }, atttypid: 26, attlen: 4, attnum: 2, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subskiplsn", 64) }, atttypid: 3220, attlen: 8, attnum: 3, atttypmod: -1, attndims: 0, attbyval: true, attalign: 100 /* 'd' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subname", 64) }, atttypid: 19, attlen: 64, attnum: 4, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6100, attname: { data: charArray("subowner", 64) }, atttypid: 26, attlen: 4, attnum: 5, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subenabled", 64) }, atttypid: 16, attlen: 1, attnum: 6, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subbinary", 64) }, atttypid: 16, attlen: 1, attnum: 7, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("substream", 64) }, atttypid: 18, attlen: 1, attnum: 8, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subtwophasestate", 64) }, atttypid: 18, attlen: 1, attnum: 9, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subdisableonerr", 64) }, atttypid: 16, attlen: 1, attnum: 10, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subpasswordrequired", 64) }, atttypid: 16, attlen: 1, attnum: 11, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subrunasowner", 64) }, atttypid: 16, attlen: 1, attnum: 12, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subfailover", 64) }, atttypid: 16, attlen: 1, attnum: 13, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subretaindeadtuples", 64) }, atttypid: 16, attlen: 1, attnum: 14, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("submaxretention", 64) }, atttypid: 23, attlen: 4, attnum: 15, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subretentionactive", 64) }, atttypid: 16, attlen: 1, attnum: 16, atttypmod: -1, attndims: 0, attbyval: true, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subserver", 64) }, atttypid: 26, attlen: 4, attnum: 17, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6100, attname: { data: charArray("subconninfo", 64) }, atttypid: 25, attlen: -1, attnum: 18, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6100, attname: { data: charArray("subslotname", 64) }, atttypid: 19, attlen: 64, attnum: 19, atttypmod: -1, attndims: 0, attbyval: false, attalign: 99 /* 'c' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6100, attname: { data: charArray("subsynccommit", 64) }, atttypid: 25, attlen: -1, attnum: 20, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6100, attname: { data: charArray("subwalrcvtimeout", 64) }, atttypid: 25, attlen: -1, attnum: 21, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6100, attname: { data: charArray("subpublications", 64) }, atttypid: 1009, attlen: -1, attnum: 22, atttypmod: -1, attndims: 1, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6100, attname: { data: charArray("suborigin", 64) }, atttypid: 25, attlen: -1, attnum: 23, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }]);
export const Desc_pg_parameter_acl: FormData_pg_attribute = structArray(FormData_pg_attribute, 3, [{ attrelid: 6243, attname: { data: charArray("oid", 64) }, atttypid: 26, attlen: 4, attnum: 1, atttypmod: -1, attndims: 0, attbyval: true, attalign: 105 /* 'i' */, attstorage: 112 /* 'p' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }, { attrelid: 6243, attname: { data: charArray("parname", 64) }, atttypid: 25, attlen: -1, attnum: 2, atttypmod: -1, attndims: 0, attbyval: false, attalign: 105 /* 'i' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: true, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 950 }, { attrelid: 6243, attname: { data: charArray("paracl", 64) }, atttypid: 1034, attlen: -1, attnum: 3, atttypmod: -1, attndims: 1, attbyval: false, attalign: 100 /* 'd' */, attstorage: 120 /* 'x' */, attcompression: 0 /* \x0 */, attnotnull: false, atthasdef: false, atthasmissing: false, attidentity: 0 /* \x0 */, attgenerated: 0 /* \x0 */, attisdropped: false, attislocal: true, attinhcount: 0, attcollation: 0 }]);

//   Hash tables that index the relation cache
//
//   We used to index the cache by both name and OID, but now there
//   is only an index by OID.
export let RelationIdCache: HTAB = null;
export function set_RelationIdCache(v: HTAB): HTAB { return (RelationIdCache = v); }

// This flag is false until we have prepared the critical relcache entries
// that are needed to do indexscans on the tables read by relcache building.
export let criticalRelcachesBuilt: boolean = false;
export function set_criticalRelcachesBuilt(v: boolean): boolean { return (criticalRelcachesBuilt = v); }

// This flag is false until we have prepared the critical relcache entries
// for shared catalogs (which are the tables needed for login).
export let criticalSharedRelcachesBuilt: boolean = false;
export function set_criticalSharedRelcachesBuilt(v: boolean): boolean { return (criticalSharedRelcachesBuilt = v); }

// This counter counts relcache inval events received since backend startup
// (but only for rels that are actually in cache).  Presently, we use it only
// to detect whether data about to be written by write_relcache_init_file()
// might already be obsolete.
export let relcacheInvalsReceived: number = 0;
export function set_relcacheInvalsReceived(v: number): number { return (relcacheInvalsReceived = v); }

// in_progress_list is a stack of ongoing RelationBuildDesc() calls.  CREATE
// INDEX CONCURRENTLY makes catalog changes under ShareUpdateExclusiveLock.
// It critically relies on each backend absorbing those changes no later than
// next transaction start.  Hence, RelationBuildDesc() loops until it finishes
// without accepting a relevant invalidation.  (Most invalidation consumers
// don't do this.)
// OID of relation being built
// whether an invalidation arrived for it
export let in_progress_list: InProgressEnt = null;
export function set_in_progress_list(v: InProgressEnt): InProgressEnt { return (in_progress_list = v); }

export let in_progress_list_len: number = 0;
export function set_in_progress_list_len(v: number): number { return (in_progress_list_len = v); }

export let in_progress_list_maxlen: number = 0;
export function set_in_progress_list_maxlen(v: number): number { return (in_progress_list_maxlen = v); }

// eoxact_list[] stores the OIDs of relations that (might) need AtEOXact
// cleanup work.  This list intentionally has limited size; if it overflows,
// we fall back to scanning the whole hashtable.  There is no value in a very
// large list because (1) at some point, a hash_seq_search scan is faster than
// retail lookups, and (2) the value of this is to reduce EOXact work for
// short transactions, which can't have dirtied all that many tables anyway.
// EOXactListAdd() does not bother to prevent duplicate list entries, so the
// cleanup processing must be idempotent.
export const eoxact_list: Arr<Oid> = numbers(Uint32Array, 32);

export let eoxact_list_len: number = 0;
export function set_eoxact_list_len(v: number): number { return (eoxact_list_len = v); }

export let eoxact_list_overflowed: boolean = false;
export function set_eoxact_list_overflowed(v: boolean): boolean { return (eoxact_list_overflowed = v); }

// EOXactTupleDescArray stores TupleDescs that (might) need AtEOXact
// cleanup work.  The array expands as needed; there is no hashtable because
// we don't need to access individual items except at EOXact.
export let EOXactTupleDescArray: Arr<TupleDescData> = null;
export function set_EOXactTupleDescArray(v: Arr<TupleDescData>): Arr<TupleDescData> { return (EOXactTupleDescArray = v); }

export let NextEOXactTupleDescNum: number = 0;
export function set_NextEOXactTupleDescNum(v: number): number { return (NextEOXactTupleDescNum = v); }

export let EOXactTupleDescArrayLen: number = 0;
export function set_EOXactTupleDescArrayLen(v: number): number { return (EOXactTupleDescArrayLen = v); }

// macros to manipulate the lookup hashtable
// see comments in RelationBuildDesc and RelationBuildLocalRelation
// Special cache for opclass-related information
//
// Note: only default support procs get cached, ie, those with
// lefttype = righttype = opcintype.
// lookup key: OID of opclass
// set true after successful fill-in
// max # of support procs (from pg_am)
// OID of opclass's family
// OID of opclass's declared input type
// OIDs of support procedures
export let OpClassCache: HTAB = null;
export function set_OpClassCache(v: HTAB): HTAB { return (OpClassCache = v); }

// non-export function prototypes

/**
 *   ScanPgRelation
 *
 *   This is used by RelationBuildDesc to find a pg_class
 *   tuple matching targetRelId.  The caller must hold at least
 *   AccessShareLock on the target relid to prevent concurrent-update
 *   scenarios; it isn't guaranteed that all scans used to build the
 *   relcache entry will use the same snapshot.  If, for example,
 *   an attribute were to be added after scanning pg_class and before
 *   scanning pg_attribute, relnatts wouldn't match.
 *
 *   NB: the returned tuple has been copied into palloc'd storage
 *   and must eventually be freed with heap_freetuple.
 */
export function ScanPgRelation(targetRelId: Oid, indexOK: boolean, force_non_historic: boolean): HeapTupleData {
  let pg_class_tuple: HeapTupleData = null;
  let pg_class_desc: RelationData = null;
  let pg_class_scan: SysScanDescData = null;
  let snapshot: SnapshotData = null;
  // If something goes wrong during backend startup, we might find ourselves
  // trying to read pg_class before we've selected a database.  That ain't
  // gonna work, so bail out with a useful error message.  If this happens,
  // it probably means a relcache entry that needs to be nailed isn't.
  if (MyDatabaseId === 0) {
    throw elog(22, $c, 360, 'ScanPgRelation')("cannot read pg_class without having selected a database");
  }
  const key = allocArray(ScanKeyData, 1);
  // form a scan key
  ScanKeyInit(key[0], Anum_pg_class_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(targetRelId));
  // Open pg_class and fetch a tuple.  Force heap scan if we haven't yet
  // built the critical relcache entries (this includes initdb and startup
  // without a pg_internal.init file).  The caller can also force a heap
  // scan by setting indexOK == false.
  pg_class_desc = table_open(RelationRelationId, AccessShareLock);
  // The caller might need a tuple that's newer than what's visible to the
  // historic snapshot; currently the only case requiring to do so is
  // looking up the relfilenumber of non mapped system relations during
  // decoding.
  if (force_non_historic) {
    snapshot = RegisterSnapshot(GetNonHistoricCatalogSnapshot(RelationRelationId));
  }
  pg_class_scan = systable_beginscan(pg_class_desc, ClassOidIndexId, indexOK && criticalRelcachesBuilt, snapshot, 1, firstOf(key));
  pg_class_tuple = systable_getnext(pg_class_scan);
  // Must copy tuple before releasing buffer.
  if (pg_class_tuple !== null) {
    pg_class_tuple = heap_copytuple(pg_class_tuple);
  }
  // all done
  systable_endscan(pg_class_scan);
  if (snapshot) {
    UnregisterSnapshot(snapshot);
  }
  table_close(pg_class_desc, AccessShareLock);
  return pg_class_tuple;
}

/**
 *   AllocateRelationDesc
 *
 *   This is used to allocate memory for a new relation descriptor
 *   and initialize the rd_rel field from the given pg_class tuple.
 */
export function AllocateRelationDesc(relp: FormData_pg_class): RelationData {
  let relation: RelationData = null;
  let oldcxt: MemoryContextData = null;
  let relationForm: FormData_pg_class = null;
  // Relcache entries must live in CacheMemoryContext
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // allocate and zero space for new relation descriptor
  relation = new RelationData();
  // make sure relation is marked as having no open file yet
  relation.rd_smgr = null;
  // Copy the relation tuple form
  //
  // We only allocate space for the fixed fields, ie, CLASS_TUPLE_SIZE. The
  // variable-length fields (relacl, reloptions) are NOT stored in the
  // relcache --- there'd be little point in it, since we don't copy the
  // tuple's nulls bitmap and hence wouldn't know if the values are valid.
  // Bottom line is that relacl *cannot* be retrieved from the relcache. Get
  // it from the syscache if you need it.  The same goes for the original
  // form of reloptions (however, we do store the parsed form of reloptions
  // in rd_options).
  relationForm = FormData_pg_class.palloc(CLASS_TUPLE_SIZE);
  memcpy(relationForm, relp, CLASS_TUPLE_SIZE);
  // initialize relation tuple form
  relation.rd_rel = relationForm;
  // and allocate attribute tuple form storage
  relation.rd_att = CreateTemplateTupleDesc(relationForm.relnatts);
  // which we mark as a reference-counted tupdesc
  relation.rd_att.tdrefcount = 1;
  MemoryContextSwitchTo(oldcxt);
  return relation;
}

/**
 * RelationParseRelOptions
 *   Convert pg_class.reloptions into pre-parsed rd_options
 *
 * tuple is the real pg_class tuple (not rd_rel!) for relation
 *
 * Note: rd_rel and (if an index) rd_indam must be valid already
 */
export function RelationParseRelOptions(relation: RelationData, tuple: HeapTupleData): void {
  let options: Ptr = null;
  let amoptsfn: amoptions_function = null;
  relation.rd_options = null;
  // Look up any AM-specific parse function; fall out if relkind should not
  // have options.
  switch (relation.rd_rel.relkind) {
    case RELKIND_RELATION:
    case RELKIND_TOASTVALUE:
    case RELKIND_VIEW:
    case RELKIND_MATVIEW:
    case RELKIND_PARTITIONED_TABLE:
      amoptsfn = null;
      break;
    case RELKIND_INDEX:
    case RELKIND_PARTITIONED_INDEX:
      amoptsfn = relation.rd_indam.amoptions;
      break;
    default:
      return;
  }
  // Fetch reloptions from tuple; have to use a hardwired descriptor because
  // we might not have any other for pg_class yet (consider executing this
  // code for pg_class itself)
  options = extractRelOptions(tuple, GetPgClassDescriptor(), amoptsfn);
  // Copy parsed data into CacheMemoryContext.  To guard against the
  // possibility of leaks in the reloptions code, we want to do the actual
  // parsing in the caller's memory context and copy the results into
  // CacheMemoryContext after the fact.
  if (options) {
    relation.rd_options = MemoryContextAlloc(CacheMemoryContext, VARSIZE(options));
    memcpy(relation.rd_options, options, VARSIZE(options));
    pfree(options);
  }
}

/**
 *   RelationBuildTupleDesc
 *
 *   Form the relation's tuple descriptor from information in
 *   the pg_attribute, pg_attrdef & pg_constraint system catalogs.
 */
export function RelationBuildTupleDesc(relation: RelationData): void {
  let pg_attribute_tuple: HeapTupleData = null;
  let pg_attribute_desc: RelationData = null;
  let pg_attribute_scan: SysScanDescData = null;
  let need: number = 0;
  let constr: TupleConstr = null;
  let attrmiss: AttrMissing = null;
  let ndef: number = 0;
  const hasVersionedAttrs: boolean = HasVersionedAttributes(relation);
  // fill rd_att's type ID fields (compare heap.c's AddNewRelationTuple)
  relation.rd_att.tdtypeid = relation.rd_rel.reltype ? relation.rd_rel.reltype : RECORDOID;
  relation.rd_att.tdtypmod = -1; // just to be sure
  constr = new TupleConstr();
  const skey = allocArray(ScanKeyData, 2);
  // Form a scan key that selects only user attributes (attnum > 0).
  // (Eliminating system attribute rows at the index level is lots faster
  // than fetching them.)
  ScanKeyInit(skey[0], Anum_pg_attribute_attrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  ScanKeyInit(skey[1], Anum_pg_attribute_attnum, BTGreaterStrategyNumber, F_INT2GT, Int16GetDatum(0));
  // Open pg_attribute and begin a scan.  Force heap scan if we haven't yet
  // built the critical relcache entries (this includes initdb and startup
  // without a pg_internal.init file).
  pg_attribute_desc = table_open(AttributeRelationId, AccessShareLock);
  pg_attribute_scan = systable_beginscan(pg_attribute_desc, AttributeRelidNumIndexId, criticalRelcachesBuilt, null, 2, firstOf(skey));
  // add attribute data to relation->rd_att
  need = relation.rd_rel.relnatts;
  while ((pg_attribute_tuple = systable_getnext(pg_attribute_scan)) !== null) {
    let attp: FormData_pg_attribute = null;
    let attnum: number = 0;
    attp = FormData_pg_attribute.of(GETSTRUCT(pg_attribute_tuple));
    attnum = attp.attnum;
    if (attnum <= 0 || attnum > relation.rd_rel.relnatts) {
      throw elog(21, $c, 590, 'RelationBuildTupleDesc')("invalid attribute number %d for relation \"%s\"", attp.attnum, relation.rd_rel.relname.data);
    }
    memcpy(TupleDescAttr(relation.rd_att, attnum - 1), attp, ATTRIBUTE_FIXED_PART_SIZE);
    populate_compact_attribute(relation.rd_att, attnum - 1);
    // determine the per-attribute version
    if (hasVersionedAttrs) {
      const optnull = [false];
      let attopts: Datum = 0;
      let attVersion: XLogRecPtr = 0;
      attopts = heap_getattr(pg_attribute_tuple, Anum_pg_attribute_attoptions, pg_attribute_desc.rd_att, optnull);
      attVersion = attoptions_get_version(attopts, optnull[0]);
      TupleDescSetAttrVersion(relation.rd_att, toInt16(attnum), attVersion);
    }
    // Update constraint/default info
    if (attp.attnotnull) {
      constr.has_not_null = true;
    }
    if (attp.attgenerated === ATTRIBUTE_GENERATED_STORED) {
      constr.has_generated_stored = true;
    }
    if (attp.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      constr.has_generated_virtual = true;
    }
    if (attp.atthasdef) {
      ndef++;
    }
    // If the column has a "missing" value, put it in the attrmiss array
    if (attp.atthasmissing) {
      let missingval: Datum = 0;
      const missingNull = [false];
      // Do we have a missing value?
      missingval = heap_getattr(pg_attribute_tuple, Anum_pg_attribute_attmissingval, pg_attribute_desc.rd_att, missingNull);
      if (!missingNull[0]) {
        // Yes, fetch from the array
        let oldcxt: MemoryContextData = null;
        const is_null = [false];
        const one = [1];
        let missval: Datum = 0;
        if (attrmiss === null) {
          attrmiss = allocObjs(AttrMissing, relation.rd_rel.relnatts);
        }
        missval = array_get_element(missingval, 1, one, -1, attp.attlen, attp.attbyval, attp.attalign, is_null);
        if (attp.attbyval) {
          // for copy by val just copy the datum direct
          AttrMissing.at(attrmiss, attnum - 1).am_value = missval;
        } else {
          // otherwise copy in the correct context
          oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
          AttrMissing.at(attrmiss, attnum - 1).am_value = datumCopy(missval, attp.attbyval, attp.attlen);
          MemoryContextSwitchTo(oldcxt);
        }
        AttrMissing.at(attrmiss, attnum - 1).am_present = true;
      }
    }
    need--;
    if (need === 0) {
      break;
    }
  }
  // end the scan and close the attribute relation
  systable_endscan(pg_attribute_scan);
  table_close(pg_attribute_desc, AccessShareLock);
  if (need !== 0) {
    throw elog(21, $c, 686, 'RelationBuildTupleDesc')("pg_attribute catalog is missing %d attribute(s) for relation OID %u", need, relation.rd_id);
  }
  if (hasVersionedAttrs) {
    let relVersion: XLogRecPtr = 0;
    // The aggregate version is the last attribute's, as versions are
    // monotonic across attributes, see
    // src/backend/catalog/README.attver.md.
    if (relation.rd_rel.relnatts > 0) {
      relVersion = TupleDescGetAttrVersion(relation.rd_att, relation.rd_rel.relnatts);
    } else {
      relVersion = InvalidXLogRecPtr;
    }
    TupleDescSetVersion(relation.rd_att, relVersion);
    // Verify that the attribute versions are monotonic / non-decreasing.
    //
    // While it may seem attractive to test that attribute versions are
    // monotonic as part of the loop above, it's not generally guaranteed
    // that attributes are processed in order (mainly due to
    // ignore_system_indexes, as we don't compute versions for system
    // tables which may be built before criticalRelcachesBuilt). And this
    // way we can use the same check function in a bunch of places.
    //
    // It'd be very nice if we could turn this into an ERROR if the table
    // definition has changed in this transaction, but we don't have that
    // information here. Even rd_createSubid etc are not accessible here
    // in case of a rebuild. Always ERRORing is infeasible as that'd
    // prevent the dropping of corrupt tables.
    CheckAttributeVersions(relation.rd_att, relation.rd_rel.relname.data, WARNING);
  }
  // Set up constraint/default info
  if (constr.has_not_null || constr.has_generated_stored || constr.has_generated_virtual || ndef > 0 || attrmiss !== null || relation.rd_rel.relchecks > 0) {
    const is_catalog: boolean = IsCatalogRelation(relation);
    relation.rd_att.constr = constr;
    if (ndef > 0) {
      // DEFAULTs
      AttrDefaultFetch(relation, ndef);
    } else {
      constr.num_defval = 0;
    }
    constr.missing = attrmiss;
    // CHECK and NOT NULLs
    if (relation.rd_rel.relchecks > 0 || !is_catalog && constr.has_not_null) {
      CheckNNConstraintFetch(relation);
    }
    // Any not-null constraint that wasn't marked invalid by
    // CheckNNConstraintFetch must necessarily be valid; make it so in the
    // CompactAttribute array.
    if (!is_catalog) {
      for (let i: number = 0; i < relation.rd_rel.relnatts; i++) {
        let attr: CompactAttribute = null;
        attr = TupleDescCompactAttr(relation.rd_att, i);
        if (attr.attnullability === ATTNULLABLE_UNKNOWN) {
          attr.attnullability = ATTNULLABLE_VALID;
        } else {
        }
      }
    }
    if (relation.rd_rel.relchecks === 0) {
      constr.num_check = 0;
    }
  } else {
    pfree(constr);
    relation.rd_att.constr = null;
  }
  TupleDescFinalize(relation.rd_att);
}

/**
 *   RelationBuildRuleLock
 *
 *   Form the relation's rewrite rules from information in
 *   the pg_rewrite system catalog.
 *
 * Note: The rule parsetrees are potentially very complex node structures.
 * To allow these trees to be freed when the relcache entry is flushed,
 * we make a private memory context to hold the RuleLock information for
 * each relcache entry that has associated rules.  The context is used
 * just for rule info, not for any other subsidiary data of the relcache
 * entry, because that keeps the update logic in RelationRebuildRelation()
 * manageable.  The other subsidiary data structures are simple enough
 * to be easy to free explicitly, anyway.
 *
 * Note: The relation's reloptions must have been extracted first.
 */
export function RelationBuildRuleLock(relation: RelationData): void {
  let rulescxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  let rewrite_tuple: HeapTupleData = null;
  let rewrite_desc: RelationData = null;
  let rewrite_tupdesc: TupleDescData = null;
  let rewrite_scan: SysScanDescData = null;
  let rulelock: RuleLock = null;
  let numlocks: number = 0;
  let rules: Arr<RewriteRule> = null;
  let maxlocks: number = 0;
  // Make the private context.  Assume it'll not contain much data.
  rulescxt = AllocSetContextCreateInternal(CacheMemoryContext, $("relation rules"), 0, 1024, 8192);
  relation.rd_rulescxt = rulescxt;
  MemoryContextSetIdentifier(rulescxt, MemoryContextStrdup(rulescxt, relation.rd_rel.relname.data));
  // allocate an array to hold the rewrite rules (the array is extended if
  // necessary)
  maxlocks = 4;
  rules = newArray(maxlocks, null);
  numlocks = 0;
  const key = new ScanKeyData();
  // form a scan key
  ScanKeyInit(key, Anum_pg_rewrite_ev_class, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  // open pg_rewrite and begin a scan
  //
  // Note: since we scan the rules using RewriteRelRulenameIndexId, we will
  // be reading the rules in name order, except possibly during
  // emergency-recovery operations (ie, IgnoreSystemIndexes). This in turn
  // ensures that rules will be fired in name order.
  rewrite_desc = table_open(RewriteRelationId, AccessShareLock);
  rewrite_tupdesc = rewrite_desc.rd_att;
  rewrite_scan = systable_beginscan(rewrite_desc, RewriteRelRulenameIndexId, true, null, 1, key);
  while ((rewrite_tuple = systable_getnext(rewrite_scan)) !== null) {
    const rewrite_form: FormData_pg_rewrite = FormData_pg_rewrite.of(GETSTRUCT(rewrite_tuple));
    const isnull = [false];
    let rule_datum: Datum = 0;
    let rule_str: Ptr = null;
    let rule_: RewriteRule = null;
    let check_as_user: Oid = 0;
    rule_ = new RewriteRule();
    rule_.ruleId = rewrite_form.oid;
    rule_.event = rewrite_form.ev_type - 48 /* '0' */ >>> 0;
    rule_.enabled = rewrite_form.ev_enabled;
    rule_.isInstead = rewrite_form.is_instead;
    // Must use heap_getattr to fetch ev_action and ev_qual.  Also, the
    // rule strings are often large enough to be toasted.  To avoid
    // leaking memory in the caller's context, do the detoasting here so
    // we can free the detoasted version.
    rule_datum = heap_getattr(rewrite_tuple, Anum_pg_rewrite_ev_action, rewrite_tupdesc, isnull);
    rule_str = text_to_cstring(DatumGetPointer(rule_datum));
    oldcxt = MemoryContextSwitchTo(rulescxt);
    rule_.actions = stringToNode(rule_str);
    MemoryContextSwitchTo(oldcxt);
    pfree(rule_str);
    rule_datum = heap_getattr(rewrite_tuple, Anum_pg_rewrite_ev_qual, rewrite_tupdesc, isnull);
    rule_str = text_to_cstring(DatumGetPointer(rule_datum));
    oldcxt = MemoryContextSwitchTo(rulescxt);
    rule_.qual = stringToNode(rule_str);
    MemoryContextSwitchTo(oldcxt);
    pfree(rule_str);
    // If this is a SELECT rule defining a view, and the view has
    // "security_invoker" set, we must perform all permissions checks on
    // relations referred to by the rule as the invoking user.
    //
    // In all other cases (including non-SELECT rules on security invoker
    // views), perform the permissions checks as the relation owner.
    if (rule_.event === CMD_SELECT && relation.rd_rel.relkind === RELKIND_VIEW && (relation.rd_options ? +ViewOptions.of(relation.rd_options).security_invoker : 0) !== 0) {
      check_as_user = InvalidOid;
    } else {
      check_as_user = relation.rd_rel.relowner;
    }
    // Scan through the rule's actions and set the checkAsUser field on
    // all RTEPermissionInfos. We have to look at the qual as well, in
    // case it contains sublinks.
    //
    // The reason for doing this when the rule is loaded, rather than when
    // it is stored, is that otherwise ALTER TABLE OWNER would have to
    // grovel through stored rules to update checkAsUser fields. Scanning
    // the rule tree during load is relatively cheap (compared to
    // constructing it in the first place), so we do it here.
    setRuleCheckAsUser(rule_.actions as any as Node, check_as_user);
    setRuleCheckAsUser(rule_.qual, check_as_user);
    if (numlocks >= maxlocks) {
      maxlocks = maxlocks * 2;
      rules = reallocArr(rules, "ptr", 8 * maxlocks);
    }
    rules[numlocks++] = rule_;
  }
  // end the scan and close the attribute relation
  systable_endscan(rewrite_scan);
  table_close(rewrite_desc, AccessShareLock);
  // there might not be any rules (if relhasrules is out-of-date)
  if (numlocks === 0) {
    relation.rd_rules = null;
    relation.rd_rulescxt = null;
    MemoryContextDelete(rulescxt);
    return;
  }
  // form a RuleLock and insert into relation
  rulelock = new RuleLock();
  rulelock.numLocks = numlocks;
  rulelock.rules = rules;
  relation.rd_rules = rulelock;
}

/**
 *   equalRuleLocks
 *
 *   Determine whether two RuleLocks are equivalent
 *
 *   Probably this should be in the rules code someplace...
 */
export function equalRuleLocks(rlock1: RuleLock, rlock2: RuleLock): boolean {
  let i: number = 0;
  // As of 7.3 we assume the rule ordering is repeatable, because
  // RelationBuildRuleLock should read 'em in a consistent order.  So just
  // compare corresponding slots.
  if (rlock1 !== null) {
    if (rlock2 === null) {
      return false;
    }
    if (rlock1.numLocks !== rlock2.numLocks) {
      return false;
    }
    for (i = 0; i < rlock1.numLocks; i++) {
      const rule1: RewriteRule = rlock1.rules[i];
      const rule2: RewriteRule = rlock2.rules[i];
      if (rule1.ruleId !== rule2.ruleId) {
        return false;
      }
      if (rule1.event !== rule2.event) {
        return false;
      }
      if (rule1.enabled !== rule2.enabled) {
        return false;
      }
      if (rule1.isInstead !== rule2.isInstead) {
        return false;
      }
      if (!equal(rule1.qual, rule2.qual)) {
        return false;
      }
      if (!equal(rule1.actions, rule2.actions)) {
        return false;
      }
    }
  } else if (rlock2 !== null) {
    return false;
  }
  return true;
}

/**
 *   equalPolicy
 *
 *   Determine whether two policies are equivalent
 */
export function equalPolicy(policy1: RowSecurityPolicy, policy2: RowSecurityPolicy): boolean {
  let i: number = 0;
  let r1: Arr<Oid> = null;
  let r2: Arr<Oid> = null;
  if (policy1 !== null) {
    if (policy2 === null) {
      return false;
    }
    if (policy1.polcmd !== policy2.polcmd) {
      return false;
    }
    if (policy1.permissive !== policy2.permissive) {
      return false;
    }
    if (policy1.hassublinks !== policy2.hassublinks) {
      return false;
    }
    if (strcmp(policy1.policy_name, policy2.policy_name) !== 0) {
      return false;
    }
    if (readI32(policy1.roles.$add(ArrayType.$size)) !== readI32(policy2.roles.$add(ArrayType.$size))) {
      return false;
    }
    r1 = arrAt(policy1.roles.$add(policy1.roles.dataoffset !== 0 ? policy1.roles.dataoffset : alignDown(ArrayType.$size + 8 * policy1.roles.ndim + 7, 8)), "u32");
    r2 = arrAt(policy2.roles.$add(policy2.roles.dataoffset !== 0 ? policy2.roles.dataoffset : alignDown(ArrayType.$size + 8 * policy2.roles.ndim + 7, 8)), "u32");
    for (i = 0; i < readI32(policy1.roles.$add(ArrayType.$size)); i++) {
      if (r1[i] !== r2[i]) {
        return false;
      }
    }
    if (!equal(policy1.qual, policy2.qual)) {
      return false;
    }
    if (!equal(policy1.with_check_qual, policy2.with_check_qual)) {
      return false;
    }
  } else if (policy2 !== null) {
    return false;
  }
  return true;
}

/**
 *   equalRSDesc
 *
 *   Determine whether two RowSecurityDesc's are equivalent
 */
export function equalRSDesc(rsdesc1: RowSecurityDesc, rsdesc2: RowSecurityDesc): boolean {
  let lc: ListCell = null;
  let rc: ListCell = null;
  if (rsdesc1 === null && rsdesc2 === null) {
    return true;
  }
  if (rsdesc1 !== null && rsdesc2 === null || rsdesc1 === null && rsdesc2 !== null) {
    return false;
  }
  if (list_length(rsdesc1.policies) !== list_length(rsdesc2.policies)) {
    return false;
  }
  // RelationBuildRowSecurity should build policies in order
  for (let lc__state = { l1: rsdesc1.policies, l2: rsdesc2.policies, i: 0 } as ForBothState; (lc = lc__state.l1 !== null && lc__state.i < lc__state.l1.length ? ListCell.at(lc__state.l1.elements, lc__state.i) : null, rc = lc__state.l2 !== null && lc__state.i < lc__state.l2.length ? ListCell.at(lc__state.l2.elements, lc__state.i) : null, lc !== null && rc !== null); lc__state.i++) {
    const l: RowSecurityPolicy = lc.ptr_value;
    const r: RowSecurityPolicy = rc.ptr_value;
    if (!equalPolicy(l, r)) {
      return false;
    }
  }
  return true;
}

/**
 *   RelationBuildDesc
 *
 *   Build a relation descriptor.  The caller must hold at least
 *   AccessShareLock on the target relid.
 *
 *   The new descriptor is inserted into the hash table if insertIt is true.
 *
 *   Returns NULL if no pg_class row could be found for the given relid
 *   (suggesting we are trying to access a just-deleted relation).
 *   Any other error is reported via elog.
 */
export function RelationBuildDesc(targetRelId: Oid, insertIt: boolean): RelationData {
  let in_progress_offset: number = 0;
  let relation: RelationData = null;
  let relid: Oid = 0;
  let pg_class_tuple: HeapTupleData = null;
  let relp: FormData_pg_class = null;
  // This function and its subroutines can allocate a good deal of transient
  // data in CurrentMemoryContext.  Traditionally we've just leaked that
  // data, reasoning that the caller's context is at worst of transaction
  // scope, and relcache loads shouldn't happen so often that it's essential
  // to recover transient data before end of statement/transaction.  However
  // that's definitely not true when debug_discard_caches is active, and
  // perhaps it's not true in other cases.
  //
  // When debug_discard_caches is active or when forced to by
  // RECOVER_RELATION_BUILD_MEMORY=1, arrange to allocate the junk in a
  // temporary context that we'll free before returning.  Make it a child of
  // caller's context so that it will get cleaned up appropriately if we
  // error out partway through.
  // Register to catch invalidation messages
  if (in_progress_list_len >= in_progress_list_maxlen) {
    let allocsize: number = 0;
    allocsize = in_progress_list_maxlen * 2;
    in_progress_list = reallocOf(in_progress_list, InProgressEnt, allocsize * InProgressEnt.$size);
    in_progress_list_maxlen = allocsize;
  }
  in_progress_offset = in_progress_list_len++;
  InProgressEnt.at(in_progress_list, in_progress_offset).reloid = targetRelId;
  retry$again: for (;;) {
    InProgressEnt.at(in_progress_list, in_progress_offset).invalidated = false;
    // find the tuple in pg_class corresponding to the given relation id
    pg_class_tuple = ScanPgRelation(targetRelId, true, false);
    // if no such tuple exists, return NULL
    if (pg_class_tuple === null) {
      in_progress_list_len--;
      return null;
    }
    // get information from the pg_class_tuple
    relp = FormData_pg_class.of(GETSTRUCT(pg_class_tuple));
    relid = relp.oid;
    // allocate storage for the relation descriptor, and copy pg_class_tuple
    // to relation->rd_rel.
    relation = AllocateRelationDesc(relp);
    // initialize the relation's relation id (relation->rd_id)
    relation.rd_id = relid;
    // Normal relations are not nailed into the cache.  Since we don't flush
    // new relations, it won't be new.  It could be temp though.
    relation.rd_refcnt = 0;
    relation.rd_isnailed = false;
    relation.rd_createSubid = InvalidSubTransactionId;
    relation.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
    relation.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
    relation.rd_droppedSubid = InvalidSubTransactionId;
    switch (relation.rd_rel.relpersistence) {
      case RELPERSISTENCE_UNLOGGED:
      case RELPERSISTENCE_PERMANENT:
        relation.rd_backend = -1;
        relation.rd_islocaltemp = false;
        break;
      case RELPERSISTENCE_TEMP:
        if (isTempOrTempToastNamespace(relation.rd_rel.relnamespace)) {
          relation.rd_backend = ParallelLeaderProcNumber === -1 ? MyProcNumber : ParallelLeaderProcNumber;
          relation.rd_islocaltemp = true;
        } else {
          // If it's a temp table, but not one of ours, we have to use
          // the slow, grotty method to figure out the owning backend.
          //
          // Note: it's possible that rd_backend gets set to
          // MyProcNumber here, in case we are looking at a pg_class
          // entry left over from a crashed backend that coincidentally
          // had the same ProcNumber we're using.  We should *not*
          // consider such a table to be "ours"; this is why we need the
          // separate rd_islocaltemp flag.  The pg_class entry will get
          // flushed if/when we clean out the corresponding temp table
          // namespace in preparation for using it.
          relation.rd_backend = GetTempNamespaceProcNumber(relation.rd_rel.relnamespace);
          relation.rd_islocaltemp = false;
        }
        break;
      default:
        throw elog(21, $c, 1249, 'RelationBuildDesc')("invalid relpersistence: %c", relation.rd_rel.relpersistence);
        break;
    }
    // initialize the tuple descriptor (relation->rd_att).
    RelationBuildTupleDesc(relation);
    // foreign key data is not loaded till asked for
    relation.rd_fkeylist = null;
    relation.rd_fkeyvalid = false;
    // partitioning data is not loaded till asked for
    relation.rd_partkey = null;
    relation.rd_partkeycxt = null;
    relation.rd_partdesc = null;
    relation.rd_partdesc_nodetached = null;
    relation.rd_partdesc_nodetached_xmin = InvalidTransactionId;
    relation.rd_pdcxt = null;
    relation.rd_pddcxt = null;
    relation.rd_partcheck = null;
    relation.rd_partcheckvalid = false;
    relation.rd_partcheckcxt = null;
    // initialize access method information
    if (relation.rd_rel.relkind === RELKIND_INDEX || relation.rd_rel.relkind === RELKIND_PARTITIONED_INDEX) {
      RelationInitIndexAccessInfo(relation);
    } else if (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */ || relation.rd_rel.relkind === RELKIND_SEQUENCE) {
      RelationInitTableAccessMethod(relation);
    } else if (relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      // Do nothing: access methods are a setting that partitions can
      // inherit.
    } else {
    }
    // extract reloptions if any
    RelationParseRelOptions(relation, pg_class_tuple);
    // Fetch rules and triggers that affect this relation.
    //
    // Note that RelationBuildRuleLock() relies on this being done after
    // extracting the relation's reloptions.
    if (relation.rd_rel.relhasrules) {
      RelationBuildRuleLock(relation);
    } else {
      relation.rd_rules = null;
      relation.rd_rulescxt = null;
    }
    if (relation.rd_rel.relhastriggers) {
      RelationBuildTriggers(relation);
    } else {
      relation.trigdesc = null;
    }
    if (relation.rd_rel.relrowsecurity) {
      RelationBuildRowSecurity(relation);
    } else {
      relation.rd_rsdesc = null;
    }
    // initialize the relation lock manager information
    RelationInitLockInfo(relation); // see lmgr.c
    // initialize physical addressing information for the relation
    RelationInitPhysicalAddr(relation);
    // make sure relation is marked as having no open file yet
    relation.rd_smgr = null;
    // now we can free the memory allocated for pg_class_tuple
    heap_freetuple(pg_class_tuple);
    // If an invalidation arrived mid-build, start over.  Between here and the
    // end of this function, don't add code that does or reasonably could read
    // system catalogs.  That range must be free from invalidation processing
    // for the !insertIt case.  For the insertIt case, RelationCacheInsert()
    // will enroll this relation in ordinary relcache invalidation processing,
    if (InProgressEnt.at(in_progress_list, in_progress_offset).invalidated) {
      RelationDestroyRelation(relation, false);
      continue retry$again;
    }
    in_progress_list_len--;
    // Insert newly created relation into relcache hash table, if requested.
    //
    // There is one scenario in which we might find a hashtable entry already
    // present, even though our caller failed to find it: if the relation is a
    // system catalog or index that's used during relcache load, we might have
    // recursively created the same relcache entry during the preceding steps.
    // So allow RelationCacheInsert to delete any already-present relcache
    // entry for the same OID.  The already-present entry should have refcount
    // zero (else somebody forgot to close it); in the event that it doesn't,
    // we'll elog a WARNING and leak the already-present entry.
    if (insertIt) {
      {
        let hentry: RelIdCacheEnt = null;
        const found = [false];
        hentry = hash_search(RelationIdCache, typed(relation.rd_id$, "u32"), HASH_ENTER, found);
        if (found[0]) {
          const _old_rel: RelationData = hentry.reldesc;
          hentry.reldesc = relation;
          if (_old_rel.rd_refcnt === 0) {
            RelationDestroyRelation(_old_rel, false);
          } else if (Mode !== BootstrapProcessing) {
            elog(19, $c, 1367, 'RelationBuildDesc')?.("leaking still-referenced relcache entry for \"%s\"", _old_rel.rd_rel.relname.data);
          }
        } else {
          hentry.reldesc = relation;
        }
      }
    }
    // It's fully valid
    relation.rd_isvalid = true;
    return relation;
  }
}

/**
 * Initialize the physical addressing info (RelFileLocator) for a relcache entry
 *
 * Note: at the physical level, relations in the pg_global tablespace must
 * be treated as shared, even if relisshared isn't set.  Hence we do not
 * look at relisshared here.
 */
export function RelationInitPhysicalAddr(relation: RelationData): void {
  const oldnumber: RelFileNumber = relation.rd_locator.relNumber;
  // these relations kinds never have storage
  if (!(relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 105 /* 'i' */ || relation.rd_rel.relkind === 83 /* 'S' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */)) {
    return;
  }
  if (relation.rd_rel.reltablespace) {
    relation.rd_locator.spcOid = relation.rd_rel.reltablespace;
  } else {
    relation.rd_locator.spcOid = MyDatabaseTableSpace;
  }
  if (relation.rd_locator.spcOid === GLOBALTABLESPACE_OID) {
    relation.rd_locator.dbOid = InvalidOid;
  } else {
    relation.rd_locator.dbOid = MyDatabaseId;
  }
  if (relation.rd_rel.relfilenode) {
    // Even if we are using a decoding snapshot that doesn't represent the
    // current state of the catalog we need to make sure the filenode
    // points to the current file since the older file will be gone (or
    // truncated). The new file will still contain older rows so lookups
    // in them will work correctly. This wouldn't work correctly if
    // rewrites were allowed to change the schema in an incompatible way,
    // but those are prevented both on catalog tables and on user tables
    // declared as additional catalog tables.
    if (HistoricSnapshotActive() && ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (relation.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || relation.rd_createSubid === 0 && relation.rd_firstRelfilelocatorSubid === 0)) && (IsCatalogRelation(relation) || (relation.rd_options !== null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(relation.rd_options).user_catalog_table : 0) !== 0)) && IsTransactionState()) {
      let phys_tuple: HeapTupleData = null;
      let physrel: FormData_pg_class = null;
      phys_tuple = ScanPgRelation(relation.rd_id, relation.rd_id !== ClassOidIndexId, true);
      if (phys_tuple === null) {
        throw elog(21, $c, 1432, 'RelationInitPhysicalAddr')("could not find pg_class entry for %u", relation.rd_id);
      }
      physrel = FormData_pg_class.of(GETSTRUCT(phys_tuple));
      relation.rd_rel.reltablespace = physrel.reltablespace;
      relation.rd_rel.relfilenode = physrel.relfilenode;
      heap_freetuple(phys_tuple);
    }
    relation.rd_locator.relNumber = relation.rd_rel.relfilenode;
  } else {
    // Consult the relation mapper
    relation.rd_locator.relNumber = RelationMapOidToFilenumber(relation.rd_id, relation.rd_rel.relisshared);
    if (relation.rd_locator.relNumber === 0) {
      throw elog(21, $c, 1450, 'RelationInitPhysicalAddr')("could not find relation mapping for relation \"%s\", OID %u", relation.rd_rel.relname.data, relation.rd_id);
    }
  }
  // For RelationNeedsWAL() to answer correctly on parallel workers, restore
  // rd_firstRelfilelocatorSubid.  No subtransactions start or end while in
  // parallel mode, so the specific SubTransactionId does not matter.
  if (ParallelWorkerNumber >= 0 && oldnumber !== relation.rd_locator.relNumber) {
    if (RelFileLocatorSkippingWAL(setPlain(RelFileLocator.alloc(), relation.rd_locator, 12))) {
      relation.rd_firstRelfilelocatorSubid = TopSubTransactionId;
    } else {
      relation.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
    }
  }
}

/**
 * Fill in the IndexAmRoutine for an index relation.
 *
 * relation's rd_amhandler and rd_indexcxt must be valid already.
 */
export function InitIndexAmRoutine(relation: RelationData): void {
  let oldctx: MemoryContextData = null;
  // We formerly specified that the amhandler should return a palloc'd
  // struct.  That's now deprecated in favor of returning a pointer to a
  // static struct, but to avoid completely breaking old external AMs, run
  // the amhandler in the relation's rd_indexcxt.
  oldctx = MemoryContextSwitchTo(relation.rd_indexcxt);
  relation.rd_indam = GetIndexAmRoutine(relation.rd_amhandler);
  MemoryContextSwitchTo(oldctx);
}

/** Initialize index-access-method support data for an index relation */
export function RelationInitIndexAccessInfo(relation: RelationData): void {
  let tuple: HeapTupleData = null;
  let aform: FormData_pg_am = null;
  let indcollDatum: Datum = 0;
  let indclassDatum: Datum = 0;
  let indoptionDatum: Datum = 0;
  const isnull = [false];
  let indcoll: oidvector = null;
  let indclass: oidvector = null;
  let indoption: int2vector = null;
  let indexcxt: MemoryContextData = null;
  let oldcontext: MemoryContextData = null;
  let indnatts: number = 0;
  let indnkeyatts: number = 0;
  let amsupport: number = 0;
  // Make a copy of the pg_index entry for the index.  Since pg_index
  // contains variable-length and possibly-null fields, we have to do this
  // honestly rather than just treating it as a Form_pg_index struct.
  tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(relation.rd_id));
  if (tuple === null) {
    throw elog(21, $c, 1518, 'RelationInitIndexAccessInfo')("cache lookup failed for index %u", relation.rd_id);
  }
  oldcontext = MemoryContextSwitchTo(CacheMemoryContext);
  relation.rd_indextuple = heap_copytuple(tuple);
  relation.rd_index = FormData_pg_index.of(GETSTRUCT(relation.rd_indextuple));
  MemoryContextSwitchTo(oldcontext);
  ReleaseSysCache(tuple);
  // Look up the index's access method, save the OID of its handler function
  tuple = SearchSysCache1(AMOID, ObjectIdGetDatum(relation.rd_rel.relam));
  if (tuple === null) {
    throw elog(21, $c, 1532, 'RelationInitIndexAccessInfo')("cache lookup failed for access method %u", relation.rd_rel.relam);
  }
  aform = FormData_pg_am.of(GETSTRUCT(tuple));
  relation.rd_amhandler = aform.amhandler;
  ReleaseSysCache(tuple);
  indnatts = relation.rd_rel.relnatts;
  if (indnatts !== relation.rd_index.indnatts) {
    throw elog(21, $c, 1540, 'RelationInitIndexAccessInfo')("relnatts disagrees with indnatts for index %u", relation.rd_id);
  }
  indnkeyatts = relation.rd_index.indnkeyatts;
  // Make the private context to hold index access info.  The reason we need
  // a context, and not just a couple of pallocs, is so that we won't leak
  // any subsidiary info attached to fmgr lookup records.
  indexcxt = AllocSetContextCreateInternal(CacheMemoryContext, $("index info"), 0, 1024, 8192);
  relation.rd_indexcxt = indexcxt;
  MemoryContextSetIdentifier(indexcxt, MemoryContextStrdup(indexcxt, relation.rd_rel.relname.data));
  // Now we can fetch the index AM's API struct
  InitIndexAmRoutine(relation);
  // Allocate arrays to hold data. Opclasses are not used for included
  // columns, so allocate them for indnkeyatts only.
  relation.rd_opfamily = numbers(Uint32Array, indnkeyatts);
  relation.rd_opcintype = numbers(Uint32Array, indnkeyatts);
  amsupport = relation.rd_indam.amsupport;
  if (amsupport > 0) {
    const nsupport: number = indnatts * amsupport;
    relation.rd_support = numbers(Uint32Array, nsupport);
    relation.rd_supportinfo = allocObjs(FmgrInfo, nsupport);
  } else {
    relation.rd_support = null;
    relation.rd_supportinfo = null;
  }
  relation.rd_indcollation = numbers(Uint32Array, indnkeyatts);
  relation.rd_indoption = numbers(Int16Array, indnkeyatts);
  // indcollation cannot be referenced directly through the C struct,
  // because it comes after the variable-width indkey field.  Must extract
  // the datum the hard way...
  indcollDatum = fastgetattr(relation.rd_indextuple, Anum_pg_index_indcollation, GetPgIndexDescriptor(), isnull);
  indcoll = oidvector.of(DatumGetPointer(indcollDatum));
  copyNumbers(relation.rd_indcollation, 0, indcoll.values, 0, "u32", indnkeyatts * 4);
  // indclass cannot be referenced directly through the C struct, because it
  // comes after the variable-width indkey field.  Must extract the datum
  // the hard way...
  indclassDatum = fastgetattr(relation.rd_indextuple, Anum_pg_index_indclass, GetPgIndexDescriptor(), isnull);
  indclass = oidvector.of(DatumGetPointer(indclassDatum));
  // Fill the support procedure OID array, as well as the info about
  // opfamilies and opclass input types.  (aminfo and supportinfo are left
  // as zeroes, and are filled on-the-fly when used)
  IndexSupportInitialize(indclass, relation.rd_support, relation.rd_opfamily, relation.rd_opcintype, amsupport, toInt16(indnkeyatts));
  // Similarly extract indoption and copy it to the cache entry
  indoptionDatum = fastgetattr(relation.rd_indextuple, Anum_pg_index_indoption, GetPgIndexDescriptor(), isnull);
  indoption = int2vector.of(DatumGetPointer(indoptionDatum));
  copyNumbers(relation.rd_indoption, 0, indoption.values, 0, "i16", indnkeyatts * 2);
  RelationGetIndexAttOptions(relation, false);
  // expressions, predicate, exclusion caches will be filled later
  relation.rd_indexprs = null;
  relation.rd_indpred = null;
  relation.rd_exclops = null;
  relation.rd_exclprocs = null;
  relation.rd_exclstrats = null;
  relation.rd_amcache = null;
}

/**
 * IndexSupportInitialize
 *   Initializes an index's cached opclass information,
 *   given the index's pg_index.indclass entry.
 *
 * Data is returned into *indexSupport, *opFamily, and *opcInType,
 * which are arrays allocated by the caller.
 *
 * The caller also passes maxSupportNumber and maxAttributeNumber, since these
 * indicate the size of the arrays it has allocated --- but in practice these
 * numbers must always match those obtainable from the system catalog entries
 * for the index and access method.
 */
export function IndexSupportInitialize(indclass: oidvector, indexSupport: Arr<RegProcedure>, opFamily: Arr<Oid>, opcInType: Arr<Oid>, maxSupportNumber: StrategyNumber, maxAttributeNumber: AttrNumber): void {
  let attIndex: number = 0;
  for (attIndex = 0; attIndex < maxAttributeNumber; attIndex++) {
    let opcentry: OpClassCacheEnt = null;
    if (indclass.values$at(attIndex) === 0) {
      throw elog(21, $c, 1678, 'IndexSupportInitialize')("bogus pg_index tuple");
    }
    // look up the info for this opclass, using a cache
    opcentry = LookupOpclassInfo(indclass.values$at(attIndex), maxSupportNumber);
    // copy cached data into relcache entry
    opFamily[attIndex] = opcentry.opcfamily;
    opcInType[attIndex] = opcentry.opcintype;
    if (maxSupportNumber > 0) {
      copyNumbers(indexSupport, attIndex * maxSupportNumber, opcentry.supportProcs, 0, "u32", maxSupportNumber * 4);
    }
  }
}

/**
 * LookupOpclassInfo
 *
 * This routine maintains a per-opclass cache of the information needed
 * by IndexSupportInitialize().  This is more efficient than relying on
 * the catalog cache, because we can load all the info about a particular
 * opclass in a single indexscan of pg_amproc.
 *
 * The information from pg_am about expected range of support function
 * numbers is passed in, rather than being looked up, mainly because the
 * caller will have it already.
 *
 * Note there is no provision for flushing the cache.  This is OK at the
 * moment because there is no way to ALTER any interesting properties of an
 * existing opclass --- all you can do is drop it, which will result in
 * a useless but harmless dead entry in the cache.  To support altering
 * opclass membership (not the same as opfamily membership!), we'd need to
 * be able to flush this cache as well as the contents of relcache entries
 * for indexes.
 */
export function LookupOpclassInfo(operatorClassOid_in: Oid, numSupport: StrategyNumber): OpClassCacheEnt {
  const operatorClassOid = scalarBox("u32", operatorClassOid_in);
  let opcentry: OpClassCacheEnt = null;
  const found = [false];
  let rel: RelationData = null;
  let scan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let indexOK: boolean = false;
  if (OpClassCache === null) {
    // First time through: initialize the opclass cache
    // Also make sure CacheMemoryContext exists
    if (CacheMemoryContext === null) {
      CreateCacheMemoryContext();
    }
    const ctl = new HASHCTL();
    ctl.keysize = 4;
    ctl.entrysize = OpClassCacheEnt.$size, ctl.$entry = OpClassCacheEnt;
    OpClassCache = hash_create($("Operator class cache"), 64n, ctl, HASH_ELEM | HASH_BLOBS);
  }
  opcentry = hash_search(OpClassCache, typed(operatorClassOid, "u32"), HASH_ENTER, found);
  if (!found[0]) {
    // Initialize new entry
    opcentry.valid = false; // until known OK
    opcentry.numSupport = numSupport;
    opcentry.supportProcs = null; // filled below
  } else {
  }
  // When aggressively testing cache-flush hazards, we disable the operator
  // class cache and force reloading of the info on each call.  This models
  // no real-world behavior, since the cache entries are never invalidated
  // otherwise.  However it can be helpful for detecting bugs in the cache
  // loading logic itself, such as reliance on a non-nailed index.  Given
  // the limited use-case and the fact that this adds a great deal of
  // expense, we enable it only for high values of debug_discard_caches.
  if (opcentry.valid) {
    return opcentry;
  }
  // Need to fill in new entry.  First allocate space, unless we already did
  // so in some previous attempt.
  if (opcentry.supportProcs === null && numSupport > 0) {
    opcentry.supportProcs = numbers(Uint32Array, numSupport);
  }
  // To avoid infinite recursion during startup, force heap scans if we're
  // looking up info for the opclasses used by the indexes we would like to
  // reference here.
  indexOK = criticalRelcachesBuilt || operatorClassOid[0] !== OID_BTREE_OPS_OID && operatorClassOid[0] !== INT2_BTREE_OPS_OID;
  const skey = allocArray(ScanKeyData, 3);
  // We have to fetch the pg_opclass row to determine its opfamily and
  // opcintype, which are needed to look up related operators and functions.
  // It'd be convenient to use the syscache here, but that probably doesn't
  // work while bootstrapping.
  ScanKeyInit(skey[0], Anum_pg_opclass_oid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(operatorClassOid[0]));
  rel = table_open(OperatorClassRelationId, AccessShareLock);
  scan = systable_beginscan(rel, OpclassOidIndexId, indexOK, null, 1, firstOf(skey));
  if ((htup = systable_getnext(scan)) !== null) {
    const opclassform: FormData_pg_opclass = FormData_pg_opclass.of(GETSTRUCT(htup));
    opcentry.opcfamily = opclassform.opcfamily;
    opcentry.opcintype = opclassform.opcintype;
  } else {
    throw elog(21, $c, 1814, 'LookupOpclassInfo')("could not find tuple for opclass %u", operatorClassOid[0]);
  }
  systable_endscan(scan);
  table_close(rel, AccessShareLock);
  // Scan pg_amproc to obtain support procs for the opclass.  We only fetch
  // the default ones (those with lefttype = righttype = opcintype).
  if (numSupport > 0) {
    ScanKeyInit(skey[0], Anum_pg_amproc_amprocfamily, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(opcentry.opcfamily));
    ScanKeyInit(skey[1], Anum_pg_amproc_amproclefttype, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(opcentry.opcintype));
    ScanKeyInit(skey[2], Anum_pg_amproc_amprocrighttype, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(opcentry.opcintype));
    rel = table_open(AccessMethodProcedureRelationId, AccessShareLock);
    scan = systable_beginscan(rel, AccessMethodProcedureIndexId, indexOK, null, 3, firstOf(skey));
    while ((htup = systable_getnext(scan)) !== null) {
      const amprocform: FormData_pg_amproc = FormData_pg_amproc.of(GETSTRUCT(htup));
      if (amprocform.amprocnum <= 0 || (amprocform.amprocnum & 0xffff) > numSupport) {
        throw elog(21, $c, 1847, 'LookupOpclassInfo')("invalid amproc number %d for opclass %u", amprocform.amprocnum, operatorClassOid[0]);
      }
      opcentry.supportProcs[amprocform.amprocnum - 1] = amprocform.amproc;
    }
    systable_endscan(scan);
    table_close(rel, AccessShareLock);
  }
  opcentry.valid = true;
  return opcentry;
}

/**
 * Fill in the TableAmRoutine for a relation
 *
 * relation's rd_amhandler must be valid already.
 */
export function InitTableAmRoutine(relation: RelationData): void {
  relation.rd_tableam = GetTableAmRoutine(relation.rd_amhandler);
}

/** Initialize table access method support for a table like relation */
export function RelationInitTableAccessMethod(relation: RelationData): void {
  let tuple: HeapTupleData = null;
  let aform: FormData_pg_am = null;
  if (relation.rd_rel.relkind === RELKIND_SEQUENCE) {
    // Sequences are currently accessed like heap tables, but it doesn't
    // seem prudent to show that in the catalog. So just overwrite it
    // here.
    relation.rd_amhandler = F_HEAP_TABLEAM_HANDLER;
  } else if (IsCatalogRelation(relation)) {
    // Avoid doing a syscache lookup for catalog tables.
    relation.rd_amhandler = F_HEAP_TABLEAM_HANDLER;
  } else {
    // Look up the table access method, save the OID of its handler
    // function.
    tuple = SearchSysCache1(AMOID, ObjectIdGetDatum(relation.rd_rel.relam));
    if (tuple === null) {
      throw elog(21, $c, 1910, 'RelationInitTableAccessMethod')("cache lookup failed for access method %u", relation.rd_rel.relam);
    }
    aform = FormData_pg_am.of(GETSTRUCT(tuple));
    relation.rd_amhandler = aform.amhandler;
    ReleaseSysCache(tuple);
  }
  // Now we can fetch the table AM's API struct
  InitTableAmRoutine(relation);
}

/**
 *   formrdesc
 *
 *   This is a special cut-down version of RelationBuildDesc(),
 *   used while initializing the relcache.
 *   The relation descriptor is built just from the supplied parameters,
 *   without actually looking at any system table entries.  We cheat
 *   quite a lot since we only need to work for a few basic system
 *   catalogs.
 *
 * The catalogs this is used for can't have constraints (except attnotnull),
 * default values, rules, or triggers, since we don't cope with any of that.
 * (Well, actually, this only matters for properties that need to be valid
 * during bootstrap or before RelationCacheInitializePhase3 runs, and none of
 * these properties matter then...)
 *
 * NOTE: we assume we are already switched into CacheMemoryContext.
 */
export function formrdesc(relationName: Ptr, relationReltype: Oid, isshared: boolean, natts: number, attrs: FormData_pg_attribute): void {
  let relation: RelationData = null;
  let i: number = 0;
  let has_not_null: boolean = false;
  // allocate new relation desc, clear all fields of reldesc
  relation = new RelationData();
  // make sure relation is marked as having no open file yet
  relation.rd_smgr = null;
  // initialize reference count: 1 because it is nailed in cache
  relation.rd_refcnt = 1;
  // all entries built with this routine are nailed-in-cache; none are for
  // new or temp relations.
  relation.rd_isnailed = true;
  relation.rd_createSubid = InvalidSubTransactionId;
  relation.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
  relation.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
  relation.rd_droppedSubid = InvalidSubTransactionId;
  relation.rd_backend = -1;
  relation.rd_islocaltemp = false;
  // initialize relation tuple form
  //
  // The data we insert here is pretty incomplete/bogus, but it'll serve to
  // get us launched.  RelationCacheInitializePhase3() will read the real
  // data from pg_class and replace what we've done here.  Note in
  // particular that relowner is left as zero; this cues
  // RelationCacheInitializePhase3 that the real data isn't there yet.
  relation.rd_rel = FormData_pg_class.palloc(CLASS_TUPLE_SIZE);
  namestrcpy(relation.rd_rel.relname, relationName);
  relation.rd_rel.relnamespace = PG_CATALOG_NAMESPACE;
  relation.rd_rel.reltype = relationReltype;
  // It's important to distinguish between shared and non-shared relations,
  // even at bootstrap time, to make sure we know where they are stored.
  relation.rd_rel.relisshared = isshared;
  if (isshared) {
    relation.rd_rel.reltablespace = GLOBALTABLESPACE_OID;
  }
  // formrdesc is used only for permanent relations
  relation.rd_rel.relpersistence = RELPERSISTENCE_PERMANENT;
  // ... and they're always populated, too
  relation.rd_rel.relispopulated = true;
  relation.rd_rel.relreplident = REPLICA_IDENTITY_NOTHING;
  relation.rd_rel.relpages = 0;
  relation.rd_rel.reltuples = Math.fround(-1);
  relation.rd_rel.relallvisible = 0;
  relation.rd_rel.relallfrozen = 0;
  relation.rd_rel.relkind = RELKIND_RELATION;
  relation.rd_rel.relnatts = toInt16(natts);
  // initialize attribute tuple form
  //
  // Unlike the case with the relation tuple, this data had better be right
  // because it will never be replaced.  The data comes from
  // src/include/catalog/ headers via genbki.pl.
  relation.rd_att = CreateTemplateTupleDesc(natts);
  relation.rd_att.tdrefcount = 1; // mark as refcounted
  relation.rd_att.tdtypeid = relationReltype;
  relation.rd_att.tdtypmod = -1; // just to be sure
  // initialize tuple desc info
  has_not_null = false;
  for (i = 0; i < natts; i++) {
    memcpy(TupleDescAttr(relation.rd_att, i), FormData_pg_attribute.at(attrs, i), ATTRIBUTE_FIXED_PART_SIZE);
    has_not_null = (+has_not_null | +FormData_pg_attribute.at(attrs, i).attnotnull) !== 0;
    populate_compact_attribute(relation.rd_att, i);
  }
  TupleDescFinalize(relation.rd_att);
  // mark not-null status
  if (has_not_null) {
    const constr: TupleConstr = new TupleConstr();
    constr.has_not_null = true;
    relation.rd_att.constr = constr;
  }
  // initialize relation id from info in att array (my, this is ugly)
  relation.rd_id = TupleDescAttr(relation.rd_att, 0).attrelid;
  // All relations made with formrdesc are mapped.  This is necessarily so
  // because there is no other way to know what filenumber they currently
  // have.  In bootstrap mode, add them to the initial relation mapper data,
  // specifying that the initial filenumber is the same as the OID.
  relation.rd_rel.relfilenode = InvalidRelFileNumber;
  if (Mode === BootstrapProcessing) {
    RelationMapUpdateMap(relation.rd_id, relation.rd_id, isshared, true);
  }
  // initialize the relation lock manager information
  RelationInitLockInfo(relation); // see lmgr.c
  // initialize physical addressing information for the relation
  RelationInitPhysicalAddr(relation);
  // initialize the table am handler
  relation.rd_rel.relam = HEAP_TABLE_AM_OID;
  relation.rd_tableam = GetHeapamTableAmRoutine();
  // initialize the rel-has-index flag, using hardwired knowledge
  if (Mode === BootstrapProcessing) {
    // In bootstrap mode, we have no indexes
    relation.rd_rel.relhasindex = false;
  } else {
    // Otherwise, all the rels formrdesc is used for have indexes
    relation.rd_rel.relhasindex = true;
  }
  // add new reldesc to relcache
  {
    let hentry: RelIdCacheEnt = null;
    const found = [false];
    hentry = hash_search(RelationIdCache, typed(relation.rd_id$, "u32"), HASH_ENTER, found);
    if (found[0]) {
      const _old_rel: RelationData = hentry.reldesc;
      hentry.reldesc = relation;
      if (_old_rel.rd_refcnt === 0) {
        RelationDestroyRelation(_old_rel, false);
      } else if (Mode !== BootstrapProcessing) {
        elog(19, $c, 2100, 'formrdesc')?.("leaking still-referenced relcache entry for \"%s\"", _old_rel.rd_rel.relname.data);
      }
    } else {
      hentry.reldesc = relation;
    }
  }
  // It's fully valid
  relation.rd_isvalid = true;
}

// Relation Descriptor Lookup Interface

/**
 *   RelationIdGetRelation
 *
 *   Lookup a reldesc by OID; make one if not already in cache.
 *
 *   Returns NULL if no pg_class row could be found for the given relid
 *   (suggesting we are trying to access a just-deleted relation).
 *   Any other error is reported via elog.
 *
 *   NB: caller should already have at least AccessShareLock on the
 *   relation ID, else there are nasty race conditions.
 *
 *   NB: relation ref count is incremented, or set to 1 if new entry.
 *   Caller should eventually decrement count.  (Usually,
 *   that happens by calling RelationClose().)
 */
export function RelationIdGetRelation(relationId_in: Oid): RelationData {
  const relationId = scalarBox("u32", relationId_in);
  let rd: RelationData = null;
  AssertCouldGetRelation();
  // first try to find reldesc in the cache
  {
    let hentry: RelIdCacheEnt = null;
    hentry = hash_search(RelationIdCache, typed(relationId, "u32"), HASH_FIND, null);
    if (hentry) {
      rd = hentry.reldesc;
    } else {
      rd = null;
    }
  }
  if (rd !== null) {
    // return NULL for dropped relations
    if (rd.rd_droppedSubid !== InvalidSubTransactionId) {
      return null;
    }
    RelationIncrementReferenceCount(rd);
    // revalidate cache entry if necessary
    if (!rd.rd_isvalid) {
      RelationRebuildRelation(rd);
      // Normally entries need to be valid here, but before the relcache
      // has been initialized, not enough infrastructure exists to
      // perform pg_class lookups. The structure of such entries doesn't
      // change, but we still want to update the rd_rel entry. So
      // rd_isvalid = false is left in place for a later lookup.
    }
    return rd;
  }
  // no reldesc in the cache, so have RelationBuildDesc() build one and add
  // it.
  rd = RelationBuildDesc(relationId[0], true);
  if (rd !== null) {
    RelationIncrementReferenceCount(rd);
  }
  return rd;
}

// cache invalidation support routines
// ResourceOwner callbacks to track relcache references
export const relref_resowner_desc: ResourceOwnerDesc = struct(ResourceOwnerDesc, { name: $("relcache reference"), release_phase: RESOURCE_RELEASE_BEFORE_LOCKS, release_priority: RELEASE_PRIO_RELCACHE_REFS, ReleaseResource: ResOwnerReleaseRelation, DebugPrint: ResOwnerPrintRelCache });

/** Convenience wrappers over ResourceOwnerRemember/Forget */
export function ResourceOwnerRememberRelationRef(owner: ResourceOwnerData, rel: RelationData): void {
  ResourceOwnerRemember(owner, rel ?? 0, relref_resowner_desc);
}

export function ResourceOwnerForgetRelationRef(owner: ResourceOwnerData, rel: RelationData): void {
  ResourceOwnerForget(owner, rel ?? 0, relref_resowner_desc);
}

/**
 * RelationIncrementReferenceCount
 *   Increments relation reference count.
 *
 * Note: bootstrap mode has its own weird ideas about relation refcount
 * behavior; we ought to fix it someday, but for now, just disable
 * reference count ownership tracking in bootstrap mode.
 */
export function RelationIncrementReferenceCount(rel: RelationData): void {
  ResourceOwnerEnlarge(CurrentResourceOwner);
  rel.rd_refcnt += 1;
  if (Mode !== BootstrapProcessing) {
    ResourceOwnerRememberRelationRef(CurrentResourceOwner, rel);
  }
}

/**
 * RelationDecrementReferenceCount
 *   Decrements relation reference count.
 */
export function RelationDecrementReferenceCount(rel: RelationData): void {
  rel.rd_refcnt -= 1;
  if (Mode !== BootstrapProcessing) {
    ResourceOwnerForgetRelationRef(CurrentResourceOwner, rel);
  }
}

/**
 * RelationClose - close an open relation
 *
 * Actually, we just decrement the refcount.
 *
 * NOTE: if compiled with -DRELCACHE_FORCE_RELEASE then relcache entries
 * will be freed as soon as their refcount goes to zero.  In combination
 * with aset.c's CLOBBER_FREED_MEMORY option, this provides a good test
 * to catch references to already-released relcache entries.  It slows
 * things down quite a bit, however.
 */
export function RelationClose(relation: RelationData): void {
  // Note: no locking manipulations needed
  RelationDecrementReferenceCount(relation);
  RelationCloseCleanup(relation);
}

export function RelationCloseCleanup(relation: RelationData): void {
  // If the relation is no longer open in this session, we can clean up any
  // stale partition descriptors it has.  This is unlikely, so check to see
  // if there are child contexts before expending a call to mcxt.c.
  if (relation.rd_refcnt === 0) {
    if (relation.rd_pdcxt !== null && relation.rd_pdcxt.firstchild !== null) {
      MemoryContextDeleteChildren(relation.rd_pdcxt);
    }
    if (relation.rd_pddcxt !== null && relation.rd_pddcxt.firstchild !== null) {
      MemoryContextDeleteChildren(relation.rd_pddcxt);
    }
  }
}

/**
 * RelationReloadIndexInfo - reload minimal information for an open index
 *
 * This function is used only for indexes.  A relcache inval on an index
 * can mean that its pg_class or pg_index row changed.  There are only
 * very limited changes that are allowed to an existing index's schema,
 * so we can update the relcache entry without a complete rebuild; which
 * is fortunate because we can't rebuild an index entry that is "nailed"
 * and/or in active use.  We support full replacement of the pg_class row,
 * as well as updates of a few simple fields of the pg_index row.
 *
 * We assume that at the time we are called, we have at least AccessShareLock
 * on the target index.
 *
 * If the target index is an index on pg_class or pg_index, we'd better have
 * previously gotten at least AccessShareLock on its underlying catalog,
 * else we are at risk of deadlock against someone trying to exclusive-lock
 * the heap and index in that order.  This is ensured in current usage by
 * only applying this to indexes being opened or having positive refcount.
 */
export function RelationReloadIndexInfo(relation: RelationData): void {
  let indexOK: boolean = false;
  let pg_class_tuple: HeapTupleData = null;
  let relp: FormData_pg_class = null;
  // Should be called only for invalidated, live indexes
  // If it's a shared index, we might be called before backend startup has
  // finished selecting a database, in which case we have no way to read
  // pg_class yet.  However, a shared index can never have any significant
  // schema updates, so it's okay to mostly ignore the invalidation signal.
  // Its physical relfilenumber might've changed, but that's all.  Update
  // the physical relfilenumber, mark it valid and return without doing
  // anything more.
  if (relation.rd_rel.relisshared && !criticalRelcachesBuilt) {
    RelationInitPhysicalAddr(relation);
    relation.rd_isvalid = true;
    return;
  }
  // Read the pg_class row
  //
  // Don't try to use an indexscan of pg_class_oid_index to reload the info
  // for pg_class_oid_index ...
  indexOK = relation.rd_id !== ClassOidIndexId;
  pg_class_tuple = ScanPgRelation(relation.rd_id, indexOK, false);
  if (pg_class_tuple === null) {
    throw elog(21, $c, 2360, 'RelationReloadIndexInfo')("could not find pg_class tuple for index %u", relation.rd_id);
  }
  relp = FormData_pg_class.of(GETSTRUCT(pg_class_tuple));
  memcpy(relation.rd_rel, relp, CLASS_TUPLE_SIZE);
  // Reload reloptions in case they changed
  if (relation.rd_options) {
    pfree(relation.rd_options);
  }
  RelationParseRelOptions(relation, pg_class_tuple);
  // done with pg_class tuple
  heap_freetuple(pg_class_tuple);
  // We must recalculate physical address in case it changed
  RelationInitPhysicalAddr(relation);
  // For a non-catalog index (this includes the TOAST index of a user
  // table), there are fields of the pg_index row that are allowed to
  // change, so re-read that row and update the relcache entry.  Most of the
  // info derived from pg_index (such as support function lookup info)
  // cannot change, and indeed the whole point of this routine is to update
  // the relcache entry without clobbering that data; so wholesale
  // replacement is not appropriate.
  if (!IsCatalogRelation(relation)) {
    let tuple: HeapTupleData = null;
    let index: FormData_pg_index = null;
    tuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(relation.rd_id));
    if (tuple === null) {
      throw elog(21, $c, 2390, 'RelationReloadIndexInfo')("cache lookup failed for index %u", relation.rd_id);
    }
    index = FormData_pg_index.of(GETSTRUCT(tuple));
    // Basically, let's just copy all the bool fields.  There are one or
    // two of these that can't actually change in the current code, but
    // it's not worth it to track exactly which ones they are.  None of
    // the array fields are allowed to change, though.
    relation.rd_index.indisunique = index.indisunique;
    relation.rd_index.indnullsnotdistinct = index.indnullsnotdistinct;
    relation.rd_index.indisprimary = index.indisprimary;
    relation.rd_index.indisexclusion = index.indisexclusion;
    relation.rd_index.indimmediate = index.indimmediate;
    relation.rd_index.indisclustered = index.indisclustered;
    relation.rd_index.indisvalid = index.indisvalid;
    relation.rd_index.indcheckxmin = index.indcheckxmin;
    relation.rd_index.indisready = index.indisready;
    relation.rd_index.indislive = index.indislive;
    relation.rd_index.indisreplident = index.indisreplident;
    // Copy xmin too, as that is needed to make sense of indcheckxmin
    HeapTupleHeaderSetXmin(relation.rd_indextuple.t_data, HeapTupleHeaderGetXmin(tuple.t_data));
    ReleaseSysCache(tuple);
  }
  // Okay, now it's valid again
  relation.rd_isvalid = true;
}

/**
 * RelationReloadNailed - reload minimal information for nailed relations.
 *
 * The structure of a nailed relation can never change (which is good, because
 * we rely on knowing their structure to be able to read catalog content). But
 * some parts, e.g. pg_class.relfrozenxid, are still important to have
 * accurate content for. Therefore those need to be reloaded after the arrival
 * of invalidations.
 */
export function RelationReloadNailed(relation: RelationData): void {
  // Should be called only for invalidated, nailed relations
  // nailed indexes are handled by RelationReloadIndexInfo()
  AssertCouldGetRelation();
  // Redo RelationInitPhysicalAddr in case it is a mapped relation whose
  // mapping changed.
  RelationInitPhysicalAddr(relation);
  // Reload a non-index entry.  We can't easily do so if relcaches aren't
  // yet built, but that's fine because at that stage the attributes that
  // need to be current (like relfrozenxid) aren't yet accessed.  To ensure
  // the entry will later be revalidated, we leave it in invalid state, but
  // allow use (cf. RelationIdGetRelation()).
  if (criticalRelcachesBuilt) {
    let pg_class_tuple: HeapTupleData = null;
    let relp: FormData_pg_class = null;
    // NB: Mark the entry as valid before starting to scan, to avoid
    // self-recursion when re-building pg_class.
    relation.rd_isvalid = true;
    pg_class_tuple = ScanPgRelation(relation.rd_id, true, false);
    relp = FormData_pg_class.of(GETSTRUCT(pg_class_tuple));
    memcpy(relation.rd_rel, relp, CLASS_TUPLE_SIZE);
    heap_freetuple(pg_class_tuple);
    // Again mark as valid, to protect against concurrently arriving
    // invalidations.
    relation.rd_isvalid = true;
  }
}

/**
 * RelationDestroyRelation
 *
 * Physically delete a relation cache entry and all subsidiary data.
 * Caller must already have unhooked the entry from the hash table.
 */
export function RelationDestroyRelation(relation: RelationData, remember_tupdesc: boolean): void {
  // Make sure smgr and lower levels close the relation's files, if they
  // weren't closed already.  (This was probably done by caller, but let's
  // just be real sure.)
  RelationCloseSmgr(relation);
  // break mutual link with stats entry
  pgstat_unlink_relation(relation);
  // Free all the subsidiary data structures of the relcache entry, then the
  // entry itself.
  if (relation.rd_rel) {
    pfree(relation.rd_rel);
  }
  // can't use DecrTupleDescRefCount here
  if (--relation.rd_att.tdrefcount === 0) {
    // If we Rebuilt a relcache entry during a transaction then its
    // possible we did that because the TupDesc changed as the result of
    // an ALTER TABLE that ran at less than AccessExclusiveLock. It's
    // possible someone copied that TupDesc, in which case the copy would
    // point to free'd memory. So if we rebuild an entry we keep the
    // TupDesc around until end of transaction, to be safe.
    if (remember_tupdesc) {
      RememberToFreeTupleDescAtEOX(relation.rd_att);
    } else {
      FreeTupleDesc(relation.rd_att);
    }
  }
  FreeTriggerDesc(relation.trigdesc);
  list_free_deep(relation.rd_fkeylist);
  list_free(relation.rd_indexlist);
  list_free(relation.rd_statlist);
  bms_free(relation.rd_keyattr);
  bms_free(relation.rd_pkattr);
  bms_free(relation.rd_idattr);
  bms_free(relation.rd_hotblockingattr);
  bms_free(relation.rd_summarizedattr);
  if (relation.rd_pubdesc) {
    pfree(relation.rd_pubdesc);
  }
  if (relation.rd_options) {
    pfree(relation.rd_options);
  }
  if (relation.rd_indextuple) {
    pfree(relation.rd_indextuple);
  }
  if (relation.rd_amcache) {
    pfree(relation.rd_amcache);
  }
  if (relation.rd_fdwroutine) {
    pfree(relation.rd_fdwroutine);
  }
  if (relation.rd_indexcxt) {
    MemoryContextDelete(relation.rd_indexcxt);
  }
  if (relation.rd_rulescxt) {
    MemoryContextDelete(relation.rd_rulescxt);
  }
  if (relation.rd_rsdesc) {
    MemoryContextDelete(relation.rd_rsdesc.rscxt);
  }
  if (relation.rd_partkeycxt) {
    MemoryContextDelete(relation.rd_partkeycxt);
  }
  if (relation.rd_pdcxt) {
    MemoryContextDelete(relation.rd_pdcxt);
  }
  if (relation.rd_pddcxt) {
    MemoryContextDelete(relation.rd_pddcxt);
  }
  if (relation.rd_partcheckcxt) {
    MemoryContextDelete(relation.rd_partcheckcxt);
  }
  pfree(relation);
}

/**
 * RelationInvalidateRelation - mark a relation cache entry as invalid
 *
 * An entry that's marked as invalid will be reloaded on next access.
 */
export function RelationInvalidateRelation(relation: RelationData): void {
  // Make sure smgr and lower levels close the relation's files, if they
  // weren't closed already.  If the relation is not getting deleted, the
  // next smgr access should reopen the files automatically.  This ensures
  // that the low-level file access state is updated after, say, a vacuum
  // truncation.
  RelationCloseSmgr(relation);
  // Free AM cached data, if any
  if (relation.rd_amcache) {
    pfree(relation.rd_amcache);
  }
  relation.rd_amcache = null;
  relation.rd_isvalid = false;
}

/**
 * RelationClearRelation - physically blow away a relation cache entry
 *
 * The caller must ensure that the entry is no longer needed, i.e. its
 * reference count is zero.  Also, the rel or its storage must not be created
 * in the current transaction (rd_createSubid and rd_firstRelfilelocatorSubid
 * must not be set).
 */
export function RelationClearRelation(relation: RelationData): void {
  // Relations created in the same transaction must never be removed, see
  // RelationFlushRelation.
  // first mark it as invalid
  RelationInvalidateRelation(relation);
  // Remove it from the hash table
  {
    let hentry: RelIdCacheEnt = null;
    hentry = hash_search(RelationIdCache, typed(relation.rd_id$, "u32"), HASH_REMOVE, null);
    if (hentry === null) {
      elog(19, $c, 2611, 'RelationClearRelation')?.("failed to delete relcache entry for OID %u", relation.rd_id);
    }
  }
  // And release storage
  RelationDestroyRelation(relation, false);
}

/**
 * RelationRebuildRelation - rebuild a relation cache entry in place
 *
 * Reset and rebuild a relation cache entry from scratch (that is, from
 * catalog entries).  This is used when we are notified of a change to an open
 * relation (one with refcount > 0).  The entry is reconstructed without
 * moving the physical RelationData record, so that the refcount holder's
 * pointer is still valid.
 *
 * NB: when rebuilding, we'd better hold some lock on the relation, else the
 * catalog data we need to read could be changing under us.  Also, a rel to be
 * rebuilt had better have refcnt > 0.  This is because a sinval reset could
 * happen while we're accessing the catalogs, and the rel would get blown away
 * underneath us by RelationCacheInvalidate if it has zero refcnt.
 */
export function RelationRebuildRelation(relation: RelationData): void {
  AssertCouldGetRelation();
  // there is no reason to ever rebuild a dropped relation
  // Close and mark it as invalid until we've finished the rebuild
  RelationInvalidateRelation(relation);
  // Indexes only have a limited number of possible schema changes, and we
  // don't want to use the full-blown procedure because it's a headache for
  // indexes that reload itself depends on.
  //
  // As an exception, use the full procedure if the index access info hasn't
  // been initialized yet.  Index creation relies on that: it first builds
  // the relcache entry with RelationBuildLocalRelation(), creates the
  // pg_index tuple only after that, and then relies on
  // CommandCounterIncrement to load the pg_index contents.
  if ((relation.rd_rel.relkind === RELKIND_INDEX || relation.rd_rel.relkind === RELKIND_PARTITIONED_INDEX) && relation.rd_indexcxt !== null) {
    RelationReloadIndexInfo(relation);
    return;
  // Nailed relations are handled separately.
  } else if (relation.rd_isnailed) {
    RelationReloadNailed(relation);
    return;
  } else {
    // Our strategy for rebuilding an open relcache entry is to build a
    // new entry from scratch, swap its contents with the old entry, and
    // finally delete the new entry (along with any infrastructure swapped
    // over from the old entry).  This is to avoid trouble in case an
    // error causes us to lose control partway through.  The old entry
    // will still be marked !rd_isvalid, so we'll try to rebuild it again
    // on next access.  Meanwhile it's not any less valid than it was
    // before, so any code that might expect to continue accessing it
    // isn't hurt by the rebuild failure.  (Consider for example a
    // subtransaction that ALTERs a table and then gets canceled partway
    // through the cache entry rebuild.  The outer transaction should
    // still see the not-modified cache entry as valid.)  The worst
    // consequence of an error is leaking the necessarily-unreferenced new
    // entry, and this shouldn't happen often enough for that to be a big
    // problem.
    //
    // When rebuilding an open relcache entry, we must preserve ref count,
    // rd_*Subid, and rd_toastoid state.  Also attempt to preserve the
    // pg_class entry (rd_rel), tupledesc, rewrite-rule, partition key,
    // and partition descriptor substructures in place, because various
    // places assume that these structures won't move while they are
    // working with an open relcache entry.  (Note:  the refcount
    // mechanism for tupledescs might someday allow us to remove this hack
    // for the tupledesc.)
    //
    // Note that this process does not touch CurrentResourceOwner; which
    // is good because whatever ref counts the entry may have do not
    // necessarily belong to that resource owner.
    let newrel: RelationData = null;
    const save_relid: Oid = relation.rd_id;
    let keep_tupdesc: boolean = false;
    let keep_rules: boolean = false;
    let keep_policies: boolean = false;
    let keep_partkey: boolean = false;
    // Build temporary entry, but don't link it into hashtable
    newrel = RelationBuildDesc(save_relid, false);
    // Between here and the end of the swap, don't add code that does or
    // reasonably could read system catalogs.  That range must be free
    // from invalidation processing.  See RelationBuildDesc() manipulation
    // of in_progress_list.
    if (newrel === null) {
      // We can validly get here, if we're using a historic snapshot in
      // which a relation, accessed from outside logical decoding, is
      // still invisible. In that case it's fine to just mark the
      // relation as invalid and return - it'll fully get reloaded by
      // the cache reset at the end of logical decoding (or at the next
      // access).  During normal processing we don't want to ignore this
      // case as it shouldn't happen there, as explained below.
      if (HistoricSnapshotActive()) {
        return;
      }
      // This shouldn't happen as dropping a relation is intended to be
      // impossible if still referenced (cf. CheckTableNotInUse()). But
      // if we get here anyway, we can't just delete the relcache entry,
      // as it possibly could get accessed later (as e.g. the error
      // might get trapped and handled via a subtransaction rollback).
      throw elog(21, $c, 2737, 'RelationRebuildRelation')("relation %u deleted while still in use", save_relid);
    }
    // If we were to, again, have cases of the relkind of a relcache entry
    // changing, we would need to ensure that pgstats does not get
    // confused.
    keep_tupdesc = equalTupleDescs(relation.rd_att, newrel.rd_att);
    keep_rules = equalRuleLocks(relation.rd_rules, newrel.rd_rules);
    keep_policies = equalRSDesc(relation.rd_rsdesc, newrel.rd_rsdesc);
    // partkey is immutable once set up, so we can always keep it
    keep_partkey = relation.rd_partkey !== null;
    {
      // Perform swapping of the relcache entry contents.  Within this
      // process the old entry is momentarily invalid, so there *must* be no
      // possibility of CHECK_FOR_INTERRUPTS within this sequence. Do it in
      // all-in-line code for safety.
      //
      // Since the vast majority of fields should be swapped, our method is
      // to swap the whole structures and then re-swap those few fields we
      // didn't want swapped.
      // swap all Relation struct fields
      const tmpstruct = new RelationData();
      tmpstruct.$set(newrel);
      newrel.$set(relation);
      relation.$set(tmpstruct);
    }
    // rd_smgr must not be swapped, due to back-links from smgr level
    {
      const _tmp: SMgrRelationData = newrel.rd_smgr;
      newrel.rd_smgr = relation.rd_smgr;
      relation.rd_smgr = _tmp;
    }
    // rd_refcnt must be preserved
    {
      const _tmp: number = newrel.rd_refcnt;
      newrel.rd_refcnt = relation.rd_refcnt;
      relation.rd_refcnt = _tmp;
    }
    // isnailed shouldn't change
    // creation sub-XIDs must be preserved
    {
      const _tmp: SubTransactionId = newrel.rd_createSubid;
      newrel.rd_createSubid = relation.rd_createSubid;
      relation.rd_createSubid = _tmp;
    }
    {
      const _tmp: SubTransactionId = newrel.rd_newRelfilelocatorSubid;
      newrel.rd_newRelfilelocatorSubid = relation.rd_newRelfilelocatorSubid;
      relation.rd_newRelfilelocatorSubid = _tmp;
    }
    {
      const _tmp: SubTransactionId = newrel.rd_firstRelfilelocatorSubid;
      newrel.rd_firstRelfilelocatorSubid = relation.rd_firstRelfilelocatorSubid;
      relation.rd_firstRelfilelocatorSubid = _tmp;
    }
    {
      const _tmp: SubTransactionId = newrel.rd_droppedSubid;
      newrel.rd_droppedSubid = relation.rd_droppedSubid;
      relation.rd_droppedSubid = _tmp;
    }
    // un-swap rd_rel pointers, swap contents instead
    {
      const _tmp: FormData_pg_class = newrel.rd_rel;
      newrel.rd_rel = relation.rd_rel;
      relation.rd_rel = _tmp;
    }
    // ... but actually, we don't have to update newrel->rd_rel
    memcpy(relation.rd_rel, newrel.rd_rel, CLASS_TUPLE_SIZE);
    // preserve old tupledesc, rules, policies if no logical change
    if (keep_tupdesc) {
      {
        const _tmp: TupleDescData = newrel.rd_att;
        newrel.rd_att = relation.rd_att;
        relation.rd_att = _tmp;
      }
    }
    if (keep_rules) {
      {
        const _tmp: RuleLock = newrel.rd_rules;
        newrel.rd_rules = relation.rd_rules;
        relation.rd_rules = _tmp;
      }
      {
        const _tmp: MemoryContextData = newrel.rd_rulescxt;
        newrel.rd_rulescxt = relation.rd_rulescxt;
        relation.rd_rulescxt = _tmp;
      }
    }
    if (keep_policies) {
      {
        const _tmp: RowSecurityDesc = newrel.rd_rsdesc;
        newrel.rd_rsdesc = relation.rd_rsdesc;
        relation.rd_rsdesc = _tmp;
      }
    }
    // toast OID override must be preserved
    {
      const _tmp: Oid = newrel.rd_toastoid;
      newrel.rd_toastoid = relation.rd_toastoid;
      relation.rd_toastoid = _tmp;
    }
    // pgstat_info / enabled must be preserved
    {
      const _tmp: PgStat_TableStatus = newrel.pgstat_info;
      newrel.pgstat_info = relation.pgstat_info;
      relation.pgstat_info = _tmp;
    }
    {
      const _tmp: boolean = newrel.pgstat_enabled;
      newrel.pgstat_enabled = relation.pgstat_enabled;
      relation.pgstat_enabled = _tmp;
    }
    // preserve old partition key if we have one
    if (keep_partkey) {
      {
        const _tmp: PartitionKeyData = newrel.rd_partkey;
        newrel.rd_partkey = relation.rd_partkey;
        relation.rd_partkey = _tmp;
      }
      {
        const _tmp: MemoryContextData = newrel.rd_partkeycxt;
        newrel.rd_partkeycxt = relation.rd_partkeycxt;
        relation.rd_partkeycxt = _tmp;
      }
    }
    if (newrel.rd_pdcxt !== null || newrel.rd_pddcxt !== null) {
      // We are rebuilding a partitioned relation with a non-zero
      // reference count, so we must keep the old partition descriptor
      // around, in case there's a PartitionDirectory with a pointer to
      // it.  This means we can't free the old rd_pdcxt yet.  (This is
      // necessary because RelationGetPartitionDesc hands out direct
      // pointers to the relcache's data structure, unlike our usual
      // practice which is to hand out copies.  We'd have the same
      // problem with rd_partkey, except that we always preserve that
      // once created.)
      //
      // To ensure that it's not leaked completely, re-attach it to the
      // new reldesc, or make it a child of the new reldesc's rd_pdcxt
      // in the unlikely event that there is one already.  (Compare hack
      // in RelationBuildPartitionDesc.)  RelationClose will clean up
      // any such contexts once the reference count reaches zero.
      //
      // In the case where the reference count is zero, this code is not
      // reached, which should be OK because in that case there should
      // be no PartitionDirectory with a pointer to the old entry.
      //
      // Note that newrel and relation have already been swapped, so the
      // "old" partition descriptor is actually the one hanging off of
      // newrel.
      relation.rd_partdesc = null; // ensure rd_partdesc is invalid
      relation.rd_partdesc_nodetached = null;
      relation.rd_partdesc_nodetached_xmin = InvalidTransactionId;
      if (relation.rd_pdcxt !== null) {
        // probably never happens
        MemoryContextSetParent(newrel.rd_pdcxt, relation.rd_pdcxt);
      } else {
        relation.rd_pdcxt = newrel.rd_pdcxt;
      }
      if (relation.rd_pddcxt !== null) {
        MemoryContextSetParent(newrel.rd_pddcxt, relation.rd_pddcxt);
      } else {
        relation.rd_pddcxt = newrel.rd_pddcxt;
      }
      // drop newrel's pointers so we don't destroy it below
      newrel.rd_partdesc = null;
      newrel.rd_partdesc_nodetached = null;
      newrel.rd_partdesc_nodetached_xmin = InvalidTransactionId;
      newrel.rd_pdcxt = null;
      newrel.rd_pddcxt = null;
    }
    // And now we can throw away the temporary entry
    RelationDestroyRelation(newrel, !keep_tupdesc);
  }
}

/**
 * RelationFlushRelation
 *
 *  Rebuild the relation if it is open (refcount > 0), else blow it away.
 *  This is used when we receive a cache invalidation event for the rel.
 */
export function RelationFlushRelation(relation: RelationData): void {
  if (relation.rd_createSubid !== InvalidSubTransactionId || relation.rd_firstRelfilelocatorSubid !== InvalidSubTransactionId) {
    // New relcache entries are always rebuilt, not flushed; else we'd
    // forget the "new" status of the relation.  Ditto for the
    // new-relfilenumber status.
    if (IsTransactionState() && relation.rd_droppedSubid === InvalidSubTransactionId) {
      // The rel could have zero refcnt here, so temporarily increment
      // the refcnt to ensure it's safe to rebuild it.  We can assume
      // that the current transaction has some lock on the rel already.
      RelationIncrementReferenceCount(relation);
      RelationRebuildRelation(relation);
      RelationDecrementReferenceCount(relation);
    } else {
      RelationInvalidateRelation(relation);
    }
  } else {
    // Pre-existing rels can be dropped from the relcache if not open.
    //
    // If the entry is in use, rebuild it if possible.  If we're not
    // inside a valid transaction, we can't do any catalog access so it's
    // not possible to rebuild yet.  Just mark it as invalid in that case,
    // so that the rebuild will occur when the entry is next opened.
    //
    // Note: it's possible that we come here during subtransaction abort,
    // and the reason for wanting to rebuild is that the rel is open in
    // the outer transaction.  In that case it might seem unsafe to not
    // rebuild immediately, since whatever code has the rel already open
    // will keep on using the relcache entry as-is.  However, in such a
    // case the outer transaction should be holding a lock that's
    // sufficient to prevent any significant change in the rel's schema,
    // so the existing entry contents should be good enough for its
    // purposes; at worst we might be behind on statistics updates or the
    // like.  (See also CheckTableNotInUse() and its callers.)
    if (relation.rd_refcnt === 0) {
      RelationClearRelation(relation);
    } else if (!IsTransactionState()) {
      RelationInvalidateRelation(relation);
    } else if (relation.rd_isnailed && relation.rd_refcnt === 1) {
      // A nailed relation with refcnt == 1 is unused.  We cannot clear
      // it, but there's also no need no need to rebuild it immediately.
      RelationInvalidateRelation(relation);
    } else {
      RelationRebuildRelation(relation);
    }
  }
}

/** RelationForgetRelation - caller reports that it dropped the relation */
export function RelationForgetRelation(rid_in: Oid): void {
  const rid = scalarBox("u32", rid_in);
  let relation: RelationData = null;
  {
    let hentry: RelIdCacheEnt = null;
    hentry = hash_search(RelationIdCache, typed(rid, "u32"), HASH_FIND, null);
    if (hentry) {
      relation = hentry.reldesc;
    } else {
      relation = null;
    }
  }
  if (relation === null) {
    return; // not in cache, nothing to do
  }
  if (relation.rd_refcnt !== 0) {
    throw elog(21, $c, 2951, 'RelationForgetRelation')("relation %u is still open", rid[0]);
  }
  if (relation.rd_createSubid !== InvalidSubTransactionId || relation.rd_firstRelfilelocatorSubid !== InvalidSubTransactionId) {
    // In the event of subtransaction rollback, we must not forget
    // rd_*Subid.  Mark the entry "dropped" and invalidate it, instead of
    // destroying it right away.  (If we're in a top transaction, we could
    // opt to destroy the entry.)
    relation.rd_droppedSubid = GetCurrentSubTransactionId();
    RelationInvalidateRelation(relation);
  } else {
    RelationClearRelation(relation);
  }
}

/**
 *   RelationCacheInvalidateEntry
 *
 *   This routine is invoked for SI cache flush messages.
 *
 * Any relcache entry matching the relid must be flushed.  (Note: caller has
 * already determined that the relid belongs to our database or is a shared
 * relation.)
 *
 * We used to skip local relations, on the grounds that they could
 * not be targets of cross-backend SI update messages; but it seems
 * safer to process them, so that our *own* SI update messages will
 * have the same effects during CommandCounterIncrement for both
 * local and nonlocal relations.
 */
export function RelationCacheInvalidateEntry(relationId_in: Oid): void {
  const relationId = scalarBox("u32", relationId_in);
  let relation: RelationData = null;
  {
    let hentry: RelIdCacheEnt = null;
    hentry = hash_search(RelationIdCache, typed(relationId, "u32"), HASH_FIND, null);
    if (hentry) {
      relation = hentry.reldesc;
    } else {
      relation = null;
    }
  }
  if (relation) {
    relcacheInvalsReceived++;
    RelationFlushRelation(relation);
  } else {
    let i: number = 0;
    for (i = 0; i < in_progress_list_len; i++) {
      if (InProgressEnt.at(in_progress_list, i).reloid === relationId[0]) {
        InProgressEnt.at(in_progress_list, i).invalidated = true;
      }
    }
  }
}

/**
 * RelationCacheInvalidate
 *  Blow away cached relation descriptors that have zero reference counts,
 *  and rebuild those with positive reference counts.  Also reset the smgr
 *  relation cache and re-read relation mapping data.
 *
 *  Apart from debug_discard_caches, this is currently used only to recover
 *  from SI message buffer overflow, so we do not touch relations having
 *  new-in-transaction relfilenumbers; they cannot be targets of cross-backend
 *  SI updates (and our own updates now go through a separate linked list
 *  that isn't limited by the SI message buffer size).
 *
 *  We do this in two phases: the first pass deletes deletable items, and
 *  the second one rebuilds the rebuildable items.  This is essential for
 *  safety, because hash_seq_search only copes with concurrent deletion of
 *  the element it is currently visiting.  If a second SI overflow were to
 *  occur while we are walking the table, resulting in recursive entry to
 *  this routine, we could crash because the inner invocation blows away
 *  the entry next to be visited by the outer scan.  But this way is OK,
 *  because (a) during the first pass we won't process any more SI messages,
 *  so hash_seq_search will complete safely; (b) during the second pass we
 *  only hold onto pointers to nondeletable entries.
 *
 *  The two-phase approach also makes it easy to update relfilenumbers for
 *  mapped relations before we do anything else, and to ensure that the
 *  second pass processes nailed-in-cache items before other nondeletable
 *  items.  This should ensure that system catalogs are up to date before
 *  we attempt to use them to reload information about other open relations.
 *
 *  After those two phases of work having immediate effects, we normally
 *  signal any RelationBuildDesc() on the stack to start over.  However, we
 *  don't do this if called as part of debug_discard_caches.  Otherwise,
 *  RelationBuildDesc() would become an infinite loop.
 */
export function RelationCacheInvalidate(debug_discard: boolean): void {
  let idhentry: RelIdCacheEnt = null;
  let relation: RelationData = null;
  let rebuildFirstList: List = null;
  let rebuildList: List = null;
  let l: ListCell = null;
  let i: number = 0;
  // Reload relation mapping data before starting to reconstruct cache.
  RelationMapInvalidateAll();
  const status = new HASH_SEQ_STATUS();
  // Phase 1
  hash_seq_init(status, RelationIdCache);
  while ((idhentry = hash_seq_search(status)) !== null) {
    relation = idhentry.reldesc;
    // Ignore new relations; no other backend will manipulate them before
    // we commit.  Likewise, before replacing a relation's relfilelocator,
    // we shall have acquired AccessExclusiveLock and drained any
    // applicable pending invalidations.
    if (relation.rd_createSubid !== InvalidSubTransactionId || relation.rd_firstRelfilelocatorSubid !== InvalidSubTransactionId) {
      continue;
    }
    relcacheInvalsReceived++;
    if (relation.rd_refcnt === 0) {
      // Delete this entry immediately
      RelationClearRelation(relation);
    } else {
      // If it's a mapped relation, immediately update its rd_locator in
      // case its relfilenumber changed.  We must do this during phase 1
      // in case the relation is consulted during rebuild of other
      // relcache entries in phase 2.  It's safe since consulting the
      // map doesn't involve any access to relcache entries.
      if ((relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 105 /* 'i' */ || relation.rd_rel.relkind === 83 /* 'S' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */) && relation.rd_rel.relfilenode === 0) {
        RelationCloseSmgr(relation);
        RelationInitPhysicalAddr(relation);
      }
      // Add this entry to list of stuff to rebuild in second pass.
      // pg_class goes to the front of rebuildFirstList while
      // pg_class_oid_index goes to the back of rebuildFirstList, so
      // they are done first and second respectively.  Other nailed
      // relations go to the front of rebuildList, so they'll be done
      // next in no particular order; and everything else goes to the
      // back of rebuildList.
      if (relation.rd_id === RelationRelationId) {
        rebuildFirstList = lcons(relation, rebuildFirstList);
      } else if (relation.rd_id === ClassOidIndexId) {
        rebuildFirstList = lappend(rebuildFirstList, relation);
      } else if (relation.rd_isnailed) {
        rebuildList = lcons(relation, rebuildList);
      } else {
        rebuildList = lappend(rebuildList, relation);
      }
    }
  }
  // We cannot destroy the SMgrRelations as there might still be references
  // to them, but close the underlying file descriptors.
  smgrreleaseall();
  // Phase 2: rebuild (or invalidate) the items found to need rebuild in
  // phase 1
  for (let l__state = { l: rebuildFirstList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    relation = l.ptr_value;
    if (!IsTransactionState() || relation.rd_isnailed && relation.rd_refcnt === 1) {
      RelationInvalidateRelation(relation);
    } else {
      RelationRebuildRelation(relation);
    }
  }
  list_free(rebuildFirstList);
  for (let l__state = { l: rebuildList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    relation = l.ptr_value;
    if (!IsTransactionState() || relation.rd_isnailed && relation.rd_refcnt === 1) {
      RelationInvalidateRelation(relation);
    } else {
      RelationRebuildRelation(relation);
    }
  }
  list_free(rebuildList);
  if (!debug_discard) {
    // Any RelationBuildDesc() on the stack must start over.
    for (i = 0; i < in_progress_list_len; i++) {
      InProgressEnt.at(in_progress_list, i).invalidated = true;
    }
  }
}

export function RememberToFreeTupleDescAtEOX(td: TupleDescData): void {
  if (EOXactTupleDescArray === null) {
    let oldcxt: MemoryContextData = null;
    oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
    EOXactTupleDescArray = newArray(16, null);
    EOXactTupleDescArrayLen = 16;
    NextEOXactTupleDescNum = 0;
    MemoryContextSwitchTo(oldcxt);
  } else if (NextEOXactTupleDescNum >= EOXactTupleDescArrayLen) {
    const newlen: number = EOXactTupleDescArrayLen * 2;
    EOXactTupleDescArray = reallocArr(EOXactTupleDescArray, "ptr", newlen * 8);
    EOXactTupleDescArrayLen = newlen;
  }
  EOXactTupleDescArray[NextEOXactTupleDescNum++] = td;
}

/**
 * AtEOXact_RelationCache
 *
 * Clean up the relcache at main-transaction commit or abort.
 *
 * Note: this must be called *before* processing invalidation messages.
 * In the case of abort, we don't want to try to rebuild any invalidated
 * cache entries (since we can't safely do database accesses).  Therefore
 * we must reset refcnts before handling pending invalidations.
 *
 * As of PostgreSQL 8.1, relcache refcnts should get released by the
 * ResourceOwner mechanism.  This routine just does a debugging
 * cross-check that no pins remain.  However, we also need to do special
 * cleanup when the current transaction created any relations or made use
 * of forced index lists.
 */
export function AtEOXact_RelationCache(isCommit: boolean): void {
  let idhentry: RelIdCacheEnt = null;
  let i: number = 0;
  // Forget in_progress_list.  This is relevant when we're aborting due to
  // an error during RelationBuildDesc().
  in_progress_list_len = 0;
  // Unless the eoxact_list[] overflowed, we only need to examine the rels
  // listed in it.  Otherwise fall back on a hash_seq_search scan.
  //
  // For simplicity, eoxact_list[] entries are not deleted till end of
  // top-level transaction, even though we could remove them at
  // subtransaction end in some cases, or remove relations from the list if
  // they are cleared for other reasons.  Therefore we should expect the
  // case that list entries are not found in the hashtable; if not, there's
  // nothing to do for them.
  if (eoxact_list_overflowed) {
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, RelationIdCache);
    while ((idhentry = hash_seq_search(status)) !== null) {
      AtEOXact_cleanup(idhentry.reldesc, isCommit);
    }
  } else {
    for (i = 0; i < eoxact_list_len; i++) {
      idhentry = hash_search(RelationIdCache, subArr(eoxact_list, i), HASH_FIND, null);
      if (idhentry !== null) {
        AtEOXact_cleanup(idhentry.reldesc, isCommit);
      }
    }
  }
  if (EOXactTupleDescArrayLen > 0) {
    for (i = 0; i < NextEOXactTupleDescNum; i++) {
      FreeTupleDesc(EOXactTupleDescArray[i]);
    }
    pfree(EOXactTupleDescArray);
    EOXactTupleDescArray = null;
  }
  // Now we're out of the transaction and can clear the lists
  eoxact_list_len = 0;
  eoxact_list_overflowed = false;
  NextEOXactTupleDescNum = 0;
  EOXactTupleDescArrayLen = 0;
}

/**
 * AtEOXact_cleanup
 *
 * Clean up a single rel at main-transaction commit or abort
 *
 * NB: this processing must be idempotent, because EOXactListAdd() doesn't
 * bother to prevent duplicate entries in eoxact_list[].
 */
export function AtEOXact_cleanup(relation: RelationData, isCommit: boolean): void {
  let clear_relcache: boolean = false;
  // The relcache entry's ref count should be back to its normal
  // not-in-a-transaction state: 0 unless it's nailed in cache.
  //
  // In bootstrap mode, this is NOT true, so don't check it --- the
  // bootstrap code expects relations to stay open across start/commit
  // transaction calls.  (That seems bogus, but it's not worth fixing.)
  //
  // Note: ideally this check would be applied to every relcache entry, not
  // just those that have eoxact work to do.  But it's not worth forcing a
  // scan of the whole relcache just for this.  (Moreover, doing so would
  // mean that assert-enabled testing never tests the hash_search code path
  // above, which seems a bad idea.)
  // Is the relation live after this transaction ends?
  //
  // During commit, clear the relcache entry if it is preserved after
  // relation drop, in order not to orphan the entry.  During rollback,
  // clear the relcache entry if the relation is created in the current
  // transaction since it isn't interesting any longer once we are out of
  // the transaction.
  clear_relcache = isCommit ? relation.rd_droppedSubid !== InvalidSubTransactionId : relation.rd_createSubid !== InvalidSubTransactionId;
  // Since we are now out of the transaction, reset the subids to zero. That
  // also lets RelationClearRelation() drop the relcache entry.
  relation.rd_createSubid = InvalidSubTransactionId;
  relation.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
  relation.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
  relation.rd_droppedSubid = InvalidSubTransactionId;
  if (clear_relcache) {
    if (relation.rd_refcnt === 0) {
      RelationClearRelation(relation);
      return;
    } else {
      // Hmm, somewhere there's a (leaked?) reference to the relation.
      // We daren't remove the entry for fear of dereferencing a
      // dangling pointer later.  Bleat, and mark it as not belonging to
      // the current transaction.  Hopefully it'll get cleaned up
      // eventually.  This must be just a WARNING to avoid
      // error-during-error-recovery loops.
      elog(19, $c, 3412, 'AtEOXact_cleanup')?.("cannot remove relcache entry for \"%s\" because it has nonzero refcount", relation.rd_rel.relname.data);
    }
  }
}

/**
 * AtEOSubXact_RelationCache
 *
 * Clean up the relcache at sub-transaction commit or abort.
 *
 * Note: this must be called *before* processing invalidation messages.
 */
export function AtEOSubXact_RelationCache(isCommit: boolean, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  let idhentry: RelIdCacheEnt = null;
  let i: number = 0;
  // Forget in_progress_list.  This is relevant when we're aborting due to
  // an error during RelationBuildDesc().  We don't commit subtransactions
  // during RelationBuildDesc().
  in_progress_list_len = 0;
  // Unless the eoxact_list[] overflowed, we only need to examine the rels
  // listed in it.  Otherwise fall back on a hash_seq_search scan.  Same
  // logic as in AtEOXact_RelationCache.
  if (eoxact_list_overflowed) {
    const status = new HASH_SEQ_STATUS();
    hash_seq_init(status, RelationIdCache);
    while ((idhentry = hash_seq_search(status)) !== null) {
      AtEOSubXact_cleanup(idhentry.reldesc, isCommit, mySubid, parentSubid);
    }
  } else {
    for (i = 0; i < eoxact_list_len; i++) {
      idhentry = hash_search(RelationIdCache, subArr(eoxact_list, i), HASH_FIND, null);
      if (idhentry !== null) {
        AtEOSubXact_cleanup(idhentry.reldesc, isCommit, mySubid, parentSubid);
      }
    }
  }
  // Don't reset the list; we still need more cleanup later
}

/**
 * AtEOSubXact_cleanup
 *
 * Clean up a single rel at subtransaction commit or abort
 *
 * NB: this processing must be idempotent, because EOXactListAdd() doesn't
 * bother to prevent duplicate entries in eoxact_list[].
 */
export function AtEOSubXact_cleanup(relation: RelationData, isCommit: boolean, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  // Is it a relation created in the current subtransaction?
  //
  // During subcommit, mark it as belonging to the parent, instead, as long
  // as it has not been dropped. Otherwise simply delete the relcache entry.
  // --- it isn't interesting any longer.
  if (relation.rd_createSubid === mySubid) {
    // Valid rd_droppedSubid means the corresponding relation is dropped
    // but the relcache entry is preserved for at-commit pending sync. We
    // need to drop it explicitly here not to make the entry orphan.
    if (isCommit && relation.rd_droppedSubid === InvalidSubTransactionId) {
      relation.rd_createSubid = parentSubid;
    } else if (relation.rd_refcnt === 0) {
      // allow the entry to be removed
      relation.rd_createSubid = InvalidSubTransactionId;
      relation.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
      relation.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
      relation.rd_droppedSubid = InvalidSubTransactionId;
      RelationClearRelation(relation);
      return;
    } else {
      // Hmm, somewhere there's a (leaked?) reference to the relation.
      // We daren't remove the entry for fear of dereferencing a
      // dangling pointer later.  Bleat, and transfer it to the parent
      // subtransaction so we can try again later.  This must be just a
      // WARNING to avoid error-during-error-recovery loops.
      relation.rd_createSubid = parentSubid;
      elog(19, $c, 3522, 'AtEOSubXact_cleanup')?.("cannot remove relcache entry for \"%s\" because it has nonzero refcount", relation.rd_rel.relname.data);
    }
  }
  // Likewise, update or drop any new-relfilenumber-in-subtransaction record
  // or drop record.
  if (relation.rd_newRelfilelocatorSubid === mySubid) {
    if (isCommit) {
      relation.rd_newRelfilelocatorSubid = parentSubid;
    } else {
      relation.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
    }
  }
  if (relation.rd_firstRelfilelocatorSubid === mySubid) {
    if (isCommit) {
      relation.rd_firstRelfilelocatorSubid = parentSubid;
    } else {
      relation.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
    }
  }
  if (relation.rd_droppedSubid === mySubid) {
    if (isCommit) {
      relation.rd_droppedSubid = parentSubid;
    } else {
      relation.rd_droppedSubid = InvalidSubTransactionId;
    }
  }
}

/**
 *   RelationBuildLocalRelation
 *     Build a relcache entry for an about-to-be-created relation,
 *     and enter it into the relcache.
 */
export function RelationBuildLocalRelation(relname: Ptr, relnamespace: Oid, tupDesc: TupleDescData, relid: Oid, accessmtd: Oid, relfilenumber: RelFileNumber, reltablespace: Oid, shared_relation: boolean, mapped_relation: boolean, relpersistence: number, relkind: number): RelationData {
  let rel: RelationData = null;
  let oldcxt: MemoryContextData = null;
  const natts: number = tupDesc.natts;
  let i: number = 0;
  let has_not_null: boolean = false;
  let nailit: boolean = false;
  // check for creation of a rel that must be nailed in cache.
  //
  // XXX this list had better match the relations specially handled in
  // RelationCacheInitializePhase2/3.
  switch (relid) {
    case DatabaseRelationId:
    case AuthIdRelationId:
    case AuthMemRelationId:
    case RelationRelationId:
    case AttributeRelationId:
    case ProcedureRelationId:
    case TypeRelationId:
      nailit = true;
      break;
    default:
      nailit = false;
      break;
  }
  // check that hardwired list of shared rels matches what's in the
  // bootstrap .bki file.  If you get a failure here during initdb, you
  // probably need to fix IsSharedRelation() to match whatever you've done
  // to the set of shared relations.
  if (shared_relation !== IsSharedRelation(relid)) {
    throw elog(21, $c, 3613, 'RelationBuildLocalRelation')("shared_relation flag for \"%s\" does not match IsSharedRelation(%u)", relname, relid);
  }
  // Shared relations had better be mapped, too
  // switch to the cache context to create the relcache entry.
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // allocate a new relation descriptor and fill in basic state fields.
  rel = new RelationData();
  // make sure relation is marked as having no open file yet
  rel.rd_smgr = null;
  // mark it nailed if appropriate
  rel.rd_isnailed = nailit;
  rel.rd_refcnt = nailit ? 1 : 0;
  // it's being created in this transaction
  rel.rd_createSubid = GetCurrentSubTransactionId();
  rel.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
  rel.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
  rel.rd_droppedSubid = InvalidSubTransactionId;
  // create a new tuple descriptor from the one passed in.  We do this
  // partly to copy it into the cache context, and partly because the new
  // relation can't have any defaults or constraints yet; they have to be
  // added in later steps, because they require additions to multiple system
  // catalogs.  We can copy attnotnull constraints here, however.
  rel.rd_att = CreateTupleDescCopy(tupDesc);
  rel.rd_att.tdrefcount = 1; // mark as refcounted
  has_not_null = false;
  for (i = 0; i < natts; i++) {
    const satt: FormData_pg_attribute = TupleDescAttr(tupDesc, i);
    const datt: FormData_pg_attribute = TupleDescAttr(rel.rd_att, i);
    datt.attidentity = satt.attidentity;
    datt.attgenerated = satt.attgenerated;
    datt.attnotnull = satt.attnotnull;
    has_not_null = (+has_not_null | +satt.attnotnull) !== 0;
    populate_compact_attribute(rel.rd_att, i);
    if (satt.attnotnull) {
      const scatt: CompactAttribute = TupleDescCompactAttr(tupDesc, i);
      const dcatt: CompactAttribute = TupleDescCompactAttr(rel.rd_att, i);
      dcatt.attnullability = scatt.attnullability;
    }
  }
  if (has_not_null) {
    const constr: TupleConstr = new TupleConstr();
    constr.has_not_null = true;
    rel.rd_att.constr = constr;
  }
  // initialize relation tuple form (caller may add/override data later)
  rel.rd_rel = FormData_pg_class.palloc(CLASS_TUPLE_SIZE);
  namestrcpy(rel.rd_rel.relname, relname);
  rel.rd_rel.relnamespace = relnamespace;
  rel.rd_rel.relkind = relkind;
  rel.rd_rel.relnatts = toInt16(natts);
  rel.rd_rel.reltype = InvalidOid;
  // needed when bootstrapping:
  rel.rd_rel.relowner = BOOTSTRAP_SUPERUSERID;
  // set up persistence and relcache fields dependent on it
  rel.rd_rel.relpersistence = relpersistence;
  switch (relpersistence) {
    case RELPERSISTENCE_UNLOGGED:
    case RELPERSISTENCE_PERMANENT:
      rel.rd_backend = -1;
      rel.rd_islocaltemp = false;
      break;
    case RELPERSISTENCE_TEMP:
      rel.rd_backend = ParallelLeaderProcNumber === -1 ? MyProcNumber : ParallelLeaderProcNumber;
      rel.rd_islocaltemp = true;
      break;
    default:
      throw elog(21, $c, 3713, 'RelationBuildLocalRelation')("invalid relpersistence: %c", relpersistence);
      break;
  }
  // if it's a materialized view, it's not populated initially
  if (relkind === RELKIND_MATVIEW) {
    rel.rd_rel.relispopulated = false;
  } else {
    rel.rd_rel.relispopulated = true;
  }
  // set replica identity -- system catalogs and non-tables don't have one
  if (!IsCatalogNamespace(relnamespace) && (relkind === RELKIND_RELATION || relkind === RELKIND_MATVIEW || relkind === RELKIND_PARTITIONED_TABLE)) {
    rel.rd_rel.relreplident = REPLICA_IDENTITY_DEFAULT;
  } else {
    rel.rd_rel.relreplident = REPLICA_IDENTITY_NOTHING;
  }
  // Insert relation physical and logical identifiers (OIDs) into the right
  // places.  For a mapped relation, we set relfilenumber to zero and rely
  // on RelationInitPhysicalAddr to consult the map.
  rel.rd_rel.relisshared = shared_relation;
  rel.rd_id = relid;
  for (i = 0; i < natts; i++) {
    TupleDescAttr(rel.rd_att, i).attrelid = relid;
  }
  TupleDescFinalize(rel.rd_att);
  rel.rd_rel.reltablespace = reltablespace;
  if (mapped_relation) {
    rel.rd_rel.relfilenode = InvalidRelFileNumber;
    // Add it to the active mapping information
    RelationMapUpdateMap(relid, relfilenumber, shared_relation, true);
  } else {
    rel.rd_rel.relfilenode = relfilenumber;
  }
  RelationInitLockInfo(rel); // see lmgr.c
  RelationInitPhysicalAddr(rel);
  rel.rd_rel.relam = accessmtd;
  // RelationInitTableAccessMethod will do syscache lookups, so we mustn't
  // run it in CacheMemoryContext.  Fortunately, the remaining steps don't
  // require a long-lived current context.
  MemoryContextSwitchTo(oldcxt);
  if (relkind === 114 /* 'r' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */ || relkind === RELKIND_SEQUENCE) {
    RelationInitTableAccessMethod(rel);
  }
  // Leave index access method uninitialized, because the pg_index row has
  // not been inserted at this stage of index creation yet.  The cache
  // invalidation after pg_index row has been inserted will initialize it.
  // Okay to insert into the relcache hash table.
  //
  // Ordinarily, there should certainly not be an existing hash entry for
  // the same OID; but during bootstrap, when we create a "real" relcache
  // entry for one of the bootstrap relations, we'll be overwriting the
  // phony one created with formrdesc.  So allow that to happen for nailed
  // rels.
  {
    let hentry: RelIdCacheEnt = null;
    const found = [false];
    hentry = hash_search(RelationIdCache, typed(rel.rd_id$, "u32"), HASH_ENTER, found);
    if (found[0]) {
      const _old_rel: RelationData = hentry.reldesc;
      hentry.reldesc = rel;
      if (_old_rel.rd_refcnt === 0) {
        RelationDestroyRelation(_old_rel, false);
      } else if (Mode !== BootstrapProcessing) {
        elog(19, $c, 3788, 'RelationBuildLocalRelation')?.("leaking still-referenced relcache entry for \"%s\"", _old_rel.rd_rel.relname.data);
      }
    } else {
      hentry.reldesc = rel;
    }
  }
  // Flag relation as needing eoxact cleanup (to clear rd_createSubid). We
  // can't do this before storing relid in it.
  if (eoxact_list_len < 32) {
    eoxact_list[eoxact_list_len++] = rel.rd_id;
  } else {
    eoxact_list_overflowed = true;
  }
  // It's fully valid
  rel.rd_isvalid = true;
  // Caller expects us to pin the returned entry.
  RelationIncrementReferenceCount(rel);
  return rel;
}

/**
 * RelationSetNewRelfilenumber
 *
 * Assign a new relfilenumber (physical file name), and possibly a new
 * persistence setting, to the relation.
 *
 * This allows a full rewrite of the relation to be done with transactional
 * safety (since the filenumber assignment can be rolled back).  Note however
 * that there is no simple way to access the relation's old data for the
 * remainder of the current transaction.  This limits the usefulness to cases
 * such as TRUNCATE or rebuilding an index from scratch.
 *
 * Caller must already hold exclusive lock on the relation.
 */
export function RelationSetNewRelfilenumber(relation: RelationData, persistence: number): void {
  let newrelfilenumber: RelFileNumber = 0;
  let pg_class: RelationData = null;
  let tuple: HeapTupleData = null;
  let classform: FormData_pg_class = null;
  const minmulti = [InvalidMultiXactId];
  const freezeXid = [InvalidTransactionId];
  if (!IsBinaryUpgrade) {
    // Allocate a new relfilenumber
    newrelfilenumber = GetNewRelFileNumber(relation.rd_rel.reltablespace, null, persistence);
  } else if (relation.rd_rel.relkind === RELKIND_INDEX) {
    if (binary_upgrade_next_index_pg_class_relfilenumber === 0) {
      throw ereport(21, $c, 3843, 'RelationSetNewRelfilenumber')(errcode(50856066), errmsg("index relfilenumber value not set when in binary upgrade mode"));
    }
    newrelfilenumber = binary_upgrade_next_index_pg_class_relfilenumber;
    set_binary_upgrade_next_index_pg_class_relfilenumber(InvalidOid);
  } else if (relation.rd_rel.relkind === RELKIND_RELATION) {
    if (binary_upgrade_next_heap_pg_class_relfilenumber === 0) {
      throw ereport(21, $c, 3853, 'RelationSetNewRelfilenumber')(errcode(50856066), errmsg("heap relfilenumber value not set when in binary upgrade mode"));
    }
    newrelfilenumber = binary_upgrade_next_heap_pg_class_relfilenumber;
    set_binary_upgrade_next_heap_pg_class_relfilenumber(InvalidOid);
  } else {
    throw ereport(21, $c, 3861, 'RelationSetNewRelfilenumber')(errcode(50856066), errmsg("unexpected request for new relfilenumber in binary upgrade mode"));
  }
  // Get a writable copy of the pg_class tuple for the given relation.
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheLockedCopy1(RELOID, ObjectIdGetDatum(relation.rd_id));
  if (tuple === null) {
    throw elog(21, $c, 3873, 'RelationSetNewRelfilenumber')("could not find tuple for relation %u", relation.rd_id);
  }
  let otid = ItemPointerData.alloc();
  setPlain(otid, tuple.t_self, 6);
  classform = FormData_pg_class.of(GETSTRUCT(tuple));
  // Schedule unlinking of the old storage at transaction commit, except
  // when performing a binary upgrade, when we must do it immediately.
  if (IsBinaryUpgrade) {
    const srel = [null] as Arr<SMgrRelationData>;
    // During a binary upgrade, we use this code path to ensure that
    // pg_largeobject and its index have the same relfilenumbers as in the
    // old cluster. This is necessary because pg_upgrade treats
    // pg_largeobject like a user table, not a system table. It is however
    // possible that a table or index may need to end up with the same
    // relfilenumber in the new cluster as what it had in the old cluster.
    // Hence, we can't wait until commit time to remove the old storage.
    //
    // In general, this function needs to have transactional semantics,
    // and removing the old storage before commit time surely isn't.
    // However, it doesn't really matter, because if a binary upgrade
    // fails at this stage, the new cluster will need to be recreated
    // anyway.
    srel[0] = smgropen(setPlain(RelFileLocator.alloc(), relation.rd_locator, 12), relation.rd_backend);
    smgrdounlinkall(srel, 1, false);
    smgrclose(srel[0]);
  } else {
    // Not a binary upgrade, so just schedule it to happen later.
    RelationDropStorage(relation);
  }
  let newrlocator = RelFileLocator.alloc();
  // Create storage for the main fork of the new relfilenumber.  If it's a
  // table-like object, call into the table AM to do so, which'll also
  // create the table's init fork if needed.
  //
  // NOTE: If relevant for the AM, any conflict in relfilenumber value will
  // be caught here, if GetNewRelFileNumber messes up for any reason.
  setPlain(newrlocator, relation.rd_locator, 12);
  newrlocator.relNumber = newrelfilenumber;
  if (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */) {
    table_relation_set_new_filelocator(relation, newrlocator, persistence, freezeXid, minmulti);
  } else if (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 105 /* 'i' */ || relation.rd_rel.relkind === 83 /* 'S' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */) {
    // handle these directly, at least for now
    let srel: SMgrRelationData = null;
    srel = RelationCreateStorage(setPlain(RelFileLocator.alloc(), newrlocator, 12), persistence, true);
    smgrclose(srel);
  } else {
    // we shouldn't be called for anything else
    throw elog(21, $c, 3939, 'RelationSetNewRelfilenumber')("relation \"%s\" does not have storage", relation.rd_rel.relname.data);
  }
  // If we're dealing with a mapped index, pg_class.relfilenode doesn't
  // change; instead we have to send the update to the relation mapper.
  //
  // For mapped indexes, we don't actually change the pg_class entry at all;
  // this is essential when reindexing pg_class itself.  That leaves us with
  // possibly-inaccurate values of relpages etc, but those will be fixed up
  // later.
  if ((relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 105 /* 'i' */ || relation.rd_rel.relkind === 83 /* 'S' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */) && relation.rd_rel.relfilenode === 0) {
    // This case is only supported for indexes
    // Since we're not updating pg_class, these had better not change
    // In some code paths it's possible that the tuple update we'd
    // otherwise do here is the only thing that would assign an XID for
    // the current transaction.  However, we must have an XID to delete
    // files, so make sure one is assigned.
    GetCurrentTransactionId();
    // Do the deed
    RelationMapUpdateMap(relation.rd_id, newrelfilenumber, relation.rd_rel.relisshared, false);
    // Since we're not updating pg_class, must trigger inval manually
    CacheInvalidateRelcache(relation);
  } else {
    // Normal case, update the pg_class entry
    classform.relfilenode = newrelfilenumber;
    // relpages etc. never change for sequences
    if (relation.rd_rel.relkind !== RELKIND_SEQUENCE) {
      classform.relpages = 0; // it's empty until further notice
      classform.reltuples = Math.fround(-1);
      classform.relallvisible = 0;
      classform.relallfrozen = 0;
    }
    classform.relfrozenxid = freezeXid[0];
    classform.relminmxid = minmulti[0];
    classform.relpersistence = persistence;
    CatalogTupleUpdate(pg_class, otid, tuple);
  }
  UnlockTuple(pg_class, otid, InplaceUpdateTupleLock);
  heap_freetuple(tuple);
  table_close(pg_class, RowExclusiveLock);
  // Make the pg_class row change or relation map change visible.  This will
  // cause the relcache entry to get updated, too.
  CommandCounterIncrement();
  RelationAssumeNewRelfilelocator(relation);
}

/**
 * RelationAssumeNewRelfilelocator
 *
 * Code that modifies pg_class.reltablespace or pg_class.relfilenode must call
 * this.  The call shall precede any code that might insert WAL records whose
 * replay would modify bytes in the new RelFileLocator, and the call shall follow
 * any WAL modifying bytes in the prior RelFileLocator.  See struct RelationData.
 * Ideally, call this as near as possible to the CommandCounterIncrement()
 * that makes the pg_class change visible (before it or after it); that
 * minimizes the chance of future development adding a forbidden WAL insertion
 * between RelationAssumeNewRelfilelocator() and CommandCounterIncrement().
 */
export function RelationAssumeNewRelfilelocator(relation: RelationData): void {
  relation.rd_newRelfilelocatorSubid = GetCurrentSubTransactionId();
  if (relation.rd_firstRelfilelocatorSubid === InvalidSubTransactionId) {
    relation.rd_firstRelfilelocatorSubid = relation.rd_newRelfilelocatorSubid;
  }
  // Flag relation as needing eoxact cleanup (to clear these fields)
  if (eoxact_list_len < 32) {
    eoxact_list[eoxact_list_len++] = relation.rd_id;
  } else {
    eoxact_list_overflowed = true;
  }
}

/**
 *   RelationCacheInitialize
 *
 *   This initializes the relation descriptor cache.  At the time
 *   that this is invoked, we can't do database access yet (mainly
 *   because the transaction subsystem is not up); all we are doing
 *   is making an empty cache hashtable.  This must be done before
 *   starting the initialization transaction, because otherwise
 *   AtEOXact_RelationCache would crash if that transaction aborts
 *   before we can get the relcache set up.
 */
export function RelationCacheInitialize(): void {
  let allocsize: number = 0;
  // make sure cache memory context exists
  if (CacheMemoryContext === null) {
    CreateCacheMemoryContext();
  }
  const ctl = new HASHCTL();
  // create hashtable that indexes the relcache
  ctl.keysize = 4;
  ctl.entrysize = RelIdCacheEnt.$size, ctl.$entry = RelIdCacheEnt;
  RelationIdCache = hash_create($("Relcache by OID"), 400n, ctl, HASH_ELEM | HASH_BLOBS);
  // reserve enough in_progress_list slots for many cases
  allocsize = 4;
  in_progress_list = allocObjs(InProgressEnt, allocsize);
  in_progress_list_maxlen = allocsize;
  // relation mapper needs to be initialized too
  RelationMapInitialize();
}

/**
 *   RelationCacheInitializePhase2
 *
 *   This is called to prepare for access to shared catalogs during startup.
 *   We must at least set up nailed reldescs for pg_database, pg_authid,
 *   pg_auth_members, and pg_shseclabel. Ideally we'd like to have reldescs
 *   for their indexes, too.  We attempt to load this information from the
 *   shared relcache init file.  If that's missing or broken, just make
 *   phony entries for the catalogs themselves.
 *   RelationCacheInitializePhase3 will clean up as needed.
 */
export function RelationCacheInitializePhase2(): void {
  let oldcxt: MemoryContextData = null;
  // relation mapper needs initialized too
  RelationMapInitializePhase2();
  // In bootstrap mode, the shared catalogs aren't there yet anyway, so do
  // nothing.
  if (Mode === BootstrapProcessing) {
    return;
  }
  // switch to cache memory context
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // Try to load the shared relcache cache file.  If unsuccessful, bootstrap
  // the cache with pre-made descriptors for the critical shared catalogs.
  if (!load_relcache_init_file(true)) {
    formrdesc($("pg_database"), DatabaseRelation_Rowtype_Id, true, Natts_pg_database, Desc_pg_database);
    formrdesc($("pg_authid"), AuthIdRelation_Rowtype_Id, true, Natts_pg_authid, Desc_pg_authid);
    formrdesc($("pg_auth_members"), AuthMemRelation_Rowtype_Id, true, Natts_pg_auth_members, Desc_pg_auth_members);
    formrdesc($("pg_shseclabel"), SharedSecLabelRelation_Rowtype_Id, true, Natts_pg_shseclabel, Desc_pg_shseclabel);
    formrdesc($("pg_subscription"), SubscriptionRelation_Rowtype_Id, true, Natts_pg_subscription, Desc_pg_subscription);
    formrdesc($("pg_parameter_acl"), ParameterAclRelation_Rowtype_Id, true, Natts_pg_parameter_acl, Desc_pg_parameter_acl);
    // fix if you change list above
  }
  MemoryContextSwitchTo(oldcxt);
}

/**
 *   RelationCacheInitializePhase3
 *
 *   This is called as soon as the catcache and transaction system
 *   are functional and we have determined MyDatabaseId.  At this point
 *   we can actually read data from the database's system catalogs.
 *   We first try to read pre-computed relcache entries from the local
 *   relcache init file.  If that's missing or broken, make phony entries
 *   for the minimum set of nailed-in-cache relations.  Then (unless
 *   bootstrapping) make sure we have entries for the critical system
 *   indexes.  Once we've done all this, we have enough infrastructure to
 *   open any system catalog or use any catcache.  The last step is to
 *   rewrite the cache files if needed.
 */
export function RelationCacheInitializePhase3(): void {
  let idhentry: RelIdCacheEnt = null;
  let oldcxt: MemoryContextData = null;
  let needNewCacheFile: boolean = !criticalSharedRelcachesBuilt;
  // relation mapper needs initialized too
  RelationMapInitializePhase3();
  // switch to cache memory context
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  // Try to load the local relcache cache file.  If unsuccessful, bootstrap
  // the cache with pre-made descriptors for the critical "nailed-in" system
  // catalogs.
  if (Mode === BootstrapProcessing || !load_relcache_init_file(false)) {
    needNewCacheFile = true;
    formrdesc($("pg_class"), RelationRelation_Rowtype_Id, false, Natts_pg_class, Desc_pg_class);
    formrdesc($("pg_attribute"), AttributeRelation_Rowtype_Id, false, Natts_pg_attribute, Desc_pg_attribute);
    formrdesc($("pg_proc"), ProcedureRelation_Rowtype_Id, false, Natts_pg_proc, Desc_pg_proc);
    formrdesc($("pg_type"), TypeRelation_Rowtype_Id, false, Natts_pg_type, Desc_pg_type);
    // fix if you change list above
  }
  MemoryContextSwitchTo(oldcxt);
  // In bootstrap mode, the faked-up formrdesc info is all we'll have
  if (Mode === BootstrapProcessing) {
    return;
  }
  // If we didn't get the critical system indexes loaded into relcache, do
  // so now.  These are critical because the catcache and/or opclass cache
  // depend on them for fetches done during relcache load.  Thus, we have an
  // infinite-recursion problem.  We can break the recursion by doing
  // heapscans instead of indexscans at certain key spots. To avoid hobbling
  // performance, we only want to do that until we have the critical indexes
  // loaded into relcache.  Thus, the flag criticalRelcachesBuilt is used to
  // decide whether to do heapscan or indexscan at the key spots, and we set
  // it true after we've loaded the critical indexes.
  //
  // The critical indexes are marked as "nailed in cache", partly to make it
  // easy for load_relcache_init_file to count them, but mainly because we
  // cannot flush and rebuild them once we've set criticalRelcachesBuilt to
  // true.  (NOTE: perhaps it would be possible to reload them by
  // temporarily setting criticalRelcachesBuilt to false again.  For now,
  // though, we just nail 'em in.)
  //
  // RewriteRelRulenameIndexId and TriggerRelidNameIndexId are not critical
  // in the same way as the others, because the critical catalogs don't
  // (currently) have any rules or triggers, and so these indexes can be
  // rebuilt without inducing recursion.  However they are used during
  // relcache load when a rel does have rules or triggers, so we choose to
  // nail them for performance reasons.
  if (!criticalRelcachesBuilt) {
    load_critical_index(ClassOidIndexId, RelationRelationId);
    load_critical_index(AttributeRelidNumIndexId, AttributeRelationId);
    load_critical_index(IndexRelidIndexId, IndexRelationId);
    load_critical_index(OpclassOidIndexId, OperatorClassRelationId);
    load_critical_index(AccessMethodProcedureIndexId, AccessMethodProcedureRelationId);
    load_critical_index(RewriteRelRulenameIndexId, RewriteRelationId);
    load_critical_index(TriggerRelidNameIndexId, TriggerRelationId);
    // fix if you change list above
    criticalRelcachesBuilt = true;
  }
  // Process critical shared indexes too.
  //
  // DatabaseNameIndexId isn't critical for relcache loading, but rather for
  // initial lookup of MyDatabaseId, without which we'll never find any
  // non-shared catalogs at all.  Autovacuum calls InitPostgres with a
  // database OID, so it instead depends on DatabaseOidIndexId.  We also
  // need to nail up some indexes on pg_authid and pg_auth_members for use
  // during client authentication.  We need indexes on pg_parameter_acl for
  // ACL checks on settings specified in the startup packet for a physical
  // replication connection.  SharedSecLabelObjectIndexId isn't critical for
  // the core system, but authentication hooks might be interested in it.
  if (!criticalSharedRelcachesBuilt) {
    load_critical_index(DatabaseNameIndexId, DatabaseRelationId);
    load_critical_index(DatabaseOidIndexId, DatabaseRelationId);
    load_critical_index(AuthIdRolnameIndexId, AuthIdRelationId);
    load_critical_index(AuthIdOidIndexId, AuthIdRelationId);
    load_critical_index(AuthMemMemRoleIndexId, AuthMemRelationId);
    load_critical_index(SharedSecLabelObjectIndexId, SharedSecLabelRelationId);
    load_critical_index(ParameterAclParnameIndexId, ParameterAclRelationId);
    load_critical_index(ParameterAclOidIndexId, ParameterAclRelationId);
    // fix if you change list above
    criticalSharedRelcachesBuilt = true;
  }
  const status = new HASH_SEQ_STATUS();
  // Now, scan all the relcache entries and update anything that might be
  // wrong in the results from formrdesc or the relcache cache file. If we
  // faked up relcache entries using formrdesc, then read the real pg_class
  // rows and replace the fake entries with them. Also, if any of the
  // relcache entries have rules, triggers, or security policies, load that
  // info the hard way since it isn't recorded in the cache file.
  //
  // Whenever we access the catalogs to read data, there is a possibility of
  // a shared-inval cache flush causing relcache entries to be removed.
  // Since hash_seq_search only guarantees to still work after the *current*
  // entry is removed, it's unsafe to continue the hashtable scan afterward.
  // We handle this by restarting the scan from scratch after each access.
  // This is theoretically O(N^2), but the number of entries that actually
  // need to be fixed is small enough that it doesn't matter.
  hash_seq_init(status, RelationIdCache);
  while ((idhentry = hash_seq_search(status)) !== null) {
    const relation: RelationData = idhentry.reldesc;
    let restart: boolean = false;
    // Make sure *this* entry doesn't get flushed while we work with it.
    RelationIncrementReferenceCount(relation);
    // If it's a faked-up entry, read the real pg_class tuple.
    if (relation.rd_rel.relowner === InvalidOid) {
      let htup: HeapTupleData = null;
      let relp: FormData_pg_class = null;
      htup = SearchSysCache1(RELOID, ObjectIdGetDatum(relation.rd_id));
      if (htup === null) {
        throw ereport(22, $c, 4327, 'RelationCacheInitializePhase3')(errcode(67137668), errmsg_internal("cache lookup failed for relation %u", relation.rd_id));
      }
      relp = FormData_pg_class.of(GETSTRUCT(htup));
      // Copy tuple to relation->rd_rel. (See notes in
      // AllocateRelationDesc())
      memcpy(relation.rd_rel, relp, CLASS_TUPLE_SIZE);
      // Update rd_options while we have the tuple
      if (relation.rd_options) {
        pfree(relation.rd_options);
      }
      RelationParseRelOptions(relation, htup);
      // Check the values in rd_att were set up correctly.  (We cannot
      // just copy them over now: formrdesc must have set up the rd_att
      // data correctly to start with, because it may already have been
      // copied into one or more catcache entries.)
      ReleaseSysCache(htup);
      // relowner had better be OK now, else we'll loop forever
      if (relation.rd_rel.relowner === InvalidOid) {
        throw elog(21, $c, 4357, 'RelationCacheInitializePhase3')("invalid relowner in pg_class entry for \"%s\"", relation.rd_rel.relname.data);
      }
      restart = true;
    }
    // Fix data that isn't saved in relcache cache file.
    //
    // relhasrules or relhastriggers could possibly be wrong or out of
    // date.  If we don't actually find any rules or triggers, clear the
    // local copy of the flag so that we don't get into an infinite loop
    // here.  We don't make any attempt to fix the pg_class entry, though.
    if (relation.rd_rel.relhasrules && relation.rd_rules === null) {
      RelationBuildRuleLock(relation);
      if (relation.rd_rules === null) {
        relation.rd_rel.relhasrules = false;
      }
      restart = true;
    }
    if (relation.rd_rel.relhastriggers && relation.trigdesc === null) {
      RelationBuildTriggers(relation);
      if (relation.trigdesc === null) {
        relation.rd_rel.relhastriggers = false;
      }
      restart = true;
    }
    // Re-load the row security policies if the relation has them, since
    // they are not preserved in the cache.  Note that we can never NOT
    // have a policy while relrowsecurity is true,
    // RelationBuildRowSecurity will create a single default-deny policy
    // if there is no policy defined in pg_policy.
    if (relation.rd_rel.relrowsecurity && relation.rd_rsdesc === null) {
      RelationBuildRowSecurity(relation);
      restart = true;
    }
    // Reload tableam data if needed
    if (relation.rd_tableam === null && (relation.rd_rel.relkind === 114 /* 'r' */ || relation.rd_rel.relkind === 116 /* 't' */ || relation.rd_rel.relkind === 109 /* 'm' */ || relation.rd_rel.relkind === RELKIND_SEQUENCE)) {
      RelationInitTableAccessMethod(relation);
      restart = true;
    }
    // Release hold on the relation
    RelationDecrementReferenceCount(relation);
    // Now, restart the hashtable scan if needed
    if (restart) {
      hash_seq_term(status);
      hash_seq_init(status, RelationIdCache);
    }
  }
  // Lastly, write out new relcache cache files if needed.  We don't bother
  // to distinguish cases where only one of the two needs an update.
  if (needNewCacheFile) {
    // Force all the catcaches to finish initializing and thereby open the
    // catalogs and indexes they use.  This will preload the relcache with
    // entries for all the most important system catalogs and indexes, so
    // that the init files will be most useful for future backends.
    InitCatalogCachePhase2();
    // now write the files
    write_relcache_init_file(true);
    write_relcache_init_file(false);
  }
}

/**
 * Load one critical system index into the relcache
 *
 * indexoid is the OID of the target index, heapoid is the OID of the catalog
 * it belongs to.
 */
export function load_critical_index(indexoid: Oid, heapoid: Oid): void {
  let ird: RelationData = null;
  // We must lock the underlying catalog before locking the index to avoid
  // deadlock, since RelationBuildDesc might well need to read the catalog,
  // and if anyone else is exclusive-locking this catalog and index they'll
  // be doing it in that order.
  LockRelationOid(heapoid, AccessShareLock);
  LockRelationOid(indexoid, AccessShareLock);
  ird = RelationBuildDesc(indexoid, true);
  if (ird === null) {
    throw ereport(24, $c, 4463, 'load_critical_index')(errcode(16779816), errmsg_internal("could not open critical system index %u", indexoid));
  }
  ird.rd_isnailed = true;
  ird.rd_refcnt = 1;
  UnlockRelationOid(indexoid, AccessShareLock);
  UnlockRelationOid(heapoid, AccessShareLock);
  RelationGetIndexAttOptions(ird, false);
}

/**
 * GetPgClassDescriptor -- get a predefined tuple descriptor for pg_class
 * GetPgIndexDescriptor -- get a predefined tuple descriptor for pg_index
 *
 * We need this kluge because we have to be able to access non-fixed-width
 * fields of pg_class and pg_index before we have the standard catalog caches
 * available.  We use predefined data that's set up in just the same way as
 * the bootstrapped reldescs used by formrdesc().  The resulting tupdesc is
 * not 100% kosher: it does not have the correct rowtype OID in tdtypeid, nor
 * does it have a TupleConstr field.  But it's good enough for the purpose of
 * extracting fields.
 */
export function BuildHardcodedDescriptor(natts: number, attrs: FormData_pg_attribute): TupleDescData {
  let result: TupleDescData = null;
  let oldcxt: MemoryContextData = null;
  let i: number = 0;
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  result = CreateTemplateTupleDesc(natts);
  result.tdtypeid = RECORDOID; // not right, but we don't care
  result.tdtypmod = -1;
  for (i = 0; i < natts; i++) {
    memcpy(TupleDescAttr(result, i), FormData_pg_attribute.at(attrs, i), ATTRIBUTE_FIXED_PART_SIZE);
    populate_compact_attribute(result, i);
  }
  TupleDescFinalize(result);
  // Note: we don't bother to set up a TupleConstr entry
  MemoryContextSwitchTo(oldcxt);
  return result;
}

let GetPgClassDescriptor$pgclassdesc: TupleDescData = null;

export function GetPgClassDescriptor(): TupleDescData {
  // Already done?
  if (GetPgClassDescriptor$pgclassdesc === null) {
    GetPgClassDescriptor$pgclassdesc = BuildHardcodedDescriptor(Natts_pg_class, Desc_pg_class);
  }
  return GetPgClassDescriptor$pgclassdesc;
}

let GetPgIndexDescriptor$pgindexdesc: TupleDescData = null;

export function GetPgIndexDescriptor(): TupleDescData {
  // Already done?
  if (GetPgIndexDescriptor$pgindexdesc === null) {
    GetPgIndexDescriptor$pgindexdesc = BuildHardcodedDescriptor(Natts_pg_index, Desc_pg_index);
  }
  return GetPgIndexDescriptor$pgindexdesc;
}

/**
 * Load any default attribute value definitions for the relation.
 *
 * ndef is the number of attributes that were marked atthasdef.
 *
 * Note: we don't make it a hard error to be missing some pg_attrdef records.
 * We can limp along as long as nothing needs to use the default value.  Code
 * that fails to find an expected AttrDefault record should throw an error.
 */
export function AttrDefaultFetch(relation: RelationData, ndef: number): void {
  let attrdef: AttrDefault = null;
  let adrel: RelationData = null;
  let adscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let found: number = 0;
  // Allocate array with room for as many entries as expected
  attrdef = allocObjs(AttrDefault, ndef);
  const skey = new ScanKeyData();
  // Search pg_attrdef for relevant entries
  ScanKeyInit(skey, Anum_pg_attrdef_adrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  adrel = table_open(AttrDefaultRelationId, AccessShareLock);
  adscan = systable_beginscan(adrel, AttrDefaultIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(adscan)) !== null) {
    const adform: FormData_pg_attrdef = FormData_pg_attrdef.of(GETSTRUCT(htup));
    let val: Datum = 0;
    const isnull = [false];
    // protect limited size of array
    if (found >= ndef) {
      elog(19, $c, 4584, 'AttrDefaultFetch')?.("unexpected pg_attrdef record found for attribute %d of relation \"%s\"", adform.adnum, relation.rd_rel.relname.data);
      break;
    }
    val = fastgetattr(htup, Anum_pg_attrdef_adbin, adrel.rd_att, isnull);
    if (isnull[0]) {
      elog(19, $c, 4593, 'AttrDefaultFetch')?.("null adbin for attribute %d of relation \"%s\"", adform.adnum, relation.rd_rel.relname.data);
    } else {
      // detoast and convert to cstring in caller's context
      const s: Ptr = text_to_cstring(DatumGetPointer(val));
      AttrDefault.at(attrdef, found).adnum = adform.adnum;
      AttrDefault.at(attrdef, found).adbin = MemoryContextStrdup(CacheMemoryContext, s);
      pfree(s);
      found++;
    }
  }
  systable_endscan(adscan);
  table_close(adrel, AccessShareLock);
  if (found !== ndef) {
    elog(19, $c, 4611, 'AttrDefaultFetch')?.("%d pg_attrdef record(s) missing for relation \"%s\"", ndef - found, relation.rd_rel.relname.data);
  }
  // Sort the AttrDefault entries by adnum, for the convenience of
  // equalTupleDescs().  (Usually, they already will be in order, but this
  // might not be so if systable_getnext isn't using an index.)
  if (found > 1) {
    pg_qsort(attrdef, found, AttrDefault.$size, AttrDefaultCmp);
  }
  // Install array only after it's fully valid
  relation.rd_att.constr.defval = attrdef;
  relation.rd_att.constr.num_defval = found & 0xffff;
}

/** qsort comparator to sort AttrDefault entries by adnum */
export function AttrDefaultCmp(a: any, b: any): number {
  const ada: AttrDefault = a;
  const adb: AttrDefault = b;
  return pg_cmp_s16(ada.adnum, adb.adnum);
}

/**
 * Load any check constraints for the relation, and update not-null validity
 * of invalid constraints.
 *
 * As with defaults, if we don't find the expected number of them, just warn
 * here.  The executor should throw an error if an INSERT/UPDATE is attempted.
 */
export function CheckNNConstraintFetch(relation: RelationData): void {
  let check: ConstrCheck = null;
  const ncheck: number = relation.rd_rel.relchecks;
  let conrel: RelationData = null;
  let conscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let found: number = 0;
  // Allocate array with room for as many entries as expected, if needed
  if (ncheck > 0) {
    check = allocObjs(ConstrCheck, ncheck);
  } else {
    check = null;
  }
  const skey = allocArray(ScanKeyData, 1);
  // Search pg_constraint for relevant entries
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  conrel = table_open(ConstraintRelationId, AccessShareLock);
  conscan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 1, firstOf(skey));
  while ((htup = systable_getnext(conscan)) !== null) {
    const conform: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(htup));
    let val: Datum = 0;
    const isnull = [false];
    // If this is a not-null constraint, then only look at it if it's
    // invalid, and if so, mark the TupleDesc entry as known invalid.
    // Otherwise move on.  We'll mark any remaining columns that are still
    // in UNKNOWN state as known valid later.  This allows us not to have
    // to extract the attnum from this constraint tuple in the vast
    // majority of cases.
    if (conform.contype === CONSTRAINT_NOTNULL) {
      if (!conform.convalidated) {
        let attnum: AttrNumber = 0;
        attnum = extractNotNullColumn(htup);
        relation.rd_att.compact_attrs[attnum - 1].attnullability = ATTNULLABLE_INVALID;
      }
      continue;
    }
    // For what follows, consider check constraints only
    if (conform.contype !== CONSTRAINT_CHECK) {
      continue;
    }
    // protect limited size of array
    if (found >= ncheck) {
      elog(19, $c, 4712, 'CheckNNConstraintFetch')?.("unexpected pg_constraint record found for relation \"%s\"", relation.rd_rel.relname.data);
      break;
    }
    // Grab and test conbin is actually set
    val = fastgetattr(htup, Anum_pg_constraint_conbin, conrel.rd_att, isnull);
    if (isnull[0]) {
      elog(19, $c, 4722, 'CheckNNConstraintFetch')?.("null conbin for relation \"%s\"", relation.rd_rel.relname.data);
    } else {
      // detoast and convert to cstring in caller's context
      const s: Ptr = text_to_cstring(DatumGetPointer(val));
      ConstrCheck.at(check, found).ccenforced = conform.conenforced;
      ConstrCheck.at(check, found).ccvalid = conform.convalidated;
      ConstrCheck.at(check, found).ccnoinherit = conform.connoinherit;
      ConstrCheck.at(check, found).ccname = MemoryContextStrdup(CacheMemoryContext, conform.conname.data);
      ConstrCheck.at(check, found).ccbin = MemoryContextStrdup(CacheMemoryContext, s);
      pfree(s);
      found++;
    }
  }
  systable_endscan(conscan);
  table_close(conrel, AccessShareLock);
  if (found !== ncheck) {
    elog(19, $c, 4745, 'CheckNNConstraintFetch')?.("%d pg_constraint record(s) missing for relation \"%s\"", ncheck - found, relation.rd_rel.relname.data);
  }
  // Sort the records by name.  This ensures that CHECKs are applied in a
  // deterministic order, and it also makes equalTupleDescs() faster.
  if (found > 1) {
    pg_qsort(check, found, ConstrCheck.$size, CheckConstraintCmp);
  }
  // Install array only after it's fully valid
  relation.rd_att.constr.check = check;
  relation.rd_att.constr.num_check = found & 0xffff;
}

/** qsort comparator to sort ConstrCheck entries by name */
export function CheckConstraintCmp(a: any, b: any): number {
  const ca: ConstrCheck = a;
  const cb: ConstrCheck = b;
  return strcmp(ca.ccname, cb.ccname);
}

/**
 * RelationGetFKeyList -- get a list of foreign key info for the relation
 *
 * Returns a list of ForeignKeyCacheInfo structs, one per FK constraining
 * the given relation.  This data is a direct copy of relevant fields from
 * pg_constraint.  The list items are in no particular order.
 *
 * CAUTION: the returned list is part of the relcache's data, and could
 * vanish in a relcache entry reset.  Callers must inspect or copy it
 * before doing anything that might trigger a cache flush, such as
 * system catalog accesses.  copyObject() can be used if desired.
 * (We define it this way because current callers want to filter and
 * modify the list entries anyway, so copying would be a waste of time.)
 */
export function RelationGetFKeyList(relation: RelationData): List {
  let result: List = null;
  let conrel: RelationData = null;
  let conscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let oldlist: List = null;
  let oldcxt: MemoryContextData = null;
  // Quick exit if we already computed the list.
  if (relation.rd_fkeyvalid) {
    return relation.rd_fkeylist;
  }
  // We build the list we intend to return (in the caller's context) while
  // doing the scan.  After successfully completing the scan, we copy that
  // list into the relcache entry.  This avoids cache-context memory leakage
  // if we get some sort of error partway through.
  result = null;
  const skey = new ScanKeyData();
  // Prepare to scan pg_constraint for entries having conrelid = this rel.
  ScanKeyInit(skey, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  conrel = table_open(ConstraintRelationId, AccessShareLock);
  conscan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(conscan)) !== null) {
    const constraint: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(htup));
    let info: ForeignKeyCacheInfo = null;
    // consider only foreign keys
    if (constraint.contype !== CONSTRAINT_FOREIGN) {
      continue;
    }
    info = makeNode(ForeignKeyCacheInfo, T_ForeignKeyCacheInfo);
    info.conoid = constraint.oid;
    info.conrelid = constraint.conrelid;
    info.confrelid = constraint.confrelid;
    info.conenforced = constraint.conenforced;
    DeconstructFkConstraintRow(htup, info.nkeys$, info.conkey, info.confkey, info.conpfeqop, null, null, null, null);
    // Add FK's node to the result list
    result = lappend(result, info);
  }
  systable_endscan(conscan);
  table_close(conrel, AccessShareLock);
  // Now save a copy of the completed list in the relcache entry.
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  oldlist = relation.rd_fkeylist;
  relation.rd_fkeylist = copyObjectImpl(result);
  relation.rd_fkeyvalid = true;
  MemoryContextSwitchTo(oldcxt);
  // Don't leak the old list, if there is one
  list_free_deep(oldlist);
  return result;
}

/**
 * RelationGetIndexList -- get a list of OIDs of indexes on this relation
 *
 * The index list is created only if someone requests it.  We scan pg_index
 * to find relevant indexes, and add the list to the relcache entry so that
 * we won't have to compute it again.  Note that shared cache inval of a
 * relcache entry will delete the old list and set rd_indexvalid to false,
 * so that we must recompute the index list on next request.  This handles
 * creation or deletion of an index.
 *
 * Indexes that are marked not indislive are omitted from the returned list.
 * Such indexes are expected to be dropped momentarily, and should not be
 * touched at all by any caller of this function.
 *
 * The returned list is guaranteed to be sorted in order by OID.  This is
 * needed by the executor, since for index types that we obtain exclusive
 * locks on when updating the index, all backends must lock the indexes in
 * the same order or we will get deadlocks (see ExecOpenIndices()).  Any
 * consistent ordering would do, but ordering by OID is easy.
 *
 * Since shared cache inval causes the relcache's copy of the list to go away,
 * we return a copy of the list palloc'd in the caller's context.  The caller
 * may list_free() the returned list after scanning it. This is necessary
 * since the caller will typically be doing syscache lookups on the relevant
 * indexes, and syscache lookup could cause SI messages to be processed!
 *
 * In exactly the same way, we update rd_pkindex, which is the OID of the
 * relation's primary key index if any, else InvalidOid; and rd_replidindex,
 * which is the pg_class OID of an index to be used as the relation's
 * replication identity index, or InvalidOid if there is no such index.
 */
export function RelationGetIndexList(relation: RelationData): List {
  let indrel: RelationData = null;
  let indscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let result: List = null;
  let oldlist: List = null;
  const replident: number = relation.rd_rel.relreplident;
  let pkeyIndex: Oid = InvalidOid;
  let candidateIndex: Oid = InvalidOid;
  let pkdeferrable: boolean = false;
  let oldcxt: MemoryContextData = null;
  // Quick exit if we already computed the list.
  if (relation.rd_indexvalid) {
    return list_copy(relation.rd_indexlist);
  }
  // We build the list we intend to return (in the caller's context) while
  // doing the scan.  After successfully completing the scan, we copy that
  // list into the relcache entry.  This avoids cache-context memory leakage
  // if we get some sort of error partway through.
  result = null;
  const skey = new ScanKeyData();
  // Prepare to scan pg_index for entries having indrelid = this rel.
  ScanKeyInit(skey, Anum_pg_index_indrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  indrel = table_open(IndexRelationId, AccessShareLock);
  indscan = systable_beginscan(indrel, IndexIndrelidIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(indscan)) !== null) {
    const index: FormData_pg_index = FormData_pg_index.of(GETSTRUCT(htup));
    // Ignore any indexes that are currently being dropped.  This will
    // prevent them from being searched, inserted into, or considered in
    // HOT-safety decisions.  It's unsafe to touch such an index at all
    // since its catalog entries could disappear at any instant.
    if (!index.indislive) {
      continue;
    }
    // add index's OID to result list
    result = lappend_oid(result, index.indexrelid);
    // Non-unique or predicate indexes aren't interesting for either oid
    // indexes or replication identity indexes, so don't check them.
    // Deferred ones are not useful for replication identity either; but
    // we do include them if they are PKs.
    if (!index.indisunique || !heap_attisnull(htup, Anum_pg_index_indpred, null)) {
      continue;
    }
    // Remember primary key index, if any.  For regular tables we do this
    // only if the index is valid; but for partitioned tables, then we do
    // it even if it's invalid.
    //
    // The reason for returning invalid primary keys for partitioned
    // tables is that we need it to prevent drop of not-null constraints
    // that may underlie such a primary key, which is only a problem for
    // partitioned tables.
    if (index.indisprimary && (index.indisvalid || relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE)) {
      pkeyIndex = index.indexrelid;
      pkdeferrable = !index.indimmediate;
    }
    if (!index.indimmediate) {
      continue;
    }
    if (!index.indisvalid) {
      continue;
    }
    // remember explicitly chosen replica index
    if (index.indisreplident) {
      candidateIndex = index.indexrelid;
    }
  }
  systable_endscan(indscan);
  table_close(indrel, AccessShareLock);
  // Sort the result list into OID order, per API spec.
  list_sort(result, list_oid_cmp);
  // Now save a copy of the completed list in the relcache entry.
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  oldlist = relation.rd_indexlist;
  relation.rd_indexlist = list_copy(result);
  relation.rd_pkindex = pkeyIndex;
  relation.rd_ispkdeferrable = pkdeferrable;
  if (replident === REPLICA_IDENTITY_DEFAULT && pkeyIndex !== 0 && !pkdeferrable) {
    relation.rd_replidindex = pkeyIndex;
  } else if (replident === REPLICA_IDENTITY_INDEX && candidateIndex !== 0) {
    relation.rd_replidindex = candidateIndex;
  } else {
    relation.rd_replidindex = InvalidOid;
  }
  relation.rd_indexvalid = true;
  MemoryContextSwitchTo(oldcxt);
  // Don't leak the old list, if there is one
  list_free(oldlist);
  return result;
}

/**
 * RelationGetStatExtList
 *   get a list of OIDs of statistics objects on this relation
 *
 * The statistics list is created only if someone requests it, in a way
 * similar to RelationGetIndexList().  We scan pg_statistic_ext to find
 * relevant statistics, and add the list to the relcache entry so that we
 * won't have to compute it again.  Note that shared cache inval of a
 * relcache entry will delete the old list and set rd_statvalid to 0,
 * so that we must recompute the statistics list on next request.  This
 * handles creation or deletion of a statistics object.
 *
 * The returned list is guaranteed to be sorted in order by OID, although
 * this is not currently needed.
 *
 * Since shared cache inval causes the relcache's copy of the list to go away,
 * we return a copy of the list palloc'd in the caller's context.  The caller
 * may list_free() the returned list after scanning it. This is necessary
 * since the caller will typically be doing syscache lookups on the relevant
 * statistics, and syscache lookup could cause SI messages to be processed!
 */
export function RelationGetStatExtList(relation: RelationData): List {
  let indrel: RelationData = null;
  let indscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let result: List = null;
  let oldlist: List = null;
  let oldcxt: MemoryContextData = null;
  // Quick exit if we already computed the list.
  if (relation.rd_statvalid !== false) {
    return list_copy(relation.rd_statlist);
  }
  // We build the list we intend to return (in the caller's context) while
  // doing the scan.  After successfully completing the scan, we copy that
  // list into the relcache entry.  This avoids cache-context memory leakage
  // if we get some sort of error partway through.
  result = null;
  const skey = new ScanKeyData();
  // Prepare to scan pg_statistic_ext for entries having stxrelid = this
  // rel.
  ScanKeyInit(skey, Anum_pg_statistic_ext_stxrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relation.rd_id));
  indrel = table_open(StatisticExtRelationId, AccessShareLock);
  indscan = systable_beginscan(indrel, StatisticExtRelidIndexId, true, null, 1, skey);
  while ((htup = systable_getnext(indscan)) !== null) {
    const oid: Oid = FormData_pg_statistic_ext.of(GETSTRUCT(htup)).oid;
    result = lappend_oid(result, oid);
  }
  systable_endscan(indscan);
  table_close(indrel, AccessShareLock);
  // Sort the result list into OID order, per API spec.
  list_sort(result, list_oid_cmp);
  // Now save a copy of the completed list in the relcache entry.
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  oldlist = relation.rd_statlist;
  relation.rd_statlist = list_copy(result);
  relation.rd_statvalid = true;
  MemoryContextSwitchTo(oldcxt);
  // Don't leak the old list, if there is one
  list_free(oldlist);
  return result;
}

/**
 * RelationGetPrimaryKeyIndex -- get OID of the relation's primary key index
 *
 * Returns InvalidOid if there is no such index, or if the primary key is
 * DEFERRABLE and the caller isn't OK with that.
 */
export function RelationGetPrimaryKeyIndex(relation: RelationData, deferrable_ok: boolean): Oid {
  let ilist: List = null;
  if (!relation.rd_indexvalid) {
    // RelationGetIndexList does the heavy lifting.
    ilist = RelationGetIndexList(relation);
    list_free(ilist);
  }
  if (deferrable_ok) {
    return relation.rd_pkindex;
  } else if (relation.rd_ispkdeferrable) {
    return InvalidOid;
  }
  return relation.rd_pkindex;
}

/**
 * RelationGetReplicaIndex -- get OID of the relation's replica identity index
 *
 * If replica identity is DEFAULT, then return the OID of the primary key, if
 * it's not deferrable; if replica identity is INDEX, return the OID of the
 * index with indisreplident, if one exists.
 *
 * Note that a working PK is not returned if identity is INDEX!  This is
 * surprising if the replica identity index is dropped.  FIXME someday.
 *
 * Returns InvalidOid if there is no such index.
 */
export function RelationGetReplicaIndex(relation: RelationData): Oid {
  let ilist: List = null;
  if (!relation.rd_indexvalid) {
    // RelationGetIndexList does the heavy lifting.
    ilist = RelationGetIndexList(relation);
    list_free(ilist);
  }
  return relation.rd_replidindex;
}

/**
 * RelationGetIndexExpressions -- get the index expressions for an index
 *
 * We cache the result of transforming pg_index.indexprs into a node tree.
 * If the rel is not an index or has no expressional columns, we return NIL.
 * Otherwise, the returned tree is copied into the caller's memory context.
 * (We don't want to return a pointer to the relcache copy, since it could
 * disappear due to relcache invalidation.)
 */
export function RelationGetIndexExpressions(relation: RelationData): List {
  let result: List = null;
  let exprsDatum: Datum = 0;
  const isnull = [false];
  let exprsString: Ptr = null;
  let oldcxt: MemoryContextData = null;
  // Quick exit if we already computed the result.
  if (relation.rd_indexprs) {
    return copyObjectImpl(relation.rd_indexprs);
  }
  // Quick exit if there is nothing to do.
  if (relation.rd_indextuple === null || heap_attisnull(relation.rd_indextuple, Anum_pg_index_indexprs, null)) {
    return null;
  }
  // We build the tree we intend to return in the caller's context. After
  // successfully completing the work, we copy it into the relcache entry.
  // This avoids problems if we get some sort of error partway through.
  exprsDatum = heap_getattr(relation.rd_indextuple, Anum_pg_index_indexprs, GetPgIndexDescriptor(), isnull);
  exprsString = text_to_cstring(DatumGetPointer(exprsDatum));
  result = stringToNode(exprsString);
  pfree(exprsString);
  // Run the expressions through eval_const_expressions. This is not just an
  // optimization, but is necessary, because the planner will be comparing
  // them to similarly-processed qual clauses, and may fail to detect valid
  // matches without this.  We must not use canonicalize_qual, however,
  // since these aren't qual expressions.
  result = eval_const_expressions(null, result as any as Node) as any as List;
  // May as well fix opfuncids too
  fix_opfuncids(result as any as Node);
  // Now save a copy of the completed tree in the relcache entry.
  oldcxt = MemoryContextSwitchTo(relation.rd_indexcxt);
  relation.rd_indexprs = copyObjectImpl(result);
  MemoryContextSwitchTo(oldcxt);
  return result;
}

/**
 * RelationGetDummyIndexExpressions -- get dummy expressions for an index
 *
 * Return a list of dummy expressions (just Const nodes) with the same
 * types/typmods/collations as the index's real expressions.  This is
 * useful in situations where we don't want to run any user-defined code.
 */
export function RelationGetDummyIndexExpressions(relation: RelationData): List {
  let result: List = null;
  let exprsDatum: Datum = 0;
  const isnull = [false];
  let exprsString: Ptr = null;
  let rawExprs: List = null;
  let lc: ListCell = null;
  // Quick exit if there is nothing to do.
  if (relation.rd_indextuple === null || heap_attisnull(relation.rd_indextuple, Anum_pg_index_indexprs, null)) {
    return null;
  }
  // Extract raw node tree(s) from index tuple.
  exprsDatum = heap_getattr(relation.rd_indextuple, Anum_pg_index_indexprs, GetPgIndexDescriptor(), isnull);
  exprsString = text_to_cstring(DatumGetPointer(exprsDatum));
  rawExprs = stringToNode(exprsString);
  pfree(exprsString);
  // Construct null Consts; the typlen and typbyval are arbitrary.
  result = null;
  for (let lc__state = { l: rawExprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const rawExpr: Node = lc.ptr_value;
    result = lappend(result, makeConst(exprType(rawExpr), exprTypmod(rawExpr), exprCollation(rawExpr), 1, 0, true, true));
  }
  return result;
}

/**
 * RelationGetIndexPredicate -- get the index predicate for an index
 *
 * We cache the result of transforming pg_index.indpred into an implicit-AND
 * node tree (suitable for use in planning).
 * If the rel is not an index or has no predicate, we return NIL.
 * Otherwise, the returned tree is copied into the caller's memory context.
 * (We don't want to return a pointer to the relcache copy, since it could
 * disappear due to relcache invalidation.)
 */
export function RelationGetIndexPredicate(relation: RelationData): List {
  let result: List = null;
  let predDatum: Datum = 0;
  const isnull = [false];
  let predString: Ptr = null;
  let oldcxt: MemoryContextData = null;
  // Quick exit if we already computed the result.
  if (relation.rd_indpred) {
    return copyObjectImpl(relation.rd_indpred);
  }
  // Quick exit if there is nothing to do.
  if (relation.rd_indextuple === null || heap_attisnull(relation.rd_indextuple, Anum_pg_index_indpred, null)) {
    return null;
  }
  // We build the tree we intend to return in the caller's context. After
  // successfully completing the work, we copy it into the relcache entry.
  // This avoids problems if we get some sort of error partway through.
  predDatum = heap_getattr(relation.rd_indextuple, Anum_pg_index_indpred, GetPgIndexDescriptor(), isnull);
  predString = text_to_cstring(DatumGetPointer(predDatum));
  result = stringToNode(predString);
  pfree(predString);
  // Run the expression through const-simplification and canonicalization.
  // This is not just an optimization, but is necessary, because the planner
  // will be comparing it to similarly-processed qual clauses, and may fail
  // to detect valid matches without this.  This must match the processing
  // done to qual clauses in preprocess_expression()!  (We can skip the
  // stuff involving subqueries, however, since we don't allow any in index
  // predicates.)
  result = eval_const_expressions(null, result as any as Node) as any as List;
  result = canonicalize_qual(result as any as Expr, false) as any as List;
  // Also convert to implicit-AND format
  result = make_ands_implicit(result as any as Expr);
  // May as well fix opfuncids too
  fix_opfuncids(result as any as Node);
  // Now save a copy of the completed tree in the relcache entry.
  oldcxt = MemoryContextSwitchTo(relation.rd_indexcxt);
  relation.rd_indpred = copyObjectImpl(result);
  MemoryContextSwitchTo(oldcxt);
  return result;
}

/**
 * RelationGetIndexAttrBitmap -- get a bitmap of index attribute numbers
 *
 * The result has a bit set for each attribute used anywhere in the index
 * definitions of all the indexes on this relation.  (This includes not only
 * simple index keys, but attributes used in expressions and partial-index
 * predicates.)
 *
 * Depending on attrKind, a bitmap covering attnums for certain columns is
 * returned:
 * INDEX_ATTR_BITMAP_KEY      Columns in non-partial unique indexes not
 *                 in expressions (i.e., usable for FKs)
 * INDEX_ATTR_BITMAP_PRIMARY_KEY  Columns in the table's primary key
 *                 (beware: even if PK is deferrable!)
 * INDEX_ATTR_BITMAP_IDENTITY_KEY  Columns in the table's replica identity
 *                 index (empty if FULL)
 * INDEX_ATTR_BITMAP_HOT_BLOCKING  Columns that block updates from being HOT
 * INDEX_ATTR_BITMAP_SUMMARIZED  Columns included in summarizing indexes
 *
 * Attribute numbers are offset by FirstLowInvalidHeapAttributeNumber so that
 * we can include system attributes (e.g., OID) in the bitmap representation.
 *
 * Deferred indexes are considered for the primary key, but not for replica
 * identity.
 *
 * Caller had better hold at least RowExclusiveLock on the target relation
 * to ensure it is safe (deadlock-free) for us to take locks on the relation's
 * indexes.  Note that since the introduction of CREATE INDEX CONCURRENTLY,
 * that lock level doesn't guarantee a stable set of indexes, so we have to
 * be prepared to retry here in case of a change in the set of indexes.
 *
 * The returned result is palloc'd in the caller's memory context and should
 * be bms_free'd when not needed anymore.
 */
export function RelationGetIndexAttrBitmap(relation: RelationData, attrKind: IndexAttrBitmapKind): Bitmapset {
  let uindexattrs: Bitmapset = null;
  let pkindexattrs: Bitmapset = null;
  let idindexattrs: Bitmapset = null;
  let hotblockingattrs = [null] as Arr<Bitmapset>;
  let summarizedattrs = [null] as Arr<Bitmapset>;
  let indexoidlist: List = null;
  let newindexoidlist: List = null;
  let relpkindex: Oid = 0;
  let relreplindex: Oid = 0;
  let l: ListCell = null;
  let oldcxt: MemoryContextData = null;
  // columns in unique indexes // columns in the primary index // columns in the replica identity // columns with HOT blocking indexes // columns with summarizing indexes
  // Quick exit if we already computed the result.
  if (relation.rd_attrsvalid) {
    switch (attrKind) {
      case INDEX_ATTR_BITMAP_KEY:
        return relation.rd_keyattr;
      case INDEX_ATTR_BITMAP_PRIMARY_KEY:
        return relation.rd_pkattr;
      case INDEX_ATTR_BITMAP_IDENTITY_KEY:
        return relation.rd_idattr;
      case INDEX_ATTR_BITMAP_HOT_BLOCKING:
        return relation.rd_hotblockingattr;
      case INDEX_ATTR_BITMAP_SUMMARIZED:
        return relation.rd_summarizedattr;
      default:
        throw elog(21, $c, 5396, 'RelationGetIndexAttrBitmap')("unknown attrKind %u", attrKind);
    }
  }
  // Fast path if definitely no indexes
  if (!relation.rd_rel.relhasindex) {
    return null;
  }
  restart$again: for (;;) {
    // Get cached list of index OIDs. If we have to start over, we do so here.
    indexoidlist = RelationGetIndexList(relation);
    // Fall out if no indexes (but relhasindex was set)
    if (indexoidlist === null) {
      return null;
    }
    // Copy the rd_pkindex and rd_replidindex values computed by
    // RelationGetIndexList before proceeding.  This is needed because a
    // relcache flush could occur inside index_open below, resetting the
    // fields managed by RelationGetIndexList.  We need to do the work with
    // stable values of these fields.
    relpkindex = relation.rd_pkindex;
    relreplindex = relation.rd_replidindex;
    // For each index, add referenced attributes to indexattrs.
    //
    // Note: we consider all indexes returned by RelationGetIndexList, even if
    // they are not indisready or indisvalid.  This is important because an
    // index for which CREATE INDEX CONCURRENTLY has just started must be
    // included in HOT-safety decisions (see README.HOT).  If a DROP INDEX
    // CONCURRENTLY is far enough along that we should ignore the index, it
    // won't be returned at all by RelationGetIndexList.
    uindexattrs = null;
    pkindexattrs = null;
    idindexattrs = null;
    hotblockingattrs[0] = null;
    summarizedattrs[0] = null;
    for (let l__state = { l: indexoidlist, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const indexOid: Oid = l.oid_value;
      let indexDesc: RelationData = null;
      let datum: Datum = 0;
      const isnull = [false];
      let indexExpressions: Node = null;
      let indexPredicate: Node = null;
      let i: number = 0;
      let isKey: boolean = false; // candidate key
      let isPK: boolean = false; // primary key
      let isIDKey: boolean = false; // replica identity index
      let attrs: Arr<Bitmapset> = null;
      indexDesc = index_open(indexOid, AccessShareLock);
      // Extract index expressions and index predicate.  Note: Don't use
      // RelationGetIndexExpressions()/RelationGetIndexPredicate(), because
      // those might run constant expressions evaluation, which needs a
      // snapshot, which we might not have here.  (Also, it's probably more
      // sound to collect the bitmaps before any transformations that might
      // eliminate columns, but the practical impact of this is limited.)
      datum = heap_getattr(indexDesc.rd_indextuple, Anum_pg_index_indexprs, GetPgIndexDescriptor(), isnull);
      if (!isnull[0]) {
        indexExpressions = stringToNode(text_to_cstring(DatumGetPointer(datum)));
      } else {
        indexExpressions = null;
      }
      datum = heap_getattr(indexDesc.rd_indextuple, Anum_pg_index_indpred, GetPgIndexDescriptor(), isnull);
      if (!isnull[0]) {
        indexPredicate = stringToNode(text_to_cstring(DatumGetPointer(datum)));
      } else {
        indexPredicate = null;
      }
      // Can this index be referenced by a foreign key?
      isKey = indexDesc.rd_index.indisunique && indexExpressions === null && indexPredicate === null;
      // Is this a primary key?
      isPK = indexOid === relpkindex;
      // Is this index the configured (or default) replica identity?
      isIDKey = indexOid === relreplindex;
      // If the index is summarizing, it doesn't block HOT updates, but we
      // may still need to update it (if the attributes were modified). So
      // decide which bitmap we'll update in the following loop.
      if (indexDesc.rd_indam.amsummarizing) {
        attrs = summarizedattrs;
      } else {
        attrs = hotblockingattrs;
      }
      // Collect simple attribute references
      for (i = 0; i < indexDesc.rd_index.indnatts; i++) {
        const attrnum: number = indexDesc.rd_index.indkey.values$at(i);
        // Since we have covering indexes with non-key columns, we must
        // handle them accurately here. non-key columns must be added into
        // hotblockingattrs or summarizedattrs, since they are in index,
        // and update shouldn't miss them.
        //
        // Summarizing indexes do not block HOT, but do need to be updated
        // when the column value changes, thus require a separate
        // attribute bitmapset.
        //
        // Obviously, non-key columns couldn't be referenced by foreign
        // key or identity key. Hence we do not include them into
        // uindexattrs, pkindexattrs and idindexattrs bitmaps.
        if (attrnum !== 0) {
          attrs[0] = bms_add_member(attrs[0], attrnum - FirstLowInvalidHeapAttributeNumber);
          if (isKey && i < indexDesc.rd_index.indnkeyatts) {
            uindexattrs = bms_add_member(uindexattrs, attrnum - FirstLowInvalidHeapAttributeNumber);
          }
          if (isPK && i < indexDesc.rd_index.indnkeyatts) {
            pkindexattrs = bms_add_member(pkindexattrs, attrnum - FirstLowInvalidHeapAttributeNumber);
          }
          if (isIDKey && i < indexDesc.rd_index.indnkeyatts) {
            idindexattrs = bms_add_member(idindexattrs, attrnum - FirstLowInvalidHeapAttributeNumber);
          }
        }
      }
      // Collect all attributes used in expressions, too
      pull_varattnos(indexExpressions, 1, attrs);
      // Collect all attributes in the index predicate, too
      pull_varattnos(indexPredicate, 1, attrs);
      index_close(indexDesc, AccessShareLock);
    }
    // During one of the index_opens in the above loop, we might have received
    // a relcache flush event on this relcache entry, which might have been
    // signaling a change in the rel's index list.  If so, we'd better start
    // over to ensure we deliver up-to-date attribute bitmaps.
    newindexoidlist = RelationGetIndexList(relation);
    if (equal(indexoidlist, newindexoidlist) && relpkindex === relation.rd_pkindex && relreplindex === relation.rd_replidindex) {
      // Still the same index set, so proceed
      list_free(newindexoidlist);
      list_free(indexoidlist);
    } else {
      // Gotta do it over ... might as well not leak memory
      list_free(newindexoidlist);
      list_free(indexoidlist);
      bms_free(uindexattrs);
      bms_free(pkindexattrs);
      bms_free(idindexattrs);
      bms_free(hotblockingattrs[0]);
      bms_free(summarizedattrs[0]);
      continue restart$again;
    }
    // Don't leak the old values of these bitmaps, if any
    relation.rd_attrsvalid = false;
    bms_free(relation.rd_keyattr);
    relation.rd_keyattr = null;
    bms_free(relation.rd_pkattr);
    relation.rd_pkattr = null;
    bms_free(relation.rd_idattr);
    relation.rd_idattr = null;
    bms_free(relation.rd_hotblockingattr);
    relation.rd_hotblockingattr = null;
    bms_free(relation.rd_summarizedattr);
    relation.rd_summarizedattr = null;
    // Now save copies of the bitmaps in the relcache entry.  We intentionally
    // set rd_attrsvalid last, because that's the one that signals validity of
    // the values; if we run out of memory before making that copy, we won't
    // leave the relcache entry looking like the other ones are valid but
    // empty.
    oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
    relation.rd_keyattr = bms_copy(uindexattrs);
    relation.rd_pkattr = bms_copy(pkindexattrs);
    relation.rd_idattr = bms_copy(idindexattrs);
    relation.rd_hotblockingattr = bms_copy(hotblockingattrs[0]);
    relation.rd_summarizedattr = bms_copy(summarizedattrs[0]);
    relation.rd_attrsvalid = true;
    MemoryContextSwitchTo(oldcxt);
    // We return our original working copy for caller to play with
    switch (attrKind) {
      case INDEX_ATTR_BITMAP_KEY:
        return uindexattrs;
      case INDEX_ATTR_BITMAP_PRIMARY_KEY:
        return pkindexattrs;
      case INDEX_ATTR_BITMAP_IDENTITY_KEY:
        return idindexattrs;
      case INDEX_ATTR_BITMAP_HOT_BLOCKING:
        return hotblockingattrs[0];
      case INDEX_ATTR_BITMAP_SUMMARIZED:
        return summarizedattrs[0];
      default:
        throw elog(21, $c, 5618, 'RelationGetIndexAttrBitmap')("unknown attrKind %u", attrKind);
        return null;
    }
    break;
  }
}

/**
 * RelationGetIdentityKeyBitmap -- get a bitmap of replica identity attribute
 * numbers
 *
 * A bitmap of index attribute numbers for the configured replica identity
 * index is returned.
 *
 * See also comments of RelationGetIndexAttrBitmap().
 *
 * This is a special purpose function used during logical replication. Here,
 * unlike RelationGetIndexAttrBitmap(), we don't acquire a lock on the required
 * index as we build the cache entry using a historic snapshot and all the
 * later changes are absorbed while decoding WAL. Due to this reason, we don't
 * need to retry here in case of a change in the set of indexes.
 */
export function RelationGetIdentityKeyBitmap(relation: RelationData): Bitmapset {
  let idindexattrs: Bitmapset = null; // columns in the replica identity
  let indexDesc: RelationData = null;
  let i: number = 0;
  let replidindex: Oid = 0;
  let oldcxt: MemoryContextData = null;
  // Quick exit if we already computed the result
  if (relation.rd_idattr !== null) {
    return relation.rd_idattr;
  }
  // Fast path if definitely no indexes
  if (!relation.rd_rel.relhasindex) {
    return null;
  }
  // Historic snapshot must be set.
  replidindex = RelationGetReplicaIndex(relation);
  // Fall out if there is no replica identity index
  if (replidindex === 0) {
    return null;
  }
  // Look up the description for the replica identity index
  indexDesc = RelationIdGetRelation(replidindex);
  if (indexDesc === null) {
    throw elog(21, $c, 5668, 'RelationGetIdentityKeyBitmap')("could not open relation with OID %u", relation.rd_replidindex);
  }
  // Add referenced attributes to idindexattrs
  for (i = 0; i < indexDesc.rd_index.indnatts; i++) {
    const attrnum: number = indexDesc.rd_index.indkey.values$at(i);
    // We don't include non-key columns into idindexattrs bitmaps. See
    // RelationGetIndexAttrBitmap.
    if (attrnum !== 0) {
      if (i < indexDesc.rd_index.indnkeyatts) {
        idindexattrs = bms_add_member(idindexattrs, attrnum - FirstLowInvalidHeapAttributeNumber);
      }
    }
  }
  RelationClose(indexDesc);
  // Don't leak the old values of these bitmaps, if any
  bms_free(relation.rd_idattr);
  relation.rd_idattr = null;
  // Now save copy of the bitmap in the relcache entry
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  relation.rd_idattr = bms_copy(idindexattrs);
  MemoryContextSwitchTo(oldcxt);
  // We return our original working copy for caller to play with
  return idindexattrs;
}

/**
 * RelationGetExclusionInfo -- get info about index's exclusion constraint
 *
 * This should be called only for an index that is known to have an associated
 * exclusion constraint or primary key/unique constraint using WITHOUT
 * OVERLAPS.
 *
 * It returns arrays (palloc'd in caller's context) of the exclusion operator
 * OIDs, their underlying functions' OIDs, and their strategy numbers in the
 * index's opclasses.  We cache all this information since it requires a fair
 * amount of work to get.
 */
export function RelationGetExclusionInfo(indexRelation: RelationData, operators: Arr<Arr<Oid>>, procs: Arr<Arr<Oid>>, strategies: Arr<Arr<number>>): void {
  let indnkeyatts: number = 0;
  let ops: Arr<Oid> = null;
  let funcs: Arr<Oid> = null;
  let strats: Arr<number> = null;
  let conrel: RelationData = null;
  let conscan: SysScanDescData = null;
  let htup: HeapTupleData = null;
  let found: boolean = false;
  let oldcxt: MemoryContextData = null;
  let i: number = 0;
  indnkeyatts = indexRelation.rd_index.indnkeyatts;
  // Allocate result space in caller context
  operators[0] = ops = numbers(Uint32Array, indnkeyatts);
  procs[0] = funcs = numbers(Uint32Array, indnkeyatts);
  strategies[0] = strats = numbers(Uint16Array, indnkeyatts);
  // Quick exit if we have the data cached already
  if (indexRelation.rd_exclstrats !== null) {
    copyNumbers(ops, 0, indexRelation.rd_exclops, 0, "u32", 4 * indnkeyatts);
    copyNumbers(funcs, 0, indexRelation.rd_exclprocs, 0, "u32", 4 * indnkeyatts);
    copyNumbers(strats, 0, indexRelation.rd_exclstrats, 0, "u16", 2 * indnkeyatts);
    return;
  }
  const skey = allocArray(ScanKeyData, 1);
  // Search pg_constraint for the constraint associated with the index. To
  // make this not too painfully slow, we use the index on conrelid; that
  // will hold the parent relation's OID not the index's own OID.
  //
  // Note: if we wanted to rely on the constraint name matching the index's
  // name, we could just do a direct lookup using pg_constraint's unique
  // index.  For the moment it doesn't seem worth requiring that.
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(indexRelation.rd_index.indrelid));
  conrel = table_open(ConstraintRelationId, AccessShareLock);
  conscan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 1, firstOf(skey));
  found = false;
  while ((htup = systable_getnext(conscan)) !== null) {
    const conform: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(htup));
    let val: Datum = 0;
    const isnull = [false];
    let arr: ArrayType = null;
    let nelem: number = 0;
    // We want the exclusion constraint owning the index
    if (conform.contype !== CONSTRAINT_EXCLUSION && !(conform.conperiod && (conform.contype === CONSTRAINT_PRIMARY || conform.contype === CONSTRAINT_UNIQUE)) || conform.conindid !== indexRelation.rd_id) {
      continue;
    }
    // There should be only one
    if (found) {
      throw elog(21, $c, 5785, 'RelationGetExclusionInfo')("unexpected exclusion constraint record found for rel %s", indexRelation.rd_rel.relname.data);
    }
    found = true;
    // Extract the operator OIDS from conexclop
    val = fastgetattr(htup, Anum_pg_constraint_conexclop, conrel.rd_att, isnull);
    if (isnull[0]) {
      throw elog(21, $c, 5794, 'RelationGetExclusionInfo')("null conexclop for rel %s", indexRelation.rd_rel.relname.data);
    }
    arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(val))); // ensure not toasted
    nelem = readI32(arr.$add(ArrayType.$size));
    if (arr.ndim !== 1 || nelem !== indnkeyatts || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
      throw elog(21, $c, 5803, 'RelationGetExclusionInfo')("conexclop is not a 1-D Oid array");
    }
    copyAs(ops, "u32", arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "mem", 4 * indnkeyatts);
  }
  systable_endscan(conscan);
  table_close(conrel, AccessShareLock);
  if (!found) {
    throw elog(21, $c, 5812, 'RelationGetExclusionInfo')("exclusion constraint record missing for rel %s", indexRelation.rd_rel.relname.data);
  }
  // We need the func OIDs and strategy numbers too
  for (i = 0; i < indnkeyatts; i++) {
    funcs[i] = get_opcode(ops[i]);
    strats[i] = get_op_opfamily_strategy(ops[i], indexRelation.rd_opfamily[i]) & 0xffff;
    // shouldn't fail, since it was checked at index creation
    if (strats[i] === InvalidStrategy) {
      throw elog(21, $c, 5823, 'RelationGetExclusionInfo')("could not find strategy for operator %u in family %u", ops[i], indexRelation.rd_opfamily[i]);
    }
  }
  // Save a copy of the results in the relcache entry.
  oldcxt = MemoryContextSwitchTo(indexRelation.rd_indexcxt);
  indexRelation.rd_exclops = numbers(Uint32Array, indnkeyatts);
  indexRelation.rd_exclprocs = numbers(Uint32Array, indnkeyatts);
  indexRelation.rd_exclstrats = numbers(Uint16Array, indnkeyatts);
  copyNumbers(indexRelation.rd_exclops, 0, ops, 0, "u32", 4 * indnkeyatts);
  copyNumbers(indexRelation.rd_exclprocs, 0, funcs, 0, "u32", 4 * indnkeyatts);
  copyNumbers(indexRelation.rd_exclstrats, 0, strats, 0, "u16", 2 * indnkeyatts);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Get the publication information for the given relation.
 *
 * Traverse all the publications which the relation is in to get the
 * publication actions and validate:
 * 1. The row filter expressions for such publications if any. We consider the
 *    row filter expression as invalid if it references any column which is not
 *    part of REPLICA IDENTITY.
 * 2. The column list for such publication if any. We consider the column list
 *     invalid if REPLICA IDENTITY contains any column that is not part of it.
 * 3. The generated columns of the relation for such publications. We consider
 *    any reference of an unpublished generated column in REPLICA IDENTITY as
 *    invalid.
 *
 * To avoid fetching the publication information repeatedly, we cache the
 * publication actions, row filter validation information, column list
 * validation information, and generated column validation information.
 */
export function RelationBuildPublicationDesc(relation: RelationData, pubdesc: PublicationDesc): void {
  let puboids: List = null;
  let exceptpuboids: List = null;
  let alltablespuboids: List = null;
  let lc: ListCell = null;
  let oldcxt: MemoryContextData = null;
  let schemaid: Oid = 0;
  let ancestors: List = null;
  const relid: Oid = relation.rd_id;
  // If not publishable, it publishes no actions.  (pgoutput_change() will
  // ignore it.)
  if (!is_publishable_relation(relation)) {
    pubdesc.$zero();
    pubdesc.rf_valid_for_update = true;
    pubdesc.rf_valid_for_delete = true;
    pubdesc.cols_valid_for_update = true;
    pubdesc.cols_valid_for_delete = true;
    pubdesc.gencols_valid_for_update = true;
    pubdesc.gencols_valid_for_delete = true;
    return;
  }
  if (relation.rd_pubdesc) {
    pubdesc.$set(relation.rd_pubdesc);
    return;
  }
  pubdesc.$zero();
  pubdesc.rf_valid_for_update = true;
  pubdesc.rf_valid_for_delete = true;
  pubdesc.cols_valid_for_update = true;
  pubdesc.cols_valid_for_delete = true;
  pubdesc.gencols_valid_for_update = true;
  pubdesc.gencols_valid_for_delete = true;
  // Fetch the publication membership info.
  puboids = GetRelationIncludedPublications(relid);
  schemaid = relation.rd_rel.relnamespace;
  puboids = list_concat_unique_oid(puboids, GetSchemaPublications(schemaid));
  // A partition whose concurrent detach has been committed but not
  // finalized reports no ancestors, even though relispartition is still
  // set. Treat such a partition as a standalone table, as after the detach
  // is finalized.
  if (relation.rd_rel.relispartition) {
    ancestors = get_partition_ancestors(relid);
  }
  if (ancestors) {
    let last_ancestor_relid: Oid = 0;
    // Add publications that the ancestors are in too.
    last_ancestor_relid = list_last_cell(ancestors).oid_value;
    for (let lc__state = { l: ancestors, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const ancestor: Oid = lc.oid_value;
      puboids = list_concat_unique_oid(puboids, GetRelationIncludedPublications(ancestor));
      schemaid = get_rel_namespace(ancestor);
      puboids = list_concat_unique_oid(puboids, GetSchemaPublications(schemaid));
    }
    // Only the top-most ancestor can appear in the EXCEPT clause.
    // Therefore, for a partition, exclusion must be evaluated at the
    // top-most ancestor.
    exceptpuboids = GetRelationExcludedPublications(last_ancestor_relid);
  } else {
    // For a regular table or a root partitioned table, check exclusion on
    // table itself.
    exceptpuboids = GetRelationExcludedPublications(relid);
  }
  alltablespuboids = GetAllTablesPublications();
  puboids = list_concat_unique_oid(puboids, list_difference_oid(alltablespuboids, exceptpuboids));
  for (let lc__state = { l: puboids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pubid: Oid = lc.oid_value;
    let tup: HeapTupleData = null;
    let pubform: FormData_pg_publication = null;
    const invalid_column_list = [false];
    const invalid_gen_col = [false];
    tup = SearchSysCache1(PUBLICATIONOID, ObjectIdGetDatum(pubid));
    if (tup === null) {
      throw elog(21, $c, 5961, 'RelationBuildPublicationDesc')("cache lookup failed for publication %u", pubid);
    }
    pubform = FormData_pg_publication.of(GETSTRUCT(tup));
    pubdesc.pubinsert = (+pubdesc.pubinsert | +pubform.pubinsert) !== 0;
    pubdesc.pubupdate = (+pubdesc.pubupdate | +pubform.pubupdate) !== 0;
    pubdesc.pubdelete = (+pubdesc.pubdelete | +pubform.pubdelete) !== 0;
    pubdesc.pubtruncate = (+pubdesc.pubtruncate | +pubform.pubtruncate) !== 0;
    // Check if all columns referenced in the filter expression are part
    // of the REPLICA IDENTITY index or not.
    //
    // If the publication is FOR ALL TABLES then it means the table has no
    // row filters and we can skip the validation.
    if (!pubform.puballtables && (pubform.pubupdate || pubform.pubdelete) && pub_rf_contains_invalid_column(pubid, relation, ancestors, pubform.pubviaroot)) {
      if (pubform.pubupdate) {
        pubdesc.rf_valid_for_update = false;
      }
      if (pubform.pubdelete) {
        pubdesc.rf_valid_for_delete = false;
      }
    }
    // Check if all columns are part of the REPLICA IDENTITY index or not.
    //
    // Check if all generated columns included in the REPLICA IDENTITY are
    // published.
    if ((pubform.pubupdate || pubform.pubdelete) && pub_contains_invalid_column(pubid, relation, ancestors, pubform.pubviaroot, pubform.pubgencols, invalid_column_list, invalid_gen_col)) {
      if (pubform.pubupdate) {
        pubdesc.cols_valid_for_update = !invalid_column_list[0];
        pubdesc.gencols_valid_for_update = !invalid_gen_col[0];
      }
      if (pubform.pubdelete) {
        pubdesc.cols_valid_for_delete = !invalid_column_list[0];
        pubdesc.gencols_valid_for_delete = !invalid_gen_col[0];
      }
    }
    ReleaseSysCache(tup);
    // If we know everything is replicated and the row filter is invalid
    // for update and delete, there is no point to check for other
    // publications.
    if (pubdesc.pubinsert && pubdesc.pubupdate && pubdesc.pubdelete && pubdesc.pubtruncate && !pubdesc.rf_valid_for_update && !pubdesc.rf_valid_for_delete) {
      break;
    }
    // If we know everything is replicated and the column list is invalid
    // for update and delete, there is no point to check for other
    // publications.
    if (pubdesc.pubinsert && pubdesc.pubupdate && pubdesc.pubdelete && pubdesc.pubtruncate && !pubdesc.cols_valid_for_update && !pubdesc.cols_valid_for_delete) {
      break;
    }
    // If we know everything is replicated and replica identity has an
    // unpublished generated column, there is no point to check for other
    // publications.
    if (pubdesc.pubinsert && pubdesc.pubupdate && pubdesc.pubdelete && pubdesc.pubtruncate && !pubdesc.gencols_valid_for_update && !pubdesc.gencols_valid_for_delete) {
      break;
    }
  }
  if (relation.rd_pubdesc) {
    pfree(relation.rd_pubdesc);
    relation.rd_pubdesc = null;
  }
  // Now save copy of the descriptor in the relcache entry.
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  relation.rd_pubdesc = new PublicationDesc();
  relation.rd_pubdesc.$set(pubdesc);
  MemoryContextSwitchTo(oldcxt);
}

export function CopyIndexAttOptions(srcopts: Arr<Ptr>, natts: number): Arr<Ptr> {
  const opts: Arr<Ptr> = newArray(natts, null);
  for (let i: number = 0; i < natts; i++) {
    const opt: Ptr = srcopts[i];
    opts[i] = opt === null ? null : DatumGetPointer(datumCopy(opt ?? 0, false, -1));
  }
  return opts;
}

/**
 * RelationGetIndexAttOptions
 *   get AM/opclass-specific options for an index parsed into a binary form
 */
export function RelationGetIndexAttOptions(relation: RelationData, copy: boolean): Arr<Ptr> {
  let oldcxt: MemoryContextData = null;
  let opts: Arr<Ptr> = relation.rd_opcoptions;
  const relid: Oid = relation.rd_id;
  const natts: number = relation.rd_rel.relnatts;
  // XXX
  // IndexRelationGetNumberOfKeyAttributes
  let i: number = 0;
  // Try to copy cached options.
  if (opts) {
    return copy ? CopyIndexAttOptions(opts, natts) : opts;
  }
  // Get and parse opclass options.
  opts = newArray(natts, null);
  for (i = 0; i < natts; i++) {
    if (criticalRelcachesBuilt && relid !== AttributeRelidNumIndexId) {
      const attoptions: Datum = get_attoptions(relid, toInt16(i + 1));
      opts[i] = index_opclass_options(relation, toInt16(i + 1), attoptions, false);
      if (attoptions !== 0) {
        pfree(DatumGetPointer(attoptions));
      }
    }
  }
  // Copy parsed options to the cache.
  oldcxt = MemoryContextSwitchTo(relation.rd_indexcxt);
  relation.rd_opcoptions = CopyIndexAttOptions(opts, natts);
  MemoryContextSwitchTo(oldcxt);
  if (copy) {
    return opts;
  }
  for (i = 0; i < natts; i++) {
    if (opts[i]) {
      pfree(opts[i]);
    }
  }
  pfree(opts);
  return relation.rd_opcoptions;
}

// Routines to support ereport() reports of relation-related errors
//
// These could have been put into elog.c, but it seems like a module layering
// violation to have elog.c calling relcache or syscache stuff --- and we
// definitely don't want elog.h including rel.h.  So we put them here.

/**
 * errtable --- stores schema_name and table_name of a table
 * within the current errordata.
 */
export function errtable(rel: RelationData): number {
  err_generic_string(PG_DIAG_SCHEMA_NAME, get_namespace_name(rel.rd_rel.relnamespace));
  err_generic_string(PG_DIAG_TABLE_NAME, rel.rd_rel.relname.data);
  return 0; // return value does not matter
}

/**
 * errtablecol --- stores schema_name, table_name and column_name
 * of a table column within the current errordata.
 *
 * The column is specified by attribute number --- for most callers, this is
 * easier and less error-prone than getting the column name for themselves.
 */
export function errtablecol(rel: RelationData, attnum: number): number {
  const reldesc: TupleDescData = rel.rd_att;
  let colname: Ptr = null;
  // Use reldesc if it's a user attribute, else consult the catalogs
  if (attnum > 0 && attnum <= reldesc.natts) {
    colname = TupleDescAttr(reldesc, attnum - 1).attname.data;
  } else {
    colname = get_attname(rel.rd_id, toInt16(attnum), false);
  }
  return errtablecolname(rel, colname);
}

/**
 * errtablecolname --- stores schema_name, table_name and column_name
 * of a table column within the current errordata, where the column name is
 * given directly rather than extracted from the relation's catalog data.
 *
 * Don't use this directly unless errtablecol() is inconvenient for some
 * reason.  This might possibly be needed during intermediate states in ALTER
 * TABLE, for instance.
 */
export function errtablecolname(rel: RelationData, colname: Ptr): number {
  errtable(rel);
  err_generic_string(PG_DIAG_COLUMN_NAME, colname);
  return 0; // return value does not matter
}

/**
 * errtableconstraint --- stores schema_name, table_name and constraint_name
 * of a table-related constraint within the current errordata.
 */
export function errtableconstraint(rel: RelationData, conname: Ptr): number {
  errtable(rel);
  err_generic_string(PG_DIAG_CONSTRAINT_NAME, conname);
  return 0; // return value does not matter
}

// load_relcache_init_file, write_relcache_init_file
//
//   In late 1992, we started regularly having databases with more than
//   a thousand classes in them.  With this number of classes, it became
//   critical to do indexed lookups on the system catalogs.
//
//   Bootstrapping these lookups is very hard.  We want to be able to
//   use an index on pg_attribute, for example, but in order to do so,
//   we must have read pg_attribute for the attributes in the index,
//   which implies that we need to use the index.
//
//   In order to get around the problem, we do the following:
//
//      +  When the database system is initialized (at initdb time), we
//       don't use indexes.  We do sequential scans.
//
//      +  When the backend is started up in normal mode, we load an image
//       of the appropriate relation descriptors, in internal format,
//       from an initialization file in the data/base/... directory.
//
//      +  If the initialization file isn't there, then we create the
//       relation descriptors using sequential scans and write 'em to
//       the initialization file for use by subsequent backends.
//
//   As of Postgres 9.0, there is one local initialization file in each
//   database, plus one shared initialization file for shared catalogs.
//
//   We could dispense with the initialization files and just build the
//   critical reldescs the hard way on every backend startup, but that
//   slows down backend startup noticeably.
//
//   We can in fact go further, and save more relcache entries than
//   just the ones that are absolutely critical; this allows us to speed
//   up backend startup by not having to build such entries the hard way.
//   Presently, all the catalog and index entries that are referred to
//   by catcaches are stored in the initialization files.
//
//   The same mechanism that detects when catcache and relcache entries
//   need to be invalidated (due to catalog updates) also arranges to
//   unlink the initialization files when the contents may be out of date.
//   The files will then be rebuilt during the next backend startup.

/**
 * load_relcache_init_file -- attempt to load cache from the shared
 * or local cache init file
 *
 * If successful, return true and set criticalRelcachesBuilt or
 * criticalSharedRelcachesBuilt to true.
 * If not successful, return false.
 *
 * NOTE: we assume we are already switched into CacheMemoryContext.
 */
export function load_relcache_init_file(shared: boolean): boolean {
  let fp: FILE = null;
  let initfilename: Ptr;
  let rels: Arr<RelationData> = null;
  let relno: number = 0;
  let num_rels: number = 0;
  let max_rels: number = 0;
  let nailed_rels: number = 0;
  let nailed_indexes: number = 0;
  let magic = scalarBox("i32", 0);
  let i: number = 0;
  read_failed: {
    initfilename = newBytes(1024);
    if (shared) {
      pg_snprintf(initfilename, 1024, "global/%s", "pg_internal.init");
    } else {
      pg_snprintf(initfilename, 1024, "%s/%s", DatabasePath, "pg_internal.init");
    }
    fp = AllocateFile(initfilename, $("r"));
    if (fp === null) {
      return false;
    }
    // Read the index relcache entries from the file.  Note we will not enter
    // any of them into the cache if the read fails partway through; this
    // helps to guard against broken init files.
    max_rels = 100;
    rels = newArray(max_rels, null);
    num_rels = 0;
    nailed_rels = nailed_indexes = 0;
    // check for correct magic number (compatible version)
    if (fread(typed(magic, "i32"), 1, 4, fp) !== 4) {
      break read_failed;
    }
    if (magic[0] !== RELCACHE_INIT_FILEMAGIC) {
      break read_failed;
    }
    for (relno = 0; ; relno++) {
      const len = [0];
      let nread: number = 0;
      let rel: RelationData = null;
      let relform: FormData_pg_class = null;
      let has_not_null: boolean = false;
      // first read the relation descriptor length
      nread = fread(typed(len, "un64"), 1, 8, fp);
      if (nread !== 8) {
        if (nread === 0) {
          break;
        }
        // end of file
        break read_failed;
      }
      // safety check for incompatible relcache layout
      if (len[0] !== RelationData.$size) {
        break read_failed;
      }
      // allocate another relcache header
      if (num_rels >= max_rels) {
        max_rels = max_rels * 2;
        rels = reallocArr(rels, "ptr", max_rels * 8);
      }
      rel = rels[num_rels++] = allocSome(RelationData, len[0]);
      // then, read the Relation structure
      if (fread(rel, 1, len[0], fp) !== len[0]) {
        break read_failed;
      }
      // next read the relation tuple form
      if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
        break read_failed;
      }
      relform = FormData_pg_class.palloc(len[0]);
      if (fread(relform, 1, len[0], fp) !== len[0]) {
        break read_failed;
      }
      rel.rd_rel = relform;
      // initialize attribute tuple forms
      rel.rd_att = CreateTemplateTupleDesc(relform.relnatts);
      rel.rd_att.tdrefcount = 1; // mark as refcounted
      rel.rd_att.tdtypeid = relform.reltype ? relform.reltype : RECORDOID;
      rel.rd_att.tdtypmod = -1; // just to be sure
      // next read all the attribute tuple form data entries
      has_not_null = false;
      for (i = 0; i < relform.relnatts; i++) {
        const attr: FormData_pg_attribute = TupleDescAttr(rel.rd_att, i);
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        if (len[0] !== ATTRIBUTE_FIXED_PART_SIZE) {
          break read_failed;
        }
        if (fread(attr, 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        has_not_null = (+has_not_null | +attr.attnotnull) !== 0;
        populate_compact_attribute(rel.rd_att, i);
      }
      TupleDescFinalize(rel.rd_att);
      // next read the access method specific field
      if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
        break read_failed;
      }
      if (len[0] > 0) {
        rel.rd_options = palloc(len[0]);
        if (fread(rel.rd_options, 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        if (len[0] !== VARSIZE(rel.rd_options)) {
          break read_failed;
        }
        // sanity check
      } else {
        rel.rd_options = null;
      }
      // mark not-null status
      if (has_not_null) {
        const constr: TupleConstr = new TupleConstr();
        constr.has_not_null = true;
        rel.rd_att.constr = constr;
      }
      // If it's an index, there's more to do.  Note we explicitly ignore
      // partitioned indexes here.
      if (rel.rd_rel.relkind === RELKIND_INDEX) {
        let indexcxt: MemoryContextData = null;
        let opfamily: Arr<Oid> = null;
        let opcintype: Arr<Oid> = null;
        let support: Arr<RegProcedure> = null;
        let nsupport: number = 0;
        let indoption: Arr<number> = null;
        let indcollation: Arr<Oid> = null;
        // Count nailed indexes to ensure we have 'em all
        if (rel.rd_isnailed) {
          nailed_indexes++;
        }
        // read the pg_index tuple
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        rel.rd_indextuple = allocSome(HeapTupleData, len[0]);
        if (fread(rel.rd_indextuple, 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        // Fix up internal pointers in the tuple -- see heap_copytuple
        rel.rd_indextuple.t_data = HeapTupleHeaderData.from(rawOf(rel.rd_indextuple), HEAPTUPLESIZE);
        rel.rd_index = FormData_pg_index.of(GETSTRUCT(rel.rd_indextuple));
        // prepare index info context --- parameters should match
        // RelationInitIndexAccessInfo
        indexcxt = AllocSetContextCreateInternal(CacheMemoryContext, $("index info"), 0, 1024, 8192);
        rel.rd_indexcxt = indexcxt;
        MemoryContextSetIdentifier(indexcxt, MemoryContextStrdup(indexcxt, rel.rd_rel.relname.data));
        // Now we can fetch the index AM's API struct.  (We can't store
        // that in the init file, since it contains function pointers that
        // might vary across server executions.  Fortunately, it should be
        // safe to call the amhandler even while bootstrapping indexes.)
        InitIndexAmRoutine(rel);
        // read the vector of opfamily OIDs
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        opfamily = allocArr("u32", len[0]);
        if (fread(typed(opfamily, "u32"), 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        rel.rd_opfamily = opfamily;
        // read the vector of opcintype OIDs
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        opcintype = allocArr("u32", len[0]);
        if (fread(typed(opcintype, "u32"), 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        rel.rd_opcintype = opcintype;
        // read the vector of support procedure OIDs
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        support = allocArr("u32", len[0]);
        if (fread(typed(support, "u32"), 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        rel.rd_support = support;
        // read the vector of collation OIDs
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        indcollation = allocArr("u32", len[0]);
        if (fread(typed(indcollation, "u32"), 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        rel.rd_indcollation = indcollation;
        // read the vector of indoption values
        if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
          break read_failed;
        }
        indoption = allocArr("i16", len[0]);
        if (fread(typed(indoption, "i16"), 1, len[0], fp) !== len[0]) {
          break read_failed;
        }
        rel.rd_indoption = indoption;
        // read the vector of opcoptions values
        rel.rd_opcoptions = newArray(relform.relnatts, null);
        for (i = 0; i < relform.relnatts; i++) {
          if (fread(typed(len, "un64"), 1, 8, fp) !== 8) {
            break read_failed;
          }
          if (len[0] > 0) {
            rel.rd_opcoptions[i] = MemoryContextAlloc(indexcxt, len[0]);
            if (fread(rel.rd_opcoptions[i], 1, len[0], fp) !== len[0]) {
              break read_failed;
            }
          }
        }
        // set up zeroed fmgr-info vector
        nsupport = relform.relnatts * rel.rd_indam.amsupport;
        rel.rd_supportinfo = allocObjs(FmgrInfo, nsupport);
      } else {
        // Count nailed rels to ensure we have 'em all
        if (rel.rd_isnailed) {
          nailed_rels++;
        }
        // Load table AM data
        if (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */ || rel.rd_rel.relkind === RELKIND_SEQUENCE) {
          RelationInitTableAccessMethod(rel);
        }
      }
      // Rules and triggers are not saved (mainly because the internal
      // format is complex and subject to change).  They must be rebuilt if
      // needed by RelationCacheInitializePhase3.  This is not expected to
      // be a big performance hit since few system catalogs have such. Ditto
      // for RLS policy data, partition info, index expressions, predicates,
      // exclusion info, and FDW info.
      rel.rd_rules = null;
      rel.rd_rulescxt = null;
      rel.trigdesc = null;
      rel.rd_rsdesc = null;
      rel.rd_partkey = null;
      rel.rd_partkeycxt = null;
      rel.rd_partdesc = null;
      rel.rd_partdesc_nodetached = null;
      rel.rd_partdesc_nodetached_xmin = InvalidTransactionId;
      rel.rd_pdcxt = null;
      rel.rd_pddcxt = null;
      rel.rd_partcheck = null;
      rel.rd_partcheckvalid = false;
      rel.rd_partcheckcxt = null;
      rel.rd_indexprs = null;
      rel.rd_indpred = null;
      rel.rd_exclops = null;
      rel.rd_exclprocs = null;
      rel.rd_exclstrats = null;
      rel.rd_fdwroutine = null;
      // Reset transient-state fields in the relcache entry
      rel.rd_smgr = null;
      if (rel.rd_isnailed) {
        rel.rd_refcnt = 1;
      } else {
        rel.rd_refcnt = 0;
      }
      rel.rd_indexvalid = false;
      rel.rd_indexlist = null;
      rel.rd_pkindex = InvalidOid;
      rel.rd_replidindex = InvalidOid;
      rel.rd_attrsvalid = false;
      rel.rd_keyattr = null;
      rel.rd_pkattr = null;
      rel.rd_idattr = null;
      rel.rd_pubdesc = null;
      rel.rd_statvalid = false;
      rel.rd_statlist = null;
      rel.rd_fkeyvalid = false;
      rel.rd_fkeylist = null;
      rel.rd_createSubid = InvalidSubTransactionId;
      rel.rd_newRelfilelocatorSubid = InvalidSubTransactionId;
      rel.rd_firstRelfilelocatorSubid = InvalidSubTransactionId;
      rel.rd_droppedSubid = InvalidSubTransactionId;
      rel.rd_amcache = null;
      rel.pgstat_info = null;
      // Recompute lock and physical addressing info.  This is needed in
      // case the pg_internal.init file was copied from some other database
      // by CREATE DATABASE.
      RelationInitLockInfo(rel);
      RelationInitPhysicalAddr(rel);
      // system catalogs are not versioned
    }
    // We reached the end of the init file without apparent problem.  Did we
    // get the right number of nailed items?  This is a useful crosscheck in
    // case the set of critical rels or indexes changes.  However, that should
    // not happen in a normally-running system, so let's bleat if it does.
    //
    // For the shared init file, we're called before client authentication is
    // done, which means that elog(WARNING) will go only to the postmaster
    // log, where it's easily missed.  To ensure that developers notice bad
    // values of NUM_CRITICAL_SHARED_RELS/NUM_CRITICAL_SHARED_INDEXES, we put
    // an Assert(false) there.
    if (shared) {
      if (nailed_rels !== NUM_CRITICAL_SHARED_RELS || nailed_indexes !== NUM_CRITICAL_SHARED_INDEXES) {
        elog(19, $c, 6627, 'load_relcache_init_file')?.("found %d nailed shared rels and %d nailed shared indexes in init file, but expected %d and %d respectively", nailed_rels, nailed_indexes, 6, 8);
        // Make sure we get developers' attention about this
        // In production builds, recover by bootstrapping the relcache
        break read_failed;
      }
    } else {
      if (nailed_rels !== NUM_CRITICAL_LOCAL_RELS || nailed_indexes !== NUM_CRITICAL_LOCAL_INDEXES) {
        elog(19, $c, 6641, 'load_relcache_init_file')?.("found %d nailed rels and %d nailed indexes in init file, but expected %d and %d respectively", nailed_rels, nailed_indexes, 4, 7);
        // We don't need an Assert() in this case
        break read_failed;
      }
    }
    // OK, all appears well.
    //
    // Now insert all the new relcache entries into the cache.
    for (relno = 0; relno < num_rels; relno++) {
      {
        let hentry: RelIdCacheEnt = null;
        const found = [false];
        hentry = hash_search(RelationIdCache, rels[relno].rd_id$, HASH_ENTER, found);
        if (found[0]) {
          const _old_rel: RelationData = hentry.reldesc;
          hentry.reldesc = rels[relno];
          if (_old_rel.rd_refcnt === 0) {
            RelationDestroyRelation(_old_rel, false);
          } else if (Mode !== BootstrapProcessing) {
            elog(19, $c, 6656, 'load_relcache_init_file')?.("leaking still-referenced relcache entry for \"%s\"", _old_rel.rd_rel.relname.data);
          }
        } else {
          hentry.reldesc = rels[relno];
        }
      }
    }
    pfree(rels);
    FreeFile(fp);
    if (shared) {
      criticalSharedRelcachesBuilt = true;
    } else {
      criticalRelcachesBuilt = true;
    }
    return true;
  }
  // init file is broken, so do it the hard way.  We don't bother trying to
  // free the clutter we just allocated; it's not in the relcache so it
  // won't hurt.
  pfree(rels);
  FreeFile(fp);
  return false;
}

/**
 * Write out a new initialization file with the current contents
 * of the relcache (either shared rels or local rels, as indicated).
 */
export function write_relcache_init_file(shared: boolean): void {
  let fp: FILE = null;
  const magic = scalarBox("i32", 0);
  let idhentry: RelIdCacheEnt = null;
  let i: number = 0;
  // If we have already received any relcache inval events, there's no
  // chance of succeeding so we may as well skip the whole thing.
  if (relcacheInvalsReceived !== 0) {
    return;
  }
  const finalfilename = newBytes(1024);
  const tempfilename = newBytes(1024);
  // We must write a temporary file and rename it into place. Otherwise,
  // another backend starting at about the same time might crash trying to
  // read the partially-complete file.
  if (shared) {
    pg_snprintf(tempfilename, 1024, "global/%s.%d", "pg_internal.init", MyProcPid);
    pg_snprintf(finalfilename, 1024, "global/%s", "pg_internal.init");
  } else {
    pg_snprintf(tempfilename, 1024, "%s/%s.%d", DatabasePath, "pg_internal.init", MyProcPid);
    pg_snprintf(finalfilename, 1024, "%s/%s", DatabasePath, "pg_internal.init");
  }
  unlink(tempfilename); // in case it exists w/wrong permissions
  fp = AllocateFile(tempfilename, $("w"));
  if (fp === null) {
    // We used to consider this a fatal error, but we might as well
    // continue with backend startup ...
    ereport(19, $c, 6731, 'write_relcache_init_file')?.(errcode_for_file_access(), errmsg("could not create relation-cache initialization file \"%s\": %m", tempfilename), errdetail("Continuing anyway, but there's something wrong."));
    return;
  }
  // Write a magic number to serve as a file version identifier.  We can
  // change the magic number whenever the relcache layout changes.
  magic[0] = RELCACHE_INIT_FILEMAGIC;
  if (fwrite(typed(magic, "i32"), 1, 4, fp) !== 4) {
    throw ereport(22, $c, 6745, 'write_relcache_init_file')(errcode_for_file_access(), errmsg_internal("could not write init file: %m"));
  }
  const status = new HASH_SEQ_STATUS();
  // Write all the appropriate reldescs (in no particular order).
  hash_seq_init(status, RelationIdCache);
  while ((idhentry = hash_seq_search(status)) !== null) {
    const rel: RelationData = idhentry.reldesc;
    const relform: FormData_pg_class = rel.rd_rel;
    // ignore if not correct group
    if (relform.relisshared !== shared) {
      continue;
    }
    // Ignore if not supposed to be in init file.  We can allow any shared
    // relation that's been loaded so far to be in the shared init file,
    // but unshared relations must be ones that should be in the local
    // file per RelationIdIsInInitFile.  (Note: if you want to change the
    // criterion for rels to be kept in the init file, see also inval.c.
    // The reason for filtering here is to be sure that we don't put
    // anything into the local init file for which a relcache inval would
    // not cause invalidation of that init file.)
    if (!shared && !RelationIdIsInInitFile(rel.rd_id)) {
      // Nailed rels had better get stored.
      continue;
    }
    // first write the relcache entry proper
    write_item(rel, RelationData.$size, fp);
    // next write the relation tuple form
    write_item(relform, CLASS_TUPLE_SIZE, fp);
    // next, do all the attribute tuple form data entries
    for (i = 0; i < relform.relnatts; i++) {
      write_item(TupleDescAttr(rel.rd_att, i), ATTRIBUTE_FIXED_PART_SIZE, fp);
    }
    // next, do the access method specific field
    write_item(rel.rd_options, rel.rd_options ? VARSIZE(rel.rd_options) : 0, fp);
    // If it's an index, there's more to do. Note we explicitly ignore
    // partitioned indexes here.
    if (rel.rd_rel.relkind === RELKIND_INDEX) {
      // write the pg_index tuple
      // we assume this was created by heap_copytuple!
      write_item(tupleBytes(rel.rd_indextuple), HEAPTUPLESIZE + rel.rd_indextuple.t_len, fp);
      // write the vector of opfamily OIDs
      write_item(typed(rel.rd_opfamily, "u32"), relform.relnatts * 4, fp);
      // write the vector of opcintype OIDs
      write_item(typed(rel.rd_opcintype, "u32"), relform.relnatts * 4, fp);
      // write the vector of support procedure OIDs
      write_item(typed(rel.rd_support, "u32"), relform.relnatts * rel.rd_indam.amsupport * 4, fp);
      // write the vector of collation OIDs
      write_item(typed(rel.rd_indcollation, "u32"), relform.relnatts * 4, fp);
      // write the vector of indoption values
      write_item(typed(rel.rd_indoption, "i16"), relform.relnatts * 2, fp);
      // write the vector of opcoptions values
      for (i = 0; i < relform.relnatts; i++) {
        const opt: Ptr = rel.rd_opcoptions[i];
        write_item(opt, opt ? VARSIZE(opt) : 0, fp);
      }
    }
  }
  if (FreeFile(fp)) {
    throw ereport(22, $c, 6848, 'write_relcache_init_file')(errcode_for_file_access(), errmsg_internal("could not write init file: %m"));
  }
  // Now we have to check whether the data we've so painstakingly
  // accumulated is already obsolete due to someone else's just-committed
  // catalog changes.  If so, we just delete the temp file and leave it to
  // the next backend to try again.  (Our own relcache entries will be
  // updated by SI message processing, but we can't be sure whether what we
  // wrote out was up-to-date.)
  //
  // This mustn't run concurrently with the code that unlinks an init file
  // and sends SI messages, so grab a serialization lock for the duration.
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 16).lock, LW_EXCLUSIVE);
  // Make sure we have seen all incoming SI messages
  AcceptInvalidationMessages();
  // If we have received any SI relcache invals since backend start, assume
  // we may have written out-of-date data.
  if (relcacheInvalsReceived === 0) {
    // OK, rename the temp file to its final name, deleting any
    // previously-existing init file.
    //
    // Note: a failure here is possible under Cygwin, if some other
    // backend is holding open an unlinked-but-not-yet-gone init file. So
    // treat this as a noncritical failure; just remove the useless temp
    // file on failure.
    if (rename(tempfilename, finalfilename) < 0) {
      unlink(tempfilename);
    }
  } else {
    // Delete the already-obsolete temp file
    unlink(tempfilename);
  }
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 16).lock);
}

/** write a chunk of data preceded by its length */
export function write_item(data: any, len_in: number, fp: FILE): void {
  const len = [len_in];
  if (fwrite(typed(len, "un64"), 1, 8, fp) !== 8) {
    throw ereport(22, $c, 6900, 'write_item')(errcode_for_file_access(), errmsg_internal("could not write init file: %m"));
  }
  if (len[0] > 0 && fwrite(data, 1, len[0], fp) !== len[0]) {
    throw ereport(22, $c, 6904, 'write_item')(errcode_for_file_access(), errmsg_internal("could not write init file: %m"));
  }
}

/**
 * Determine whether a given relation (identified by OID) is one of the ones
 * we should store in a relcache init file.
 *
 * We must cache all nailed rels, and for efficiency we should cache every rel
 * that supports a syscache.  The former set is almost but not quite a subset
 * of the latter. The special cases are relations where
 * RelationCacheInitializePhase2/3 chooses to nail for efficiency reasons, but
 * which do not support any syscache.
 */
export function RelationIdIsInInitFile(relationId: Oid): boolean {
  if (relationId === SharedSecLabelRelationId || relationId === TriggerRelidNameIndexId || relationId === DatabaseNameIndexId || relationId === SharedSecLabelObjectIndexId) {
    // If this Assert fails, we don't need the applicable special case
    // anymore.
    return true;
  }
  return RelationSupportsSysCache(relationId);
}

/**
 * Invalidate (remove) the init file during commit of a transaction that
 * changed one or more of the relation cache entries that are kept in the
 * local init file.
 *
 * To be safe against concurrent inspection or rewriting of the init file,
 * we must take RelCacheInitLock, then remove the old init file, then send
 * the SI messages that include relcache inval for such relations, and then
 * release RelCacheInitLock.  This serializes the whole affair against
 * write_relcache_init_file, so that we can be sure that any other process
 * that's concurrently trying to create a new init file won't move an
 * already-stale version into place after we unlink.  Also, because we unlink
 * before sending the SI messages, a backend that's currently starting cannot
 * read the now-obsolete init file and then miss the SI messages that will
 * force it to update its relcache entries.  (This works because the backend
 * startup sequence gets into the sinval array before trying to load the init
 * file.)
 *
 * We take the lock and do the unlink in RelationCacheInitFilePreInvalidate,
 * then release the lock in RelationCacheInitFilePostInvalidate.  Caller must
 * send any pending SI messages between those calls.
 */
export function RelationCacheInitFilePreInvalidate(): void {
  const localinitfname = newBytes(1024);
  if (DatabasePath) {
    pg_snprintf(localinitfname, 1024, "%s/%s", DatabasePath, "pg_internal.init");
  }
  const sharedinitfname = newBytes(1024);
  pg_snprintf(sharedinitfname, 1024, "global/%s", "pg_internal.init");
  LWLockAcquire(LWLockPadded.at(MainLWLockArray, 16).lock, LW_EXCLUSIVE);
  // The files might not be there if no backend has been started since the
  // last removal.  But complain about failures other than ENOENT with
  // ERROR.  Fortunately, it's not too late to abort the transaction if we
  // can't get rid of the would-be-obsolete init file.
  if (DatabasePath) {
    unlink_initfile(localinitfname, ERROR);
  }
  unlink_initfile(sharedinitfname, ERROR);
}

export function RelationCacheInitFilePostInvalidate(): void {
  LWLockRelease(LWLockPadded.at(MainLWLockArray, 16).lock);
}

/**
 * Remove the init files during postmaster startup.
 *
 * We used to keep the init files across restarts, but that is unsafe in PITR
 * scenarios, and even in simple crash-recovery cases there are windows for
 * the init files to become out-of-sync with the database.  So now we just
 * remove them during startup and expect the first backend launch to rebuild
 * them.  Of course, this has to happen in each database of the cluster.
 */
export function RelationCacheInitFileRemove(): void {
  const tblspcdir: Ptr = $("pg_tblspc");
  let dir: DIR = null;
  let de: dirent = null;
  const path = newBytes(1050);
  pg_snprintf(path, 1050, "global/%s", "pg_internal.init");
  unlink_initfile(path, LOG);
  // Scan everything in the default tablespace
  RelationCacheInitFileRemoveInDir($("base"));
  // Scan the tablespace link directory to find non-default tablespaces
  dir = AllocateDir(tblspcdir);
  while ((de = ReadDirExtended(dir, tblspcdir, LOG)) !== null) {
    if (strspn(de.d_name, $("0123456789")) === strlen(de.d_name)) {
      // Scan the tablespace dir for per-database dirs
      pg_snprintf(path, 1050, "%s/%s/%s", tblspcdir, de.d_name, "PG_19_202610061");
      RelationCacheInitFileRemoveInDir(path);
    }
  }
  FreeDir(dir);
}

/** Process one per-tablespace directory for RelationCacheInitFileRemove */
export function RelationCacheInitFileRemoveInDir(tblspcpath: Ptr): void {
  let dir: DIR = null;
  let de: dirent = null;
  // Scan the tablespace directory to find per-database directories
  dir = AllocateDir(tblspcpath);
  const initfilename = newBytes(2048);
  while ((de = ReadDirExtended(dir, tblspcpath, LOG)) !== null) {
    if (strspn(de.d_name, $("0123456789")) === strlen(de.d_name)) {
      // Try to remove the init file in each database
      pg_snprintf(initfilename, 2048, "%s/%s/%s", tblspcpath, de.d_name, "pg_internal.init");
      unlink_initfile(initfilename, LOG);
    }
  }
  FreeDir(dir);
}

export function unlink_initfile(initfilename: Ptr, elevel: number): void {
  if (unlink(initfilename) < 0) {
    // It might not be there, but log any error other than ENOENT
    if (errno !== ENOENT) {
      ereport(elevel, $c, 7063, 'unlink_initfile')?.(errcode_for_file_access(), errmsg("could not remove cache file \"%s\": %m", initfilename));
    }
  }
}

/** ResourceOwner callbacks */
export function ResOwnerPrintRelCache(res: Datum): Ptr {
  const rel: RelationData = DatumGetPointer(res);
  return psprintf("relation \"%s\"", rel.rd_rel.relname.data);
}

export function ResOwnerReleaseRelation(res: Datum): void {
  const rel: RelationData = DatumGetPointer(res);
  // This reference has already been removed from the resource owner, so
  // just decrement reference count without calling
  // ResourceOwnerForgetRelationRef.
  rel.rd_refcnt -= 1;
  RelationCloseCleanup(DatumGetPointer(res));
}
