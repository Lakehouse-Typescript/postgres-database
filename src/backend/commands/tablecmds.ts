// tablecmds.c
//   Commands for creating and altering table structures and settings
//
// Portions Copyright (c) 1996-2026, PostgreSQL Global Development Group
// Portions Copyright (c) 1994, Regents of the University of California
//
//
// IDENTIFICATION
//   src/backend/commands/tablecmds.c
import { build_attrmap_by_name, build_attrmap_by_name_if_req, free_attrmap, make_attrmap } from '../access/common/attmap.ts';
import { heap_attisnull, heap_copytuple, heap_freetuple, heap_modify_tuple } from '../access/common/heaptuple.ts';
import { relation_close, relation_open, try_relation_open } from '../access/common/relation.ts';
import { AlterTableGetRelOptionsLockLevel, attoptions_set_version, attribute_reloptions, heap_reloptions, index_reloptions, partitioned_table_reloptions, transformRelOptions, untransformRelOptions, view_reloptions } from '../access/common/reloptions.ts';
import { ScanKeyInit } from '../access/common/scankey.ts';
import { CompressionNameToMethod, GetCompressionMethodName } from '../access/common/toast_compression.ts';
import { CreateTemplateTupleDesc, CreateTupleDescCopyConstr, DecrTupleDescRefCount, TupleDescFinalize, TupleDescGetDefault, TupleDescGetVersion, TupleDescInitEntry, TupleDescInitEntryCollation, populate_compact_attribute } from '../access/common/tupdesc.ts';
import { FreeBulkInsertState, GetBulkInsertState, heap_getnext } from '../access/heap/heapam.ts';
import { IndexAmTranslateCompareType } from '../access/index/amapi.ts';
import { systable_beginscan, systable_endscan, systable_getnext } from '../access/index/genam.ts';
import { index_close, index_open } from '../access/index/indexam.ts';
import { table_close, table_open, table_openrv } from '../access/table/table.ts';
import { default_table_access_method, table_beginscan_catalog, table_slot_callbacks, table_slot_create } from '../access/table/tableam.ts';
import { ReadNextMultiXactId } from '../access/transam/multixact.ts';
import { CommandCounterIncrement, CommitTransactionCommand, GetCurrentCommandId, GetCurrentSubTransactionId, MyXactFlags, StartTransactionCommand } from '../access/transam/xact.ts';
import { wal_level } from '../access/transam/xlog.ts';
import { XLogBeginInsert, XLogInsert, XLogRegisterData, XLogSetRecordFlags } from '../access/transam/xloginsert.ts';
import { aclcheck_error, aclcheck_error_type, object_aclcheck, object_ownercheck, pg_attribute_aclcheck, pg_class_aclcheck } from '../catalog/aclchk.ts';
import { GetNewRelFileNumber, HasVersionedAttributes, IsCatalogNamespace, IsCatalogRelation, IsSystemClass, IsSystemRelation, IsToastNamespace } from '../catalog/catalog.ts';
import { CheckTypeDependencyInExpr, CheckTypeDependencyInSingleRelExpr, CheckUsageOnTypesInSingleRelExpr, add_exact_object_address, free_object_addresses, new_object_addresses, object_address_present, performDeletion, performMultipleDeletions } from '../catalog/dependency.ts';
import { AddRelationNewConstraints, AddRelationNotNullConstraints, CheckAttributeType, GetNextAttributeVersion, InsertPgAttributeTuples, RelationClearMissing, RemoveStatistics, SetAttributeVersionInTuple, SetAttributeVersions, StoreAttrMissingVal, StorePartitionBound, StorePartitionKey, heap_create_with_catalog, heap_truncate, heap_truncate_check_FKs, heap_truncate_find_FKs, heap_truncate_one_rel } from '../catalog/heap.ts';
import { BuildIndexInfo, CompareIndexInfo, IndexGetRelation, index_check_primary_key, index_constraint_create, reindex_relation } from '../catalog/index.ts';
import { CatalogTupleDelete, CatalogTupleUpdate } from '../catalog/indexing.ts';
import { CheckSetNamespace, LookupNamespaceNoError, RangeVarGetAndCheckCreationNamespace, RangeVarGetRelidExtended, get_collation_oid, isAnyTempNamespace, makeRangeVarFromNameList } from '../catalog/namespace.ts';
import { RunObjectPostAlterHook, RunObjectPostCreateHook, RunObjectTruncateHook, object_access_hook } from '../catalog/objectaccess.ts';
import { InvalidObjectAddress, getObjectDescription, get_relkind_objtype } from '../catalog/objectaddress.ts';
import { get_partition_parent, get_proposed_default_constraint, has_partition_attrs, index_get_partition, map_partition_varattnos, update_default_partition_oid } from '../catalog/partition.ts';
import { GetAttrDefaultColumnAddress, GetAttrDefaultOid, RemoveAttrDefault, StoreAttrDefault } from '../catalog/pg_attrdef.ts';
import { errdetail_relkind_not_supported } from '../catalog/pg_class.ts';
import { AlterConstraintNamespaces, ChooseConstraintName, ConstraintNameIsUsed, ConstraintSetParentConstraint, CreateConstraintEntry, DeconstructFkConstraintRow, FindFKPeriodOpers, RelationGetNotNullConstraints, RenameConstraintById, extractNotNullColumn, findNotNullConstraint, findNotNullConstraintAttnum, get_domain_constraint_oid, get_relation_constraint_oid, get_relation_idx_constraint_oid } from '../catalog/pg_constraint.ts';
import { changeDependencyFor, deleteDependencyRecordsFor, deleteDependencyRecordsForClass, deleteDependencyRecordsForSpecific, getIdentitySequence, getOwnedSequences, get_index_constraint, recordDependencyOn, sequenceIsOwned } from '../catalog/pg_depend.ts';
import { DeleteInheritsTuple, PartitionHasPendingDetach, StoreSingleInheritance, find_all_inheritors, find_inheritance_children, has_superclass } from '../catalog/pg_inherits.ts';
import { GetRelationExcludedPublications, GetRelationIncludedPublications, RelationHasPublication } from '../catalog/pg_publication.ts';
import { changeDependencyOnOwner, changeDependencyOnTablespace } from '../catalog/pg_shdepend.ts';
import { RenameTypeInternal } from '../catalog/pg_type.ts';
import { RelationCopyStorage, RelationCreateStorage, RelationDropStorage, RelationPreserveStorage, log_smgrcreate } from '../catalog/storage.ts';
import { AlterTableCreateToastTable } from '../catalog/toasting.ts';
import { get_am_name, get_table_am_oid } from './amcmds.ts';
import { CommentObject, GetComment } from './comment.ts';
import { defGetInt32 } from './define.ts';
import { EventTriggerAlterTableEnd, EventTriggerAlterTableRelid, EventTriggerAlterTableStart, EventTriggerCollectAlterTableSubcmd, EventTriggerTableRewrite } from './event_trigger.ts';
import { transformGenericOptions } from './foreigncmds.ts';
import { CheckIndexCompatible, DefineIndex, GetDefaultOpClass, IndexSetParentIndex, ResolveOpClass, WaitForOlderSnapshots } from './indexcmds.ts';
import { check_index_is_clusterable, finish_heap_swap, make_new_heap, mark_index_clustered } from './repack.ts';
import { ResetSequence, SequenceChangePersistence } from './sequence.ts';
import { CreateStatistics, StatisticsGetRelation } from './statscmds.ts';
import { GetDefaultTablespace, get_tablespace_name, get_tablespace_oid } from './tablespace.ts';
import { AfterTriggerBeginQuery, AfterTriggerEndQuery, AfterTriggerPendingOnRel, CreateTrigger, CreateTriggerFiringOn, EnableDisableTrigger, ExecASTruncateTriggers, ExecBSTruncateTriggers, FindTriggerIncompatibleWithInheritance, TriggerSetParentTrigger } from './trigger.ts';
import { AlterDomainAddConstraint, AlterTypeNamespaceInternal, AlterTypeOwnerInternal, checkDomainOwner } from './typecmds.ts';
import { roleSpecsToIds } from './user.ts';
import { ExecCheck, ExecInitExpr, ExecPrepareExpr } from '../executor/execExpr.ts';
import { ExecRelGenVirtualNotNull, InitResultRelInfo } from '../executor/execMain.ts';
import { ExecDropSingleTupleTableSlot, ExecFetchSlotHeapTuple, ExecStoreAllNullTuple, ExecStoreVirtualTuple, MakeSingleTupleTableSlot } from '../executor/execTuples.ts';
import { CreateExecutorState, FreeExecutorState, MakePerTupleExprContext } from '../executor/execUtils.ts';
import { GetFdwRoutineByServerId, GetForeignDataWrapper, GetForeignServer, GetForeignServerIdByRelId } from '../foreign/foreign.ts';
import { bms_add_member, bms_add_range, bms_del_member, bms_is_member, bms_make_singleton, bms_next_member } from '../nodes/bitmapset.ts';
import { copyObjectImpl } from '../nodes/copyfuncs.ts';
import { equal } from '../nodes/equalfuncs.ts';
import { lappend, lappend_int, lappend_oid, lcons, lcons_oid, list_append_unique_oid, list_concat, list_concat_copy, list_copy, list_delete_nth_cell, list_difference_ptr, list_free, list_free_deep, list_make1_impl, list_make2_impl, list_make3_impl, list_member_oid } from '../nodes/list.ts';
import { makeColumnDef, makeNotNullConstraint, makeNullConst, makeRangeVar, makeTypeNameFromNameList, makeVar, make_ands_explicit, make_ands_implicit } from '../nodes/makefuncs.ts';
import { exprCollation, exprType, strip_implicit_coercions } from '../nodes/nodeFuncs.ts';
import { stringToNode } from '../nodes/read.ts';
import { makeString } from '../nodes/value.ts';
import { expression_planner } from '../optimizer/plan/planner.ts';
import { canonicalize_qual } from '../optimizer/prep/prepqual.ts';
import { contain_mutable_functions, contain_volatile_functions, eval_const_expressions } from '../optimizer/util/clauses.ts';
import { predicate_implied_by } from '../optimizer/util/predtest.ts';
import { pull_varattnos } from '../optimizer/util/var.ts';
import { SystemFuncName } from '../parser/gram.ts';
import { can_coerce_type, coerce_to_target_type, find_coercion_pathway } from '../parser/parse_coerce.ts';
import { assign_expr_collations } from '../parser/parse_collate.ts';
import { transformExpr } from '../parser/parse_expr.ts';
import { make_parsestate, parser_errposition } from '../parser/parse_node.ts';
import { addNSItemToQuery, addRangeTableEntryForRelation, attnumAttName, attnumCollationId, attnumTypeId } from '../parser/parse_relation.ts';
import { GetColumnDefCollation, typenameType, typenameTypeId, typenameTypeIdAndMod } from '../parser/parse_type.ts';
import { generateClonedIndexStmt, transformAlterTableStmt, transformIndexStmt, transformPartitionBound, transformStatsStmt } from '../parser/parse_utilcmd.ts';
import { raw_parser } from '../parser/parser.ts';
import { check_default_partition_contents, check_new_partition_bound, get_qual_from_partbound } from '../partitioning/partbounds.ts';
import { RelationGetPartitionDesc, get_default_oid_from_partdesc } from '../partitioning/partdesc.ts';
import { XLogLogicalInfo } from '../replication/logical/logicalctl.ts';
import { EnableDisableRule } from '../rewrite/rewriteDefine.ts';
import { build_column_default, expand_generated_columns_in_expr, get_view_query, view_query_is_auto_updatable } from '../rewrite/rewriteHandler.ts';
import { map_variable_attnos } from '../rewrite/rewriteManip.ts';
import { FlushRelationBuffers } from '../storage/buffer/bufmgr.ts';
import { ConditionalLockRelationOid, LockDatabaseObject, LockRelationOid, UnlockRelationOid, UnlockTuple, WaitForLockersMultiple } from '../storage/lmgr/lmgr.ts';
import { CheckTableForSerializableConflictIn, TransferPredicateLocksToHeapRelation } from '../storage/lmgr/predicate.ts';
import { smgrclose, smgrcreate, smgrexists } from '../storage/smgr/smgr.ts';
import { ProcessUtilityForAlterTable } from '../tcop/utility.ts';
import { pgstat_count_truncate } from '../utils/activity/pgstat_relation.ts';
import { aclnewowner, check_can_set_role, get_rolespec_oid } from '../utils/adt/acl.ts';
import { array_get_element, construct_array } from '../utils/adt/arrayfuncs.ts';
import { format_type_be, format_type_with_typemod } from '../utils/adt/format_type.ts';
import { namestrcpy } from '../utils/adt/name.ts';
import { RI_FKey_check_ins, RI_FKey_trigger_type, RI_Initial_Check, RI_PartitionRemove_Check } from '../utils/adt/ri_triggers.ts';
import { pg_get_constraintdef_command, pg_get_expr, pg_get_indexdef_string, pg_get_statisticsobjdef_string, quote_identifier } from '../utils/adt/ruleutils.ts';
import { TimestampTimestampTzRequiresRewrite } from '../utils/adt/timestamp.ts';
import { text_to_cstring } from '../utils/adt/varlena.ts';
import { AcceptInvalidationMessages, CacheInvalidateRelcache, CacheInvalidateRelcacheByRelid, CacheInvalidateRelcacheByTuple } from '../utils/cache/inval.ts';
import { getBaseType, getBaseTypeAndTypmod, get_attname, get_attnum, get_collation_isdeterministic, get_collation_name, get_constraint_index, get_constraint_name, get_constraint_type, get_index_isclustered, get_index_isreplident, get_namespace_name, get_opfamily_member, get_opfamily_name, get_publication_name, get_rel_name, get_rel_relam, get_rel_relkind, get_rel_tablespace, get_relname_relid, get_typ_typrelid, get_typcollation, get_typstorage, type_is_collatable } from '../utils/cache/lsyscache.ts';
import { RelationGetPartitionQual } from '../utils/cache/partcache.ts';
import { RelationAssumeNewRelfilelocator, RelationGetFKeyList, RelationGetIndexAttrBitmap, RelationGetIndexExpressions, RelationGetIndexList, RelationGetIndexPredicate, RelationGetPrimaryKeyIndex, RelationSetNewRelfilenumber, errtable, errtablecol, errtableconstraint } from '../utils/cache/relcache.ts';
import { ReleaseSysCache, SearchSysCache1, SearchSysCache2, SearchSysCacheAttName, SearchSysCacheAttNum, SearchSysCacheCopy, SearchSysCacheCopyAttName, SearchSysCacheCopyAttNum, SearchSysCacheExists, SearchSysCacheExistsAttName, SearchSysCacheLocked1, SearchSysCacheLockedCopy1, SysCacheGetAttr, SysCacheGetAttrNotNull } from '../utils/cache/syscache.ts';
import { DomainHasConstraints, lookup_rowtype_tupdesc } from '../utils/cache/typcache.ts';
import { errcode, errdetail, errhint, errmsg, errmsg_internal, errmsg_plural } from '../utils/error/elog.ts';
import { DirectFunctionCall2Coll, pg_detoast_datum, pg_detoast_datum_packed } from '../utils/fmgr/fmgr.ts';
import { IsBinaryUpgrade, MyDatabaseId, MyDatabaseTableSpace, allowSystemTableMods } from '../utils/init/globals.ts';
import { GetUserId, InSecurityRestrictedOperation } from '../utils/init/miscinit.ts';
import { RestoreUserContext, SwitchToUntrustedUser } from '../utils/init/usercontext.ts';
import { superuser } from '../utils/misc/superuser.ts';
import { CacheMemoryContext, CurrentMemoryContext, MemoryContextDelete, MemoryContextReset, MemoryContextStrdup, PortalContext, pstrdup } from '../utils/mmgr/mcxt.ts';
import { GetActiveSnapshot, GetLatestSnapshot, GetTransactionSnapshot, PopActiveSnapshot, PushActiveSnapshot, RecentXmin, RegisterSnapshot, UnregisterSnapshot } from '../utils/time/snapmgr.ts';
import { appendStringInfo, initStringInfo } from '../../common/stringinfo.ts';
import { InvalidAttrNumber } from '../../include/access/attnum.ts';
import { COMPARE_EQ, COMPARE_OVERLAP } from '../../include/access/cmptype.ts';
import { SizeOfHeapTruncate, XLH_TRUNCATE_CASCADE, XLH_TRUNCATE_RESTART_SEQS, XLOG_HEAP_TRUNCATE, xl_heap_truncate } from '../../include/access/heapam_xlog.ts';
import { MaxHeapAttributeNumber } from '../../include/access/htup_details.ts';
import { GETSTRUCT, heap_getattr } from '../../include/access/htup_details.inline.ts';
import { RM_HEAP_ID } from '../../include/access/rmgr.ts';
import { ForwardScanDirection } from '../../include/access/sdir.ts';
import { ScanKeyData } from '../../include/access/skey.ts';
import { BTEqualStrategyNumber, InvalidStrategy } from '../../include/access/stratnum.ts';
import { FirstLowInvalidHeapAttributeNumber } from '../../include/access/sysattr.ts';
import { SO_NONE, TABLE_INSERT_SKIP_FSM } from '../../include/access/tableam.ts';
import { table_beginscan, table_endscan, table_finish_bulk_insert, table_relation_copy_data, table_scan_getnextslot, table_tuple_insert } from '../../include/access/tableam.inline.ts';
import { InvalidCompressionMethod } from '../../include/access/toast_compression.ts';
import { ATTNULLABLE_VALID, ConstrCheck } from '../../include/access/tupdesc.ts';
import { TupleDescAttr, TupleDescCompactAttr } from '../../include/access/tupdesc.inline.ts';
import { XACT_FLAGS_ACCESSEDTEMPNAMESPACE } from '../../include/access/xact.ts';
import { WAL_LEVEL_LOGICAL, WAL_LEVEL_REPLICA, XLOG_INCLUDE_ORIGIN } from '../../include/access/xlog.ts';
import { InvalidXLogRecPtr } from '../../include/access/xlogdefs.ts';
import { InvalidSubTransactionId, PG_INT16_MAX, oidvector } from '../../include/c.ts';
import { DEPENDENCY_AUTO, DEPENDENCY_INTERNAL, DEPENDENCY_NORMAL, DEPENDENCY_PARTITION_PRI, DEPENDENCY_PARTITION_SEC, PERFORM_DELETION_CONCURRENTLY, PERFORM_DELETION_INTERNAL, PERFORM_DELETION_QUIETLY } from '../../include/catalog/dependency.ts';
import { CHKATYPE_IS_PARTKEY, CHKATYPE_IS_VIRTUAL, CookedConstraint, RawColumnDefault } from '../../include/catalog/heap.ts';
import { INDEX_CONSTR_CREATE_DEFERRABLE, INDEX_CONSTR_CREATE_INIT_DEFERRED, INDEX_CONSTR_CREATE_MARK_AS_PRIMARY, INDEX_CONSTR_CREATE_REMOVE_OLD_DEPS, INDEX_CONSTR_CREATE_UPDATE_INDEX, REINDEX_REL_PROCESS_TOAST, ReindexParams } from '../../include/catalog/index.ts';
import { RVR_MISSING_OK } from '../../include/catalog/namespace.ts';
import { ObjectAddress } from '../../include/catalog/objectaddress.ts';
import { AccessMethodRelationId, BTREE_AM_OID, HASH_AM_OID } from '../../include/catalog/pg_am_d.ts';
import { AttrDefaultRelationId } from '../../include/catalog/pg_attrdef_d.ts';
import { FormData_pg_attribute, FormExtraData_pg_attribute } from '../../include/catalog/pg_attribute.ts';
import { ATTRIBUTE_GENERATED_STORED, ATTRIBUTE_GENERATED_VIRTUAL, Anum_pg_attribute_attacl, Anum_pg_attribute_attfdwoptions, Anum_pg_attribute_attmissingval, Anum_pg_attribute_attoptions, Anum_pg_attribute_attrelid, Anum_pg_attribute_attstattarget, AttributeRelationId, AttributeRelidNumIndexId } from '../../include/catalog/pg_attribute_d.ts';
import { CastRelationId } from '../../include/catalog/pg_cast_d.ts';
import { FormData_pg_class } from '../../include/catalog/pg_class.ts';
import { Anum_pg_class_relacl, Anum_pg_class_reloftype, Anum_pg_class_reloptions, Anum_pg_class_relowner, Anum_pg_class_relpartbound, Anum_pg_class_reltablespace, RELKIND_COMPOSITE_TYPE, RELKIND_FOREIGN_TABLE, RELKIND_INDEX, RELKIND_MATVIEW, RELKIND_PARTITIONED_INDEX, RELKIND_PARTITIONED_TABLE, RELKIND_RELATION, RELKIND_SEQUENCE, RELKIND_TOASTVALUE, RELKIND_VIEW, RELPERSISTENCE_PERMANENT, RELPERSISTENCE_TEMP, RELPERSISTENCE_UNLOGGED, REPLICA_IDENTITY_DEFAULT, REPLICA_IDENTITY_FULL, REPLICA_IDENTITY_INDEX, REPLICA_IDENTITY_NOTHING, RelationRelationId } from '../../include/catalog/pg_class_d.ts';
import { CollationRelationId, DEFAULT_COLLATION_OID } from '../../include/catalog/pg_collation_d.ts';
import { CONSTRAINT_RELATION, FormData_pg_constraint } from '../../include/catalog/pg_constraint.ts';
import { Anum_pg_constraint_conbin, Anum_pg_constraint_confrelid, Anum_pg_constraint_conname, Anum_pg_constraint_conparentid, Anum_pg_constraint_conpfeqop, Anum_pg_constraint_conrelid, Anum_pg_constraint_contype, Anum_pg_constraint_contypid, CONSTRAINT_CHECK, CONSTRAINT_EXCLUSION, CONSTRAINT_FOREIGN, CONSTRAINT_NOTNULL, CONSTRAINT_PRIMARY, CONSTRAINT_UNIQUE, ConstraintParentIndexId, ConstraintRelationId, ConstraintRelidTypidNameIndexId } from '../../include/catalog/pg_constraint_d.ts';
import { FormData_pg_depend } from '../../include/catalog/pg_depend.ts';
import { Anum_pg_depend_classid, Anum_pg_depend_objid, Anum_pg_depend_objsubid, Anum_pg_depend_refclassid, Anum_pg_depend_refobjid, Anum_pg_depend_refobjsubid, DependDependerIndexId, DependReferenceIndexId, DependRelationId } from '../../include/catalog/pg_depend_d.ts';
import { FormData_pg_foreign_table } from '../../include/catalog/pg_foreign_table.ts';
import { Anum_pg_foreign_table_ftoptions, ForeignTableRelationId } from '../../include/catalog/pg_foreign_table_d.ts';
import { FormData_pg_index } from '../../include/catalog/pg_index.ts';
import { Anum_pg_index_indclass, Anum_pg_index_indexprs, Anum_pg_index_indpred, Anum_pg_index_indrelid, IndexIndrelidIndexId, IndexRelationId } from '../../include/catalog/pg_index_d.ts';
import { FormData_pg_inherits } from '../../include/catalog/pg_inherits.ts';
import { Anum_pg_inherits_inhparent, Anum_pg_inherits_inhrelid, InheritsParentIndexId, InheritsRelationId, InheritsRelidSeqnoIndexId } from '../../include/catalog/pg_inherits_d.ts';
import { LargeObjectRelationId } from '../../include/catalog/pg_largeobject_d.ts';
import { LargeObjectMetadataRelationId } from '../../include/catalog/pg_largeobject_metadata_d.ts';
import { NamespaceRelationId } from '../../include/catalog/pg_namespace_d.ts';
import { FormData_pg_opclass } from '../../include/catalog/pg_opclass.ts';
import { OperatorRelationId } from '../../include/catalog/pg_operator_d.ts';
import { FormData_pg_partitioned_table } from '../../include/catalog/pg_partitioned_table.ts';
import { Anum_pg_partitioned_table_partexprs, PartitionedRelationId } from '../../include/catalog/pg_partitioned_table_d.ts';
import { PolicyRelationId } from '../../include/catalog/pg_policy_d.ts';
import { Anum_pg_proc_proargdefaults, Anum_pg_proc_prosqlbody, ProcedureRelationId } from '../../include/catalog/pg_proc_d.ts';
import { PublicationRelRelationId } from '../../include/catalog/pg_publication_rel_d.ts';
import { RewriteRelationId } from '../../include/catalog/pg_rewrite_d.ts';
import { FormData_pg_statistic_ext } from '../../include/catalog/pg_statistic_ext.ts';
import { Anum_pg_statistic_ext_stxexprs, StatisticExtRelationId } from '../../include/catalog/pg_statistic_ext_d.ts';
import { GLOBALTABLESPACE_OID, TableSpaceRelationId } from '../../include/catalog/pg_tablespace_d.ts';
import { FormData_pg_trigger } from '../../include/catalog/pg_trigger.ts';
import { Anum_pg_trigger_tgargs, Anum_pg_trigger_tgconstraint, Anum_pg_trigger_tgqual, Anum_pg_trigger_tgrelid, TRIGGER_TYPE_AFTER, TRIGGER_TYPE_DELETE, TRIGGER_TYPE_EVENT_MASK, TRIGGER_TYPE_INSERT, TRIGGER_TYPE_TIMING_MASK, TRIGGER_TYPE_UPDATE, TriggerConstraintIndexId, TriggerRelationId, TriggerRelidNameIndexId } from '../../include/catalog/pg_trigger_d.ts';
import { FormData_pg_type } from '../../include/catalog/pg_type.ts';
import { Anum_pg_type_typdefaultbin, OIDOID, TYPSTORAGE_EXTENDED, TYPSTORAGE_EXTERNAL, TYPSTORAGE_MAIN, TYPSTORAGE_PLAIN, TYPTYPE_COMPOSITE, TypeRelationId } from '../../include/catalog/pg_type_d.ts';
import { ATTNAME, CLAOID, CONSTROID, FOREIGNTABLEREL, INDEXRELID, PARTRELID, PROCOID, RELOID, STATEXTOID, TYPEOID } from '../../include/catalog/syscache_ids.ts';
import { AT_REWRITE_ACCESS_METHOD, AT_REWRITE_ALTER_PERSISTENCE, AT_REWRITE_COLUMN_REWRITE, AT_REWRITE_DEFAULT_VAL } from '../../include/commands/event_trigger.ts';
import { RI_TRIGGER_FK, RI_TRIGGER_PK, TRIGGER_DISABLED, TRIGGER_EVENT_INSERT, TRIGGER_EVENT_ROW, TRIGGER_FIRES_ALWAYS, TRIGGER_FIRES_ON_ORIGIN, TRIGGER_FIRES_ON_REPLICA, TriggerData } from '../../include/commands/trigger.ts';
import { MAX_STATISTICS_TARGET } from '../../include/commands/vacuum.ts';
import { INIT_FORKNUM, MAIN_FORKNUM, MAX_FORKNUM } from '../../include/common/relpath.ts';
import { ExecEvalExpr } from '../../include/executor/executor.inline.ts';
import { ExecClearTuple, slot_attisnull, slot_getallattrs } from '../../include/executor/tuptable.inline.ts';
import { FunctionCallInfoBaseData } from '../../include/fmgr.ts';
import { StringInfoData } from '../../include/lib/stringinfo.ts';
import { ResultRelInfo } from '../../include/nodes/execnodes.ts';
import { Node, T_AlterDomainStmt, T_AlterObjectSchemaStmt, T_AlterTableCmd, T_AlterTableStmt, T_CoerceToDomain, T_CollateExpr, T_CommentStmt, T_Const, T_Constraint, T_CreateStatsStmt, T_CreateTrigStmt, T_FuncExpr, T_IndexStmt, T_List, T_NextValueExpr, T_NullTest, T_OidList, T_PartitionSpec, T_RelabelType, T_RenameStmt, T_ReplicaIdentityStmt, T_ResultRelInfo, T_TriggerData, T_Var } from '../../include/nodes/nodes.ts';
import { ACL_CREATE, ACL_MAINTAIN, ACL_REFERENCES, ACL_TRUNCATE, ACL_USAGE, AD_AddConstraint, AT_AddColumn, AT_AddColumnToView, AT_AddConstraint, AT_AddIdentity, AT_AddIndex, AT_AddIndexConstraint, AT_AddInherit, AT_AddOf, AT_AlterColumnGenericOptions, AT_AlterColumnType, AT_AlterConstraint, AT_AttachPartition, AT_ChangeOwner, AT_ClusterOn, AT_ColumnDefault, AT_CookedColumnDefault, AT_DetachPartition, AT_DetachPartitionFinalize, AT_DisableRowSecurity, AT_DisableRule, AT_DisableTrig, AT_DisableTrigAll, AT_DisableTrigUser, AT_DropCluster, AT_DropColumn, AT_DropConstraint, AT_DropExpression, AT_DropIdentity, AT_DropInherit, AT_DropNotNull, AT_DropOf, AT_DropOids, AT_EnableAlwaysRule, AT_EnableAlwaysTrig, AT_EnableReplicaRule, AT_EnableReplicaTrig, AT_EnableRowSecurity, AT_EnableRule, AT_EnableTrig, AT_EnableTrigAll, AT_EnableTrigUser, AT_ForceRowSecurity, AT_GenericOptions, AT_NoForceRowSecurity, AT_ReAddComment, AT_ReAddConstraint, AT_ReAddDomainConstraint, AT_ReAddIndex, AT_ReAddStatistics, AT_ReplaceRelOptions, AT_ReplicaIdentity, AT_ResetOptions, AT_ResetRelOptions, AT_SetAccessMethod, AT_SetCompression, AT_SetExpression, AT_SetIdentity, AT_SetLogged, AT_SetNotNull, AT_SetOptions, AT_SetRelOptions, AT_SetStatistics, AT_SetStorage, AT_SetTableSpace, AT_SetUnLogged, AT_ValidateConstraint, AlterTableCmd, AlterTableStmt, CONSTR_CHECK, CONSTR_DEFAULT, CONSTR_EXCLUSION, CONSTR_FOREIGN, CONSTR_NOTNULL, CONSTR_PRIMARY, CONSTR_UNIQUE, CommentStmt, Constraint, CreateTrigStmt, DROP_CASCADE, DROP_RESTRICT, FKCONSTR_ACTION_CASCADE, FKCONSTR_ACTION_NOACTION, FKCONSTR_ACTION_RESTRICT, FKCONSTR_ACTION_SETDEFAULT, FKCONSTR_ACTION_SETNULL, OBJECT_DOMCONSTRAINT, OBJECT_FOREIGN_TABLE, OBJECT_INDEX, OBJECT_MATVIEW, OBJECT_SCHEMA, OBJECT_SEQUENCE, OBJECT_TABCONSTRAINT, OBJECT_TABLE, OBJECT_TABLESPACE, OBJECT_TYPE, OBJECT_VIEW, PARTITION_STRATEGY_HASH, PARTITION_STRATEGY_LIST, PartitionSpec, ReplicaIdentityStmt } from '../../include/nodes/parsenodes.ts';
import { ListCell } from '../../include/nodes/pg_list.ts';
import { for_each_from_setup, list_head, list_length, list_make_oid_cell, list_make_ptr_cell, list_nth, list_nth_cell, lnext } from '../../include/nodes/pg_list.inline.ts';
import { COERCE_IMPLICIT_CAST, COERCION_ASSIGNMENT, COERCION_IMPLICIT, IS_NOT_NULL, NextValueExpr, NullTest, ONCOMMIT_DELETE_ROWS, ONCOMMIT_DROP, ONCOMMIT_NOOP, ONCOMMIT_PRESERVE_ROWS, PRS2_NEW_VARNO, PRS2_OLD_VARNO } from '../../include/nodes/primnodes.ts';
import { COERCION_PATH_NONE, COERCION_PATH_RELABELTYPE } from '../../include/parser/parse_coerce.ts';
import { EXPR_KIND_PARTITION_EXPRESSION } from '../../include/parser/parse_node.ts';
import { RAW_PARSE_DEFAULT } from '../../include/parser/parser.ts';
import { INDEX_MAX_KEYS, NAMEDATALEN, PARTITION_MAX_KEYS } from '../../include/pg_config_manual.ts';
import { NullableDatum } from '../../include/postgres.ts';
import { InvalidOid } from '../../include/postgres_ext.ts';
import { RULE_DISABLED, RULE_FIRES_ALWAYS, RULE_FIRES_ON_ORIGIN, RULE_FIRES_ON_REPLICA } from '../../include/rewrite/rewriteDefine.ts';
import { ItemPointerData } from '../../include/storage/itemptr.ts';
import { AccessExclusiveLock, AccessShareLock, InplaceUpdateTupleLock, NoLock, RowExclusiveLock, RowShareLock, ShareLock, ShareRowExclusiveLock, ShareUpdateExclusiveLock } from '../../include/storage/lockdefs.ts';
import { LOCKTAG, LOCKTAG_RELATION } from '../../include/storage/locktag.ts';
import { RelFileLocator } from '../../include/storage/relfilelocator.ts';
import { ACLCHECK_NOT_OWNER, ACLCHECK_OK } from '../../include/utils/acl.ts';
import { ArrayType } from '../../include/utils/array.ts';
import { ERRCODE_UNDEFINED_OBJECT, ERRCODE_UNDEFINED_TABLE } from '../../include/utils/errcodes.ts';
import { F_CHAREQ, F_INT4EQ, F_NAMEEQ, F_OIDEQ, F_RI_FKEY_CHECK_INS, F_RI_FKEY_CHECK_UPD, F_RI_FKEY_NOACTION_DEL, F_RI_FKEY_NOACTION_UPD, F_TIMESTAMPTZ_TIMESTAMP, F_TIMESTAMP_TIMESTAMPTZ } from '../../include/utils/fmgroids.ts';
import { HASHCTL, HASH_BLOBS, HASH_CONTEXT, HASH_ELEM, HASH_ENTER, HASH_FIND, HASH_SEQ_STATUS } from '../../include/utils/hsearch.ts';
import { MemoryContextSwitchTo } from '../../include/utils/palloc.inline.ts';
import { StdRdOptions } from '../../include/utils/rel.ts';
import { RelationGetSmgr } from '../../include/utils/rel.inline.ts';
import { INDEX_ATTR_BITMAP_IDENTITY_KEY, INDEX_ATTR_BITMAP_KEY, INDEX_ATTR_BITMAP_PRIMARY_KEY } from '../../include/utils/relcache.ts';
import { Trigger } from '../../include/utils/reltrigger.ts';
import { UserContext } from '../../include/utils/usercontext.ts';
import { pg_strcasecmp } from '../../port/pgstrcasecmp.ts';
import { $, Arr, Datum, Layout, Mem, Ptr, Struct, alignDown, allocArray, allocObjs, arrAt, assignAs, cloneAs, copyAs, elemAt, fillAs, firstOf, intPtr, makeNode, memOf, newArray, newBytes, numbers, offOf, padArray, ptrTo, readI32, scalarBox, setArr, setPlain, struct, structArray, subArr, toInt16, toInt8, typed, zeroArr } from '../../runtime/c.ts';
import { CStringGetDatum, CharGetDatum, DatumGetPointer, Int16GetDatum, Int32GetDatum, NameGetDatum, ObjectIdGetDatum, VARDATA_ANY, callInfo } from '../../runtime/datum.ts';
import { elog, ereport, finallyError, tryStart } from '../../runtime/error.ts';
import { hash_create, hash_destroy, hash_search, hash_seq_init, hash_seq_search } from '../../runtime/hash.ts';
import { strcmp, strlcpy, strlen, strncmp } from '../../runtime/libc.ts';
import { AllocSetContextCreateInternal, pfree } from '../../runtime/memory.ts';
import { pg_snprintf } from '../../runtime/printf.ts';
import { CHECK_FOR_INTERRUPTS } from '../../runtime/process.ts';
import { check_stack_depth } from '../../runtime/sys.ts';
import type { ObjectAddresses } from '../catalog/dependency.ts';
import type { AttrMap } from '../../include/access/attmap.ts';
import type { AttrNumber } from '../../include/access/attnum.ts';
import type { CompareType } from '../../include/access/cmptype.ts';
import type { BulkInsertStateData } from '../../include/access/hio.ts';
import type { HeapTupleData } from '../../include/access/htup.ts';
import type { SysScanDescData, TableScanDescData } from '../../include/access/relscan.ts';
import type { CompactAttribute, TupleConstr, TupleDescData } from '../../include/access/tupdesc.ts';
import type { XLogRecPtr } from '../../include/access/xlogdefs.ts';
import type { CommandId, SubTransactionId } from '../../include/c.ts';
import type { DependencyType } from '../../include/catalog/dependency.ts';
import type { SysCacheIdentifier } from '../../include/catalog/syscache_ids.ts';
import type { ForkNumber, RelFileNumber } from '../../include/common/relpath.ts';
import type { TupleTableSlot } from '../../include/executor/tuptable.ts';
import type { FdwRoutine } from '../../include/foreign/fdwapi.ts';
import type { ForeignDataWrapper, ForeignServer } from '../../include/foreign/foreign.ts';
import type { Bitmapset } from '../../include/nodes/bitmapset.ts';
import type { EState, ExprContext, ExprState, IndexInfo } from '../../include/nodes/execnodes.ts';
import type { MemoryContextData } from '../../include/nodes/memnodes.ts';
import type { ATAlterConstraint, AlterDomainStmt, AlterObjectSchemaStmt, AlterTableMoveAllStmt, AlterTableType, ColumnDef, ConstrType, CreateStatsStmt, CreateStmt, DefElem, DropBehavior, DropStmt, IndexStmt, ObjectType, PartitionBoundSpec, PartitionCmd, PartitionElem, PartitionStrategy, Query, RawStmt, RenameStmt, TruncateStmt, TypeName } from '../../include/nodes/parsenodes.ts';
import type { ForBothState, ForEachState, ForThreeState, List } from '../../include/nodes/pg_list.ts';
import type { CoerceToDomain, CollateExpr, Expr, FuncExpr, OnCommitAction, RangeVar, RelabelType, Var } from '../../include/nodes/primnodes.ts';
import type { Integer, String } from '../../include/nodes/value.ts';
import type { CoercionPathType } from '../../include/parser/parse_coerce.ts';
import type { ParseNamespaceItem, ParseState } from '../../include/parser/parse_node.ts';
import type { PartitionDescData } from '../../include/partitioning/partdesc.ts';
import type { Oid } from '../../include/postgres_ext.ts';
import type { LOCKMODE } from '../../include/storage/lockdefs.ts';
import type { SMgrRelationData } from '../../include/storage/smgr.ts';
import type { AlterTableUtilityContext } from '../../include/tcop/utility.ts';
import type { AclResult } from '../../include/utils/acl.ts';
import type { ForeignKeyCacheInfo, RelationData } from '../../include/utils/rel.ts';
import type { SnapshotData } from '../../include/utils/snapshot.ts';
import type { HTAB } from '../../runtime/hash.ts';

export const ATT_TABLE = 1;
export const ATT_PARTITIONED_TABLE = 256;
export const ATT_COMPOSITE_TYPE = 16;
export const ATT_FOREIGN_TABLE = 32;
export const ATT_VIEW = 2;
export const ATT_MATVIEW = 4;
export const ATT_INDEX = 8;
export const ATT_PARTITIONED_INDEX = 64;
export const ATT_SEQUENCE = 128;
export const AT_NUM_PASSES = 12;
export const AT_PASS_UNSET: number = -1;
export const AT_PASS_DROP: number = 0;
export const AT_PASS_ALTER_TYPE: number = 1;
export const AT_PASS_ADD_COL: number = 2;
export const AT_PASS_SET_EXPRESSION: number = 3;
export const AT_PASS_OLD_INDEX: number = 4;
export const AT_PASS_OLD_CONSTR: number = 5;
export const AT_PASS_ADD_CONSTR: number = 6;
export const AT_PASS_COL_ATTRS: number = 7;
export const AT_PASS_ADD_INDEXCONSTR: number = 8;
export const AT_PASS_ADD_INDEX: number = 9;
export const AT_PASS_ADD_OTHERCONSTR: number = 10;
export const AT_PASS_MISC: number = 11;

/** Partial or complete FK creation in addFkConstraint() */

export const addFkReferencedSide: number = 0;
export const addFkReferencingSide: number = 1;
export const addFkBothSides: number = 2;

export type AlterTablePass = number;

export type addFkConstraintSides = number;

/** ON COMMIT action list */
export class OnCommitItem extends Struct {
  /** relid of relation */
  relid: Oid = 0;
  /** what to do at end of xact */
  oncommit: OnCommitAction = 0;
  creating_subid: SubTransactionId = 0;
  deleting_subid: SubTransactionId = 0;
  $copy(s: any): void { this.relid = s.relid; this.oncommit = s.oncommit; this.creating_subid = s.creating_subid; this.deleting_subid = s.deleting_subid; }
  $clear(): void { this.relid = 0; this.oncommit = 0; this.creating_subid = 0; this.deleting_subid = 0; }
  static at(p: OnCommitItem, i: number): OnCommitItem { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["relid", 0, "u32", 0], ["oncommit", 4, "e32", 0], ["creating_subid", 8, "u32", 0], ["deleting_subid", 12, "u32", 0]];
}

export class AlteredTableInfo extends Struct {
  /** Relation to work on */
  relid: Oid = 0;
  /** Its relkind */
  relkind: number = 0;
  /** Pre-modification tuple descriptor */
  oldDesc: TupleDescData = null;
  rel: RelationData = null;
  /** Lists of AlterTableCmd */
  subcmds: Arr<List> = newArray(12, null);
  /** List of NewConstraint */
  constraints: List = null;
  /** List of NewColumnValue */
  newvals: List = null;
  /** List of utility command parsetrees */
  afterStmts: List = null;
  /** T if we should recheck NOT NULL */
  verify_new_notnull: boolean = false;
  /** Reason for forced rewrite, if any */
  rewrite: number = 0;
  /** T if SET ACCESS METHOD is used */
  chgAccessMethod: boolean = false;
  newAccessMethod: Oid = 0;
  /** new tablespace; 0 means no change */
  newTableSpace: Oid = 0;
  /** T if SET LOGGED/UNLOGGED is used */
  chgPersistence: boolean = false;
  /** if above is true */
  newrelpersistence: number = 0;
  /** for attach partition validation */
  partition_constraint: Expr = null;
  validate_default: boolean = false;
  /** OIDs of constraints to rebuild */
  changedConstraintOids: List = null;
  /** string definitions of same */
  changedConstraintDefs: List = null;
  /** OIDs of indexes to rebuild */
  changedIndexOids: List = null;
  /** string definitions of same */
  changedIndexDefs: List = null;
  /** index to reset as REPLICA IDENTITY */
  replicaIdentityIndex: Ptr = null;
  /** index to use for CLUSTER */
  clusterOnIndex: Ptr = null;
  /** OIDs of statistics to rebuild */
  changedStatisticsOids: List = null;
  /** string definitions of same */
  changedStatisticsDefs: List = null;
  /** owners of same */
  changedStatisticsOwners: List = null;
  $copy(s: any): void { this.relid = s.relid; this.relkind = s.relkind; this.oldDesc = s.oldDesc; this.rel = s.rel; setArr(this.subcmds, s.subcmds, 12); this.constraints = s.constraints; this.newvals = s.newvals; this.afterStmts = s.afterStmts; this.verify_new_notnull = s.verify_new_notnull; this.rewrite = s.rewrite; this.chgAccessMethod = s.chgAccessMethod; this.newAccessMethod = s.newAccessMethod; this.newTableSpace = s.newTableSpace; this.chgPersistence = s.chgPersistence; this.newrelpersistence = s.newrelpersistence; this.partition_constraint = s.partition_constraint; this.validate_default = s.validate_default; this.changedConstraintOids = s.changedConstraintOids; this.changedConstraintDefs = s.changedConstraintDefs; this.changedIndexOids = s.changedIndexOids; this.changedIndexDefs = s.changedIndexDefs; this.replicaIdentityIndex = s.replicaIdentityIndex; this.clusterOnIndex = s.clusterOnIndex; this.changedStatisticsOids = s.changedStatisticsOids; this.changedStatisticsDefs = s.changedStatisticsDefs; this.changedStatisticsOwners = s.changedStatisticsOwners; }
  $clear(): void { this.relid = 0; this.relkind = 0; this.oldDesc = null; this.rel = null; zeroArr(this.subcmds, "ptr", 12, null); this.constraints = null; this.newvals = null; this.afterStmts = null; this.verify_new_notnull = false; this.rewrite = 0; this.chgAccessMethod = false; this.newAccessMethod = 0; this.newTableSpace = 0; this.chgPersistence = false; this.newrelpersistence = 0; this.partition_constraint = null; this.validate_default = false; this.changedConstraintOids = null; this.changedConstraintDefs = null; this.changedIndexOids = null; this.changedIndexDefs = null; this.replicaIdentityIndex = null; this.clusterOnIndex = null; this.changedStatisticsOids = null; this.changedStatisticsDefs = null; this.changedStatisticsOwners = null; }
  static at(p: AlteredTableInfo, i: number): AlteredTableInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 256;
  static $layout: Layout = [["relid", 0, "u32", 0], ["relkind", 4, "i8", 0], ["oldDesc", 8, "ptr", 0], ["rel", 16, "ptr", 0], ["subcmds", 24, "ptr[]", 12], ["constraints", 120, "ptr", 0], ["newvals", 128, "ptr", 0], ["afterStmts", 136, "ptr", 0], ["verify_new_notnull", 144, "bool", 0], ["rewrite", 148, "i32", 0], ["chgAccessMethod", 152, "bool", 0], ["newAccessMethod", 156, "u32", 0], ["newTableSpace", 160, "u32", 0], ["chgPersistence", 164, "bool", 0], ["newrelpersistence", 165, "i8", 0], ["partition_constraint", 168, "ptr", 0], ["validate_default", 176, "bool", 0], ["changedConstraintOids", 184, "ptr", 0], ["changedConstraintDefs", 192, "ptr", 0], ["changedIndexOids", 200, "ptr", 0], ["changedIndexDefs", 208, "ptr", 0], ["replicaIdentityIndex", 216, "ptr", 0], ["clusterOnIndex", 224, "ptr", 0], ["changedStatisticsOids", 232, "ptr", 0], ["changedStatisticsDefs", 240, "ptr", 0], ["changedStatisticsOwners", 248, "ptr", 0]];
}

/** Note: new not-null constraints are handled elsewhere */
export class NewConstraint extends Struct {
  /** Constraint name, or NULL if none */
  name: Ptr = null;
  /** CHECK or FOREIGN */
  contype: ConstrType = 0;
  /** PK rel, if FOREIGN */
  refrelid: Oid = 0;
  /** OID of PK's index, if FOREIGN */
  refindid: Oid = 0;
  /** Whether the new FOREIGN KEY uses PERIOD */
  conwithperiod: boolean = false;
  /** OID of pg_constraint entry, if FOREIGN */
  conid: Oid = 0;
  /** Check expr or CONSTR_FOREIGN Constraint */
  qual: Node = null;
  /** Execution state for CHECK expr */
  qualstate: ExprState = null;
  $copy(s: any): void { this.name = s.name; this.contype = s.contype; this.refrelid = s.refrelid; this.refindid = s.refindid; this.conwithperiod = s.conwithperiod; this.conid = s.conid; this.qual = s.qual; this.qualstate = s.qualstate; }
  $clear(): void { this.name = null; this.contype = 0; this.refrelid = 0; this.refindid = 0; this.conwithperiod = false; this.conid = 0; this.qual = null; this.qualstate = null; }
  static at(p: NewConstraint, i: number): NewConstraint { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 48;
  static $layout: Layout = [["name", 0, "ptr", 0], ["contype", 8, "e32", 0], ["refrelid", 12, "u32", 0], ["refindid", 16, "u32", 0], ["conwithperiod", 20, "bool", 0], ["conid", 24, "u32", 0], ["qual", 32, "ptr", 0], ["qualstate", 40, "ptr", 0]];
}

/**
 * Struct describing one new column value that needs to be computed during
 * Phase 3 copy (this could be either a new column with a non-null default, or
 * a column that we're changing the type of).  Columns without such an entry
 * are just copied from the old table during ATRewriteTable.  Note that the
 * expr is an expression over *old* table values, except when is_generated
 * is true; then it is an expression over columns of the *new* tuple.
 */
export class NewColumnValue extends Struct {
  /** which column */
  attnum: AttrNumber = 0;
  /** expression to compute */
  expr: Expr = null;
  /** execution state */
  exprstate: ExprState = null;
  /** is it a GENERATED expression? */
  is_generated: boolean = false;
  $copy(s: any): void { this.attnum = s.attnum; this.expr = s.expr; this.exprstate = s.exprstate; this.is_generated = s.is_generated; }
  $clear(): void { this.attnum = 0; this.expr = null; this.exprstate = null; this.is_generated = false; }
  static at(p: NewColumnValue, i: number): NewColumnValue { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 32;
  static $layout: Layout = [["attnum", 0, "i16", 0], ["expr", 8, "ptr", 0], ["exprstate", 16, "ptr", 0], ["is_generated", 24, "bool", 0]];
}

/** Error-reporting support for RemoveRelations */
export class dropmsgstrings extends Struct {
  kind: number = 0;
  nonexistent_code: number = 0;
  nonexistent_msg: Ptr = null;
  skipping_msg: Ptr = null;
  nota_msg: Ptr = null;
  drophint_msg: Ptr = null;
  $copy(s: any): void { this.kind = s.kind; this.nonexistent_code = s.nonexistent_code; this.nonexistent_msg = s.nonexistent_msg; this.skipping_msg = s.skipping_msg; this.nota_msg = s.nota_msg; this.drophint_msg = s.drophint_msg; }
  $clear(): void { this.kind = 0; this.nonexistent_code = 0; this.nonexistent_msg = null; this.skipping_msg = null; this.nota_msg = null; this.drophint_msg = null; }
  static at(p: dropmsgstrings, i: number): dropmsgstrings { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 40;
  static $layout: Layout = [["kind", 0, "i8", 0], ["nonexistent_code", 4, "i32", 0], ["nonexistent_msg", 8, "ptr", 0], ["skipping_msg", 16, "ptr", 0], ["nota_msg", 24, "ptr", 0], ["drophint_msg", 32, "ptr", 0]];
}

/** communication between RemoveRelations and RangeVarCallbackForDropRelation */
export class DropRelationCallbackState extends Struct {
  expected_relkind: number = 0;
  heap_lockmode: LOCKMODE = 0;
  heapOid: Oid = 0;
  partParentOid: Oid = 0;
  actual_relkind: number = 0;
  actual_relpersistence: number = 0;
  $copy(s: any): void { this.expected_relkind = s.expected_relkind; this.heap_lockmode = s.heap_lockmode; this.heapOid = s.heapOid; this.partParentOid = s.partParentOid; this.actual_relkind = s.actual_relkind; this.actual_relpersistence = s.actual_relpersistence; }
  $clear(): void { this.expected_relkind = 0; this.heap_lockmode = 0; this.heapOid = 0; this.partParentOid = 0; this.actual_relkind = 0; this.actual_relpersistence = 0; }
  static at(p: DropRelationCallbackState, i: number): DropRelationCallbackState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 20;
  static $layout: Layout = [["expected_relkind", 0, "i8", 0], ["heap_lockmode", 4, "i32", 0], ["heapOid", 8, "u32", 0], ["partParentOid", 12, "u32", 0], ["actual_relkind", 16, "i8", 0], ["actual_relpersistence", 17, "i8", 0]];
}

/**
 * ForeignTruncateInfo
 *
 * Information related to truncation of foreign tables.  This is used for
 * the elements in a hash table. It uses the server OID as lookup key,
 * and includes a per-server list of all foreign tables involved in the
 * truncation.
 */
export class ForeignTruncateInfo extends Struct {
  serverid: Oid = 0;
  rels: List = null;
  $copy(s: any): void { this.serverid = s.serverid; this.rels = s.rels; }
  $clear(): void { this.serverid = 0; this.rels = null; }
  static at(p: ForeignTruncateInfo, i: number): ForeignTruncateInfo { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 16;
  static $layout: Layout = [["serverid", 0, "u32", 0], ["rels", 8, "ptr", 0]];
}

/**
 * Before acquiring lock on an index, acquire the same lock on the owning
 * table.
 */
export class AttachIndexCallbackState extends Struct {
  partitionOid: Oid = 0;
  parentTblOid: Oid = 0;
  lockedParentTbl: boolean = false;
  $copy(s: any): void { this.partitionOid = s.partitionOid; this.parentTblOid = s.parentTblOid; this.lockedParentTbl = s.lockedParentTbl; }
  $clear(): void { this.partitionOid = 0; this.parentTblOid = 0; this.lockedParentTbl = false; }
  static at(p: AttachIndexCallbackState, i: number): AttachIndexCallbackState { const a = p.$arr; if (a !== undefined) { const x = a[p.$idx + i]; if (x !== undefined) return x as any; } return elemAt(p, i); }
  static $size = 12;
  static $layout: Layout = [["partitionOid", 0, "u32", 0], ["parentTblOid", 4, "u32", 0], ["lockedParentTbl", 8, "bool", 0]];
}

/** For error reports. */
const $c = 'tablecmds.c';

// ON COMMIT action list
// relid of relation
// what to do at end of xact
// If this entry was created during the current transaction,
// creating_subid is the ID of the creating subxact; if created in a prior
// transaction, creating_subid is zero.  If deleted during the current
// transaction, deleting_subid is the ID of the deleting subxact; if no
// deletion request is pending, deleting_subid is zero.
export let on_commits: List = null;
export function set_on_commits(v: List): List { return (on_commits = v); }

// State information for ALTER TABLE
//
// The pending-work queue for an ALTER TABLE is a List of AlteredTableInfo
// structs, one for each table modified by the operation (the named table
// plus any child tables that are affected).  We save lists of subcommands
// to apply to this table (possibly modified by parse transformation steps);
// these lists will be executed in Phase 2.  If a Phase 3 step is needed,
// necessary information is stored in the constraints and newvals lists.
//
// Phase 2 is divided into multiple passes; subcommands are executed in
// a pass determined by subcommand type.
// UNSET will cause ERROR
// DROP (all flavors)
// ALTER COLUMN TYPE
// ADD COLUMN
// ALTER SET EXPRESSION
// re-add existing indexes
// re-add existing constraints
// We could support a RENAME COLUMN pass here, but not currently used
// ADD constraints (initial examination)
// set column attributes, eg NOT NULL
// ADD index-based constraints
// ADD indexes
// ADD other constraints, defaults
// other stuff
// Information saved before any work commences:
// Relation to work on
// Its relkind
// Pre-modification tuple descriptor
// Transiently set during Phase 2, normally set to NULL.
//
// ATRewriteCatalogs sets this when it starts, and closes when ATExecCmd
// returns control.  This can be exploited by ATExecCmd subroutines to
// close/reopen across transaction boundaries.
// Information saved by Phase 1 for Phase 2:
// Lists of AlterTableCmd
// Information saved by Phases 1/2 for Phase 3:
// List of NewConstraint
// List of NewColumnValue
// List of utility command parsetrees
// T if we should recheck NOT NULL
// Reason for forced rewrite, if any
// T if SET ACCESS METHOD is used
// new access method; 0 means no change,
// if above is true
// new tablespace; 0 means no change
// T if SET LOGGED/UNLOGGED is used
// if above is true
// for attach partition validation
// true, if validating default due to some other attach/detach
// Objects to rebuild after ALTER TYPE or SET EXPRESSION operations
// OIDs of constraints to rebuild
// string definitions of same
// OIDs of indexes to rebuild
// string definitions of same
// index to reset as REPLICA IDENTITY
// index to use for CLUSTER
// OIDs of statistics to rebuild
// string definitions of same
// owners of same
// Struct describing one new constraint to check in Phase 3 scan
// Note: new not-null constraints are handled elsewhere
// Constraint name, or NULL if none
// CHECK or FOREIGN
// PK rel, if FOREIGN
// OID of PK's index, if FOREIGN
// Whether the new FOREIGN KEY uses PERIOD
// OID of pg_constraint entry, if FOREIGN
// Check expr or CONSTR_FOREIGN Constraint
// Execution state for CHECK expr
// Struct describing one new column value that needs to be computed during
// Phase 3 copy (this could be either a new column with a non-null default, or
// a column that we're changing the type of).  Columns without such an entry
// are just copied from the old table during ATRewriteTable.  Note that the
// expr is an expression over *old* table values, except when is_generated
// is true; then it is an expression over columns of the *new* tuple.
// which column
// expression to compute
// execution state
// is it a GENERATED expression?
// Error-reporting support for RemoveRelations
export const dropmsgstringarray: dropmsgstrings[] = structArray(dropmsgstrings, 10, [{ kind: RELKIND_RELATION, nonexistent_code: ERRCODE_UNDEFINED_TABLE, nonexistent_msg: $("table \"%s\" does not exist"), skipping_msg: $("table \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a table"), drophint_msg: $("Use DROP TABLE to remove a table.") }, { kind: RELKIND_SEQUENCE, nonexistent_code: ERRCODE_UNDEFINED_TABLE, nonexistent_msg: $("sequence \"%s\" does not exist"), skipping_msg: $("sequence \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a sequence"), drophint_msg: $("Use DROP SEQUENCE to remove a sequence.") }, { kind: RELKIND_VIEW, nonexistent_code: ERRCODE_UNDEFINED_TABLE, nonexistent_msg: $("view \"%s\" does not exist"), skipping_msg: $("view \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a view"), drophint_msg: $("Use DROP VIEW to remove a view.") }, { kind: RELKIND_MATVIEW, nonexistent_code: ERRCODE_UNDEFINED_TABLE, nonexistent_msg: $("materialized view \"%s\" does not exist"), skipping_msg: $("materialized view \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a materialized view"), drophint_msg: $("Use DROP MATERIALIZED VIEW to remove a materialized view.") }, { kind: RELKIND_INDEX, nonexistent_code: ERRCODE_UNDEFINED_OBJECT, nonexistent_msg: $("index \"%s\" does not exist"), skipping_msg: $("index \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not an index"), drophint_msg: $("Use DROP INDEX to remove an index.") }, { kind: RELKIND_COMPOSITE_TYPE, nonexistent_code: ERRCODE_UNDEFINED_OBJECT, nonexistent_msg: $("type \"%s\" does not exist"), skipping_msg: $("type \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a type"), drophint_msg: $("Use DROP TYPE to remove a type.") }, { kind: RELKIND_FOREIGN_TABLE, nonexistent_code: ERRCODE_UNDEFINED_OBJECT, nonexistent_msg: $("foreign table \"%s\" does not exist"), skipping_msg: $("foreign table \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a foreign table"), drophint_msg: $("Use DROP FOREIGN TABLE to remove a foreign table.") }, { kind: RELKIND_PARTITIONED_TABLE, nonexistent_code: ERRCODE_UNDEFINED_TABLE, nonexistent_msg: $("table \"%s\" does not exist"), skipping_msg: $("table \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not a table"), drophint_msg: $("Use DROP TABLE to remove a table.") }, { kind: RELKIND_PARTITIONED_INDEX, nonexistent_code: ERRCODE_UNDEFINED_OBJECT, nonexistent_msg: $("index \"%s\" does not exist"), skipping_msg: $("index \"%s\" does not exist, skipping"), nota_msg: $("\"%s\" is not an index"), drophint_msg: $("Use DROP INDEX to remove an index.") }, { kind: 0 /* \x0 */, nonexistent_code: 0, nonexistent_msg: null, skipping_msg: null, nota_msg: null, drophint_msg: null }]);

// communication between RemoveRelations and RangeVarCallbackForDropRelation

// These fields are set by RemoveRelations:

// These fields are state to track which subsidiary locks are held:

// These fields are passed back by RangeVarCallbackForDropRelation:

// Alter table target-type flags for ATSimplePermissions

// ForeignTruncateInfo
//
// Information related to truncation of foreign tables.  This is used for
// the elements in a hash table. It uses the server OID as lookup key,
// and includes a per-server list of all foreign tables involved in the
// truncation.

// Partial or complete FK creation in addFkConstraint()

// Partition tables are expected to be dropped when the parent partitioned
// table gets dropped. Hence for partitioning we use AUTO dependency.
// Otherwise, for regular inheritance use NORMAL dependency.

/**
 *   DefineRelation
 *       Creates a new relation.
 *
 * stmt carries parsetree information from an ordinary CREATE TABLE statement.
 * The other arguments are used to extend the behavior for other cases:
 * relkind: relkind to assign to the new relation
 * ownerId: if not InvalidOid, use this as the new relation's owner.
 * typaddress: if not null, it's set to the pg_type entry's address.
 * queryString: for error reporting
 *
 * Note that permissions checks are done against current user regardless of
 * ownerId.  A nonzero ownerId is used when someone is creating a relation
 * "on behalf of" someone else, so we still want to see that the current user
 * has permissions to do it.
 *
 * If successful, returns the address of the new relation.
 */
export function DefineRelation(stmt: CreateStmt, relkind: number, ownerId: Oid, typaddress: ObjectAddress, queryString: Ptr): ObjectAddress {
  let namespaceId: Oid = 0;
  let relationId: Oid = 0;
  let tablespaceId: Oid = 0;
  let rel: RelationData = null;
  let descriptor: TupleDescData = null;
  let inheritOids: List = null;
  const old_constraints = [null] as Arr<List>;
  const old_notnulls = [null] as Arr<List>;
  let rawDefaults: List = null;
  let cookedDefaults: List = null;
  let nncols: List = null;
  let connames: List = null;
  let reloptions: Datum = 0;
  let listptr: ListCell = null;
  let attnum: AttrNumber = 0;
  let partitioned: boolean = false;
  let ofTypeId: Oid = 0;
  let parentLockmode: LOCKMODE = 0;
  let accessMethodId: Oid = InvalidOid;
  const relname = newBytes(64);
  // Truncate relname to appropriate length (probably a waste of time, as
  // parser should have done this already).
  strlcpy(relname, stmt.relation.relname, NAMEDATALEN);
  // Check consistency of arguments
  if (stmt.oncommit !== ONCOMMIT_NOOP && stmt.relation.relpersistence !== RELPERSISTENCE_TEMP) {
    throw ereport(21, $c, 832, 'DefineRelation')(errcode(101056644), errmsg("ON COMMIT can only be used on temporary tables"));
  }
  if (stmt.partspec !== null) {
    if (relkind !== RELKIND_RELATION) {
      throw elog(21, $c, 839, 'DefineRelation')("unexpected relkind: %d", relkind);
    }
    relkind = RELKIND_PARTITIONED_TABLE;
    partitioned = true;
  } else {
    partitioned = false;
  }
  if (relkind === RELKIND_PARTITIONED_TABLE && stmt.relation.relpersistence === RELPERSISTENCE_UNLOGGED) {
    throw ereport(21, $c, 849, 'DefineRelation')(errcode(1088), errmsg("partitioned tables cannot be unlogged"));
  }
  // Look up the namespace in which we are supposed to create the relation,
  // check we have permission to create there, lock it against concurrent
  // drop, and mark stmt->relation as RELPERSISTENCE_TEMP if a temporary
  // namespace is selected.
  namespaceId = RangeVarGetAndCheckCreationNamespace(stmt.relation, NoLock, null);
  // Security check: disallow creating temp tables from security-restricted
  // code.  This is needed because calling code might not expect untrusted
  // tables to appear in pg_temp at the front of its search path.
  if (stmt.relation.relpersistence === RELPERSISTENCE_TEMP && InSecurityRestrictedOperation()) {
    throw ereport(21, $c, 869, 'DefineRelation')(errcode(16797828), errmsg("cannot create temporary table within security-restricted operation"));
  }
  // Determine the lockmode to use when scanning parents.  A self-exclusive
  // lock is needed here.
  //
  // For regular inheritance, if two backends attempt to add children to the
  // same parent simultaneously, and that parent has no pre-existing
  // children, then both will attempt to update the parent's relhassubclass
  // field, leading to a "tuple concurrently updated" error.  Also, this
  // interlocks against a concurrent ANALYZE on the parent table, which
  // might otherwise be attempting to clear the parent's relhassubclass
  // field, if its previous children were recently dropped.
  //
  // If the child table is a partition, then we instead grab an exclusive
  // lock on the parent because its partition descriptor will be changed by
  // addition of the new partition.
  parentLockmode = stmt.partbound !== null ? AccessExclusiveLock : ShareUpdateExclusiveLock;
  // Determine the list of OIDs of the parents.
  inheritOids = null;
  for (let listptr__state = { l: stmt.inhRelations, i: 0 } as ForEachState; listptr__state.l !== null && listptr__state.i < listptr__state.l.length ? (listptr = ListCell.at(listptr__state.l.elements, listptr__state.i), 1) : (listptr = null, 0); listptr__state.i++) {
    const rv: RangeVar = listptr.ptr_value;
    let parentOid: Oid = 0;
    parentOid = RangeVarGetRelidExtended(rv, parentLockmode, 0, null, null);
    // Reject duplications in the list of parents.
    if (list_member_oid(inheritOids, parentOid)) {
      throw ereport(21, $c, 905, 'DefineRelation')(errcode(117571716), errmsg("relation \"%s\" would be inherited from more than once", get_rel_name(parentOid)));
    }
    inheritOids = lappend_oid(inheritOids, parentOid);
  }
  // Select tablespace to use: an explicitly indicated one, or (in the case
  // of a partitioned table) the parent's, if it has one.
  if (stmt.tablespacename) {
    tablespaceId = get_tablespace_oid(stmt.tablespacename, false);
    if (partitioned && tablespaceId === MyDatabaseTableSpace) {
      throw ereport(21, $c, 922, 'DefineRelation')(errcode(1088), errmsg("cannot specify default tablespace for partitioned relations"));
    }
  } else if (stmt.partbound) {
    tablespaceId = get_rel_tablespace(list_nth_cell(inheritOids, 0).oid_value);
  } else {
    tablespaceId = InvalidOid;
  }
  // still nothing? use the default
  if (tablespaceId === 0) {
    tablespaceId = GetDefaultTablespace(stmt.relation.relpersistence, partitioned);
  }
  // Check permissions except when using database's default
  if (tablespaceId !== 0 && tablespaceId !== MyDatabaseTableSpace) {
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(TableSpaceRelationId, tablespaceId, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_TABLESPACE, get_tablespace_name(tablespaceId));
    }
  }
  // In all cases disallow placing user relations in pg_global
  if (tablespaceId === GLOBALTABLESPACE_OID) {
    throw ereport(21, $c, 953, 'DefineRelation')(errcode(50856066), errmsg("only shared relations can be placed in pg_global tablespace"));
  }
  // Identify user ID that will own the table
  if (ownerId === 0) {
    ownerId = GetUserId();
  }
  const validnsps: Arr<Ptr> = [$("toast"), null];
  // Parse and validate reloptions, if any.
  reloptions = transformRelOptions(0, stmt.options, null, validnsps, true, false);
  switch (relkind) {
    case RELKIND_VIEW:
      view_reloptions(reloptions, true);
      break;
    case RELKIND_PARTITIONED_TABLE:
      partitioned_table_reloptions(reloptions, true);
      break;
    default:
      heap_reloptions(relkind, reloptions, true);
  }
  if (stmt.ofTypename) {
    let aclresult: AclResult = 0;
    ofTypeId = typenameTypeId(null, stmt.ofTypename);
    aclresult = object_aclcheck(TypeRelationId, ofTypeId, GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error_type(aclresult, ofTypeId);
    }
  } else {
    ofTypeId = InvalidOid;
  }
  // Look up inheritance ancestors and generate relation schema, including
  // inherited attributes.  (Note that stmt->tableElts is destructively
  // modified by MergeAttributes.)
  stmt.tableElts = MergeAttributes(stmt.tableElts, inheritOids, stmt.relation.relpersistence, stmt.partbound !== null, old_constraints, old_notnulls);
  // NB: The defaults and constraints we just inherited are already cooked,
  // so they don't get the USAGE checks that AddRelationNewConstraints()
  // applies to raw ones.  That's intentional: the parent's own catalog
  // entries already depend on those types, so copying them pins nothing
  // new, and creating a child requires owning the parent, anyway.
  // Create a tuple descriptor from the relation schema.  Note that this
  // deals with column names, types, and in-descriptor NOT NULL flags, but
  // not default values, NOT NULL or CHECK constraints; we handle those
  // below.
  descriptor = BuildDescForRelation(stmt.tableElts);
  // Find columns with default values and prepare for insertion of the
  // defaults.  Pre-cooked (that is, inherited) defaults go into a list of
  // CookedConstraint structs that we'll pass to heap_create_with_catalog,
  // while raw defaults go into a list of RawColumnDefault structs that will
  // be processed by AddRelationNewConstraints.  (We can't deal with raw
  // expressions until we can do transformExpr.)
  rawDefaults = null;
  cookedDefaults = null;
  attnum = 0;
  for (let listptr__state = { l: stmt.tableElts, i: 0 } as ForEachState; listptr__state.l !== null && listptr__state.i < listptr__state.l.length ? (listptr = ListCell.at(listptr__state.l.elements, listptr__state.i), 1) : (listptr = null, 0); listptr__state.i++) {
    const colDef: ColumnDef = listptr.ptr_value;
    attnum++;
    if (colDef.raw_default !== null) {
      let rawEnt: RawColumnDefault = null;
      rawEnt = new RawColumnDefault();
      rawEnt.attnum = attnum;
      rawEnt.raw_default = colDef.raw_default;
      rawEnt.generated = colDef.generated;
      rawDefaults = lappend(rawDefaults, rawEnt);
    } else if (colDef.cooked_default !== null) {
      let cooked: CookedConstraint = null;
      cooked = new CookedConstraint();
      cooked.contype = CONSTR_DEFAULT;
      cooked.conoid = InvalidOid; // until created
      cooked.name = null;
      cooked.attnum = attnum;
      cooked.expr = colDef.cooked_default;
      cooked.is_enforced = true;
      cooked.skip_validation = false;
      cooked.is_local = true; // not used for defaults
      cooked.inhcount = 0; // ditto
      cooked.is_no_inherit = false;
      cookedDefaults = lappend(cookedDefaults, cooked);
    }
  }
  TupleDescFinalize(descriptor);
  // For relations with table AM and partitioned tables, select access
  // method to use: an explicitly indicated one, or (in the case of a
  // partitioned table) the parent's, if it has one.
  if (stmt.accessMethod !== null) {
    accessMethodId = get_table_am_oid(stmt.accessMethod, false);
  } else if (relkind === 114 /* 'r' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */ || relkind === RELKIND_PARTITIONED_TABLE) {
    if (stmt.partbound) {
      accessMethodId = get_rel_relam(list_nth_cell(inheritOids, 0).oid_value);
    }
    if ((relkind === 114 /* 'r' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */) && accessMethodId === 0) {
      accessMethodId = get_table_am_oid(default_table_access_method, false);
    }
  }
  // Create the relation.  Inherited defaults and CHECK constraints are
  // passed in for immediate handling --- since they don't need parsing,
  // they can be stored immediately.
  relationId = heap_create_with_catalog(relname, namespaceId, tablespaceId, InvalidOid, InvalidOid, ofTypeId, ownerId, accessMethodId, descriptor, list_concat(cookedDefaults, old_constraints[0]), relkind, stmt.relation.relpersistence, false, false, stmt.oncommit, reloptions, true, allowSystemTableMods, false, InvalidOid, typaddress);
  // We must bump the command counter to make the newly-created relation
  // tuple visible for opening.
  CommandCounterIncrement();
  // Open the new relation and acquire exclusive lock on it.  This isn't
  // really necessary for locking out other backends (since they can't see
  // the new rel anyway until we commit), but it keeps the lock manager from
  // complaining about deadlock risks.
  rel = relation_open(relationId, AccessExclusiveLock);
  // Now add any newly specified column default and generation expressions
  // to the new relation.  These are passed to us in the form of raw
  // parsetrees; we need to transform them to executable expression trees
  // before they can be added. The most convenient way to do that is to
  // apply the parser's transformExpr routine, but transformExpr doesn't
  // work unless we have a pre-existing relation. So, the transformation has
  // to be postponed to this final step of CREATE TABLE.
  //
  // This needs to be before processing the partitioning clauses because
  // those could refer to generated columns.
  if (rawDefaults) {
    AddRelationNewConstraints(rel, rawDefaults, null, true, true, false, queryString);
  }
  // Make column generation expressions visible for use by partitioning.
  CommandCounterIncrement();
  // Process and store partition bound, if any.
  if (stmt.partbound) {
    let bound: PartitionBoundSpec = null;
    let pstate: ParseState = null;
    const parentId: Oid = list_nth_cell(inheritOids, 0).oid_value;
    let defaultPartOid: Oid = 0;
    let parent: RelationData = null;
    let defaultRel: RelationData = null;
    let nsitem: ParseNamespaceItem = null;
    // Already have strong enough lock on the parent
    parent = table_open(parentId, NoLock);
    // We are going to try to validate the partition bound specification
    // against the partition key of parentRel, so it better have one.
    if (parent.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 1173, 'DefineRelation')(errcode(117833860), errmsg("\"%s\" is not partitioned", parent.rd_rel.relname.data));
    }
    // The partition constraint of the default partition depends on the
    // partition bounds of every other partition. It is possible that
    // another backend might be about to execute a query on the default
    // partition table, and that the query relies on previously cached
    // default partition constraints. We must therefore take a table lock
    // strong enough to prevent all queries on the default partition from
    // proceeding until we commit and send out a shared-cache-inval notice
    // that will make them update their index lists.
    //
    // Order of locking: The relation being added won't be visible to
    // other backends until it is committed, hence here in
    // DefineRelation() the order of locking the default partition and the
    // relation being added does not matter. But at all other places we
    // need to lock the default relation before we lock the relation being
    // added or removed i.e. we should take the lock in same order at all
    // the places such that lock parent, lock default partition and then
    // lock the partition so as to avoid a deadlock.
    defaultPartOid = get_default_oid_from_partdesc(RelationGetPartitionDesc(parent, true));
    if (defaultPartOid !== 0) {
      defaultRel = table_open(defaultPartOid, AccessExclusiveLock);
    }
    // Transform the bound values
    pstate = make_parsestate(null);
    pstate.p_sourcetext = queryString;
    // Add an nsitem containing this relation, so that transformExpr
    // called on partition bound expressions is able to report errors
    // using a proper context.
    nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, false);
    addNSItemToQuery(pstate, nsitem, false, true, true);
    bound = transformPartitionBound(pstate, parent, stmt.partbound);
    // Check first that the new partition's bound is valid and does not
    // overlap with any of existing partitions of the parent.
    check_new_partition_bound(relname, parent, bound, pstate);
    // If the default partition exists, its partition constraints will
    // change after the addition of this new partition such that it won't
    // allow any row that qualifies for this new partition. So, check that
    // the existing data in the default partition satisfies the constraint
    // as it will exist after adding this partition.
    if (defaultPartOid !== 0) {
      check_default_partition_contents(parent, defaultRel, bound);
      // Keep the lock until commit.
      table_close(defaultRel, NoLock);
    }
    // Update the pg_class entry.
    StorePartitionBound(rel, parent, bound);
    table_close(parent, NoLock);
  }
  // Store inheritance information for new rel.
  StoreCatalogInheritance(relationId, inheritOids, stmt.partbound !== null);
  // Process the partitioning specification (if any) and store the partition
  // key information into the catalog.
  if (partitioned) {
    let pstate: ParseState = null;
    let partnatts: number = 0;
    const partexprs = [null] as Arr<List>;
    pstate = make_parsestate(null);
    pstate.p_sourcetext = queryString;
    partnatts = list_length(stmt.partspec.partParams);
    // Protect fixed-size arrays here and in executor
    if (partnatts > PARTITION_MAX_KEYS) {
      throw ereport(21, $c, 1267, 'DefineRelation')(errcode(17039621), errmsg("cannot partition using more than %d columns", 32));
    }
    // We need to transform the raw parsetrees corresponding to partition
    // expressions into executable expression trees.  Like column defaults
    // and CHECK constraints, we could not have done the transformation
    // earlier.
    stmt.partspec = transformPartitionSpec(rel, stmt.partspec);
    const partcollation = numbers(Uint32Array, 32);
    const partopclass = numbers(Uint32Array, 32);
    const partattrs = new Int16Array(32);
    ComputePartitionAttrs(pstate, rel, stmt.partspec.partParams, partattrs, partexprs, partopclass, partcollation, stmt.partspec.strategy);
    StorePartitionKey(rel, toInt8(stmt.partspec.strategy), toInt16(partnatts), partattrs, partexprs[0], partopclass, partcollation);
    // make it all visible
    CommandCounterIncrement();
  }
  // If we're creating a partition, create now all the indexes, triggers,
  // FKs defined in the parent.
  //
  // We can't do it earlier, because DefineIndex wants to know the partition
  // key which we just stored.
  if (stmt.partbound) {
    const parentId: Oid = list_nth_cell(inheritOids, 0).oid_value;
    let parent: RelationData = null;
    let idxlist: List = null;
    let cell: ListCell = null;
    // Already have strong enough lock on the parent
    parent = table_open(parentId, NoLock);
    idxlist = RelationGetIndexList(parent);
    // For each index in the parent table, create one in the partition
    for (let cell__state = { l: idxlist, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const idxRel: RelationData = index_open(cell.oid_value, AccessShareLock);
      let attmap: AttrMap = null;
      let idxstmt: IndexStmt = null;
      const constraintOid = [0];
      if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
        if (idxRel.rd_index.indisunique) {
          throw ereport(21, $c, 1323, 'DefineRelation')(errcode(151027844), errmsg("cannot create foreign partition of partitioned table \"%s\"", parent.rd_rel.relname.data), errdetail("Table \"%s\" contains indexes that are unique.", parent.rd_rel.relname.data));
        } else {
          index_close(idxRel, AccessShareLock);
          continue;
        }
      }
      attmap = build_attrmap_by_name(rel.rd_att, parent.rd_att, false);
      idxstmt = generateClonedIndexStmt(null, idxRel, attmap, constraintOid);
      DefineIndex(null, rel.rd_id, idxstmt, InvalidOid, idxRel.rd_id, constraintOid[0], -1, false, false, false, false, false);
      index_close(idxRel, AccessShareLock);
    }
    list_free(idxlist);
    // If there are any row-level triggers, clone them to the new
    // partition.
    if (parent.trigdesc !== null) {
      CloneRowTriggersToPartition(parent, rel);
    }
    // And foreign keys too.  Note that because we're freshly creating the
    // table, there is no need to verify these new constraints.
    CloneForeignKeyConstraints(null, parent, rel);
    table_close(parent, NoLock);
  }
  // Now add any newly specified CHECK constraints to the new relation. Same
  // as for defaults above, but these need to come after partitioning is set
  // up.  We save the constraint names that were used, to avoid dupes below.
  if (stmt.constraints) {
    let conlist: List = null;
    conlist = AddRelationNewConstraints(rel, null, stmt.constraints, true, true, false, queryString);
    {
      let cons: CookedConstraint = null;
      let cons__outerloop: CookedConstraint = intPtr(1);
      for (; cons__outerloop; cons__outerloop = null) {
        for (let cons__state = { l: conlist, i: 0 } as ForEachState; cons__state.l !== null && cons__state.i < cons__state.l.length && (cons = ListCell.at(cons__state.l.elements, cons__state.i).ptr_value, true); cons__state.i++) {
          if (cons.name !== null) {
            connames = lappend(connames, cons.name);
          }
        }
      }
    }
  }
  // Finally, merge the not-null constraints that are declared directly with
  // those that come from parent relations (making sure to count inheritance
  // appropriately for each), create them, and set the attnotnull flag on
  // columns that don't yet have it.
  nncols = AddRelationNotNullConstraints(rel, stmt.nnconstraints, old_notnulls[0], connames);
  {
    let attrnum: number = 0;
    let attrnum__outerloop: number = 1;
    for (; attrnum__outerloop; attrnum__outerloop = 0) {
      for (let attrnum__state = { l: nncols, i: 0 } as ForEachState; attrnum__state.l !== null && attrnum__state.i < attrnum__state.l.length && (attrnum = ListCell.at(attrnum__state.l.elements, attrnum__state.i).int_value, true); attrnum__state.i++) {
        set_attnotnull(null, rel, toInt16(attrnum), false);
      }
    }
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = relationId;
  address.objectSubId = 0;
  // Clean up.  We keep lock on new relation (although it shouldn't be
  // visible to anyone else anyway, until commit).
  relation_close(rel, NoLock);
  return address;
}

/**
 * BuildDescForRelation
 *
 * Given a list of ColumnDef nodes, build a TupleDesc.
 *
 * Note: This is only for the limited purpose of table and view creation.  Not
 * everything is filled in.  A real tuple descriptor should be obtained from
 * the relcache.
 */
export function BuildDescForRelation(columns: List): TupleDescData {
  let natts: number = 0;
  let attnum: AttrNumber = 0;
  let l: ListCell = null;
  let desc: TupleDescData = null;
  let attname: Ptr = null;
  const atttypid = [0];
  const atttypmod = [0];
  let attcollation: Oid = 0;
  let attdim: number = 0;
  // allocate a new tuple descriptor
  natts = list_length(columns);
  desc = CreateTemplateTupleDesc(natts);
  attnum = 0;
  for (let l__state = { l: columns, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const entry: ColumnDef = l.ptr_value;
    let aclresult: AclResult = 0;
    let att: FormData_pg_attribute = null;
    // for each entry in the list, get the name and type information from
    // the list and have TupleDescInitEntry fill in the attribute
    // information we need.
    attnum++;
    attname = entry.colname;
    typenameTypeIdAndMod(null, entry.typeName, atttypid, atttypmod);
    aclresult = object_aclcheck(TypeRelationId, atttypid[0], GetUserId(), 256n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error_type(aclresult, atttypid[0]);
    }
    attcollation = GetColumnDefCollation(null, entry, atttypid[0]);
    attdim = list_length(entry.typeName.arrayBounds);
    if (attdim > PG_INT16_MAX) {
      throw ereport(21, $c, 1465, 'BuildDescForRelation')(errcode(261), errmsg("too many array dimensions"));
    }
    if (entry.typeName.setof) {
      throw ereport(21, $c, 1470, 'BuildDescForRelation')(errcode(101056644), errmsg("column \"%s\" cannot be declared SETOF", attname));
    }
    TupleDescInitEntry(desc, attnum, attname, atttypid[0], atttypmod[0], attdim);
    att = TupleDescAttr(desc, attnum - 1);
    // Override TupleDescInitEntry's settings as requested
    TupleDescInitEntryCollation(desc, attnum, attcollation);
    // Fill in additional stuff not handled by TupleDescInitEntry
    att.attnotnull = entry.is_not_null;
    att.attislocal = entry.is_local;
    att.attinhcount = entry.inhcount;
    att.attidentity = entry.identity;
    att.attgenerated = entry.generated;
    att.attcompression = GetAttributeCompression(att.atttypid, entry.compression);
    if (entry.storage) {
      att.attstorage = entry.storage;
    } else if (entry.storage_name) {
      att.attstorage = GetAttributeStorage(att.atttypid, entry.storage_name);
    }
    populate_compact_attribute(desc, attnum - 1);
  }
  TupleDescFinalize(desc);
  return desc;
}

/**
 * Emit the right error or warning message for a "DROP" command issued on a
 * non-existent relation
 */
export function DropErrorMsgNonExistent(rel: RangeVar, rightkind: number, missing_ok: boolean): void {
  let rentry: dropmsgstrings = null;
  if (rel.schemaname !== null && LookupNamespaceNoError(rel.schemaname) === 0) {
    if (!missing_ok) {
      throw ereport(21, $c, 1516, 'DropErrorMsgNonExistent')(errcode(1411), errmsg("schema \"%s\" does not exist", rel.schemaname));
    } else {
      ereport(18, $c, 1522, 'DropErrorMsgNonExistent')?.(errmsg("schema \"%s\" does not exist, skipping", rel.schemaname));
    }
    return;
  }
  for (rentry = firstOf(dropmsgstringarray); rentry.kind !== 0 /* \x0 */; rentry = dropmsgstrings.at(rentry, 1)) {
    if (rentry.kind === rightkind) {
      if (!missing_ok) {
        throw ereport(21, $c, 1535, 'DropErrorMsgNonExistent')(errcode(rentry.nonexistent_code), errmsg(rentry.nonexistent_msg, rel.relname));
      } else {
        ereport(18, $c, 1541, 'DropErrorMsgNonExistent')?.(errmsg(rentry.skipping_msg, rel.relname));
        break;
      }
    }
  } // Should be impossible
}

/**
 * Emit the right error message for a "DROP" command issued on a
 * relation of the wrong type
 */
export function DropErrorMsgWrongType(relname: Ptr, wrongkind: number, rightkind: number): void {
  let rentry: dropmsgstrings = null;
  let wentry: dropmsgstrings = null;
  for (rentry = firstOf(dropmsgstringarray); rentry.kind !== 0 /* \x0 */; rentry = dropmsgstrings.at(rentry, 1)) {
    if (rentry.kind === rightkind) {
      break;
    }
  }
  for (wentry = firstOf(dropmsgstringarray); wentry.kind !== 0 /* \x0 */; wentry = dropmsgstrings.at(wentry, 1)) {
    if (wentry.kind === wrongkind) {
      break;
    }
  }
  // wrongkind could be something we don't have in our table...
  throw ereport(21, $c, 1570, 'DropErrorMsgWrongType')(errcode(151027844), errmsg(rentry.nota_msg, relname), wentry.kind !== 0 /* \x0 */ ? errhint("%s", wentry.drophint_msg) : 0);
}

/**
 * RemoveRelations
 *   Implements DROP TABLE, DROP INDEX, DROP SEQUENCE, DROP VIEW,
 *   DROP MATERIALIZED VIEW, DROP FOREIGN TABLE
 */
export function RemoveRelations(drop: DropStmt): void {
  let objects: ObjectAddresses = null;
  let relkind: number = 0;
  let cell: ListCell = null;
  let flags: number = 0;
  let lockmode: LOCKMODE = AccessExclusiveLock;
  // DROP CONCURRENTLY uses a weaker lock, and has some restrictions
  if (drop.concurrent) {
    // Note that for temporary relations this lock may get upgraded later
    // on, but as no other session can access a temporary relation, this
    // is actually fine.
    lockmode = ShareUpdateExclusiveLock;
    if (list_length(drop.objects) !== 1) {
      throw ereport(21, $c, 1601, 'RemoveRelations')(errcode(1088), errmsg("DROP INDEX CONCURRENTLY does not support dropping multiple objects"));
    }
    if (drop.behavior === DROP_CASCADE) {
      throw ereport(21, $c, 1605, 'RemoveRelations')(errcode(1088), errmsg("DROP INDEX CONCURRENTLY does not support CASCADE"));
    }
  }
  // First we identify all the relations, then we delete them in a single
  // performMultipleDeletions() call.  This is to avoid unwanted DROP
  // RESTRICT errors if one of the relations depends on another.
  // Determine required relkind
  switch (drop.removeType) {
    case OBJECT_TABLE:
      relkind = RELKIND_RELATION;
      break;
    case OBJECT_INDEX:
      relkind = RELKIND_INDEX;
      break;
    case OBJECT_SEQUENCE:
      relkind = RELKIND_SEQUENCE;
      break;
    case OBJECT_VIEW:
      relkind = RELKIND_VIEW;
      break;
    case OBJECT_MATVIEW:
      relkind = RELKIND_MATVIEW;
      break;
    case OBJECT_FOREIGN_TABLE:
      relkind = RELKIND_FOREIGN_TABLE;
      break;
    default:
      throw elog(21, $c, 1644, 'RemoveRelations')("unrecognized drop object type: %d", drop.removeType | 0);
      relkind = 0; // keep compiler quiet
      break;
  }
  // Lock and validate each relation; build a list of object addresses
  objects = new_object_addresses();
  for (let cell__state = { l: drop.objects, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RangeVar = makeRangeVarFromNameList(cell.ptr_value);
    let relOid: Oid = 0;
    // These next few steps are a great deal like relation_openrv, but we
    // don't bother building a relcache entry since we don't need it.
    //
    // Check for shared-cache-inval messages before trying to access the
    // relation.  This is needed to cover the case where the name
    // identifies a rel that has been dropped and recreated since the
    // start of our transaction: if we don't flush the old syscache entry,
    // then we'll latch onto that entry and suffer an error later.
    AcceptInvalidationMessages();
    const state_ = new DropRelationCallbackState();
    // Look up the appropriate relation using namespace search.
    state_.expected_relkind = relkind;
    state_.heap_lockmode = drop.concurrent ? ShareUpdateExclusiveLock : AccessExclusiveLock;
    // We must initialize these fields to show that no locks are held:
    state_.heapOid = InvalidOid;
    state_.partParentOid = InvalidOid;
    relOid = RangeVarGetRelidExtended(rel, lockmode, RVR_MISSING_OK, RangeVarCallbackForDropRelation, state_);
    // Not there?
    if (relOid === 0) {
      DropErrorMsgNonExistent(rel, relkind, drop.missing_ok);
      continue;
    }
    // Decide if concurrent mode needs to be used here or not.  The
    // callback retrieved the rel's persistence for us.
    if (drop.concurrent && state_.actual_relpersistence !== RELPERSISTENCE_TEMP) {
      flags |= PERFORM_DELETION_CONCURRENTLY;
    }
    // Concurrent index drop cannot be used with partitioned indexes,
    // either.
    if ((flags & PERFORM_DELETION_CONCURRENTLY) !== 0 && state_.actual_relkind === RELKIND_PARTITIONED_INDEX) {
      throw ereport(21, $c, 1709, 'RemoveRelations')(errcode(1088), errmsg("cannot drop partitioned index \"%s\" concurrently", rel.relname));
    }
    // If we're told to drop a partitioned index, we must acquire lock on
    // all the children of its parent partitioned table before proceeding.
    // Otherwise we'd try to lock the child index partitions before their
    // tables, leading to potential deadlock against other sessions that
    // will lock those objects in the other order.
    if (state_.actual_relkind === RELKIND_PARTITIONED_INDEX) {
      find_all_inheritors(state_.heapOid, state_.heap_lockmode, null);
    }
    const obj = new ObjectAddress();
    // OK, we're ready to delete this one
    obj.classId = RelationRelationId;
    obj.objectId = relOid;
    obj.objectSubId = 0;
    add_exact_object_address(obj, objects);
  }
  performMultipleDeletions(objects, drop.behavior, flags);
  free_object_addresses(objects);
}

/**
 * Before acquiring a table lock, check whether we have sufficient rights.
 * In the case of DROP INDEX, also try to lock the table before the index.
 * Also, if the table to be dropped is a partition, we try to lock the parent
 * first.
 */
export function RangeVarCallbackForDropRelation(rel: RangeVar, relOid: Oid, oldRelOid: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  let state_: DropRelationCallbackState = null;
  let expected_relkind: number = 0;
  let is_partition: boolean = false;
  let classform: FormData_pg_class = null;
  let heap_lockmode: LOCKMODE = 0;
  let invalid_system_index: boolean = false;
  state_ = arg;
  heap_lockmode = state_.heap_lockmode;
  // If we previously locked some other index's heap, and the name we're
  // looking up no longer refers to that relation, release the now-useless
  // lock.
  if (relOid !== oldRelOid && state_.heapOid !== 0) {
    UnlockRelationOid(state_.heapOid, heap_lockmode);
    state_.heapOid = InvalidOid;
  }
  // Similarly, if we previously locked some other partition's heap, and the
  // name we're looking up no longer refers to that relation, release the
  // now-useless lock.
  if (relOid !== oldRelOid && state_.partParentOid !== 0) {
    UnlockRelationOid(state_.partParentOid, AccessExclusiveLock);
    state_.partParentOid = InvalidOid;
  }
  // Didn't find a relation, so no need for locking or permission checks.
  if (relOid === 0) {
    return;
  }
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relOid));
  if (tuple === null) {
    return; // concurrently dropped, so nothing to do
  }
  classform = FormData_pg_class.of(GETSTRUCT(tuple));
  is_partition = classform.relispartition;
  // Pass back some data to save lookups in RemoveRelations
  state_.actual_relkind = classform.relkind;
  state_.actual_relpersistence = classform.relpersistence;
  // Both RELKIND_RELATION and RELKIND_PARTITIONED_TABLE are OBJECT_TABLE,
  // but RemoveRelations() can only pass one relkind for a given relation.
  // It chooses RELKIND_RELATION for both regular and partitioned tables.
  // That means we must be careful before giving the wrong type error when
  // the relation is RELKIND_PARTITIONED_TABLE.  An equivalent problem
  // exists with indexes.
  if (classform.relkind === RELKIND_PARTITIONED_TABLE) {
    expected_relkind = RELKIND_RELATION;
  } else if (classform.relkind === RELKIND_PARTITIONED_INDEX) {
    expected_relkind = RELKIND_INDEX;
  } else {
    expected_relkind = classform.relkind;
  }
  if (state_.expected_relkind !== expected_relkind) {
    DropErrorMsgWrongType(rel.relname, classform.relkind, state_.expected_relkind);
  }
  // Allow DROP to either table owner or schema owner
  if (!object_ownercheck(RelationRelationId, relOid, GetUserId()) && !object_ownercheck(NamespaceRelationId, classform.relnamespace, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(classform.relkind), rel.relname);
  }
  // Check the case of a system index that might have been invalidated by a
  // failed concurrent process and allow its drop. For the time being, this
  // only concerns indexes of toast relations that became invalid during a
  // REINDEX CONCURRENTLY process.
  if (IsSystemClass(relOid, classform) && classform.relkind === RELKIND_INDEX) {
    let locTuple: HeapTupleData = null;
    let indexform: FormData_pg_index = null;
    let indisvalid: boolean = false;
    locTuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(relOid));
    if (locTuple === null) {
      ReleaseSysCache(tuple);
      return;
    }
    indexform = FormData_pg_index.of(GETSTRUCT(locTuple));
    indisvalid = indexform.indisvalid;
    ReleaseSysCache(locTuple);
    // Mark object as being an invalid index of system catalogs
    if (!indisvalid) {
      invalid_system_index = true;
    }
  }
  // In the case of an invalid index, it is fine to bypass this check
  if (!invalid_system_index && !allowSystemTableMods && IsSystemClass(relOid, classform)) {
    throw ereport(21, $c, 1852, 'RangeVarCallbackForDropRelation')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rel.relname));
  }
  ReleaseSysCache(tuple);
  // In DROP INDEX, attempt to acquire lock on the parent table before
  // locking the index.  index_drop() will need this anyway, and since
  // regular queries lock tables before their indexes, we risk deadlock if
  // we do it the other way around.  No error if we don't find a pg_index
  // entry, though --- the relation may have been dropped.  Note that this
  // code will execute for either plain or partitioned indexes.
  if (expected_relkind === RELKIND_INDEX && relOid !== oldRelOid) {
    state_.heapOid = IndexGetRelation(relOid, true);
    if (state_.heapOid !== 0) {
      LockRelationOid(state_.heapOid, heap_lockmode);
    }
  }
  // Similarly, if the relation is a partition, we must acquire lock on its
  // parent before locking the partition.  That's because queries lock the
  // parent before its partitions, so we risk deadlock if we do it the other
  // way around.
  if (is_partition && relOid !== oldRelOid) {
    state_.partParentOid = get_partition_parent(relOid, true);
    if (state_.partParentOid !== 0) {
      LockRelationOid(state_.partParentOid, AccessExclusiveLock);
    }
  }
}

/**
 * ExecuteTruncate
 *   Executes a TRUNCATE command.
 *
 * This is a multi-relation truncate.  We first open and grab exclusive
 * lock on all relations involved, checking permissions and otherwise
 * verifying that the relation is OK for truncation.  Note that if relations
 * are foreign tables, at this stage, we have not yet checked that their
 * foreign data in external data sources are OK for truncation.  These are
 * checked when foreign data are actually truncated later.  In CASCADE mode,
 * relations having FK references to the targeted relations are automatically
 * added to the group; in RESTRICT mode, we check that all FK references are
 * internal to the group that's being truncated.  Finally all the relations
 * are truncated and reindexed.
 */
export function ExecuteTruncate(stmt: TruncateStmt): void {
  let rels: List = null;
  let relids: List = null;
  let relids_logged: List = null;
  let cell: ListCell = null;
  // Open, exclusive-lock, and check all the explicitly-specified relations
  for (let cell__state = { l: stmt.relations, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rv: RangeVar = cell.ptr_value;
    let rel: RelationData = null;
    const recurse: boolean = rv.inh;
    let myrelid: Oid = 0;
    const lockmode: LOCKMODE = AccessExclusiveLock;
    myrelid = RangeVarGetRelidExtended(rv, lockmode, 0, RangeVarCallbackForTruncate, null);
    // don't throw error for "TRUNCATE foo, foo"
    if (list_member_oid(relids, myrelid)) {
      continue;
    }
    // open the relation, we already hold a lock on it
    rel = table_open(myrelid, NoLock);
    // RangeVarGetRelidExtended() has done most checks with its callback,
    // but other checks with the now-opened Relation remain.
    truncate_check_activity(rel);
    rels = lappend(rels, rel);
    relids = lappend_oid(relids, myrelid);
    // Log this relation only if needed for logical decoding
    if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) && rel.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(rel)) {
      relids_logged = lappend_oid(relids_logged, myrelid);
    }
    if (recurse) {
      let child: ListCell = null;
      let children: List = null;
      children = find_all_inheritors(myrelid, lockmode, null);
      for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
        const childrelid: Oid = child.oid_value;
        if (list_member_oid(relids, childrelid)) {
          continue;
        }
        // find_all_inheritors already got lock
        rel = table_open(childrelid, NoLock);
        // It is possible that the parent table has children that are
        // temp tables of other backends.  We cannot safely access
        // such tables (because of buffering issues), and the best
        // thing to do is to silently ignore them.  Note that this
        // check is the same as one of the checks done in
        // truncate_check_activity() called below, still it is kept
        // here for simplicity.
        if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
          table_close(rel, lockmode);
          continue;
        }
        // Inherited TRUNCATE commands perform access permission
        // checks on the parent table only. So we skip checking the
        // children's permissions and don't call
        // truncate_check_perms() here.
        truncate_check_rel(rel.rd_id, rel.rd_rel);
        truncate_check_activity(rel);
        rels = lappend(rels, rel);
        relids = lappend_oid(relids, childrelid);
        // Log this relation only if needed for logical decoding
        if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) && rel.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(rel)) {
          relids_logged = lappend_oid(relids_logged, childrelid);
        }
      }
    } else if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 1997, 'ExecuteTruncate')(errcode(151027844), errmsg("cannot truncate only a partitioned table"), errhint("Do not specify the ONLY keyword, or use TRUNCATE ONLY on the partitions directly."));
    }
  }
  ExecuteTruncateGuts(rels, relids, relids_logged, stmt.behavior, stmt.restart_seqs, false);
  // And close the rels
  for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RelationData = cell.ptr_value;
    table_close(rel, NoLock);
  }
}

/**
 * ExecuteTruncateGuts
 *
 * Internal implementation of TRUNCATE.  This is called by the actual TRUNCATE
 * command (see above) as well as replication subscribers that execute a
 * replicated TRUNCATE action.
 *
 * explicit_rels is the list of Relations to truncate that the command
 * specified.  relids is the list of Oids corresponding to explicit_rels.
 * relids_logged is the list of Oids (a subset of relids) that require
 * WAL-logging.  This is all a bit redundant, but the existing callers have
 * this information handy in this form.
 */
export function ExecuteTruncateGuts(explicit_rels: List, relids: List, relids_logged: List, behavior: DropBehavior, restart_seqs: boolean, run_as_table_owner: boolean): void {
  let rels: List = null;
  let seq_relids: List = null;
  let ft_htab: HTAB = null;
  let estate: EState = null;
  let resultRelInfos: ResultRelInfo = null;
  let resultRelInfo: ResultRelInfo = null;
  let mySubid: SubTransactionId = 0;
  let cell: ListCell = null;
  let logrelids: Arr<Oid> = null;
  // Check the explicitly-specified relations.
  //
  // In CASCADE mode, suck in all referencing relations as well.  This
  // requires multiple iterations to find indirectly-dependent relations. At
  // each phase, we need to exclusive-lock new rels before looking for their
  // dependencies, else we might miss something.  Also, we check each rel as
  // soon as we open it, to avoid a faux pas such as holding lock for a long
  // time on a rel we have no permissions for.
  rels = list_copy(explicit_rels);
  if (behavior === DROP_CASCADE) {
    for (;;) {
      let newrelids: List = null;
      newrelids = heap_truncate_find_FKs(relids);
      if (newrelids === null) {
        break;
      }
      // nothing else to add
      for (let cell__state = { l: newrelids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        const relid: Oid = cell.oid_value;
        let rel: RelationData = null;
        rel = table_open(relid, AccessExclusiveLock);
        ereport(18, $c, 2072, 'ExecuteTruncateGuts')?.(errmsg("truncate cascades to table \"%s\"", rel.rd_rel.relname.data));
        truncate_check_rel(relid, rel.rd_rel);
        truncate_check_perms(relid, rel.rd_rel);
        truncate_check_activity(rel);
        rels = lappend(rels, rel);
        relids = lappend_oid(relids, relid);
        // Log this relation only if needed for logical decoding
        if ((wal_level >= WAL_LEVEL_LOGICAL || XLogLogicalInfo) && (rel.rd_rel.relpersistence === 112 /* 'p' */ && (wal_level >= WAL_LEVEL_REPLICA || rel.rd_createSubid === 0 && rel.rd_firstRelfilelocatorSubid === 0)) && rel.rd_rel.relkind !== 102 /* 'f' */ && !IsCatalogRelation(rel)) {
          relids_logged = lappend_oid(relids_logged, relid);
        }
      }
    }
  }
  // Check foreign key references.  In CASCADE mode, this should be
  // unnecessary since we just pulled in all the references; but as a
  // cross-check, do it anyway if in an Assert-enabled build.
  if (behavior === DROP_RESTRICT) {
    heap_truncate_check_FKs(rels, false);
  }
  // If we are asked to restart sequences, find all the sequences, lock them
  // (we need AccessExclusiveLock for ResetSequence), and check permissions.
  // We want to do this early since it's pointless to do all the truncation
  // work only to fail on sequence permissions.
  if (restart_seqs) {
    for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const rel: RelationData = cell.ptr_value;
      const seqlist: List = getOwnedSequences(rel.rd_id);
      let seqcell: ListCell = null;
      for (let seqcell__state = { l: seqlist, i: 0 } as ForEachState; seqcell__state.l !== null && seqcell__state.i < seqcell__state.l.length ? (seqcell = ListCell.at(seqcell__state.l.elements, seqcell__state.i), 1) : (seqcell = null, 0); seqcell__state.i++) {
        const seq_relid: Oid = seqcell.oid_value;
        let seq_rel: RelationData = null;
        seq_rel = relation_open(seq_relid, AccessExclusiveLock);
        // This check must match AlterSequence!
        if (!object_ownercheck(RelationRelationId, seq_relid, GetUserId())) {
          aclcheck_error(ACLCHECK_NOT_OWNER, OBJECT_SEQUENCE, seq_rel.rd_rel.relname.data);
        }
        seq_relids = lappend_oid(seq_relids, seq_relid);
        relation_close(seq_rel, NoLock);
      }
    }
  }
  // Prepare to catch AFTER triggers.
  AfterTriggerBeginQuery();
  // To fire triggers, we'll need an EState as well as a ResultRelInfo for
  // each relation.  We don't need to call ExecOpenIndices, though.
  //
  // We put the ResultRelInfos in the es_opened_result_relations list, even
  // though we don't have a range table and don't populate the
  // es_result_relations array.  That's a bit bogus, but it's enough to make
  // ExecGetTriggerResultRel() find them.
  estate = CreateExecutorState();
  resultRelInfos = allocObjs(ResultRelInfo, list_length(rels));
  resultRelInfo = resultRelInfos;
  for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RelationData = cell.ptr_value;
    InitResultRelInfo(resultRelInfo, rel, 0, null, 0);
    // dummy rangetable index
    estate.es_opened_result_relations = lappend(estate.es_opened_result_relations, resultRelInfo);
    resultRelInfo = ResultRelInfo.at(resultRelInfo, 1);
  }
  // Process all BEFORE STATEMENT TRUNCATE triggers before we begin
  // truncating (this is because one of them might throw an error). Also, if
  // we were to allow them to prevent statement execution, that would need
  // to be handled here.
  resultRelInfo = resultRelInfos;
  for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const ucxt = new UserContext();
    if (run_as_table_owner) {
      SwitchToUntrustedUser(resultRelInfo.ri_RelationDesc.rd_rel.relowner, ucxt);
    }
    ExecBSTruncateTriggers(estate, resultRelInfo);
    if (run_as_table_owner) {
      RestoreUserContext(ucxt);
    }
    resultRelInfo = ResultRelInfo.at(resultRelInfo, 1);
  }
  // OK, truncate each table.
  mySubid = GetCurrentSubTransactionId();
  for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RelationData = cell.ptr_value;
    // Skip partitioned tables as there is nothing to do
    if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      continue;
    }
    // Build the lists of foreign tables belonging to each foreign server
    // and pass each list to the foreign data wrapper's callback function,
    // so that each server can truncate its all foreign tables in bulk.
    // Each list is saved as a single entry in a hash table that uses the
    // server OID as lookup key.
    if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      const serverid = scalarBox("u32", GetForeignServerIdByRelId(rel.rd_id));
      const found = [false];
      let ft_info: ForeignTruncateInfo = null;
      // First time through, initialize hashtable for foreign tables
      if (ft_htab === null) {
        const hctl = new HASHCTL();
        hctl.keysize = 4;
        hctl.entrysize = ForeignTruncateInfo.$size, hctl.$entry = ForeignTruncateInfo;
        hctl.hcxt = CurrentMemoryContext;
        ft_htab = hash_create($("TRUNCATE for Foreign Tables"), 32n, hctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
        // start small and extend
      }
      // Find or create cached entry for the foreign table
      ft_info = hash_search(ft_htab, typed(serverid, "u32"), HASH_ENTER, found);
      if (!found[0]) {
        ft_info.rels = null;
      }
      // Save the foreign table in the entry of the server that the
      // foreign table belongs to.
      ft_info.rels = lappend(ft_info.rels, rel);
      continue;
    }
    // Normally, we need a transaction-safe truncation here.  However, if
    // the table was either created in the current (sub)transaction or has
    // a new relfilenumber in the current (sub)transaction, then we can
    // just truncate it in-place, because a rollback would cause the whole
    // table or the current physical file to be thrown away anyway.
    if (rel.rd_createSubid === mySubid || rel.rd_newRelfilelocatorSubid === mySubid) {
      // Immediate, non-rollbackable truncation is OK
      heap_truncate_one_rel(rel);
    } else {
      let heap_relid: Oid = 0;
      let toast_relid: Oid = 0;
      // This effectively deletes all rows in the table, and may be done
      // in a serializable transaction.  In that case we must record a
      // rw-conflict in to this transaction from each transaction
      // holding a predicate lock on the table.
      CheckTableForSerializableConflictIn(rel);
      // Need the full transaction-safe pushups.
      //
      // Create a new empty storage file for the relation, and assign it
      // as the relfilenumber value. The old storage file is scheduled
      // for deletion at commit.
      RelationSetNewRelfilenumber(rel, rel.rd_rel.relpersistence);
      heap_relid = rel.rd_id;
      // The same for the toast table, if any.
      toast_relid = rel.rd_rel.reltoastrelid;
      if (toast_relid !== 0) {
        const toastrel: RelationData = relation_open(toast_relid, AccessExclusiveLock);
        RelationSetNewRelfilenumber(toastrel, toastrel.rd_rel.relpersistence);
        table_close(toastrel, NoLock);
      }
      const reindex_params = new ReindexParams();
      // Reconstruct the indexes to match, and we're done.
      reindex_relation(null, heap_relid, REINDEX_REL_PROCESS_TOAST, reindex_params);
    }
    pgstat_count_truncate(rel);
  }
  // Now go through the hash table, and truncate foreign tables
  if (ft_htab) {
    let ft_info: ForeignTruncateInfo = null;
    const seq = new HASH_SEQ_STATUS();
    hash_seq_init(seq, ft_htab);
    const $ctx1 = tryStart();
    try {
      {
        while ((ft_info = hash_seq_search(seq)) !== null) {
          const routine: FdwRoutine = GetFdwRoutineByServerId(ft_info.serverid);
          // truncate_check_rel() has checked that already
          routine.ExecForeignTruncate(ft_info.rels, behavior, restart_seqs);
        }
      }
    } finally {
      finallyError($ctx1);
      {
        hash_destroy(ft_htab);
      }
    }
  }
  // Restart owned sequences if we were asked to.
  for (let cell__state = { l: seq_relids, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const seq_relid: Oid = cell.oid_value;
    ResetSequence(seq_relid);
  }
  // Write a WAL record to allow this set of actions to be logically
  // decoded.
  //
  // Assemble an array of relids so we can write a single WAL record for the
  // whole action.
  if (relids_logged !== null) {
    let i: number = 0;
    // should only get here if effective_wal_level is 'logical'
    logrelids = numbers(Uint32Array, list_length(relids_logged));
    for (let cell__state = { l: relids_logged, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      logrelids[i++] = cell.oid_value;
    }
    const xlrec = xl_heap_truncate.alloc();
    xlrec.dbId = MyDatabaseId;
    xlrec.nrelids = list_length(relids_logged) >>> 0;
    xlrec.flags = 0;
    if (behavior === DROP_CASCADE) {
      xlrec.flags |= XLH_TRUNCATE_CASCADE;
    }
    if (restart_seqs) {
      xlrec.flags |= XLH_TRUNCATE_RESTART_SEQS;
    }
    XLogBeginInsert();
    XLogRegisterData(xlrec, SizeOfHeapTruncate);
    XLogRegisterData(typed(logrelids, "u32"), list_length(relids_logged) * 4 >>> 0);
    XLogSetRecordFlags(XLOG_INCLUDE_ORIGIN);
    XLogInsert(RM_HEAP_ID, XLOG_HEAP_TRUNCATE);
  }
  // Process all AFTER STATEMENT TRUNCATE triggers.
  resultRelInfo = resultRelInfos;
  for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const ucxt = new UserContext();
    if (run_as_table_owner) {
      SwitchToUntrustedUser(resultRelInfo.ri_RelationDesc.rd_rel.relowner, ucxt);
    }
    ExecASTruncateTriggers(estate, resultRelInfo);
    if (run_as_table_owner) {
      RestoreUserContext(ucxt);
    }
    resultRelInfo = ResultRelInfo.at(resultRelInfo, 1);
  }
  // Handle queued AFTER triggers
  AfterTriggerEndQuery(estate);
  // We can clean up the EState now
  FreeExecutorState(estate);
  // Close any rels opened by CASCADE (can't do this while EState still
  // holds refs)
  rels = list_difference_ptr(rels, explicit_rels);
  for (let cell__state = { l: rels, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const rel: RelationData = cell.ptr_value;
    table_close(rel, NoLock);
  }
}

/**
 * Check that a given relation is safe to truncate.  Subroutine for
 * ExecuteTruncate() and RangeVarCallbackForTruncate().
 */
export function truncate_check_rel(relid: Oid, reltuple: FormData_pg_class): void {
  const relname: Ptr = reltuple.relname.data;
  // Only allow truncate on regular tables, foreign tables using foreign
  // data wrappers supporting TRUNCATE and partitioned tables (although, the
  // latter are only being included here for the following checks; no
  // physical truncation will occur in their case.).
  if (reltuple.relkind === RELKIND_FOREIGN_TABLE) {
    const serverid: Oid = GetForeignServerIdByRelId(relid);
    const fdwroutine: FdwRoutine = GetFdwRoutineByServerId(serverid);
    if (fdwroutine.ExecForeignTruncate === null) {
      throw ereport(21, $c, 2432, 'truncate_check_rel')(errcode(1088), errmsg("cannot truncate foreign table \"%s\"", relname));
    }
  } else if (reltuple.relkind !== RELKIND_RELATION && reltuple.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 2439, 'truncate_check_rel')(errcode(151027844), errmsg("\"%s\" is not a table", relname));
  }
  // Most system catalogs can't be truncated at all, or at least not unless
  // allow_system_table_mods=on. As an exception, however, we allow
  // pg_largeobject and pg_largeobject_metadata to be truncated as part of
  // pg_upgrade, because we need to change its relfilenode to match the old
  // cluster, and allowing a TRUNCATE command to be executed is the easiest
  // way of doing that.
  if (!allowSystemTableMods && IsSystemClass(relid, reltuple) && (!IsBinaryUpgrade || relid !== LargeObjectRelationId && relid !== LargeObjectMetadataRelationId)) {
    throw ereport(21, $c, 2455, 'truncate_check_rel')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", relname));
  }
  if (object_access_hook) {
    RunObjectTruncateHook(relid);
  }
}

/** Check that current user has the permission to truncate given relation. */
export function truncate_check_perms(relid: Oid, reltuple: FormData_pg_class): void {
  const relname: Ptr = reltuple.relname.data;
  let aclresult: AclResult = 0;
  // Permissions checks
  aclresult = pg_class_aclcheck(relid, GetUserId(), 16n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, get_relkind_objtype(reltuple.relkind), relname);
  }
}

/**
 * Set of extra sanity checks to check if a given relation is safe to
 * truncate.  This is split with truncate_check_rel() as
 * RangeVarCallbackForTruncate() cannot open a Relation yet.
 */
export function truncate_check_activity(rel: RelationData): void {
  // Don't allow truncate on temp tables of other backends ... their local
  // buffer manager is not going to cope.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 2492, 'truncate_check_activity')(errcode(1088), errmsg("cannot truncate temporary tables of other sessions"));
  }
  // Also check for active uses of the relation in the current transaction,
  // including open scans and pending AFTER trigger events.
  CheckTableNotInUse(rel, $("TRUNCATE"));
}

/**
 * storage_name
 *   returns the name corresponding to a typstorage/attstorage enum value
 */
export function storage_name(c: number): Ptr {
  switch (c) {
    case TYPSTORAGE_PLAIN:
      return $("PLAIN");
    case TYPSTORAGE_EXTERNAL:
      return $("EXTERNAL");
    case TYPSTORAGE_EXTENDED:
      return $("EXTENDED");
    case TYPSTORAGE_MAIN:
      return $("MAIN");
    default:
      return $("???");
  }
}

/**
 * MergeAttributes
 *   Returns new schema given initial schema and superclasses.
 *
 * Input arguments:
 * 'columns' is the column/attribute definition for the table. (It's a list
 *   of ColumnDef's.) It is destructively changed.
 * 'supers' is a list of OIDs of parent relations, already locked by caller.
 * 'relpersistence' is the persistence type of the table.
 * 'is_partition' tells if the table is a partition.
 *
 * Output arguments:
 * 'supconstr' receives a list of CookedConstraint representing
 *   CHECK constraints belonging to parent relations, updated as
 *   necessary to be valid for the child.
 * 'supnotnulls' receives a list of CookedConstraint representing
 *   not-null constraints based on those from parent relations.
 *
 * Return value:
 * Completed schema list.
 *
 * Notes:
 *   The order in which the attributes are inherited is very important.
 *   Intuitively, the inherited attributes should come first. If a table
 *   inherits from multiple parents, the order of those attributes are
 *   according to the order of the parents specified in CREATE TABLE.
 *
 *   Here's an example:
 *
 *   create table person (name text, age int4, location point);
 *   create table emp (salary int4, manager text) inherits(person);
 *   create table student (gpa float8) inherits (person);
 *   create table stud_emp (percent int4) inherits (emp, student);
 *
 *   The order of the attributes of stud_emp is:
 *
 *             person {1:name, 2:age, 3:location}
 *             /   \
 *        {6:gpa}  student   emp {4:salary, 5:manager}
 *             \   /
 *              stud_emp {7:percent}
 *
 *    If the same attribute name appears multiple times, then it appears
 *    in the result table in the proper location for its first appearance.
 *
 *    Constraints (including not-null constraints) for the child table
 *    are the union of all relevant constraints, from both the child schema
 *    and parent tables.  In addition, in legacy inheritance, each column that
 *    appears in a primary key in any of the parents also gets a NOT NULL
 *    constraint (partitioning doesn't need this, because the PK itself gets
 *    inherited.)
 *
 *    The default value for a child column is defined as:
 *   (1) If the child schema specifies a default, that value is used.
 *   (2) If neither the child nor any parent specifies a default, then
 *     the column will not have a default.
 *   (3) If conflicting defaults are inherited from different parents
 *     (and not overridden by the child), an error is raised.
 *   (4) Otherwise the inherited default is used.
 *
 *   Note that the default-value infrastructure is used for generated
 *   columns' expressions too, so most of the preceding paragraph applies
 *   to generation expressions too.  We insist that a child column be
 *   generated if and only if its parent(s) are, but it need not have
 *   the same generation expression.
 */
let MergeAttributes$bogus_marker: Node = struct(Node, { type: 0 });

export function MergeAttributes(columns: List, supers: List, relpersistence: number, is_partition: boolean, supconstr: Arr<List>, supnotnulls: Arr<List>): List {
  let inh_columns: List = null;
  let constraints: List = null;
  let nnconstraints: List = null;
  let have_bogus_defaults: boolean = false;
  let child_attno: number = 0; // marks conflicting defaults
  let saved_columns: List = null;
  let lc: ListCell = null;
  // Check for and reject tables with too many columns. We perform this
  // check relatively early for two reasons: (a) we don't run the risk of
  // overflowing an AttrNumber in subsequent code (b) an O(n^2) algorithm is
  // okay if we're processing <= 1600 columns, but could take minutes to
  // execute if the user attempts to create a table with hundreds of
  // thousands of columns.
  //
  // Note that we also need to check that we do not exceed this figure after
  // including columns from inherited relations.
  if (list_length(columns) > MaxHeapAttributeNumber) {
    throw ereport(21, $c, 2617, 'MergeAttributes')(errcode(17039621), errmsg("tables can have at most %d columns", 1600));
  }
  // Check for duplicate names in the explicit list of attributes.
  //
  // Although we might consider merging such entries in the same way that we
  // handle name conflicts for inherited attributes, it seems to make more
  // sense to assume such conflicts are errors.
  //
  // We don't use foreach() here because we have two nested loops over the
  // columns list, with possible element deletions in the inner one.  If we
  // used foreach_delete_current() it could only fix up the state of one of
  // the loops, so it seems cleaner to use looping over list indexes for
  // both loops.  Note that any deletion will happen beyond where the outer
  // loop is, so its index never needs adjustment.
  for (let coldefpos: number = 0; coldefpos < list_length(columns); coldefpos++) {
    const coldef: ColumnDef = list_nth(columns, coldefpos);
    if (!is_partition && coldef.typeName === null) {
      // Typed table column option that does not belong to a column from
      // the type.  This works because the columns from the type come
      // first in the list.  (We omit this check for partition column
      // lists; those are processed separately below.)
      throw ereport(21, $c, 2648, 'MergeAttributes')(errcode(50360452), errmsg("column \"%s\" does not exist", coldef.colname));
    }
    // restpos scans all entries beyond coldef; incr is in loop body
    for (let restpos: number = coldefpos + 1; restpos < list_length(columns); ) {
      const restdef: ColumnDef = list_nth(columns, restpos);
      if (strcmp(coldef.colname, restdef.colname) === 0) {
        if (coldef.is_from_type) {
          // merge the column options into the column from the type
          coldef.is_not_null = restdef.is_not_null;
          coldef.raw_default = restdef.raw_default;
          coldef.cooked_default = restdef.cooked_default;
          coldef.constraints = restdef.constraints;
          coldef.is_from_type = false;
          columns = list_delete_nth_cell(columns, restpos);
        } else {
          throw ereport(21, $c, 2674, 'MergeAttributes')(errcode(16806020), errmsg("column \"%s\" specified more than once", coldef.colname));
        }
      } else {
        restpos++;
      }
    }
  }
  // In case of a partition, there are no new column definitions, only dummy
  // ColumnDefs created for column constraints.  Set them aside for now and
  // process them at the end.
  if (is_partition) {
    saved_columns = columns;
    columns = null;
  }
  // Scan the parents left-to-right, and merge their attributes to form a
  // list of inherited columns (inh_columns).
  child_attno = 0;
  for (let lc__state = { l: supers, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const parent: Oid = lc.oid_value;
    let relation: RelationData = null;
    let tupleDesc: TupleDescData = null;
    let constr: TupleConstr = null;
    let newattmap: AttrMap = null;
    let inherited_defaults: List = null;
    let cols_with_defaults: List = null;
    let nnconstrs: List = null;
    let lc1: ListCell = null;
    let lc2: ListCell = null;
    let nncols: Bitmapset = null;
    // caller already got lock
    relation = table_open(parent, NoLock);
    // Check for active uses of the parent partitioned table in the
    // current transaction, such as being used in some manner by an
    // enclosing command.
    if (is_partition) {
      CheckTableNotInUse(relation, $("CREATE TABLE .. PARTITION OF"));
    }
    // We do not allow partitioned tables and partitions to participate in
    // regular inheritance.
    if (relation.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && !is_partition) {
      throw ereport(21, $c, 2730, 'MergeAttributes')(errcode(151027844), errmsg("cannot inherit from partitioned table \"%s\"", relation.rd_rel.relname.data));
    }
    if (relation.rd_rel.relispartition && !is_partition) {
      throw ereport(21, $c, 2735, 'MergeAttributes')(errcode(151027844), errmsg("cannot inherit from partition \"%s\"", relation.rd_rel.relname.data));
    }
    if (relation.rd_rel.relkind !== RELKIND_RELATION && relation.rd_rel.relkind !== RELKIND_FOREIGN_TABLE && relation.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 2743, 'MergeAttributes')(errcode(151027844), errmsg("inherited relation \"%s\" is not a table or foreign table", relation.rd_rel.relname.data));
    }
    // If the parent is permanent, so must be all of its partitions.  Note
    // that inheritance allows that case.
    if (is_partition && relation.rd_rel.relpersistence !== RELPERSISTENCE_TEMP && relpersistence === RELPERSISTENCE_TEMP) {
      throw ereport(21, $c, 2755, 'MergeAttributes')(errcode(151027844), errmsg("cannot create a temporary relation as partition of permanent relation \"%s\"", relation.rd_rel.relname.data));
    }
    // Permanent rels cannot inherit from temporary ones
    if (relpersistence !== RELPERSISTENCE_TEMP && relation.rd_rel.relpersistence === RELPERSISTENCE_TEMP) {
      throw ereport(21, $c, 2763, 'MergeAttributes')(errcode(151027844), errmsg(!is_partition ? "cannot inherit from temporary relation \"%s\"" : "cannot create a permanent relation as partition of temporary relation \"%s\"", relation.rd_rel.relname.data));
    }
    // If existing rel is temp, it must belong to this session
    if (relation.rd_rel.relpersistence === 116 /* 't' */ && !relation.rd_islocaltemp) {
      throw ereport(21, $c, 2772, 'MergeAttributes')(errcode(151027844), errmsg(!is_partition ? "cannot inherit from temporary relation of another session" : "cannot create as partition of temporary relation of another session"));
    }
    // We should have an UNDER permission flag for this, but for now,
    // demand that creator of a child table own the parent.
    if (!object_ownercheck(RelationRelationId, relation.rd_id, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(relation.rd_rel.relkind), relation.rd_rel.relname.data);
    }
    tupleDesc = relation.rd_att;
    constr = tupleDesc.constr;
    // newattmap->attnums[] will contain the child-table attribute numbers
    // for the attributes of this parent table.  (They are not the same
    // for parents after the first one, nor if we have dropped columns.)
    newattmap = make_attrmap(tupleDesc.natts);
    // We can't process inherited defaults until newattmap is complete.
    inherited_defaults = cols_with_defaults = null;
    // Request attnotnull on columns that have a not-null constraint
    // that's not marked NO INHERIT (even if not valid).
    nnconstrs = RelationGetNotNullConstraints(relation.rd_id, true, false);
    {
      let cc: CookedConstraint = null;
      let cc__outerloop: CookedConstraint = intPtr(1);
      for (; cc__outerloop; cc__outerloop = null) {
        for (let cc__state = { l: nnconstrs, i: 0 } as ForEachState; cc__state.l !== null && cc__state.i < cc__state.l.length && (cc = ListCell.at(cc__state.l.elements, cc__state.i).ptr_value, true); cc__state.i++) {
          nncols = bms_add_member(nncols, cc.attnum);
        }
      }
    }
    for (let parent_attno: AttrNumber = 1; parent_attno <= tupleDesc.natts; parent_attno++) {
      const attribute: FormData_pg_attribute = TupleDescAttr(tupleDesc, parent_attno - 1);
      const attributeName: Ptr = attribute.attname.data;
      let exist_attno: number = 0;
      let newdef: ColumnDef = null;
      let mergeddef: ColumnDef = null;
      // Ignore dropped columns in the parent.
      if (attribute.attisdropped) {
        continue;
      }
      // leave newattmap->attnums entry as zero
      // Create new column definition
      newdef = makeColumnDef(attributeName, attribute.atttypid, attribute.atttypmod, attribute.attcollation);
      newdef.storage = attribute.attstorage;
      newdef.generated = attribute.attgenerated;
      if (attribute.attcompression !== 0 /* \x0 */) {
        newdef.compression = pstrdup(GetCompressionMethodName(attribute.attcompression));
      }
      // Regular inheritance children are independent enough not to
      // inherit identity columns.  But partitions are integral part of
      // a partitioned table and inherit identity column.
      if (is_partition) {
        newdef.identity = attribute.attidentity;
      }
      // Does it match some previously considered column from another
      // parent?
      exist_attno = findAttrByName(attributeName, inh_columns);
      if (exist_attno > 0) {
        // Yes, try to merge the two column definitions.
        mergeddef = MergeInheritedAttribute(inh_columns, exist_attno, newdef);
        newattmap.attnums[parent_attno - 1] = toInt16(exist_attno);
        // Partitions have only one parent, so conflict should never
        // occur.
      } else {
        // No, create a new inherited column
        newdef.inhcount = 1;
        newdef.is_local = false;
        inh_columns = lappend(inh_columns, newdef);
        newattmap.attnums[parent_attno - 1] = toInt16(++child_attno);
        mergeddef = newdef;
      }
      // mark attnotnull if parent has it
      if (bms_is_member(parent_attno, nncols)) {
        mergeddef.is_not_null = true;
      }
      // Locate default/generation expression if any
      if (attribute.atthasdef) {
        let this_default: Node = null;
        this_default = TupleDescGetDefault(tupleDesc, parent_attno);
        if (this_default === null) {
          throw elog(21, $c, 2891, 'MergeAttributes')("default expression not found for attribute %d of relation \"%s\"", parent_attno, relation.rd_rel.relname.data);
        }
        // If it's a GENERATED default, it might contain Vars that
        // need to be mapped to the inherited column(s)' new numbers.
        // We can't do that till newattmap is ready, so just remember
        // all the inherited default expressions for the moment.
        inherited_defaults = lappend(inherited_defaults, this_default);
        cols_with_defaults = lappend(cols_with_defaults, mergeddef);
      }
    }
    // Now process any inherited default expressions, adjusting attnos
    // using the completed newattmap map.
    for (let lc1__state = { l1: inherited_defaults, l2: cols_with_defaults, i: 0 } as ForBothState; (lc1 = lc1__state.l1 !== null && lc1__state.i < lc1__state.l1.length ? ListCell.at(lc1__state.l1.elements, lc1__state.i) : null, lc2 = lc1__state.l2 !== null && lc1__state.i < lc1__state.l2.length ? ListCell.at(lc1__state.l2.elements, lc1__state.i) : null, lc1 !== null && lc2 !== null); lc1__state.i++) {
      let this_default: Node = lc1.ptr_value;
      const def: ColumnDef = lc2.ptr_value;
      const found_whole_row = [false];
      // Adjust Vars to match new table's column numbering
      this_default = map_variable_attnos(this_default, 1, 0, newattmap, InvalidOid, found_whole_row);
      // For the moment we have to reject whole-row variables.  We could
      // convert them, if we knew the new table's rowtype OID, but that
      // hasn't been assigned yet.  (A variable could only appear in a
      // generation expression, so the error message is correct.)
      if (found_whole_row[0]) {
        throw ereport(21, $c, 2928, 'MergeAttributes')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("Generation expression for column \"%s\" contains a whole-row reference to table \"%s\".", def.colname, relation.rd_rel.relname.data));
      }
      // If we already had a default from some prior parent, check to
      // see if they are the same.  If so, no problem; if not, mark the
      // column as having a bogus default.  Below, we will complain if
      // the bogus default isn't overridden by the child columns.
      if (def.cooked_default === null) {
        def.cooked_default = this_default;
      } else if (!equal(def.cooked_default, this_default)) {
        def.cooked_default = MergeAttributes$bogus_marker;
        have_bogus_defaults = true;
      }
    }
    // Now copy the CHECK constraints of this parent, adjusting attnos
    // using the completed newattmap map.  Identically named constraints
    // are merged if possible, else we throw error.
    if (constr !== null && constr.num_check > 0) {
      const check: ConstrCheck = constr.check;
      for (let i: number = 0; i < constr.num_check; i++) {
        const name: Ptr = ConstrCheck.at(check, i).ccname;
        let expr: Node = null;
        const found_whole_row = [false];
        // ignore if the constraint is non-inheritable
        if (ConstrCheck.at(check, i).ccnoinherit) {
          continue;
        }
        // Adjust Vars to match new table's column numbering
        expr = map_variable_attnos(stringToNode(ConstrCheck.at(check, i).ccbin), 1, 0, newattmap, InvalidOid, found_whole_row);
        // For the moment we have to reject whole-row variables. We
        // could convert them, if we knew the new table's rowtype OID,
        // but that hasn't been assigned yet.
        if (found_whole_row[0]) {
          throw ereport(21, $c, 2982, 'MergeAttributes')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("Constraint \"%s\" contains a whole-row reference to table \"%s\".", name, relation.rd_rel.relname.data));
        }
        constraints = MergeCheckConstraint(constraints, name, expr, ConstrCheck.at(check, i).ccenforced);
      }
    }
    // Also copy the not-null constraints from this parent.  The
    // attnotnull markings were already installed above.
    {
      let nn: CookedConstraint = null;
      let nn__outerloop: CookedConstraint = intPtr(1);
      for (; nn__outerloop; nn__outerloop = null) {
        for (let nn__state = { l: nnconstrs, i: 0 } as ForEachState; nn__state.l !== null && nn__state.i < nn__state.l.length && (nn = ListCell.at(nn__state.l.elements, nn__state.i).ptr_value, true); nn__state.i++) {
          nn.attnum = newattmap.attnums[nn.attnum - 1];
          nnconstraints = lappend(nnconstraints, nn);
        }
      }
    }
    free_attrmap(newattmap);
    // Close the parent rel, but keep our lock on it until xact commit.
    // That will prevent someone else from deleting or ALTERing the parent
    // before the child is committed.
    table_close(relation, NoLock);
  }
  // If we had no inherited attributes, the result columns are just the
  // explicitly declared columns.  Otherwise, we need to merge the declared
  // columns into the inherited column list.  Although, we never have any
  // explicitly declared columns if the table is a partition.
  if (inh_columns !== null) {
    let newcol_attno: number = 0;
    for (let lc__state = { l: columns, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const newdef: ColumnDef = lc.ptr_value;
      const attributeName: Ptr = newdef.colname;
      let exist_attno: number = 0;
      // Partitions have only one parent and have no column definitions
      // of their own, so conflict should never occur.
      newcol_attno++;
      // Does it match some inherited column?
      exist_attno = findAttrByName(attributeName, inh_columns);
      if (exist_attno > 0) {
        // Yes, try to merge the two column definitions.
        MergeChildAttribute(inh_columns, exist_attno, newcol_attno, newdef);
      } else {
        // No, attach new column unchanged to result columns.
        inh_columns = lappend(inh_columns, newdef);
      }
    }
    columns = inh_columns;
    // Check that we haven't exceeded the legal # of columns after merging
    // in inherited columns.
    if (list_length(columns) > MaxHeapAttributeNumber) {
      throw ereport(21, $c, 3068, 'MergeAttributes')(errcode(17039621), errmsg("tables can have at most %d columns", 1600));
    }
  }
  // Now that we have the column definition list for a partition, we can
  // check whether the columns referenced in the column constraint specs
  // actually exist.  Also, merge column defaults.
  if (is_partition) {
    for (let lc__state = { l: saved_columns, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const restdef: ColumnDef = lc.ptr_value;
      let found: boolean = false;
      let l: ListCell = null;
      for (let l__state = { l: columns, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const coldef: ColumnDef = l.ptr_value;
        if (strcmp(coldef.colname, restdef.colname) === 0) {
          found = true;
          // Check for conflicts related to generated columns.
          //
          // Same rules as above: generated-ness has to match the
          // parent, but the contents of the generation expression
          // can be different.
          if (coldef.generated) {
            if (restdef.raw_default !== null && restdef.generated === 0) {
              throw ereport(21, $c, 3105, 'MergeAttributes')(errcode(17064068), errmsg("column \"%s\" inherits from generated column but specifies default", restdef.colname));
            }
            if (restdef.identity) {
              throw ereport(21, $c, 3110, 'MergeAttributes')(errcode(17064068), errmsg("column \"%s\" inherits from generated column but specifies identity", restdef.colname));
            }
          } else {
            if (restdef.generated) {
              throw ereport(21, $c, 3118, 'MergeAttributes')(errcode(17064068), errmsg("child column \"%s\" specifies generation expression", restdef.colname), errhint("A child table column cannot be generated unless its parent column is."));
            }
          }
          if (coldef.generated !== 0 && restdef.generated !== 0 && coldef.generated !== restdef.generated) {
            throw ereport(21, $c, 3126, 'MergeAttributes')(errcode(17064068), errmsg("column \"%s\" inherits from generated column of different kind", restdef.colname), errdetail("Parent column is %s, child column is %s.", coldef.generated === 115 /* 's' */ ? $("STORED") : $("VIRTUAL"), restdef.generated === 115 /* 's' */ ? $("STORED") : $("VIRTUAL")));
          }
          // Override the parent's default value for this column
          // (coldef->cooked_default) with the partition's local
          // definition (restdef->raw_default), if there's one. It
          // should be physically impossible to get a cooked default
          // in the local definition or a raw default in the
          // inherited definition, but make sure they're nulls, for
          // future-proofing.
          if (restdef.raw_default) {
            coldef.raw_default = restdef.raw_default;
            coldef.cooked_default = null;
          }
        }
      }
      // complain for constraints on columns not in parent
      if (!found) {
        throw ereport(21, $c, 3155, 'MergeAttributes')(errcode(50360452), errmsg("column \"%s\" does not exist", restdef.colname));
      }
    }
  }
  // If we found any conflicting parent default values, check to make sure
  // they were overridden by the child.
  if (have_bogus_defaults) {
    for (let lc__state = { l: columns, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const def: ColumnDef = lc.ptr_value;
      if (def.cooked_default === MergeAttributes$bogus_marker) {
        if (def.generated) {
          throw ereport(21, $c, 3175, 'MergeAttributes')(errcode(17064068), errmsg("column \"%s\" inherits conflicting generation expressions", def.colname), errhint("To resolve the conflict, specify a generation expression explicitly."));
        } else {
          throw ereport(21, $c, 3181, 'MergeAttributes')(errcode(17064068), errmsg("column \"%s\" inherits conflicting default values", def.colname), errhint("To resolve the conflict, specify a default explicitly."));
        }
      }
    }
  }
  supconstr[0] = constraints;
  supnotnulls[0] = nnconstraints;
  return columns;
}

/**
 * MergeCheckConstraint
 *   Try to merge an inherited CHECK constraint with previous ones
 *
 * If we inherit identically-named constraints from multiple parents, we must
 * merge them, or throw an error if they don't have identical definitions.
 *
 * constraints is a list of CookedConstraint structs for previous constraints.
 *
 * If the new constraint matches an existing one, then the existing
 * constraint's inheritance count is updated.  If there is a conflict (same
 * name but different expression), throw an error.  If the constraint neither
 * matches nor conflicts with an existing one, a new constraint is appended to
 * the list.
 */
export function MergeCheckConstraint(constraints: List, name: Ptr, expr: Node, is_enforced: boolean): List {
  let $n: number;
  let lc: ListCell = null;
  let newcon: CookedConstraint = null;
  for (let lc__state = { l: constraints, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const ccon: CookedConstraint = lc.ptr_value;
    // Non-matching names never conflict
    if (strcmp(ccon.name, name) !== 0) {
      continue;
    }
    if (equal(expr, ccon.expr)) {
      // OK to merge constraint with existing
      if (($n = ccon.inhcount + 1) !== (ccon.inhcount = toInt16($n))) {
        throw ereport(21, $c, 3233, 'MergeCheckConstraint')(errcode(261), errmsg("too many inheritance parents"));
      }
      // When enforceability differs, the merged constraint should be
      // marked as ENFORCED because one of the parents is ENFORCED.
      if (!ccon.is_enforced && is_enforced) {
        ccon.is_enforced = true;
        ccon.skip_validation = false;
      }
      return constraints;
    }
    throw ereport(21, $c, 3250, 'MergeCheckConstraint')(errcode(290948), errmsg("check constraint name \"%s\" appears multiple times but with different expressions", name));
  }
  // Constraint couldn't be merged with an existing one and also didn't
  // conflict with an existing one, so add it as a new one to the list.
  newcon = new CookedConstraint();
  newcon.contype = CONSTR_CHECK;
  newcon.name = pstrdup(name);
  newcon.expr = expr;
  newcon.inhcount = 1;
  newcon.is_enforced = is_enforced;
  newcon.skip_validation = !is_enforced;
  return lappend(constraints, newcon);
}

/**
 * MergeChildAttribute
 *   Merge given child attribute definition into given inherited attribute.
 *
 * Input arguments:
 * 'inh_columns' is the list of inherited ColumnDefs.
 * 'exist_attno' is the number of the inherited attribute in inh_columns
 * 'newcol_attno' is the attribute number in child table's schema definition
 * 'newdef' is the column/attribute definition from the child table.
 *
 * The ColumnDef in 'inh_columns' list is modified.  The child attribute's
 * ColumnDef remains unchanged.
 *
 * Notes:
 * - The attribute is merged according to the rules laid out in the prologue
 *   of MergeAttributes().
 * - If matching inherited attribute exists but the child attribute can not be
 *   merged into it, the function throws respective errors.
 * - A partition can not have its own column definitions. Hence this function
 *   is applicable only to a regular inheritance child.
 */
export function MergeChildAttribute(inh_columns: List, exist_attno: number, newcol_attno: number, newdef: ColumnDef): void {
  const attributeName: Ptr = newdef.colname;
  let inhdef: ColumnDef = null;
  const inhtypeid = [0];
  const newtypeid = [0];
  const inhtypmod = [0];
  const newtypmod = [0];
  let inhcollid: Oid = 0;
  let newcollid: Oid = 0;
  if (exist_attno === newcol_attno) {
    ereport(18, $c, 3304, 'MergeChildAttribute')?.(errmsg("merging column \"%s\" with inherited definition", attributeName));
  } else {
    ereport(18, $c, 3308, 'MergeChildAttribute')?.(errmsg("moving and merging column \"%s\" with inherited definition", attributeName), errdetail("User-specified column moved to the position of the inherited column."));
  }
  inhdef = list_nth(inh_columns, exist_attno - 1);
  // Must have the same type and typmod
  typenameTypeIdAndMod(null, inhdef.typeName, inhtypeid, inhtypmod);
  typenameTypeIdAndMod(null, newdef.typeName, newtypeid, newtypmod);
  if (inhtypeid[0] !== newtypeid[0] || inhtypmod[0] !== newtypmod[0]) {
    throw ereport(21, $c, 3320, 'MergeChildAttribute')(errcode(67141764), errmsg("column \"%s\" has a type conflict", attributeName), errdetail("%s versus %s", format_type_with_typemod(inhtypeid[0], inhtypmod[0]), format_type_with_typemod(newtypeid[0], newtypmod[0])));
  }
  // Must have the same collation
  inhcollid = GetColumnDefCollation(null, inhdef, inhtypeid[0]);
  newcollid = GetColumnDefCollation(null, newdef, newtypeid[0]);
  if (inhcollid !== newcollid) {
    throw ereport(21, $c, 3334, 'MergeChildAttribute')(errcode(17432708), errmsg("column \"%s\" has a collation conflict", attributeName), errdetail("\"%s\" versus \"%s\"", get_collation_name(inhcollid), get_collation_name(newcollid)));
  }
  // Identity is never inherited by a regular inheritance child. Pick
  // child's identity definition if there's one.
  inhdef.identity = newdef.identity;
  // Copy storage parameter
  if (inhdef.storage === 0) {
    inhdef.storage = newdef.storage;
  } else if (newdef.storage !== 0 && inhdef.storage !== newdef.storage) {
    throw ereport(21, $c, 3354, 'MergeChildAttribute')(errcode(67141764), errmsg("column \"%s\" has a storage parameter conflict", attributeName), errdetail("%s versus %s", storage_name(inhdef.storage), storage_name(newdef.storage)));
  }
  // Copy compression parameter
  if (inhdef.compression === null) {
    inhdef.compression = newdef.compression;
  } else if (newdef.compression !== null) {
    if (strcmp(inhdef.compression, newdef.compression) !== 0) {
      throw ereport(21, $c, 3370, 'MergeChildAttribute')(errcode(67141764), errmsg("column \"%s\" has a compression method conflict", attributeName), errdetail("%s versus %s", inhdef.compression, newdef.compression));
    }
  }
  // Merge of not-null constraints = OR 'em together
  inhdef.is_not_null = (+inhdef.is_not_null | +newdef.is_not_null) !== 0;
  // Check for conflicts related to generated columns.
  //
  // If the parent column is generated, the child column will be made a
  // generated column if it isn't already.  If it is a generated column,
  // we'll take its generation expression in preference to the parent's.  We
  // must check that the child column doesn't specify a default value or
  // identity, which matches the rules for a single column in
  // parse_utilcmd.c.
  //
  // Conversely, if the parent column is not generated, the child column
  // can't be either.  (We used to allow that, but it results in being able
  // to override the generation expression via UPDATEs through the parent.)
  if (inhdef.generated) {
    if (newdef.raw_default !== null && newdef.generated === 0) {
      throw ereport(21, $c, 3399, 'MergeChildAttribute')(errcode(17064068), errmsg("column \"%s\" inherits from generated column but specifies default", inhdef.colname));
    }
    if (newdef.identity) {
      throw ereport(21, $c, 3404, 'MergeChildAttribute')(errcode(17064068), errmsg("column \"%s\" inherits from generated column but specifies identity", inhdef.colname));
    }
  } else {
    if (newdef.generated) {
      throw ereport(21, $c, 3412, 'MergeChildAttribute')(errcode(17064068), errmsg("child column \"%s\" specifies generation expression", inhdef.colname), errhint("A child table column cannot be generated unless its parent column is."));
    }
  }
  if (inhdef.generated !== 0 && newdef.generated !== 0 && newdef.generated !== inhdef.generated) {
    throw ereport(21, $c, 3420, 'MergeChildAttribute')(errcode(17064068), errmsg("column \"%s\" inherits from generated column of different kind", inhdef.colname), errdetail("Parent column is %s, child column is %s.", inhdef.generated === 115 /* 's' */ ? $("STORED") : $("VIRTUAL"), newdef.generated === 115 /* 's' */ ? $("STORED") : $("VIRTUAL")));
  }
  // If new def has a default, override previous default
  if (newdef.raw_default !== null) {
    inhdef.raw_default = newdef.raw_default;
    inhdef.cooked_default = newdef.cooked_default;
  }
  // Mark the column as locally defined
  inhdef.is_local = true;
}

/**
 * MergeInheritedAttribute
 *   Merge given parent attribute definition into specified attribute
 *   inherited from the previous parents.
 *
 * Input arguments:
 * 'inh_columns' is the list of previously inherited ColumnDefs.
 * 'exist_attno' is the number the existing matching attribute in inh_columns.
 * 'newdef' is the new parent column/attribute definition to be merged.
 *
 * The matching ColumnDef in 'inh_columns' list is modified and returned.
 *
 * Notes:
 * - The attribute is merged according to the rules laid out in the prologue
 *   of MergeAttributes().
 * - If matching inherited attribute exists but the new attribute can not be
 *   merged into it, the function throws respective errors.
 * - A partition inherits from only a single parent. Hence this function is
 *   applicable only to a regular inheritance.
 */
export function MergeInheritedAttribute(inh_columns: List, exist_attno: number, newdef: ColumnDef): ColumnDef {
  let $n: number;
  const attributeName: Ptr = newdef.colname;
  let prevdef: ColumnDef = null;
  const prevtypeid = [0];
  const newtypeid = [0];
  const prevtypmod = [0];
  const newtypmod = [0];
  let prevcollid: Oid = 0;
  let newcollid: Oid = 0;
  ereport(18, $c, 3475, 'MergeInheritedAttribute')?.(errmsg("merging multiple inherited definitions of column \"%s\"", attributeName));
  prevdef = list_nth(inh_columns, exist_attno - 1);
  // Must have the same type and typmod
  typenameTypeIdAndMod(null, prevdef.typeName, prevtypeid, prevtypmod);
  typenameTypeIdAndMod(null, newdef.typeName, newtypeid, newtypmod);
  if (prevtypeid[0] !== newtypeid[0] || prevtypmod[0] !== newtypmod[0]) {
    throw ereport(21, $c, 3486, 'MergeInheritedAttribute')(errcode(67141764), errmsg("inherited column \"%s\" has a type conflict", attributeName), errdetail("%s versus %s", format_type_with_typemod(prevtypeid[0], prevtypmod[0]), format_type_with_typemod(newtypeid[0], newtypmod[0])));
  }
  // Must have the same collation
  prevcollid = GetColumnDefCollation(null, prevdef, prevtypeid[0]);
  newcollid = GetColumnDefCollation(null, newdef, newtypeid[0]);
  if (prevcollid !== newcollid) {
    throw ereport(21, $c, 3500, 'MergeInheritedAttribute')(errcode(17432708), errmsg("inherited column \"%s\" has a collation conflict", attributeName), errdetail("\"%s\" versus \"%s\"", get_collation_name(prevcollid), get_collation_name(newcollid)));
  }
  // Copy/check storage parameter
  if (prevdef.storage === 0) {
    prevdef.storage = newdef.storage;
  } else if (prevdef.storage !== newdef.storage) {
    throw ereport(21, $c, 3514, 'MergeInheritedAttribute')(errcode(67141764), errmsg("inherited column \"%s\" has a storage parameter conflict", attributeName), errdetail("%s versus %s", storage_name(prevdef.storage), storage_name(newdef.storage)));
  }
  // Copy/check compression parameter
  if (prevdef.compression === null) {
    prevdef.compression = newdef.compression;
  } else if (newdef.compression !== null) {
    if (strcmp(prevdef.compression, newdef.compression) !== 0) {
      throw ereport(21, $c, 3530, 'MergeInheritedAttribute')(errcode(67141764), errmsg("column \"%s\" has a compression method conflict", attributeName), errdetail("%s versus %s", prevdef.compression, newdef.compression));
    }
  }
  // Check for GENERATED conflicts
  if (prevdef.generated !== newdef.generated) {
    throw ereport(21, $c, 3542, 'MergeInheritedAttribute')(errcode(67141764), errmsg("inherited column \"%s\" has a generation conflict", attributeName));
  }
  // Default and other constraints are handled by the caller.
  if (($n = prevdef.inhcount + 1) !== (prevdef.inhcount = toInt16($n))) {
    throw ereport(21, $c, 3553, 'MergeInheritedAttribute')(errcode(261), errmsg("too many inheritance parents"));
  }
  return prevdef;
}

/**
 * StoreCatalogInheritance
 *   Updates the system catalogs with proper inheritance information.
 *
 * supers is a list of the OIDs of the new relation's direct ancestors.
 */
export function StoreCatalogInheritance(relationId: Oid, supers: List, child_is_partition: boolean): void {
  let relation: RelationData = null;
  let seqNumber: number = 0;
  let entry: ListCell = null;
  // sanity checks
  if (supers === null) {
    return;
  }
  // Store INHERITS information in pg_inherits using direct ancestors only.
  // Also enter dependencies on the direct ancestors, and make sure they are
  // marked with relhassubclass = true.
  //
  // (Once upon a time, both direct and indirect ancestors were found here
  // and then entered into pg_ipl.  Since that catalog doesn't exist
  // anymore, there's no need to look for indirect ancestors.)
  relation = table_open(InheritsRelationId, RowExclusiveLock);
  seqNumber = 1;
  for (let entry__state = { l: supers, i: 0 } as ForEachState; entry__state.l !== null && entry__state.i < entry__state.l.length ? (entry = ListCell.at(entry__state.l.elements, entry__state.i), 1) : (entry = null, 0); entry__state.i++) {
    const parentOid: Oid = entry.oid_value;
    StoreCatalogInheritance1(relationId, parentOid, seqNumber, relation, child_is_partition);
    seqNumber++;
  }
  table_close(relation, RowExclusiveLock);
}

/**
 * Make catalog entries showing relationId as being an inheritance child
 * of parentOid.  inhRelation is the already-opened pg_inherits catalog.
 */
export function StoreCatalogInheritance1(relationId: Oid, parentOid: Oid, seqNumber: number, inhRelation: RelationData, child_is_partition: boolean): void {
  // store the pg_inherits row
  StoreSingleInheritance(relationId, parentOid, seqNumber);
  const parentobject = new ObjectAddress();
  // Store a dependency too
  parentobject.classId = RelationRelationId;
  parentobject.objectId = parentOid;
  parentobject.objectSubId = 0;
  const childobject = new ObjectAddress();
  childobject.classId = RelationRelationId;
  childobject.objectId = relationId;
  childobject.objectSubId = 0;
  recordDependencyOn(childobject, parentobject, (child_is_partition ? DEPENDENCY_AUTO : DEPENDENCY_NORMAL) >>> 0);
  // Post creation hook of this inheritance. Since object_access_hook
  // doesn't take multiple object identifiers, we relay oid of parent
  // relation using auxiliary_id argument.
  if (object_access_hook) {
    RunObjectPostAlterHook(2611, relationId, 0, parentOid, false);
  }
  // Mark the parent as having subclasses.
  SetRelationHasSubclass(parentOid, true);
}

/**
 * Look for an existing column entry with the given name.
 *
 * Returns the index (starting with 1) if attribute already exists in columns,
 * 0 if it doesn't.
 */
export function findAttrByName(attributeName: Ptr, columns: List): number {
  let lc: ListCell = null;
  let i: number = 1;
  for (let lc__state = { l: columns, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    if (strcmp(attributeName, lc.ptr_value.colname) === 0) {
      return i;
    }
    i++;
  }
  return 0;
}

/**
 * SetRelationHasSubclass
 *   Set the value of the relation's relhassubclass field in pg_class.
 *
 * It's always safe to set this field to true, because all SQL commands are
 * ready to see true and then find no children.  On the other hand, commands
 * generally assume zero children if this is false.
 *
 * Caller must hold any self-exclusive lock until end of transaction.  If the
 * new value is false, caller must have acquired that lock before reading the
 * evidence that justified the false value.  That way, it properly waits if
 * another backend is simultaneously concluding no need to change the tuple
 * (new and old values are true).
 *
 * NOTE: an important side-effect of this operation is that an SI invalidation
 * message is sent out to all backends --- including me --- causing plans
 * referencing the relation to be rebuilt with the new list of children.
 * This must happen even if we find that no change is needed in the pg_class
 * row.
 */
export function SetRelationHasSubclass(relationId: Oid, relhassubclass: boolean): void {
  let relationRelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let classtuple: FormData_pg_class = null;
  // Fetch a modifiable copy of the tuple, modify it, update pg_class.
  relationRelation = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relationId), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 3710, 'SetRelationHasSubclass')("cache lookup failed for relation %u", relationId);
  }
  classtuple = FormData_pg_class.of(GETSTRUCT(tuple));
  if (classtuple.relhassubclass !== relhassubclass) {
    classtuple.relhassubclass = relhassubclass;
    CatalogTupleUpdate(relationRelation, tuple.t_self, tuple);
  } else {
    // no need to change tuple, but force relcache rebuild anyway
    CacheInvalidateRelcacheByTuple(tuple);
  }
  heap_freetuple(tuple);
  table_close(relationRelation, RowExclusiveLock);
}

/**
 * CheckRelationTableSpaceMove
 *   Check if relation can be moved to new tablespace.
 *
 * NOTE: The caller must hold AccessExclusiveLock on the relation.
 *
 * Returns true if the relation can be moved to the new tablespace; raises
 * an error if it is not possible to do the move; returns false if the move
 * would have no effect.
 */
export function CheckRelationTableSpaceMove(rel: RelationData, newTableSpaceId: Oid): boolean {
  let oldTableSpaceId: Oid = 0;
  // No work if no change in tablespace.  Note that MyDatabaseTableSpace is
  // stored as 0.
  oldTableSpaceId = rel.rd_rel.reltablespace;
  if (newTableSpaceId === oldTableSpaceId || newTableSpaceId === MyDatabaseTableSpace && oldTableSpaceId === 0) {
    return false;
  }
  // We cannot support moving mapped relations into different tablespaces.
  // (In particular this eliminates all shared catalogs.)
  if ((rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */) && rel.rd_rel.relfilenode === 0) {
    throw ereport(21, $c, 3757, 'CheckRelationTableSpaceMove')(errcode(1088), errmsg("cannot move system relation \"%s\"", rel.rd_rel.relname.data));
  }
  // Cannot move a non-shared relation into pg_global
  if (newTableSpaceId === GLOBALTABLESPACE_OID) {
    throw ereport(21, $c, 3764, 'CheckRelationTableSpaceMove')(errcode(50856066), errmsg("only shared relations can be placed in pg_global tablespace"));
  }
  // Do not allow moving temp tables of other backends ... their local
  // buffer manager is not going to cope.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 3773, 'CheckRelationTableSpaceMove')(errcode(1088), errmsg("cannot move temporary tables of other sessions"));
  }
  return true;
}

/**
 * SetRelationTableSpace
 *   Set new reltablespace and relfilenumber in pg_class entry.
 *
 * newTableSpaceId is the new tablespace for the relation, and
 * newRelFilenumber its new filenumber.  If newRelFilenumber is
 * InvalidRelFileNumber, this field is not updated.
 *
 * NOTE: The caller must hold AccessExclusiveLock on the relation.
 *
 * The caller of this routine had better check if a relation can be
 * moved to this new tablespace by calling CheckRelationTableSpaceMove()
 * first, and is responsible for making the change visible with
 * CommandCounterIncrement().
 */
export function SetRelationTableSpace(rel: RelationData, newTableSpaceId: Oid, newRelFilenumber: RelFileNumber): void {
  let pg_class: RelationData = null;
  let tuple: HeapTupleData = null;
  let rd_rel: FormData_pg_class = null;
  const reloid: Oid = rel.rd_id;
  // Get a modifiable copy of the relation's pg_class row.
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheLockedCopy1(RELOID, ObjectIdGetDatum(reloid));
  if (tuple === null) {
    throw elog(21, $c, 3813, 'SetRelationTableSpace')("cache lookup failed for relation %u", reloid);
  }
  let otid = ItemPointerData.alloc();
  setPlain(otid, tuple.t_self, 6);
  rd_rel = FormData_pg_class.of(GETSTRUCT(tuple));
  // Update the pg_class row.
  rd_rel.reltablespace = newTableSpaceId === MyDatabaseTableSpace ? InvalidOid : newTableSpaceId;
  if (newRelFilenumber !== 0) {
    rd_rel.relfilenode = newRelFilenumber;
  }
  CatalogTupleUpdate(pg_class, otid, tuple);
  UnlockTuple(pg_class, otid, InplaceUpdateTupleLock);
  // Record dependency on tablespace.  This is only required for relations
  // that have no physical storage.
  if (!(rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */)) {
    changeDependencyOnTablespace(RelationRelationId, reloid, rd_rel.reltablespace);
  }
  heap_freetuple(tuple);
  table_close(pg_class, RowExclusiveLock);
}

/** renameatt_check      - basic sanity checks before attribute rename */
export function renameatt_check(myrelid: Oid, classform: FormData_pg_class, recursing: boolean): void {
  const relkind: number = classform.relkind;
  if (classform.reloftype !== 0 && !recursing) {
    throw ereport(21, $c, 3846, 'renameatt_check')(errcode(151027844), errmsg("cannot rename column of typed table"));
  }
  // Renaming the columns of sequences or toast tables doesn't actually
  // break anything from the system's point of view, since internal
  // references are by attnum.  But it doesn't seem right to allow users to
  // change names that are hardcoded into the system, hence the following
  // restriction.
  if (relkind !== RELKIND_RELATION && relkind !== RELKIND_VIEW && relkind !== RELKIND_MATVIEW && relkind !== RELKIND_COMPOSITE_TYPE && relkind !== RELKIND_INDEX && relkind !== RELKIND_PARTITIONED_INDEX && relkind !== RELKIND_FOREIGN_TABLE && relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 3865, 'renameatt_check')(errcode(151027844), errmsg("cannot rename columns of relation \"%s\"", classform.relname.data), errdetail_relkind_not_supported(relkind));
  }
  // permissions checking.  only the owner of a class can change its schema.
  if (!object_ownercheck(RelationRelationId, myrelid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(myrelid)), classform.relname.data);
  }
  if (!allowSystemTableMods && IsSystemClass(myrelid, classform)) {
    throw ereport(21, $c, 3878, 'renameatt_check')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", classform.relname.data));
  }
}

/**
 *   renameatt_internal    - workhorse for renameatt
 *
 * Return value is the attribute number in the 'myrelid' relation.
 */
export function renameatt_internal(myrelid: Oid, oldattname: Ptr, newattname: Ptr, recurse: boolean, recursing: boolean, expected_parents: number, behavior: DropBehavior): AttrNumber {
  let targetrelation: RelationData = null;
  let attrelation: RelationData = null;
  let atttup: HeapTupleData = null;
  let attform: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  // Grab an exclusive lock on the target table, which we will NOT release
  // until end of transaction.
  targetrelation = relation_open(myrelid, AccessExclusiveLock);
  renameatt_check(myrelid, targetrelation.rd_rel, recursing);
  // if the 'recurse' flag is set then we are supposed to rename this
  // attribute in all classes that inherit from 'relname' (as well as in
  // 'relname').
  //
  // any permissions or problems with duplicate attributes will cause the
  // whole transaction to abort, which is what we want -- all or nothing.
  if (recurse) {
    let child_oids: List = null;
    const child_numparents = [null] as Arr<List>;
    let lo: ListCell = null;
    let li: ListCell = null;
    // we need the number of parents for each child so that the recursive
    // calls to renameatt() can determine whether there are any parents
    // outside the inheritance hierarchy being processed.
    child_oids = find_all_inheritors(myrelid, AccessExclusiveLock, child_numparents);
    // find_all_inheritors does the recursive search of the inheritance
    // hierarchy, so all we have to do is process all of the relids in the
    // list that it returns.
    for (let lo__state = { l1: child_oids, l2: child_numparents[0], i: 0 } as ForBothState; (lo = lo__state.l1 !== null && lo__state.i < lo__state.l1.length ? ListCell.at(lo__state.l1.elements, lo__state.i) : null, li = lo__state.l2 !== null && lo__state.i < lo__state.l2.length ? ListCell.at(lo__state.l2.elements, lo__state.i) : null, lo !== null && li !== null); lo__state.i++) {
      const childrelid: Oid = lo.oid_value;
      const numparents: number = li.int_value;
      if (childrelid === myrelid) {
        continue;
      }
      // note we need not recurse again
      renameatt_internal(childrelid, oldattname, newattname, false, true, numparents, behavior);
    }
  } else {
    // If we are told not to recurse, there had better not be any child
    // tables; else the rename would put them out of step.
    //
    // expected_parents will only be 0 if we are not already recursing.
    if (expected_parents === 0 && find_inheritance_children(myrelid, NoLock) !== null) {
      throw ereport(21, $c, 3960, 'renameatt_internal')(errcode(101056644), errmsg("inherited column \"%s\" must be renamed in child tables too", oldattname));
    }
  }
  // rename attributes in typed tables of composite type
  if (targetrelation.rd_rel.relkind === RELKIND_COMPOSITE_TYPE) {
    let child_oids: List = null;
    let lo: ListCell = null;
    child_oids = find_typed_table_dependencies(targetrelation.rd_rel.reltype, targetrelation.rd_rel.relname.data, behavior);
    for (let lo__state = { l: child_oids, i: 0 } as ForEachState; lo__state.l !== null && lo__state.i < lo__state.l.length ? (lo = ListCell.at(lo__state.l.elements, lo__state.i), 1) : (lo = null, 0); lo__state.i++) {
      renameatt_internal(lo.oid_value, oldattname, newattname, true, true, 0, behavior);
    }
  }
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  atttup = SearchSysCacheCopyAttName(myrelid, oldattname);
  if (atttup === null) {
    throw ereport(21, $c, 3984, 'renameatt_internal')(errcode(50360452), errmsg("column \"%s\" does not exist", oldattname));
  }
  attform = FormData_pg_attribute.of(GETSTRUCT(atttup));
  attnum = attform.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 3992, 'renameatt_internal')(errcode(1088), errmsg("cannot rename system column \"%s\"", oldattname));
  }
  // if the attribute is inherited, forbid the renaming.  if this is a
  // top-level call to renameatt(), then expected_parents will be 0, so the
  // effect of this code will be to prohibit the renaming if the attribute
  // is inherited at all.  if this is a recursive call to renameatt(),
  // expected_parents will be the number of parents the current relation has
  // within the inheritance hierarchy being processed, so we'll prohibit the
  // renaming only if there are additional parents from elsewhere.
  if (attform.attinhcount > expected_parents) {
    throw ereport(21, $c, 4007, 'renameatt_internal')(errcode(101056644), errmsg("cannot rename inherited column \"%s\"", oldattname));
  }
  // new name should not already exist
  check_for_column_name_collision(targetrelation, newattname, false);
  // apply the update
  namestrcpy(attform.attname, newattname);
  CatalogTupleUpdate(attrelation, atttup.t_self, atttup);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, myrelid, attnum, 0, false);
  }
  heap_freetuple(atttup);
  table_close(attrelation, RowExclusiveLock);
  relation_close(targetrelation, NoLock); // close rel but keep lock
  return attnum;
}

/** Perform permissions and integrity checks before acquiring a relation lock. */
export function RangeVarCallbackForRenameAttribute(rv: RangeVar, relid: Oid, oldrelid: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  let form: FormData_pg_class = null;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    return; // concurrently dropped
  }
  form = FormData_pg_class.of(GETSTRUCT(tuple));
  renameatt_check(relid, form, false);
  ReleaseSysCache(tuple);
}

/**
 *   renameatt    - changes the name of an attribute in a relation
 *
 * The returned ObjectAddress is that of the renamed column.
 */
export function renameatt(stmt: RenameStmt): ObjectAddress {
  let relid: Oid = 0;
  let attnum: AttrNumber = 0;
  // lock level taken here should match renameatt_internal
  relid = RangeVarGetRelidExtended(stmt.relation, AccessExclusiveLock, (stmt.missing_ok ? RVR_MISSING_OK : 0) >>> 0, RangeVarCallbackForRenameAttribute, null);
  if (relid === 0) {
    ereport(18, $c, 4069, 'renameatt')?.(errmsg("relation \"%s\" does not exist, skipping", stmt.relation.relname));
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  attnum = renameatt_internal(relid, stmt.subname, stmt.newname, stmt.relation.inh, false, 0, stmt.behavior);
  const address = new ObjectAddress();
  // old att name
  // new att name
  // recursive?
  // recursing?
  // expected inhcount
  address.classId = 1259;
  address.objectId = relid;
  address.objectSubId = attnum;
  return address;
}

/** same logic as renameatt_internal */
export function rename_constraint_internal(myrelid: Oid, mytypid: Oid, oldconname: Ptr, newconname: Ptr, recurse: boolean, recursing: boolean, expected_parents: number): ObjectAddress {
  let targetrelation: RelationData = null;
  let constraintOid: Oid = 0;
  let tuple: HeapTupleData = null;
  let con: FormData_pg_constraint = null;
  if (mytypid) {
    constraintOid = get_domain_constraint_oid(mytypid, oldconname, false);
  } else {
    targetrelation = relation_open(myrelid, AccessExclusiveLock);
    // don't tell it whether we're recursing; we allow changing typed
    // tables here
    renameatt_check(myrelid, targetrelation.rd_rel, false);
    constraintOid = get_relation_constraint_oid(myrelid, oldconname, false);
  }
  tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(constraintOid));
  if (tuple === null) {
    throw elog(21, $c, 4128, 'rename_constraint_internal')("cache lookup failed for constraint %u", constraintOid);
  }
  con = FormData_pg_constraint.of(GETSTRUCT(tuple));
  if (myrelid !== 0 && (con.contype === CONSTRAINT_CHECK || con.contype === CONSTRAINT_NOTNULL) && !con.connoinherit) {
    if (recurse) {
      let child_oids: List = null;
      const child_numparents = [null] as Arr<List>;
      let lo: ListCell = null;
      let li: ListCell = null;
      child_oids = find_all_inheritors(myrelid, AccessExclusiveLock, child_numparents);
      for (let lo__state = { l1: child_oids, l2: child_numparents[0], i: 0 } as ForBothState; (lo = lo__state.l1 !== null && lo__state.i < lo__state.l1.length ? ListCell.at(lo__state.l1.elements, lo__state.i) : null, li = lo__state.l2 !== null && lo__state.i < lo__state.l2.length ? ListCell.at(lo__state.l2.elements, lo__state.i) : null, lo !== null && li !== null); lo__state.i++) {
        const childrelid: Oid = lo.oid_value;
        const numparents: number = li.int_value;
        if (childrelid === myrelid) {
          continue;
        }
        rename_constraint_internal(childrelid, InvalidOid, oldconname, newconname, false, true, numparents);
      }
    } else {
      if (expected_parents === 0 && find_inheritance_children(myrelid, NoLock) !== null) {
        throw ereport(21, $c, 4162, 'rename_constraint_internal')(errcode(101056644), errmsg("inherited constraint \"%s\" must be renamed in child tables too", oldconname));
      }
    }
    if (con.coninhcount > expected_parents) {
      throw ereport(21, $c, 4169, 'rename_constraint_internal')(errcode(101056644), errmsg("cannot rename inherited constraint \"%s\"", oldconname));
    }
  }
  if (con.conindid !== 0 && (con.contype === CONSTRAINT_PRIMARY || con.contype === CONSTRAINT_UNIQUE || con.contype === CONSTRAINT_EXCLUSION)) {
    // rename the index; this renames the constraint as well
    RenameRelationInternal(con.conindid, newconname, false, true);
  } else {
    RenameConstraintById(constraintOid, newconname);
  }
  const address = new ObjectAddress();
  address.classId = 2606;
  address.objectId = constraintOid;
  address.objectSubId = 0;
  ReleaseSysCache(tuple);
  if (targetrelation) {
    // Invalidate relcache so as others can see the new constraint name.
    CacheInvalidateRelcache(targetrelation);
    relation_close(targetrelation, NoLock); // close rel but keep lock
  }
  return address;
}

export function RenameConstraint(stmt: RenameStmt): ObjectAddress {
  let relid: Oid = InvalidOid;
  let typid: Oid = InvalidOid;
  if (stmt.renameType === OBJECT_DOMCONSTRAINT) {
    let rel: RelationData = null;
    let tup: HeapTupleData = null;
    typid = typenameTypeId(null, makeTypeNameFromNameList(stmt.object as any as List));
    rel = table_open(TypeRelationId, RowExclusiveLock);
    tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(typid));
    if (tup === null) {
      throw elog(21, $c, 4216, 'RenameConstraint')("cache lookup failed for type %u", typid);
    }
    checkDomainOwner(tup);
    ReleaseSysCache(tup);
    table_close(rel, NoLock);
  } else {
    // lock level taken here should match rename_constraint_internal
    relid = RangeVarGetRelidExtended(stmt.relation, AccessExclusiveLock, (stmt.missing_ok ? RVR_MISSING_OK : 0) >>> 0, RangeVarCallbackForRenameAttribute, null);
    if (relid === 0) {
      ereport(18, $c, 4230, 'RenameConstraint')?.(errmsg("relation \"%s\" does not exist, skipping", stmt.relation.relname));
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  return rename_constraint_internal(relid, typid, stmt.subname, stmt.newname, stmt.relation !== null && stmt.relation.inh, false, 0);
  // recursive?
  // recursing?
  // expected inhcount
}

/**
 * Execute ALTER TABLE/INDEX/SEQUENCE/VIEW/MATERIALIZED VIEW/FOREIGN TABLE
 * RENAME
 */
export function RenameRelation(stmt: RenameStmt): ObjectAddress {
  let is_index_stmt: boolean = stmt.renameType === OBJECT_INDEX;
  let relid: Oid = 0;
  // Grab an exclusive lock on the target table, index, sequence, view,
  // materialized view, or foreign table, which we will NOT release until
  // end of transaction.
  //
  // Lock level used here should match RenameRelationInternal, to avoid lock
  // escalation.  However, because ALTER INDEX can be used with any relation
  // type, we mustn't believe without verification.
  for (;;) {
    let lockmode: LOCKMODE = 0;
    let relkind: number = 0;
    let obj_is_index: boolean = false;
    lockmode = is_index_stmt ? ShareUpdateExclusiveLock : AccessExclusiveLock;
    relid = RangeVarGetRelidExtended(stmt.relation, lockmode, (stmt.missing_ok ? RVR_MISSING_OK : 0) >>> 0, RangeVarCallbackForAlterRelation, stmt);
    if (relid === 0) {
      ereport(18, $c, 4282, 'RenameRelation')?.(errmsg("relation \"%s\" does not exist, skipping", stmt.relation.relname));
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
    // We allow mismatched statement and object types (e.g., ALTER INDEX
    // to rename a table), but we might've used the wrong lock level.  If
    // that happens, retry with the correct lock level.  We don't bother
    // if we already acquired AccessExclusiveLock with an index, however.
    relkind = get_rel_relkind(relid);
    obj_is_index = relkind === RELKIND_INDEX || relkind === RELKIND_PARTITIONED_INDEX;
    if (obj_is_index || is_index_stmt === obj_is_index) {
      break;
    }
    UnlockRelationOid(relid, lockmode);
    is_index_stmt = obj_is_index;
  }
  // Do the work
  RenameRelationInternal(relid, stmt.newname, false, is_index_stmt);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = relid;
  address.objectSubId = 0;
  return address;
}

/** RenameRelationInternal - change the name of a relation */
export function RenameRelationInternal(myrelid: Oid, newrelname: Ptr, is_internal: boolean, is_index: boolean): void {
  let targetrelation: RelationData = null;
  let relrelation: RelationData = null; // for RELATION relation
  let reltup: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  let namespaceId: Oid = 0;
  // Grab a lock on the target relation, which we will NOT release until end
  // of transaction.  We need at least a self-exclusive lock so that
  // concurrent DDL doesn't overwrite the rename if they start updating
  // while still seeing the old version.  The lock also guards against
  // triggering relcache reloads in concurrent sessions, which might not
  // handle this information changing under them.  For indexes, we can use a
  // reduced lock level because RelationReloadIndexInfo() handles indexes
  // specially.
  targetrelation = relation_open(myrelid, is_index ? ShareUpdateExclusiveLock : AccessExclusiveLock);
  namespaceId = targetrelation.rd_rel.relnamespace;
  // Find relation's pg_class tuple, and make sure newrelname isn't in use.
  relrelation = table_open(RelationRelationId, RowExclusiveLock);
  reltup = SearchSysCacheLockedCopy1(RELOID, ObjectIdGetDatum(myrelid));
  if (reltup === null) { // shouldn't happen
    throw elog(21, $c, 4345, 'RenameRelationInternal')("cache lookup failed for relation %u", myrelid);
  }
  let otid = ItemPointerData.alloc();
  setPlain(otid, reltup.t_self, 6);
  relform = FormData_pg_class.of(GETSTRUCT(reltup));
  if (get_relname_relid(newrelname, namespaceId) !== InvalidOid) {
    throw ereport(21, $c, 4350, 'RenameRelationInternal')(errcode(117571716), errmsg("relation \"%s\" already exists", newrelname));
  }
  // RenameRelation is careful not to believe the caller's idea of the
  // relation kind being handled.  We don't have to worry about this, but
  // let's not be totally oblivious to it.  We can process an index as
  // not-an-index, but not the other way around.
  // Update pg_class tuple with new relname.  (Scribbling on reltup is OK
  // because it's a copy...)
  namestrcpy(relform.relname, newrelname);
  CatalogTupleUpdate(relrelation, otid, reltup);
  UnlockTuple(relrelation, otid, InplaceUpdateTupleLock);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, myrelid, 0, 0, is_internal);
  }
  heap_freetuple(reltup);
  table_close(relrelation, RowExclusiveLock);
  // Also rename the associated type, if any.
  if (targetrelation.rd_rel.reltype !== 0) {
    RenameTypeInternal(targetrelation.rd_rel.reltype, newrelname, namespaceId);
  }
  // Also rename the associated constraint, if any.
  if (targetrelation.rd_rel.relkind === RELKIND_INDEX || targetrelation.rd_rel.relkind === RELKIND_PARTITIONED_INDEX) {
    const constraintId: Oid = get_index_constraint(myrelid);
    if (constraintId !== 0) {
      RenameConstraintById(constraintId, newrelname);
    }
  }
  // Close rel, but keep lock!
  relation_close(targetrelation, NoLock);
}

/** ResetRelRewrite - reset relrewrite */
export function ResetRelRewrite(myrelid: Oid): void {
  let relrelation: RelationData = null; // for RELATION relation
  let reltup: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  // Find relation's pg_class tuple.
  relrelation = table_open(RelationRelationId, RowExclusiveLock);
  reltup = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(myrelid), 0, 0, 0);
  if (reltup === null) { // shouldn't happen
    throw elog(21, $c, 4422, 'ResetRelRewrite')("cache lookup failed for relation %u", myrelid);
  }
  relform = FormData_pg_class.of(GETSTRUCT(reltup));
  // Update pg_class tuple.
  relform.relrewrite = InvalidOid;
  CatalogTupleUpdate(relrelation, reltup.t_self, reltup);
  heap_freetuple(reltup);
  table_close(relrelation, RowExclusiveLock);
}

/**
 * Disallow ALTER TABLE (and similar commands) when the current backend has
 * any open reference to the target table besides the one just acquired by
 * the calling command; this implies there's an open cursor or active plan.
 * We need this check because our lock doesn't protect us against stomping
 * on our own foot, only other people's feet!
 *
 * For ALTER TABLE, the only case known to cause serious trouble is ALTER
 * COLUMN TYPE, and some changes are obviously pretty benign, so this could
 * possibly be relaxed to only error out for certain types of alterations.
 * But the use-case for allowing any of these things is not obvious, so we
 * won't work hard at it for now.
 *
 * We also reject these commands if there are any pending AFTER trigger events
 * for the rel.  This is certainly necessary for the rewriting variants of
 * ALTER TABLE, because they don't preserve tuple TIDs and so the pending
 * events would try to fetch the wrong tuples.  It might be overly cautious
 * in other cases, but again it seems better to err on the side of paranoia.
 *
 * REINDEX calls this with "rel" referencing the index to be rebuilt; here
 * we are worried about active indexscans on the index.  The trigger-event
 * check can be skipped, since we are doing no damage to the parent table.
 *
 * The statement name (eg, "ALTER TABLE") is passed for use in error messages.
 */
export function CheckTableNotInUse(rel: RelationData, stmt: Ptr): void {
  let expected_refcnt: number = 0;
  expected_refcnt = rel.rd_isnailed ? 2 : 1;
  if (rel.rd_refcnt !== expected_refcnt) {
    throw ereport(21, $c, 4468, 'CheckTableNotInUse')(errcode(100663621), errmsg("cannot %s \"%s\" because it is being used by active queries in this session", stmt, rel.rd_rel.relname.data));
  }
  // translator: first %s is a SQL command, eg ALTER TABLE
  if (rel.rd_rel.relkind !== RELKIND_INDEX && rel.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX && AfterTriggerPendingOnRel(rel.rd_id)) {
    throw ereport(21, $c, 4477, 'CheckTableNotInUse')(errcode(100663621), errmsg("cannot %s \"%s\" because it has pending trigger events", stmt, rel.rd_rel.relname.data));
  }
  // translator: first %s is a SQL command, eg ALTER TABLE
}

/**
 * CheckAlterTableIsSafe
 *   Verify that it's safe to allow ALTER TABLE on this relation.
 *
 * This consists of CheckTableNotInUse() plus a check that the relation
 * isn't another session's temp table.  We must split out the temp-table
 * check because there are callers of CheckTableNotInUse() that don't want
 * that, notably DROP TABLE.  (We must allow DROP or we couldn't clean out
 * an orphaned temp schema.)  Compare truncate_check_activity().
 */
export function CheckAlterTableIsSafe(rel: RelationData): void {
  // Don't allow ALTER on temp tables of other backends.  Their local buffer
  // manager is not going to cope if we need to change the table's contents.
  // Even if we don't, there may be optimizations that assume temp tables
  // aren't subject to such interference.
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 4504, 'CheckAlterTableIsSafe')(errcode(1088), errmsg("cannot alter temporary tables of other sessions"));
  }
  // Also check for active uses of the relation in the current transaction,
  // including open scans and pending AFTER trigger events.
  CheckTableNotInUse(rel, $("ALTER TABLE"));
}

/**
 * AlterTableLookupRelation
 *   Look up, and lock, the OID for the relation named by an alter table
 *   statement.
 */
export function AlterTableLookupRelation(stmt: AlterTableStmt, lockmode: LOCKMODE): Oid {
  return RangeVarGetRelidExtended(stmt.relation, lockmode, (stmt.missing_ok ? RVR_MISSING_OK : 0) >>> 0, RangeVarCallbackForAlterRelation, stmt);
}

/**
 * AlterTable
 *   Execute ALTER TABLE, which can be a list of subcommands
 *
 * ALTER TABLE is performed in three phases:
 *   1. Examine subcommands and perform pre-transformation checking.
 *   2. Validate and transform subcommands, and update system catalogs.
 *   3. Scan table(s) to check new constraints, and optionally recopy
 *      the data into new table(s).
 * Phase 3 is not performed unless one or more of the subcommands requires
 * it.  The intention of this design is to allow multiple independent
 * updates of the table schema to be performed with only one pass over the
 * data.
 *
 * ATPrepCmd performs phase 1.  A "work queue" entry is created for
 * each table to be affected (there may be multiple affected tables if the
 * commands traverse a table inheritance hierarchy).  Also we do preliminary
 * validation of the subcommands.  Because earlier subcommands may change
 * the catalog state seen by later commands, there are limits to what can
 * be done in this phase.  Generally, this phase acquires table locks,
 * checks permissions and relkind, and recurses to find child tables.
 *
 * ATRewriteCatalogs performs phase 2 for each affected table.
 * Certain subcommands need to be performed before others to avoid
 * unnecessary conflicts; for example, DROP COLUMN should come before
 * ADD COLUMN.  Therefore phase 1 divides the subcommands into multiple
 * lists, one for each logical "pass" of phase 2.
 *
 * ATRewriteTables performs phase 3 for those tables that need it.
 *
 * For most subcommand types, phases 2 and 3 do no explicit recursion,
 * since phase 1 already does it.  However, for certain subcommand types
 * it is only possible to determine how to recurse at phase 2 time; for
 * those cases, phase 1 sets the cmd->recurse flag.
 *
 * Thanks to the magic of MVCC, an error anywhere along the way rolls back
 * the whole operation; we don't have to do anything special to clean up.
 *
 * The caller must lock the relation, with an appropriate lock level
 * for the subcommands requested, using AlterTableGetLockLevel(stmt->cmds)
 * or higher. We pass the lock level down
 * so that we can apply it recursively to inherited tables. Note that the
 * lock level we want as we recurse might well be higher than required for
 * that specific subcommand. So we pass down the overall lock requirement,
 * rather than reassess it at lower levels.
 *
 * The caller also provides a "context" which is to be passed back to
 * utility.c when we need to execute a subcommand such as CREATE INDEX.
 * Some of the fields therein, such as the relid, are used here as well.
 */
export function AlterTable(stmt: AlterTableStmt, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  let rel: RelationData = null;
  // Caller is required to provide an adequate lock.
  rel = relation_open(context.relid, NoLock);
  CheckAlterTableIsSafe(rel);
  ATController(stmt, rel, stmt.cmds, stmt.relation.inh, lockmode, context);
}

/**
 * AlterTableInternal
 *
 * ALTER TABLE with target specified by OID
 *
 * We do not reject if the relation is already open, because it's quite
 * likely that one or more layers of caller have it open.  That means it
 * is unsafe to use this entry point for alterations that could break
 * existing query plans.  On the assumption it's not used for such, we
 * don't have to reject pending AFTER triggers, either.
 *
 * Also, since we don't have an AlterTableUtilityContext, this cannot be
 * used for any subcommand types that require parse transformation or
 * could generate subcommands that have to be passed to ProcessUtility.
 */
export function AlterTableInternal(relid: Oid, cmds: List, recurse: boolean): void {
  let rel: RelationData = null;
  const lockmode: LOCKMODE = AlterTableGetLockLevel(cmds);
  rel = relation_open(relid, lockmode);
  EventTriggerAlterTableRelid(relid);
  ATController(null, rel, cmds, recurse, lockmode, null);
}

/**
 * AlterTableGetLockLevel
 *
 * Sets the overall lock level required for the supplied list of subcommands.
 * Policy for doing this set according to needs of AlterTable(), see
 * comments there for overall explanation.
 *
 * Function is called before and after parsing, so it must give same
 * answer each time it is called. Some subcommands are transformed
 * into other subcommand types, so the transform must never be made to a
 * lower lock level than previously assigned. All transforms are noted below.
 *
 * Since this is called before we lock the table we cannot use table metadata
 * to influence the type of lock we acquire.
 *
 * There should be no lockmodes hardcoded into the subcommand functions. All
 * lockmode decisions for ALTER TABLE are made here only. The one exception is
 * ALTER TABLE RENAME which is treated as a different statement type T_RenameStmt
 * and does not travel through this section of code and cannot be combined with
 * any of the subcommands given here.
 *
 * Note that Hot Standby only knows about AccessExclusiveLocks on the primary
 * so any changes that might affect SELECTs running on standbys need to use
 * AccessExclusiveLocks even if you think a lesser lock would do, unless you
 * have a solution for that also.
 *
 * Also note that pg_dump uses only an AccessShareLock, meaning that anything
 * that takes a lock less than AccessExclusiveLock can change object definitions
 * while pg_dump is running. Be careful to check that the appropriate data is
 * derived by pg_dump using an MVCC snapshot, rather than syscache lookups,
 * otherwise we might end up with an inconsistent dump that can't restore.
 */
export function AlterTableGetLockLevel(cmds: List): LOCKMODE {
  // This only works if we read catalog tables using MVCC snapshots.
  let lcmd: ListCell = null;
  let lockmode: LOCKMODE = ShareUpdateExclusiveLock;
  for (let lcmd__state = { l: cmds, i: 0 } as ForEachState; lcmd__state.l !== null && lcmd__state.i < lcmd__state.l.length ? (lcmd = ListCell.at(lcmd__state.l.elements, lcmd__state.i), 1) : (lcmd = null, 0); lcmd__state.i++) {
    const cmd: AlterTableCmd = lcmd.ptr_value;
    let cmd_lockmode: LOCKMODE = AccessExclusiveLock; // default for compiler
    switch (cmd.subtype) {
      // These subcommands rewrite the heap, so require full locks.
      case AT_AddColumn:
      // may rewrite heap, in some cases and visible
      // to SELECT
      case AT_SetAccessMethod: // must rewrite heap
      case AT_SetTableSpace: // must rewrite heap
      case AT_AlterColumnType: // must rewrite heap
        cmd_lockmode = AccessExclusiveLock;
        break;
      // These subcommands may require addition of toast tables. If
      // we add a toast table to a table currently being scanned, we
      // might miss data added to the new toast table by concurrent
      // insert transactions.
      case AT_SetStorage:
        // may add toast tables, see
        // ATRewriteCatalogs()
        cmd_lockmode = AccessExclusiveLock;
        break;
      // Removing constraints can affect SELECTs that have been
      // optimized assuming the constraint holds true. See also
      // CloneFkReferenced.
      case AT_DropConstraint: // as DROP INDEX
      case AT_DropNotNull: // may change some SQL plans
        cmd_lockmode = AccessExclusiveLock;
        break;
      // Subcommands that may be visible to concurrent SELECTs
      case AT_DropColumn: // change visible to SELECT
      case AT_AddColumnToView: // CREATE VIEW
      case AT_DropOids: // used to equiv to DropColumn
      case AT_EnableAlwaysRule: // may change SELECT rules
      case AT_EnableReplicaRule: // may change SELECT rules
      case AT_EnableRule: // may change SELECT rules
      case AT_DisableRule: // may change SELECT rules
        cmd_lockmode = AccessExclusiveLock;
        break;
      // Changing owner may remove implicit SELECT privileges
      case AT_ChangeOwner: // change visible to SELECT
        cmd_lockmode = AccessExclusiveLock;
        break;
      // Changing foreign table options may affect optimization.
      case AT_GenericOptions:
      case AT_AlterColumnGenericOptions:
        cmd_lockmode = AccessExclusiveLock;
        break;
      // These subcommands affect write operations only.
      case AT_EnableTrig:
      case AT_EnableAlwaysTrig:
      case AT_EnableReplicaTrig:
      case AT_EnableTrigAll:
      case AT_EnableTrigUser:
      case AT_DisableTrig:
      case AT_DisableTrigAll:
      case AT_DisableTrigUser:
        cmd_lockmode = ShareRowExclusiveLock;
        break;
      // These subcommands affect write operations only. XXX
      // Theoretically, these could be ShareRowExclusiveLock.
      case AT_ColumnDefault:
      case AT_CookedColumnDefault:
      case AT_AlterConstraint:
      case AT_AddIndex: // from ADD CONSTRAINT
      case AT_AddIndexConstraint:
      case AT_ReplicaIdentity:
      case AT_SetNotNull:
      case AT_EnableRowSecurity:
      case AT_DisableRowSecurity:
      case AT_ForceRowSecurity:
      case AT_NoForceRowSecurity:
      case AT_AddIdentity:
      case AT_DropIdentity:
      case AT_SetIdentity:
      case AT_SetExpression:
      case AT_DropExpression:
      case AT_SetCompression:
        cmd_lockmode = AccessExclusiveLock;
        break;
      case AT_AddConstraint:
      case AT_ReAddConstraint: // becomes AT_AddConstraint
      case AT_ReAddDomainConstraint: // becomes AT_AddConstraint
        if (cmd.def.type === T_Constraint) {
          const con: Constraint = cmd.def as any as Constraint;
          switch (con.contype) {
            case CONSTR_EXCLUSION:
            case CONSTR_PRIMARY:
            case CONSTR_UNIQUE:
              // Cases essentially the same as CREATE INDEX. We
              // could reduce the lock strength to ShareLock if
              // we can work out how to allow concurrent catalog
              // updates. XXX Might be set down to
              // ShareRowExclusiveLock but requires further
              // analysis.
              cmd_lockmode = AccessExclusiveLock;
              break;
            case CONSTR_FOREIGN:
              // We add triggers to both tables when we add a
              // Foreign Key, so the lock level must be at least
              // as strong as CREATE TRIGGER.
              cmd_lockmode = ShareRowExclusiveLock;
              break;
            default:
              cmd_lockmode = AccessExclusiveLock;
          }
        }
        break;
      // These subcommands affect inheritance behaviour. Queries
      // started before us will continue to see the old inheritance
      // behaviour, while queries started after we commit will see
      // new behaviour. No need to prevent reads or writes to the
      // subtable while we hook it up though. Changing the TupDesc
      // may be a problem, so keep highest lock.
      case AT_AddInherit:
      case AT_DropInherit:
        cmd_lockmode = AccessExclusiveLock;
        break;
      // These subcommands affect implicit row type conversion. They
      // have affects similar to CREATE/DROP CAST on queries. don't
      // provide for invalidating parse trees as a result of such
      // changes, so we keep these at AccessExclusiveLock.
      case AT_AddOf:
      case AT_DropOf:
        cmd_lockmode = AccessExclusiveLock;
        break;
      // Only used by CREATE OR REPLACE VIEW which must conflict
      // with an SELECTs currently using the view.
      case AT_ReplaceRelOptions:
        cmd_lockmode = AccessExclusiveLock;
        break;
      // These subcommands affect general strategies for performance
      // and maintenance, though don't change the semantic results
      // from normal data reads and writes. Delaying an ALTER TABLE
      // behind currently active writes only delays the point where
      // the new strategy begins to take effect, so there is no
      // benefit in waiting. In this case the minimum restriction
      // applies: we don't currently allow concurrent catalog
      // updates.
      case AT_SetStatistics: // Uses MVCC in getTableAttrs()
      case AT_ClusterOn: // Uses MVCC in getIndexes()
      case AT_DropCluster: // Uses MVCC in getIndexes()
      case AT_SetOptions: // Uses MVCC in getTableAttrs()
      case AT_ResetOptions: // Uses MVCC in getTableAttrs()
        cmd_lockmode = ShareUpdateExclusiveLock;
        break;
      case AT_SetLogged:
      case AT_SetUnLogged:
        cmd_lockmode = AccessExclusiveLock;
        break;
      case AT_ValidateConstraint: // Uses MVCC in getConstraints()
        cmd_lockmode = ShareUpdateExclusiveLock;
        break;
      // Rel options are more complex than first appears. Options
      // are set here for tables, views and indexes; for historical
      // reasons these can all be used with ALTER TABLE, so we can't
      // decide between them using the basic grammar.
      case AT_SetRelOptions:
      // Uses MVCC in getIndexes() and
      // getTables()
      case AT_ResetRelOptions:
        // Uses MVCC in getIndexes() and
        // getTables()
        cmd_lockmode = AlterTableGetRelOptionsLockLevel(cmd.def as any as List);
        break;
      case AT_AttachPartition:
        cmd_lockmode = ShareUpdateExclusiveLock;
        break;
      case AT_DetachPartition:
        if ((cmd.def as any as PartitionCmd).concurrent) {
          cmd_lockmode = ShareUpdateExclusiveLock;
        } else {
          cmd_lockmode = AccessExclusiveLock;
        }
        break;
      case AT_DetachPartitionFinalize:
        cmd_lockmode = ShareUpdateExclusiveLock;
        break;
      default: // oops
        throw elog(21, $c, 4894, 'AlterTableGetLockLevel')("unrecognized alter table type: %d", cmd.subtype | 0);
        break;
    }
    // Take the greatest lockmode from any subcommand
    if (cmd_lockmode > lockmode) {
      lockmode = cmd_lockmode;
    }
  }
  return lockmode;
}

/**
 * ATController provides top level control over the phases.
 *
 * parsetree is passed in to allow it to be passed to event triggers
 * when requested.
 */
export function ATController(parsetree: AlterTableStmt, rel: RelationData, cmds: List, recurse: boolean, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  const wqueue = [null] as Arr<List>;
  let lcmd: ListCell = null;
  // Phase 1: preliminary examination of commands, create work queue
  for (let lcmd__state = { l: cmds, i: 0 } as ForEachState; lcmd__state.l !== null && lcmd__state.i < lcmd__state.l.length ? (lcmd = ListCell.at(lcmd__state.l.elements, lcmd__state.i), 1) : (lcmd = null, 0); lcmd__state.i++) {
    const cmd: AlterTableCmd = lcmd.ptr_value;
    ATPrepCmd(wqueue, rel, cmd, recurse, false, lockmode, context);
  }
  // Close the relation, but keep lock until commit
  relation_close(rel, NoLock);
  // Phase 2: update system catalogs
  ATRewriteCatalogs(wqueue, lockmode, context);
  // Phase 3: scan/rewrite tables as needed, and run afterStmts
  ATRewriteTables(parsetree, wqueue, lockmode, context);
}

/**
 * ATPrepCmd
 *
 * Traffic cop for ALTER TABLE Phase 1 operations, including simple
 * recursion and permission checks.
 *
 * Caller must have acquired appropriate lock type on relation already.
 * This lock should be held until commit.
 */
export function ATPrepCmd(wqueue: Arr<List>, rel: RelationData, cmd: AlterTableCmd, recurse: boolean, recursing: boolean, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  let tab: AlteredTableInfo = null;
  let pass: number = 4294967295;
  // Find or create work queue entry for this table
  tab = ATGetQueueEntry(wqueue, rel);
  // Disallow any ALTER TABLE other than ALTER TABLE DETACH FINALIZE on
  // partitions that are pending detach.
  if (rel.rd_rel.relispartition && cmd.subtype !== AT_DetachPartitionFinalize && PartitionHasPendingDetach(rel.rd_id)) {
    throw ereport(21, $c, 4968, 'ATPrepCmd')(errcode(325), errmsg("cannot alter partition \"%s\" with an incomplete detach", rel.rd_rel.relname.data), errhint("Use ALTER TABLE ... DETACH PARTITION ... FINALIZE to complete the pending detach operation."));
  }
  // Copy the original subcommand for each table, so we can scribble on it.
  // This avoids conflicts when different child tables need to make
  // different parse transformations (for example, the same column may have
  // different column numbers in different children).
  cmd = copyObjectImpl(cmd);
  // Do permissions and relkind checking, recursion to child tables if
  // needed, and any additional phase-1 processing needed.  (But beware of
  // adding any processing that looks at table details that another
  // subcommand could change.  In some cases we reject multiple subcommands
  // that could try to change the same state in contrary ways.)
  switch (cmd.subtype) {
    case AT_AddColumn: // ADD COLUMN
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_COMPOSITE_TYPE | ATT_FOREIGN_TABLE);
      ATPrepAddColumn(wqueue, rel, recurse, recursing, false, cmd, lockmode, context);
      // Recursion occurs during execution phase
      pass = AT_PASS_ADD_COL;
      break;
    case AT_AddColumnToView: // add column via CREATE OR REPLACE VIEW
      ATSimplePermissions(cmd.subtype, rel, ATT_VIEW);
      ATPrepAddColumn(wqueue, rel, recurse, recursing, true, cmd, lockmode, context);
      // Recursion occurs during execution phase
      pass = AT_PASS_ADD_COL;
      break;
    case AT_ColumnDefault: // ALTER COLUMN DEFAULT
      // We allow defaults on views so that INSERT into a view can have
      // default-ish behavior.  This works because the rewriter
      // substitutes default values into INSERTs before it expands
      // rules.
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_VIEW | ATT_FOREIGN_TABLE);
      ATSimpleRecursion(wqueue, rel, cmd, recurse, lockmode, context);
      // No command-specific prep needed
      pass = (cmd.def ? AT_PASS_ADD_OTHERCONSTR : AT_PASS_DROP) >>> 0;
      break;
    case AT_CookedColumnDefault: // add a pre-cooked default
      // This is currently used only in CREATE TABLE
      // (so the permission check really isn't necessary)
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      // This command never recurses
      pass = AT_PASS_ADD_OTHERCONSTR;
      break;
    case AT_AddIdentity:
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_VIEW | ATT_FOREIGN_TABLE);
      // Set up recursion for phase 2; no other prep needed
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_ADD_OTHERCONSTR;
      break;
    case AT_SetIdentity:
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_VIEW | ATT_FOREIGN_TABLE);
      // Set up recursion for phase 2; no other prep needed
      if (recurse) {
        cmd.recurse = true;
      }
      // This should run after AddIdentity, so do it in MISC pass
      pass = AT_PASS_MISC;
      break;
    case AT_DropIdentity:
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_VIEW | ATT_FOREIGN_TABLE);
      // Set up recursion for phase 2; no other prep needed
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_DROP;
      break;
    case AT_DropNotNull: // ALTER COLUMN DROP NOT NULL
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      // Set up recursion for phase 2; no other prep needed
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_DROP;
      break;
    case AT_SetNotNull: // ALTER COLUMN SET NOT NULL
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      // Set up recursion for phase 2; no other prep needed
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_COL_ATTRS;
      break;
    case AT_SetExpression: // ALTER COLUMN SET EXPRESSION
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      ATSimpleRecursion(wqueue, rel, cmd, recurse, lockmode, context);
      pass = AT_PASS_SET_EXPRESSION;
      break;
    case AT_DropExpression: // ALTER COLUMN DROP EXPRESSION
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      ATSimpleRecursion(wqueue, rel, cmd, recurse, lockmode, context);
      ATPrepDropExpression(rel, cmd, recurse, recursing, lockmode);
      pass = AT_PASS_DROP;
      break;
    case AT_SetStatistics: // ALTER COLUMN SET STATISTICS
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW | ATT_INDEX | ATT_PARTITIONED_INDEX | ATT_FOREIGN_TABLE);
      ATSimpleRecursion(wqueue, rel, cmd, recurse, lockmode, context);
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_SetOptions: // ALTER COLUMN SET ( options )
    case AT_ResetOptions: // ALTER COLUMN RESET ( options )
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW | ATT_FOREIGN_TABLE);
      // This command never recurses
      pass = AT_PASS_MISC;
      break;
    case AT_SetStorage: // ALTER COLUMN SET STORAGE
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW | ATT_FOREIGN_TABLE);
      ATSimpleRecursion(wqueue, rel, cmd, recurse, lockmode, context);
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_SetCompression: // ALTER COLUMN SET COMPRESSION
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW);
      // This command never recurses
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_DropColumn: // DROP COLUMN
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_COMPOSITE_TYPE | ATT_FOREIGN_TABLE);
      ATPrepDropColumn(wqueue, rel, recurse, recursing, cmd, lockmode, context);
      // Recursion occurs during execution phase
      pass = AT_PASS_DROP;
      break;
    case AT_AddIndex: // ADD INDEX
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE);
      // This command never recurses
      // No command-specific prep needed
      pass = AT_PASS_ADD_INDEX;
      break;
    case AT_AddConstraint: // ADD CONSTRAINT
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      if (recurse) {
        // recurses at exec time; lock descendants and set flag
        find_all_inheritors(rel.rd_id, lockmode, null);
        cmd.recurse = true;
      }
      pass = AT_PASS_ADD_CONSTR;
      break;
    case AT_AddIndexConstraint: // ADD CONSTRAINT USING INDEX
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE);
      // This command never recurses
      // No command-specific prep needed
      pass = AT_PASS_ADD_INDEXCONSTR;
      break;
    case AT_DropConstraint: // DROP CONSTRAINT
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      ATCheckPartitionsNotInUse(rel, lockmode);
      // Other recursion occurs during execution phase
      // No command-specific prep needed except saving recurse flag
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_DROP;
      break;
    case AT_AlterColumnType: // ALTER COLUMN TYPE
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_COMPOSITE_TYPE | ATT_FOREIGN_TABLE);
      // See comments for ATPrepAlterColumnType
      cmd = ATParseTransformCmd(wqueue, tab, rel, cmd, recurse, lockmode, 4294967295, context);
      // Performs own recursion
      ATPrepAlterColumnType(wqueue, tab, rel, recurse, recursing, cmd, lockmode, context);
      pass = AT_PASS_ALTER_TYPE;
      break;
    case AT_AlterColumnGenericOptions:
      ATSimplePermissions(cmd.subtype, rel, ATT_FOREIGN_TABLE);
      // This command never recurses
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_ChangeOwner: // ALTER OWNER
      // This command never recurses
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_ClusterOn: // CLUSTER ON
    case AT_DropCluster: // SET WITHOUT CLUSTER
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_MATVIEW);
      // These commands never recurse
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_SetLogged: // SET LOGGED
    case AT_SetUnLogged: // SET UNLOGGED
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_SEQUENCE);
      if (tab.chgPersistence) {
        throw ereport(21, $c, 5196, 'ATPrepCmd')(errcode(1088), errmsg("cannot change persistence setting twice"));
      }
      ATPrepChangePersistence(tab, rel, cmd.subtype === AT_SetLogged);
      pass = AT_PASS_MISC;
      break;
    case AT_DropOids: // SET WITHOUT OIDS
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      pass = AT_PASS_DROP;
      break;
    case AT_SetAccessMethod: // SET ACCESS METHOD
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW);
      // check if another access method change was already requested
      if (tab.chgAccessMethod) {
        throw ereport(21, $c, 5213, 'ATPrepCmd')(errcode(1088), errmsg("cannot have multiple SET ACCESS METHOD subcommands"));
      }
      ATPrepSetAccessMethod(tab, rel, cmd.name);
      pass = AT_PASS_MISC; // does not matter; no work in Phase 2
      break;
    case AT_SetTableSpace: // SET TABLESPACE
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW | ATT_INDEX | ATT_PARTITIONED_INDEX);
      // This command never recurses
      ATPrepSetTableSpace(tab, rel, cmd.name, lockmode);
      pass = AT_PASS_MISC; // doesn't actually matter
      break;
    case AT_SetRelOptions: // SET (...)
    case AT_ResetRelOptions: // RESET (...)
    case AT_ReplaceRelOptions: // reset them all, then set just these
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_VIEW | ATT_MATVIEW | ATT_INDEX);
      // This command never recurses
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_AddInherit: // INHERIT
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_FOREIGN_TABLE);
      // This command never recurses
      ATPrepChangeInherit(rel);
      pass = AT_PASS_MISC;
      break;
    case AT_DropInherit: // NO INHERIT
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_FOREIGN_TABLE);
      // This command never recurses
      ATPrepChangeInherit(rel);
      pass = AT_PASS_MISC;
      break;
    case AT_AlterConstraint: // ALTER CONSTRAINT
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE);
      // Recursion occurs during execution phase
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_MISC;
      break;
    case AT_ValidateConstraint: // VALIDATE CONSTRAINT
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      // Recursion occurs during execution phase
      // No command-specific prep needed except saving recurse flag
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_MISC;
      break;
    case AT_ReplicaIdentity: // REPLICA IDENTITY ...
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_MATVIEW);
      pass = AT_PASS_MISC;
      // This command never recurses
      // No command-specific prep needed
      break;
    case AT_EnableTrig: // ENABLE TRIGGER variants
    case AT_EnableAlwaysTrig:
    case AT_EnableReplicaTrig:
    case AT_EnableTrigAll:
    case AT_EnableTrigUser:
    case AT_DisableTrig: // DISABLE TRIGGER variants
    case AT_DisableTrigAll:
    case AT_DisableTrigUser:
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
      // Set up recursion for phase 2; no other prep needed
      if (recurse) {
        cmd.recurse = true;
      }
      pass = AT_PASS_MISC;
      break;
    case AT_EnableRule: // ENABLE/DISABLE RULE variants
    case AT_EnableAlwaysRule:
    case AT_EnableReplicaRule:
    case AT_DisableRule:
    case AT_AddOf: // OF
    case AT_DropOf: // NOT OF
    case AT_EnableRowSecurity:
    case AT_DisableRowSecurity:
    case AT_ForceRowSecurity:
    case AT_NoForceRowSecurity:
      ATSimplePermissions(cmd.subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE);
      // These commands never recurse
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_GenericOptions:
      ATSimplePermissions(cmd.subtype, rel, ATT_FOREIGN_TABLE);
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_AttachPartition:
      ATSimplePermissions(cmd.subtype, rel, ATT_PARTITIONED_TABLE | ATT_PARTITIONED_INDEX);
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_DetachPartition:
      ATSimplePermissions(cmd.subtype, rel, ATT_PARTITIONED_TABLE);
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    case AT_DetachPartitionFinalize:
      ATSimplePermissions(cmd.subtype, rel, ATT_PARTITIONED_TABLE);
      // No command-specific prep needed
      pass = AT_PASS_MISC;
      break;
    default: // oops
      throw elog(21, $c, 5328, 'ATPrepCmd')("unrecognized alter table type: %d", cmd.subtype | 0);
      pass = 4294967295; // keep compiler quiet
      break;
  }
  // Add the subcommand to the appropriate list for phase 2
  tab.subcmds[pass] = lappend(tab.subcmds[pass], cmd);
}

/**
 * ATRewriteCatalogs
 *
 * Traffic cop for ALTER TABLE Phase 2 operations.  Subcommands are
 * dispatched in a "safe" execution order (designed to avoid unnecessary
 * conflicts).
 */
export function ATRewriteCatalogs(wqueue: Arr<List>, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  let ltab: ListCell = null;
  // We process all the tables "in parallel", one pass at a time.  This is
  // needed because we may have to propagate work from one table to another
  // (specifically, ALTER TYPE on a foreign key's PK has to dispatch the
  // re-adding of the foreign key constraint to the other table).  Work can
  // only be propagated into later passes, however.
  for (let pass: number = 0; (pass | 0) < AT_NUM_PASSES; pass++) {
    // Go through each table that needs to be processed
    for (let ltab__state = { l: wqueue[0], i: 0 } as ForEachState; ltab__state.l !== null && ltab__state.i < ltab__state.l.length ? (ltab = ListCell.at(ltab__state.l.elements, ltab__state.i), 1) : (ltab = null, 0); ltab__state.i++) {
      const tab: AlteredTableInfo = ltab.ptr_value;
      const subcmds: List = tab.subcmds[pass];
      let lcmd: ListCell = null;
      if (subcmds === null) {
        continue;
      }
      // Open the relation and store it in tab.  This allows subroutines
      // close and reopen, if necessary.  Appropriate lock was obtained
      // by phase 1, needn't get it again.
      tab.rel = relation_open(tab.relid, NoLock);
      for (let lcmd__state = { l: subcmds, i: 0 } as ForEachState; lcmd__state.l !== null && lcmd__state.i < lcmd__state.l.length ? (lcmd = ListCell.at(lcmd__state.l.elements, lcmd__state.i), 1) : (lcmd = null, 0); lcmd__state.i++) {
        ATExecCmd(wqueue, tab, lcmd.ptr_value, lockmode, pass, context);
      }
      // For ADD PRIMARY KEY without USING INDEX, queue any required NOT
      // NULL constraints after transforming all explicit constraints.
      // This lets a named NOT NULL constraint take precedence
      // regardless of subcommand order. USING INDEX is handled during
      // transformation.
      if ((pass | 0) === AT_PASS_ADD_CONSTR) {
        {
          let cmd: AlterTableCmd = null;
          let cmd__outerloop: AlterTableCmd = intPtr(1);
          for (; cmd__outerloop; cmd__outerloop = null) {
            for (let cmd__state = { l: subcmds, i: 0 } as ForEachState; cmd__state.l !== null && cmd__state.i < cmd__state.l.length && (cmd = ListCell.at(cmd__state.l.elements, cmd__state.i).ptr_value, true); cmd__state.i++) {
              ATPrepAddPrimaryKey(tab, tab.rel, cmd, lockmode);
            }
          }
        }
      }
      // After the ALTER TYPE or SET EXPRESSION pass, do cleanup work
      // (this is not done in ATExecAlterColumnType since it should be
      // done only once if multiple columns of a table are altered).
      if ((pass | 0) === AT_PASS_ALTER_TYPE || (pass | 0) === AT_PASS_SET_EXPRESSION) {
        ATPostAlterTypeCleanup(wqueue, tab, lockmode);
      }
      if (tab.rel) {
        relation_close(tab.rel, NoLock);
        tab.rel = null;
      }
    }
  }
  // Check to see if a toast table must be added.
  for (let ltab__state = { l: wqueue[0], i: 0 } as ForEachState; ltab__state.l !== null && ltab__state.i < ltab__state.l.length ? (ltab = ListCell.at(ltab__state.l.elements, ltab__state.i), 1) : (ltab = null, 0); ltab__state.i++) {
    const tab: AlteredTableInfo = ltab.ptr_value;
    // If the table is source table of ATTACH PARTITION command, we did
    // not modify anything about it that will change its toasting
    // requirement, so no need to check.
    if ((tab.relkind === RELKIND_RELATION || tab.relkind === RELKIND_PARTITIONED_TABLE) && tab.partition_constraint === null || tab.relkind === RELKIND_MATVIEW) {
      AlterTableCreateToastTable(tab.relid, 0, lockmode);
    }
  }
}

/** ATExecCmd: dispatch a subcommand to appropriate execution routine */
export function ATExecCmd(wqueue: Arr<List>, tab: AlteredTableInfo, cmd_in: AlterTableCmd, lockmode: LOCKMODE, cur_pass: number, context: AlterTableUtilityContext): void {
  const cmd = [cmd_in];
  let address = cloneAs(ObjectAddress, InvalidObjectAddress);
  const rel: RelationData = tab.rel;
  switch (cmd[0].subtype) {
    case AT_AddColumn: // ADD COLUMN
    case AT_AddColumnToView: // add column via CREATE OR REPLACE VIEW
      assignAs(ObjectAddress, address, ATExecAddColumn(wqueue, tab, rel, cmd, cmd[0].recurse, false, lockmode, cur_pass, context));
      break;
    case AT_ColumnDefault: // ALTER COLUMN DEFAULT
      assignAs(ObjectAddress, address, ATExecColumnDefault(rel, cmd[0].name, cmd[0].def, lockmode));
      break;
    case AT_CookedColumnDefault: // add a pre-cooked default
      assignAs(ObjectAddress, address, ATExecCookedColumnDefault(rel, cmd[0].num, cmd[0].def));
      break;
    case AT_AddIdentity:
      cmd[0] = ATParseTransformCmd(wqueue, tab, rel, cmd[0], false, lockmode, cur_pass, context);
      assignAs(ObjectAddress, address, ATExecAddIdentity(rel, cmd[0].name, cmd[0].def, lockmode, cmd[0].recurse, false));
      break;
    case AT_SetIdentity:
      cmd[0] = ATParseTransformCmd(wqueue, tab, rel, cmd[0], false, lockmode, cur_pass, context);
      assignAs(ObjectAddress, address, ATExecSetIdentity(rel, cmd[0].name, cmd[0].def, lockmode, cmd[0].recurse, false));
      break;
    case AT_DropIdentity:
      assignAs(ObjectAddress, address, ATExecDropIdentity(rel, cmd[0].name, cmd[0].missing_ok, lockmode, cmd[0].recurse, false));
      break;
    case AT_DropNotNull: // ALTER COLUMN DROP NOT NULL
      assignAs(ObjectAddress, address, ATExecDropNotNull(rel, cmd[0].name, cmd[0].recurse, lockmode));
      break;
    case AT_SetNotNull: // ALTER COLUMN SET NOT NULL
      assignAs(ObjectAddress, address, ATExecSetNotNull(wqueue, rel, null, cmd[0].name, cmd[0].recurse, false, lockmode));
      break;
    case AT_SetExpression:
      assignAs(ObjectAddress, address, ATExecSetExpression(tab, rel, cmd[0].name, cmd[0].def, lockmode));
      break;
    case AT_DropExpression:
      assignAs(ObjectAddress, address, ATExecDropExpression(rel, cmd[0].name, cmd[0].missing_ok, lockmode));
      break;
    case AT_SetStatistics: // ALTER COLUMN SET STATISTICS
      assignAs(ObjectAddress, address, ATExecSetStatistics(rel, cmd[0].name, cmd[0].num, cmd[0].def, lockmode));
      break;
    case AT_SetOptions: // ALTER COLUMN SET ( options )
      assignAs(ObjectAddress, address, ATExecSetOptions(rel, cmd[0].name, cmd[0].def, false, lockmode));
      break;
    case AT_ResetOptions: // ALTER COLUMN RESET ( options )
      assignAs(ObjectAddress, address, ATExecSetOptions(rel, cmd[0].name, cmd[0].def, true, lockmode));
      break;
    case AT_SetStorage: // ALTER COLUMN SET STORAGE
      assignAs(ObjectAddress, address, ATExecSetStorage(rel, cmd[0].name, cmd[0].def, lockmode));
      break;
    case AT_SetCompression: // ALTER COLUMN SET COMPRESSION
      assignAs(ObjectAddress, address, ATExecSetCompression(rel, cmd[0].name, cmd[0].def, lockmode));
      break;
    case AT_DropColumn: // DROP COLUMN
      assignAs(ObjectAddress, address, ATExecDropColumn(wqueue, rel, cmd[0].name, cmd[0].behavior, cmd[0].recurse, false, cmd[0].missing_ok, lockmode, null));
      break;
    case AT_AddIndex: // ADD INDEX
      assignAs(ObjectAddress, address, ATExecAddIndex(tab, rel, cmd[0].def as any as IndexStmt, false, lockmode));
      break;
    case AT_ReAddIndex: // ADD INDEX
      assignAs(ObjectAddress, address, ATExecAddIndex(tab, rel, cmd[0].def as any as IndexStmt, true, lockmode));
      break;
    case AT_ReAddStatistics: // ADD STATISTICS
      assignAs(ObjectAddress, address, ATExecAddStatistics(tab, rel, cmd[0].def as any as CreateStatsStmt, true, lockmode));
      break;
    case AT_AddConstraint: // ADD CONSTRAINT
      // Transform the command only during initial examination
      if ((cur_pass | 0) === AT_PASS_ADD_CONSTR) {
        cmd[0] = ATParseTransformCmd(wqueue, tab, rel, cmd[0], cmd[0].recurse, lockmode, cur_pass, context);
      }
      // Depending on constraint type, might be no more work to do now
      if (cmd[0] !== null) {
        assignAs(ObjectAddress, address, ATExecAddConstraint(wqueue, tab, rel, cmd[0].def as any as Constraint, cmd[0].recurse, false, lockmode));
      }
      break;
    case AT_ReAddConstraint: // Re-add pre-existing check constraint
      assignAs(ObjectAddress, address, ATExecAddConstraint(wqueue, tab, rel, cmd[0].def as any as Constraint, true, true, lockmode));
      break;
    case AT_ReAddDomainConstraint:
      // Re-add pre-existing domain check
      // constraint
      assignAs(ObjectAddress, address, AlterDomainAddConstraint((cmd[0].def as any as AlterDomainStmt).typeName, (cmd[0].def as any as AlterDomainStmt).def, null, true));
      break;
    case AT_ReAddComment: // Re-add existing comment
      assignAs(ObjectAddress, address, CommentObject(cmd[0].def as any as CommentStmt));
      break;
    case AT_AddIndexConstraint: // ADD CONSTRAINT USING INDEX
      assignAs(ObjectAddress, address, ATExecAddIndexConstraint(tab, rel, cmd[0].def as any as IndexStmt, lockmode));
      break;
    case AT_AlterConstraint: // ALTER CONSTRAINT
      assignAs(ObjectAddress, address, ATExecAlterConstraint(wqueue, rel, cmd[0].def as any as ATAlterConstraint, cmd[0].recurse, lockmode));
      break;
    case AT_ValidateConstraint: // VALIDATE CONSTRAINT
      assignAs(ObjectAddress, address, ATExecValidateConstraint(wqueue, rel, cmd[0].name, cmd[0].recurse, false, lockmode));
      break;
    case AT_DropConstraint: // DROP CONSTRAINT
      ATExecDropConstraint(rel, cmd[0].name, cmd[0].behavior, cmd[0].recurse, cmd[0].missing_ok, lockmode);
      break;
    case AT_AlterColumnType: // ALTER COLUMN TYPE
      // parse transformation was done earlier
      assignAs(ObjectAddress, address, ATExecAlterColumnType(tab, rel, cmd[0], lockmode));
      break;
    case AT_AlterColumnGenericOptions: // ALTER COLUMN OPTIONS
      assignAs(ObjectAddress, address, ATExecAlterColumnGenericOptions(rel, cmd[0].name, cmd[0].def as any as List, lockmode));
      break;
    case AT_ChangeOwner: // ALTER OWNER
      ATExecChangeOwner(rel.rd_id, get_rolespec_oid(cmd[0].newowner, false), false, lockmode);
      break;
    case AT_ClusterOn: // CLUSTER ON
      assignAs(ObjectAddress, address, ATExecClusterOn(rel, cmd[0].name, lockmode));
      break;
    case AT_DropCluster: // SET WITHOUT CLUSTER
      ATExecDropCluster(rel, lockmode);
      break;
    case AT_SetLogged: // SET LOGGED
    case AT_SetUnLogged: // SET UNLOGGED
      break;
    case AT_DropOids: // SET WITHOUT OIDS
      // nothing to do here, oid columns don't exist anymore
      break;
    case AT_SetAccessMethod: // SET ACCESS METHOD
      // Only do this for partitioned tables, for which this is just a
      // catalog change.  Tables with storage are handled by Phase 3.
      if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && tab.chgAccessMethod) {
        ATExecSetAccessMethodNoStorage(rel, tab.newAccessMethod);
      }
      break;
    case AT_SetTableSpace: // SET TABLESPACE
      // Only do this for partitioned tables and indexes, for which this
      // is just a catalog change.  Other relation types which have
      // storage are handled by Phase 3.
      if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE || rel.rd_rel.relkind === RELKIND_PARTITIONED_INDEX) {
        ATExecSetTableSpaceNoStorage(rel, tab.newTableSpace);
      }
      break;
    case AT_SetRelOptions: // SET (...)
    case AT_ResetRelOptions: // RESET (...)
    case AT_ReplaceRelOptions: // replace entire option list
      ATExecSetRelOptions(rel, cmd[0].def as any as List, cmd[0].subtype, lockmode);
      break;
    case AT_EnableTrig: // ENABLE TRIGGER name
      ATExecEnableDisableTrigger(rel, cmd[0].name, TRIGGER_FIRES_ON_ORIGIN, false, cmd[0].recurse, lockmode);
      break;
    case AT_EnableAlwaysTrig: // ENABLE ALWAYS TRIGGER name
      ATExecEnableDisableTrigger(rel, cmd[0].name, TRIGGER_FIRES_ALWAYS, false, cmd[0].recurse, lockmode);
      break;
    case AT_EnableReplicaTrig: // ENABLE REPLICA TRIGGER name
      ATExecEnableDisableTrigger(rel, cmd[0].name, TRIGGER_FIRES_ON_REPLICA, false, cmd[0].recurse, lockmode);
      break;
    case AT_DisableTrig: // DISABLE TRIGGER name
      ATExecEnableDisableTrigger(rel, cmd[0].name, TRIGGER_DISABLED, false, cmd[0].recurse, lockmode);
      break;
    case AT_EnableTrigAll: // ENABLE TRIGGER ALL
      ATExecEnableDisableTrigger(rel, null, TRIGGER_FIRES_ON_ORIGIN, false, cmd[0].recurse, lockmode);
      break;
    case AT_DisableTrigAll: // DISABLE TRIGGER ALL
      ATExecEnableDisableTrigger(rel, null, TRIGGER_DISABLED, false, cmd[0].recurse, lockmode);
      break;
    case AT_EnableTrigUser: // ENABLE TRIGGER USER
      ATExecEnableDisableTrigger(rel, null, TRIGGER_FIRES_ON_ORIGIN, true, cmd[0].recurse, lockmode);
      break;
    case AT_DisableTrigUser: // DISABLE TRIGGER USER
      ATExecEnableDisableTrigger(rel, null, TRIGGER_DISABLED, true, cmd[0].recurse, lockmode);
      break;
    case AT_EnableRule: // ENABLE RULE name
      ATExecEnableDisableRule(rel, cmd[0].name, RULE_FIRES_ON_ORIGIN, lockmode);
      break;
    case AT_EnableAlwaysRule: // ENABLE ALWAYS RULE name
      ATExecEnableDisableRule(rel, cmd[0].name, RULE_FIRES_ALWAYS, lockmode);
      break;
    case AT_EnableReplicaRule: // ENABLE REPLICA RULE name
      ATExecEnableDisableRule(rel, cmd[0].name, RULE_FIRES_ON_REPLICA, lockmode);
      break;
    case AT_DisableRule: // DISABLE RULE name
      ATExecEnableDisableRule(rel, cmd[0].name, RULE_DISABLED, lockmode);
      break;
    case AT_AddInherit:
      assignAs(ObjectAddress, address, ATExecAddInherit(rel, cmd[0].def as any as RangeVar, lockmode));
      break;
    case AT_DropInherit:
      assignAs(ObjectAddress, address, ATExecDropInherit(rel, cmd[0].def as any as RangeVar, lockmode));
      break;
    case AT_AddOf:
      assignAs(ObjectAddress, address, ATExecAddOf(rel, cmd[0].def as any as TypeName, lockmode));
      break;
    case AT_DropOf:
      ATExecDropOf(rel, lockmode);
      break;
    case AT_ReplicaIdentity:
      ATExecReplicaIdentity(rel, cmd[0].def as any as ReplicaIdentityStmt, lockmode);
      break;
    case AT_EnableRowSecurity:
      ATExecSetRowSecurity(rel, true);
      break;
    case AT_DisableRowSecurity:
      ATExecSetRowSecurity(rel, false);
      break;
    case AT_ForceRowSecurity:
      ATExecForceNoForceRowSecurity(rel, true);
      break;
    case AT_NoForceRowSecurity:
      ATExecForceNoForceRowSecurity(rel, false);
      break;
    case AT_GenericOptions:
      ATExecGenericOptions(rel, cmd[0].def as any as List);
      break;
    case AT_AttachPartition:
      cmd[0] = ATParseTransformCmd(wqueue, tab, rel, cmd[0], false, lockmode, cur_pass, context);
      if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
        assignAs(ObjectAddress, address, ATExecAttachPartition(wqueue, rel, cmd[0].def as any as PartitionCmd, context));
      } else {
        assignAs(ObjectAddress, address, ATExecAttachPartitionIdx(wqueue, rel, (cmd[0].def as any as PartitionCmd).name));
      }
      break;
    case AT_DetachPartition:
      cmd[0] = ATParseTransformCmd(wqueue, tab, rel, cmd[0], false, lockmode, cur_pass, context);
      // ATPrepCmd ensures it must be a table
      assignAs(ObjectAddress, address, ATExecDetachPartition(wqueue, tab, rel, (cmd[0].def as any as PartitionCmd).name, (cmd[0].def as any as PartitionCmd).concurrent));
      break;
    case AT_DetachPartitionFinalize:
      assignAs(ObjectAddress, address, ATExecDetachPartitionFinalize(rel, (cmd[0].def as any as PartitionCmd).name));
      break;
    default: // oops
      throw elog(21, $c, 5737, 'ATExecCmd')("unrecognized alter table type: %d", cmd[0].subtype | 0);
      break;
  }
  // Report the subcommand to interested event triggers.
  if (cmd[0]) {
    EventTriggerCollectAlterTableSubcmd(cmd[0] as any as Node, cloneAs(ObjectAddress, address));
  }
  // Bump the command counter to ensure the next subcommand in the sequence
  // can see the changes so far
  CommandCounterIncrement();
}

/**
 * ATParseTransformCmd: perform parse transformation for one subcommand
 *
 * Returns the transformed subcommand tree, if there is one, else NULL.
 *
 * The parser may hand back additional AlterTableCmd(s) and/or other
 * utility statements, either before or after the original subcommand.
 * Other AlterTableCmds are scheduled into the appropriate slot of the
 * AlteredTableInfo (they had better be for later passes than the current one).
 * Utility statements that are supposed to happen before the AlterTableCmd
 * are executed immediately.  Those that are supposed to happen afterwards
 * are added to the tab->afterStmts list to be done at the very end.
 */
export function ATParseTransformCmd(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, cmd: AlterTableCmd, recurse: boolean, lockmode: LOCKMODE, cur_pass: number, context: AlterTableUtilityContext): AlterTableCmd {
  let newcmd: AlterTableCmd = null;
  let atstmt: AlterTableStmt = makeNode(AlterTableStmt, T_AlterTableStmt);
  const beforeStmts = [null] as Arr<List>;
  const afterStmts = [null] as Arr<List>;
  let lc: ListCell = null;
  // Gin up an AlterTableStmt with just this subcommand and this table
  atstmt.relation = makeRangeVar(get_namespace_name(rel.rd_rel.relnamespace), pstrdup(rel.rd_rel.relname.data), -1);
  atstmt.relation.inh = recurse;
  atstmt.cmds = list_make1_impl(T_List, list_make_ptr_cell(cmd));
  atstmt.objtype = OBJECT_TABLE; // needn't be picky here
  atstmt.missing_ok = false;
  // Transform the AlterTableStmt
  atstmt = transformAlterTableStmt(rel.rd_id, atstmt, context.queryString, beforeStmts, afterStmts);
  // Execute any statements that should happen before these subcommand(s)
  for (let lc__state = { l: beforeStmts[0], i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const stmt: Node = lc.ptr_value;
    ProcessUtilityForAlterTable(stmt, context);
    CommandCounterIncrement();
  }
  // Examine the transformed subcommands and schedule them appropriately
  for (let lc__state = { l: atstmt.cmds, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const cmd2: AlterTableCmd = lc.ptr_value;
    let pass: number = 0;
    // This switch need only cover the subcommand types that can be added
    // by parse_utilcmd.c; otherwise, we'll use the default strategy of
    // executing the subcommand immediately, as a substitute for the
    // original subcommand.  (Note, however, that this does cause
    // AT_AddConstraint subcommands to be rescheduled into later passes,
    // which is important for index and foreign key constraints.)
    //
    // We assume we needn't do any phase-1 checks for added subcommands.
    switch (cmd2.subtype) {
      case AT_AddIndex:
        pass = AT_PASS_ADD_INDEX;
        break;
      case AT_AddIndexConstraint:
        pass = AT_PASS_ADD_INDEXCONSTR;
        break;
      case AT_AddConstraint:
        // Recursion occurs during execution phase
        if (recurse) {
          cmd2.recurse = true;
        }
        switch ((cmd2.def as any as Constraint).contype) {
          case CONSTR_NOTNULL:
            pass = AT_PASS_COL_ATTRS;
            break;
          case CONSTR_PRIMARY:
          case CONSTR_UNIQUE:
          case CONSTR_EXCLUSION:
            pass = AT_PASS_ADD_INDEXCONSTR;
            break;
          default:
            pass = AT_PASS_ADD_OTHERCONSTR;
            break;
        }
        break;
      case AT_AlterColumnGenericOptions:
        // This command never recurses
        // No command-specific prep needed
        pass = AT_PASS_MISC;
        break;
      default:
        pass = cur_pass;
        break;
    }
    if ((pass | 0) < (cur_pass | 0)) {
      // Cannot schedule into a pass we already finished
      throw elog(21, $c, 5861, 'ATParseTransformCmd')("ALTER TABLE scheduling failure: too late for pass %d", pass | 0);
    } else if ((pass | 0) > (cur_pass | 0)) {
      // OK, queue it up for later
      tab.subcmds[pass] = lappend(tab.subcmds[pass], cmd2);
    } else {
      // We should see at most one subcommand for the current pass,
      // which is the transformed version of the original subcommand.
      if (newcmd === null && cmd.subtype === cmd2.subtype) {
        // Found the transformed version of our subcommand
        newcmd = cmd2;
      } else {
        throw elog(21, $c, 5881, 'ATParseTransformCmd')("ALTER TABLE scheduling failure: bogus item for pass %d", pass | 0);
      }
    }
  }
  // Queue up any after-statements to happen at the end
  tab.afterStmts = list_concat(tab.afterStmts, afterStmts[0]);
  return newcmd;
}

/** ATRewriteTables: ALTER TABLE phase 3 */
export function ATRewriteTables(parsetree: AlterTableStmt, wqueue: Arr<List>, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  let ltab: ListCell = null;
  // Go through each table that needs to be checked or rewritten
  for (let ltab__state = { l: wqueue[0], i: 0 } as ForEachState; ltab__state.l !== null && ltab__state.i < ltab__state.l.length ? (ltab = ListCell.at(ltab__state.l.elements, ltab__state.i), 1) : (ltab = null, 0); ltab__state.i++) {
    const tab: AlteredTableInfo = ltab.ptr_value;
    // Relations without storage may be ignored here
    if (!(tab.relkind === 114 /* 'r' */ || tab.relkind === 105 /* 'i' */ || tab.relkind === 83 /* 'S' */ || tab.relkind === 116 /* 't' */ || tab.relkind === 109 /* 'm' */)) {
      continue;
    }
    // If we change column data types, the operation has to be propagated
    // to tables that use this table's rowtype as a column type.
    // tab->newvals will also be non-NULL in the case where we're adding a
    // column with a default.  We choose to forbid that case as well,
    // since composite types might eventually support defaults.
    //
    // (Eventually we'll probably need to check for composite type
    // dependencies even when we're just scanning the table without a
    // rewrite, but at the moment a composite type does not enforce any
    // constraints, so it's not necessary/appropriate to enforce them just
    // during ALTER.)
    if (tab.newvals !== null || (tab.rewrite & (AT_REWRITE_DEFAULT_VAL | AT_REWRITE_COLUMN_REWRITE)) !== 0 && tab.relkind !== RELKIND_SEQUENCE) {
      let rel: RelationData = null;
      rel = table_open(tab.relid, NoLock);
      find_composite_type_dependencies(rel.rd_rel.reltype, rel, null);
      table_close(rel, NoLock);
    }
    // We only need to rewrite the table if at least one column needs to
    // be recomputed, or we are changing its persistence or access method.
    //
    // There are two reasons for requiring a rewrite when changing
    // persistence: on one hand, we need to ensure that the buffers
    // belonging to each of the two relations are marked with or without
    // BM_PERMANENT properly.  On the other hand, since rewriting creates
    // and assigns a new relfilenumber, we automatically create or drop an
    // init fork for the relation as appropriate.
    if (tab.rewrite > 0 && tab.relkind !== RELKIND_SEQUENCE) {
      // Build a temporary relation and copy data
      let OldHeap: RelationData = null;
      let OIDNewHeap: Oid = 0;
      let NewAccessMethod: Oid = 0;
      let NewTableSpace: Oid = 0;
      let persistence: number = 0;
      OldHeap = table_open(tab.relid, NoLock);
      // We don't support rewriting of system catalogs; there are too
      // many corner cases and too little benefit.  In particular this
      // is certainly not going to work for mapped catalogs.
      if (IsSystemRelation(OldHeap)) {
        throw ereport(21, $c, 5962, 'ATRewriteTables')(errcode(1088), errmsg("cannot rewrite system relation \"%s\"", OldHeap.rd_rel.relname.data));
      }
      if (OldHeap.rd_options !== null && (OldHeap.rd_rel.relkind === 114 /* 'r' */ || OldHeap.rd_rel.relkind === 109 /* 'm' */) ? +StdRdOptions.of(OldHeap.rd_options).user_catalog_table : 0) {
        throw ereport(21, $c, 5968, 'ATRewriteTables')(errcode(1088), errmsg("cannot rewrite table \"%s\" used as a catalog table", OldHeap.rd_rel.relname.data));
      }
      // Don't allow rewrite on temp tables of other backends ... their
      // local buffer manager is not going to cope.  (This is redundant
      // with the check in CheckAlterTableIsSafe, but for safety we'll
      // check here too.)
      if (OldHeap.rd_rel.relpersistence === 116 /* 't' */ && !OldHeap.rd_islocaltemp) {
        throw ereport(21, $c, 5980, 'ATRewriteTables')(errcode(1088), errmsg("cannot rewrite temporary tables of other sessions"));
      }
      // Select destination tablespace (same as original unless user
      // requested a change)
      if (tab.newTableSpace) {
        NewTableSpace = tab.newTableSpace;
      } else {
        NewTableSpace = OldHeap.rd_rel.reltablespace;
      }
      // Select destination access method (same as original unless user
      // requested a change)
      if (tab.chgAccessMethod) {
        NewAccessMethod = tab.newAccessMethod;
      } else {
        NewAccessMethod = OldHeap.rd_rel.relam;
      }
      // Select persistence of transient table (same as original unless
      // user requested a change)
      persistence = toInt8(tab.chgPersistence ? tab.newrelpersistence : OldHeap.rd_rel.relpersistence);
      table_close(OldHeap, NoLock);
      // Fire off an Event Trigger now, before actually rewriting the
      // table.
      //
      // We don't support Event Trigger for nested commands anywhere,
      // here included, and parsetree is given NULL when coming from
      // AlterTableInternal.
      //
      // And fire it only once.
      if (parsetree) {
        EventTriggerTableRewrite(parsetree as any as Node, tab.relid, tab.rewrite);
      }
      // Create transient table that will receive the modified data.
      //
      // Ensure it is marked correctly as logged or unlogged.  We have
      // to do this here so that buffers for the new relfilenumber will
      // have the right persistence set, and at the same time ensure
      // that the original filenumbers's buffers will get read in with
      // the correct setting (i.e. the original one).  Otherwise a
      // rollback after the rewrite would possibly result with buffers
      // for the original filenumbers having the wrong persistence
      // setting.
      //
      // NB: This relies on swap_relation_files() also swapping the
      // persistence. That wouldn't work for pg_class, but that can't be
      // unlogged anyway.
      OIDNewHeap = make_new_heap(tab.relid, NewTableSpace, NewAccessMethod, persistence, lockmode);
      // Copy the heap data into the new table with the desired
      // modifications, and test the current data within the table
      // against new constraints generated by ALTER TABLE commands.
      ATRewriteTable(tab, OIDNewHeap);
      // Swap the physical files of the old and new heaps, then rebuild
      // indexes and discard the old heap.  We can use RecentXmin for
      // the table's new relfrozenxid because we rewrote all the tuples
      // in ATRewriteTable, so no older Xid remains in the table.  Also,
      // we never try to swap toast tables by content, since we have no
      // interest in letting this code work on system catalogs.
      finish_heap_swap(tab.relid, OIDNewHeap, false, false, true, tab.newTableSpace === 0, true, RecentXmin, ReadNextMultiXactId(), persistence);
      // reindex
      if (object_access_hook) {
        RunObjectPostAlterHook(1259, tab.relid, 0, 0, false);
      }
    } else if (tab.rewrite > 0 && tab.relkind === RELKIND_SEQUENCE) {
      if (tab.chgPersistence) {
        SequenceChangePersistence(tab.relid, tab.newrelpersistence);
      }
    } else {
      // If required, test the current data within the table against new
      // constraints generated by ALTER TABLE commands, but don't
      // rebuild data.
      if (tab.constraints !== null || tab.verify_new_notnull || tab.partition_constraint !== null) {
        ATRewriteTable(tab, InvalidOid);
      }
      // If we had SET TABLESPACE but no reason to reconstruct tuples,
      // just do a block-by-block copy.
      if (tab.newTableSpace) {
        ATExecSetTableSpace(tab.relid, tab.newTableSpace, lockmode);
      }
    }
    // Also change persistence of owned sequences, so that it matches the
    // table persistence.
    if (tab.chgPersistence) {
      const seqlist: List = getOwnedSequences(tab.relid);
      let lc: ListCell = null;
      for (let lc__state = { l: seqlist, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
        const seq_relid: Oid = lc.oid_value;
        SequenceChangePersistence(seq_relid, tab.newrelpersistence);
      }
    }
  }
  // Foreign key constraints are checked in a final pass, since (a) it's
  // generally best to examine each one separately, and (b) it's at least
  // theoretically possible that we have changed both relations of the
  // foreign key, and we'd better have finished both rewrites before we try
  // to read the tables.
  for (let ltab__state = { l: wqueue[0], i: 0 } as ForEachState; ltab__state.l !== null && ltab__state.i < ltab__state.l.length ? (ltab = ListCell.at(ltab__state.l.elements, ltab__state.i), 1) : (ltab = null, 0); ltab__state.i++) {
    const tab: AlteredTableInfo = ltab.ptr_value;
    let rel: RelationData = null;
    let lcon: ListCell = null;
    // Relations without storage may be ignored here too
    if (!(tab.relkind === 114 /* 'r' */ || tab.relkind === 105 /* 'i' */ || tab.relkind === 83 /* 'S' */ || tab.relkind === 116 /* 't' */ || tab.relkind === 109 /* 'm' */)) {
      continue;
    }
    for (let lcon__state = { l: tab.constraints, i: 0 } as ForEachState; lcon__state.l !== null && lcon__state.i < lcon__state.l.length ? (lcon = ListCell.at(lcon__state.l.elements, lcon__state.i), 1) : (lcon = null, 0); lcon__state.i++) {
      const con: NewConstraint = lcon.ptr_value;
      if (con.contype === CONSTR_FOREIGN) {
        const fkconstraint: Constraint = con.qual as any as Constraint;
        let refrel: RelationData = null;
        if (rel === null) {
          // Long since locked, no need for another
          rel = table_open(tab.relid, NoLock);
        }
        refrel = table_open(con.refrelid, RowShareLock);
        validateForeignKeyConstraint(fkconstraint.conname, rel, refrel, con.refindid, con.conid, con.conwithperiod);
        // No need to mark the constraint row as validated, we did
        // that when we inserted the row earlier.
        table_close(refrel, NoLock);
      }
    }
    if (rel) {
      table_close(rel, NoLock);
    }
  }
  // Finally, run any afterStmts that were queued up
  for (let ltab__state = { l: wqueue[0], i: 0 } as ForEachState; ltab__state.l !== null && ltab__state.i < ltab__state.l.length ? (ltab = ListCell.at(ltab__state.l.elements, ltab__state.i), 1) : (ltab = null, 0); ltab__state.i++) {
    const tab: AlteredTableInfo = ltab.ptr_value;
    let lc: ListCell = null;
    for (let lc__state = { l: tab.afterStmts, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const stmt: Node = lc.ptr_value;
      ProcessUtilityForAlterTable(stmt, context);
      CommandCounterIncrement();
    }
  }
}

/**
 * ATRewriteTable: scan or rewrite one table
 *
 * A rewrite is requested by passing a valid OIDNewHeap; in that case, caller
 * must already hold AccessExclusiveLock on it.
 */
export function ATRewriteTable(tab: AlteredTableInfo, OIDNewHeap: Oid): void {
  let oldrel: RelationData = null;
  let newrel: RelationData = null;
  let oldTupDesc: TupleDescData = null;
  let newTupDesc: TupleDescData = null;
  let needscan: boolean = false;
  let notnull_attrs: List = null;
  let notnull_virtual_attrs: List = null;
  let i: number = 0;
  let l: ListCell = null;
  let estate: EState = null;
  let mycid: CommandId = 0;
  let bistate: BulkInsertStateData = null;
  let ti_options: number = 0;
  let partqualstate: ExprState = null;
  // Open the relation(s).  We have surely already locked the existing
  // table.
  oldrel = table_open(tab.relid, NoLock);
  oldTupDesc = tab.oldDesc;
  newTupDesc = oldrel.rd_att; // includes all mods
  if (OIDNewHeap !== 0) {
    newrel = table_open(OIDNewHeap, NoLock);
  } else {
    newrel = null;
  }
  // Prepare a BulkInsertState and options for table_tuple_insert.  The FSM
  // is empty, so don't bother using it.
  if (newrel) {
    mycid = GetCurrentCommandId(true);
    bistate = GetBulkInsertState();
    ti_options = TABLE_INSERT_SKIP_FSM;
  } else {
    // keep compiler quiet about using these uninitialized
    mycid = 0;
    bistate = null;
    ti_options = 0;
  }
  // Generate the constraint and default execution states
  estate = CreateExecutorState();
  // Build the needed expression execution states
  for (let l__state = { l: tab.constraints, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const con: NewConstraint = l.ptr_value;
    switch (con.contype) {
      case CONSTR_CHECK:
        needscan = true;
        con.qualstate = ExecPrepareExpr(expand_generated_columns_in_expr(con.qual, oldrel, 1) as any as Expr, estate);
        break;
      case CONSTR_FOREIGN:
        // Nothing to do here
        break;
      default:
        throw elog(21, $c, 6260, 'ATRewriteTable')("unrecognized constraint type: %d", con.contype | 0);
    }
  }
  // Build expression execution states for partition check quals
  if (tab.partition_constraint) {
    needscan = true;
    partqualstate = ExecPrepareExpr(tab.partition_constraint, estate);
  }
  for (let l__state = { l: tab.newvals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const ex: NewColumnValue = l.ptr_value;
    // expr already planned
    ex.exprstate = ExecInitExpr(ex.expr, null);
  }
  notnull_attrs = notnull_virtual_attrs = null;
  if (newrel !== null || tab.verify_new_notnull) {
    // If we are rebuilding the tuples OR if we added any new but not
    // verified not-null constraints, check all *valid* not-null
    // constraints. This is a bit of overkill but it minimizes risk of
    // bugs.
    //
    // notnull_attrs does *not* collect attribute numbers for valid
    // not-null constraints over virtual generated columns; instead, they
    // are collected in notnull_virtual_attrs for verification elsewhere.
    for (i = 0; i < newTupDesc.natts; i++) {
      const attr: CompactAttribute = TupleDescCompactAttr(newTupDesc, i);
      if (attr.attnullability === ATTNULLABLE_VALID && !attr.attisdropped) {
        const wholeatt: FormData_pg_attribute = TupleDescAttr(newTupDesc, i);
        if (wholeatt.attgenerated !== ATTRIBUTE_GENERATED_VIRTUAL) {
          notnull_attrs = lappend_int(notnull_attrs, wholeatt.attnum);
        } else {
          notnull_virtual_attrs = lappend_int(notnull_virtual_attrs, wholeatt.attnum);
        }
      }
    }
    if (notnull_attrs !== null || notnull_virtual_attrs !== null) {
      needscan = true;
    }
  }
  if (newrel !== null || needscan) {
    let econtext: ExprContext = null;
    let oldslot: TupleTableSlot = null;
    let newslot: TupleTableSlot = null;
    let scan: TableScanDescData = null;
    let oldCxt: MemoryContextData = null;
    let dropped_attrs: List = null;
    let lc: ListCell = null;
    let snapshot: SnapshotData = null;
    let rInfo: ResultRelInfo = null;
    // When adding or changing a virtual generated column with a not-null
    // constraint, we need to evaluate whether the generation expression
    // is null.  For that, we borrow ExecRelGenVirtualNotNull().  Here, we
    // prepare a dummy ResultRelInfo.
    if (notnull_virtual_attrs !== null) {
      let oldcontext: MemoryContextData = null;
      oldcontext = MemoryContextSwitchTo(estate.es_query_cxt);
      rInfo = makeNode(ResultRelInfo, T_ResultRelInfo);
      InitResultRelInfo(rInfo, oldrel, 0, null, estate.es_instrument);
      // dummy rangetable index
      MemoryContextSwitchTo(oldcontext);
    }
    if (newrel) {
      ereport(14, $c, 6348, 'ATRewriteTable')?.(errmsg_internal("rewriting table \"%s\"", oldrel.rd_rel.relname.data));
    } else {
      ereport(14, $c, 6352, 'ATRewriteTable')?.(errmsg_internal("verifying table \"%s\"", oldrel.rd_rel.relname.data));
    }
    if (newrel) {
      // All predicate locks on the tuples or pages are about to be made
      // invalid, because we move tuples around.  Promote them to
      // relation locks.
      TransferPredicateLocksToHeapRelation(oldrel);
    }
    econtext = estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate);
    // Create necessary tuple slots. When rewriting, two slots are needed,
    // otherwise one suffices. In the case where one slot suffices, we
    // need to use the new tuple descriptor, otherwise some constraints
    // can't be evaluated.  Note that even when the tuple layout is the
    // same and no rewrite is required, the tupDescs might not be
    // (consider ADD COLUMN without a default).
    if (tab.rewrite) {
      oldslot = MakeSingleTupleTableSlot(oldTupDesc, table_slot_callbacks(oldrel));
      newslot = MakeSingleTupleTableSlot(newTupDesc, table_slot_callbacks(newrel));
      // Set all columns in the new slot to NULL initially, to ensure
      // columns added as part of the rewrite are initialized to NULL.
      // That is necessary as tab->newvals will not contain an
      // expression for columns with a NULL default, e.g. when adding a
      // column without a default together with a column with a default
      // requiring an actual rewrite.
      ExecStoreAllNullTuple(newslot);
    } else {
      oldslot = MakeSingleTupleTableSlot(newTupDesc, table_slot_callbacks(oldrel));
      newslot = null;
    }
    // Any attributes that are dropped according to the new tuple
    // descriptor can be set to NULL. We precompute the list of dropped
    // attributes to avoid needing to do so in the per-tuple loop.
    for (i = 0; i < newTupDesc.natts; i++) {
      if (TupleDescAttr(newTupDesc, i).attisdropped) {
        dropped_attrs = lappend_int(dropped_attrs, i);
      }
    }
    // Scan through the rows, generating a new row if needed and then
    // checking all the constraints.
    snapshot = RegisterSnapshot(GetLatestSnapshot());
    scan = table_beginscan(oldrel, snapshot, 0, null, SO_NONE);
    // Switch to per-tuple memory context and reset it for each tuple
    // produced, so we don't leak memory.
    oldCxt = MemoryContextSwitchTo((estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate)).ecxt_per_tuple_memory);
    while (table_scan_getnextslot(scan, ForwardScanDirection, oldslot)) {
      let insertslot: TupleTableSlot = null;
      if (tab.rewrite > 0) {
        // Extract data from old tuple
        slot_getallattrs(oldslot);
        ExecClearTuple(newslot);
        // copy attributes
        copyAs(newslot.tts_values, "datum", oldslot.tts_values, "datum", 8 * oldslot.tts_nvalid);
        copyAs(newslot.tts_isnull, "bool", oldslot.tts_isnull, "bool", 1 * oldslot.tts_nvalid);
        // Set dropped attributes to null in new tuple
        for (let lc__state = { l: dropped_attrs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
          newslot.tts_isnull[lc.int_value] = true;
        }
        // Constraints and GENERATED expressions might reference the
        // tableoid column, so fill tts_tableOid with the desired
        // value.  (We must do this each time, because it gets
        // overwritten with newrel's OID during storing.)
        newslot.tts_tableOid = oldrel.rd_id;
        // Process supplied expressions to replace selected columns.
        //
        // First, evaluate expressions whose inputs come from the old
        // tuple.
        econtext.ecxt_scantuple = oldslot;
        for (let l__state = { l: tab.newvals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const ex: NewColumnValue = l.ptr_value;
          if (ex.is_generated) {
            continue;
          }
          newslot.tts_values[ex.attnum - 1] = ExecEvalExpr(ex.exprstate, econtext, subArr(newslot.tts_isnull, ex.attnum - 1));
        }
        ExecStoreVirtualTuple(newslot);
        // Now, evaluate any expressions whose inputs come from the
        // new tuple.  We assume these columns won't reference each
        // other, so that there's no ordering dependency.
        econtext.ecxt_scantuple = newslot;
        for (let l__state = { l: tab.newvals, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
          const ex: NewColumnValue = l.ptr_value;
          if (!ex.is_generated) {
            continue;
          }
          newslot.tts_values[ex.attnum - 1] = ExecEvalExpr(ex.exprstate, econtext, subArr(newslot.tts_isnull, ex.attnum - 1));
        }
        insertslot = newslot;
      } else {
        // If there's no rewrite, old and new table are guaranteed to
        // have the same AM, so we can just use the old slot to verify
        // new constraints etc.
        insertslot = oldslot;
      }
      // Now check any constraints on the possibly-changed tuple
      econtext.ecxt_scantuple = insertslot;
      {
        let attn: number = 0;
        let attn__outerloop: number = 1;
        for (; attn__outerloop; attn__outerloop = 0) {
          for (let attn__state = { l: notnull_attrs, i: 0 } as ForEachState; attn__state.l !== null && attn__state.i < attn__state.l.length && (attn = ListCell.at(attn__state.l.elements, attn__state.i).int_value, true); attn__state.i++) {
            if (slot_attisnull(insertslot, attn)) {
              const attr: FormData_pg_attribute = TupleDescAttr(newTupDesc, attn - 1);
              throw ereport(21, $c, 6518, 'ATRewriteTable')(errcode(33575106), errmsg("column \"%s\" of relation \"%s\" contains null values", attr.attname.data, oldrel.rd_rel.relname.data), errtablecol(oldrel, attn));
            }
          }
        }
      }
      if (notnull_virtual_attrs !== null) {
        let attnum: AttrNumber = 0;
        attnum = ExecRelGenVirtualNotNull(rInfo, insertslot, estate, notnull_virtual_attrs);
        if (attnum !== InvalidAttrNumber) {
          const attr: FormData_pg_attribute = TupleDescAttr(newTupDesc, attnum - 1);
          throw ereport(21, $c, 6538, 'ATRewriteTable')(errcode(33575106), errmsg("column \"%s\" of relation \"%s\" contains null values", attr.attname.data, oldrel.rd_rel.relname.data), errtablecol(oldrel, attnum));
        }
      }
      for (let l__state = { l: tab.constraints, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
        const con: NewConstraint = l.ptr_value;
        switch (con.contype) {
          case CONSTR_CHECK:
            if (!ExecCheck(con.qualstate, econtext)) {
              throw ereport(21, $c, 6555, 'ATRewriteTable')(errcode(67391682), errmsg("check constraint \"%s\" of relation \"%s\" is violated by some row", con.name, oldrel.rd_rel.relname.data), errtableconstraint(oldrel, con.name));
            }
            break;
          case CONSTR_NOTNULL:
          case CONSTR_FOREIGN:
            // Nothing to do here
            break;
          default:
            throw elog(21, $c, 6567, 'ATRewriteTable')("unrecognized constraint type: %d", con.contype | 0);
        }
      }
      if (partqualstate !== null && !ExecCheck(partqualstate, econtext)) {
        if (tab.validate_default) {
          throw ereport(21, $c, 6575, 'ATRewriteTable')(errcode(67391682), errmsg("updated partition constraint for default partition \"%s\" would be violated by some row", oldrel.rd_rel.relname.data), errtable(oldrel));
        } else {
          throw ereport(21, $c, 6581, 'ATRewriteTable')(errcode(67391682), errmsg("partition constraint of relation \"%s\" is violated by some row", oldrel.rd_rel.relname.data), errtable(oldrel));
        }
      }
      // Write the tuple out to the new relation
      if (newrel) {
        table_tuple_insert(newrel, insertslot, mycid, ti_options, bistate);
      }
      MemoryContextReset(econtext.ecxt_per_tuple_memory);
      CHECK_FOR_INTERRUPTS();
    }
    MemoryContextSwitchTo(oldCxt);
    table_endscan(scan);
    UnregisterSnapshot(snapshot);
    ExecDropSingleTupleTableSlot(oldslot);
    if (newslot) {
      ExecDropSingleTupleTableSlot(newslot);
    }
  }
  FreeExecutorState(estate);
  table_close(oldrel, NoLock);
  if (newrel) {
    FreeBulkInsertState(bistate);
    table_finish_bulk_insert(newrel, ti_options);
    table_close(newrel, NoLock);
  }
}

/** ATGetQueueEntry: find or create an entry in the ALTER TABLE work queue */
export function ATGetQueueEntry(wqueue: Arr<List>, rel: RelationData): AlteredTableInfo {
  const relid: Oid = rel.rd_id;
  let tab: AlteredTableInfo = null;
  let ltab: ListCell = null;
  for (let ltab__state = { l: wqueue[0], i: 0 } as ForEachState; ltab__state.l !== null && ltab__state.i < ltab__state.l.length ? (ltab = ListCell.at(ltab__state.l.elements, ltab__state.i), 1) : (ltab = null, 0); ltab__state.i++) {
    tab = ltab.ptr_value;
    if (tab.relid === relid) {
      return tab;
    }
  }
  // Not there, so add it.  Note that we make a copy of the relation's
  // existing descriptor before anything interesting can happen to it.
  tab = new AlteredTableInfo();
  tab.relid = relid;
  tab.rel = null; // set later
  tab.relkind = rel.rd_rel.relkind;
  tab.oldDesc = CreateTupleDescCopyConstr(rel.rd_att);
  tab.newAccessMethod = InvalidOid;
  tab.chgAccessMethod = false;
  tab.newTableSpace = InvalidOid;
  tab.newrelpersistence = RELPERSISTENCE_PERMANENT;
  tab.chgPersistence = false;
  wqueue[0] = lappend(wqueue[0], tab);
  return tab;
}

export function alter_table_type_to_string(cmdtype: AlterTableType): Ptr {
  switch (cmdtype) {
    case AT_AddColumn:
    case AT_AddColumnToView:
      return $("ADD COLUMN");
    case AT_ColumnDefault:
    case AT_CookedColumnDefault:
      return $("ALTER COLUMN ... SET DEFAULT");
    case AT_DropNotNull:
      return $("ALTER COLUMN ... DROP NOT NULL");
    case AT_SetNotNull:
      return $("ALTER COLUMN ... SET NOT NULL");
    case AT_SetExpression:
      return $("ALTER COLUMN ... SET EXPRESSION");
    case AT_DropExpression:
      return $("ALTER COLUMN ... DROP EXPRESSION");
    case AT_SetStatistics:
      return $("ALTER COLUMN ... SET STATISTICS");
    case AT_SetOptions:
      return $("ALTER COLUMN ... SET");
    case AT_ResetOptions:
      return $("ALTER COLUMN ... RESET");
    case AT_SetStorage:
      return $("ALTER COLUMN ... SET STORAGE");
    case AT_SetCompression:
      return $("ALTER COLUMN ... SET COMPRESSION");
    case AT_DropColumn:
      return $("DROP COLUMN");
    case AT_AddIndex:
    case AT_ReAddIndex:
      return null; // not real grammar
    case AT_AddConstraint:
    case AT_ReAddConstraint:
    case AT_ReAddDomainConstraint:
    case AT_AddIndexConstraint:
      return $("ADD CONSTRAINT");
    case AT_AlterConstraint:
      return $("ALTER CONSTRAINT");
    case AT_ValidateConstraint:
      return $("VALIDATE CONSTRAINT");
    case AT_DropConstraint:
      return $("DROP CONSTRAINT");
    case AT_ReAddComment:
      return null; // not real grammar
    case AT_AlterColumnType:
      return $("ALTER COLUMN ... SET DATA TYPE");
    case AT_AlterColumnGenericOptions:
      return $("ALTER COLUMN ... OPTIONS");
    case AT_ChangeOwner:
      return $("OWNER TO");
    case AT_ClusterOn:
      return $("CLUSTER ON");
    case AT_DropCluster:
      return $("SET WITHOUT CLUSTER");
    case AT_SetAccessMethod:
      return $("SET ACCESS METHOD");
    case AT_SetLogged:
      return $("SET LOGGED");
    case AT_SetUnLogged:
      return $("SET UNLOGGED");
    case AT_DropOids:
      return $("SET WITHOUT OIDS");
    case AT_SetTableSpace:
      return $("SET TABLESPACE");
    case AT_SetRelOptions:
      return $("SET");
    case AT_ResetRelOptions:
      return $("RESET");
    case AT_ReplaceRelOptions:
      return null; // not real grammar
    case AT_EnableTrig:
      return $("ENABLE TRIGGER");
    case AT_EnableAlwaysTrig:
      return $("ENABLE ALWAYS TRIGGER");
    case AT_EnableReplicaTrig:
      return $("ENABLE REPLICA TRIGGER");
    case AT_DisableTrig:
      return $("DISABLE TRIGGER");
    case AT_EnableTrigAll:
      return $("ENABLE TRIGGER ALL");
    case AT_DisableTrigAll:
      return $("DISABLE TRIGGER ALL");
    case AT_EnableTrigUser:
      return $("ENABLE TRIGGER USER");
    case AT_DisableTrigUser:
      return $("DISABLE TRIGGER USER");
    case AT_EnableRule:
      return $("ENABLE RULE");
    case AT_EnableAlwaysRule:
      return $("ENABLE ALWAYS RULE");
    case AT_EnableReplicaRule:
      return $("ENABLE REPLICA RULE");
    case AT_DisableRule:
      return $("DISABLE RULE");
    case AT_AddInherit:
      return $("INHERIT");
    case AT_DropInherit:
      return $("NO INHERIT");
    case AT_AddOf:
      return $("OF");
    case AT_DropOf:
      return $("NOT OF");
    case AT_ReplicaIdentity:
      return $("REPLICA IDENTITY");
    case AT_EnableRowSecurity:
      return $("ENABLE ROW SECURITY");
    case AT_DisableRowSecurity:
      return $("DISABLE ROW SECURITY");
    case AT_ForceRowSecurity:
      return $("FORCE ROW SECURITY");
    case AT_NoForceRowSecurity:
      return $("NO FORCE ROW SECURITY");
    case AT_GenericOptions:
      return $("OPTIONS");
    case AT_AttachPartition:
      return $("ATTACH PARTITION");
    case AT_DetachPartition:
      return $("DETACH PARTITION");
    case AT_DetachPartitionFinalize:
      return $("DETACH PARTITION ... FINALIZE");
    case AT_AddIdentity:
      return $("ALTER COLUMN ... ADD IDENTITY");
    case AT_SetIdentity:
      return $("ALTER COLUMN ... SET");
    case AT_DropIdentity:
      return $("ALTER COLUMN ... DROP IDENTITY");
    case AT_ReAddStatistics:
      return null; // not real grammar
  }
  return null;
}

/**
 * ATSimplePermissions
 *
 * - Ensure that it is a relation (or possibly a view)
 * - Ensure this user is the owner
 * - Ensure that it is not a system table
 */
export function ATSimplePermissions(cmdtype: AlterTableType, rel: RelationData, allowed_targets: number): void {
  let actual_target: number = 0;
  switch (rel.rd_rel.relkind) {
    case RELKIND_RELATION:
      actual_target = ATT_TABLE;
      break;
    case RELKIND_PARTITIONED_TABLE:
      actual_target = ATT_PARTITIONED_TABLE;
      break;
    case RELKIND_VIEW:
      actual_target = ATT_VIEW;
      break;
    case RELKIND_MATVIEW:
      actual_target = ATT_MATVIEW;
      break;
    case RELKIND_INDEX:
      actual_target = ATT_INDEX;
      break;
    case RELKIND_PARTITIONED_INDEX:
      actual_target = ATT_PARTITIONED_INDEX;
      break;
    case RELKIND_COMPOSITE_TYPE:
      actual_target = ATT_COMPOSITE_TYPE;
      break;
    case RELKIND_FOREIGN_TABLE:
      actual_target = ATT_FOREIGN_TABLE;
      break;
    case RELKIND_SEQUENCE:
      actual_target = ATT_SEQUENCE;
      break;
    default:
      actual_target = 0;
      break;
  }
  // Wrong target type?
  if ((actual_target & allowed_targets) === 0) {
    const action_str: Ptr = alter_table_type_to_string(cmdtype);
    if (action_str) {
      throw ereport(21, $c, 6845, 'ATSimplePermissions')(errcode(151027844), errmsg("ALTER action %s cannot be performed on relation \"%s\"", action_str, rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
    } else {
      // translator: %s is a group of some SQL keywords
      // internal error?
      throw elog(21, $c, 6853, 'ATSimplePermissions')("invalid ALTER action attempted on relation \"%s\"", rel.rd_rel.relname.data);
    }
  }
  // Permissions checks
  if (!object_ownercheck(RelationRelationId, rel.rd_id, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
  }
  if (!allowSystemTableMods && IsSystemRelation(rel)) {
    throw ereport(21, $c, 6863, 'ATSimplePermissions')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rel.rd_rel.relname.data));
  }
}

/**
 * ATSimpleRecursion
 *
 * Simple table recursion sufficient for most ALTER TABLE operations.
 * All direct and indirect children are processed in an unspecified order.
 * Note that if a child inherits from the original table via multiple
 * inheritance paths, it will be visited just once.
 */
export function ATSimpleRecursion(wqueue: Arr<List>, rel: RelationData, cmd: AlterTableCmd, recurse: boolean, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  // Propagate to children, if desired and if there are (or might be) any
  // children.
  if (recurse && rel.rd_rel.relhassubclass) {
    const relid: Oid = rel.rd_id;
    let child: ListCell = null;
    let children: List = null;
    children = find_all_inheritors(relid, lockmode, null);
    // find_all_inheritors does the recursive search of the inheritance
    // hierarchy, so all we have to do is process all of the relids in the
    // list that it returns.
    for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
      const childrelid: Oid = child.oid_value;
      let childrel: RelationData = null;
      if (childrelid === relid) {
        continue;
      }
      // find_all_inheritors already got lock
      childrel = relation_open(childrelid, NoLock);
      CheckAlterTableIsSafe(childrel);
      ATPrepCmd(wqueue, childrel, cmd, false, true, lockmode, context);
      relation_close(childrel, NoLock);
    }
  }
}

/**
 * Obtain list of partitions of the given table, locking them all at the given
 * lockmode and ensuring that they all pass CheckAlterTableIsSafe.
 *
 * This function is a no-op if the given relation is not a partitioned table;
 * in particular, nothing is done if it's a legacy inheritance parent.
 */
export function ATCheckPartitionsNotInUse(rel: RelationData, lockmode: LOCKMODE): void {
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    let inh: List = null;
    let cell: ListCell = null;
    inh = find_all_inheritors(rel.rd_id, lockmode, null);
    // first element is the parent rel; must ignore it
    for (let cell__state = for_each_from_setup(inh, 1); cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      let childrel: RelationData = null;
      // find_all_inheritors already got lock
      childrel = table_open(cell.oid_value, NoLock);
      CheckAlterTableIsSafe(childrel);
      table_close(childrel, NoLock);
    }
    list_free(inh);
  }
}

/**
 * ATTypedTableRecursion
 *
 * Propagate ALTER TYPE operations to the typed tables of that type.
 * Also check the RESTRICT/CASCADE behavior.  Given CASCADE, also permit
 * recursion to inheritance children of the typed tables.
 */
export function ATTypedTableRecursion(wqueue: Arr<List>, rel: RelationData, cmd: AlterTableCmd, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  let child: ListCell = null;
  let children: List = null;
  children = find_typed_table_dependencies(rel.rd_rel.reltype, rel.rd_rel.relname.data, cmd.behavior);
  for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
    const childrelid: Oid = child.oid_value;
    let childrel: RelationData = null;
    childrel = relation_open(childrelid, lockmode);
    CheckAlterTableIsSafe(childrel);
    ATPrepCmd(wqueue, childrel, cmd, true, true, lockmode, context);
    relation_close(childrel, NoLock);
  }
}

/**
 * find_composite_type_dependencies
 *
 * Check to see if the type "typeOid" is being used in a way that prevents
 * ALTER COLUMN / ALTER ATTRIBUTE on it.  For example, if it's used as a
 * column in some table (possibly nested several levels deep in composite
 * types, arrays, etc!), we must not allow it.  Eventually, we'd like to
 * propagate the check or rewrite operation into such tables, but for now,
 * just error out if we find any.
 *
 * Caller should provide either the associated relation of a rowtype, or a
 * type name (not both) for use in the error message, if any.
 *
 * Note that "typeOid" is not necessarily a composite type; it could also be
 * another container type such as an array or range, or a domain over one of
 * these things.  The name of this function is therefore somewhat historical,
 * but it's not worth changing.
 */
export function find_composite_type_dependencies(typeOid: Oid, origRelation: RelationData, origTypeName: Ptr): void {
  let visited: HTAB = null;
  const hctl = new HASHCTL();
  hctl.keysize = 4;
  hctl.entrysize = 4;
  hctl.hcxt = CurrentMemoryContext;
  visited = hash_create($("visited types"), 32n, hctl, HASH_ELEM | HASH_BLOBS | HASH_CONTEXT);
  // start small and extend
  find_composite_type_dependencies_recurse(typeOid, origRelation, origTypeName, visited);
  // We used to not record pg_depend entries in some cases where we really
  // should have.  Scan the catalog tables for those, too.
  find_missing_composite_type_dependencies(visited, origRelation, origTypeName);
  hash_destroy(visited);
}

/**
 * Recursive part of find_composite_type_dependencies.  'visited' keeps track
 * of types that have already been visited, to avoid duplicating work.
 */
export function find_composite_type_dependencies_recurse(typeOid_in: Oid, origRelation: RelationData, origTypeName: Ptr, visited: HTAB): void {
  const typeOid = scalarBox("u32", typeOid_in);
  let depRel: RelationData = null;
  let depScan: SysScanDescData = null;
  let depTup: HeapTupleData = null;
  const visited_already = [false];
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  // skip if we visited this type already
  hash_search(visited, typed(typeOid, "u32"), HASH_ENTER, visited_already);
  if (visited_already[0]) {
    return;
  }
  // We already hold a lock on the relation being ALTERed, but also lock its
  // rowtype (on first call), and its array type, domains, composite types
  // etc. that depend on the ALTERed type (as we recurse).  This ensures
  // that if a concurrent command is adding a new dependency to any of those
  // types, we will see it.
  LockDatabaseObject(TypeRelationId, typeOid[0], 0, AccessExclusiveLock);
  // We scan pg_depend to find those things that depend on the given type.
  // (We assume we can ignore refobjsubid for a type.)
  depRel = table_open(DependRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(TypeRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(typeOid[0]));
  depScan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 2, firstOf(key));
  while ((depTup = systable_getnext(depScan)) !== null) {
    const pg_depend: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(depTup));
    const depobj = new ObjectAddress();
    depobj.classId = pg_depend.classid;
    depobj.objectId = pg_depend.objid;
    depobj.objectSubId = pg_depend.objsubid;
    check_composite_type_dependency(depobj, typeOid[0], origRelation, origTypeName, visited);
  }
  systable_endscan(depScan);
  relation_close(depRel, AccessShareLock);
}

/**
 * check_composite_type_dependency
 *
 * Subroutine of find_composite_type_dependencies, to check whether a
 * dependency from "depobj" makes it unsafe to alter a column of "typeOid".
 * Some dependencies that would prevent dropping a composite type entirely
 * don't prevent ALTERing it.  This function is called after we have
 * established that there is a dependency, to look closer at whether the
 * dependency prevents ALTER or not.
 *
 * Caller should provide either the associated relation of a rowtype, or a
 * type name (not both) for use in the error message, if any.
 *
 * Note that "typeOid" is not necessarily a composite type; it could also be
 * another container type such as an array or range, or a domain over one of
 * these things.
 */
export function check_composite_type_dependency(depobj: ObjectAddress, typeOid: Oid, origRelation: RelationData, origTypeName: Ptr, visited: HTAB): void {
  const classid: Oid = depobj.classId;
  const objid: Oid = depobj.objectId;
  const objsubid: number = depobj.objectSubId;
  let catalog_tup: HeapTupleData = null;
  let expr: Node = null;
  let rel: RelationData = null;
  let tupleDesc: TupleDescData = null;
  let att: FormData_pg_attribute = null;
  let cform: FormData_pg_constraint = null;
  // By default, a dependency on a type prevents ALTERing it.  But we make
  // many exceptions for cases that are safe:
  switch (classid) {
    case OperatorRelationId:
      // Operators are OK.  The function implementing the operator will
      // have a dependency of its own and will be checked separately.
      break;
    case CastRelationId:
      // Casts are also OK.  If the cast uses a function, the function
      // will have a dependency of its own.
      break;
    case ProcedureRelationId:
      // A function that uses the composite type as its return or
      // argument type doesn't prevent ALTERing it.  But if the type is
      // used in the DEFAULT expressions or in a new-style SQL
      // function's body, we need to reject, because the expression
      // might contain Consts or other things that would become invalid.
      //
      // Fetch the procedure definition to see which parts are using the
      // type.  Lock it to make sure that a DEFAULT expression is not
      // added to it concurrently with CREATE OR REPLACE FUNCTION.
      LockDatabaseObject(ProcedureRelationId, objid, 0, AccessShareLock);
      catalog_tup = SearchSysCache1(PROCOID, ObjectIdGetDatum(objid));
      if (catalog_tup === null) {
        throw elog(21, $c, 7163, 'check_composite_type_dependency')("cache lookup failed for function %u", objid);
      }
      // Is it used in the argument DEFAULTs?
      expr = get_node_tree_attr(PROCOID, catalog_tup, Anum_pg_proc_proargdefaults);
      if (expr !== null && CheckTypeDependencyInExpr(expr, null, typeOid)) {
        report_type_used_in_expr(depobj, origRelation, origTypeName);
      }
      // Is it used in the SQL body?
      expr = get_node_tree_attr(PROCOID, catalog_tup, Anum_pg_proc_prosqlbody);
      if (expr !== null && CheckTypeDependencyInExpr(expr, null, typeOid)) {
        report_type_used_in_expr(depobj, origRelation, origTypeName);
      }
      // Otherwise, it must be used as a return or parameter type, which
      // is OK.
      ReleaseSysCache(catalog_tup);
      break;
    case ConstraintRelationId:
      // Constraints referencing the type usually forbid ALTERing it,
      // but there's one exception: a CHECK constraint on a domain
      // referencing the type itself is ignored, if the expression
      // doesn't refer to the type.  In other words, if the dependency
      // exists just because it's a CHECK constraint on the domain, that
      // doesn't prevent altering the underlying type.  (We assume that
      // the constraint cannot be reassigned to a different type, so no
      // need to hold the lock just to check 'contypid'.)
      catalog_tup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(objid));
      if (catalog_tup === null) {
        throw elog(21, $c, 7196, 'check_composite_type_dependency')("cache lookup failed for constraint %u", objid);
      }
      cform = FormData_pg_constraint.of(GETSTRUCT(catalog_tup));
      if (cform.contypid === typeOid) {
        // This is a CHECK constraint on the domain.  Look closer if
        // the expression actually refers to the target type.
        LockDatabaseObject(ConstraintRelationId, objid, 0, AccessShareLock);
        expr = get_node_tree_attr(CONSTROID, catalog_tup, Anum_pg_constraint_conbin);
        if (expr !== null && CheckTypeDependencyInExpr(expr, null, typeOid)) {
          report_type_used_in_expr(depobj, origRelation, origTypeName);
        }
      } else {
        // This is some other constraint using the type
        report_type_used_in_expr(depobj, origRelation, origTypeName);
      }
      ReleaseSysCache(catalog_tup);
      break;
    case TypeRelationId:
      // An array, domain, or range containing the given type doesn't
      // prevent altering it.  But recursively check for uses of this
      // type.  Note that any error message will mention the original
      // type not the container; this is intentional.
      find_composite_type_dependencies_recurse(objid, origRelation, origTypeName, visited);
      // A domain's default expression can embed a Const of the altered
      // type, however.  We must reject that.
      //
      // find_composite_type_dependencies_recurse() acquired a lock on
      // the type, so we don't need to acquire it here again to inspect
      // the default.
      catalog_tup = SearchSysCache1(TYPEOID, ObjectIdGetDatum(objid));
      if (catalog_tup === null) {
        throw elog(21, $c, 7240, 'check_composite_type_dependency')("cache lookup failed for type %u", objid);
      }
      expr = get_node_tree_attr(TYPEOID, catalog_tup, Anum_pg_type_typdefaultbin);
      if (expr !== null && CheckTypeDependencyInExpr(expr, null, typeOid)) {
        report_type_used_in_expr(depobj, origRelation, origTypeName);
      }
      ReleaseSysCache(catalog_tup);
      break;
    case RelationRelationId:
      rel = relation_open(objid, AccessShareLock);
      tupleDesc = rel.rd_att;
      // First check for a dependency from a specific column.  (We
      // assume system columns are never of interesting types.)
      if (objsubid > 0 && objsubid <= tupleDesc.natts) {
        att = TupleDescAttr(tupleDesc, objsubid - 1);
      } else {
        // We treat a whole-row dependency the same as a dependency
        // from a specific column, if the relation also has a column
        // of the given type.  This is because we used to have a gap
        // in dependency tracking: expression indexes didn't store a
        // dependency on the indexed type returned by the expression.
        // That was a bug, but in many typical cases, the expression
        // still had a dependency on the row type, so we can often
        // still catch it here.  Treat it as if the dependency was on
        // the column.  (It could also be that the target type is
        // embedded in some container type that is stored in an index
        // column, but the previous recursion should catch such
        // cases.)
        //
        // Any cases of missing dependencies not caught here are
        // handled by find_missing_composite_type_dependencies().
        att = null;
        for (let attno: number = 1; attno <= tupleDesc.natts; attno++) {
          att = TupleDescAttr(tupleDesc, attno - 1);
          if (att.atttypid === typeOid && !att.attisdropped) {
            break;
          }
          att = null;
        }
      }
      if (att) {
        // A column uses the datatype.
        //
        // We definitely should reject if the relation has storage.
        //
        // If it's partitioned, then perhaps we wouldn't have to
        // reject: if there are partitions then we'll fail when we
        // find one, else there is no stored data to worry about.
        // However, it's possible that the type change would affect
        // conclusions about whether the type is sortable or hashable
        // and thus (if it's a partitioning column) break the
        // partitioning rule.  For now, reject for partitioned rels
        // too.
        //
        // Foreign tables don't have storage as such, but they can
        // have statistics stored in the pg_statistic table.  (It
        // might be better to remove the statistics than fail the
        // operation, but with the current code structure, it'd be
        // inconvenient to memorize the need for removing the
        // statistics.  Note that if we allowed partitioned tables
        // here, they could also have statistics.)
        if (rel.rd_rel.relkind === 114 /* 'r' */ || rel.rd_rel.relkind === 105 /* 'i' */ || rel.rd_rel.relkind === 83 /* 'S' */ || rel.rd_rel.relkind === 116 /* 't' */ || rel.rd_rel.relkind === 109 /* 'm' */ || (rel.rd_rel.relkind === 112 /* 'p' */ || rel.rd_rel.relkind === 73 /* 'I' */) || rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
          report_type_used_in_column(rel.rd_rel.relname.data, att.attname.data, origRelation, origTypeName);
        }
        if (rel.rd_rel.reltype !== 0 && rel.rd_rel.reltype !== typeOid) {
          // A view or composite type itself isn't a problem, but we
          // must recursively check for indirect dependencies via
          // its rowtype.
          find_composite_type_dependencies_recurse(rel.rd_rel.reltype, origRelation, origTypeName, visited);
        }
      }
      // If it's a dependency on the type as whole, look closer what
      // exactly in the relation uses it.  Some uses don't prevent
      // ALTERing the rowtype, but others do.
      //
      // NOTE: We must not use the expressions cached in the relcache,
      // because they go through eval_const_expressions(), which could
      // fold away the thing that caused the dependency.
      if (objsubid === 0) {
        // If the type is used in a PARTITION BY expression, must be
        // rejected.
        if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
          let partexprs: List = null;
          let lc: ListCell = null;
          catalog_tup = SearchSysCache1(PARTRELID, ObjectIdGetDatum(rel.rd_id));
          if (catalog_tup === null) {
            throw elog(21, $c, 7356, 'check_composite_type_dependency')("cache lookup failed for partition key of relation %u", rel.rd_id);
          }
          partexprs = get_node_tree_attr(PARTRELID, catalog_tup, Anum_pg_partitioned_table_partexprs) as any as List;
          for (let lc__state = { l: partexprs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
            const partexpr: Node = lc.ptr_value;
            // Check if it's the PARTITION BY's return type.
            //
            // (This could be allowed as long as the table has no
            // partitions.  The problem really only arises from
            // the partition bounds stored in the 'relpartbound'
            // of the partitions.  But it's not worth
            // distinguishing that case.)
            //
            // We had a gap in our dependency tracking in the
            // past, and didn't record a pg_depend entry for
            // these.  Any missing dependencies not caught here
            // are handled by
            // find_missing_composite_type_dependencies().
            if (exprType(partexpr) === typeOid) {
              report_type_used_in_expr(depobj, origRelation, origTypeName);
            }
            // Check if the expression uses the rowtype.  We must
            // reject that case because otherwise we'd need to
            // rewrite the expression stored in the catalog, as
            // well as the partition bounds of all the partitions,
            // and also because the data might no longer be in the
            // correct partitions according to the new datatype's
            // sort order.
            if (CheckTypeDependencyInSingleRelExpr(partexpr, rel.rd_id, typeOid)) {
              report_type_used_in_expr(depobj, origRelation, origTypeName);
            }
          }
          ReleaseSysCache(catalog_tup);
        }
        // If it's an expression or partial index, must reject if the
        // expressions use the rowtype (it might include Consts).
        //
        // If an index uses the target type as a column, we will
        // rebuild it, but RememberAllDependentForRebuilding() doesn't
        // handle whole-row dependencies.
        if (rel.rd_indextuple) {
          expr = get_node_tree_attr(INDEXRELID, rel.rd_indextuple, Anum_pg_index_indexprs);
          if (expr) {
            if (CheckTypeDependencyInSingleRelExpr(expr, rel.rd_id, typeOid)) {
              report_type_used_in_expr(depobj, origRelation, origTypeName);
            }
            // If it's the *return type* of an index expression,
            // it becomes a column type and we checked that above
            // already.
          }
          expr = get_node_tree_attr(INDEXRELID, rel.rd_indextuple, Anum_pg_index_indpred);
          if (expr) {
            if (CheckTypeDependencyInSingleRelExpr(expr, rel.rd_id, typeOid)) {
              report_type_used_in_expr(depobj, origRelation, origTypeName);
            }
          }
        }
        // We have now checked for all the known reasons that a
        // relation might depend on a type that prevents ALTERing it.
        // There are two reasons left that don't prevent ALTER: the
        // type is the table's reltype, or its TYPE OF type.  (The
        // TYPE OF case might still prevent the operation, but that's
        // handled separately by find_typed_table_dependencies())
        if (rel.rd_rel.reltype === typeOid || rel.rd_rel.reloftype === typeOid) {
          // ok
        } else {
          // We've covered all reasons for this dependency to exist,
          // so why are we here?  Better play safe and reject it.
          report_type_used_in_expr(depobj, origRelation, origTypeName);
        }
      }
      relation_close(rel, AccessShareLock);
      break;
    case PublicationRelRelationId:
      // pg_publication_rel.prqual contains an expression.  It should
      // not contain user-defined types, but CREATE PUBLICATION's
      // definition of a user-defined type is different from a pinned
      // object, so we might see these.
      report_type_used_in_expr(depobj, origRelation, origTypeName);
      break;
    case RewriteRelationId:
    case AttrDefaultRelationId:
    case TriggerRelationId:
    case PolicyRelationId:
    case StatisticExtRelationId:
    default:
      // Forbid anything else
      report_type_used_in_expr(depobj, origRelation, origTypeName);
      break;
  }
}

/**
 * report_type_used_in_column
 *
 * Complain that the ALTER can't proceed because a column uses the type being
 * altered.
 */
export function report_type_used_in_column(relname: Ptr, attname: Ptr, origRelation: RelationData, origTypeName: Ptr): void {
  if (origTypeName) {
    throw ereport(21, $c, 7490, 'report_type_used_in_column')(errcode(1088), errmsg("cannot alter type \"%s\" because column \"%s.%s\" uses it", origTypeName, relname, attname));
  } else if (origRelation.rd_rel.relkind === RELKIND_COMPOSITE_TYPE) {
    throw ereport(21, $c, 7496, 'report_type_used_in_column')(errcode(1088), errmsg("cannot alter type \"%s\" because column \"%s.%s\" uses it", origRelation.rd_rel.relname.data, relname, attname));
  } else if (origRelation.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    throw ereport(21, $c, 7502, 'report_type_used_in_column')(errcode(1088), errmsg("cannot alter foreign table \"%s\" because column \"%s.%s\" uses its row type", origRelation.rd_rel.relname.data, relname, attname));
  } else {
    throw ereport(21, $c, 7508, 'report_type_used_in_column')(errcode(1088), errmsg("cannot alter table \"%s\" because column \"%s.%s\" uses its row type", origRelation.rd_rel.relname.data, relname, attname));
  }
}

/**
 * report_type_used_in_expr
 *
 * Complain that the ALTER can't proceed because a stored expression holds a
 * value of the type being altered.
 */
export function report_type_used_in_expr(obj: ObjectAddress, origRelation: RelationData, origTypeName: Ptr): void {
  const objdesc: Ptr = getObjectDescription(obj, false);
  if (origTypeName) {
    throw ereport(21, $c, 7528, 'report_type_used_in_expr')(errcode(1088), errmsg("cannot alter type \"%s\" because %s uses it", origTypeName, objdesc));
  }
  if (origRelation.rd_rel.relkind === RELKIND_COMPOSITE_TYPE) {
    throw ereport(21, $c, 7534, 'report_type_used_in_expr')(errcode(1088), errmsg("cannot alter type \"%s\" because %s uses it", origRelation.rd_rel.relname.data, objdesc));
  }
  if (origRelation.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    throw ereport(21, $c, 7540, 'report_type_used_in_expr')(errcode(1088), errmsg("cannot alter foreign table \"%s\" because %s uses its row type", origRelation.rd_rel.relname.data, objdesc));
  }
  throw ereport(21, $c, 7545, 'report_type_used_in_expr')(errcode(1088), errmsg("cannot alter table \"%s\" because %s uses its row type", origRelation.rd_rel.relname.data, objdesc));
}

/** Read a pg_node_tree column's value as a Node */
export function get_node_tree_attr(cacheId: SysCacheIdentifier, tup: HeapTupleData, attnum: AttrNumber): Node {
  let val: Datum = 0;
  const isnull = [false];
  val = SysCacheGetAttr(cacheId, tup, attnum, isnull);
  if (isnull[0]) {
    return null;
  }
  return stringToNode(text_to_cstring(DatumGetPointer(val)));
}

/**
 * find_missing_composite_type_dependencies
 *
 * In the past, we failed to record pg_depend entries for a few cases that
 * clearly form a dependency and should prevent you from ALTERing a rowtype.
 * This function scans the catalogs for the missing dependencies.
 * Unfortunately, these need to resort to sequential scans, which is slow.
 */
export function find_missing_composite_type_dependencies(types: HTAB, origRelation: RelationData, origTypeName: Ptr): void {
  let catalog_rel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // A partition bound is stored as a Const of the PARTITION BY expression's
  // result type.  However, we used to not record a pg_depend entry for
  // that.  Often an expression depends on its result type for other
  // reasons, for example a Const does record a dependency on its type, but
  // as a counter-example, a function call records a dependency only on the
  // function, not on its return type.
  //
  // To find such missing dependencies, scan pg_partitioned_table directly
  // for a key expression that produces typeOid.
  //
  // The expression might return the target type directly, or wrapped in a
  // container such as an array or a range.  We only check for the direct
  // case here, containers are handled by the recursion from
  // find_composite_type_dependencies()
  catalog_rel = table_open(PartitionedRelationId, AccessShareLock);
  scan = systable_beginscan(catalog_rel, InvalidOid, false, null, 0, null);
  while ((tup = systable_getnext(scan)) !== null) {
    let exprs: List = null;
    // Is the *result* of the PARTITION BY expression a problem?
    exprs = get_node_tree_attr(PARTRELID, tup, Anum_pg_partitioned_table_partexprs) as any as List;
    {
      let expr: Node = null;
      let expr__outerloop: Node = intPtr(1);
      for (; expr__outerloop; expr__outerloop = null) {
        for (let expr__state = { l: exprs, i: 0 } as ForEachState; expr__state.l !== null && expr__state.i < expr__state.l.length && (expr = ListCell.at(expr__state.l.elements, expr__state.i).ptr_value, true); expr__state.i++) {
          const resultType = scalarBox("u32", exprType(expr));
          if (hash_search(types, typed(resultType, "u32"), HASH_FIND, null)) {
            const form: FormData_pg_partitioned_table = FormData_pg_partitioned_table.of(GETSTRUCT(tup));
            const obj = new ObjectAddress();
            obj.classId = 1259;
            obj.objectId = form.partrelid;
            obj.objectSubId = 0;
            report_type_used_in_expr(obj, origRelation, origTypeName);
          }
        }
      }
    }
  }
  systable_endscan(scan);
  table_close(catalog_rel, AccessShareLock);
  // Similarly, an expression index whose expression returns the target type
  // stores datums of that type in the index, but we used to not record a
  // pg_depend entry for that.  Scan pg_index for those.
  //
  // The predicate of a partial index always returns a boolean, so we don't
  // need to worry about that here.
  catalog_rel = table_open(IndexRelationId, AccessShareLock);
  scan = systable_beginscan(catalog_rel, InvalidOid, false, null, 0, null);
  while ((tup = systable_getnext(scan)) !== null) {
    let exprs: List = null;
    exprs = get_node_tree_attr(INDEXRELID, tup, Anum_pg_index_indexprs) as any as List;
    {
      let expr: Node = null;
      let expr__outerloop: Node = intPtr(1);
      for (; expr__outerloop; expr__outerloop = null) {
        for (let expr__state = { l: exprs, i: 0 } as ForEachState; expr__state.l !== null && expr__state.i < expr__state.l.length && (expr = ListCell.at(expr__state.l.elements, expr__state.i).ptr_value, true); expr__state.i++) {
          const resultType = scalarBox("u32", exprType(expr));
          if (hash_search(types, typed(resultType, "u32"), HASH_FIND, null)) {
            const index: FormData_pg_index = FormData_pg_index.of(GETSTRUCT(tup));
            const obj = new ObjectAddress();
            obj.classId = 1259;
            obj.objectId = index.indexrelid;
            obj.objectSubId = 0;
            report_type_used_in_expr(obj, origRelation, origTypeName);
          }
        }
      }
    }
  }
  systable_endscan(scan);
  table_close(catalog_rel, AccessShareLock);
  // Similarly, extended statistics on an expression that returns the target
  // type stores a datum of the type into pg_statistic_ext_data at ANALYZE
  // time, and we used to not record a pg_depend entry for that either. Scan
  // pg_statistic_ext for those.
  catalog_rel = table_open(StatisticExtRelationId, AccessShareLock);
  scan = systable_beginscan(catalog_rel, InvalidOid, false, null, 0, null);
  while ((tup = systable_getnext(scan)) !== null) {
    let exprs: List = null;
    exprs = get_node_tree_attr(STATEXTOID, tup, Anum_pg_statistic_ext_stxexprs) as any as List;
    {
      let expr: Node = null;
      let expr__outerloop: Node = intPtr(1);
      for (; expr__outerloop; expr__outerloop = null) {
        for (let expr__state = { l: exprs, i: 0 } as ForEachState; expr__state.l !== null && expr__state.i < expr__state.l.length && (expr = ListCell.at(expr__state.l.elements, expr__state.i).ptr_value, true); expr__state.i++) {
          const resultType = scalarBox("u32", exprType(expr));
          if (hash_search(types, typed(resultType, "u32"), HASH_FIND, null)) {
            const form: FormData_pg_statistic_ext = FormData_pg_statistic_ext.of(GETSTRUCT(tup));
            const obj = new ObjectAddress();
            obj.classId = 3381;
            obj.objectId = form.oid;
            obj.objectSubId = 0;
            report_type_used_in_expr(obj, origRelation, origTypeName);
          }
        }
      }
    }
  }
  systable_endscan(scan);
  table_close(catalog_rel, AccessShareLock);
}

/**
 * find_typed_table_dependencies
 *
 * Check to see if a composite type is being used as the type of a
 * typed table.  Abort if any are found and behavior is RESTRICT.
 * Else return the list of tables.
 */
export function find_typed_table_dependencies(typeOid: Oid, typeName: Ptr, behavior: DropBehavior): List {
  let classRel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let result: List = null;
  classRel = table_open(RelationRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_class_reloftype, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(typeOid));
  scan = table_beginscan_catalog(classRel, 1, firstOf(key));
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const classform: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
    if (behavior === DROP_RESTRICT) {
      throw ereport(21, $c, 7718, 'find_typed_table_dependencies')(errcode(16909442), errmsg("cannot alter type \"%s\" because it is the type of a typed table", typeName), errhint("Use ALTER ... CASCADE to alter the typed tables too."));
    } else {
      result = lappend_oid(result, classform.oid);
    }
  }
  table_endscan(scan);
  table_close(classRel, AccessShareLock);
  return result;
}

/**
 * check_of_type
 *
 * Check whether a type is suitable for CREATE TABLE OF/ALTER TABLE OF.  If it
 * isn't suitable, throw an error.  Currently, we require that the type
 * originated with CREATE TYPE AS.  We could support any row type, but doing so
 * would require handling a number of extra corner cases in the DDL commands.
 * (Also, allowing domain-over-composite would open up a can of worms about
 * whether and how the domain's constraints should apply to derived tables.)
 */
export function check_of_type(typetuple: HeapTupleData): void {
  const typ: FormData_pg_type = FormData_pg_type.of(GETSTRUCT(typetuple));
  let typeOk: boolean = false;
  if (typ.typtype === TYPTYPE_COMPOSITE) {
    let typeRelation: RelationData = null;
    typeRelation = relation_open(typ.typrelid, AccessShareLock);
    typeOk = typeRelation.rd_rel.relkind === RELKIND_COMPOSITE_TYPE;
    // Close the parent rel, but keep our AccessShareLock on it until xact
    // commit.  That will prevent someone else from deleting or ALTERing
    // the type before the typed table creation/conversion commits.
    relation_close(typeRelation, NoLock);
    if (!typeOk) {
      throw ereport(21, $c, 7766, 'check_of_type')(errcode(151027844), errmsg("type %s is the row type of another table", format_type_be(typ.oid)), errdetail("A typed table must use a stand-alone composite type created with CREATE TYPE."));
    }
  } else {
    throw ereport(21, $c, 7773, 'check_of_type')(errcode(151027844), errmsg("type %s is not a composite type", format_type_be(typ.oid)));
  }
}

/**
 * ALTER TABLE ADD COLUMN
 *
 * Adds an additional attribute to a relation making the assumption that
 * CHECK, NOT NULL, and FOREIGN KEY constraints will be removed from the
 * AT_AddColumn AlterTableCmd by parse_utilcmd.c and added as independent
 * AlterTableCmd's.
 *
 * ADD COLUMN cannot use the normal ALTER TABLE recursion mechanism, because we
 * have to decide at runtime whether to recurse or not depending on whether we
 * actually add a column or merely merge with an existing column.  (We can't
 * check this in a static pre-pass because it won't handle multiple inheritance
 * situations correctly.)
 */
export function ATPrepAddColumn(wqueue: Arr<List>, rel: RelationData, recurse: boolean, recursing: boolean, is_view: boolean, cmd: AlterTableCmd, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  if (rel.rd_rel.reloftype !== 0 && !recursing) {
    throw ereport(21, $c, 7800, 'ATPrepAddColumn')(errcode(151027844), errmsg("cannot add column to typed table"));
  }
  if (rel.rd_rel.relkind === RELKIND_COMPOSITE_TYPE) {
    ATTypedTableRecursion(wqueue, rel, cmd, lockmode, context);
  }
  if (recurse && !is_view) {
    cmd.recurse = true;
  }
}

/**
 * Add a column to a table.  The return value is the address of the
 * new column in the parent relation.
 *
 * cmd is pass-by-ref so that we can replace it with the parse-transformed
 * copy (but that happens only after we check for IF NOT EXISTS).
 */
export function ATExecAddColumn(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, cmd: Arr<AlterTableCmd>, recurse: boolean, recursing: boolean, lockmode: LOCKMODE, cur_pass: number, context: AlterTableUtilityContext): ObjectAddress {
  let $n: number;
  const myrelid: Oid = rel.rd_id;
  let colDef: ColumnDef = cmd[0].def as any as ColumnDef;
  const if_not_exists: boolean = cmd[0].missing_ok;
  let pgclass: RelationData = null;
  let attrdesc: RelationData = null;
  let reltup: HeapTupleData = null;
  let relform: FormData_pg_class = null;
  let attribute: FormData_pg_attribute = null;
  let newattnum: number = 0;
  let relkind: number = 0;
  let defval: Expr = null;
  let children: List = null;
  let child: ListCell = null;
  const childcmd = [null] as Arr<AlterTableCmd>;
  let tupdesc: TupleDescData = null;
  let attextrap: FormExtraData_pg_attribute = null;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  // At top level, permission check was done in ATPrepCmd, else do it
  if (recursing) {
    ATSimplePermissions(cmd[0].subtype, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
  }
  if (rel.rd_rel.relispartition && !recursing) {
    throw ereport(21, $c, 7852, 'ATExecAddColumn')(errcode(151027844), errmsg("cannot add column to a partition"));
  }
  attrdesc = table_open(AttributeRelationId, RowExclusiveLock);
  // Are we adding the column to a recursion child?  If so, check whether to
  // merge with an existing definition for the column.  If we do merge, we
  // must not recurse.  Children will already have the column, and recursing
  // into them would mess up attinhcount.
  if (colDef.inhcount > 0) {
    let tuple: HeapTupleData = null;
    // Does child already have a column by this name?
    tuple = SearchSysCacheCopyAttName(myrelid, colDef.colname);
    if (tuple !== null) {
      const childatt: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tuple));
      const ctypeId = [0];
      const ctypmod = [0];
      let ccollid: Oid = 0;
      // Child column must match on type, typmod, and collation
      typenameTypeIdAndMod(null, colDef.typeName, ctypeId, ctypmod);
      if (ctypeId[0] !== childatt.atttypid || ctypmod[0] !== childatt.atttypmod) {
        throw ereport(21, $c, 7881, 'ATExecAddColumn')(errcode(67141764), errmsg("child table \"%s\" has different type for column \"%s\"", rel.rd_rel.relname.data, colDef.colname));
      }
      ccollid = GetColumnDefCollation(null, colDef, ctypeId[0]);
      if (ccollid !== childatt.attcollation) {
        throw ereport(21, $c, 7887, 'ATExecAddColumn')(errcode(17432708), errmsg("child table \"%s\" has different collation for column \"%s\"", rel.rd_rel.relname.data, colDef.colname), errdetail("\"%s\" versus \"%s\"", get_collation_name(ccollid), get_collation_name(childatt.attcollation)));
      }
      // Bump the existing child att's inhcount
      if (($n = childatt.attinhcount + 1) !== (childatt.attinhcount = toInt16($n))) {
        throw ereport(21, $c, 7898, 'ATExecAddColumn')(errcode(261), errmsg("too many inheritance parents"));
      }
      CatalogTupleUpdate(attrdesc, tuple.t_self, tuple);
      heap_freetuple(tuple);
      // Inform the user about the merge
      ereport(18, $c, 7906, 'ATExecAddColumn')?.(errmsg("merging definition of column \"%s\" for child \"%s\"", colDef.colname, rel.rd_rel.relname.data));
      table_close(attrdesc, RowExclusiveLock);
      // Make the child column change visible
      CommandCounterIncrement();
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  // skip if the name already exists and if_not_exists is true
  if (!check_for_column_name_collision(rel, colDef.colname, if_not_exists)) {
    table_close(attrdesc, RowExclusiveLock);
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Okay, we need to add the column, so go ahead and do parse
  // transformation.  This can result in queueing up, or even immediately
  // executing, subsidiary operations (such as creation of unique indexes);
  // so we mustn't do it until we have made the if_not_exists check.
  //
  // When recursing, the command was already transformed and we needn't do
  // so again.  Also, if context isn't given we can't transform.  (That
  // currently happens only for AT_AddColumnToView; we expect that view.c
  // passed us a ColumnDef that doesn't need work.)
  if (context !== null && !recursing) {
    cmd[0] = ATParseTransformCmd(wqueue, tab, rel, cmd[0], recurse, lockmode, cur_pass, context);
    colDef = cmd[0].def as any as ColumnDef;
  }
  // Regular inheritance children are independent enough not to inherit the
  // identity column from parent hence cannot recursively add identity
  // column if the table has inheritance children.
  //
  // Partitions, on the other hand, are integral part of a partitioned table
  // and inherit identity column.  Hence propagate identity column down the
  // partition hierarchy.
  if (colDef.identity !== 0 && recurse && rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE && find_inheritance_children(myrelid, NoLock) !== null) {
    throw ereport(21, $c, 7958, 'ATExecAddColumn')(errcode(101056644), errmsg("cannot recursively add identity column to table that has child tables"));
  }
  pgclass = table_open(RelationRelationId, RowExclusiveLock);
  reltup = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(myrelid), 0, 0, 0);
  if (reltup === null) {
    throw elog(21, $c, 7966, 'ATExecAddColumn')("cache lookup failed for relation %u", myrelid);
  }
  relform = FormData_pg_class.of(GETSTRUCT(reltup));
  relkind = relform.relkind;
  // Determine the new attribute's number
  newattnum = relform.relnatts + 1;
  if (newattnum > MaxHeapAttributeNumber) {
    throw ereport(21, $c, 7973, 'ATExecAddColumn')(errcode(17039621), errmsg("tables can have at most %d columns", 1600));
  }
  // Construct new attribute's pg_attribute entry.
  tupdesc = BuildDescForRelation(list_make1_impl(T_List, list_make_ptr_cell(colDef)));
  attribute = TupleDescAttr(tupdesc, 0);
  // Fix up attribute number
  attribute.attnum = toInt16(newattnum);
  // make sure datatype is legal for a column
  CheckAttributeType(attribute.attname.data, attribute.atttypid, attribute.attcollation, list_make1_impl(T_OidList, list_make_oid_cell(rel.rd_rel.reltype)), attribute.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL ? CHKATYPE_IS_VIRTUAL : 0);
  // Set up information to set the new attribute's version, if needed (the
  // relation has a versioned rowtype).
  if (HasVersionedAttributes(rel)) {
    const attversion: XLogRecPtr = GetNextAttributeVersion();
    // We rely on the version to be monotonic, so make sure that's true,
    // like SetAttributeVersionInTuple() does.
    if (attversion <= TupleDescGetVersion(rel.rd_att)) {
      throw elog(21, $c, 8007, 'ATExecAddColumn')("version of attribute is not increasing");
    }
    const attextra = new FormExtraData_pg_attribute();
    attextra.isnull = true;
    attextra.attoptions.value = attoptions_set_version(0, true, attversion);
    attextra.attoptions.isnull = false;
    attextrap = attextra;
  }
  InsertPgAttributeTuples(attrdesc, tupdesc, myrelid, attextrap, null);
  table_close(attrdesc, RowExclusiveLock);
  // Update pg_class tuple as appropriate
  relform.relnatts = toInt16(newattnum);
  CatalogTupleUpdate(pgclass, reltup.t_self, reltup);
  heap_freetuple(reltup);
  // Post creation hook for new attribute
  if (object_access_hook) {
    RunObjectPostCreateHook(1259, myrelid, newattnum, false);
  }
  table_close(pgclass, RowExclusiveLock);
  // Make the attribute's catalog entry visible
  CommandCounterIncrement();
  // Store the DEFAULT, if any, in the catalogs
  if (colDef.raw_default) {
    let rawEnt: RawColumnDefault = null;
    rawEnt = new RawColumnDefault();
    rawEnt.attnum = attribute.attnum;
    rawEnt.raw_default = copyObjectImpl(colDef.raw_default);
    rawEnt.generated = colDef.generated;
    // This function is intended for CREATE TABLE, so it processes a
    // _list_ of defaults, but we just do one.
    AddRelationNewConstraints(rel, list_make1_impl(T_List, list_make_ptr_cell(rawEnt)), null, false, true, false, null);
    // Make the additional catalog changes visible
    CommandCounterIncrement();
  }
  // Tell Phase 3 to fill in the default expression, if there is one.
  //
  // If there is no default, Phase 3 doesn't have to do anything, because
  // that effectively means that the default is NULL.  The heap tuple access
  // routines always check for attnum > # of attributes in tuple, and return
  // NULL if so, so without any modification of the tuple data we will get
  // the effect of NULL values in the new column.
  //
  // An exception occurs when the new column is of a domain type: the domain
  // might have a not-null constraint, or a check constraint that indirectly
  // rejects nulls.  If there are any domain constraints then we construct
  // an explicit NULL default value that will be passed through
  // CoerceToDomain processing.  (This is a tad inefficient, since it causes
  // rewriting the table which we really wouldn't have to do; but we do it
  // to preserve the historical behavior that such a failure will be raised
  // only if the table currently contains some rows.)
  //
  // Note: we use build_column_default, and not just the cooked default
  // returned by AddRelationNewConstraints, so that the right thing happens
  // when a datatype's default applies.
  //
  // Note: it might seem that this should happen at the end of Phase 2, so
  // that the effects of subsequent subcommands can be taken into account.
  // It's intentional that we do it now, though.  The new column should be
  // filled according to what is said in the ADD COLUMN subcommand, so that
  // the effects are the same as if this subcommand had been run by itself
  // and the later subcommands had been issued in new ALTER TABLE commands.
  //
  // We can skip this entirely for relations without storage, since Phase 3
  // is certainly not going to touch them.
  if (relkind === 114 /* 'r' */ || relkind === 105 /* 'i' */ || relkind === 83 /* 'S' */ || relkind === 116 /* 't' */ || relkind === 109 /* 'm' */) {
    let has_domain_constraints: boolean = false;
    let has_missing: boolean = false;
    // For an identity column, we can't use build_column_default(),
    // because the sequence ownership isn't set yet.  So do it manually.
    if (colDef.identity) {
      const nve: NextValueExpr = makeNode(NextValueExpr, T_NextValueExpr);
      nve.seqid = RangeVarGetRelidExtended(colDef.identitySequence, 0, 0, null, null);
      nve.typeId = attribute.atttypid;
      defval = nve;
    } else {
      defval = build_column_default(rel, attribute.attnum) as any as Expr;
    }
    // Build CoerceToDomain(NULL) expression if needed
    has_domain_constraints = DomainHasConstraints(attribute.atttypid, null);
    if (defval === null && has_domain_constraints) {
      let baseTypeId: Oid = 0;
      const baseTypeMod = [0];
      let baseTypeColl: Oid = 0;
      baseTypeMod[0] = attribute.atttypmod;
      baseTypeId = getBaseTypeAndTypmod(attribute.atttypid, baseTypeMod);
      baseTypeColl = get_typcollation(baseTypeId);
      defval = makeNullConst(baseTypeId, baseTypeMod[0], baseTypeColl);
      defval = coerce_to_target_type(null, defval as any as Node, baseTypeId, attribute.atttypid, attribute.atttypmod, COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1) as any as Expr;
      if (defval === null) {
        // should not happen
        throw elog(21, $c, 8134, 'ATExecAddColumn')("failed to coerce base type to domain");
      }
    }
    if (defval) {
      let newval: NewColumnValue = null;
      // Prepare defval for execution, either here or in Phase 3
      defval = expression_planner(defval);
      // Add the new default to the newvals list
      newval = new NewColumnValue();
      newval.attnum = attribute.attnum;
      newval.expr = defval;
      newval.is_generated = colDef.generated !== 0 /* \x0 */;
      tab.newvals = lappend(tab.newvals, newval);
      // Attempt to skip a complete table rewrite by storing the
      // specified DEFAULT value outside of the heap.  This is only
      // allowed for plain relations and non-generated columns, and the
      // default expression can't be volatile (stable is OK).  Note that
      // contain_volatile_functions deems CoerceToDomain immutable, but
      // here we consider that coercion to a domain with constraints is
      // volatile; else it might fail even when the table is empty.
      if (rel.rd_rel.relkind === RELKIND_RELATION && colDef.generated === 0 && !has_domain_constraints && !contain_volatile_functions(defval as any as Node)) {
        let estate: EState = null;
        let exprState: ExprState = null;
        let missingval: Datum = 0;
        const missingIsNull = [false];
        // Evaluate the default expression
        estate = CreateExecutorState();
        exprState = ExecPrepareExpr(defval, estate);
        missingval = ExecEvalExpr(exprState, estate.es_per_tuple_exprcontext ? estate.es_per_tuple_exprcontext : MakePerTupleExprContext(estate), missingIsNull);
        // If it turns out NULL, nothing to do; else store it
        if (!missingIsNull[0]) {
          StoreAttrMissingVal(rel, attribute.attnum, missingval);
          // Make the additional catalog change visible
          CommandCounterIncrement();
          has_missing = true;
        }
        FreeExecutorState(estate);
      } else {
        // Failed to use missing mode.  We have to do a table rewrite
        // to install the value --- unless it's a virtual generated
        // column.
        if (colDef.generated !== ATTRIBUTE_GENERATED_VIRTUAL) {
          tab.rewrite |= AT_REWRITE_DEFAULT_VAL;
        }
      }
    }
    if (!has_missing) {
      // If the new column is NOT NULL, and there is no missing value,
      // tell Phase 3 it needs to check for NULLs.
      tab.verify_new_notnull = (+tab.verify_new_notnull | +colDef.is_not_null) !== 0;
    }
  }
  // Add needed dependency entries for the new column.
  add_column_datatype_dependency(myrelid, newattnum, attribute.atttypid);
  add_column_collation_dependency(myrelid, newattnum, attribute.attcollation);
  // Propagate to children as appropriate.  Unlike most other ALTER
  // routines, we have to do this one level of recursion at a time; we can't
  // use find_all_inheritors to do it in one pass.
  children = find_inheritance_children(rel.rd_id, lockmode);
  // If we are told not to recurse, there had better not be any child
  // tables; else the addition would put them out of step.
  if (children !== null && !recurse) {
    throw ereport(21, $c, 8228, 'ATExecAddColumn')(errcode(101056644), errmsg("column must be added to child tables too"));
  }
  // Children should see column as singly inherited
  if (!recursing) {
    childcmd[0] = copyObjectImpl(cmd[0]);
    colDef = childcmd[0].def as any as ColumnDef;
    colDef.inhcount = 1;
    colDef.is_local = false;
  } else {
    childcmd[0] = cmd[0]; // no need to copy again
  }
  for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
    const childrelid: Oid = child.oid_value;
    let childrel: RelationData = null;
    let childtab: AlteredTableInfo = null;
    // find_inheritance_children already got lock
    childrel = table_open(childrelid, NoLock);
    CheckAlterTableIsSafe(childrel);
    // Find or create work queue entry for this table
    childtab = ATGetQueueEntry(wqueue, childrel);
    // Recurse to child; return value is ignored
    ATExecAddColumn(wqueue, childtab, childrel, childcmd, recurse, true, lockmode, cur_pass, context);
    table_close(childrel, NoLock);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = myrelid;
  address.objectSubId = newattnum;
  return address;
}

/**
 * If a new or renamed column will collide with the name of an existing
 * column and if_not_exists is false then error out, else do nothing.
 */
export function check_for_column_name_collision(rel: RelationData, colname: Ptr, if_not_exists: boolean): boolean {
  let attTuple: HeapTupleData = null;
  let attnum: number = 0;
  // this test is deliberately not attisdropped-aware, since if one tries to
  // add a column matching a dropped column name, it's gonna fail anyway.
  attTuple = SearchSysCache2(ATTNAME, ObjectIdGetDatum(rel.rd_id), colname ?? 0);
  if (attTuple === null) {
    return true;
  }
  attnum = FormData_pg_attribute.of(GETSTRUCT(attTuple)).attnum;
  ReleaseSysCache(attTuple);
  // We throw a different error message for conflicts with system column
  // names, since they are normally not shown and the user might otherwise
  // be confused about the reason for the conflict.
  if (attnum <= 0) {
    throw ereport(21, $c, 8298, 'check_for_column_name_collision')(errcode(16806020), errmsg("column name \"%s\" conflicts with a system column name", colname));
  } else {
    if (if_not_exists) {
      ereport(18, $c, 8306, 'check_for_column_name_collision')?.(errcode(16806020), errmsg("column \"%s\" of relation \"%s\" already exists, skipping", colname, rel.rd_rel.relname.data));
      return false;
    }
    throw ereport(21, $c, 8313, 'check_for_column_name_collision')(errcode(16806020), errmsg("column \"%s\" of relation \"%s\" already exists", colname, rel.rd_rel.relname.data));
  }
  return true;
}

/** Install a column's dependency on its datatype. */
export function add_column_datatype_dependency(relid: Oid, attnum: number, typid: Oid): void {
  const myself = new ObjectAddress();
  myself.classId = RelationRelationId;
  myself.objectId = relid;
  myself.objectSubId = attnum;
  const referenced = new ObjectAddress();
  referenced.classId = TypeRelationId;
  referenced.objectId = typid;
  referenced.objectSubId = 0;
  recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
}

/** Install a column's dependency on its collation. */
export function add_column_collation_dependency(relid: Oid, attnum: number, collid: Oid): void {
  // We know the default collation is pinned, so don't bother recording it
  if (collid !== 0 && collid !== DEFAULT_COLLATION_OID) {
    const myself = new ObjectAddress();
    myself.classId = RelationRelationId;
    myself.objectId = relid;
    myself.objectSubId = attnum;
    const referenced = new ObjectAddress();
    referenced.classId = CollationRelationId;
    referenced.objectId = collid;
    referenced.objectSubId = 0;
    recordDependencyOn(myself, referenced, DEPENDENCY_NORMAL);
  }
}

/**
 * ALTER TABLE ALTER COLUMN DROP NOT NULL
 *
 * Return the address of the modified column.  If the column was already
 * nullable, InvalidObjectAddress is returned.
 */
export function ATExecDropNotNull(rel: RelationData, colName: Ptr, recurse: boolean, lockmode: LOCKMODE): ObjectAddress {
  let tuple: HeapTupleData = null;
  let conTup: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let attr_rel: RelationData = null;
  // lookup the attribute
  attr_rel = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 8386, 'ATExecDropNotNull')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  // If the column is already nullable there's nothing to do.
  if (!attTup.attnotnull) {
    table_close(attr_rel, RowExclusiveLock);
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // Prevent them from altering a system attribute
  if (attnum <= 0) {
    throw ereport(21, $c, 8404, 'ATExecDropNotNull')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  if (attTup.attidentity) {
    throw ereport(21, $c, 8410, 'ATExecDropNotNull')(errcode(16801924), errmsg("column \"%s\" of relation \"%s\" is an identity column", colName, rel.rd_rel.relname.data));
  }
  // If rel is partition, shouldn't drop NOT NULL if parent has the same.
  if (rel.rd_rel.relispartition) {
    const parentId: Oid = get_partition_parent(rel.rd_id, false);
    const parent: RelationData = table_open(parentId, AccessShareLock);
    const tupDesc: TupleDescData = parent.rd_att;
    let parent_attnum: AttrNumber = 0;
    parent_attnum = get_attnum(parentId, colName);
    if (TupleDescAttr(tupDesc, parent_attnum - 1).attnotnull) {
      throw ereport(21, $c, 8427, 'ATExecDropNotNull')(errcode(101056644), errmsg("column \"%s\" is marked NOT NULL in parent table", colName));
    }
    table_close(parent, AccessShareLock);
  }
  // Find the constraint that makes this column NOT NULL, and drop it.
  // dropconstraint_internal() resets attnotnull.
  conTup = findNotNullConstraintAttnum(rel.rd_id, attnum);
  if (conTup === null) {
    throw elog(21, $c, 8440, 'ATExecDropNotNull')("cache lookup failed for not-null constraint on column \"%s\" of relation \"%s\"", colName, rel.rd_rel.relname.data);
  }
  // The normal case: we have a pg_constraint row, remove it
  dropconstraint_internal(rel, conTup, DROP_RESTRICT, recurse, false, false, lockmode);
  heap_freetuple(conTup);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attnum, 0, false);
  }
  table_close(attr_rel, RowExclusiveLock);
  return address;
}

/**
 * set_attnotnull
 *   Helper to update/validate the pg_attribute status of a not-null
 *   constraint
 *
 * pg_attribute.attnotnull is set true, if it isn't already.
 * If queue_validation is true, also set up wqueue to validate the constraint.
 * wqueue may be given as NULL when validation is not needed (e.g., on table
 * creation).
 */
export function set_attnotnull(wqueue: Arr<List>, rel: RelationData, attnum: AttrNumber, queue_validation: boolean): void {
  let attr: FormData_pg_attribute = null;
  CheckAlterTableIsSafe(rel);
  // Exit quickly by testing attnotnull from the tupledesc's copy of the
  // attribute.
  attr = TupleDescAttr(rel.rd_att, attnum - 1);
  if (attr.attisdropped) {
    return;
  }
  if (!attr.attnotnull) {
    let attr_rel: RelationData = null;
    let tuple: HeapTupleData = null;
    attr_rel = table_open(AttributeRelationId, RowExclusiveLock);
    tuple = SearchSysCacheCopyAttNum(rel.rd_id, attnum);
    if (tuple === null) {
      throw elog(21, $c, 8493, 'set_attnotnull')("cache lookup failed for attribute %d of relation %u", attnum, rel.rd_id);
    }
    attr = FormData_pg_attribute.of(GETSTRUCT(tuple));
    attr.attnotnull = true;
    CatalogTupleUpdate(attr_rel, tuple.t_self, tuple);
    // If the nullness isn't already proven by validated constraints, have
    // ALTER TABLE phase 3 test for it.
    if (queue_validation && wqueue !== null && !NotNullImpliedByRelConstraints(rel, attr)) {
      let tab: AlteredTableInfo = null;
      tab = ATGetQueueEntry(wqueue, rel);
      tab.verify_new_notnull = true;
    }
    CommandCounterIncrement();
    table_close(attr_rel, RowExclusiveLock);
    heap_freetuple(tuple);
  } else {
    CacheInvalidateRelcache(rel);
  }
}

/**
 * ALTER TABLE ALTER COLUMN SET NOT NULL
 *
 * Add a not-null constraint to a single table and its children.  Returns
 * the address of the constraint added to the parent relation, if one gets
 * added, or InvalidObjectAddress otherwise.
 *
 * We must recurse to child tables during execution, rather than using
 * ALTER TABLE's normal prep-time recursion.
 */
export function ATExecSetNotNull(wqueue: Arr<List>, rel: RelationData, conName: Ptr, colName: Ptr, recurse: boolean, recursing: boolean, lockmode: LOCKMODE): ObjectAddress {
  let $n: number;
  let tuple: HeapTupleData = null;
  let attnum: AttrNumber = 0;
  let constraint: Constraint = null;
  let ccon: CookedConstraint = null;
  let cooked: List = null;
  let is_no_inherit: boolean = false;
  // Guard against stack overflow due to overly deep inheritance tree.
  check_stack_depth();
  // At top level, permission check was done in ATPrepCmd, else do it
  if (recursing) {
    ATSimplePermissions(AT_AddConstraint, rel, ATT_PARTITIONED_TABLE | ATT_TABLE | ATT_FOREIGN_TABLE);
  }
  attnum = get_attnum(rel.rd_id, colName);
  if (attnum === InvalidAttrNumber) {
    throw ereport(21, $c, 8560, 'ATExecSetNotNull')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  // Prevent them from altering a system attribute
  if (attnum <= 0) {
    throw ereport(21, $c, 8567, 'ATExecSetNotNull')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  // See if there's already a constraint
  tuple = findNotNullConstraintAttnum(rel.rd_id, attnum);
  const address = new ObjectAddress();
  if (tuple !== null) {
    const conForm: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
    let changed: boolean = false;
    // Don't let a NO INHERIT constraint be changed into inherit.
    if (conForm.connoinherit && recurse) {
      throw ereport(21, $c, 8583, 'ATExecSetNotNull')(errcode(1088), errmsg("cannot change NO INHERIT status of NOT NULL constraint \"%s\" on relation \"%s\"", conForm.conname.data, rel.rd_rel.relname.data));
    }
    // If we find an appropriate constraint, we're almost done, but just
    // need to change some properties on it: if we're recursing, increment
    // coninhcount; if not, set conislocal if not already set.
    if (recursing) {
      if (($n = conForm.coninhcount + 1) !== (conForm.coninhcount = toInt16($n))) {
        throw ereport(21, $c, 8598, 'ATExecSetNotNull')(errcode(261), errmsg("too many inheritance parents"));
      }
      changed = true;
    } else if (!conForm.conislocal) {
      conForm.conislocal = true;
      changed = true;
    } else if (!conForm.convalidated) {
      // Flip attnotnull and convalidated, and also validate the
      // constraint.
      return ATExecValidateConstraint(wqueue, rel, conForm.conname.data, recurse, recursing, lockmode);
    }
    if (changed) {
      let constr_rel: RelationData = null;
      constr_rel = table_open(ConstraintRelationId, RowExclusiveLock);
      CatalogTupleUpdate(constr_rel, tuple.t_self, tuple);
      address.classId = 2606;
      address.objectId = conForm.oid;
      address.objectSubId = 0;
      table_close(constr_rel, RowExclusiveLock);
    }
    if (changed) {
      return address;
    } else {
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  // If we're asked not to recurse, and children exist, raise an error for
  // partitioned tables.  For inheritance, we act as if NO INHERIT had been
  // specified.
  if (!recurse && find_inheritance_children(rel.rd_id, NoLock) !== null) {
    if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      throw ereport(21, $c, 8645, 'ATExecSetNotNull')(errcode(101056644), errmsg("constraint must be added to child tables too"), errhint("Do not specify the ONLY keyword."));
    } else {
      is_no_inherit = true;
    }
  }
  // No constraint exists; we must add one.  First determine a name to use,
  // if we haven't already.
  if (!recursing) {
    conName = ChooseConstraintName(rel.rd_rel.relname.data, colName, $("not_null"), rel.rd_rel.relnamespace, null);
  }
  constraint = makeNotNullConstraint(makeString(colName));
  constraint.is_no_inherit = is_no_inherit;
  constraint.conname = conName;
  // and do it
  cooked = AddRelationNewConstraints(rel, null, list_make1_impl(T_List, list_make_ptr_cell(constraint)), false, !recursing, false, null);
  ccon = list_nth_cell(cooked, 0).ptr_value;
  address.classId = 2606;
  address.objectId = ccon.conoid;
  address.objectSubId = 0;
  // Mark pg_attribute.attnotnull for the column and queue validation
  set_attnotnull(wqueue, rel, attnum, true);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attnum, 0, false);
  }
  // Recurse to propagate the constraint to children that don't have one.
  if (recurse) {
    let children: List = null;
    children = find_inheritance_children(rel.rd_id, lockmode);
    {
      let childoid: Oid = 0;
      let childoid__outerloop: Oid = 1;
      for (; childoid__outerloop; childoid__outerloop = 0) {
        for (let childoid__state = { l: children, i: 0 } as ForEachState; childoid__state.l !== null && childoid__state.i < childoid__state.l.length && (childoid = ListCell.at(childoid__state.l.elements, childoid__state.i).oid_value, true); childoid__state.i++) {
          const childrel: RelationData = table_open(childoid, NoLock);
          CommandCounterIncrement();
          ATExecSetNotNull(wqueue, childrel, conName, colName, recurse, true, lockmode);
          table_close(childrel, NoLock);
        }
      }
    }
  }
  return address;
}

/**
 * NotNullImpliedByRelConstraints
 *   Does rel's existing constraints imply NOT NULL for the given attribute?
 */
export function NotNullImpliedByRelConstraints(rel: RelationData, attr: FormData_pg_attribute): boolean {
  const nnulltest: NullTest = makeNode(NullTest, T_NullTest);
  nnulltest.arg = makeVar(1, attr.attnum, attr.atttypid, attr.atttypmod, attr.attcollation, 0);
  nnulltest.nulltesttype = IS_NOT_NULL;
  // argisrow = false is correct even for a composite column, because
  // attnotnull does not represent a SQL-spec IS NOT NULL test in such a
  // case, just IS DISTINCT FROM NULL.
  nnulltest.argisrow = false;
  nnulltest.location = -1;
  if (ConstraintImpliedByRelConstraint(rel, list_make1_impl(T_List, list_make_ptr_cell(nnulltest)), null)) {
    ereport(14, $c, 8734, 'NotNullImpliedByRelConstraints')?.(errmsg_internal("existing constraints on column \"%s.%s\" are sufficient to prove that it does not contain nulls", rel.rd_rel.relname.data, attr.attname.data));
    return true;
  }
  return false;
}

/**
 * ALTER TABLE ALTER COLUMN SET/DROP DEFAULT
 *
 * Return the address of the affected column.
 */
export function ATExecColumnDefault(rel: RelationData, colName: Ptr, newDefault: Node, lockmode: LOCKMODE): ObjectAddress {
  const tupdesc: TupleDescData = rel.rd_att;
  let attnum: AttrNumber = 0;
  // get the number of the attribute
  attnum = get_attnum(rel.rd_id, colName);
  if (attnum === InvalidAttrNumber) {
    throw ereport(21, $c, 8761, 'ATExecColumnDefault')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  // Prevent them from altering a system attribute
  if (attnum <= 0) {
    throw ereport(21, $c, 8768, 'ATExecColumnDefault')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  if (TupleDescAttr(tupdesc, attnum - 1).attidentity) {
    throw ereport(21, $c, 8774, 'ATExecColumnDefault')(errcode(16801924), errmsg("column \"%s\" of relation \"%s\" is an identity column", colName, rel.rd_rel.relname.data), newDefault ? 0 : errhint("Use %s instead.", "ALTER TABLE ... ALTER COLUMN ... DROP IDENTITY"));
  }
  // translator: %s is an SQL ALTER command
  if (TupleDescAttr(tupdesc, attnum - 1).attgenerated) {
    throw ereport(21, $c, 8783, 'ATExecColumnDefault')(errcode(16801924), errmsg("column \"%s\" of relation \"%s\" is a generated column", colName, rel.rd_rel.relname.data), newDefault ? errhint("Use %s instead.", "ALTER TABLE ... ALTER COLUMN ... SET EXPRESSION") : TupleDescAttr(tupdesc, attnum - 1).attgenerated === 115 /* 's' */ ? errhint("Use %s instead.", "ALTER TABLE ... ALTER COLUMN ... DROP EXPRESSION") : 0);
  }
  // translator: %s is an SQL ALTER command
  // Remove any old default for the column.  We use RESTRICT here for
  // safety, but at present we do not expect anything to depend on the
  // default.
  //
  // We treat removing the existing default as an internal operation when it
  // is preparatory to adding a new default, but as a user-initiated
  // operation when the user asked for a drop.
  RemoveAttrDefault(rel.rd_id, attnum, DROP_RESTRICT, false, newDefault !== null);
  if (newDefault) {
    // SET DEFAULT
    let rawEnt: RawColumnDefault = null;
    rawEnt = new RawColumnDefault();
    rawEnt.attnum = attnum;
    rawEnt.raw_default = newDefault;
    rawEnt.generated = 0 /* \x0 */;
    // This function is intended for CREATE TABLE, so it processes a
    // _list_ of defaults, but we just do one.
    AddRelationNewConstraints(rel, list_make1_impl(T_List, list_make_ptr_cell(rawEnt)), null, false, true, false, null);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  return address;
}

/**
 * Add a pre-cooked default expression.
 *
 * Return the address of the affected column.
 */
export function ATExecCookedColumnDefault(rel: RelationData, attnum: AttrNumber, newDefault: Node): ObjectAddress {
  // This is used for a cooked default copied by CREATE TABLE ... LIKE,
  // which adds new type dependencies.  Such a default doesn't go through
  // AddRelationNewConstraints(), and StoreAttrDefault() leaves the
  // privilege checks to its caller, so we must check for USAGE on the types
  // here.
  CheckUsageOnTypesInSingleRelExpr(newDefault, rel.rd_id, GetUserId());
  // Remove any old default for the column.  We use RESTRICT here for
  // safety, but at present we do not expect anything to depend on the
  // default.  (In ordinary cases, there could not be a default in place
  // anyway, but it's possible when combining LIKE with inheritance.)
  RemoveAttrDefault(rel.rd_id, attnum, DROP_RESTRICT, false, true);
  StoreAttrDefault(rel, attnum, newDefault, true);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  return address;
}

/**
 * ALTER TABLE ALTER COLUMN ADD IDENTITY
 *
 * Return the address of the affected column.
 */
export function ATExecAddIdentity(rel: RelationData, colName: Ptr, def: Node, lockmode: LOCKMODE, recurse: boolean, recursing: boolean): ObjectAddress {
  let attrelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  const cdef: ColumnDef = def as any as ColumnDef;
  let ispartitioned: boolean = false;
  ispartitioned = rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
  if (ispartitioned && !recurse) {
    throw ereport(21, $c, 8883, 'ATExecAddIdentity')(errcode(101056644), errmsg("cannot add identity to a column of only the partitioned table"), errhint("Do not specify the ONLY keyword."));
  }
  if (rel.rd_rel.relispartition && !recursing) {
    throw ereport(21, $c, 8889, 'ATExecAddIdentity')(errcode(101056644), errmsg("cannot add identity to a column of a partition"));
  }
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 8897, 'ATExecAddIdentity')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  // Can't alter a system attribute
  if (attnum <= 0) {
    throw ereport(21, $c, 8906, 'ATExecAddIdentity')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  // Creating a column as identity implies NOT NULL, so adding the identity
  // to an existing column that is not NOT NULL would create a state that
  // cannot be reproduced without contortions.
  if (!attTup.attnotnull) {
    throw ereport(21, $c, 8917, 'ATExecAddIdentity')(errcode(325), errmsg("column \"%s\" of relation \"%s\" must be declared NOT NULL before identity can be added", colName, rel.rd_rel.relname.data));
  }
  // On the other hand, if a not-null constraint exists, then verify that
  // it's compatible.
  if (attTup.attnotnull) {
    let contup: HeapTupleData = null;
    let conForm: FormData_pg_constraint = null;
    contup = findNotNullConstraintAttnum(rel.rd_id, attnum);
    if (contup === null) {
      throw elog(21, $c, 8934, 'ATExecAddIdentity')("cache lookup failed for not-null constraint on column \"%s\" of relation \"%s\"", colName, rel.rd_rel.relname.data);
    }
    conForm = FormData_pg_constraint.of(GETSTRUCT(contup));
    if (!conForm.convalidated) {
      throw ereport(21, $c, 8939, 'ATExecAddIdentity')(errcode(325), errmsg("incompatible NOT VALID constraint \"%s\" on relation \"%s\"", conForm.conname.data, rel.rd_rel.relname.data), errhint("You might need to validate it using %s.", "ALTER TABLE ... VALIDATE CONSTRAINT"));
    }
  }
  if (attTup.attidentity) {
    throw ereport(21, $c, 8948, 'ATExecAddIdentity')(errcode(325), errmsg("column \"%s\" of relation \"%s\" is already an identity column", colName, rel.rd_rel.relname.data));
  }
  if (attTup.atthasdef) {
    throw ereport(21, $c, 8954, 'ATExecAddIdentity')(errcode(325), errmsg("column \"%s\" of relation \"%s\" already has a default value", colName, rel.rd_rel.relname.data));
  }
  attTup.attidentity = cdef.identity;
  CatalogTupleUpdate(attrelation, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attTup.attnum, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  heap_freetuple(tuple);
  table_close(attrelation, RowExclusiveLock);
  // Recurse to propagate the identity column to partitions.  Identity is
  // not inherited in regular inheritance children.
  if (recurse && ispartitioned) {
    let children: List = null;
    let lc: ListCell = null;
    children = find_inheritance_children(rel.rd_id, lockmode);
    for (let lc__state = { l: children, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let childrel: RelationData = null;
      childrel = table_open(lc.oid_value, NoLock);
      ATExecAddIdentity(childrel, colName, def, lockmode, recurse, true);
      table_close(childrel, NoLock);
    }
  }
  return address;
}

/**
 * ALTER TABLE ALTER COLUMN SET { GENERATED or sequence options }
 *
 * Return the address of the affected column.
 */
export function ATExecSetIdentity(rel: RelationData, colName: Ptr, def: Node, lockmode: LOCKMODE, recurse: boolean, recursing: boolean): ObjectAddress {
  let option: ListCell = null;
  let generatedEl: DefElem = null;
  let tuple: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let attrelation: RelationData = null;
  let ispartitioned: boolean = false;
  ispartitioned = rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
  if (ispartitioned && !recurse) {
    throw ereport(21, $c, 9015, 'ATExecSetIdentity')(errcode(101056644), errmsg("cannot change identity column of only the partitioned table"), errhint("Do not specify the ONLY keyword."));
  }
  if (rel.rd_rel.relispartition && !recursing) {
    throw ereport(21, $c, 9021, 'ATExecSetIdentity')(errcode(101056644), errmsg("cannot change identity column of a partition"));
  }
  for (let option__state = { l: def as any as List, i: 0 } as ForEachState; option__state.l !== null && option__state.i < option__state.l.length ? (option = ListCell.at(option__state.l.elements, option__state.i), 1) : (option = null, 0); option__state.i++) {
    const defel: DefElem = option.ptr_value;
    if (strcmp(defel.defname, $("generated")) === 0) {
      if (generatedEl) {
        throw ereport(21, $c, 9032, 'ATExecSetIdentity')(errcode(16801924), errmsg("conflicting or redundant options"));
      }
      generatedEl = defel;
    } else {
      throw elog(21, $c, 9038, 'ATExecSetIdentity')("option \"%s\" not recognized", defel.defname);
    }
  }
  // Even if there is nothing to change here, we run all the checks.  There
  // will be a subsequent ALTER SEQUENCE that relies on everything being
  // there.
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 9051, 'ATExecSetIdentity')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9060, 'ATExecSetIdentity')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  if (attTup.attidentity === 0) {
    throw ereport(21, $c, 9066, 'ATExecSetIdentity')(errcode(325), errmsg("column \"%s\" of relation \"%s\" is not an identity column", colName, rel.rd_rel.relname.data));
  }
  let address = new ObjectAddress();
  if (generatedEl) {
    attTup.attidentity = toInt8(defGetInt32(generatedEl));
    CatalogTupleUpdate(attrelation, tuple.t_self, tuple);
    if (object_access_hook) {
      RunObjectPostAlterHook(1259, rel.rd_id, attTup.attnum, 0, false);
    }
    address.classId = 1259;
    address.objectId = rel.rd_id;
    address.objectSubId = attnum;
  } else {
    assignAs(ObjectAddress, address, InvalidObjectAddress);
  }
  heap_freetuple(tuple);
  table_close(attrelation, RowExclusiveLock);
  // Recurse to propagate the identity change to partitions. Identity is not
  // inherited in regular inheritance children.
  if (generatedEl !== null && recurse && ispartitioned) {
    let children: List = null;
    let lc: ListCell = null;
    children = find_inheritance_children(rel.rd_id, lockmode);
    for (let lc__state = { l: children, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let childrel: RelationData = null;
      childrel = table_open(lc.oid_value, NoLock);
      ATExecSetIdentity(childrel, colName, def, lockmode, recurse, true);
      table_close(childrel, NoLock);
    }
  }
  return address;
}

/**
 * ALTER TABLE ALTER COLUMN DROP IDENTITY
 *
 * Return the address of the affected column.
 */
export function ATExecDropIdentity(rel: RelationData, colName: Ptr, missing_ok: boolean, lockmode: LOCKMODE, recurse: boolean, recursing: boolean): ObjectAddress {
  let tuple: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let attrelation: RelationData = null;
  let seqid: Oid = 0;
  let ispartitioned: boolean = false;
  ispartitioned = rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
  if (ispartitioned && !recurse) {
    throw ereport(21, $c, 9132, 'ATExecDropIdentity')(errcode(101056644), errmsg("cannot drop identity from a column of only the partitioned table"), errhint("Do not specify the ONLY keyword."));
  }
  if (rel.rd_rel.relispartition && !recursing) {
    throw ereport(21, $c, 9138, 'ATExecDropIdentity')(errcode(101056644), errmsg("cannot drop identity from a column of a partition"));
  }
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 9145, 'ATExecDropIdentity')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9154, 'ATExecDropIdentity')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  if (attTup.attidentity === 0) {
    if (!missing_ok) {
      throw ereport(21, $c, 9162, 'ATExecDropIdentity')(errcode(325), errmsg("column \"%s\" of relation \"%s\" is not an identity column", colName, rel.rd_rel.relname.data));
    } else {
      ereport(18, $c, 9168, 'ATExecDropIdentity')?.(errmsg("column \"%s\" of relation \"%s\" is not an identity column, skipping", colName, rel.rd_rel.relname.data));
      heap_freetuple(tuple);
      table_close(attrelation, RowExclusiveLock);
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  attTup.attidentity = 0 /* \x0 */;
  CatalogTupleUpdate(attrelation, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attTup.attnum, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  heap_freetuple(tuple);
  table_close(attrelation, RowExclusiveLock);
  // Recurse to drop the identity from column in partitions.  Identity is
  // not inherited in regular inheritance children so ignore them.
  if (recurse && ispartitioned) {
    let children: List = null;
    let lc: ListCell = null;
    children = find_inheritance_children(rel.rd_id, lockmode);
    for (let lc__state = { l: children, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      let childrel: RelationData = null;
      childrel = table_open(lc.oid_value, NoLock);
      ATExecDropIdentity(childrel, colName, false, lockmode, recurse, true);
      table_close(childrel, NoLock);
    }
  }
  if (!recursing) {
    // drop the internal sequence
    seqid = getIdentitySequence(rel, attnum, false);
    deleteDependencyRecordsForClass(RelationRelationId, seqid, RelationRelationId, DEPENDENCY_INTERNAL);
    CommandCounterIncrement();
    const seqaddress = new ObjectAddress();
    seqaddress.classId = RelationRelationId;
    seqaddress.objectId = seqid;
    seqaddress.objectSubId = 0;
    performDeletion(seqaddress, DROP_RESTRICT, PERFORM_DELETION_INTERNAL);
  }
  return address;
}

/**
 * ALTER TABLE ALTER COLUMN SET EXPRESSION
 *
 * Return the address of the affected column.
 */
export function ATExecSetExpression(tab: AlteredTableInfo, rel: RelationData, colName: Ptr, newExpr: Node, lockmode: LOCKMODE): ObjectAddress {
  let tuple: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let attgenerated: number = 0;
  let rewrite: boolean = false;
  let attrdefoid: Oid = 0;
  let defval: Expr = null;
  let newval: NewColumnValue = null;
  let rawEnt: RawColumnDefault = null;
  tuple = SearchSysCacheAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 9248, 'ATExecSetExpression')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9257, 'ATExecSetExpression')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  attgenerated = attTup.attgenerated;
  if (attgenerated === 0) {
    throw ereport(21, $c, 9264, 'ATExecSetExpression')(errcode(325), errmsg("column \"%s\" of relation \"%s\" is not a generated column", colName, rel.rd_rel.relname.data));
  }
  if (attgenerated === ATTRIBUTE_GENERATED_VIRTUAL && attTup.attnotnull) {
    tab.verify_new_notnull = true;
  }
  // We need to prevent this because a change of expression could affect a
  // row filter and inject expressions that are not permitted in a row
  // filter.  XXX We could try to have a more precise check to catch only
  // publications with row filters, or even re-verify the row filter
  // expressions.
  if (attgenerated === ATTRIBUTE_GENERATED_VIRTUAL && GetRelationIncludedPublications(rel.rd_id) !== null) {
    throw ereport(21, $c, 9281, 'ATExecSetExpression')(errcode(1088), errmsg("ALTER TABLE / SET EXPRESSION is not supported for virtual generated columns in tables that are part of a publication"), errdetail("Column \"%s\" of relation \"%s\" is a virtual generated column.", colName, rel.rd_rel.relname.data));
  }
  rewrite = attgenerated === ATTRIBUTE_GENERATED_STORED;
  ReleaseSysCache(tuple);
  if (rewrite) {
    // Clear all the missing values if we're rewriting the table, since
    // this renders them pointless.
    RelationClearMissing(rel);
    // make sure we don't conflict with later attribute modifications
    CommandCounterIncrement();
  }
  // Find everything that depends on the column (constraints, indexes, etc),
  // and record enough information to let us recreate the objects.
  RememberAllDependentForRebuilding(tab, AT_SetExpression, rel, attnum, colName);
  // Find whole-row referenced objects that depend on the column
  // (constraints, indexes, etc.), and record enough information to let us
  // recreate the objects.
  RememberWholeRowDependentForRebuilding(tab, AT_SetExpression, rel);
  // Drop the dependency records of the GENERATED expression, in particular
  // its INTERNAL dependency on the column, which would otherwise cause
  // dependency.c to refuse to perform the deletion.
  attrdefoid = GetAttrDefaultOid(rel.rd_id, attnum);
  if (attrdefoid === 0) {
    throw elog(21, $c, 9323, 'ATExecSetExpression')("could not find attrdef tuple for relation %u attnum %d", rel.rd_id, attnum);
  }
  deleteDependencyRecordsFor(AttrDefaultRelationId, attrdefoid, false);
  // Make above changes visible
  CommandCounterIncrement();
  // Get rid of the GENERATED expression itself.  We use RESTRICT here for
  // safety, but at present we do not expect anything to depend on the
  // expression.
  RemoveAttrDefault(rel.rd_id, attnum, DROP_RESTRICT, false, false);
  // Prepare to store the new expression, in the catalogs
  rawEnt = new RawColumnDefault();
  rawEnt.attnum = attnum;
  rawEnt.raw_default = newExpr;
  rawEnt.generated = attgenerated;
  // Store the generated expression
  AddRelationNewConstraints(rel, list_make1_impl(T_List, list_make_ptr_cell(rawEnt)), null, false, true, false, null);
  // Make above new expression visible
  CommandCounterIncrement();
  if (rewrite) {
    // Prepare for table rewrite
    defval = build_column_default(rel, attnum) as any as Expr;
    newval = new NewColumnValue();
    newval.attnum = attnum;
    newval.expr = expression_planner(defval);
    newval.is_generated = true;
    tab.newvals = lappend(tab.newvals, newval);
    tab.rewrite |= AT_REWRITE_DEFAULT_VAL;
  }
  // Drop any pg_statistic entry for the column
  RemoveStatistics(rel.rd_id, attnum);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attnum, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  return address;
}

/** ALTER TABLE ALTER COLUMN DROP EXPRESSION */
export function ATPrepDropExpression(rel: RelationData, cmd: AlterTableCmd, recurse: boolean, recursing: boolean, lockmode: LOCKMODE): void {
  // Reject ONLY if there are child tables -- but only, of course, at the
  // top of the tree, otherwise it'd be impossible to run this command with
  // trees deeper than two levels.  Caller already got lock.
  if (!recurse && !recursing && find_inheritance_children(rel.rd_id, NoLock) !== null) {
    throw ereport(21, $c, 9389, 'ATPrepDropExpression')(errcode(1088), errmsg("ALTER TABLE / DROP EXPRESSION must be applied to child tables too"));
  }
  // Cannot drop generation expression from inherited columns.
  if (!recursing) {
    let tuple: HeapTupleData = null;
    let attTup: FormData_pg_attribute = null;
    tuple = SearchSysCacheCopyAttName(rel.rd_id, cmd.name);
    if (tuple === null) {
      throw ereport(21, $c, 9403, 'ATPrepDropExpression')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", cmd.name, rel.rd_rel.relname.data));
    }
    attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
    if (attTup.attinhcount > 0) {
      throw ereport(21, $c, 9411, 'ATPrepDropExpression')(errcode(101056644), errmsg("cannot drop generation expression from inherited column"));
    }
  }
}

/** Return the address of the affected column. */
export function ATExecDropExpression(rel: RelationData, colName: Ptr, missing_ok: boolean, lockmode: LOCKMODE): ObjectAddress {
  let tuple: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let attrelation: RelationData = null;
  let attrdefoid: Oid = 0;
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 9433, 'ATExecDropExpression')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9442, 'ATExecDropExpression')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  // TODO: This could be done, but it would need a table rewrite to
  // materialize the generated values.  Note that for the time being, we
  // still error with missing_ok, so that we don't silently leave the column
  // as generated.
  if (attTup.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
    throw ereport(21, $c, 9454, 'ATExecDropExpression')(errcode(1088), errmsg("ALTER TABLE / DROP EXPRESSION is not supported for virtual generated columns"), errdetail("Column \"%s\" of relation \"%s\" is a virtual generated column.", colName, rel.rd_rel.relname.data));
  }
  if (attTup.attgenerated === 0) {
    if (!missing_ok) {
      throw ereport(21, $c, 9463, 'ATExecDropExpression')(errcode(325), errmsg("column \"%s\" of relation \"%s\" is not a generated column", colName, rel.rd_rel.relname.data));
    } else {
      ereport(18, $c, 9469, 'ATExecDropExpression')?.(errmsg("column \"%s\" of relation \"%s\" is not a generated column, skipping", colName, rel.rd_rel.relname.data));
      heap_freetuple(tuple);
      table_close(attrelation, RowExclusiveLock);
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  // Mark the column as no longer generated.  (The atthasdef flag needs to
  // get cleared too, but RemoveAttrDefault will handle that.)
  attTup.attgenerated = 0 /* \x0 */;
  CatalogTupleUpdate(attrelation, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attnum, 0, false);
  }
  heap_freetuple(tuple);
  table_close(attrelation, RowExclusiveLock);
  // Drop the dependency records of the GENERATED expression, in particular
  // its INTERNAL dependency on the column, which would otherwise cause
  // dependency.c to refuse to perform the deletion.
  attrdefoid = GetAttrDefaultOid(rel.rd_id, attnum);
  if (attrdefoid === 0) {
    throw elog(21, $c, 9499, 'ATExecDropExpression')("could not find attrdef tuple for relation %u attnum %d", rel.rd_id, attnum);
  }
  deleteDependencyRecordsFor(AttrDefaultRelationId, attrdefoid, false);
  // Make above changes visible
  CommandCounterIncrement();
  // Get rid of the GENERATED expression itself.  We use RESTRICT here for
  // safety, but at present we do not expect anything to depend on the
  // default.
  RemoveAttrDefault(rel.rd_id, attnum, DROP_RESTRICT, false, false);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  return address;
}

/**
 * ALTER TABLE ALTER COLUMN SET STATISTICS
 *
 * Return value is the address of the modified column
 */
export function ATExecSetStatistics(rel: RelationData, colName: Ptr, colNum: number, newValue: Node, lockmode: LOCKMODE): ObjectAddress {
  let newtarget: number = 0;
  let newtarget_default: boolean = false;
  let attrelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let attrtuple: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  // We allow referencing columns by numbers only for indexes, since table
  // column numbers could contain gaps if columns are later dropped.
  if (rel.rd_rel.relkind !== RELKIND_INDEX && rel.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX && colName === null) {
    throw ereport(21, $c, 9546, 'ATExecSetStatistics')(errcode(1088), errmsg("cannot refer to non-index column by number"));
  }
  // -1 was used in previous versions for the default setting
  if (newValue !== null && (newValue as any as Integer).ival !== -1) {
    newtarget = (newValue as any as Integer).ival;
    newtarget_default = false;
  } else {
    newtarget_default = true;
  }
  if (!newtarget_default) {
    // Limit target to a sane range
    if (newtarget < 0) {
      throw ereport(21, $c, 9566, 'ATExecSetStatistics')(errcode(50856066), errmsg("statistics target %d is too low", newtarget));
    } else if (newtarget > MAX_STATISTICS_TARGET) {
      newtarget = MAX_STATISTICS_TARGET;
      ereport(19, $c, 9574, 'ATExecSetStatistics')?.(errcode(50856066), errmsg("lowering statistics target to %d", newtarget));
    }
  }
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  if (colName) {
    tuple = SearchSysCacheAttName(rel.rd_id, colName);
    if (tuple === null) {
      throw ereport(21, $c, 9588, 'ATExecSetStatistics')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
    }
  } else {
    tuple = SearchSysCacheAttNum(rel.rd_id, colNum);
    if (tuple === null) {
      throw ereport(21, $c, 9598, 'ATExecSetStatistics')(errcode(50360452), errmsg("column number %d of relation \"%s\" does not exist", colNum, rel.rd_rel.relname.data));
    }
  }
  attrtuple = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attrtuple.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9608, 'ATExecSetStatistics')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  // Prevent this as long as the ANALYZE code skips virtual generated
  // columns.
  if (attrtuple.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
    throw ereport(21, $c, 9618, 'ATExecSetStatistics')(errcode(1088), errmsg("cannot alter statistics on virtual generated column \"%s\"", colName));
  }
  if (rel.rd_rel.relkind === RELKIND_INDEX || rel.rd_rel.relkind === RELKIND_PARTITIONED_INDEX) {
    if (attnum > rel.rd_index.indnkeyatts) {
      throw ereport(21, $c, 9627, 'ATExecSetStatistics')(errcode(1088), errmsg("cannot alter statistics on included column \"%s\" of index \"%s\"", attrtuple.attname.data, rel.rd_rel.relname.data));
    } else if (rel.rd_index.indkey.values$at(attnum - 1) !== 0) {
      throw ereport(21, $c, 9632, 'ATExecSetStatistics')(errcode(1088), errmsg("cannot alter statistics on non-expression column \"%s\" of index \"%s\"", attrtuple.attname.data, rel.rd_rel.relname.data), errhint("Alter statistics on table column instead."));
    }
  }
  const repl_null = newArray(25, false);
  // Build new tuple.
  fillAs(repl_null, "bool", 0, 25);
  const repl_repl = newArray(25, false);
  fillAs(repl_repl, "bool", 0, 25);
  const repl_val = newArray<Datum>(25, 0);
  if (!newtarget_default) {
    repl_val[Anum_pg_attribute_attstattarget - 1] = Int16GetDatum(toInt16(newtarget));
  } else {
    repl_null[Anum_pg_attribute_attstattarget - 1] = true;
  }
  repl_repl[Anum_pg_attribute_attstattarget - 1] = true;
  newtuple = heap_modify_tuple(tuple, attrelation.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(attrelation, tuple.t_self, newtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attrtuple.attnum, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  heap_freetuple(newtuple);
  ReleaseSysCache(tuple);
  table_close(attrelation, RowExclusiveLock);
  return address;
}

/** Return value is the address of the modified column */
export function ATExecSetOptions(rel: RelationData, colName: Ptr, options: Node, isReset: boolean, lockmode: LOCKMODE): ObjectAddress {
  let attrelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let attrtuple: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let datum: Datum = 0;
  let newOptions: Datum = 0;
  const isnull = [false];
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 9691, 'ATExecSetOptions')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attrtuple = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attrtuple.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9699, 'ATExecSetOptions')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  {
    // Build the list of column options, ignoring spuriously passed attribute
    // versions.
    //
    // See src/backend/catalog/README.attver.md's "Version storage in the
    // catalog" section.
    let filtered: List = null;
    let lc: ListCell = null;
    let found: boolean = false;
    for (let lc__state = { l: options as any as List, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const def: DefElem = lc.ptr_value;
      if (def.defnamespace === null && strcmp(def.defname, $("pg_attver")) === 0) {
        found = true;
      } else {
        filtered = lappend(filtered, def);
      }
    }
    if (found) {
      // It'd be too verbose to warn every time an option is ignored,
      // therefore just use DEBUG1 for now.
      ereport(14, $c, 9733, 'ATExecSetOptions')?.(errcode(1088), errmsg("ignoring reserved attribute option \"%s\"", "pg_attver"));
      options = filtered as any as Node;
    }
  }
  // Generate new proposed attoptions (text array)
  datum = SysCacheGetAttr(ATTNAME, tuple, Anum_pg_attribute_attoptions, isnull);
  newOptions = transformRelOptions(isnull[0] ? 0 : datum, options as any as List, null, null, false, isReset);
  // Validate new options
  attribute_reloptions(newOptions, true);
  const repl_null = newArray(25, false);
  // Build new tuple.
  fillAs(repl_null, "bool", 0, 25);
  const repl_repl = newArray(25, false);
  fillAs(repl_repl, "bool", 0, 25);
  const repl_val = newArray<Datum>(25, 0);
  if (newOptions !== 0) {
    repl_val[Anum_pg_attribute_attoptions - 1] = newOptions;
  } else {
    repl_null[Anum_pg_attribute_attoptions - 1] = true;
  }
  repl_repl[Anum_pg_attribute_attoptions - 1] = true;
  newtuple = heap_modify_tuple(tuple, attrelation.rd_att, repl_val, repl_null, repl_repl);
  // Update system catalog.
  CatalogTupleUpdate(attrelation, newtuple.t_self, newtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attrtuple.attnum, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  heap_freetuple(newtuple);
  ReleaseSysCache(tuple);
  table_close(attrelation, RowExclusiveLock);
  return address;
}

/**
 * Helper function for ATExecSetStorage and ATExecSetCompression
 *
 * Set the attstorage and/or attcompression fields for index columns
 * associated with the specified table column.
 */
export function SetIndexStorageProperties(rel: RelationData, attrelation: RelationData, attnum: AttrNumber, setstorage: boolean, newstorage: number, setcompression: boolean, newcompression: number, lockmode: LOCKMODE): void {
  let lc: ListCell = null;
  for (let lc__state = { l: RelationGetIndexList(rel), i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const indexoid: Oid = lc.oid_value;
    let indrel: RelationData = null;
    let indattnum: AttrNumber = 0;
    let tuple: HeapTupleData = null;
    indrel = index_open(indexoid, lockmode);
    for (let i: number = 0; i < indrel.rd_index.indnatts; i++) {
      if (indrel.rd_index.indkey.values$at(i) === attnum) {
        indattnum = toInt16(i + 1);
        break;
      }
    }
    if (indattnum === 0) {
      index_close(indrel, lockmode);
      continue;
    }
    tuple = SearchSysCacheCopyAttNum(indrel.rd_id, indattnum);
    if (tuple !== null) {
      const attrtuple: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tuple));
      if (setstorage) {
        attrtuple.attstorage = newstorage;
      }
      if (setcompression) {
        attrtuple.attcompression = newcompression;
      }
      CatalogTupleUpdate(attrelation, tuple.t_self, tuple);
      if (object_access_hook) {
        RunObjectPostAlterHook(1259, rel.rd_id, attrtuple.attnum, 0, false);
      }
      heap_freetuple(tuple);
    }
    index_close(indrel, lockmode);
  }
}

/**
 * ALTER TABLE ALTER COLUMN SET STORAGE
 *
 * Return value is the address of the modified column
 */
export function ATExecSetStorage(rel: RelationData, colName: Ptr, newValue: Node, lockmode: LOCKMODE): ObjectAddress {
  let attrelation: RelationData = null;
  let tuple: HeapTupleData = null;
  let attrtuple: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 9862, 'ATExecSetStorage')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attrtuple = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attrtuple.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 9870, 'ATExecSetStorage')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  attrtuple.attstorage = GetAttributeStorage(attrtuple.atttypid, (newValue as any as String).sval);
  CatalogTupleUpdate(attrelation, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attrtuple.attnum, 0, false);
  }
  // Apply the change to indexes as well (only for simple index columns,
  // matching behavior of index.c ConstructTupleDescriptor()).
  SetIndexStorageProperties(rel, attrelation, attnum, true, attrtuple.attstorage, false, 0, lockmode);
  heap_freetuple(tuple);
  table_close(attrelation, RowExclusiveLock);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  return address;
}

/**
 * ALTER TABLE DROP COLUMN
 *
 * DROP COLUMN cannot use the normal ALTER TABLE recursion mechanism,
 * because we have to decide at runtime whether to recurse or not depending
 * on whether attinhcount goes to zero or not.  (We can't check this in a
 * static pre-pass because it won't handle multiple inheritance situations
 * correctly.)
 */
export function ATPrepDropColumn(wqueue: Arr<List>, rel: RelationData, recurse: boolean, recursing: boolean, cmd: AlterTableCmd, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  if (rel.rd_rel.reloftype !== 0 && !recursing) {
    throw ereport(21, $c, 9917, 'ATPrepDropColumn')(errcode(151027844), errmsg("cannot drop column from typed table"));
  }
  if (rel.rd_rel.relkind === RELKIND_COMPOSITE_TYPE) {
    ATTypedTableRecursion(wqueue, rel, cmd, lockmode, context);
  }
  if (recurse) {
    cmd.recurse = true;
  }
}

/**
 * Drops column 'colName' from relation 'rel' and returns the address of the
 * dropped column.  The column is also dropped (or marked as no longer
 * inherited from relation) from the relation's inheritance children, if any.
 *
 * In the recursive invocations for inheritance child relations, instead of
 * dropping the column directly (if to be dropped at all), its object address
 * is added to 'addrs', which must be non-NULL in such invocations.  All
 * columns are dropped at the same time after all the children have been
 * checked recursively.
 */
export function ATExecDropColumn(wqueue: Arr<List>, rel: RelationData, colName: Ptr, behavior: DropBehavior, recurse: boolean, recursing: boolean, missing_ok: boolean, lockmode: LOCKMODE, addrs: ObjectAddresses): ObjectAddress {
  let tuple: HeapTupleData = null;
  let targetatt: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let children: List = null;
  const is_expr = [false];
  // At top level, permission check was done in ATPrepCmd, else do it
  if (recursing) {
    ATSimplePermissions(AT_DropColumn, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
  }
  // Initialize addrs on the first invocation
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  if (!recursing) {
    addrs = new_object_addresses();
  }
  // get the number of the attribute
  tuple = SearchSysCacheAttName(rel.rd_id, colName);
  if (tuple === null) {
    if (!missing_ok) {
      throw ereport(21, $c, 9975, 'ATExecDropColumn')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
    } else {
      ereport(18, $c, 9982, 'ATExecDropColumn')?.(errmsg("column \"%s\" of relation \"%s\" does not exist, skipping", colName, rel.rd_rel.relname.data));
      return cloneAs(ObjectAddress, InvalidObjectAddress);
    }
  }
  targetatt = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = targetatt.attnum;
  // Can't drop a system attribute
  if (attnum <= 0) {
    throw ereport(21, $c, 9994, 'ATExecDropColumn')(errcode(1088), errmsg("cannot drop system column \"%s\"", colName));
  }
  // Don't drop inherited columns, unless recursing (presumably from a drop
  // of the parent column)
  if (targetatt.attinhcount > 0 && !recursing) {
    throw ereport(21, $c, 10004, 'ATExecDropColumn')(errcode(101056644), errmsg("cannot drop inherited column \"%s\"", colName));
  }
  // Don't drop columns used in the partition key, either.  (If we let this
  // go through, the key column's dependencies would cause a cascaded drop
  // of the whole table, which is surely not what the user expected.)
  if (has_partition_attrs(rel, bms_make_singleton(attnum - FirstLowInvalidHeapAttributeNumber), is_expr)) {
    throw ereport(21, $c, 10017, 'ATExecDropColumn')(errcode(101056644), errmsg("cannot drop column \"%s\" because it is part of the partition key of relation \"%s\"", colName, rel.rd_rel.relname.data));
  }
  ReleaseSysCache(tuple);
  // Propagate to children as appropriate.  Unlike most other ALTER
  // routines, we have to do this one level of recursion at a time; we can't
  // use find_all_inheritors to do it in one pass.
  children = find_inheritance_children(rel.rd_id, lockmode);
  if (children) {
    let attr_rel: RelationData = null;
    let child: ListCell = null;
    // In case of a partitioned table, the column must be dropped from the
    // partitions as well.
    if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && !recurse) {
      throw ereport(21, $c, 10042, 'ATExecDropColumn')(errcode(101056644), errmsg("cannot drop column from only the partitioned table when partitions exist"), errhint("Do not specify the ONLY keyword."));
    }
    attr_rel = table_open(AttributeRelationId, RowExclusiveLock);
    for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
      const childrelid: Oid = child.oid_value;
      let childrel: RelationData = null;
      let childatt: FormData_pg_attribute = null;
      // find_inheritance_children already got lock
      childrel = table_open(childrelid, NoLock);
      CheckAlterTableIsSafe(childrel);
      tuple = SearchSysCacheCopyAttName(childrelid, colName);
      if (tuple === null) { // shouldn't happen
        throw elog(21, $c, 10060, 'ATExecDropColumn')("cache lookup failed for attribute \"%s\" of relation %u", colName, childrelid);
      }
      childatt = FormData_pg_attribute.of(GETSTRUCT(tuple));
      if (childatt.attinhcount <= 0) {
        // shouldn't happen
        throw elog(21, $c, 10065, 'ATExecDropColumn')("relation %u has non-inherited attribute \"%s\"", childrelid, colName);
      }
      if (recurse) {
        // If the child column has other definition sources, just
        // decrement its inheritance count; if not, recurse to delete
        // it.
        if (childatt.attinhcount === 1 && !childatt.attislocal) {
          // Time to delete this child column, too
          ATExecDropColumn(wqueue, childrel, colName, behavior, true, true, false, lockmode, addrs);
        } else {
          // Child column must survive my deletion
          childatt.attinhcount--;
          CatalogTupleUpdate(attr_rel, tuple.t_self, tuple);
          // Make update visible
          CommandCounterIncrement();
        }
      } else {
        // If we were told to drop ONLY in this table (no recursion),
        // we need to mark the inheritors' attributes as locally
        // defined rather than inherited.
        childatt.attinhcount--;
        childatt.attislocal = true;
        CatalogTupleUpdate(attr_rel, tuple.t_self, tuple);
        // Make update visible
        CommandCounterIncrement();
      }
      heap_freetuple(tuple);
      table_close(childrel, NoLock);
    }
    table_close(attr_rel, RowExclusiveLock);
  }
  const object = new ObjectAddress();
  // Add object to delete
  object.classId = RelationRelationId;
  object.objectId = rel.rd_id;
  object.objectSubId = attnum;
  add_exact_object_address(object, addrs);
  if (!recursing) {
    // Recursion has ended, drop everything that was collected
    performMultipleDeletions(addrs, behavior, 0);
    free_object_addresses(addrs);
  }
  return object;
}

/**
 * Prepare to add a primary key on a table, by adding not-null constraints
 * on all columns.
 *
 * The not-null constraints for a primary key must cover the whole inheritance
 * hierarchy (failing to ensure that leads to funny corner cases).  For the
 * normal case where we're asked to recurse, this routine checks if the
 * not-null constraints exist already, and if not queues a requirement for
 * them to be created in the AT_PASS_COL_ATTRS pass.
 *
 * For the case where we're asked not to recurse, we verify that a not-null
 * constraint exists on each column of each (direct) child table, throwing an
 * error if not.  Not throwing an error would also work, because a not-null
 * constraint would be created anyway, but it'd cause a silent scan of the
 * child table to verify absence of nulls.  We prefer to let the user know so
 * that they can add the constraint manually without having to hold
 * AccessExclusiveLock while at it.
 *
 * However, it's also important that we do not acquire locks on children if
 * the not-null constraints already exist on the parent, to avoid risking
 * deadlocks during parallel pg_restore of PKs on partitioned tables.
 */
export function ATPrepAddPrimaryKey(tab: AlteredTableInfo, rel: RelationData, cmd: AlterTableCmd, lockmode: LOCKMODE): void {
  let pkconstr: Constraint = null;
  let children: List = null;
  let got_children: boolean = false;
  pkconstr = cmd.def as any as Constraint;
  // USING INDEX queues its own NOT NULL constraints during transformation
  if (pkconstr.contype !== CONSTR_PRIMARY || pkconstr.indexname !== null) {
    return;
  }
  // Verify that columns are not-null, or request that they be made so
  {
    let column: String = null;
    let column__outerloop: String = intPtr(1);
    for (; column__outerloop; column__outerloop = null) {
      for (let column__state = { l: pkconstr.keys, i: 0 } as ForEachState; column__state.l !== null && column__state.i < column__state.l.length && (column = ListCell.at(column__state.l.elements, column__state.i).ptr_value, true); column__state.i++) {
        let newcmd: AlterTableCmd = null;
        let nnconstr: Constraint = null;
        let tuple: HeapTupleData = null;
        // First check if a suitable constraint exists.  If it does, we don't
        // need to request another one.  We do need to bail out if it's not
        // valid, though.
        tuple = findNotNullConstraint(rel.rd_id, column.sval);
        if (tuple !== null) {
          verifyNotNullPKCompatible(tuple, column.sval);
          // All good with this one; don't request another
          heap_freetuple(tuple);
          continue;
        } else if (!cmd.recurse) {
          // No constraint on this column.  Asked not to recurse, we won't
          // create one here, but verify that all children have one.
          if (!got_children) {
            children = find_inheritance_children(rel.rd_id, lockmode);
            // only search for children on the first time through
            got_children = true;
          }
          {
            let childrelid: Oid = 0;
            let childrelid__outerloop: Oid = 1;
            for (; childrelid__outerloop; childrelid__outerloop = 0) {
              for (let childrelid__state = { l: children, i: 0 } as ForEachState; childrelid__state.l !== null && childrelid__state.i < childrelid__state.l.length && (childrelid = ListCell.at(childrelid__state.l.elements, childrelid__state.i).oid_value, true); childrelid__state.i++) {
                let tup: HeapTupleData = null;
                tup = findNotNullConstraint(childrelid, column.sval);
                if (tup === null) {
                  throw ereport(21, $c, 10209, 'ATPrepAddPrimaryKey')(errmsg("column \"%s\" of table \"%s\" is not marked NOT NULL", column.sval, get_rel_name(childrelid)));
                }
                // verify it's good enough
                verifyNotNullPKCompatible(tup, column.sval);
              }
            }
          }
        }
        // This column is not already not-null, so add it to the queue
        nnconstr = makeNotNullConstraint(column);
        newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        newcmd.subtype = AT_AddConstraint;
        // note we force recurse=true here; see above
        newcmd.recurse = true;
        newcmd.def = nnconstr as any as Node;
        tab.subcmds[AT_PASS_COL_ATTRS] = lappend(tab.subcmds[AT_PASS_COL_ATTRS], newcmd);
      }
    }
  }
}

/**
 * Verify whether the given not-null constraint is compatible with a
 * primary key.  If not, an error is thrown.
 */
export function verifyNotNullPKCompatible(tuple: HeapTupleData, colname: Ptr): void {
  const conForm: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
  if (conForm.contype !== CONSTRAINT_NOTNULL) {
    throw elog(21, $c, 10241, 'verifyNotNullPKCompatible')("constraint %u is not a not-null constraint", conForm.oid);
  }
  // a NO INHERIT constraint is no good
  if (conForm.connoinherit) {
    throw ereport(21, $c, 10245, 'verifyNotNullPKCompatible')(errcode(325), errmsg("cannot create primary key on column \"%s\"", colname), errdetail("The constraint \"%s\" on column \"%s\" of table \"%s\", marked %s, is incompatible with a primary key.", conForm.conname.data, colname, get_rel_name(conForm.conrelid), "NO INHERIT"), errhint("You might need to make the existing constraint inheritable using %s.", "ALTER TABLE ... ALTER CONSTRAINT ... INHERIT"));
  }
  // - translator: fourth %s is a constraint characteristic such as NOT VALID
  // an unvalidated constraint is no good
  if (!conForm.convalidated) {
    throw ereport(21, $c, 10257, 'verifyNotNullPKCompatible')(errcode(325), errmsg("cannot create primary key on column \"%s\"", colname), errdetail("The constraint \"%s\" on column \"%s\" of table \"%s\", marked %s, is incompatible with a primary key.", conForm.conname.data, colname, get_rel_name(conForm.conrelid), "NOT VALID"), errhint("You might need to validate it using %s.", "ALTER TABLE ... VALIDATE CONSTRAINT"));
  }
  // - translator: fourth %s is a constraint characteristic such as NOT VALID
}

/**
 * ALTER TABLE ADD INDEX
 *
 * There is no such command in the grammar, but parse_utilcmd.c converts
 * UNIQUE and PRIMARY KEY constraints into AT_AddIndex subcommands.  This lets
 * us schedule creation of the index at the appropriate time during ALTER.
 *
 * Return value is the address of the new index.
 */
export function ATExecAddIndex(tab: AlteredTableInfo, rel: RelationData, stmt: IndexStmt, is_rebuild: boolean, lockmode: LOCKMODE): ObjectAddress {
  let check_rights: boolean = false;
  let skip_build: boolean = false;
  let quiet: boolean = false;
  // The IndexStmt has already been through transformIndexStmt
  // suppress schema rights check when rebuilding existing index
  check_rights = !is_rebuild;
  // skip index build if phase 3 will do it or we're reusing an old one
  skip_build = tab.rewrite > 0 || stmt.oldNumber !== 0;
  // suppress notices when rebuilding existing index
  quiet = is_rebuild;
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, DefineIndex(null, rel.rd_id, stmt, InvalidOid, InvalidOid, InvalidOid, -1, true, check_rights, false, skip_build, quiet));
  // no predefined OID
  // no parent index
  // no parent constraint
  // total_parts unknown
  // is_alter_table
  // check_not_in_use - we did it already
  // If TryReuseIndex() stashed a relfilenumber for us, we used it for the
  // new index instead of building from scratch.  Restore associated fields.
  // This may store InvalidSubTransactionId in both fields, in which case
  // relcache.c will assume it can rebuild the relcache entry.  Hence, do
  // this after the CCI that made catalog rows visible to any rebuild.  The
  // DROP of the old edition of this index will have scheduled the storage
  // for deletion at commit, so cancel that pending deletion.
  if (stmt.oldNumber !== 0) {
    const irel: RelationData = index_open(address.objectId, NoLock);
    irel.rd_createSubid = stmt.oldCreateSubid;
    irel.rd_firstRelfilelocatorSubid = stmt.oldFirstRelfilelocatorSubid;
    RelationPreserveStorage(setPlain(RelFileLocator.alloc(), irel.rd_locator, 12), true);
    index_close(irel, NoLock);
  }
  return address;
}

/**
 * ALTER TABLE ADD STATISTICS
 *
 * This is no such command in the grammar, but we use this internally to add
 * AT_ReAddStatistics subcommands to rebuild extended statistics after a table
 * column type change.
 */
export function ATExecAddStatistics(tab: AlteredTableInfo, rel: RelationData, stmt: CreateStatsStmt, is_rebuild: boolean, lockmode: LOCKMODE): ObjectAddress {
  // The CreateStatsStmt has already been through transformStatsStmt
  // The owner must be set to the original statistics owner
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, CreateStatistics(list_make1_impl(T_OidList, list_make_oid_cell(rel.rd_id)), stmt, !is_rebuild));
  return address;
}

/**
 * ALTER TABLE ADD CONSTRAINT USING INDEX
 *
 * Returns the address of the new constraint.
 */
export function ATExecAddIndexConstraint(tab: AlteredTableInfo, rel: RelationData, stmt: IndexStmt, lockmode: LOCKMODE): ObjectAddress {
  const index_oid: Oid = stmt.indexOid;
  let indexRel: RelationData = null;
  let indexName: Ptr = null;
  let indexInfo: IndexInfo = null;
  let constraintName: Ptr = null;
  let constraintType: number = 0;
  let flags: number = 0;
  // Doing this on partitioned tables is not a simple feature to implement,
  // so let's punt for now.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 10388, 'ATExecAddIndexConstraint')(errcode(1088), errmsg("ALTER TABLE / ADD CONSTRAINT USING INDEX is not supported on partitioned tables"));
  }
  indexRel = index_open(index_oid, AccessShareLock);
  indexName = pstrdup(indexRel.rd_rel.relname.data);
  indexInfo = BuildIndexInfo(indexRel);
  // this should have been checked at parse time
  if (!indexInfo.ii_Unique) {
    throw elog(21, $c, 10400, 'ATExecAddIndexConstraint')("index \"%s\" is not unique", indexName);
  }
  // Determine name to assign to constraint.  We require a constraint to
  // have the same name as the underlying index; therefore, use the index's
  // existing name as the default constraint name, and if the user
  // explicitly gives some other name for the constraint, rename the index
  // to match.
  constraintName = stmt.idxname;
  if (constraintName === null) {
    constraintName = indexName;
  } else if (strcmp(constraintName, indexName) !== 0) {
    ereport(18, $c, 10414, 'ATExecAddIndexConstraint')?.(errmsg("ALTER TABLE / ADD CONSTRAINT USING INDEX will rename index \"%s\" to \"%s\"", indexName, constraintName));
    RenameRelationInternal(index_oid, constraintName, false, true);
  }
  // Extra checks needed if making primary key
  if (stmt.primary) {
    index_check_primary_key(rel, indexInfo, true, stmt);
  }
  // Note we currently don't support EXCLUSION constraints here
  if (stmt.primary) {
    constraintType = CONSTRAINT_PRIMARY;
  } else {
    constraintType = CONSTRAINT_UNIQUE;
  }
  // Create the catalog entries for the constraint
  flags = (INDEX_CONSTR_CREATE_UPDATE_INDEX | INDEX_CONSTR_CREATE_REMOVE_OLD_DEPS | (stmt.initdeferred ? INDEX_CONSTR_CREATE_INIT_DEFERRED : 0) | (stmt.deferrable ? INDEX_CONSTR_CREATE_DEFERRABLE : 0) | (stmt.primary ? INDEX_CONSTR_CREATE_MARK_AS_PRIMARY : 0)) & 0xffff;
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, index_constraint_create(rel, index_oid, InvalidOid, indexInfo, constraintName, constraintType, flags, allowSystemTableMods, false)); // is_internal
  index_close(indexRel, NoLock);
  return address;
}

/**
 * ALTER TABLE ADD CONSTRAINT
 *
 * Return value is the address of the new constraint; if no constraint was
 * added, InvalidObjectAddress is returned.
 */
export function ATExecAddConstraint(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, newConstraint: Constraint, recurse: boolean, is_readd: boolean, lockmode: LOCKMODE): ObjectAddress {
  let address = cloneAs(ObjectAddress, InvalidObjectAddress);
  // Currently, we only expect to see CONSTR_CHECK, CONSTR_NOTNULL and
  // CONSTR_FOREIGN nodes arriving here (see the preprocessing done in
  // parse_utilcmd.c).
  switch (newConstraint.contype) {
    case CONSTR_CHECK:
    case CONSTR_NOTNULL:
      assignAs(ObjectAddress, address, ATAddCheckNNConstraint(wqueue, tab, rel, newConstraint, recurse, false, is_readd, lockmode));
      break;
    case CONSTR_FOREIGN:
      // Assign or validate constraint name
      if (newConstraint.conname) {
        if (ConstraintNameIsUsed(CONSTRAINT_RELATION, rel.rd_id, newConstraint.conname)) {
          throw ereport(21, $c, 10492, 'ATExecAddConstraint')(errcode(290948), errmsg("constraint \"%s\" for relation \"%s\" already exists", newConstraint.conname, rel.rd_rel.relname.data));
        }
      } else {
        newConstraint.conname = ChooseConstraintName(rel.rd_rel.relname.data, ChooseForeignKeyConstraintNameAddition(newConstraint.fk_attrs), $("fkey"), rel.rd_rel.relnamespace, null);
      }
      assignAs(ObjectAddress, address, ATAddForeignKeyConstraint(wqueue, tab, rel, newConstraint, recurse, false, lockmode));
      break;
    default:
      throw elog(21, $c, 10513, 'ATExecAddConstraint')("unrecognized constraint type: %d", newConstraint.contype | 0);
  }
  return address;
}

/**
 * Generate the column-name portion of the constraint name for a new foreign
 * key given the list of column names that reference the referenced
 * table.  This will be passed to ChooseConstraintName along with the parent
 * table name and the "fkey" suffix.
 *
 * We know that less than NAMEDATALEN characters will actually be used, so we
 * can truncate the result once we've generated that many.
 *
 * XXX see also ChooseExtendedStatisticNameAddition and
 * ChooseIndexNameAddition.
 */
export function ChooseForeignKeyConstraintNameAddition(colnames: List): Ptr {
  let buflen: number = 0;
  let lc: ListCell = null;
  const buf = newBytes(128);
  buf.$m.i8[buf.$o] = 0 /* \x0 */;
  for (let lc__state = { l: colnames, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const name: Ptr = lc.ptr_value.sval;
    if (buflen > 0) {
      buf.$m.i8[buf.$o + buflen++] = 95 /* '_' */; // insert _ between names
    }
    // At this point we have buflen <= NAMEDATALEN.  name should be less
    // than NAMEDATALEN already, but use strlcpy for paranoia.
    strlcpy(buf.$add(buflen), name, NAMEDATALEN);
    buflen = buflen + strlen(buf.$add(buflen)) | 0;
    if (buflen >= NAMEDATALEN) {
      break;
    }
  }
  return pstrdup(buf);
}

/**
 * Add a check or not-null constraint to a single table and its children.
 * Returns the address of the constraint added to the parent relation,
 * if one gets added, or InvalidObjectAddress otherwise.
 *
 * Subroutine for ATExecAddConstraint.
 *
 * We must recurse to child tables during execution, rather than using
 * ALTER TABLE's normal prep-time recursion.  The reason is that all the
 * constraints *must* be given the same name, else they won't be seen as
 * related later.  If the user didn't explicitly specify a name, then
 * AddRelationNewConstraints would normally assign different names to the
 * child constraints.  To fix that, we must capture the name assigned at
 * the parent table and pass that down.
 */
export function ATAddCheckNNConstraint(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, constr: Constraint, recurse: boolean, recursing: boolean, is_readd: boolean, lockmode: LOCKMODE): ObjectAddress {
  let newcons: List = null;
  let lcon: ListCell = null;
  let children: List = null;
  let child: ListCell = null;
  const address = cloneAs(ObjectAddress, InvalidObjectAddress);
  // Guard against stack overflow due to overly deep inheritance tree.
  check_stack_depth();
  // At top level, permission check was done in ATPrepCmd, else do it
  if (recursing) {
    ATSimplePermissions(AT_AddConstraint, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
  }
  // Call AddRelationNewConstraints to do the work, making sure it works on
  // a copy of the Constraint so transformExpr can't modify the original. It
  // returns a list of cooked constraints.
  //
  // If the constraint ends up getting merged with a pre-existing one, it's
  // omitted from the returned list, which is what we want: we do not need
  // to do any validation work.  That can only happen at child tables,
  // though, since we disallow merging at the top level.
  newcons = AddRelationNewConstraints(rel, null, list_make1_impl(T_List, list_make_ptr_cell(copyObjectImpl(constr))), recursing || is_readd, !recursing, is_readd, null);
  // allow_merge
  // is_local
  // is_internal
  // queryString not available
  // here
  // we don't expect more than one constraint here
  // Add each to-be-validated constraint to Phase 3's queue
  for (let lcon__state = { l: newcons, i: 0 } as ForEachState; lcon__state.l !== null && lcon__state.i < lcon__state.l.length ? (lcon = ListCell.at(lcon__state.l.elements, lcon__state.i), 1) : (lcon = null, 0); lcon__state.i++) {
    const ccon: CookedConstraint = lcon.ptr_value;
    if (!ccon.skip_validation && ccon.contype !== CONSTR_NOTNULL) {
      let newcon: NewConstraint = null;
      newcon = new NewConstraint();
      newcon.name = ccon.name;
      newcon.contype = ccon.contype;
      newcon.qual = ccon.expr;
      tab.constraints = lappend(tab.constraints, newcon);
    }
    // Save the actually assigned name if it was defaulted
    if (constr.conname === null) {
      constr.conname = ccon.name;
    }
    // If adding a valid not-null constraint, set the pg_attribute flag
    // and tell phase 3 to verify existing rows, if needed.  For an
    // invalid constraint, just set attnotnull, without queueing
    // verification.
    if (constr.contype === CONSTR_NOTNULL) {
      set_attnotnull(wqueue, rel, ccon.attnum, !constr.skip_validation);
    }
    address.classId = 2606;
    address.objectId = ccon.conoid;
    address.objectSubId = 0;
  }
  // At this point we must have a locked-down name to use
  // Advance command counter in case same table is visited multiple times
  CommandCounterIncrement();
  // If the constraint got merged with an existing constraint, we're done.
  // We mustn't recurse to child tables in this case, because they've
  // already got the constraint, and visiting them again would lead to an
  // incorrect value for coninhcount.
  if (newcons === null) {
    return address;
  }
  // If adding a NO INHERIT constraint, no need to find our children.
  if (constr.is_no_inherit) {
    return address;
  }
  // Propagate to children as appropriate.  Unlike most other ALTER
  // routines, we have to do this one level of recursion at a time; we can't
  // use find_all_inheritors to do it in one pass.
  children = find_inheritance_children(rel.rd_id, lockmode);
  // Check if ONLY was specified with ALTER TABLE.  If so, allow the
  // constraint creation only if there are no children currently. Error out
  // otherwise.
  if (!recurse && children !== null) {
    throw ereport(21, $c, 10683, 'ATAddCheckNNConstraint')(errcode(101056644), errmsg("constraint must be added to child tables too"));
  }
  // Recurse to create the constraint on each child.
  for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
    const childrelid: Oid = child.oid_value;
    let childrel: RelationData = null;
    let childtab: AlteredTableInfo = null;
    // find_inheritance_children already got lock
    childrel = table_open(childrelid, NoLock);
    CheckAlterTableIsSafe(childrel);
    // Find or create work queue entry for this table
    childtab = ATGetQueueEntry(wqueue, childrel);
    // Recurse to this child
    ATAddCheckNNConstraint(wqueue, childtab, childrel, constr, recurse, true, is_readd, lockmode);
    table_close(childrel, NoLock);
  }
  return address;
}

/**
 * Add a foreign-key constraint to a single table; return the new constraint's
 * address.
 *
 * Subroutine for ATExecAddConstraint.  Must already hold exclusive
 * lock on the rel, and have done appropriate validity checks for it.
 * We do permissions checks here, however.
 *
 * When the referenced or referencing tables (or both) are partitioned,
 * multiple pg_constraint rows are required -- one for each partitioned table
 * and each partition on each side (fortunately, not one for every combination
 * thereof).  We also need action triggers on each leaf partition on the
 * referenced side, and check triggers on each leaf partition on the
 * referencing side.
 */
export function ATAddForeignKeyConstraint(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, fkconstraint: Constraint, recurse: boolean, recursing: boolean, lockmode: LOCKMODE): ObjectAddress {
  let pkrel: RelationData = null;
  let with_period: boolean = false;
  const pk_has_without_overlaps = [false];
  let i: number = 0;
  let numfks: number = 0;
  let numpks: number = 0;
  let numfkdelsetcols: number = 0;
  const indexOid = [0];
  let old_check_ok: boolean = false;
  let old_pfeqop_item: ListCell = list_head(fkconstraint.old_conpfeqop);
  // Grab ShareRowExclusiveLock on the pk table, so that someone doesn't
  // delete rows out from under us.
  if (fkconstraint.old_pktable_oid !== 0) {
    pkrel = table_open(fkconstraint.old_pktable_oid, ShareRowExclusiveLock);
  } else {
    pkrel = table_openrv(fkconstraint.pktable, ShareRowExclusiveLock);
  }
  // Validity checks (permission checks wait till we have the column
  // numbers)
  if (!recurse && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 10770, 'ATAddForeignKeyConstraint')(errcode(151027844), errmsg("cannot use ONLY for foreign key on partitioned table \"%s\" referencing relation \"%s\"", rel.rd_rel.relname.data, pkrel.rd_rel.relname.data));
  }
  if (pkrel.rd_rel.relkind !== RELKIND_RELATION && pkrel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 10778, 'ATAddForeignKeyConstraint')(errcode(151027844), errmsg("referenced relation \"%s\" is not a table", pkrel.rd_rel.relname.data));
  }
  if (!allowSystemTableMods && IsSystemRelation(pkrel)) {
    throw ereport(21, $c, 10784, 'ATAddForeignKeyConstraint')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", pkrel.rd_rel.relname.data));
  }
  // References from permanent or unlogged tables to temp tables, and from
  // permanent tables to unlogged tables, are disallowed because the
  // referenced data can vanish out from under us.  References from temp
  // tables to any other table type are also disallowed, because other
  // backends might need to run the RI triggers on the perm table, but they
  // can't reliably see tuples in the local buffers of other backends.
  switch (rel.rd_rel.relpersistence) {
    case RELPERSISTENCE_PERMANENT:
      if (pkrel.rd_rel.relpersistence !== 112 /* 'p' */) {
        throw ereport(21, $c, 10801, 'ATAddForeignKeyConstraint')(errcode(101056644), errmsg("constraints on permanent tables may reference only permanent tables"));
      }
      break;
    case RELPERSISTENCE_UNLOGGED:
      if (pkrel.rd_rel.relpersistence !== 112 /* 'p' */ && pkrel.rd_rel.relpersistence !== RELPERSISTENCE_UNLOGGED) {
        throw ereport(21, $c, 10808, 'ATAddForeignKeyConstraint')(errcode(101056644), errmsg("constraints on unlogged tables may reference only permanent or unlogged tables"));
      }
      break;
    case RELPERSISTENCE_TEMP:
      if (pkrel.rd_rel.relpersistence !== RELPERSISTENCE_TEMP) {
        throw ereport(21, $c, 10814, 'ATAddForeignKeyConstraint')(errcode(101056644), errmsg("constraints on temporary tables may reference only temporary tables"));
      }
      if (!pkrel.rd_islocaltemp || !rel.rd_islocaltemp) {
        throw ereport(21, $c, 10818, 'ATAddForeignKeyConstraint')(errcode(101056644), errmsg("constraints on temporary tables must involve temporary tables of this session"));
      }
      break;
  }
  const fkcolloid = padArray(new Uint32Array(32), [0]);
  const fktypoid = padArray(new Uint32Array(32), [0]);
  const fkattnum = padArray(new Int16Array(32), [0]);
  // Look up the referencing attributes to make sure they exist, and record
  // their attnums and type and collation OIDs.
  numfks = transformColumnNameList(rel.rd_id, fkconstraint.fk_attrs, fkattnum, fktypoid, fkcolloid);
  with_period = fkconstraint.fk_with_period || fkconstraint.pk_with_period;
  if (with_period && !fkconstraint.fk_with_period) {
    throw ereport(21, $c, 10833, 'ATAddForeignKeyConstraint')(errcode(819332), errmsg("foreign key uses PERIOD on the referenced table but not the referencing table"));
  }
  const fkdelsetcols = padArray(new Int16Array(32), [0]);
  numfkdelsetcols = transformColumnNameList(rel.rd_id, fkconstraint.fk_del_set_cols, fkdelsetcols, null, null);
  numfkdelsetcols = validateFkOnDeleteSetColumns(numfks, fkattnum, numfkdelsetcols, fkdelsetcols, fkconstraint.fk_del_set_cols);
  const opclasses = padArray(new Uint32Array(32), [0]);
  const pkcolloid = padArray(new Uint32Array(32), [0]);
  const pktypoid = padArray(new Uint32Array(32), [0]);
  const pkattnum = padArray(new Int16Array(32), [0]);
  // If the attribute list for the referenced table was omitted, lookup the
  // definition of the primary key and use it.  Otherwise, validate the
  // supplied attribute list.  In either case, discover the index OID and
  // index opclasses, and the attnums and type and collation OIDs of the
  // attributes.
  if (fkconstraint.pk_attrs === null) {
    numpks = transformFkeyGetPrimaryKey(pkrel, indexOid, fkconstraint.pk_attrs$, pkattnum, pktypoid, pkcolloid, opclasses, pk_has_without_overlaps);
    // If the primary key uses WITHOUT OVERLAPS, the fk must use PERIOD
    if (pk_has_without_overlaps[0] && !fkconstraint.fk_with_period) {
      throw ereport(21, $c, 10861, 'ATAddForeignKeyConstraint')(errcode(819332), errmsg("foreign key uses PERIOD on the referenced table but not the referencing table"));
    }
  } else {
    numpks = transformColumnNameList(pkrel.rd_id, fkconstraint.pk_attrs, pkattnum, pktypoid, pkcolloid);
    // Since we got pk_attrs, one should be a period.
    if (with_period && !fkconstraint.pk_with_period) {
      throw ereport(21, $c, 10873, 'ATAddForeignKeyConstraint')(errcode(819332), errmsg("foreign key uses PERIOD on the referencing table but not the referenced table"));
    }
    // Look for an index matching the column list
    indexOid[0] = transformFkeyCheckAttrs(pkrel, numpks, pkattnum, with_period, opclasses, pk_has_without_overlaps);
  }
  // If the referenced primary key has WITHOUT OVERLAPS, the foreign key
  // must use PERIOD.
  if (pk_has_without_overlaps[0] && !with_period) {
    throw ereport(21, $c, 10887, 'ATAddForeignKeyConstraint')(errcode(819332), errmsg("foreign key must use PERIOD when referencing a primary key using WITHOUT OVERLAPS"));
  }
  // Now we can check permissions.
  checkFkeyPermissions(pkrel, pkattnum, numpks);
  // Check some things for generated columns.
  for (i = 0; i < numfks; i++) {
    const attgenerated: number = TupleDescAttr(rel.rd_att, fkattnum[i] - 1).attgenerated;
    if (attgenerated) {
      // Check restrictions on UPDATE/DELETE actions, per SQL standard
      if (fkconstraint.fk_upd_action === FKCONSTR_ACTION_SETNULL || fkconstraint.fk_upd_action === FKCONSTR_ACTION_SETDEFAULT || fkconstraint.fk_upd_action === FKCONSTR_ACTION_CASCADE) {
        throw ereport(21, $c, 10911, 'ATAddForeignKeyConstraint')(errcode(16801924), errmsg("invalid %s action for foreign key constraint containing generated column", "ON UPDATE"));
      }
      if (fkconstraint.fk_del_action === FKCONSTR_ACTION_SETNULL || fkconstraint.fk_del_action === FKCONSTR_ACTION_SETDEFAULT) {
        throw ereport(21, $c, 10917, 'ATAddForeignKeyConstraint')(errcode(16801924), errmsg("invalid %s action for foreign key constraint containing generated column", "ON DELETE"));
      }
    }
    // FKs on virtual columns are not supported.  This would require
    // various additional support in ri_triggers.c, including special
    // handling in ri_NullCheck(), ri_KeysEqual(),
    // RI_FKey_fk_upd_check_required() (since all virtual columns appear
    // as NULL there).  Also not really practical as long as you can't
    // index virtual columns.
    if (attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
      throw ereport(21, $c, 10932, 'ATAddForeignKeyConstraint')(errcode(1088), errmsg("foreign key constraints on virtual generated columns are not supported"));
    }
  }
  // Some actions are currently unsupported for foreign keys using PERIOD.
  if (fkconstraint.fk_with_period) {
    if (fkconstraint.fk_upd_action === FKCONSTR_ACTION_RESTRICT || fkconstraint.fk_upd_action === FKCONSTR_ACTION_CASCADE || fkconstraint.fk_upd_action === FKCONSTR_ACTION_SETNULL || fkconstraint.fk_upd_action === FKCONSTR_ACTION_SETDEFAULT) {
      throw ereport(21, $c, 10946, 'ATAddForeignKeyConstraint')(errcode(1088), errmsg("unsupported %s action for foreign key constraint using PERIOD", "ON UPDATE"));
    }
    if (fkconstraint.fk_del_action === FKCONSTR_ACTION_RESTRICT || fkconstraint.fk_del_action === FKCONSTR_ACTION_CASCADE || fkconstraint.fk_del_action === FKCONSTR_ACTION_SETNULL || fkconstraint.fk_del_action === FKCONSTR_ACTION_SETDEFAULT) {
      throw ereport(21, $c, 10955, 'ATAddForeignKeyConstraint')(errcode(1088), errmsg("unsupported %s action for foreign key constraint using PERIOD", "ON DELETE"));
    }
  }
  // Look up the equality operators to use in the constraint.
  //
  // Note that we have to be careful about the difference between the actual
  // PK column type and the opclass' declared input type, which might be
  // only binary-compatible with it.  The declared opcintype is the right
  // thing to probe pg_amop with.
  if (numfks !== numpks) {
    throw ereport(21, $c, 10970, 'ATAddForeignKeyConstraint')(errcode(819332), errmsg("number of referencing and referenced columns for foreign key disagree"));
  }
  // On the strength of a previous constraint, we might avoid scanning
  // tables to validate this one.  See below.
  old_check_ok = fkconstraint.old_conpfeqop !== null;
  const ffeqoperators = padArray(new Uint32Array(32), [0]);
  const ppeqoperators = padArray(new Uint32Array(32), [0]);
  const pfeqoperators = padArray(new Uint32Array(32), [0]);
  for (i = 0; i < numpks; i++) {
    const pktype: Oid = pktypoid[i];
    const fktype: Oid = fktypoid[i];
    let fktyped: Oid = 0;
    const pkcoll: Oid = pkcolloid[i];
    const fkcoll: Oid = fkcolloid[i];
    let cla_ht: HeapTupleData = null;
    let cla_tup: FormData_pg_opclass = null;
    let amid: Oid = 0;
    let opfamily: Oid = 0;
    let opcintype: Oid = 0;
    let for_overlaps: boolean = false;
    let cmptype: CompareType = 0;
    let pfeqop: Oid = 0;
    let ppeqop: Oid = 0;
    let ffeqop: Oid = 0;
    let eqstrategy: number = 0;
    let pfeqop_right: Oid = 0;
    // We need several fields out of the pg_opclass entry
    cla_ht = SearchSysCache1(CLAOID, ObjectIdGetDatum(opclasses[i]));
    if (cla_ht === null) {
      throw elog(21, $c, 11004, 'ATAddForeignKeyConstraint')("cache lookup failed for opclass %u", opclasses[i]);
    }
    cla_tup = FormData_pg_opclass.of(GETSTRUCT(cla_ht));
    amid = cla_tup.opcmethod;
    opfamily = cla_tup.opcfamily;
    opcintype = cla_tup.opcintype;
    ReleaseSysCache(cla_ht);
    // Get strategy number from index AM.
    //
    // For a normal foreign-key constraint, this should not fail, since we
    // already checked that the index is unique and should therefore have
    // appropriate equal operators.  For a period foreign key, this could
    // fail if we selected a non-matching exclusion constraint earlier.
    // (XXX Maybe we should do these lookups earlier so we don't end up
    // doing that.)
    for_overlaps = with_period && i === numpks - 1;
    cmptype = (for_overlaps ? COMPARE_OVERLAP : COMPARE_EQ) >>> 0;
    eqstrategy = toInt16(IndexAmTranslateCompareType(cmptype, amid, opfamily, true));
    if (eqstrategy === InvalidStrategy) {
      throw ereport(21, $c, 11025, 'ATAddForeignKeyConstraint')(errcode(67137668), for_overlaps ? errmsg("could not identify an overlaps operator for foreign key") : errmsg("could not identify an equality operator for foreign key"), errdetail("Could not translate compare type %d for operator family \"%s\" of access method \"%s\".", cmptype, get_opfamily_name(opfamily, false), get_am_name(amid)));
    }
    // There had better be a primary equality operator for the index.
    // We'll use it for PK = PK comparisons.
    ppeqop = get_opfamily_member(opfamily, opcintype, opcintype, eqstrategy);
    if (ppeqop === 0) {
      throw elog(21, $c, 11041, 'ATAddForeignKeyConstraint')("missing operator %d(%u,%u) in opfamily %u", eqstrategy, opcintype, opcintype, opfamily);
    }
    // Are there equality operators that take exactly the FK type? Assume
    // we should look through any domain here.
    fktyped = getBaseType(fktype);
    pfeqop = get_opfamily_member(opfamily, opcintype, fktyped, eqstrategy);
    if (pfeqop !== 0) {
      pfeqop_right = fktyped;
      ffeqop = get_opfamily_member(opfamily, fktyped, fktyped, eqstrategy);
    } else {
      // keep compiler quiet
      pfeqop_right = InvalidOid;
      ffeqop = InvalidOid;
    }
    if (!(pfeqop !== 0 && ffeqop !== 0)) {
      // Otherwise, look for an implicit cast from the FK type to the
      // opcintype, and if found, use the primary equality operator.
      // This is a bit tricky because opcintype might be a polymorphic
      // type such as ANYARRAY or ANYENUM; so what we have to test is
      // whether the two actual column types can be concurrently cast to
      // that type.  (Otherwise, we'd fail to reject combinations such
      // as int[] and point[].)
      const input_typeids = new Uint32Array(2);
      input_typeids[0] = pktype;
      input_typeids[1] = fktype;
      const target_typeids = new Uint32Array(2);
      target_typeids[0] = opcintype;
      target_typeids[1] = opcintype;
      if (can_coerce_type(2, input_typeids, target_typeids, COERCION_IMPLICIT)) {
        pfeqop = ffeqop = ppeqop;
        pfeqop_right = opcintype;
      }
    }
    if (!(pfeqop !== 0 && ffeqop !== 0)) {
      throw ereport(21, $c, 11092, 'ATAddForeignKeyConstraint')(errcode(67141764), errmsg("foreign key constraint \"%s\" cannot be implemented", fkconstraint.conname), errdetail("Key columns \"%s\" of the referencing table and \"%s\" of the referenced table are of incompatible types: %s and %s.", list_nth(fkconstraint.fk_attrs, i).sval, list_nth(fkconstraint.pk_attrs, i).sval, format_type_be(fktype), format_type_be(pktype)));
    }
    // This shouldn't be possible, but better check to make sure we have a
    // consistent state for the check below.
    if (pkcoll !== 0 && fkcoll === 0 || pkcoll === 0 && fkcoll !== 0) {
      throw elog(21, $c, 11108, 'ATAddForeignKeyConstraint')("key columns are not both collatable");
    }
    if (pkcoll !== 0 && fkcoll !== 0) {
      let pkcolldet: boolean = false;
      let fkcolldet: boolean = false;
      pkcolldet = get_collation_isdeterministic(pkcoll);
      fkcolldet = get_collation_isdeterministic(fkcoll);
      // SQL requires that both collations are the same.  This is
      // because we need a consistent notion of equality on both
      // columns.  We relax this by allowing different collations if
      // they are both deterministic.  (This is also for backward
      // compatibility, because PostgreSQL has always allowed this.)
      if ((!pkcolldet || !fkcolldet) && pkcoll !== fkcoll) {
        throw ereport(21, $c, 11126, 'ATAddForeignKeyConstraint')(errcode(17432708), errmsg("foreign key constraint \"%s\" cannot be implemented", fkconstraint.conname), errdetail("Key columns \"%s\" of the referencing table and \"%s\" of the referenced table have incompatible collations: \"%s\" and \"%s\".  If either collation is nondeterministic, then both collations have to be the same.", list_nth(fkconstraint.fk_attrs, i).sval, list_nth(fkconstraint.pk_attrs, i).sval, get_collation_name(fkcoll), get_collation_name(pkcoll)));
      }
    }
    if (old_check_ok) {
      // When a pfeqop changes, revalidate the constraint.  We could
      // permit intra-opfamily changes, but that adds subtle complexity
      // without any concrete benefit for core types.  We need not
      // assess ppeqop or ffeqop, which RI_Initial_Check() does not use.
      old_check_ok = pfeqop === old_pfeqop_item.oid_value;
      old_pfeqop_item = lnext(fkconstraint.old_conpfeqop, old_pfeqop_item);
    }
    if (old_check_ok) {
      let old_fktype: Oid = 0;
      let new_fktype: Oid = 0;
      let old_pathtype: CoercionPathType = 0;
      let new_pathtype: CoercionPathType = 0;
      const old_castfunc = [0];
      const new_castfunc = [0];
      let old_fkcoll: Oid = 0;
      let new_fkcoll: Oid = 0;
      const attr: FormData_pg_attribute = TupleDescAttr(tab.oldDesc, fkattnum[i] - 1);
      // Identify coercion pathways from each of the old and new FK-side
      // column types to the right (foreign) operand type of the pfeqop.
      // We may assume that pg_constraint.conkey is not changing.
      old_fktype = attr.atttypid;
      new_fktype = fktype;
      old_pathtype = findFkeyCast(pfeqop_right, old_fktype, old_castfunc);
      new_pathtype = findFkeyCast(pfeqop_right, new_fktype, new_castfunc);
      old_fkcoll = attr.attcollation;
      new_fkcoll = fkcoll;
      // Upon a change to the cast from the FK column to its pfeqop
      // operand, revalidate the constraint.  For this evaluation, a
      // binary coercion cast is equivalent to no cast at all.  While
      // type implementors should design implicit casts with an eye
      // toward consistency of operations like equality, we cannot
      // assume here that they have done so.
      //
      // A function with a polymorphic argument could change behavior
      // arbitrarily in response to get_fn_expr_argtype().  Therefore,
      // when the cast destination is polymorphic, we only avoid
      // revalidation if the input type has not changed at all.  Given
      // just the core data types and operator classes, this requirement
      // prevents no would-be optimizations.
      //
      // If the cast converts from a base type to a domain thereon, then
      // that domain type must be the opcintype of the unique index.
      // Necessarily, the primary key column must then be of the domain
      // type.  Since the constraint was previously valid, all values on
      // the foreign side necessarily exist on the primary side and in
      // turn conform to the domain.  Consequently, we need not treat
      // domains specially here.
      //
      // If the collation changes, revalidation is required, unless both
      // collations are deterministic, because those share the same
      // notion of equality (because texteq reduces to bitwise
      // equality).
      //
      // We need not directly consider the PK type.  It's necessarily
      // binary coercible to the opcintype of the unique index column,
      // and ri_triggers.c will only deal with PK datums in terms of
      // that opcintype.  Changing the opcintype also changes pfeqop.
      old_check_ok = new_pathtype === old_pathtype && new_castfunc[0] === old_castfunc[0] && (!(pfeqop_right === 2283 || pfeqop_right === 2277 || pfeqop_right === 2776 || pfeqop_right === 3500 || pfeqop_right === 3831 || pfeqop_right === 4537 || (pfeqop_right === 5077 || pfeqop_right === 5078 || pfeqop_right === 5079 || pfeqop_right === 5080 || pfeqop_right === 4538)) || new_fktype === old_fktype) && (new_fkcoll === old_fkcoll || get_collation_isdeterministic(old_fkcoll) && get_collation_isdeterministic(new_fkcoll));
    }
    pfeqoperators[i] = pfeqop;
    ppeqoperators[i] = ppeqop;
    ffeqoperators[i] = ffeqop;
  }
  // For FKs with PERIOD we need additional operators to check whether the
  // referencing row's range is contained by the aggregated ranges of the
  // referenced row(s). For rangetypes and multirangetypes this is
  // fk.periodatt <@ range_agg(pk.periodatt). Those are the only types we
  // support for now. FKs will look these up at "runtime", but we should
  // make sure the lookup works here, even if we don't use the values.
  if (with_period) {
    const periodoperoid = [0];
    const aggedperiodoperoid = [0];
    const intersectoperoid = [0];
    FindFKPeriodOpers(opclasses[numpks - 1], periodoperoid, aggedperiodoperoid, intersectoperoid);
  }
  let address = new ObjectAddress();
  // First, create the constraint catalog entry itself.
  assignAs(ObjectAddress, address, addFkConstraint(addFkBothSides, fkconstraint.conname, fkconstraint, rel, pkrel, indexOid[0], InvalidOid, numfks, pkattnum, fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, false, with_period));
  // no parent constraint
  // Next process the action triggers at the referenced side and recurse
  addFkRecurseReferenced(fkconstraint, rel, pkrel, indexOid[0], address.objectId, numfks, pkattnum, fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, old_check_ok, InvalidOid, InvalidOid, with_period);
  // Lastly create the check triggers at the referencing side and recurse
  addFkRecurseReferencing(wqueue, fkconstraint, rel, pkrel, indexOid[0], address.objectId, numfks, pkattnum, fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, old_check_ok, lockmode, InvalidOid, InvalidOid, with_period);
  // Done.  Close pk table, but keep lock until we've committed.
  table_close(pkrel, NoLock);
  return address;
}

/**
 * validateFkOnDeleteSetColumns
 *   Verifies that columns used in ON DELETE SET NULL/DEFAULT (...)
 *   column lists are valid.
 *
 * If there are duplicates in the fksetcolsattnums[] array, this silently
 * removes the dups.  The new count of numfksetcols is returned.
 */
export function validateFkOnDeleteSetColumns(numfks: number, fkattnums: Arr<number>, numfksetcols: number, fksetcolsattnums: Arr<number>, fksetcols: List): number {
  let numcolsout: number = 0;
  for (let i: number = 0; i < numfksetcols; i++) {
    const setcol_attnum: number = fksetcolsattnums[i];
    let seen: boolean = false;
    // Make sure it's in fkattnums[]
    for (let j: number = 0; j < numfks; j++) {
      if (fkattnums[j] === setcol_attnum) {
        seen = true;
        break;
      }
    }
    if (!seen) {
      const col: Ptr = list_nth(fksetcols, i).sval;
      throw ereport(21, $c, 11333, 'validateFkOnDeleteSetColumns')(errcode(393348), errmsg("column \"%s\" referenced in ON DELETE SET action must be part of foreign key", col));
    }
    // Now check for dups
    seen = false;
    for (let j: number = 0; j < numcolsout; j++) {
      if (fksetcolsattnums[j] === setcol_attnum) {
        seen = true;
        break;
      }
    }
    if (!seen) {
      fksetcolsattnums[numcolsout++] = setcol_attnum;
    }
  }
  return numcolsout;
}

/**
 * addFkConstraint
 *   Install pg_constraint entries to implement a foreign key constraint.
 *   Caller must separately invoke addFkRecurseReferenced and
 *   addFkRecurseReferencing, as appropriate, to install pg_trigger entries
 *   and (for partitioned tables) recurse to partitions.
 *
 * fkside: the side of the FK (or both) to create.  Caller should
 *      call addFkRecurseReferenced if this is addFkReferencedSide,
 *      addFkRecurseReferencing if it's addFkReferencingSide, or both if it's
 *      addFkBothSides.
 * constraintname: the base name for the constraint being added,
 *      copied to fkconstraint->conname if the latter is not set
 * fkconstraint: the constraint being added
 * rel: the root referencing relation
 * pkrel: the referenced relation; might be a partition, if recursing
 * indexOid: the OID of the index (on pkrel) implementing this constraint
 * parentConstr: the OID of a parent constraint; InvalidOid if this is a
 *      top-level constraint
 * numfks: the number of columns in the foreign key
 * pkattnum: the attnum array of referenced attributes
 * fkattnum: the attnum array of referencing attributes
 * pf/pp/ffeqoperators: OID array of operators between columns
 * numfkdelsetcols: the number of columns in the ON DELETE SET NULL/DEFAULT
 *      (...) clause
 * fkdelsetcols: the attnum array of the columns in the ON DELETE SET
 *      NULL/DEFAULT clause
 * with_period: true if this is a temporal FK
 */
export function addFkConstraint(fkside: number, constraintname: Ptr, fkconstraint: Constraint, rel: RelationData, pkrel: RelationData, indexOid: Oid, parentConstr: Oid, numfks: number, pkattnum: Arr<number>, fkattnum: Arr<number>, pfeqoperators: Arr<Oid>, ppeqoperators: Arr<Oid>, ffeqoperators: Arr<Oid>, numfkdelsetcols: number, fkdelsetcols: Arr<number>, is_internal: boolean, with_period: boolean): ObjectAddress {
  let constrOid: Oid = 0;
  let conname: Ptr = null;
  let conislocal: boolean = false;
  let coninhcount: number = 0;
  let connoinherit: boolean = false;
  // Verify relkind for each referenced partition.  At the top level, this
  // is redundant with a previous check, but we need it when recursing.
  if (pkrel.rd_rel.relkind !== RELKIND_RELATION && pkrel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 11405, 'addFkConstraint')(errcode(151027844), errmsg("referenced relation \"%s\" is not a table", pkrel.rd_rel.relname.data));
  }
  // Caller supplies us with a constraint name; however, it may be used in
  // this partition, so come up with a different one in that case.  Unless
  // truncation to NAMEDATALEN dictates otherwise, the new name will be the
  // supplied name with an underscore and digit(s) appended.
  if (ConstraintNameIsUsed(CONSTRAINT_RELATION, rel.rd_id, constraintname)) {
    conname = ChooseConstraintName(constraintname, null, $(""), rel.rd_rel.relnamespace, null);
  } else {
    conname = constraintname;
  }
  if (fkconstraint.conname === null) {
    fkconstraint.conname = pstrdup(conname);
  }
  if (parentConstr !== 0) {
    conislocal = false;
    coninhcount = 1;
    connoinherit = false;
  } else {
    conislocal = true;
    coninhcount = 0;
    // always inherit for partitioned tables, never for legacy inheritance
    connoinherit = rel.rd_rel.relkind !== RELKIND_PARTITIONED_TABLE;
  }
  // Record the FK constraint in pg_constraint.
  constrOid = CreateConstraintEntry(conname, rel.rd_rel.relnamespace, CONSTRAINT_FOREIGN, fkconstraint.deferrable, fkconstraint.initdeferred, fkconstraint.is_enforced, fkconstraint.initially_valid, parentConstr, rel.rd_id, fkattnum, numfks, numfks, InvalidOid, indexOid, pkrel.rd_id, pkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfks, fkconstraint.fk_upd_action, fkconstraint.fk_del_action, fkdelsetcols, numfkdelsetcols, fkconstraint.fk_matchtype, null, null, null, conislocal, coninhcount, connoinherit, with_period, is_internal);
  const address = new ObjectAddress();
  // not a domain constraint
  // no exclusion constraint
  // no check constraint
  // islocal
  // inhcount
  // conNoInherit
  // conPeriod
  // is_internal
  address.classId = 2606;
  address.objectId = constrOid;
  address.objectSubId = 0;
  // In partitioning cases, create the dependency entries for this
  // constraint.  (For non-partitioned cases, relevant entries were created
  // by CreateConstraintEntry.)
  //
  // On the referenced side, we need the constraint to have an internal
  // dependency on its parent constraint; this means that this constraint
  // cannot be dropped on its own -- only through the parent constraint. It
  // also means the containing partition cannot be dropped on its own, but
  // it can be detached, at which point this dependency is removed (after
  // verifying that no rows are referenced via this FK.)
  //
  // When processing the referencing side, we link the constraint via the
  // special partitioning dependencies: the parent constraint is the primary
  // dependent, and the partition on which the foreign key exists is the
  // secondary dependency.  That way, this constraint is dropped if either
  // of these objects is.
  //
  // Note that this is only necessary for the subsidiary pg_constraint rows
  // in partitions; the topmost row doesn't need any of this.
  if (parentConstr !== 0) {
    const referenced = new ObjectAddress();
    referenced.classId = 2606;
    referenced.objectId = parentConstr;
    referenced.objectSubId = 0;
    if (fkside === addFkReferencedSide) {
      recordDependencyOn(address, referenced, DEPENDENCY_INTERNAL);
    } else {
      recordDependencyOn(address, referenced, DEPENDENCY_PARTITION_PRI);
      referenced.classId = 1259;
      referenced.objectId = rel.rd_id;
      referenced.objectSubId = 0;
      recordDependencyOn(address, referenced, DEPENDENCY_PARTITION_SEC);
    }
  }
  // make new constraint visible, in case we add more
  CommandCounterIncrement();
  return address;
}

/**
 * addFkRecurseReferenced
 *   Recursive helper for the referenced side of foreign key creation,
 *   which creates the action triggers and recurses
 *
 * If the referenced relation is a plain relation, create the necessary action
 * triggers that implement the constraint.  If the referenced relation is a
 * partitioned table, then we create a pg_constraint row referencing the parent
 * of the referencing side for it and recurse on this routine for each
 * partition.
 *
 * fkconstraint: the constraint being added
 * rel: the root referencing relation
 * pkrel: the referenced relation; might be a partition, if recursing
 * indexOid: the OID of the index (on pkrel) implementing this constraint
 * parentConstr: the OID of a parent constraint; InvalidOid if this is a
 *      top-level constraint
 * numfks: the number of columns in the foreign key
 * pkattnum: the attnum array of referenced attributes
 * fkattnum: the attnum array of referencing attributes
 * numfkdelsetcols: the number of columns in the ON DELETE SET
 *      NULL/DEFAULT (...) clause
 * fkdelsetcols: the attnum array of the columns in the ON DELETE SET
 *      NULL/DEFAULT clause
 * pf/pp/ffeqoperators: OID array of operators between columns
 * old_check_ok: true if this constraint replaces an existing one that
 *      was already validated (thus this one doesn't need validation)
 * parentDelTrigger and parentUpdTrigger: when recursively called on a
 *      partition, the OIDs of the parent action triggers for DELETE and
 *      UPDATE respectively.
 * with_period: true if this is a temporal FK
 */
export function addFkRecurseReferenced(fkconstraint: Constraint, rel: RelationData, pkrel: RelationData, indexOid: Oid, parentConstr: Oid, numfks: number, pkattnum: Arr<number>, fkattnum: Arr<number>, pfeqoperators: Arr<Oid>, ppeqoperators: Arr<Oid>, ffeqoperators: Arr<Oid>, numfkdelsetcols: number, fkdelsetcols: Arr<number>, old_check_ok: boolean, parentDelTrigger: Oid, parentUpdTrigger: Oid, with_period: boolean): void {
  const deleteTriggerOid = [InvalidOid];
  const updateTriggerOid = [InvalidOid];
  // Create action triggers to enforce the constraint, or skip them if the
  // constraint is NOT ENFORCED.
  if (fkconstraint.is_enforced) {
    createForeignKeyActionTriggers(rel.rd_id, pkrel.rd_id, fkconstraint, parentConstr, indexOid, parentDelTrigger, parentUpdTrigger, deleteTriggerOid, updateTriggerOid);
  }
  // If the referenced table is partitioned, recurse on ourselves to handle
  // each partition.  We need one pg_constraint row created for each
  // partition in addition to the pg_constraint row for the parent table.
  if (pkrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    const pd: PartitionDescData = RelationGetPartitionDesc(pkrel, true);
    for (let i: number = 0; i < pd.nparts; i++) {
      let partRel: RelationData = null;
      let map: AttrMap = null;
      let mapped_pkattnum: Arr<AttrNumber> = null;
      let partIndexId: Oid = 0;
      // XXX would it be better to acquire these locks beforehand?
      partRel = table_open(pd.oids[i], ShareRowExclusiveLock);
      // Map the attribute numbers in the referenced side of the FK
      // definition to match the partition's column layout.
      map = build_attrmap_by_name_if_req(partRel.rd_att, pkrel.rd_att, false);
      if (map) {
        mapped_pkattnum = numbers(Int16Array, numfks);
        for (let j: number = 0; j < numfks; j++) {
          mapped_pkattnum[j] = map.attnums[pkattnum[j] - 1];
        }
      } else {
        mapped_pkattnum = pkattnum;
      }
      // Determine the index to use at this level
      partIndexId = index_get_partition(partRel, indexOid);
      if (partIndexId === 0) {
        throw elog(21, $c, 11629, 'addFkRecurseReferenced')("index for %u not found in partition %s", indexOid, partRel.rd_rel.relname.data);
      }
      let address = new ObjectAddress();
      // Create entry at this level ...
      assignAs(ObjectAddress, address, addFkConstraint(addFkReferencedSide, fkconstraint.conname, fkconstraint, rel, partRel, partIndexId, parentConstr, numfks, mapped_pkattnum, fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, true, with_period));
      // ... and recurse to our children
      addFkRecurseReferenced(fkconstraint, rel, partRel, partIndexId, address.objectId, numfks, mapped_pkattnum, fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, old_check_ok, deleteTriggerOid[0], updateTriggerOid[0], with_period);
      // Done -- clean up (but keep the lock)
      table_close(partRel, NoLock);
      if (map) {
        pfree(typed(mapped_pkattnum, "i16"));
        free_attrmap(map);
      }
    }
  }
}

/**
 * addFkRecurseReferencing
 *   Recursive helper for the referencing side of foreign key creation,
 *   which creates the check triggers and recurses
 *
 * If the referencing relation is a plain relation, create the necessary check
 * triggers that implement the constraint, and set up for Phase 3 constraint
 * verification.  If the referencing relation is a partitioned table, then
 * we create a pg_constraint row for it and recurse on this routine for each
 * partition.
 *
 * We assume that the referenced relation is locked against concurrent
 * deletions.  If it's a partitioned relation, every partition must be so
 * locked.
 *
 * wqueue: the ALTER TABLE work queue; NULL when not running as part
 *      of an ALTER TABLE sequence.
 * fkconstraint: the constraint being added
 * rel: the referencing relation; might be a partition, if recursing
 * pkrel: the root referenced relation
 * indexOid: the OID of the index (on pkrel) implementing this constraint
 * parentConstr: the OID of the parent constraint (there is always one)
 * numfks: the number of columns in the foreign key
 * pkattnum: the attnum array of referenced attributes
 * fkattnum: the attnum array of referencing attributes
 * pf/pp/ffeqoperators: OID array of operators between columns
 * numfkdelsetcols: the number of columns in the ON DELETE SET NULL/DEFAULT
 *      (...) clause
 * fkdelsetcols: the attnum array of the columns in the ON DELETE SET
 *      NULL/DEFAULT clause
 * old_check_ok: true if this constraint replaces an existing one that
 *      was already validated (thus this one doesn't need validation)
 * lockmode: the lockmode to acquire on partitions when recursing
 * parentInsTrigger and parentUpdTrigger: when being recursively called on
 *      a partition, the OIDs of the parent check triggers for INSERT and
 *      UPDATE respectively.
 * with_period: true if this is a temporal FK
 */
export function addFkRecurseReferencing(wqueue: Arr<List>, fkconstraint: Constraint, rel: RelationData, pkrel: RelationData, indexOid: Oid, parentConstr: Oid, numfks: number, pkattnum: Arr<number>, fkattnum: Arr<number>, pfeqoperators: Arr<Oid>, ppeqoperators: Arr<Oid>, ffeqoperators: Arr<Oid>, numfkdelsetcols: number, fkdelsetcols: Arr<number>, old_check_ok: boolean, lockmode: LOCKMODE, parentInsTrigger: Oid, parentUpdTrigger: Oid, with_period: boolean): void {
  const insertTriggerOid = [InvalidOid];
  const updateTriggerOid = [InvalidOid];
  if (rel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    throw ereport(21, $c, 11717, 'addFkRecurseReferencing')(errcode(151027844), errmsg("foreign key constraints are not supported on foreign tables"));
  }
  // Add check triggers if the constraint is ENFORCED, and if needed,
  // schedule them to be checked in Phase 3.
  //
  // If the relation is partitioned, drill down to do it to its partitions.
  if (fkconstraint.is_enforced) {
    createForeignKeyCheckTriggers(rel.rd_id, pkrel.rd_id, fkconstraint, parentConstr, indexOid, parentInsTrigger, parentUpdTrigger, insertTriggerOid, updateTriggerOid);
  }
  if (rel.rd_rel.relkind === RELKIND_RELATION) {
    // Tell Phase 3 to check that the constraint is satisfied by existing
    // rows. We can skip this during table creation, when constraint is
    // specified as NOT ENFORCED, or when requested explicitly by
    // specifying NOT VALID in an ADD FOREIGN KEY command, and when we're
    // recreating a constraint following a SET DATA TYPE operation that
    // did not impugn its validity.
    if (wqueue !== null && !old_check_ok && !fkconstraint.skip_validation && fkconstraint.is_enforced) {
      let newcon: NewConstraint = null;
      let tab: AlteredTableInfo = null;
      tab = ATGetQueueEntry(wqueue, rel);
      newcon = new NewConstraint();
      newcon.name = get_constraint_name(parentConstr);
      newcon.contype = CONSTR_FOREIGN;
      newcon.refrelid = pkrel.rd_id;
      newcon.refindid = indexOid;
      newcon.conid = parentConstr;
      newcon.conwithperiod = fkconstraint.fk_with_period;
      newcon.qual = fkconstraint as any as Node;
      tab.constraints = lappend(tab.constraints, newcon);
    }
  } else if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    const pd: PartitionDescData = RelationGetPartitionDesc(rel, true);
    let trigrel: RelationData = null;
    // Triggers of the foreign keys will be manipulated a bunch of times
    // in the loop below.  To avoid repeatedly opening/closing the trigger
    // catalog relation, we open it here and pass it to the subroutines
    // called below.
    trigrel = table_open(TriggerRelationId, RowExclusiveLock);
    // Recurse to take appropriate action on each partition; either we
    // find an existing constraint to reparent to ours, or we create a new
    // one.
    for (let i: number = 0; i < pd.nparts; i++) {
      const partition: RelationData = table_open(pd.oids[i], lockmode);
      let partFKs: List = null;
      let attmap: AttrMap = null;
      let attached: boolean = false;
      CheckAlterTableIsSafe(partition);
      attmap = build_attrmap_by_name(partition.rd_att, rel.rd_att, false);
      const mapped_fkattnum = new Int16Array(32);
      for (let j: number = 0; j < numfks; j++) {
        mapped_fkattnum[j] = attmap.attnums[fkattnum[j] - 1];
      }
      // Check whether an existing constraint can be repurposed
      partFKs = copyObjectImpl(RelationGetFKeyList(partition));
      attached = false;
      {
        let fk: ForeignKeyCacheInfo = null;
        let fk__outerloop: ForeignKeyCacheInfo = intPtr(1);
        for (; fk__outerloop; fk__outerloop = null) {
          for (let fk__state = { l: partFKs, i: 0 } as ForEachState; fk__state.l !== null && fk__state.i < fk__state.l.length && (fk = ListCell.at(fk__state.l.elements, fk__state.i).ptr_value, true); fk__state.i++) {
            if (tryAttachPartitionForeignKey(wqueue, fk, partition, parentConstr, numfks, mapped_fkattnum, pkattnum, pfeqoperators, insertTriggerOid[0], updateTriggerOid[0], trigrel)) {
              attached = true;
              break;
            }
          }
        }
      }
      if (attached) {
        table_close(partition, NoLock);
        continue;
      }
      let address = new ObjectAddress();
      // No luck finding a good constraint to reuse; create our own.
      assignAs(ObjectAddress, address, addFkConstraint(addFkReferencingSide, fkconstraint.conname, fkconstraint, partition, pkrel, indexOid, parentConstr, numfks, pkattnum, mapped_fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, true, with_period));
      // call ourselves to finalize the creation and we're done
      addFkRecurseReferencing(wqueue, fkconstraint, partition, pkrel, indexOid, address.objectId, numfks, pkattnum, mapped_fkattnum, pfeqoperators, ppeqoperators, ffeqoperators, numfkdelsetcols, fkdelsetcols, old_check_ok, lockmode, insertTriggerOid[0], updateTriggerOid[0], with_period);
      table_close(partition, NoLock);
    }
    table_close(trigrel, RowExclusiveLock);
  }
}

/**
 * CloneForeignKeyConstraints
 *   Clone foreign keys from a partitioned table to a newly acquired
 *   partition.
 *
 * partitionRel is a partition of parentRel, so we can be certain that it has
 * the same columns with the same datatypes.  The columns may be in different
 * order, though.
 *
 * wqueue must be passed to set up phase 3 constraint checking, unless the
 * referencing-side partition is known to be empty (such as in CREATE TABLE /
 * PARTITION OF).
 */
export function CloneForeignKeyConstraints(wqueue: Arr<List>, parentRel: RelationData, partitionRel: RelationData): void {
  // This only works for declarative partitioning
  // First, clone constraints where the parent is on the referencing side.
  CloneFkReferencing(wqueue, parentRel, partitionRel);
  // Clone constraints for which the parent is on the referenced side.
  CloneFkReferenced(parentRel, partitionRel);
}

/**
 * CloneFkReferenced
 *   Subroutine for CloneForeignKeyConstraints
 *
 * Find all the FKs that have the parent relation on the referenced side;
 * clone those constraints to the given partition.  This is to be called
 * when the partition is being created or attached.
 *
 * This recurses to partitions, if the relation being attached is partitioned.
 * Recursion is done by calling addFkRecurseReferenced.
 */
export function CloneFkReferenced(parentRel: RelationData, partitionRel: RelationData): void {
  let pg_constraint: RelationData = null;
  let attmap: AttrMap = null;
  let cell: ListCell = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let clone: List = null;
  let trigrel: RelationData = null;
  // Search for any constraints where this partition's parent is in the
  // referenced side.  However, we must not clone any constraint whose
  // parent constraint is also going to be cloned, to avoid duplicates.  So
  // do it in two steps: first construct the list of constraints to clone,
  // then go over that list cloning those whose parents are not in the list.
  // (We must not rely on the parent being seen first, since the catalog
  // scan could return children first.)
  pg_constraint = table_open(ConstraintRelationId, RowShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_constraint_confrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parentRel.rd_id));
  ScanKeyInit(key[1], Anum_pg_constraint_contype, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(CONSTRAINT_FOREIGN));
  // This is a seqscan, as we don't have a usable index ...
  scan = systable_beginscan(pg_constraint, InvalidOid, true, null, 2, firstOf(key));
  while ((tuple = systable_getnext(scan)) !== null) {
    const constrForm: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
    clone = lappend_oid(clone, constrForm.oid);
  }
  systable_endscan(scan);
  table_close(pg_constraint, RowShareLock);
  // Triggers of the foreign keys will be manipulated a bunch of times in
  // the loop below.  To avoid repeatedly opening/closing the trigger
  // catalog relation, we open it here and pass it to the subroutines called
  // below.
  trigrel = table_open(TriggerRelationId, RowExclusiveLock);
  attmap = build_attrmap_by_name(partitionRel.rd_att, parentRel.rd_att, false);
  for (let cell__state = { l: clone, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const constrOid: Oid = cell.oid_value;
    let constrForm: FormData_pg_constraint = null;
    let fkRel: RelationData = null;
    let indexOid: Oid = 0;
    let partIndexId: Oid = 0;
    const numfks = [0];
    const numfkdelsetcols = [0];
    let fkconstraint: Constraint = null;
    const deleteTriggerOid = [InvalidOid];
    const updateTriggerOid = [InvalidOid];
    tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(constrOid));
    if (tuple === null) {
      throw elog(21, $c, 11981, 'CloneFkReferenced')("cache lookup failed for constraint %u", constrOid);
    }
    constrForm = FormData_pg_constraint.of(GETSTRUCT(tuple));
    // As explained above: don't try to clone a constraint for which we're
    // going to clone the parent.
    if (list_member_oid(clone, constrForm.conparentid)) {
      ReleaseSysCache(tuple);
      continue;
    }
    // We need the same lock level that CreateTrigger will acquire
    fkRel = table_open(constrForm.conrelid, ShareRowExclusiveLock);
    indexOid = constrForm.conindid;
    const confdelsetcols = new Int16Array(32);
    const conffeqop = numbers(Uint32Array, 32);
    const conppeqop = numbers(Uint32Array, 32);
    const conpfeqop = numbers(Uint32Array, 32);
    const confkey = new Int16Array(32);
    const conkey = new Int16Array(32);
    DeconstructFkConstraintRow(tuple, numfks, conkey, confkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols, confdelsetcols);
    const mapped_confkey = new Int16Array(32);
    for (let i: number = 0; i < numfks[0]; i++) {
      mapped_confkey[i] = attmap.attnums[confkey[i] - 1];
    }
    fkconstraint = makeNode(Constraint, T_Constraint);
    fkconstraint.contype = CONSTRAINT_FOREIGN;
    fkconstraint.conname = constrForm.conname.data;
    fkconstraint.deferrable = constrForm.condeferrable;
    fkconstraint.initdeferred = constrForm.condeferred;
    fkconstraint.location = -1;
    fkconstraint.pktable = null;
    // ->fk_attrs determined below
    fkconstraint.pk_attrs = null;
    fkconstraint.fk_matchtype = constrForm.confmatchtype;
    fkconstraint.fk_upd_action = constrForm.confupdtype;
    fkconstraint.fk_del_action = constrForm.confdeltype;
    fkconstraint.fk_del_set_cols = null;
    fkconstraint.old_conpfeqop = null;
    fkconstraint.old_pktable_oid = InvalidOid;
    fkconstraint.is_enforced = constrForm.conenforced;
    fkconstraint.skip_validation = false;
    fkconstraint.initially_valid = constrForm.convalidated;
    // set up colnames that are used to generate the constraint name
    for (let i: number = 0; i < numfks[0]; i++) {
      let att: FormData_pg_attribute = null;
      att = TupleDescAttr(fkRel.rd_att, conkey[i] - 1);
      fkconstraint.fk_attrs = lappend(fkconstraint.fk_attrs, makeString(att.attname.data));
    }
    // Add the new foreign key constraint pointing to the new partition.
    // Because this new partition appears in the referenced side of the
    // constraint, we don't need to set up for Phase 3 check.
    partIndexId = index_get_partition(partitionRel, indexOid);
    if (partIndexId === 0) {
      throw elog(21, $c, 12048, 'CloneFkReferenced')("index for %u not found in partition %s", indexOid, partitionRel.rd_rel.relname.data);
    }
    // Get the "action" triggers belonging to the constraint to pass as
    // parent OIDs for similar triggers that will be created on the
    // partition in addFkRecurseReferenced().
    if (constrForm.conenforced) {
      GetForeignKeyActionTriggers(trigrel, constrOid, constrForm.confrelid, constrForm.conrelid, deleteTriggerOid, updateTriggerOid);
    }
    let address = new ObjectAddress();
    // Add this constraint ...
    assignAs(ObjectAddress, address, addFkConstraint(addFkReferencedSide, fkconstraint.conname, fkconstraint, fkRel, partitionRel, partIndexId, constrOid, numfks[0], mapped_confkey, conkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols[0], confdelsetcols, false, constrForm.conperiod));
    // ... and recurse
    addFkRecurseReferenced(fkconstraint, fkRel, partitionRel, partIndexId, address.objectId, numfks[0], mapped_confkey, conkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols[0], confdelsetcols, true, deleteTriggerOid[0], updateTriggerOid[0], constrForm.conperiod);
    table_close(fkRel, NoLock);
    ReleaseSysCache(tuple);
  }
  table_close(trigrel, RowExclusiveLock);
}

/**
 * CloneFkReferencing
 *   Subroutine for CloneForeignKeyConstraints
 *
 * For each FK constraint of the parent relation in the given list, find an
 * equivalent constraint in its partition relation that can be reparented;
 * if one cannot be found, create a new constraint in the partition as its
 * child.
 *
 * If wqueue is given, it is used to set up phase-3 verification for each
 * cloned constraint; omit it if such verification is not needed
 * (example: the partition is being created anew).
 */
export function CloneFkReferencing(wqueue: Arr<List>, parentRel: RelationData, partRel: RelationData): void {
  let attmap: AttrMap = null;
  let partFKs: List = null;
  let clone: List = null;
  let cell: ListCell = null;
  let trigrel: RelationData = null;
  // obtain a list of constraints that we need to clone
  for (let cell__state = { l: RelationGetFKeyList(parentRel), i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const fk: ForeignKeyCacheInfo = cell.ptr_value;
    // Refuse to attach a table as partition that this partitioned table
    // already has a foreign key to.  This isn't useful schema, which is
    // proven by the fact that there have been no user complaints that
    // it's already impossible to achieve this in the opposite direction,
    // i.e., creating a foreign key that references a partition.  This
    // restriction allows us to dodge some complexities around
    // pg_constraint and pg_trigger row creations that would be needed
    // during ATTACH/DETACH for this kind of relationship.
    if (fk.confrelid === partRel.rd_id) {
      throw ereport(21, $c, 12133, 'CloneFkReferencing')(errcode(1088), errmsg("cannot attach table \"%s\" as a partition because it is referenced by foreign key \"%s\"", partRel.rd_rel.relname.data, get_constraint_name(fk.conoid)));
    }
    clone = lappend_oid(clone, fk.conoid);
  }
  // Silently do nothing if there's nothing to do.  In particular, this
  // avoids throwing a spurious error for foreign tables.
  if (clone === null) {
    return;
  }
  if (partRel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
    throw ereport(21, $c, 12150, 'CloneFkReferencing')(errcode(151027844), errmsg("foreign key constraints are not supported on foreign tables"));
  }
  // Triggers of the foreign keys will be manipulated a bunch of times in
  // the loop below.  To avoid repeatedly opening/closing the trigger
  // catalog relation, we open it here and pass it to the subroutines called
  // below.
  trigrel = table_open(TriggerRelationId, RowExclusiveLock);
  // The constraint key may differ, if the columns in the partition are
  // different.  This map is used to convert them.
  attmap = build_attrmap_by_name(partRel.rd_att, parentRel.rd_att, false);
  partFKs = copyObjectImpl(RelationGetFKeyList(partRel));
  for (let cell__state = { l: clone, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const parentConstrOid: Oid = cell.oid_value;
    let constrForm: FormData_pg_constraint = null;
    let pkrel: RelationData = null;
    let tuple: HeapTupleData = null;
    const numfks = [0];
    const numfkdelsetcols = [0];
    let fkconstraint: Constraint = null;
    let attached: boolean = false;
    let indexOid: Oid = 0;
    let lc: ListCell = null;
    const insertTriggerOid = [InvalidOid];
    const updateTriggerOid = [InvalidOid];
    let with_period: boolean = false;
    tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(parentConstrOid));
    if (tuple === null) {
      throw elog(21, $c, 12198, 'CloneFkReferencing')("cache lookup failed for constraint %u", parentConstrOid);
    }
    constrForm = FormData_pg_constraint.of(GETSTRUCT(tuple));
    // Don't clone constraints whose parents are being cloned
    if (list_member_oid(clone, constrForm.conparentid)) {
      ReleaseSysCache(tuple);
      continue;
    }
    // Need to prevent concurrent deletions.  If pkrel is a partitioned
    // relation, that means to lock all partitions.
    pkrel = table_open(constrForm.confrelid, ShareRowExclusiveLock);
    if (pkrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      find_all_inheritors(pkrel.rd_id, ShareRowExclusiveLock, null);
    }
    const confdelsetcols = new Int16Array(32);
    const conffeqop = numbers(Uint32Array, 32);
    const conppeqop = numbers(Uint32Array, 32);
    const conpfeqop = numbers(Uint32Array, 32);
    const confkey = new Int16Array(32);
    const conkey = new Int16Array(32);
    DeconstructFkConstraintRow(tuple, numfks, conkey, confkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols, confdelsetcols);
    const mapped_conkey = new Int16Array(32);
    for (let i: number = 0; i < numfks[0]; i++) {
      mapped_conkey[i] = attmap.attnums[conkey[i] - 1];
    }
    // Get the "check" triggers belonging to the constraint, if it is
    // ENFORCED, to pass as parent OIDs for similar triggers that will be
    // created on the partition in addFkRecurseReferencing().  They are
    // also passed to tryAttachPartitionForeignKey() below to simply
    // assign as parents to the partition's existing "check" triggers,
    // that is, if the corresponding constraints is deemed attachable to
    // the parent constraint.
    if (constrForm.conenforced) {
      GetForeignKeyCheckTriggers(trigrel, constrForm.oid, constrForm.confrelid, constrForm.conrelid, insertTriggerOid, updateTriggerOid);
    }
    // Before creating a new constraint, see whether any existing FKs are
    // fit for the purpose.  If one is, attach the parent constraint to
    // it, and don't clone anything.  This way we avoid the expensive
    // verification step and don't end up with a duplicate FK, and we
    // don't need to recurse to partitions for this constraint.
    attached = false;
    for (let lc__state = { l: partFKs, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
      const fk: ForeignKeyCacheInfo = lc.ptr_value;
      if (tryAttachPartitionForeignKey(wqueue, fk, partRel, parentConstrOid, numfks[0], mapped_conkey, confkey, conpfeqop, insertTriggerOid[0], updateTriggerOid[0], trigrel)) {
        attached = true;
        table_close(pkrel, NoLock);
        break;
      }
    }
    if (attached) {
      ReleaseSysCache(tuple);
      continue;
    }
    // No dice.  Set up to create our own constraint
    fkconstraint = makeNode(Constraint, T_Constraint);
    fkconstraint.contype = CONSTRAINT_FOREIGN;
    // ->conname determined below
    fkconstraint.deferrable = constrForm.condeferrable;
    fkconstraint.initdeferred = constrForm.condeferred;
    fkconstraint.location = -1;
    fkconstraint.pktable = null;
    // ->fk_attrs determined below
    fkconstraint.pk_attrs = null;
    fkconstraint.fk_matchtype = constrForm.confmatchtype;
    fkconstraint.fk_upd_action = constrForm.confupdtype;
    fkconstraint.fk_del_action = constrForm.confdeltype;
    fkconstraint.fk_del_set_cols = null;
    fkconstraint.old_conpfeqop = null;
    fkconstraint.old_pktable_oid = InvalidOid;
    fkconstraint.is_enforced = constrForm.conenforced;
    fkconstraint.skip_validation = false;
    fkconstraint.initially_valid = constrForm.convalidated;
    for (let i: number = 0; i < numfks[0]; i++) {
      let att: FormData_pg_attribute = null;
      att = TupleDescAttr(partRel.rd_att, mapped_conkey[i] - 1);
      fkconstraint.fk_attrs = lappend(fkconstraint.fk_attrs, makeString(att.attname.data));
    }
    indexOid = constrForm.conindid;
    with_period = constrForm.conperiod;
    let address = new ObjectAddress();
    // Create the pg_constraint entry at this level
    assignAs(ObjectAddress, address, addFkConstraint(addFkReferencingSide, constrForm.conname.data, fkconstraint, partRel, pkrel, indexOid, parentConstrOid, numfks[0], confkey, mapped_conkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols[0], confdelsetcols, false, with_period));
    // Done with the cloned constraint's tuple
    ReleaseSysCache(tuple);
    // Create the check triggers, and recurse to partitions, if any
    addFkRecurseReferencing(wqueue, fkconstraint, partRel, pkrel, indexOid, address.objectId, numfks[0], confkey, mapped_conkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols[0], confdelsetcols, false, AccessExclusiveLock, insertTriggerOid[0], updateTriggerOid[0], with_period);
    // no old check exists
    table_close(pkrel, NoLock);
  }
  table_close(trigrel, RowExclusiveLock);
}

/**
 * When the parent of a partition receives [the referencing side of] a foreign
 * key, we must propagate that foreign key to the partition.  However, the
 * partition might already have an equivalent foreign key; this routine
 * compares the given ForeignKeyCacheInfo (in the partition) to the FK defined
 * by the other parameters.  If they are equivalent, create the link between
 * the two constraints and return true.
 *
 * If the given FK does not match the one defined by rest of the params,
 * return false.
 */
export function tryAttachPartitionForeignKey(wqueue: Arr<List>, fk: ForeignKeyCacheInfo, partition: RelationData, parentConstrOid: Oid, numfks: number, mapped_conkey: Arr<AttrNumber>, confkey: Arr<AttrNumber>, conpfeqop: Arr<Oid>, parentInsTrigger: Oid, parentUpdTrigger: Oid, trigrel: RelationData): boolean {
  let parentConstrTup: HeapTupleData = null;
  let parentConstr: FormData_pg_constraint = null;
  let partcontup: HeapTupleData = null;
  let partConstr: FormData_pg_constraint = null;
  parentConstrTup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(parentConstrOid));
  if (parentConstrTup === null) {
    throw elog(21, $c, 12376, 'tryAttachPartitionForeignKey')("cache lookup failed for constraint %u", parentConstrOid);
  }
  parentConstr = FormData_pg_constraint.of(GETSTRUCT(parentConstrTup));
  // Do some quick & easy initial checks.  If any of these fail, we cannot
  // use this constraint.
  if (fk.confrelid !== parentConstr.confrelid || fk.nkeys !== numfks) {
    ReleaseSysCache(parentConstrTup);
    return false;
  }
  for (let i: number = 0; i < numfks; i++) {
    if (fk.conkey[i] !== mapped_conkey[i] || fk.confkey[i] !== confkey[i] || fk.conpfeqop[i] !== conpfeqop[i]) {
      ReleaseSysCache(parentConstrTup);
      return false;
    }
  }
  // Looks good so far; perform more extensive checks.
  partcontup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(fk.conoid));
  if (partcontup === null) {
    throw elog(21, $c, 12402, 'tryAttachPartitionForeignKey')("cache lookup failed for constraint %u", fk.conoid);
  }
  partConstr = FormData_pg_constraint.of(GETSTRUCT(partcontup));
  // An error should be raised if the constraint enforceability is
  // different. Returning false without raising an error, as we do for other
  // attributes, could lead to a duplicate constraint with the same
  // enforceability as the parent. While this may be acceptable, it may not
  // be ideal. Therefore, it's better to raise an error and allow the user
  // to correct the enforceability before proceeding.
  if (partConstr.conenforced !== parentConstr.conenforced) {
    throw ereport(21, $c, 12414, 'tryAttachPartitionForeignKey')(errcode(117833860), errmsg("constraint \"%s\" enforceability conflicts with constraint \"%s\" on relation \"%s\"", parentConstr.conname.data, partConstr.conname.data, partition.rd_rel.relname.data));
  }
  if (partConstr.conparentid !== 0 || partConstr.condeferrable !== parentConstr.condeferrable || partConstr.condeferred !== parentConstr.condeferred || partConstr.confupdtype !== parentConstr.confupdtype || partConstr.confdeltype !== parentConstr.confdeltype || partConstr.confmatchtype !== parentConstr.confmatchtype) {
    ReleaseSysCache(parentConstrTup);
    ReleaseSysCache(partcontup);
    return false;
  }
  ReleaseSysCache(parentConstrTup);
  ReleaseSysCache(partcontup);
  // Looks good!  Attach this constraint.
  AttachPartitionForeignKey(wqueue, partition, fk.conoid, parentConstrOid, parentInsTrigger, parentUpdTrigger, trigrel);
  return true;
}

/**
 * AttachPartitionForeignKey
 *
 * The subroutine for tryAttachPartitionForeignKey performs the final tasks of
 * attaching the constraint, removing redundant triggers and entries from
 * pg_constraint, and setting the constraint's parent.
 */
export function AttachPartitionForeignKey(wqueue: Arr<List>, partition: RelationData, partConstrOid: Oid, parentConstrOid: Oid, parentInsTrigger: Oid, parentUpdTrigger: Oid, trigrel: RelationData): void {
  let parentConstrTup: HeapTupleData = null;
  let parentConstr: FormData_pg_constraint = null;
  let partcontup: HeapTupleData = null;
  let partConstr: FormData_pg_constraint = null;
  let queueValidation: boolean = false;
  let partConstrFrelid: Oid = 0;
  let partConstrRelid: Oid = 0;
  let parentConstrIsEnforced: boolean = false;
  // Fetch the parent constraint tuple
  parentConstrTup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(parentConstrOid));
  if (parentConstrTup === null) {
    throw elog(21, $c, 12473, 'AttachPartitionForeignKey')("cache lookup failed for constraint %u", parentConstrOid);
  }
  parentConstr = FormData_pg_constraint.of(GETSTRUCT(parentConstrTup));
  parentConstrIsEnforced = parentConstr.conenforced;
  // Fetch the child constraint tuple
  partcontup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(partConstrOid));
  if (partcontup === null) {
    throw elog(21, $c, 12481, 'AttachPartitionForeignKey')("cache lookup failed for constraint %u", partConstrOid);
  }
  partConstr = FormData_pg_constraint.of(GETSTRUCT(partcontup));
  partConstrFrelid = partConstr.confrelid;
  partConstrRelid = partConstr.conrelid;
  // If the referenced table is partitioned, then the partition we're
  // attaching now has extra pg_constraint rows and action triggers that are
  // no longer needed.  Remove those.
  if (get_rel_relkind(partConstrFrelid) === RELKIND_PARTITIONED_TABLE) {
    const pg_constraint: RelationData = table_open(ConstraintRelationId, RowShareLock);
    RemoveInheritedConstraint(pg_constraint, trigrel, partConstrOid, partConstrRelid);
    table_close(pg_constraint, RowShareLock);
  }
  // Will we need to validate this constraint?   A valid parent constraint
  // implies that all child constraints have been validated, so if this one
  // isn't, we must trigger phase 3 validation.
  queueValidation = parentConstr.convalidated && !partConstr.convalidated;
  ReleaseSysCache(partcontup);
  ReleaseSysCache(parentConstrTup);
  // The action triggers in the new partition become redundant -- the parent
  // table already has equivalent ones, and those will be able to reach the
  // partition.  Remove the ones in the partition.  We identify them because
  // they have our constraint OID, as well as being on the referenced rel.
  DropForeignKeyConstraintTriggers(trigrel, partConstrOid, partConstrFrelid, partConstrRelid);
  ConstraintSetParentConstraint(partConstrOid, parentConstrOid, partition.rd_id);
  // Like the constraint, attach partition's "check" triggers to the
  // corresponding parent triggers if the constraint is ENFORCED. NOT
  // ENFORCED constraints do not have these triggers.
  if (parentConstrIsEnforced) {
    const insertTriggerOid = [0];
    const updateTriggerOid = [0];
    GetForeignKeyCheckTriggers(trigrel, partConstrOid, partConstrFrelid, partConstrRelid, insertTriggerOid, updateTriggerOid);
    TriggerSetParentTrigger(trigrel, insertTriggerOid[0], parentInsTrigger, partition.rd_id);
    TriggerSetParentTrigger(trigrel, updateTriggerOid[0], parentUpdTrigger, partition.rd_id);
  }
  // We updated this pg_constraint row above to set its parent; validating
  // it will cause its convalidated flag to change, so we need CCI here.  In
  // addition, we need it unconditionally for the rare case where the parent
  // table has *two* identical constraints; when reaching this function for
  // the second one, we must have made our changes visible, otherwise we
  // would try to attach both to this one.
  CommandCounterIncrement();
  // If validation is needed, put it in the queue now.
  if (queueValidation) {
    let conrel: RelationData = null;
    let confrelid: Oid = 0;
    conrel = table_open(ConstraintRelationId, RowExclusiveLock);
    partcontup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(partConstrOid));
    if (partcontup === null) {
      throw elog(21, $c, 12564, 'AttachPartitionForeignKey')("cache lookup failed for constraint %u", partConstrOid);
    }
    confrelid = FormData_pg_constraint.of(GETSTRUCT(partcontup)).confrelid;
    // Use the same lock as for AT_ValidateConstraint
    QueueFKConstraintValidation(wqueue, conrel, partition, confrelid, partcontup, ShareUpdateExclusiveLock);
    ReleaseSysCache(partcontup);
    table_close(conrel, RowExclusiveLock);
  }
}

/**
 * RemoveInheritedConstraint
 *
 * Removes the constraint and its associated trigger from the specified
 * relation, which inherited the given constraint.
 */
export function RemoveInheritedConstraint(conrel: RelationData, trigrel: RelationData, conoid: Oid, conrelid: Oid): void {
  let objs: ObjectAddresses = null;
  let consttup: HeapTupleData = null;
  let scan: SysScanDescData = null;
  let trigtup: HeapTupleData = null;
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conrelid));
  scan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 1, key);
  objs = new_object_addresses();
  while ((consttup = systable_getnext(scan)) !== null) {
    const conform: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(consttup));
    if (conform.conparentid !== conoid) {
      continue;
    } else {
      let scan2: SysScanDescData = null;
      let n: number = 0;
      const addr = new ObjectAddress();
      addr.classId = 2606;
      addr.objectId = conform.oid;
      addr.objectSubId = 0;
      add_exact_object_address(addr, objs);
      // First we must delete the dependency record that binds the
      // constraint records together.
      n = deleteDependencyRecordsForSpecific(ConstraintRelationId, conform.oid, DEPENDENCY_INTERNAL, ConstraintRelationId, conoid) | 0; // actually only one is expected
      const key2 = new ScanKeyData();
      // Now search for the triggers for this constraint and set them up
      // for deletion too
      ScanKeyInit(key2, Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conform.oid));
      scan2 = systable_beginscan(trigrel, TriggerConstraintIndexId, true, null, 1, key2);
      while ((trigtup = systable_getnext(scan2)) !== null) {
        addr.classId = 2620;
        addr.objectId = FormData_pg_trigger.of(GETSTRUCT(trigtup)).oid;
        addr.objectSubId = 0;
        add_exact_object_address(addr, objs);
      }
      systable_endscan(scan2);
    }
  }
  // make the dependency deletions visible
  CommandCounterIncrement();
  performMultipleDeletions(objs, DROP_RESTRICT, PERFORM_DELETION_INTERNAL);
  systable_endscan(scan);
}

/**
 * DropForeignKeyConstraintTriggers
 *
 * The subroutine for tryAttachPartitionForeignKey handles the deletion of
 * action triggers for the foreign key constraint.
 *
 * If valid confrelid and conrelid values are not provided, the respective
 * trigger check will be skipped, and the trigger will be considered for
 * removal.
 */
export function DropForeignKeyConstraintTriggers(trigrel: RelationData, conoid: Oid, confrelid: Oid, conrelid: Oid): void {
  let scan: SysScanDescData = null;
  let trigtup: HeapTupleData = null;
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
  scan = systable_beginscan(trigrel, TriggerConstraintIndexId, true, null, 1, key);
  while ((trigtup = systable_getnext(scan)) !== null) {
    const trgform: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(trigtup));
    // Invalid if trigger is not for a referential integrity constraint
    if (trgform.tgconstrrelid === 0) {
      continue;
    }
    if (conrelid !== 0 && trgform.tgconstrrelid !== conrelid) {
      continue;
    }
    if (confrelid !== 0 && trgform.tgrelid !== confrelid) {
      continue;
    }
    // We should be dropping trigger related to foreign key constraint
    // The constraint is originally set up to contain this trigger as an
    // implementation object, so there's a dependency record that links
    // the two; however, since the trigger is no longer needed, we remove
    // the dependency link in order to be able to drop the trigger while
    // keeping the constraint intact.
    deleteDependencyRecordsFor(TriggerRelationId, trgform.oid, false);
    // make dependency deletion visible to performDeletion
    CommandCounterIncrement();
    const trigger = new ObjectAddress();
    trigger.classId = 2620;
    trigger.objectId = trgform.oid;
    trigger.objectSubId = 0;
    performDeletion(trigger, DROP_RESTRICT, 0);
    // make trigger drop visible, in case the loop iterates
    CommandCounterIncrement();
  }
  systable_endscan(scan);
}

/**
 * GetForeignKeyActionTriggers
 *     Returns delete and update "action" triggers of the given relation
 *     belonging to the given constraint
 */
export function GetForeignKeyActionTriggers(trigrel: RelationData, conoid: Oid, confrelid: Oid, conrelid: Oid, deleteTriggerOid: Arr<Oid>, updateTriggerOid: Arr<Oid>): void {
  let scan: SysScanDescData = null;
  let trigtup: HeapTupleData = null;
  deleteTriggerOid[0] = updateTriggerOid[0] = InvalidOid;
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
  scan = systable_beginscan(trigrel, TriggerConstraintIndexId, true, null, 1, key);
  while ((trigtup = systable_getnext(scan)) !== null) {
    const trgform: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(trigtup));
    if (trgform.tgconstrrelid !== conrelid) {
      continue;
    }
    if (trgform.tgrelid !== confrelid) {
      continue;
    }
    // Only ever look at "action" triggers on the PK side.
    if (RI_FKey_trigger_type(trgform.tgfoid) !== RI_TRIGGER_PK) {
      continue;
    }
    if (trgform.tgtype & 8) {
      deleteTriggerOid[0] = trgform.oid;
    } else if (trgform.tgtype & 16) {
      updateTriggerOid[0] = trgform.oid;
    }
    // In an assert-enabled build, continue looking to find duplicates
    if (deleteTriggerOid[0] !== 0 && updateTriggerOid[0] !== 0) {
      break;
    }
  }
  if (deleteTriggerOid[0] === 0) {
    throw elog(21, $c, 12779, 'GetForeignKeyActionTriggers')("could not find ON DELETE action trigger of foreign key constraint %u", conoid);
  }
  if (updateTriggerOid[0] === 0) {
    throw elog(21, $c, 12782, 'GetForeignKeyActionTriggers')("could not find ON UPDATE action trigger of foreign key constraint %u", conoid);
  }
  systable_endscan(scan);
}

/**
 * GetForeignKeyCheckTriggers
 *     Returns insert and update "check" triggers of the given relation
 *     belonging to the given constraint
 */
export function GetForeignKeyCheckTriggers(trigrel: RelationData, conoid: Oid, confrelid: Oid, conrelid: Oid, insertTriggerOid: Arr<Oid>, updateTriggerOid: Arr<Oid>): void {
  let scan: SysScanDescData = null;
  let trigtup: HeapTupleData = null;
  insertTriggerOid[0] = updateTriggerOid[0] = InvalidOid;
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
  scan = systable_beginscan(trigrel, TriggerConstraintIndexId, true, null, 1, key);
  while ((trigtup = systable_getnext(scan)) !== null) {
    const trgform: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(trigtup));
    if (trgform.tgconstrrelid !== confrelid) {
      continue;
    }
    if (trgform.tgrelid !== conrelid) {
      continue;
    }
    // Only ever look at "check" triggers on the FK side.
    if (RI_FKey_trigger_type(trgform.tgfoid) !== RI_TRIGGER_FK) {
      continue;
    }
    if (trgform.tgtype & 4) {
      insertTriggerOid[0] = trgform.oid;
    } else if (trgform.tgtype & 16) {
      updateTriggerOid[0] = trgform.oid;
    }
    // In an assert-enabled build, continue looking to find duplicates.
    if (insertTriggerOid[0] !== 0 && updateTriggerOid[0] !== 0) {
      break;
    }
  }
  if (insertTriggerOid[0] === 0) {
    throw elog(21, $c, 12840, 'GetForeignKeyCheckTriggers')("could not find ON INSERT check triggers of foreign key constraint %u", conoid);
  }
  if (updateTriggerOid[0] === 0) {
    throw elog(21, $c, 12843, 'GetForeignKeyCheckTriggers')("could not find ON UPDATE check triggers of foreign key constraint %u", conoid);
  }
  systable_endscan(scan);
}

/**
 * ALTER TABLE ALTER CONSTRAINT
 *
 * Update the attributes of a constraint.
 *
 * Currently works for Foreign Key, Check, and not null constraints.
 *
 * If the constraint is modified, returns its address; otherwise, return
 * InvalidObjectAddress.
 */
export function ATExecAlterConstraint(wqueue: Arr<List>, rel: RelationData, cmdcon: ATAlterConstraint, recurse: boolean, lockmode: LOCKMODE): ObjectAddress {
  let conrel: RelationData = null;
  let tgrel: RelationData = null;
  let scan: SysScanDescData = null;
  let contuple: HeapTupleData = null;
  let currcon: FormData_pg_constraint = null;
  // Disallow altering ONLY a partitioned table, as it would make no sense.
  // This is okay for legacy inheritance.
  if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE && !recurse) {
    throw ereport(21, $c, 12876, 'ATExecAlterConstraint')(errcode(101056644), errmsg("constraint must be altered in child tables too"), errhint("Do not specify the ONLY keyword."));
  }
  conrel = table_open(ConstraintRelationId, RowExclusiveLock);
  tgrel = table_open(TriggerRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 3);
  // Find and check the target constraint
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(cmdcon.conname));
  scan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((contuple = systable_getnext(scan)) === null) {
    throw ereport(21, $c, 12905, 'ATExecAlterConstraint')(errcode(67137668), errmsg("constraint \"%s\" of relation \"%s\" does not exist", cmdcon.conname, rel.rd_rel.relname.data));
  }
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  if (cmdcon.alterDeferrability && currcon.contype !== CONSTRAINT_FOREIGN) {
    throw ereport(21, $c, 12912, 'ATExecAlterConstraint')(errcode(151027844), errmsg("constraint \"%s\" of relation \"%s\" is not a foreign key constraint", cmdcon.conname, rel.rd_rel.relname.data));
  }
  if (cmdcon.alterEnforceability && (currcon.contype !== CONSTRAINT_FOREIGN && currcon.contype !== CONSTRAINT_CHECK)) {
    throw ereport(21, $c, 12918, 'ATExecAlterConstraint')(errcode(151027844), errmsg("cannot alter enforceability of constraint \"%s\" of relation \"%s\"", cmdcon.conname, rel.rd_rel.relname.data), errhint("Only foreign key and check constraints can change enforceability."));
  }
  if (cmdcon.alterInheritability && currcon.contype !== CONSTRAINT_NOTNULL) {
    throw ereport(21, $c, 12925, 'ATExecAlterConstraint')(errcode(151027844), errmsg("constraint \"%s\" of relation \"%s\" is not a not-null constraint", cmdcon.conname, rel.rd_rel.relname.data));
  }
  if (cmdcon.alterInheritability && cmdcon.noinherit && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 12931, 'ATExecAlterConstraint')(errcode(1088), errmsg("not-null constraint \"%s\" on partitioned table \"%s\" cannot be NO INHERIT", cmdcon.conname, rel.rd_rel.relname.data));
  }
  // Refuse to modify inheritability of inherited constraints
  if (cmdcon.alterInheritability && cmdcon.noinherit && currcon.coninhcount > 0) {
    throw ereport(21, $c, 12939, 'ATExecAlterConstraint')(errcode(325), errmsg("cannot alter inherited constraint \"%s\" on relation \"%s\"", currcon.conname.data, rel.rd_rel.relname.data));
  }
  // If it's not the topmost constraint, raise an error.
  //
  // Altering a non-topmost constraint leaves some triggers untouched, since
  // they are not directly connected to this constraint; also, pg_dump would
  // ignore the deferrability status of the individual constraint, since it
  // only dumps topmost constraints.  Avoid these problems by refusing this
  // operation and telling the user to alter the parent constraint instead.
  if (currcon.conparentid !== 0) {
    let tp: HeapTupleData = null;
    let parent: Oid = currcon.conparentid;
    let ancestorname: Ptr = null;
    let ancestortable: Ptr = null;
    // Loop to find the topmost constraint
    while ((tp = SearchSysCache1(CONSTROID, ObjectIdGetDatum(parent))) !== null) {
      const contup: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tp));
      // If no parent, this is the constraint we want
      if (contup.conparentid === 0) {
        ancestorname = pstrdup(contup.conname.data);
        ancestortable = get_rel_name(contup.conrelid);
        ReleaseSysCache(tp);
        break;
      }
      parent = contup.conparentid;
      ReleaseSysCache(tp);
    }
    throw ereport(21, $c, 12979, 'ATExecAlterConstraint')(errcode(325), errmsg("cannot alter constraint \"%s\" on relation \"%s\"", cmdcon.conname, rel.rd_rel.relname.data), ancestorname !== null && ancestortable !== null ? errdetail("Constraint \"%s\" is derived from constraint \"%s\" of relation \"%s\".", cmdcon.conname, ancestorname, ancestortable) : 0, errhint("You may alter the constraint it derives from instead."));
  }
  let address = new ObjectAddress();
  assignAs(ObjectAddress, address, InvalidObjectAddress);
  // Do the actual catalog work, and recurse if necessary.
  if (ATExecAlterConstraintInternal(wqueue, cmdcon, conrel, tgrel, rel, contuple, recurse, lockmode)) {
    address.classId = 2606;
    address.objectId = currcon.oid;
    address.objectSubId = 0;
  }
  systable_endscan(scan);
  table_close(tgrel, RowExclusiveLock);
  table_close(conrel, RowExclusiveLock);
  return address;
}

/**
 * A subroutine of ATExecAlterConstraint that calls the respective routines for
 * altering constraint's enforceability, deferrability or inheritability.
 */
export function ATExecAlterConstraintInternal(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, tgrel: RelationData, rel: RelationData, contuple: HeapTupleData, recurse: boolean, lockmode: LOCKMODE): boolean {
  let currcon: FormData_pg_constraint = null;
  let changed: boolean = false;
  const otherrelids = [null] as Arr<List>;
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  // Do the catalog work for the enforceability or deferrability change,
  // recurse if necessary.
  //
  // Note that even if deferrability is requested to be altered along with
  // enforceability, we don't need to explicitly update multiple entries in
  // pg_trigger related to deferrability.
  //
  // Modifying foreign key enforceability involves either creating or
  // dropping the trigger, during which the deferrability setting will be
  // adjusted automatically.
  if (cmdcon.alterEnforceability) {
    if (currcon.contype === CONSTRAINT_FOREIGN) {
      changed = ATExecAlterFKConstrEnforceability(wqueue, cmdcon, conrel, tgrel, currcon.conrelid, currcon.confrelid, contuple, lockmode, InvalidOid, InvalidOid, InvalidOid, InvalidOid);
    } else if (currcon.contype === CONSTRAINT_CHECK) {
      changed = ATExecAlterCheckConstrEnforceability(wqueue, cmdcon, conrel, contuple, recurse, false, null, lockmode);
    }
  } else if (cmdcon.alterDeferrability && ATExecAlterConstrDeferrability(wqueue, cmdcon, conrel, tgrel, rel, contuple, recurse, otherrelids, lockmode)) {
    // AlterConstrUpdateConstraintEntry already invalidated relcache for
    // the relations having the constraint itself; here we also invalidate
    // for relations that have any triggers that are part of the
    // constraint.
    {
      let relid: Oid = 0;
      let relid__outerloop: Oid = 1;
      for (; relid__outerloop; relid__outerloop = 0) {
        for (let relid__state = { l: otherrelids[0], i: 0 } as ForEachState; relid__state.l !== null && relid__state.i < relid__state.l.length && (relid = ListCell.at(relid__state.l.elements, relid__state.i).oid_value, true); relid__state.i++) {
          CacheInvalidateRelcacheByRelid(relid);
        }
      }
    }
    changed = true;
  }
  // Do the catalog work for the inheritability change.
  if (cmdcon.alterInheritability && ATExecAlterConstrInheritability(wqueue, cmdcon, conrel, rel, contuple, lockmode)) {
    changed = true;
  }
  return changed;
}

/**
 * Returns true if the foreign key constraint's enforceability is altered.
 *
 * Depending on whether the constraint is being set to ENFORCED or NOT
 * ENFORCED, it creates or drops the trigger accordingly.
 *
 * Note that we must recurse even when trying to change a constraint to not
 * enforced if it is already not enforced, in case descendant constraints
 * might be enforced and need to be changed to not enforced. Conversely, we
 * should do nothing if a constraint is being set to enforced and is already
 * enforced, as descendant constraints cannot be different in that case.
 */
export function ATExecAlterFKConstrEnforceability(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, tgrel: RelationData, fkrelid: Oid, pkrelid: Oid, contuple: HeapTupleData, lockmode: LOCKMODE, ReferencedParentDelTrigger: Oid, ReferencedParentUpdTrigger: Oid, ReferencingParentInsTrigger: Oid, ReferencingParentUpdTrigger: Oid): boolean {
  let currcon: FormData_pg_constraint = null;
  let conoid: Oid = 0;
  let rel: RelationData = null;
  let changed: boolean = false;
  // Since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  conoid = currcon.oid;
  // Should be foreign key constraint
  rel = table_open(currcon.conrelid, lockmode);
  if (currcon.conenforced !== cmdcon.is_enforced) {
    AlterConstrUpdateConstraintEntry(cmdcon, conrel, contuple);
    changed = true;
  }
  // Drop triggers
  if (!cmdcon.is_enforced) {
    // When setting a constraint to NOT ENFORCED, the constraint triggers
    // need to be dropped. Therefore, we must process the child relations
    // first, followed by the parent, to account for dependencies.
    if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE || get_rel_relkind(currcon.confrelid) === RELKIND_PARTITIONED_TABLE) {
      AlterFKConstrEnforceabilityRecurse(wqueue, cmdcon, conrel, tgrel, fkrelid, pkrelid, contuple, lockmode, InvalidOid, InvalidOid, InvalidOid, InvalidOid);
    }
    // Drop all the triggers
    DropForeignKeyConstraintTriggers(tgrel, conoid, InvalidOid, InvalidOid);
  } else if (changed) {
    // Create triggers
    const ReferencedDelTriggerOid = [InvalidOid];
    const ReferencedUpdTriggerOid = [InvalidOid];
    const ReferencingInsTriggerOid = [InvalidOid];
    const ReferencingUpdTriggerOid = [InvalidOid];
    // Prepare the minimal information required for trigger creation.
    const fkconstraint: Constraint = makeNode(Constraint, T_Constraint);
    fkconstraint.conname = pstrdup(currcon.conname.data);
    fkconstraint.fk_matchtype = currcon.confmatchtype;
    fkconstraint.fk_upd_action = currcon.confupdtype;
    fkconstraint.fk_del_action = currcon.confdeltype;
    fkconstraint.deferrable = currcon.condeferrable;
    fkconstraint.initdeferred = currcon.condeferred;
    // Create referenced triggers
    if (currcon.conrelid === fkrelid) {
      createForeignKeyActionTriggers(currcon.conrelid, currcon.confrelid, fkconstraint, conoid, currcon.conindid, ReferencedParentDelTrigger, ReferencedParentUpdTrigger, ReferencedDelTriggerOid, ReferencedUpdTriggerOid);
    }
    // Create referencing triggers
    if (currcon.confrelid === pkrelid) {
      createForeignKeyCheckTriggers(currcon.conrelid, pkrelid, fkconstraint, conoid, currcon.conindid, ReferencingParentInsTrigger, ReferencingParentUpdTrigger, ReferencingInsTriggerOid, ReferencingUpdTriggerOid);
    }
    // Tell Phase 3 to check that the constraint is satisfied by existing
    // rows.  Only applies to leaf partitions, and (for constraints that
    // reference a partitioned table) only if this is not one of the
    // pg_constraint rows that exist solely to support action triggers.
    if (rel.rd_rel.relkind === RELKIND_RELATION && currcon.confrelid === pkrelid) {
      let tab: AlteredTableInfo = null;
      let newcon: NewConstraint = null;
      newcon = new NewConstraint();
      newcon.name = fkconstraint.conname;
      newcon.contype = CONSTR_FOREIGN;
      newcon.refrelid = currcon.confrelid;
      newcon.refindid = currcon.conindid;
      newcon.conid = currcon.oid;
      newcon.qual = fkconstraint as any as Node;
      // Find or create work queue entry for this table
      tab = ATGetQueueEntry(wqueue, rel);
      tab.constraints = lappend(tab.constraints, newcon);
    }
    // If the table at either end of the constraint is partitioned, we
    // need to recurse and create triggers for each constraint that is a
    // child of this one.
    if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE || get_rel_relkind(currcon.confrelid) === RELKIND_PARTITIONED_TABLE) {
      AlterFKConstrEnforceabilityRecurse(wqueue, cmdcon, conrel, tgrel, fkrelid, pkrelid, contuple, lockmode, ReferencedDelTriggerOid[0], ReferencedUpdTriggerOid[0], ReferencingInsTriggerOid[0], ReferencingUpdTriggerOid[0]);
    }
  }
  table_close(rel, NoLock);
  return changed;
}

/** Returns true if the CHECK constraint's enforceability is altered. */
export function ATExecAlterCheckConstrEnforceability(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, contuple: HeapTupleData, recurse: boolean, recursing: boolean, changing_conids: List, lockmode: LOCKMODE): boolean {
  let currcon: FormData_pg_constraint = null;
  let rel: RelationData = null;
  let changed: boolean = false;
  let children: List = null;
  let target_enforced: boolean = cmdcon.is_enforced;
  const enforced_parentoid = [InvalidOid];
  // Since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  // Parent relation already locked by caller, children will be locked by
  // find_all_inheritors. So NoLock is fine here.
  rel = table_open(currcon.conrelid, NoLock);
  // When setting a constraint to NOT ENFORCED, check whether any matching
  // parent constraint remains ENFORCED and is not part of this ALTER.
  //
  // For a direct ALTER of an inherited constraint, reject the command,
  // because the child cannot be weakened while its parent remains enforced.
  //
  // During recursion, another parent outside this ALTER may still enforce
  // the same constraint in a regular inheritance hierarchy. In that case,
  // keep the child constraint ENFORCED so that its merged enforceability
  // still reflects the remaining enforced parent. Partitions do not need
  // this recursive parent check because a partition can have only one
  // direct parent.
  if (!cmdcon.is_enforced && (!recursing || !rel.rd_rel.relispartition) && ATCheckCheckConstrHasEnforcedParent(conrel, rel, contuple, changing_conids, enforced_parentoid)) {
    if (!recursing) {
      throw ereport(21, $c, 13280, 'ATExecAlterCheckConstrEnforceability')(errcode(117833860), errmsg("cannot mark inherited constraint \"%s\" as %s", currcon.conname.data, "NOT ENFORCED"), errdetail("The matching constraint on parent table \"%s\" is %s.", get_rel_name(enforced_parentoid[0]), "ENFORCED"));
    }
    target_enforced = true;
  }
  // The constraint is about to be marked validated, so a descendant that is
  // enforced but not yet valid conflicts with it, as in ALTER TABLE ...
  // INHERIT.
  if (recursing && cmdcon.is_enforced && currcon.conenforced && !currcon.convalidated) {
    throw ereport(21, $c, 13298, 'ATExecAlterCheckConstrEnforceability')(errcode(117833860), errmsg("constraint \"%s\" conflicts with NOT VALID constraint on child table \"%s\"", currcon.conname.data, rel.rd_rel.relname.data), errhint("You may need to use %s on table \"%s\" first.", "ALTER TABLE ... VALIDATE CONSTRAINT", rel.rd_rel.relname.data));
  }
  // Update to the merged enforceability if needed. This may differ from the
  // requested enforceability when another matching parent constraint
  // remains enforced.
  if (currcon.conenforced !== target_enforced) {
    const updatecon = cmdcon.$clone();
    updatecon.is_enforced = target_enforced;
    AlterConstrUpdateConstraintEntry(updatecon, conrel, contuple);
    changed = true;
  }
  // Note that we must recurse even when trying to change a check constraint
  // to not enforced if it is already not enforced, in case descendant
  // constraints might be enforced and need to be changed to not enforced,
  // unless they still inherit an enforced constraint from another parent.
  // Conversely, we should do nothing if a constraint is being set to
  // enforced and is already enforced, as descendant constraints cannot be
  // different in that case.
  if (!cmdcon.is_enforced || changed) {
    // If we're recursing, the parent has already done this, so skip it.
    // Also, if the constraint is a NO INHERIT constraint, we shouldn't
    // try to look for it in the children.
    if (!recursing && !currcon.connoinherit) {
      children = find_all_inheritors(rel.rd_id, lockmode, null);
      // When setting NOT ENFORCED, build the set of equivalent CHECK
      // constraints that this command will attempt to change before
      // visiting descendants. The root itself has already been checked
      // above.
      if (!cmdcon.is_enforced) {
        changing_conids = list_make1_impl(T_OidList, list_make_oid_cell(currcon.oid));
      }
      {
        let childoid: Oid = 0;
        let childoid__outerloop: Oid = 1;
        for (; childoid__outerloop; childoid__outerloop = 0) {
          for (let childoid__state = { l: children, i: 0 } as ForEachState; childoid__state.l !== null && childoid__state.i < childoid__state.l.length && (childoid = ListCell.at(childoid__state.l.elements, childoid__state.i).oid_value, true); childoid__state.i++) {
            if (childoid === rel.rd_id) {
              continue;
            }
            // If we are told not to recurse, there had better not be any
            // child tables, because we can't change constraint
            // enforceability on the parent unless we have changed
            // enforceability for all child.
            if (!recurse) {
              throw ereport(21, $c, 13364, 'ATExecAlterCheckConstrEnforceability')(errcode(101056644), errmsg("constraint must be altered on child tables too"), errhint("Do not specify the ONLY keyword."));
            }
            // It is sufficient to look up the constraint by name here.
            // Supported DDL ensures that inheritable CHECK constraints
            // with the same name have equivalent definitions when they
            // are propagated to children or when inheritance is
            // established.  All descendants returned by
            // find_all_inheritors must have this constraint: inherited
            // CHECK constraints propagate to all children at
            // inheritance-link creation time and cannot be dropped
            // independently on child tables.
            if (!cmdcon.is_enforced) {
              changing_conids = list_append_unique_oid(changing_conids, get_relation_constraint_oid(childoid, cmdcon.conname, false));
            }
          }
        }
      }
    }
    {
      let childoid: Oid = 0;
      let childoid__outerloop: Oid = 1;
      for (; childoid__outerloop; childoid__outerloop = 0) {
        for (let childoid__state = { l: children, i: 0 } as ForEachState; childoid__state.l !== null && childoid__state.i < childoid__state.l.length && (childoid = ListCell.at(childoid__state.l.elements, childoid__state.i).oid_value, true); childoid__state.i++) {
          if (childoid === rel.rd_id) {
            continue;
          }
          AlterCheckConstrEnforceabilityRecurse(wqueue, cmdcon, conrel, childoid, false, true, changing_conids, lockmode);
        }
      }
    }
  }
  // Tell Phase 3 to check that the constraint is satisfied by existing
  // rows. We only need do this when altering the constraint from NOT
  // ENFORCED to ENFORCED.
  if (rel.rd_rel.relkind === RELKIND_RELATION && !currcon.conenforced && target_enforced) {
    let tab: AlteredTableInfo = null;
    let newcon: NewConstraint = null;
    let val: Datum = 0;
    let conbin: Ptr = null;
    newcon = new NewConstraint();
    newcon.name = pstrdup(currcon.conname.data);
    newcon.contype = CONSTR_CHECK;
    val = SysCacheGetAttrNotNull(CONSTROID, contuple, Anum_pg_constraint_conbin);
    conbin = text_to_cstring(DatumGetPointer(val));
    newcon.qual = expand_generated_columns_in_expr(stringToNode(conbin), rel, 1);
    // Find or create work queue entry for this table
    tab = ATGetQueueEntry(wqueue, rel);
    tab.constraints = lappend(tab.constraints, newcon);
  }
  table_close(rel, NoLock);
  return changed;
}

/**
 * Invokes ATExecAlterCheckConstrEnforceability for each CHECK constraint that
 * is a child of the specified constraint.
 *
 * We rely on the parent and child tables having identical CHECK constraint
 * names to retrieve the child's pg_constraint tuple.
 *
 * The arguments to this function have the same meaning as the arguments to
 * ATExecAlterCheckConstrEnforceability.
 */
export function AlterCheckConstrEnforceabilityRecurse(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, conrelid: Oid, recurse: boolean, recursing: boolean, changing_conids: List, lockmode: LOCKMODE): void {
  let pscan: SysScanDescData = null;
  let childtup: HeapTupleData = null;
  const skey = allocArray(ScanKeyData, 3);
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conrelid));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(cmdcon.conname));
  pscan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  if ((childtup = systable_getnext(pscan)) === null) {
    throw ereport(21, $c, 13472, 'AlterCheckConstrEnforceabilityRecurse')(errcode(67137668), errmsg("constraint \"%s\" of relation \"%s\" does not exist", cmdcon.conname, get_rel_name(conrelid)));
  }
  ATExecAlterCheckConstrEnforceability(wqueue, cmdcon, conrel, childtup, recurse, recursing, changing_conids, lockmode);
  systable_endscan(pscan);
}

/**
 * When setting an inherited CHECK constraint to NOT ENFORCED, look for a
 * matching parent constraint that remains ENFORCED and is not part of the same
 * ALTER.
 */
export function ATCheckCheckConstrHasEnforcedParent(conrel: RelationData, rel: RelationData, contuple: HeapTupleData, changing_conids: List, enforced_parentoid: Arr<Oid>): boolean {
  let currcon: FormData_pg_constraint = null;
  let inhrel: RelationData = null;
  let scan: SysScanDescData = null;
  let inheritsTuple: HeapTupleData = null;
  // Since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  if (currcon.coninhcount <= 0) {
    return false;
  }
  inhrel = table_open(InheritsRelationId, AccessShareLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  scan = systable_beginscan(inhrel, InheritsRelidSeqnoIndexId, true, null, 1, skey);
  while ((inheritsTuple = systable_getnext(scan)) !== null) {
    let parentoid: Oid = 0;
    let parentrel: RelationData = null;
    let pscan: SysScanDescData = null;
    let parenttup: HeapTupleData = null;
    parentoid = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple)).inhparent;
    const pkey = allocArray(ScanKeyData, 3);
    ScanKeyInit(pkey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parentoid));
    ScanKeyInit(pkey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
    ScanKeyInit(pkey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, NameGetDatum(currcon.conname));
    pscan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(pkey));
    // ConstraintRelidTypidNameIndexId is unique on (conrelid, contypid,
    // conname), so this loop body executes at most once per parent.
    while ((parenttup = systable_getnext(pscan)) !== null) {
      let parentcon: FormData_pg_constraint = null;
      parentcon = FormData_pg_constraint.of(GETSTRUCT(parenttup));
      if (parentcon.contype !== CONSTRAINT_CHECK || parentcon.connoinherit || !parentcon.conenforced) {
        continue;
      }
      if (!constraints_equivalent(parenttup, contuple, conrel.rd_att)) {
        throw elog(21, $c, 13562, 'ATCheckCheckConstrHasEnforcedParent')("child table \"%s\" has different definition for check constraint \"%s\"", rel.rd_rel.relname.data, parentcon.conname.data);
      }
      // A parent listed in changing_conids is being changed by the same
      // ALTER, but it may not have been updated yet.  For regular
      // inheritance, recurse upward to check whether an equivalent
      // enforced parent outside the ALTER will make it remain enforced.
      // Partitions cannot have multiple parents, so they do not need
      // this check.
      if (!rel.rd_rel.relispartition && list_member_oid(changing_conids, parentcon.oid)) {
        const parent_enforced_parentoid = [InvalidOid];
        if (parentrel === null) {
          parentrel = table_open(parentoid, NoLock);
        }
        if (!ATCheckCheckConstrHasEnforcedParent(conrel, parentrel, parenttup, changing_conids, parent_enforced_parentoid)) {
          continue;
        }
      }
      enforced_parentoid[0] = parentoid;
      if (parentrel !== null) {
        table_close(parentrel, NoLock);
      }
      systable_endscan(pscan);
      systable_endscan(scan);
      table_close(inhrel, AccessShareLock);
      return true;
    }
    if (parentrel !== null) {
      table_close(parentrel, NoLock);
    }
    systable_endscan(pscan);
  }
  systable_endscan(scan);
  table_close(inhrel, AccessShareLock);
  return false;
}

/**
 * Returns true if the constraint's deferrability is altered.
 *
 * *otherrelids is appended OIDs of relations containing affected triggers.
 *
 * Note that we must recurse even when the values are correct, in case
 * indirect descendants have had their constraints altered locally.
 * (This could be avoided if we forbade altering constraints in partitions
 * but existing releases don't do that.)
 */
export function ATExecAlterConstrDeferrability(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, tgrel: RelationData, rel: RelationData, contuple: HeapTupleData, recurse: boolean, otherrelids: Arr<List>, lockmode: LOCKMODE): boolean {
  let currcon: FormData_pg_constraint = null;
  let refrelid: Oid = 0;
  let changed: boolean = false;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  refrelid = currcon.confrelid;
  // Should be foreign key constraint
  // If called to modify a constraint that's already in the desired state,
  // silently do nothing.
  if (currcon.condeferrable !== cmdcon.deferrable || currcon.condeferred !== cmdcon.initdeferred) {
    AlterConstrUpdateConstraintEntry(cmdcon, conrel, contuple);
    changed = true;
    // Now we need to update the multiple entries in pg_trigger that
    // implement the constraint.
    AlterConstrTriggerDeferrability(currcon.oid, tgrel, rel, cmdcon.deferrable, cmdcon.initdeferred, otherrelids);
  }
  // If the table at either end of the constraint is partitioned, we need to
  // handle every constraint that is a child of this one.
  if (recurse && changed && (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE || get_rel_relkind(refrelid) === RELKIND_PARTITIONED_TABLE)) {
    AlterConstrDeferrabilityRecurse(wqueue, cmdcon, conrel, tgrel, rel, contuple, recurse, otherrelids, lockmode);
  }
  return changed;
}

/** Returns true if the constraint's inheritability is altered. */
export function ATExecAlterConstrInheritability(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, rel: RelationData, contuple: HeapTupleData, lockmode: LOCKMODE): boolean {
  let currcon: FormData_pg_constraint = null;
  let colNum: AttrNumber = 0;
  let colName: Ptr = null;
  let children: List = null;
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  // The current implementation only works for NOT NULL constraints
  // If called to modify a constraint that's already in the desired state,
  // silently do nothing.
  if (cmdcon.noinherit === currcon.connoinherit) {
    return false;
  }
  AlterConstrUpdateConstraintEntry(cmdcon, conrel, contuple);
  CommandCounterIncrement();
  // Fetch the column number and name
  colNum = extractNotNullColumn(contuple);
  colName = get_attname(currcon.conrelid, colNum, false);
  // Propagate the change to children.  For this subcommand type we don't
  // recursively affect children, just the immediate level.
  children = find_inheritance_children(rel.rd_id, lockmode);
  {
    let childoid: Oid = 0;
    let childoid__outerloop: Oid = 1;
    for (; childoid__outerloop; childoid__outerloop = 0) {
      for (let childoid__state = { l: children, i: 0 } as ForEachState; childoid__state.l !== null && childoid__state.i < childoid__state.l.length && (childoid = ListCell.at(childoid__state.l.elements, childoid__state.i).oid_value, true); childoid__state.i++) {
        if (cmdcon.noinherit) {
          let childtup: HeapTupleData = null;
          let childcon: FormData_pg_constraint = null;
          childtup = findNotNullConstraint(childoid, colName);
          if (childtup === null) {
            throw elog(21, $c, 13725, 'ATExecAlterConstrInheritability')("cache lookup failed for not-null constraint on column \"%s\" of relation %u", colName, childoid);
          }
          childcon = FormData_pg_constraint.of(GETSTRUCT(childtup));
          childcon.coninhcount--;
          childcon.conislocal = true;
          CatalogTupleUpdate(conrel, childtup.t_self, childtup);
          heap_freetuple(childtup);
        } else {
          const childrel: RelationData = table_open(childoid, NoLock);
          let addr = new ObjectAddress();
          assignAs(ObjectAddress, addr, ATExecSetNotNull(wqueue, childrel, currcon.conname.data, colName, true, true, lockmode));
          if (addr.objectId !== 0) {
            CommandCounterIncrement();
          }
          table_close(childrel, NoLock);
        }
      }
    }
  }
  return true;
}

/**
 * A subroutine of ATExecAlterConstrDeferrability that updated constraint
 * trigger's deferrability.
 *
 * The arguments to this function have the same meaning as the arguments to
 * ATExecAlterConstrDeferrability.
 */
export function AlterConstrTriggerDeferrability(conoid: Oid, tgrel: RelationData, rel: RelationData, deferrable: boolean, initdeferred: boolean, otherrelids: Arr<List>): void {
  let tgtuple: HeapTupleData = null;
  let tgscan: SysScanDescData = null;
  const tgkey = new ScanKeyData();
  ScanKeyInit(tgkey, Anum_pg_trigger_tgconstraint, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
  tgscan = systable_beginscan(tgrel, TriggerConstraintIndexId, true, null, 1, tgkey);
  while ((tgtuple = systable_getnext(tgscan)) !== null) {
    const tgform: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(tgtuple));
    let copy_tg: FormData_pg_trigger = null;
    let tgCopyTuple: HeapTupleData = null;
    // Remember OIDs of other relation(s) involved in FK constraint.
    // (Note: it's likely that we could skip forcing a relcache inval for
    // other rels that don't have a trigger whose properties change, but
    // let's be conservative.)
    if (tgform.tgrelid !== rel.rd_id) {
      otherrelids[0] = list_append_unique_oid(otherrelids[0], tgform.tgrelid);
    }
    // Update enable status and deferrability of RI_FKey_noaction_del,
    // RI_FKey_noaction_upd, RI_FKey_check_ins and RI_FKey_check_upd
    // triggers, but not others; see createForeignKeyActionTriggers and
    // CreateFKCheckTrigger.
    if (tgform.tgfoid !== F_RI_FKEY_NOACTION_DEL && tgform.tgfoid !== F_RI_FKEY_NOACTION_UPD && tgform.tgfoid !== F_RI_FKEY_CHECK_INS && tgform.tgfoid !== F_RI_FKEY_CHECK_UPD) {
      continue;
    }
    tgCopyTuple = heap_copytuple(tgtuple);
    copy_tg = FormData_pg_trigger.of(GETSTRUCT(tgCopyTuple));
    copy_tg.tgdeferrable = deferrable;
    copy_tg.tginitdeferred = initdeferred;
    CatalogTupleUpdate(tgrel, tgCopyTuple.t_self, tgCopyTuple);
    if (object_access_hook) {
      RunObjectPostAlterHook(2620, tgform.oid, 0, 0, false);
    }
    heap_freetuple(tgCopyTuple);
  }
  systable_endscan(tgscan);
}

/**
 * Invokes ATExecAlterFKConstrEnforceability for each foreign key constraint
 * that is a child of the specified constraint.
 *
 * Note that this doesn't handle recursion the normal way, viz. by scanning the
 * list of child relations and recursing; instead it uses the conparentid
 * relationships.  This may need to be reconsidered.
 *
 * The arguments to this function have the same meaning as the arguments to
 * ATExecAlterFKConstrEnforceability.
 */
export function AlterFKConstrEnforceabilityRecurse(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, tgrel: RelationData, fkrelid: Oid, pkrelid: Oid, contuple: HeapTupleData, lockmode: LOCKMODE, ReferencedParentDelTrigger: Oid, ReferencedParentUpdTrigger: Oid, ReferencingParentInsTrigger: Oid, ReferencingParentUpdTrigger: Oid): void {
  let currcon: FormData_pg_constraint = null;
  let conoid: Oid = 0;
  let pscan: SysScanDescData = null;
  let childtup: HeapTupleData = null;
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  conoid = currcon.oid;
  const pkey = new ScanKeyData();
  ScanKeyInit(pkey, Anum_pg_constraint_conparentid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
  pscan = systable_beginscan(conrel, ConstraintParentIndexId, true, null, 1, pkey);
  while ((childtup = systable_getnext(pscan)) !== null) {
    ATExecAlterFKConstrEnforceability(wqueue, cmdcon, conrel, tgrel, fkrelid, pkrelid, childtup, lockmode, ReferencedParentDelTrigger, ReferencedParentUpdTrigger, ReferencingParentInsTrigger, ReferencingParentUpdTrigger);
  }
  systable_endscan(pscan);
}

/**
 * Invokes ATExecAlterConstrDeferrability for each constraint that is a child of
 * the specified constraint.
 *
 * Note that this doesn't handle recursion the normal way, viz. by scanning the
 * list of child relations and recursing; instead it uses the conparentid
 * relationships.  This may need to be reconsidered.
 *
 * The arguments to this function have the same meaning as the arguments to
 * ATExecAlterConstrDeferrability.
 */
export function AlterConstrDeferrabilityRecurse(wqueue: Arr<List>, cmdcon: ATAlterConstraint, conrel: RelationData, tgrel: RelationData, rel: RelationData, contuple: HeapTupleData, recurse: boolean, otherrelids: Arr<List>, lockmode: LOCKMODE): void {
  let currcon: FormData_pg_constraint = null;
  let conoid: Oid = 0;
  let pscan: SysScanDescData = null;
  let childtup: HeapTupleData = null;
  currcon = FormData_pg_constraint.of(GETSTRUCT(contuple));
  conoid = currcon.oid;
  const pkey = new ScanKeyData();
  ScanKeyInit(pkey, Anum_pg_constraint_conparentid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(conoid));
  pscan = systable_beginscan(conrel, ConstraintParentIndexId, true, null, 1, pkey);
  while ((childtup = systable_getnext(pscan)) !== null) {
    const childcon: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(childtup));
    let childrel: RelationData = null;
    childrel = table_open(childcon.conrelid, lockmode);
    ATExecAlterConstrDeferrability(wqueue, cmdcon, conrel, tgrel, childrel, childtup, recurse, otherrelids, lockmode);
    table_close(childrel, NoLock);
  }
  systable_endscan(pscan);
}

/**
 * Update the constraint entry for the given ATAlterConstraint command, and
 * invoke the appropriate hooks.
 */
export function AlterConstrUpdateConstraintEntry(cmdcon: ATAlterConstraint, conrel: RelationData, contuple: HeapTupleData): void {
  let copyTuple: HeapTupleData = null;
  let copy_con: FormData_pg_constraint = null;
  copyTuple = heap_copytuple(contuple);
  copy_con = FormData_pg_constraint.of(GETSTRUCT(copyTuple));
  if (cmdcon.alterEnforceability) {
    copy_con.conenforced = cmdcon.is_enforced;
    // NB: The convalidated status is irrelevant when the constraint is
    // set to NOT ENFORCED, but for consistency, it should still be set
    // appropriately. Similarly, if the constraint is later changed to
    // ENFORCED, validation will be performed during phase 3, so it makes
    // sense to mark it as valid in that case.
    copy_con.convalidated = cmdcon.is_enforced;
  }
  if (cmdcon.alterDeferrability) {
    copy_con.condeferrable = cmdcon.deferrable;
    copy_con.condeferred = cmdcon.initdeferred;
  }
  if (cmdcon.alterInheritability) {
    copy_con.connoinherit = cmdcon.noinherit;
  }
  CatalogTupleUpdate(conrel, copyTuple.t_self, copyTuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(2606, copy_con.oid, 0, 0, false);
  }
  // Make new constraint flags visible to others
  CacheInvalidateRelcacheByRelid(copy_con.conrelid);
  heap_freetuple(copyTuple);
}

/**
 * ALTER TABLE VALIDATE CONSTRAINT
 *
 * XXX The reason we handle recursion here rather than at Phase 1 is because
 * there's no good way to skip recursing when handling foreign keys: there is
 * no need to lock children in that case, yet we wouldn't be able to avoid
 * doing so at that level.
 *
 * Return value is the address of the validated constraint.  If the constraint
 * was already validated, InvalidObjectAddress is returned.
 */
export function ATExecValidateConstraint(wqueue: Arr<List>, rel: RelationData, constrName: Ptr, recurse: boolean, recursing: boolean, lockmode: LOCKMODE): ObjectAddress {
  let conrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let con: FormData_pg_constraint = null;
  conrel = table_open(ConstraintRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 3);
  // Find and check the target constraint
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(constrName));
  scan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tuple = systable_getnext(scan)) === null) {
    throw ereport(21, $c, 14003, 'ATExecValidateConstraint')(errcode(67137668), errmsg("constraint \"%s\" of relation \"%s\" does not exist", constrName, rel.rd_rel.relname.data));
  }
  con = FormData_pg_constraint.of(GETSTRUCT(tuple));
  if (con.contype !== CONSTRAINT_FOREIGN && con.contype !== CONSTRAINT_CHECK && con.contype !== CONSTRAINT_NOTNULL) {
    throw ereport(21, $c, 14012, 'ATExecValidateConstraint')(errcode(151027844), errmsg("cannot validate constraint \"%s\" of relation \"%s\"", constrName, rel.rd_rel.relname.data), errdetail("This operation is not supported for this type of constraint."));
  }
  if (!con.conenforced) {
    throw ereport(21, $c, 14019, 'ATExecValidateConstraint')(errcode(325), errmsg("cannot validate NOT ENFORCED constraint"));
  }
  let address = new ObjectAddress();
  if (!con.convalidated) {
    if (con.contype === CONSTRAINT_FOREIGN) {
      QueueFKConstraintValidation(wqueue, conrel, rel, con.confrelid, tuple, lockmode);
    } else if (con.contype === CONSTRAINT_CHECK) {
      QueueCheckConstraintValidation(wqueue, conrel, rel, constrName, tuple, recurse, recursing, lockmode);
    } else if (con.contype === CONSTRAINT_NOTNULL) {
      QueueNNConstraintValidation(wqueue, conrel, rel, tuple, recurse, recursing, lockmode);
    }
    address.classId = 2606;
    address.objectId = con.oid;
    address.objectSubId = 0;
  } else {
    assignAs(ObjectAddress, address, InvalidObjectAddress); // already validated
  }
  systable_endscan(scan);
  table_close(conrel, RowExclusiveLock);
  return address;
}

/**
 * QueueFKConstraintValidation
 *
 * Add an entry to the wqueue to validate the given foreign key constraint in
 * Phase 3 and update the convalidated field in the pg_constraint catalog
 * for the specified relation and all its children.
 */
export function QueueFKConstraintValidation(wqueue: Arr<List>, conrel: RelationData, fkrel: RelationData, pkrelid: Oid, contuple: HeapTupleData, lockmode: LOCKMODE): void {
  let con: FormData_pg_constraint = null;
  let tab: AlteredTableInfo = null;
  let copyTuple: HeapTupleData = null;
  let copy_con: FormData_pg_constraint = null;
  // since this function recurses, it could be driven to stack overflow
  check_stack_depth();
  con = FormData_pg_constraint.of(GETSTRUCT(contuple));
  // Add the validation to phase 3's queue; not needed for partitioned
  // tables themselves, only for their partitions.
  //
  // When the referenced table (pkrelid) is partitioned, the referencing
  // table (fkrel) has one pg_constraint row pointing to each partition
  // thereof.  These rows are there only to support action triggers and no
  // table scan is needed, therefore skip this for them as well.
  if (fkrel.rd_rel.relkind === RELKIND_RELATION && con.confrelid === pkrelid) {
    let newcon: NewConstraint = null;
    let fkconstraint: Constraint = null;
    // Queue validation for phase 3
    fkconstraint = makeNode(Constraint, T_Constraint);
    // for now this is all we need
    fkconstraint.conname = pstrdup(con.conname.data);
    newcon = new NewConstraint();
    newcon.name = fkconstraint.conname;
    newcon.contype = CONSTR_FOREIGN;
    newcon.refrelid = con.confrelid;
    newcon.refindid = con.conindid;
    newcon.conid = con.oid;
    newcon.qual = fkconstraint as any as Node;
    // Find or create work queue entry for this table
    tab = ATGetQueueEntry(wqueue, fkrel);
    tab.constraints = lappend(tab.constraints, newcon);
  }
  // If the table at either end of the constraint is partitioned, we need to
  // recurse and handle every unvalidated constraint that is a child of this
  // constraint.
  if (fkrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE || get_rel_relkind(con.confrelid) === RELKIND_PARTITIONED_TABLE) {
    let pscan: SysScanDescData = null;
    let childtup: HeapTupleData = null;
    const pkey = new ScanKeyData();
    ScanKeyInit(pkey, Anum_pg_constraint_conparentid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(con.oid));
    pscan = systable_beginscan(conrel, ConstraintParentIndexId, true, null, 1, pkey);
    while ((childtup = systable_getnext(pscan)) !== null) {
      let childcon: FormData_pg_constraint = null;
      let childrel: RelationData = null;
      childcon = FormData_pg_constraint.of(GETSTRUCT(childtup));
      // If the child constraint has already been validated, no further
      // action is required for it or its descendants, as they are all
      // valid.
      if (childcon.convalidated) {
        continue;
      }
      childrel = table_open(childcon.conrelid, lockmode);
      // NB: Note that pkrelid should be passed as-is during recursion,
      // as it is required to identify the root referenced table.
      QueueFKConstraintValidation(wqueue, conrel, childrel, pkrelid, childtup, lockmode);
      table_close(childrel, NoLock);
    }
    systable_endscan(pscan);
  }
  // Now mark the pg_constraint row as validated (even if we didn't check,
  // notably the ones for partitions on the referenced side).
  //
  // We rely on transaction abort to roll back this change if phase 3
  // ultimately finds violating rows.  This is a bit ugly.
  copyTuple = heap_copytuple(contuple);
  copy_con = FormData_pg_constraint.of(GETSTRUCT(copyTuple));
  copy_con.convalidated = true;
  CatalogTupleUpdate(conrel, copyTuple.t_self, copyTuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(2606, con.oid, 0, 0, false);
  }
  heap_freetuple(copyTuple);
}

/**
 * QueueCheckConstraintValidation
 *
 * Add an entry to the wqueue to validate the given check constraint in Phase 3
 * and update the convalidated field in the pg_constraint catalog for the
 * specified relation and all its inheriting children.
 */
export function QueueCheckConstraintValidation(wqueue: Arr<List>, conrel: RelationData, rel: RelationData, constrName: Ptr, contuple: HeapTupleData, recurse: boolean, recursing: boolean, lockmode: LOCKMODE): void {
  let con: FormData_pg_constraint = null;
  let tab: AlteredTableInfo = null;
  let copyTuple: HeapTupleData = null;
  let copy_con: FormData_pg_constraint = null;
  let children: List = null;
  let child: ListCell = null;
  let newcon: NewConstraint = null;
  let val: Datum = 0;
  let conbin: Ptr = null;
  con = FormData_pg_constraint.of(GETSTRUCT(contuple));
  // If we're recursing, the parent has already done this, so skip it. Also,
  // if the constraint is a NO INHERIT constraint, we shouldn't try to look
  // for it in the children.
  if (!recursing && !con.connoinherit) {
    children = find_all_inheritors(rel.rd_id, lockmode, null);
  }
  // For CHECK constraints, we must ensure that we only mark the constraint
  // as validated on the parent if it's already validated on the children.
  //
  // We recurse before validating on the parent, to reduce risk of
  // deadlocks.
  for (let child__state = { l: children, i: 0 } as ForEachState; child__state.l !== null && child__state.i < child__state.l.length ? (child = ListCell.at(child__state.l.elements, child__state.i), 1) : (child = null, 0); child__state.i++) {
    const childoid: Oid = child.oid_value;
    let childrel: RelationData = null;
    if (childoid === rel.rd_id) {
      continue;
    }
    // If we are told not to recurse, there had better not be any child
    // tables, because we can't mark the constraint on the parent valid
    // unless it is valid for all child tables.
    if (!recurse) {
      throw ereport(21, $c, 14231, 'QueueCheckConstraintValidation')(errcode(101056644), errmsg("constraint must be validated on child tables too"));
    }
    // find_all_inheritors already got lock
    childrel = table_open(childoid, NoLock);
    ATExecValidateConstraint(wqueue, childrel, constrName, false, true, lockmode);
    table_close(childrel, NoLock);
  }
  // Queue validation for phase 3
  newcon = new NewConstraint();
  newcon.name = constrName;
  newcon.contype = CONSTR_CHECK;
  newcon.refrelid = InvalidOid;
  newcon.refindid = InvalidOid;
  newcon.conid = con.oid;
  val = SysCacheGetAttrNotNull(CONSTROID, contuple, Anum_pg_constraint_conbin);
  conbin = text_to_cstring(DatumGetPointer(val));
  newcon.qual = expand_generated_columns_in_expr(stringToNode(conbin), rel, 1);
  // Find or create work queue entry for this table
  tab = ATGetQueueEntry(wqueue, rel);
  tab.constraints = lappend(tab.constraints, newcon);
  // Invalidate relcache so that others see the new validated constraint.
  CacheInvalidateRelcache(rel);
  // Now update the catalog, while we have the door open.
  copyTuple = heap_copytuple(contuple);
  copy_con = FormData_pg_constraint.of(GETSTRUCT(copyTuple));
  copy_con.convalidated = true;
  CatalogTupleUpdate(conrel, copyTuple.t_self, copyTuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(2606, con.oid, 0, 0, false);
  }
  heap_freetuple(copyTuple);
}

/**
 * QueueNNConstraintValidation
 *
 * Add an entry to the wqueue to validate the given not-null constraint in
 * Phase 3 and update the convalidated field in the pg_constraint catalog for
 * the specified relation and all its inheriting children.
 */
export function QueueNNConstraintValidation(wqueue: Arr<List>, conrel: RelationData, rel: RelationData, contuple: HeapTupleData, recurse: boolean, recursing: boolean, lockmode: LOCKMODE): void {
  let con: FormData_pg_constraint = null;
  let tab: AlteredTableInfo = null;
  let copyTuple: HeapTupleData = null;
  let copy_con: FormData_pg_constraint = null;
  let children: List = null;
  let attnum: AttrNumber = 0;
  let colname: Ptr = null;
  con = FormData_pg_constraint.of(GETSTRUCT(contuple));
  attnum = extractNotNullColumn(contuple);
  // If we're recursing, we've already done this for parent, so skip it.
  // Also, if the constraint is a NO INHERIT constraint, we shouldn't try to
  // look for it in the children.
  //
  // We recurse before validating on the parent, to reduce risk of
  // deadlocks.
  if (!recursing && !con.connoinherit) {
    children = find_all_inheritors(rel.rd_id, lockmode, null);
  }
  colname = get_attname(rel.rd_id, attnum, false);
  {
    let childoid: Oid = 0;
    let childoid__outerloop: Oid = 1;
    for (; childoid__outerloop; childoid__outerloop = 0) {
      for (let childoid__state = { l: children, i: 0 } as ForEachState; childoid__state.l !== null && childoid__state.i < childoid__state.l.length && (childoid = ListCell.at(childoid__state.l.elements, childoid__state.i).oid_value, true); childoid__state.i++) {
        let childrel: RelationData = null;
        let contup: HeapTupleData = null;
        let childcon: FormData_pg_constraint = null;
        let conname: Ptr = null;
        if (childoid === rel.rd_id) {
          continue;
        }
        // If we are told not to recurse, there had better not be any child
        // tables, because we can't mark the constraint on the parent valid
        // unless it is valid for all child tables.
        if (!recurse) {
          throw ereport(21, $c, 14331, 'QueueNNConstraintValidation')(errcode(101056644), errmsg("constraint must be validated on child tables too"));
        }
        // The column on child might have a different attnum, so search by
        // column name.
        contup = findNotNullConstraint(childoid, colname);
        if (contup === null) {
          throw elog(21, $c, 14341, 'QueueNNConstraintValidation')("cache lookup failed for not-null constraint on column \"%s\" of relation \"%s\"", colname, get_rel_name(childoid));
        }
        childcon = FormData_pg_constraint.of(GETSTRUCT(contup));
        if (childcon.convalidated) {
          continue;
        }
        // find_all_inheritors already got lock
        childrel = table_open(childoid, NoLock);
        conname = pstrdup(childcon.conname.data);
        // XXX improve ATExecValidateConstraint API to avoid double search
        ATExecValidateConstraint(wqueue, childrel, conname, false, true, lockmode);
        table_close(childrel, NoLock);
      }
    }
  }
  // Set attnotnull appropriately without queueing another validation
  set_attnotnull(null, rel, attnum, false);
  tab = ATGetQueueEntry(wqueue, rel);
  tab.verify_new_notnull = true;
  // Invalidate relcache so that others see the new validated constraint.
  CacheInvalidateRelcache(rel);
  // Now update the catalogs, while we have the door open.
  copyTuple = heap_copytuple(contuple);
  copy_con = FormData_pg_constraint.of(GETSTRUCT(copyTuple));
  copy_con.convalidated = true;
  CatalogTupleUpdate(conrel, copyTuple.t_self, copyTuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(2606, con.oid, 0, 0, false);
  }
  heap_freetuple(copyTuple);
}

/**
 * transformColumnNameList - transform list of column names
 *
 * Lookup each name and return its attnum and, optionally, type and collation
 * OIDs
 *
 * Note: the name of this function suggests that it's general-purpose,
 * but actually it's only used to look up names appearing in foreign-key
 * clauses.  The error messages would need work to use it in other cases,
 * and perhaps the validity checks as well.
 */
export function transformColumnNameList(relId: Oid, colList: List, attnums: Arr<number>, atttypids: Arr<Oid>, attcollids: Arr<Oid>): number {
  let l: ListCell = null;
  let attnum: number = 0;
  attnum = 0;
  for (let l__state = { l: colList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const attname: Ptr = l.ptr_value.sval;
    let atttuple: HeapTupleData = null;
    let attform: FormData_pg_attribute = null;
    atttuple = SearchSysCacheAttName(relId, attname);
    if (atttuple === null) {
      throw ereport(21, $c, 14408, 'transformColumnNameList')(errcode(50360452), errmsg("column \"%s\" referenced in foreign key constraint does not exist", attname));
    }
    attform = FormData_pg_attribute.of(GETSTRUCT(atttuple));
    if (attform.attnum < 0) {
      throw ereport(21, $c, 14414, 'transformColumnNameList')(errcode(1088), errmsg("system columns cannot be used in foreign keys"));
    }
    if (attnum >= INDEX_MAX_KEYS) {
      throw ereport(21, $c, 14418, 'transformColumnNameList')(errcode(17039621), errmsg("cannot have more than %d keys in a foreign key", 32));
    }
    attnums[attnum] = attform.attnum;
    if (atttypids !== null) {
      atttypids[attnum] = attform.atttypid;
    }
    if (attcollids !== null) {
      attcollids[attnum] = attform.attcollation;
    }
    ReleaseSysCache(atttuple);
    attnum++;
  }
  return attnum;
}

/**
 * transformFkeyGetPrimaryKey -
 *
 * Look up the names, attnums, types, and collations of the primary key attributes
 * for the pkrel.  Also return the index OID and index opclasses of the
 * index supporting the primary key.  Also return whether the index has
 * WITHOUT OVERLAPS.
 *
 * All parameters except pkrel are output parameters.  Also, the function
 * return value is the number of attributes in the primary key.
 *
 * Used when the column list in the REFERENCES specification is omitted.
 */
export function transformFkeyGetPrimaryKey(pkrel: RelationData, indexOid: Arr<Oid>, attnamelist: Arr<List>, attnums: Arr<number>, atttypids: Arr<Oid>, attcollids: Arr<Oid>, opclasses: Arr<Oid>, pk_has_without_overlaps: Arr<boolean>): number {
  let indexoidlist: List = null;
  let indexoidscan: ListCell = null;
  let indexTuple: HeapTupleData = null;
  let indexStruct: FormData_pg_index = null;
  let indclassDatum: Datum = 0;
  let indclass: oidvector = null;
  let i: number = 0;
  // Get the list of index OIDs for the table from the relcache, and look up
  // each one in the pg_index syscache until we find one marked primary key
  // (hopefully there isn't more than one such).  Insist it's valid, too.
  indexOid[0] = InvalidOid;
  indexoidlist = RelationGetIndexList(pkrel);
  for (let indexoidscan__state = { l: indexoidlist, i: 0 } as ForEachState; indexoidscan__state.l !== null && indexoidscan__state.i < indexoidscan__state.l.length ? (indexoidscan = ListCell.at(indexoidscan__state.l.elements, indexoidscan__state.i), 1) : (indexoidscan = null, 0); indexoidscan__state.i++) {
    const indexoid: Oid = indexoidscan.oid_value;
    indexTuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexoid));
    if (indexTuple === null) {
      throw elog(21, $c, 14476, 'transformFkeyGetPrimaryKey')("cache lookup failed for index %u", indexoid);
    }
    indexStruct = FormData_pg_index.of(GETSTRUCT(indexTuple));
    if (indexStruct.indisprimary && indexStruct.indisvalid) {
      // Refuse to use a deferrable primary key.  This is per SQL spec,
      // and there would be a lot of interesting semantic problems if we
      // tried to allow it.
      if (!indexStruct.indimmediate) {
        throw ereport(21, $c, 14486, 'transformFkeyGetPrimaryKey')(errcode(325), errmsg("cannot use a deferrable primary key for referenced table \"%s\"", pkrel.rd_rel.relname.data));
      }
      indexOid[0] = indexoid;
      break;
    }
    ReleaseSysCache(indexTuple);
  }
  list_free(indexoidlist);
  // Check that we found it
  if (indexOid[0] === 0) {
    throw ereport(21, $c, 14503, 'transformFkeyGetPrimaryKey')(errcode(67137668), errmsg("there is no primary key for referenced table \"%s\"", pkrel.rd_rel.relname.data));
  }
  // Must get indclass the hard way
  indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, indexTuple, Anum_pg_index_indclass);
  indclass = oidvector.of(DatumGetPointer(indclassDatum));
  // Now build the list of PK attributes from the indkey definition (we
  // assume a primary key cannot have expressional elements)
  attnamelist[0] = null;
  for (i = 0; i < indexStruct.indnkeyatts; i++) {
    const pkattno: number = indexStruct.indkey.values$at(i);
    attnums[i] = toInt16(pkattno);
    atttypids[i] = attnumTypeId(pkrel, pkattno);
    attcollids[i] = attnumCollationId(pkrel, pkattno);
    opclasses[i] = indclass.values$at(i);
    attnamelist[0] = lappend(attnamelist[0], makeString(pstrdup(attnumAttName(pkrel, pkattno).data)));
  }
  pk_has_without_overlaps[0] = indexStruct.indisexclusion;
  ReleaseSysCache(indexTuple);
  return i;
}

/**
 * transformFkeyCheckAttrs -
 *
 * Validate that the 'attnums' columns in the 'pkrel' relation are valid to
 * reference as part of a foreign key constraint.
 *
 * Returns the OID of the unique index supporting the constraint and
 * populates the caller-provided 'opclasses' array with the opclasses
 * associated with the index columns.  Also sets whether the index
 * uses WITHOUT OVERLAPS.
 *
 * Raises an ERROR on validation failure.
 */
export function transformFkeyCheckAttrs(pkrel: RelationData, numattrs: number, attnums: Arr<number>, with_period: boolean, opclasses: Arr<Oid>, pk_has_without_overlaps: Arr<boolean>): Oid {
  let indexoid: Oid = InvalidOid;
  let found: boolean = false;
  let found_deferrable: boolean = false;
  let indexoidlist: List = null;
  let indexoidscan: ListCell = null;
  let i: number = 0;
  let j: number = 0;
  // Reject duplicate appearances of columns in the referenced-columns list.
  // Such a case is forbidden by the SQL standard, and even if we thought it
  // useful to allow it, there would be ambiguity about how to match the
  // list to unique indexes (in particular, it'd be unclear which index
  // opclass goes with which FK column).
  for (i = 0; i < numattrs; i++) {
    for (j = i + 1; j < numattrs; j++) {
      if (attnums[i] === attnums[j]) {
        throw ereport(21, $c, 14576, 'transformFkeyCheckAttrs')(errcode(819332), errmsg("foreign key referenced-columns list must not contain duplicates"));
      }
    }
  }
  // Get the list of index OIDs for the table from the relcache, and look up
  // each one in the pg_index syscache, and match unique indexes to the list
  // of attnums we are given.
  indexoidlist = RelationGetIndexList(pkrel);
  for (let indexoidscan__state = { l: indexoidlist, i: 0 } as ForEachState; indexoidscan__state.l !== null && indexoidscan__state.i < indexoidscan__state.l.length ? (indexoidscan = ListCell.at(indexoidscan__state.l.elements, indexoidscan__state.i), 1) : (indexoidscan = null, 0); indexoidscan__state.i++) {
    let indexTuple: HeapTupleData = null;
    let indexStruct: FormData_pg_index = null;
    indexoid = indexoidscan.oid_value;
    indexTuple = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(indexoid));
    if (indexTuple === null) {
      throw elog(21, $c, 14597, 'transformFkeyCheckAttrs')("cache lookup failed for index %u", indexoid);
    }
    indexStruct = FormData_pg_index.of(GETSTRUCT(indexTuple));
    // Must have the right number of columns; must be unique (or if
    // temporal then exclusion instead) and not a partial index; forget it
    // if there are any expressions, too. Invalid indexes are out as well.
    if (indexStruct.indnkeyatts === numattrs && (with_period ? indexStruct.indisexclusion : indexStruct.indisunique) && indexStruct.indisvalid && heap_attisnull(indexTuple, Anum_pg_index_indpred, null) && heap_attisnull(indexTuple, Anum_pg_index_indexprs, null)) {
      let indclassDatum: Datum = 0;
      let indclass: oidvector = null;
      // Must get indclass the hard way
      indclassDatum = SysCacheGetAttrNotNull(INDEXRELID, indexTuple, Anum_pg_index_indclass);
      indclass = oidvector.of(DatumGetPointer(indclassDatum));
      // The given attnum list may match the index columns in any order.
      // Check for a match, and extract the appropriate opclasses while
      // we're at it.
      //
      // We know that attnums[] is duplicate-free per the test at the
      // start of this function, and we checked above that the number of
      // index columns agrees, so if we find a match for each attnums[]
      // entry then we must have a one-to-one match in some order.
      for (i = 0; i < numattrs; i++) {
        found = false;
        for (j = 0; j < numattrs; j++) {
          if (attnums[i] === indexStruct.indkey.values$at(j)) {
            opclasses[i] = indclass.values$at(j);
            found = true;
            break;
          }
        }
        if (!found) {
          break;
        }
      }
      // The last attribute in the index must be the PERIOD FK part
      if (found && with_period) {
        const periodattnum: number = attnums[numattrs - 1];
        found = periodattnum === indexStruct.indkey.values$at(numattrs - 1);
      }
      // Refuse to use a deferrable unique/primary key.  This is per SQL
      // spec, and there would be a lot of interesting semantic problems
      // if we tried to allow it.
      if (found && !indexStruct.indimmediate) {
        // Remember that we found an otherwise matching index, so that
        // we can generate a more appropriate error message.
        found_deferrable = true;
        found = false;
      }
      // We need to know whether the index has WITHOUT OVERLAPS
      if (found) {
        pk_has_without_overlaps[0] = indexStruct.indisexclusion;
      }
    }
    ReleaseSysCache(indexTuple);
    if (found) {
      break;
    }
  }
  if (!found) {
    if (found_deferrable) {
      throw ereport(21, $c, 14679, 'transformFkeyCheckAttrs')(errcode(325), errmsg("cannot use a deferrable unique constraint for referenced table \"%s\"", pkrel.rd_rel.relname.data));
    } else {
      throw ereport(21, $c, 14684, 'transformFkeyCheckAttrs')(errcode(819332), errmsg("there is no unique constraint matching given keys for referenced table \"%s\"", pkrel.rd_rel.relname.data));
    }
  }
  list_free(indexoidlist);
  return indexoid;
}

/**
 * findFkeyCast -
 *
 * Wrapper around find_coercion_pathway() for ATAddForeignKeyConstraint().
 * Caller has equal regard for binary coercibility and for an exact match.
 */
export function findFkeyCast(targetTypeId: Oid, sourceTypeId: Oid, funcid: Arr<Oid>): CoercionPathType {
  let ret: CoercionPathType = 0;
  if (targetTypeId === sourceTypeId) {
    ret = COERCION_PATH_RELABELTYPE;
    funcid[0] = InvalidOid;
  } else {
    ret = find_coercion_pathway(targetTypeId, sourceTypeId, COERCION_IMPLICIT, funcid);
    if (ret === COERCION_PATH_NONE) {
      // A previously-relied-upon cast is now gone.
      throw elog(21, $c, 14717, 'findFkeyCast')("could not find cast from %u to %u", sourceTypeId, targetTypeId);
    }
  }
  return ret;
}

/**
 * Permissions checks on the referenced table for ADD FOREIGN KEY
 *
 * Note: we have already checked that the user owns the referencing table,
 * else we'd have failed much earlier; no additional checks are needed for it.
 */
export function checkFkeyPermissions(rel: RelationData, attnums: Arr<number>, natts: number): void {
  const roleid: Oid = GetUserId();
  let aclresult: AclResult = 0;
  let i: number = 0;
  // Okay if we have relation-level REFERENCES permission
  aclresult = pg_class_aclcheck(rel.rd_id, roleid, 32n);
  if (aclresult === ACLCHECK_OK) {
    return;
  }
  // Else we must have REFERENCES on each column
  for (i = 0; i < natts; i++) {
    aclresult = pg_attribute_aclcheck(rel.rd_id, attnums[i], roleid, 32n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, get_relkind_objtype(rel.rd_rel.relkind), rel.rd_rel.relname.data);
    }
  }
}

/**
 * Scan the existing rows in a table to verify they meet a proposed FK
 * constraint.
 *
 * Caller must have opened and locked both relations appropriately.
 */
export function validateForeignKeyConstraint(conname: Ptr, rel: RelationData, pkrel: RelationData, pkindOid: Oid, constraintOid: Oid, hasperiod: boolean): void {
  let slot: TupleTableSlot = null;
  let scan: TableScanDescData = null;
  let snapshot: SnapshotData = null;
  let oldcxt: MemoryContextData = null;
  let perTupCxt: MemoryContextData = null;
  ereport(14, $c, 14774, 'validateForeignKeyConstraint')?.(errmsg_internal("validating foreign key constraint \"%s\"", conname));
  const trig = new Trigger();
  // Build a trigger call structure; we'll need it either way.
  trig.tgoid = InvalidOid;
  trig.tgname = conname;
  trig.tgenabled = TRIGGER_FIRES_ON_ORIGIN;
  trig.tgisinternal = true;
  trig.tgconstrrelid = pkrel.rd_id;
  trig.tgconstrindid = pkindOid;
  trig.tgconstraint = constraintOid;
  trig.tgdeferrable = false;
  trig.tginitdeferred = false;
  // we needn't fill in remaining fields
  // See if we can do it with a single LEFT JOIN query.  A false result
  // indicates we must proceed with the fire-the-trigger method. We can't do
  // a LEFT JOIN for temporal FKs yet, but we can once we support temporal
  // left joins.
  if (!hasperiod && RI_Initial_Check(trig, rel, pkrel)) {
    return;
  }
  // Scan through each tuple, calling RI_FKey_check_ins (insert trigger) as
  // if that tuple had just been inserted.  If any of those fail, it should
  // ereport(ERROR) and that's that.
  snapshot = RegisterSnapshot(GetLatestSnapshot());
  slot = table_slot_create(rel, null);
  scan = table_beginscan(rel, snapshot, 0, null, SO_NONE);
  perTupCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("validateForeignKeyConstraint"), 0, 1024, 8192);
  oldcxt = MemoryContextSwitchTo(perTupCxt);
  while (table_scan_getnextslot(scan, ForwardScanDirection, slot)) {
    const fcinfo: FunctionCallInfoBaseData = callInfo(0);
    CHECK_FOR_INTERRUPTS();
    // Make a call to the trigger function
    //
    // No parameters are passed, but we do set a context
    fillAs(fcinfo, "obj", 0, 32);
    const trigdata = new TriggerData();
    // We assume RI_FKey_check_ins won't look at flinfo...
    trigdata.type = T_TriggerData;
    trigdata.tg_event = TRIGGER_EVENT_INSERT | TRIGGER_EVENT_ROW;
    trigdata.tg_relation = rel;
    trigdata.tg_trigtuple = ExecFetchSlotHeapTuple(slot, false, null);
    trigdata.tg_trigslot = slot;
    trigdata.tg_trigger = trig;
    fcinfo.context = trigdata as any as Node;
    RI_FKey_check_ins(fcinfo);
    MemoryContextReset(perTupCxt);
  }
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(perTupCxt);
  table_endscan(scan);
  UnregisterSnapshot(snapshot);
  ExecDropSingleTupleTableSlot(slot);
}

/**
 * CreateFKCheckTrigger
 *   Creates the insert (on_insert=true) or update "check" trigger that
 *   implements a given foreign key
 *
 * Returns the OID of the so created trigger.
 */
export function CreateFKCheckTrigger(myRelOid: Oid, refRelOid: Oid, fkconstraint: Constraint, constraintOid: Oid, indexOid: Oid, parentTrigOid: Oid, on_insert: boolean): Oid {
  let fk_trigger: CreateTrigStmt = null;
  // Note: for a self-referential FK (referencing and referenced tables are
  // the same), it is important that the ON UPDATE action fires before the
  // CHECK action, since both triggers will fire on the same row during an
  // UPDATE event; otherwise the CHECK trigger will be checking a non-final
  // state of the row.  Triggers fire in name order, so we ensure this by
  // using names like "RI_ConstraintTrigger_a_NNNN" for the action triggers
  // and "RI_ConstraintTrigger_c_NNNN" for the check triggers.
  fk_trigger = makeNode(CreateTrigStmt, T_CreateTrigStmt);
  fk_trigger.replace = false;
  fk_trigger.isconstraint = true;
  fk_trigger.trigname = $("RI_ConstraintTrigger_c");
  fk_trigger.relation = null;
  // Either ON INSERT or ON UPDATE
  if (on_insert) {
    fk_trigger.funcname = SystemFuncName($("RI_FKey_check_ins"));
    fk_trigger.events = TRIGGER_TYPE_INSERT;
  } else {
    fk_trigger.funcname = SystemFuncName($("RI_FKey_check_upd"));
    fk_trigger.events = TRIGGER_TYPE_UPDATE;
  }
  fk_trigger.args = null;
  fk_trigger.row = true;
  fk_trigger.timing = TRIGGER_TYPE_AFTER;
  fk_trigger.columns = null;
  fk_trigger.whenClause = null;
  fk_trigger.transitionRels = null;
  fk_trigger.deferrable = fkconstraint.deferrable;
  fk_trigger.initdeferred = fkconstraint.initdeferred;
  fk_trigger.constrrel = null;
  let trigAddress = new ObjectAddress();
  assignAs(ObjectAddress, trigAddress, CreateTrigger(fk_trigger, null, myRelOid, refRelOid, constraintOid, indexOid, InvalidOid, parentTrigOid, null, true, false));
  // Make changes-so-far visible
  CommandCounterIncrement();
  return trigAddress.objectId;
}

/**
 * createForeignKeyActionTriggers
 *   Create the referenced-side "action" triggers that implement a foreign
 *   key.
 *
 * Returns the OIDs of the so created triggers in *deleteTrigOid and
 * *updateTrigOid.
 */
export function createForeignKeyActionTriggers(myRelOid: Oid, refRelOid: Oid, fkconstraint: Constraint, constraintOid: Oid, indexOid: Oid, parentDelTrigger: Oid, parentUpdTrigger: Oid, deleteTrigOid: Arr<Oid>, updateTrigOid: Arr<Oid>): void {
  let fk_trigger: CreateTrigStmt = null;
  // Build and execute a CREATE CONSTRAINT TRIGGER statement for the ON
  // DELETE action on the referenced table.
  fk_trigger = makeNode(CreateTrigStmt, T_CreateTrigStmt);
  fk_trigger.replace = false;
  fk_trigger.isconstraint = true;
  fk_trigger.trigname = $("RI_ConstraintTrigger_a");
  fk_trigger.relation = null;
  fk_trigger.args = null;
  fk_trigger.row = true;
  fk_trigger.timing = TRIGGER_TYPE_AFTER;
  fk_trigger.events = TRIGGER_TYPE_DELETE;
  fk_trigger.columns = null;
  fk_trigger.whenClause = null;
  fk_trigger.transitionRels = null;
  fk_trigger.constrrel = null;
  switch (fkconstraint.fk_del_action) {
    case FKCONSTR_ACTION_NOACTION:
      fk_trigger.deferrable = fkconstraint.deferrable;
      fk_trigger.initdeferred = fkconstraint.initdeferred;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_noaction_del"));
      break;
    case FKCONSTR_ACTION_RESTRICT:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_restrict_del"));
      break;
    case FKCONSTR_ACTION_CASCADE:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_cascade_del"));
      break;
    case FKCONSTR_ACTION_SETNULL:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_setnull_del"));
      break;
    case FKCONSTR_ACTION_SETDEFAULT:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_setdefault_del"));
      break;
    default:
      throw elog(21, $c, 14977, 'createForeignKeyActionTriggers')("unrecognized FK action type: %d", fkconstraint.fk_del_action);
      break;
  }
  let trigAddress = new ObjectAddress();
  assignAs(ObjectAddress, trigAddress, CreateTrigger(fk_trigger, null, refRelOid, myRelOid, constraintOid, indexOid, InvalidOid, parentDelTrigger, null, true, false));
  if (deleteTrigOid) {
    deleteTrigOid[0] = trigAddress.objectId;
  }
  // Make changes-so-far visible
  CommandCounterIncrement();
  // Build and execute a CREATE CONSTRAINT TRIGGER statement for the ON
  // UPDATE action on the referenced table.
  fk_trigger = makeNode(CreateTrigStmt, T_CreateTrigStmt);
  fk_trigger.replace = false;
  fk_trigger.isconstraint = true;
  fk_trigger.trigname = $("RI_ConstraintTrigger_a");
  fk_trigger.relation = null;
  fk_trigger.args = null;
  fk_trigger.row = true;
  fk_trigger.timing = TRIGGER_TYPE_AFTER;
  fk_trigger.events = TRIGGER_TYPE_UPDATE;
  fk_trigger.columns = null;
  fk_trigger.whenClause = null;
  fk_trigger.transitionRels = null;
  fk_trigger.constrrel = null;
  switch (fkconstraint.fk_upd_action) {
    case FKCONSTR_ACTION_NOACTION:
      fk_trigger.deferrable = fkconstraint.deferrable;
      fk_trigger.initdeferred = fkconstraint.initdeferred;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_noaction_upd"));
      break;
    case FKCONSTR_ACTION_RESTRICT:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_restrict_upd"));
      break;
    case FKCONSTR_ACTION_CASCADE:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_cascade_upd"));
      break;
    case FKCONSTR_ACTION_SETNULL:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_setnull_upd"));
      break;
    case FKCONSTR_ACTION_SETDEFAULT:
      fk_trigger.deferrable = false;
      fk_trigger.initdeferred = false;
      fk_trigger.funcname = SystemFuncName($("RI_FKey_setdefault_upd"));
      break;
    default:
      throw elog(21, $c, 15037, 'createForeignKeyActionTriggers')("unrecognized FK action type: %d", fkconstraint.fk_upd_action);
      break;
  }
  assignAs(ObjectAddress, trigAddress, CreateTrigger(fk_trigger, null, refRelOid, myRelOid, constraintOid, indexOid, InvalidOid, parentUpdTrigger, null, true, false));
  if (updateTrigOid) {
    updateTrigOid[0] = trigAddress.objectId;
  }
}

/**
 * createForeignKeyCheckTriggers
 *   Create the referencing-side "check" triggers that implement a foreign
 *   key.
 *
 * Returns the OIDs of the so created triggers in *insertTrigOid and
 * *updateTrigOid.
 */
export function createForeignKeyCheckTriggers(myRelOid: Oid, refRelOid: Oid, fkconstraint: Constraint, constraintOid: Oid, indexOid: Oid, parentInsTrigger: Oid, parentUpdTrigger: Oid, insertTrigOid: Arr<Oid>, updateTrigOid: Arr<Oid>): void {
  insertTrigOid[0] = CreateFKCheckTrigger(myRelOid, refRelOid, fkconstraint, constraintOid, indexOid, parentInsTrigger, true);
  updateTrigOid[0] = CreateFKCheckTrigger(myRelOid, refRelOid, fkconstraint, constraintOid, indexOid, parentUpdTrigger, false);
}

/**
 * ALTER TABLE DROP CONSTRAINT
 *
 * Like DROP COLUMN, we can't use the normal ALTER TABLE recursion mechanism.
 */
export function ATExecDropConstraint(rel: RelationData, constrName: Ptr, behavior: DropBehavior, recurse: boolean, missing_ok: boolean, lockmode: LOCKMODE): void {
  let conrel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let found: boolean = false;
  conrel = table_open(ConstraintRelationId, RowExclusiveLock);
  const skey = allocArray(ScanKeyData, 3);
  // Find and drop the target constraint
  ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
  ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(constrName));
  scan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
  // There can be at most one matching row
  if ((tuple = systable_getnext(scan)) !== null) {
    dropconstraint_internal(rel, tuple, behavior, recurse, false, missing_ok, lockmode);
    found = true;
  }
  systable_endscan(scan);
  if (!found) {
    if (!missing_ok) {
      throw ereport(21, $c, 15121, 'ATExecDropConstraint')(errcode(67137668), errmsg("constraint \"%s\" of relation \"%s\" does not exist", constrName, rel.rd_rel.relname.data));
    } else {
      ereport(18, $c, 15126, 'ATExecDropConstraint')?.(errmsg("constraint \"%s\" of relation \"%s\" does not exist, skipping", constrName, rel.rd_rel.relname.data));
    }
  }
  table_close(conrel, RowExclusiveLock);
}

/**
 * Remove a constraint, using its pg_constraint tuple
 *
 * Implementation for ALTER TABLE DROP CONSTRAINT and ALTER TABLE ALTER COLUMN
 * DROP NOT NULL.
 *
 * Returns the address of the constraint being removed.
 */
export function dropconstraint_internal(rel: RelationData, constraintTup: HeapTupleData, behavior: DropBehavior, recurse: boolean, recursing: boolean, missing_ok: boolean, lockmode: LOCKMODE): ObjectAddress {
  let conrel: RelationData = null;
  let con: FormData_pg_constraint = null;
  let children: List = null;
  let is_no_inherit_constraint: boolean = false;
  let constrName: Ptr = null;
  let colname: Ptr = null;
  // Guard against stack overflow due to overly deep inheritance tree.
  check_stack_depth();
  // At top level, permission check was done in ATPrepCmd, else do it
  if (recursing) {
    ATSimplePermissions(AT_DropConstraint, rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
  }
  conrel = table_open(ConstraintRelationId, RowExclusiveLock);
  con = FormData_pg_constraint.of(GETSTRUCT(constraintTup));
  constrName = con.conname.data;
  // Don't allow drop of inherited constraints
  if (con.coninhcount > 0 && !recursing) {
    throw ereport(21, $c, 15170, 'dropconstraint_internal')(errcode(101056644), errmsg("cannot drop inherited constraint \"%s\" of relation \"%s\"", constrName, rel.rd_rel.relname.data));
  }
  // Reset pg_constraint.attnotnull, if this is a not-null constraint.
  //
  // While doing that, we're in a good position to disallow dropping a not-
  // null constraint underneath a primary key, a replica identity index, or
  // a generated identity column.
  if (con.contype === CONSTRAINT_NOTNULL) {
    const attrel: RelationData = table_open(AttributeRelationId, RowExclusiveLock);
    const attnum: AttrNumber = extractNotNullColumn(constraintTup);
    let pkattrs: Bitmapset = null;
    let irattrs: Bitmapset = null;
    let atttup: HeapTupleData = null;
    let attForm: FormData_pg_attribute = null;
    // save column name for recursion step
    colname = get_attname(rel.rd_id, attnum, false);
    // Disallow if it's in the primary key.  For partitioned tables we
    // cannot rely solely on RelationGetIndexAttrBitmap, because it'll
    // return NULL if the primary key is invalid; but we still need to
    // protect not-null constraints under such a constraint, so check the
    // slow way.
    pkattrs = RelationGetIndexAttrBitmap(rel, INDEX_ATTR_BITMAP_PRIMARY_KEY);
    if (pkattrs === null && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
      const pkindex: Oid = RelationGetPrimaryKeyIndex(rel, true);
      if (pkindex !== 0) {
        const pk: RelationData = relation_open(pkindex, AccessShareLock);
        pkattrs = null;
        for (let i: number = 0; i < pk.rd_index.indnkeyatts; i++) {
          pkattrs = bms_add_member(pkattrs, pk.rd_index.indkey.values$at(i));
        }
        relation_close(pk, AccessShareLock);
      }
    }
    if (pkattrs !== null && bms_is_member(attnum - FirstLowInvalidHeapAttributeNumber, pkattrs)) {
      throw ereport(21, $c, 15222, 'dropconstraint_internal')(errcode(101056644), errmsg("column \"%s\" is in a primary key", get_attname(rel.rd_id, attnum, false)));
    }
    // Disallow if it's in the replica identity
    irattrs = RelationGetIndexAttrBitmap(rel, INDEX_ATTR_BITMAP_IDENTITY_KEY);
    if (bms_is_member(attnum - FirstLowInvalidHeapAttributeNumber, irattrs)) {
      throw ereport(21, $c, 15230, 'dropconstraint_internal')(errcode(101056644), errmsg("column \"%s\" is in index used as replica identity", get_attname(rel.rd_id, attnum, false)));
    }
    // Disallow if it's a GENERATED AS IDENTITY column
    atttup = SearchSysCacheCopyAttNum(rel.rd_id, attnum);
    if (atttup === null) {
      throw elog(21, $c, 15238, 'dropconstraint_internal')("cache lookup failed for attribute %d of relation %u", attnum, rel.rd_id);
    }
    attForm = FormData_pg_attribute.of(GETSTRUCT(atttup));
    if (attForm.attidentity !== 0 /* \x0 */) {
      throw ereport(21, $c, 15242, 'dropconstraint_internal')(errcode(325), errmsg("column \"%s\" of relation \"%s\" is an identity column", get_attname(rel.rd_id, attnum, false), rel.rd_rel.relname.data));
    }
    // All good -- reset attnotnull if needed
    if (attForm.attnotnull) {
      attForm.attnotnull = false;
      CatalogTupleUpdate(attrel, atttup.t_self, atttup);
    }
    table_close(attrel, RowExclusiveLock);
  }
  is_no_inherit_constraint = con.connoinherit;
  // If it's a foreign-key constraint, we'd better lock the referenced table
  // and check that that's not in use, just as we've already done for the
  // constrained table (else we might, eg, be dropping a trigger that has
  // unfired events).  But we can/must skip that in the self-referential
  // case.
  if (con.contype === CONSTRAINT_FOREIGN && con.confrelid !== rel.rd_id) {
    let frel: RelationData = null;
    // Must match lock taken by RemoveTriggerById:
    frel = table_open(con.confrelid, AccessExclusiveLock);
    CheckAlterTableIsSafe(frel);
    table_close(frel, NoLock);
  }
  const conobj = new ObjectAddress();
  // Perform the actual constraint deletion
  conobj.classId = 2606;
  conobj.objectId = con.oid;
  conobj.objectSubId = 0;
  performDeletion(conobj, behavior, 0);
  // For partitioned tables, non-CHECK, non-NOT-NULL inherited constraints
  // are dropped via the dependency mechanism, so we're done here.
  if (con.contype !== CONSTRAINT_CHECK && con.contype !== CONSTRAINT_NOTNULL && rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    table_close(conrel, RowExclusiveLock);
    return conobj;
  }
  // Propagate to children as appropriate.  Unlike most other ALTER
  // routines, we have to do this one level of recursion at a time; we can't
  // use find_all_inheritors to do it in one pass.
  if (!is_no_inherit_constraint) {
    children = find_inheritance_children(rel.rd_id, lockmode);
  } else {
    children = null;
  }
  {
    let childrelid: Oid = 0;
    let childrelid__outerloop: Oid = 1;
    for (; childrelid__outerloop; childrelid__outerloop = 0) {
      for (let childrelid__state = { l: children, i: 0 } as ForEachState; childrelid__state.l !== null && childrelid__state.i < childrelid__state.l.length && (childrelid = ListCell.at(childrelid__state.l.elements, childrelid__state.i).oid_value, true); childrelid__state.i++) {
        let childrel: RelationData = null;
        let tuple: HeapTupleData = null;
        let childcon: FormData_pg_constraint = null;
        // find_inheritance_children already got lock
        childrel = table_open(childrelid, NoLock);
        CheckAlterTableIsSafe(childrel);
        // We search for not-null constraints by column name, and others by
        // constraint name.
        if (con.contype === CONSTRAINT_NOTNULL) {
          tuple = findNotNullConstraint(childrelid, colname);
          if (tuple === null) {
            throw elog(21, $c, 15325, 'dropconstraint_internal')("cache lookup failed for not-null constraint on column \"%s\" of relation %u", colname, childrel.rd_id);
          }
        } else {
          let scan: SysScanDescData = null;
          const skey = allocArray(ScanKeyData, 3);
          ScanKeyInit(skey[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(childrelid));
          ScanKeyInit(skey[1], Anum_pg_constraint_contypid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(InvalidOid));
          ScanKeyInit(skey[2], Anum_pg_constraint_conname, BTEqualStrategyNumber, F_NAMEEQ, CStringGetDatum(constrName));
          scan = systable_beginscan(conrel, ConstraintRelidTypidNameIndexId, true, null, 3, firstOf(skey));
          // There can only be one, so no need to loop
          tuple = systable_getnext(scan);
          if (tuple === null) {
            throw ereport(21, $c, 15350, 'dropconstraint_internal')(errcode(67137668), errmsg("constraint \"%s\" of relation \"%s\" does not exist", constrName, childrel.rd_rel.relname.data));
          }
          tuple = heap_copytuple(tuple);
          systable_endscan(scan);
        }
        childcon = FormData_pg_constraint.of(GETSTRUCT(tuple));
        // Right now only CHECK and not-null constraints can be inherited
        if (childcon.contype !== CONSTRAINT_CHECK && childcon.contype !== CONSTRAINT_NOTNULL) {
          throw elog(21, $c, 15364, 'dropconstraint_internal')("inherited constraint is not a CHECK or not-null constraint");
        }
        if (childcon.coninhcount <= 0) {
          // shouldn't happen
          throw elog(21, $c, 15367, 'dropconstraint_internal')("relation %u has non-inherited constraint \"%s\"", childrelid, childcon.conname.data);
        }
        if (recurse) {
          // If the child constraint has other definition sources, just
          // decrement its inheritance count; if not, recurse to delete it.
          if (childcon.coninhcount === 1 && !childcon.conislocal) {
            // Time to delete this child constraint, too
            dropconstraint_internal(childrel, tuple, behavior, recurse, true, missing_ok, lockmode);
          } else {
            // Child constraint must survive my deletion
            childcon.coninhcount--;
            CatalogTupleUpdate(conrel, tuple.t_self, tuple);
            // Make update visible
            CommandCounterIncrement();
          }
        } else {
          // If we were told to drop ONLY in this table (no recursion) and
          // there are no further parents for this constraint, we need to
          // mark the inheritors' constraints as locally defined rather than
          // inherited.
          childcon.coninhcount--;
          if (childcon.coninhcount === 0) {
            childcon.conislocal = true;
          }
          CatalogTupleUpdate(conrel, tuple.t_self, tuple);
          // Make update visible
          CommandCounterIncrement();
        }
        heap_freetuple(tuple);
        table_close(childrel, NoLock);
      }
    }
  }
  table_close(conrel, RowExclusiveLock);
  return conobj;
}

/**
 * ALTER COLUMN TYPE
 *
 * Unlike other subcommand types, we do parse transformation for ALTER COLUMN
 * TYPE during phase 1 --- the AlterTableCmd passed in here is already
 * transformed (and must be, because we rely on some transformed fields).
 *
 * The point of this is that the execution of all ALTER COLUMN TYPEs for a
 * table will be done "in parallel" during phase 3, so all the USING
 * expressions should be parsed assuming the original column types.  Also,
 * this allows a USING expression to refer to a field that will be dropped.
 *
 * To make this work safely, AT_PASS_DROP then AT_PASS_ALTER_TYPE must be
 * the first two execution steps in phase 2; they must not see the effects
 * of any other subcommand types, since the USING expressions are parsed
 * against the unmodified table's state.
 */
export function ATPrepAlterColumnType(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, recurse: boolean, recursing: boolean, cmd: AlterTableCmd, lockmode: LOCKMODE, context: AlterTableUtilityContext): void {
  const colName: Ptr = cmd.name;
  const def: ColumnDef = cmd.def as any as ColumnDef;
  const typeName: TypeName = def.typeName;
  let transform: Node = def.cooked_default;
  let tuple: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  const targettype = [0];
  const targettypmod = [0];
  let targetcollid: Oid = 0;
  let newval: NewColumnValue = null;
  const pstate: ParseState = make_parsestate(null);
  let aclresult: AclResult = 0;
  const is_expr = [false];
  pstate.p_sourcetext = context.queryString;
  if (rel.rd_rel.reloftype !== 0 && !recursing) {
    throw ereport(21, $c, 15463, 'ATPrepAlterColumnType')(errcode(151027844), errmsg("cannot alter column type of typed table"), parser_errposition(pstate, def.location));
  }
  // lookup the attribute so we can check inheritance status
  tuple = SearchSysCacheAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 15471, 'ATPrepAlterColumnType')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data), parser_errposition(pstate, def.location));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = attTup.attnum;
  // Can't alter a system attribute
  if (attnum <= 0) {
    throw ereport(21, $c, 15481, 'ATPrepAlterColumnType')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName), parser_errposition(pstate, def.location));
  }
  // Cannot specify USING when altering type of a generated column, because
  // that would violate the generation expression.
  if (attTup.attgenerated !== 0 && def.cooked_default !== null) {
    throw ereport(21, $c, 15491, 'ATPrepAlterColumnType')(errcode(17064068), errmsg("cannot specify USING when altering type of generated column"), errdetail("Column \"%s\" is a generated column.", colName), parser_errposition(pstate, def.location));
  }
  // Don't alter inherited columns.  At outer level, there had better not be
  // any inherited definition; when recursing, we assume this was checked at
  // the parent level (see below).
  if (attTup.attinhcount > 0 && !recursing) {
    throw ereport(21, $c, 15503, 'ATPrepAlterColumnType')(errcode(101056644), errmsg("cannot alter inherited column \"%s\"", colName), parser_errposition(pstate, def.location));
  }
  // Don't alter columns used in the partition key
  if (has_partition_attrs(rel, bms_make_singleton(attnum - FirstLowInvalidHeapAttributeNumber), is_expr)) {
    throw ereport(21, $c, 15512, 'ATPrepAlterColumnType')(errcode(101056644), errmsg("cannot alter column \"%s\" because it is part of the partition key of relation \"%s\"", colName, rel.rd_rel.relname.data), parser_errposition(pstate, def.location));
  }
  // Look up the target type
  typenameTypeIdAndMod(pstate, typeName, targettype, targettypmod);
  aclresult = object_aclcheck(TypeRelationId, targettype[0], GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, targettype[0]);
  }
  // And the collation
  targetcollid = GetColumnDefCollation(pstate, def, targettype[0]);
  // make sure datatype is legal for a column
  CheckAttributeType(colName, targettype[0], targetcollid, list_make1_impl(T_OidList, list_make_oid_cell(rel.rd_rel.reltype)), attTup.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL ? CHKATYPE_IS_VIRTUAL : 0);
  if (attTup.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
    // do nothing
  } else if (tab.relkind === RELKIND_RELATION || tab.relkind === RELKIND_PARTITIONED_TABLE) {
    // Set up an expression to transform the old data value to the new
    // type. If a USING option was given, use the expression as
    // transformed by transformAlterTableStmt, else just take the old
    // value and try to coerce it.  We do this first so that type
    // incompatibility can be detected before we waste effort, and because
    // we need the expression to be parsed against the original table row
    // type.
    if (transform === null) {
      transform = makeVar(1, attnum, attTup.atttypid, attTup.atttypmod, attTup.attcollation, 0) as any as Node;
    }
    transform = coerce_to_target_type(pstate, transform, exprType(transform), targettype[0], targettypmod[0], COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
    if (transform === null) {
      // error text depends on whether USING was specified or not
      if (def.cooked_default !== null) {
        throw ereport(21, $c, 15567, 'ATPrepAlterColumnType')(errcode(67141764), errmsg("result of USING clause for column \"%s\" cannot be cast automatically to type %s", colName, format_type_be(targettype[0])), errhint("You might need to add an explicit cast."));
      } else {
        throw ereport(21, $c, 15574, 'ATPrepAlterColumnType')(errcode(67141764), errmsg("column \"%s\" cannot be cast automatically to type %s", colName, format_type_be(targettype[0])), attTup.attgenerated === 0 ? errhint("You might need to specify \"USING %s::%s\".", quote_identifier(colName), format_type_with_typemod(targettype[0], targettypmod[0])) : 0);
      }
      // translator: USING is SQL, don't translate it
    }
    // Fix collations after all else
    assign_expr_collations(pstate, transform);
    // Expand virtual generated columns in the expr.
    transform = expand_generated_columns_in_expr(transform, rel, 1);
    // Plan the expr now so we can accurately assess the need to rewrite.
    transform = expression_planner(transform as any as Expr) as any as Node;
    // Add a work queue item to make ATRewriteTable update the column
    // contents.
    newval = new NewColumnValue();
    newval.attnum = attnum;
    newval.expr = transform as any as Expr;
    newval.is_generated = false;
    tab.newvals = lappend(tab.newvals, newval);
    if (ATColumnChangeRequiresRewrite(transform, attnum)) {
      tab.rewrite |= AT_REWRITE_COLUMN_REWRITE;
    }
  } else if (transform) {
    throw ereport(21, $c, 15609, 'ATPrepAlterColumnType')(errcode(151027844), errmsg("\"%s\" is not a table", rel.rd_rel.relname.data));
  }
  if (!(tab.relkind === 114 /* 'r' */ || tab.relkind === 105 /* 'i' */ || tab.relkind === 83 /* 'S' */ || tab.relkind === 116 /* 't' */ || tab.relkind === 109 /* 'm' */) || attTup.attgenerated === ATTRIBUTE_GENERATED_VIRTUAL) {
    // For relations or columns without storage, do this check now.
    // Regular tables will check it later when the table is being
    // rewritten.
    find_composite_type_dependencies(rel.rd_rel.reltype, rel, null);
  }
  ReleaseSysCache(tuple);
  // Recurse manually by queueing a new command for each child, if
  // necessary. We cannot apply ATSimpleRecursion here because we need to
  // remap attribute numbers in the USING expression, if any.
  //
  // If we are told not to recurse, there had better not be any child
  // tables; else the alter would put them out of step.
  if (recurse) {
    const relid: Oid = rel.rd_id;
    let child_oids: List = null;
    const child_numparents = [null] as Arr<List>;
    let lo: ListCell = null;
    let li: ListCell = null;
    child_oids = find_all_inheritors(relid, lockmode, child_numparents);
    // find_all_inheritors does the recursive search of the inheritance
    // hierarchy, so all we have to do is process all of the relids in the
    // list that it returns.
    for (let lo__state = { l1: child_oids, l2: child_numparents[0], i: 0 } as ForBothState; (lo = lo__state.l1 !== null && lo__state.i < lo__state.l1.length ? ListCell.at(lo__state.l1.elements, lo__state.i) : null, li = lo__state.l2 !== null && lo__state.i < lo__state.l2.length ? ListCell.at(lo__state.l2.elements, lo__state.i) : null, lo !== null && li !== null); lo__state.i++) {
      const childrelid: Oid = lo.oid_value;
      const numparents: number = li.int_value;
      let childrel: RelationData = null;
      let childtuple: HeapTupleData = null;
      let childattTup: FormData_pg_attribute = null;
      if (childrelid === relid) {
        continue;
      }
      // find_all_inheritors already got lock
      childrel = relation_open(childrelid, NoLock);
      CheckAlterTableIsSafe(childrel);
      // Verify that the child doesn't have any inherited definitions of
      // this column that came from outside this inheritance hierarchy.
      // (renameatt makes a similar test, though in a different way
      // because of its different recursion mechanism.)
      childtuple = SearchSysCacheAttName(childrel.rd_id, colName);
      if (childtuple === null) {
        throw ereport(21, $c, 15674, 'ATPrepAlterColumnType')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, childrel.rd_rel.relname.data));
      }
      childattTup = FormData_pg_attribute.of(GETSTRUCT(childtuple));
      if (childattTup.attinhcount > numparents) {
        throw ereport(21, $c, 15681, 'ATPrepAlterColumnType')(errcode(101056644), errmsg("cannot alter inherited column \"%s\" of relation \"%s\"", colName, childrel.rd_rel.relname.data));
      }
      ReleaseSysCache(childtuple);
      // Remap the attribute numbers.  If no USING expression was
      // specified, there is no need for this step.
      if (def.cooked_default) {
        let attmap: AttrMap = null;
        const found_whole_row = [false];
        // create a copy to scribble on
        cmd = copyObjectImpl(cmd);
        attmap = build_attrmap_by_name(childrel.rd_att, rel.rd_att, false);
        (cmd.def as any as ColumnDef).cooked_default = map_variable_attnos(def.cooked_default, 1, 0, attmap, InvalidOid, found_whole_row);
        if (found_whole_row[0]) {
          throw ereport(21, $c, 15709, 'ATPrepAlterColumnType')(errcode(1088), errmsg("cannot convert whole-row table reference"), errdetail("USING expression contains a whole-row table reference."));
        }
        pfree(attmap);
      }
      ATPrepCmd(wqueue, childrel, cmd, false, true, lockmode, context);
      relation_close(childrel, NoLock);
    }
  } else if (!recursing && find_inheritance_children(rel.rd_id, NoLock) !== null) {
    throw ereport(21, $c, 15721, 'ATPrepAlterColumnType')(errcode(101056644), errmsg("type of inherited column \"%s\" must be changed in child tables too", colName));
  }
  if (tab.relkind === RELKIND_COMPOSITE_TYPE) {
    ATTypedTableRecursion(wqueue, rel, cmd, lockmode, context);
  }
}

/**
 * When the data type of a column is changed, a rewrite might not be required
 * if the new type is sufficiently identical to the old one, and the USING
 * clause isn't trying to insert some other value.  It's safe to skip the
 * rewrite in these cases:
 *
 * - the old type is binary coercible to the new type
 * - the new type is an unconstrained domain over the old type
 * - {NEW,OLD} or {OLD,NEW} is {timestamptz,timestamp} and the timezone is UTC
 *
 * In the case of a constrained domain, we could get by with scanning the
 * table and checking the constraint rather than actually rewriting it, but we
 * don't currently try to do that.
 */
export function ATColumnChangeRequiresRewrite(expr: Node, varattno: AttrNumber): boolean {
  for (;;) {
    // only one varno, so no need to check that
    if (expr.type === T_Var && (expr as any as Var).varattno === varattno) {
      return false;
    } else if (expr.type === T_RelabelType) {
      expr = (expr as any as RelabelType).arg as any as Node;
    } else if (expr.type === T_CoerceToDomain) {
      const d: CoerceToDomain = expr as any as CoerceToDomain;
      if (DomainHasConstraints(d.resulttype, null)) {
        return true;
      }
      expr = d.arg as any as Node;
    } else if (expr.type === T_FuncExpr) {
      const f: FuncExpr = expr as any as FuncExpr;
      switch (f.funcid) {
        case F_TIMESTAMPTZ_TIMESTAMP:
        case F_TIMESTAMP_TIMESTAMPTZ:
          if (TimestampTimestampTzRequiresRewrite()) {
            return true;
          } else {
            expr = list_nth_cell(f.args, 0).ptr_value;
          }
          break;
        default:
          return true;
      }
    } else {
      return true;
    }
  }
}

/**
 * ALTER COLUMN .. SET DATA TYPE
 *
 * Return the address of the modified column.
 */
export function ATExecAlterColumnType(tab: AlteredTableInfo, rel: RelationData, cmd: AlterTableCmd, lockmode: LOCKMODE): ObjectAddress {
  const colName: Ptr = cmd.name;
  const def: ColumnDef = cmd.def as any as ColumnDef;
  const typeName: TypeName = def.typeName;
  let heapTup: HeapTupleData = null;
  let attTup: FormData_pg_attribute = null;
  let attOldTup: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let typeTuple: HeapTupleData = null;
  let tform: FormData_pg_type = null;
  let targettype: Oid = 0;
  const targettypmod = [0];
  let targetcollid: Oid = 0;
  let defaultexpr: Node = null;
  let attrelation: RelationData = null;
  let depRel: RelationData = null;
  let scan: SysScanDescData = null;
  let depTup: HeapTupleData = null;
  let attversion: XLogRecPtr = InvalidXLogRecPtr;
  // Clear all the missing values if we're rewriting the table, since this
  // renders them pointless.
  if (tab.rewrite) {
    let newrel: RelationData = null;
    newrel = table_open(rel.rd_id, NoLock);
    RelationClearMissing(newrel);
    relation_close(newrel, NoLock);
    // make sure we don't conflict with later attribute modifications
    CommandCounterIncrement();
  }
  attrelation = table_open(AttributeRelationId, RowExclusiveLock);
  // Look up the target column
  heapTup = SearchSysCacheCopyAttName(rel.rd_id, colName);
  if (heapTup === null) { // shouldn't happen
    throw ereport(21, $c, 15836, 'ATExecAlterColumnType')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  attTup = FormData_pg_attribute.of(GETSTRUCT(heapTup));
  attnum = attTup.attnum;
  attOldTup = TupleDescAttr(tab.oldDesc, attnum - 1);
  // Check for multiple ALTER TYPE on same column --- can't cope
  if (attTup.atttypid !== attOldTup.atttypid || attTup.atttypmod !== attOldTup.atttypmod) {
    throw ereport(21, $c, 15847, 'ATExecAlterColumnType')(errcode(1088), errmsg("cannot alter type of column \"%s\" twice", colName));
  }
  // Look up the target type (should not fail, since prep found it)
  typeTuple = typenameType(null, typeName, targettypmod);
  tform = FormData_pg_type.of(GETSTRUCT(typeTuple));
  targettype = tform.oid;
  // And the collation
  targetcollid = GetColumnDefCollation(null, def, targettype);
  // If there is a default expression for the column, get it and ensure we
  // can coerce it to the new datatype.  (We must do this before changing
  // the column type, because build_column_default itself will try to
  // coerce, and will not issue the error message we want if it fails.)
  //
  // We remove any implicit coercion steps at the top level of the old
  // default expression; this has been agreed to satisfy the principle of
  // least surprise.  (The conversion to the new column type should act like
  // it started from what the user sees as the stored expression, and the
  // implicit coercions aren't going to be shown.)
  if (attTup.atthasdef) {
    defaultexpr = build_column_default(rel, attnum);
    defaultexpr = strip_implicit_coercions(defaultexpr);
    defaultexpr = coerce_to_target_type(null, defaultexpr, exprType(defaultexpr), targettype, targettypmod[0], COERCION_ASSIGNMENT, COERCE_IMPLICIT_CAST, -1);
    // no UNKNOWN params
    if (defaultexpr === null) {
      if (attTup.attgenerated) {
        throw ereport(21, $c, 15885, 'ATExecAlterColumnType')(errcode(67141764), errmsg("generation expression for column \"%s\" cannot be cast automatically to type %s", colName, format_type_be(targettype)));
      } else {
        throw ereport(21, $c, 15890, 'ATExecAlterColumnType')(errcode(67141764), errmsg("default for column \"%s\" cannot be cast automatically to type %s", colName, format_type_be(targettype)));
      }
    }
  } else {
    defaultexpr = null;
  }
  // Find everything that depends on the column (constraints, indexes, etc),
  // and record enough information to let us recreate the objects.
  //
  // The actual recreation does not happen here, but only after we have
  // performed all the individual ALTER TYPE operations.  We have to save
  // the info before executing ALTER TYPE, though, else the deparser will
  // get confused.
  RememberAllDependentForRebuilding(tab, AT_AlterColumnType, rel, attnum, colName);
  // Now scan for dependencies of this column on other things.  The only
  // things we should find are the dependency on the column datatype and
  // possibly a collation dependency.  Those can be removed.
  depRel = table_open(DependRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_depend_classid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_objid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  ScanKeyInit(key[2], Anum_pg_depend_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(attnum));
  scan = systable_beginscan(depRel, DependDependerIndexId, true, null, 3, firstOf(key));
  while ((depTup = systable_getnext(scan)) !== null) {
    const foundDep: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(depTup));
    const foundObject = new ObjectAddress();
    foundObject.classId = foundDep.refclassid;
    foundObject.objectId = foundDep.refobjid;
    foundObject.objectSubId = foundDep.refobjsubid;
    if (foundDep.deptype !== DEPENDENCY_NORMAL) {
      throw elog(21, $c, 15943, 'ATExecAlterColumnType')("found unexpected dependency type '%c'", foundDep.deptype);
    }
    if (!(foundDep.refclassid === TypeRelationId && foundDep.refobjid === attTup.atttypid) && !(foundDep.refclassid === CollationRelationId && foundDep.refobjid === attTup.attcollation)) {
      throw elog(21, $c, 15949, 'ATExecAlterColumnType')("found unexpected dependency for column: %s", getObjectDescription(foundObject, false));
    }
    CatalogTupleDelete(depRel, depTup.t_self);
  }
  systable_endscan(scan);
  table_close(depRel, RowExclusiveLock);
  // Here we go --- change the recorded column type and collation.  (Note
  // heapTup is a copy of the syscache entry, so okay to scribble on.) First
  // fix up the missing value if any.
  if (attTup.atthasmissing) {
    const missingval: Datum[] = [0];
    const missingNull = [false];
    // if rewrite is true the missing value should already be cleared
    // Get the missing value datum
    missingval[0] = heap_getattr(heapTup, Anum_pg_attribute_attmissingval, attrelation.rd_att, missingNull);
    // if it's a null array there is nothing to do
    if (!missingNull[0]) {
      // Get the datum out of the array and repack it in a new array
      // built with the new type data. We assume that since the table
      // doesn't need rewriting, the actual Datum doesn't need to be
      // changed, only the array metadata.
      const one = [1];
      const isNull = [false];
      let newTup: HeapTupleData = null;
      missingval[0] = array_get_element(missingval[0], 1, one, 0, attTup.attlen, attTup.attbyval, attTup.attalign, isNull);
      missingval[0] = construct_array(missingval, 1, targettype, tform.typlen, tform.typbyval, tform.typalign) ?? 0;
      const valuesAtt = padArray(newArray<Datum>(25, 0), [0]);
      valuesAtt[Anum_pg_attribute_attmissingval - 1] = missingval[0];
      const replacesAtt = padArray(newArray(25, false), [false]);
      replacesAtt[Anum_pg_attribute_attmissingval - 1] = true;
      const nullsAtt = padArray(newArray(25, false), [false]);
      nullsAtt[Anum_pg_attribute_attmissingval - 1] = false;
      newTup = heap_modify_tuple(heapTup, attrelation.rd_att, valuesAtt, nullsAtt, replacesAtt);
      heap_freetuple(heapTup);
      heapTup = newTup;
      attTup = FormData_pg_attribute.of(GETSTRUCT(heapTup));
    }
  }
  attTup.atttypid = targettype;
  attTup.atttypmod = targettypmod[0];
  attTup.attcollation = targetcollid;
  if (list_length(typeName.arrayBounds) > PG_INT16_MAX) {
    throw ereport(21, $c, 16027, 'ATExecAlterColumnType')(errcode(261), errmsg("too many array dimensions"));
  }
  attTup.attndims = toInt16(list_length(typeName.arrayBounds));
  attTup.attlen = tform.typlen;
  attTup.attbyval = tform.typbyval;
  attTup.attalign = tform.typalign;
  attTup.attstorage = tform.typstorage;
  attTup.attcompression = InvalidCompressionMethod;
  // Update the version of this attribute. Together with the update of the
  // version of following attributes (see SetAttributeVersions() call
  // below), this prevents old datums containing this, or a following
  // attribute, from being decoded - that would be unsafe.  See
  // src/backend/catalog/README.attver.md for details.
  //
  // This has to be done as part of the same command as the
  // CatalogTupleUpdate() for the type change, the row is not going to be
  // visible for a separate update before a CommandCounterIncrement(), and
  // we don't want to do the CommandCounterIncrement() before having updated
  // the versions of the subsequent columns, as that would be an
  // inconsistent view of the catalog.  It also would trigger unnecessarily
  // many cache entry rebuilds.
  //
  // NB: We could potentially skip increasing the version in a few cases,
  // e.g. changes with the same (or a binary coercible) source & target
  // type. But at the moment we don't allow such changes if there are
  // existing composite datums in the catalog, so avoiding the version bump
  // to protect non-catalog datums doesn't really seem worthwhile (note that
  // we can't rely on ATColumnChangeRequiresRewrite() having run).
  //
  // XXX: This would look a lot better if we made surrounding code also use
  // heap_modify_tuple(), given that we have very similar code above for
  // atthasmissing.
  if (HasVersionedAttributes(rel)) {
    let newTup: HeapTupleData = null;
    attversion = GetNextAttributeVersion();
    newTup = SetAttributeVersionInTuple(attrelation, heapTup, attversion);
    heap_freetuple(heapTup);
    heapTup = newTup;
    attTup = FormData_pg_attribute.of(GETSTRUCT(heapTup));
  }
  ReleaseSysCache(typeTuple);
  CatalogTupleUpdate(attrelation, heapTup.t_self, heapTup);
  // Update version of all following columns (if any). See comment above
  // SetAttributeVersionInTuple() call for details.
  if (HasVersionedAttributes(rel) && attnum + 1 <= rel.rd_rel.relnatts) {
    SetAttributeVersions(rel, toInt16(attnum + 1), attversion);
  }
  table_close(attrelation, RowExclusiveLock);
  // Install dependencies on new datatype and collation
  add_column_datatype_dependency(rel.rd_id, attnum, targettype);
  add_column_collation_dependency(rel.rd_id, attnum, targetcollid);
  // Drop any pg_statistic entry for the column, since it's now wrong type
  RemoveStatistics(rel.rd_id, attnum);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attnum, 0, false);
  }
  // Update the default, if present, by brute force --- remove and re-add
  // the default.  Probably unsafe to take shortcuts, since the new version
  // may well have additional dependencies.  (It's okay to do this now,
  // rather than after other ALTER TYPE commands, since the default won't
  // depend on other column types.)
  if (defaultexpr) {
    // If it's a GENERATED default, drop its dependency records, in
    // particular its INTERNAL dependency on the column, which would
    // otherwise cause dependency.c to refuse to perform the deletion.
    if (attTup.attgenerated) {
      const attrdefoid: Oid = GetAttrDefaultOid(rel.rd_id, attnum);
      if (attrdefoid === 0) {
        throw elog(21, $c, 16123, 'ATExecAlterColumnType')("could not find attrdef tuple for relation %u attnum %d", rel.rd_id, attnum);
      }
      deleteDependencyRecordsFor(AttrDefaultRelationId, attrdefoid, false);
    }
    // Make updates-so-far visible, particularly the new pg_attribute row
    // which will be updated again.
    CommandCounterIncrement();
    // We use RESTRICT here for safety, but at present we do not expect
    // anything to depend on the default.
    RemoveAttrDefault(rel.rd_id, attnum, DROP_RESTRICT, true, true);
    StoreAttrDefault(rel, attnum, defaultexpr, true);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  // Cleanup
  heap_freetuple(heapTup);
  return address;
}

/**
 * Subroutine for ATExecAlterColumnType and ATExecSetExpression: Find everything
 * that depends on the column (constraints, indexes, etc), and record enough
 * information to let us recreate the objects.
 */
export function RememberAllDependentForRebuilding(tab: AlteredTableInfo, subtype: AlterTableType, rel: RelationData, attnum: AttrNumber, colName: Ptr): void {
  let depRel: RelationData = null;
  let scan: SysScanDescData = null;
  let depTup: HeapTupleData = null;
  depRel = table_open(DependRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  ScanKeyInit(key[2], Anum_pg_depend_refobjsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(attnum));
  scan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 3, firstOf(key));
  while ((depTup = systable_getnext(scan)) !== null) {
    const foundDep: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(depTup));
    const foundObject = new ObjectAddress();
    foundObject.classId = foundDep.classid;
    foundObject.objectId = foundDep.objid;
    foundObject.objectSubId = foundDep.objsubid;
    switch (foundObject.classId) {
      case RelationRelationId:
        {
          const relKind: number = get_rel_relkind(foundObject.objectId);
          if (relKind === RELKIND_INDEX || relKind === RELKIND_PARTITIONED_INDEX) {
            RememberIndexForRebuilding(foundObject.objectId, tab);
          } else if (relKind === RELKIND_SEQUENCE) {
            // This must be a SERIAL column's sequence.  We need
            // not do anything to it.
          } else {
            // Not expecting any other direct dependencies...
            throw elog(21, $c, 16219, 'RememberAllDependentForRebuilding')("unexpected object depending on column: %s", getObjectDescription(foundObject, false));
          }
          break;
        }
      case ConstraintRelationId:
        RememberConstraintForRebuilding(foundObject.objectId, tab);
        break;
      case ProcedureRelationId:
        // A new-style SQL function can depend on a column, if that
        // column is referenced in the parsed function body.  Ideally
        // we'd automatically update the function by deparsing and
        // reparsing it, but that's risky and might well fail anyhow.
        // FIXME someday.
        //
        // This is only a problem for AT_AlterColumnType, not
        // AT_SetExpression.
        if (subtype === AT_AlterColumnType) {
          throw ereport(21, $c, 16243, 'RememberAllDependentForRebuilding')(errcode(1088), errmsg("cannot alter type of a column used by a function or procedure"), errdetail("%s depends on column \"%s\".", getObjectDescription(foundObject, false), colName));
        }
        break;
      case RewriteRelationId:
        // View/rule bodies have pretty much the same issues as
        // function bodies.  FIXME someday.
        if (subtype === AT_AlterColumnType) {
          throw ereport(21, $c, 16258, 'RememberAllDependentForRebuilding')(errcode(1088), errmsg("cannot alter type of a column used by a view or rule"), errdetail("%s depends on column \"%s\".", getObjectDescription(foundObject, false), colName));
        }
        break;
      case TriggerRelationId:
        // A trigger can depend on a column because the column is
        // specified as an update target, or because the column is
        // used in the trigger's WHEN condition.  The first case would
        // not require any extra work, but the second case would
        // require updating the WHEN expression, which has the same
        // issues as above.  Since we can't easily tell which case
        // applies, we punt for both.  FIXME someday.
        if (subtype === AT_AlterColumnType) {
          throw ereport(21, $c, 16278, 'RememberAllDependentForRebuilding')(errcode(1088), errmsg("cannot alter type of a column used in a trigger definition"), errdetail("%s depends on column \"%s\".", getObjectDescription(foundObject, false), colName));
        }
        break;
      case PolicyRelationId:
        // A policy can depend on a column because the column is
        // specified in the policy's USING or WITH CHECK qual
        // expressions.  It might be possible to rewrite and recheck
        // the policy expression, but punt for now.  It's certainly
        // easy enough to remove and recreate the policy; still, FIXME
        // someday.
        if (subtype === AT_AlterColumnType) {
          throw ereport(21, $c, 16297, 'RememberAllDependentForRebuilding')(errcode(1088), errmsg("cannot alter type of a column used in a policy definition"), errdetail("%s depends on column \"%s\".", getObjectDescription(foundObject, false), colName));
        }
        break;
      case AttrDefaultRelationId:
        {
          const col = GetAttrDefaultColumnAddress(foundObject.objectId);
          if (col.objectId === rel.rd_id && col.objectSubId === attnum) {
            // Ignore the column's own default expression.  The
            // caller deals with it.
          } else {
            // This must be a reference from the expression of a
            // generated column elsewhere in the same table.
            // Changing the type/generated expression of a column
            // that is used by a generated column is not allowed
            // by SQL standard, so just punt for now.  It might be
            // doable with some thinking and effort.
            if (subtype === AT_AlterColumnType) {
              throw ereport(21, $c, 16328, 'RememberAllDependentForRebuilding')(errcode(1088), errmsg("cannot alter type of a column used by a generated column"), errdetail("Column \"%s\" is used by generated column \"%s\".", colName, get_attname(col.objectId, toInt16(col.objectSubId), false)));
            }
          }
          break;
        }
      case StatisticExtRelationId:
        // Give the extended-stats machinery a chance to fix anything
        // that this column type change would break.
        RememberStatisticsForRebuilding(foundObject.objectId, tab);
        break;
      case PublicationRelRelationId:
        // Column reference in a PUBLICATION ... FOR TABLE ... WHERE
        // clause.  Same issues as above.  FIXME someday.
        if (subtype === AT_AlterColumnType) {
          throw ereport(21, $c, 16356, 'RememberAllDependentForRebuilding')(errcode(1088), errmsg("cannot alter type of a column used by a publication WHERE clause"), errdetail("%s depends on column \"%s\".", getObjectDescription(foundObject, false), colName));
        }
        break;
      default:
        // We don't expect any other sorts of objects to depend on a
        // column.
        throw elog(21, $c, 16370, 'RememberAllDependentForRebuilding')("unexpected object depending on column: %s", getObjectDescription(foundObject, false));
        break;
    }
  }
  systable_endscan(scan);
  table_close(depRel, NoLock);
}

/**
 * Record information about dependencies between objects with whole-row Var
 * references (indexes, check constraints, etc.) and the relation.
 *
 * See also RememberAllDependentForRebuilding, which handles non-whole-row Var
 * references.
 *
 * This function currently applies only to ALTER COLUMN SET EXPRESSION.
 */
export function RememberWholeRowDependentForRebuilding(tab: AlteredTableInfo, subtype: AlterTableType, rel: RelationData): void {
  let pg_constraint: RelationData = null;
  let pg_index: RelationData = null;
  let conscan: SysScanDescData = null;
  let indscan: SysScanDescData = null;
  let constrTuple: HeapTupleData = null;
  let indexTuple: HeapTupleData = null;
  const isnull = [false];
  const skey = new ScanKeyData();
  // Check CHECK constraints with whole-row references first.
  if (rel.rd_att.constr !== null && rel.rd_att.constr.num_check > 0) {
    pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
    ScanKeyInit(skey, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
    conscan = systable_beginscan(pg_constraint, ConstraintRelidTypidNameIndexId, true, null, 1, skey);
    while ((constrTuple = systable_getnext(conscan)) !== null) {
      const conform: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(constrTuple));
      let exprDatum: Datum = 0;
      if (conform.contype !== CONSTRAINT_CHECK) {
        continue;
      }
      exprDatum = heap_getattr(constrTuple, Anum_pg_constraint_conbin, pg_constraint.rd_att, isnull);
      if (isnull[0]) {
        throw elog(21, $c, 16436, 'RememberWholeRowDependentForRebuilding')("null conbin for relation \"%s\"", rel.rd_rel.relname.data);
      } else {
        let exprString: Ptr = null;
        let expr: Node = null;
        const expr_attrs = [null] as Arr<Bitmapset>;
        exprString = text_to_cstring(DatumGetPointer(exprDatum));
        expr = stringToNode(exprString);
        pfree(exprString);
        // Find all attributes referenced
        pull_varattnos(expr, 1, expr_attrs);
        // If the CHECK constraint contains whole-row reference then
        // remember it.
        if (bms_is_member(InvalidAttrNumber - FirstLowInvalidHeapAttributeNumber, expr_attrs[0])) {
          RememberConstraintForRebuilding(conform.oid, tab);
        }
      }
    }
    systable_endscan(conscan);
    table_close(pg_constraint, AccessShareLock);
  }
  // Now check indexes with whole-row references. Prepare to scan pg_index
  // for entries having indrelid matching this relation.
  ScanKeyInit(skey, Anum_pg_index_indrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  pg_index = table_open(IndexRelationId, AccessShareLock);
  indscan = systable_beginscan(pg_index, IndexIndrelidIndexId, true, null, 1, skey);
  while ((indexTuple = systable_getnext(indscan)) !== null) {
    const index: FormData_pg_index = FormData_pg_index.of(GETSTRUCT(indexTuple));
    let exprDatum: Datum = 0;
    exprDatum = heap_getattr(indexTuple, Anum_pg_index_indexprs, pg_index.rd_att, isnull);
    if (!isnull[0]) {
      let exprString: Ptr = null;
      let expr: Node = null;
      const expr_attrs = [null] as Arr<Bitmapset>;
      exprString = text_to_cstring(DatumGetPointer(exprDatum));
      expr = stringToNode(exprString);
      pfree(exprString);
      // Find all attributes referenced
      pull_varattnos(expr, 1, expr_attrs);
      // If the index expression contains a whole-row reference then
      // remember it.
      if (bms_is_member(InvalidAttrNumber - FirstLowInvalidHeapAttributeNumber, expr_attrs[0])) {
        RememberIndexForRebuilding(index.indexrelid, tab);
        continue;
      }
    }
    exprDatum = heap_getattr(indexTuple, Anum_pg_index_indpred, pg_index.rd_att, isnull);
    if (!isnull[0]) {
      let exprString: Ptr = null;
      let expr: Node = null;
      const expr_attrs = [null] as Arr<Bitmapset>;
      exprString = text_to_cstring(DatumGetPointer(exprDatum));
      expr = stringToNode(exprString);
      pfree(exprString);
      // Find all attributes referenced
      pull_varattnos(expr, 1, expr_attrs);
      // If the index predicate expression contains a whole-row
      // reference then remember it.
      if (bms_is_member(InvalidAttrNumber - FirstLowInvalidHeapAttributeNumber, expr_attrs[0])) {
        RememberIndexForRebuilding(index.indexrelid, tab);
      }
    }
  }
  systable_endscan(indscan);
  table_close(pg_index, AccessShareLock);
}

/**
 * Subroutine for ATExecAlterColumnType: remember that a replica identity
 * needs to be reset.
 */
export function RememberReplicaIdentityForRebuilding(indoid: Oid, tab: AlteredTableInfo): void {
  if (!get_index_isreplident(indoid)) {
    return;
  }
  if (tab.replicaIdentityIndex) {
    throw elog(21, $c, 16559, 'RememberReplicaIdentityForRebuilding')("relation %u has multiple indexes marked as replica identity", tab.relid);
  }
  tab.replicaIdentityIndex = get_rel_name(indoid);
}

/** Subroutine for ATExecAlterColumnType: remember any clustered index. */
export function RememberClusterOnForRebuilding(indoid: Oid, tab: AlteredTableInfo): void {
  if (!get_index_isclustered(indoid)) {
    return;
  }
  if (tab.clusterOnIndex) {
    throw elog(21, $c, 16574, 'RememberClusterOnForRebuilding')("relation %u has multiple clustered indexes", tab.relid);
  }
  tab.clusterOnIndex = get_rel_name(indoid);
}

/**
 * Subroutine for ATExecAlterColumnType: remember that a constraint needs
 * to be rebuilt (which we might already know).
 */
export function RememberConstraintForRebuilding(conoid: Oid, tab: AlteredTableInfo): void {
  // This de-duplication check is critical for two independent reasons: we
  // mustn't try to recreate the same constraint twice, and if a constraint
  // depends on more than one column whose type is to be altered, we must
  // capture its definition string before applying any of the column type
  // changes.  ruleutils.c will get confused if we ask again later.
  if (!list_member_oid(tab.changedConstraintOids, conoid)) {
    // OK, capture the constraint's existing definition string
    const defstring: Ptr = pg_get_constraintdef_command(conoid);
    let indoid: Oid = 0;
    // It is critical to create not-null constraints ahead of primary key
    // indexes; otherwise, the not-null constraint would be created by the
    // primary key, and the constraint name would be wrong.
    if (get_constraint_type(conoid) === CONSTRAINT_NOTNULL) {
      tab.changedConstraintOids = lcons_oid(conoid, tab.changedConstraintOids);
      tab.changedConstraintDefs = lcons(defstring, tab.changedConstraintDefs);
    } else {
      tab.changedConstraintOids = lappend_oid(tab.changedConstraintOids, conoid);
      tab.changedConstraintDefs = lappend(tab.changedConstraintDefs, defstring);
    }
    // For the index of a constraint, if any, remember if it is used for
    // the table's replica identity or if it is a clustered index, so that
    // ATPostAlterTypeCleanup() can queue up commands necessary to restore
    // those properties.
    indoid = get_constraint_index(conoid);
    if (indoid !== 0) {
      RememberReplicaIdentityForRebuilding(indoid, tab);
      RememberClusterOnForRebuilding(indoid, tab);
    }
  }
}

/**
 * Subroutine for ATExecAlterColumnType: remember that an index needs
 * to be rebuilt (which we might already know).
 */
export function RememberIndexForRebuilding(indoid: Oid, tab: AlteredTableInfo): void {
  // This de-duplication check is critical for two independent reasons: we
  // mustn't try to recreate the same index twice, and if an index depends
  // on more than one column whose type is to be altered, we must capture
  // its definition string before applying any of the column type changes.
  // ruleutils.c will get confused if we ask again later.
  if (!list_member_oid(tab.changedIndexOids, indoid)) {
    // Before adding it as an index-to-rebuild, we'd better see if it
    // belongs to a constraint, and if so rebuild the constraint instead.
    // Typically this check fails, because constraint indexes normally
    // have only dependencies on their constraint.  But it's possible for
    // such an index to also have direct dependencies on table columns,
    // for example with a partial exclusion constraint.
    const conoid: Oid = get_index_constraint(indoid);
    if (conoid !== 0) {
      RememberConstraintForRebuilding(conoid, tab);
    } else {
      // OK, capture the index's existing definition string
      const defstring: Ptr = pg_get_indexdef_string(indoid);
      tab.changedIndexOids = lappend_oid(tab.changedIndexOids, indoid);
      tab.changedIndexDefs = lappend(tab.changedIndexDefs, defstring);
      // Remember if this index is used for the table's replica identity
      // or if it is a clustered index, so that ATPostAlterTypeCleanup()
      // can queue up commands necessary to restore those properties.
      RememberReplicaIdentityForRebuilding(indoid, tab);
      RememberClusterOnForRebuilding(indoid, tab);
    }
  }
}

/**
 * Subroutine for ATExecAlterColumnType: remember that a statistics object
 * needs to be rebuilt (which we might already know).
 */
export function RememberStatisticsForRebuilding(stxoid: Oid, tab: AlteredTableInfo): void {
  // This de-duplication check is critical for two independent reasons: we
  // mustn't try to recreate the same statistics object twice, and if the
  // statistics object depends on more than one column whose type is to be
  // altered, we must capture its definition string before applying any of
  // the type changes. ruleutils.c will get confused if we ask again later.
  if (!list_member_oid(tab.changedStatisticsOids, stxoid)) {
    // OK, capture the statistics object's existing definition string
    const defstring: Ptr = pg_get_statisticsobjdef_string(stxoid);
    let tup: HeapTupleData = null;
    let statext: FormData_pg_statistic_ext = null;
    tup = SearchSysCache1(STATEXTOID, ObjectIdGetDatum(stxoid));
    if (tup === null) { // should not happen
      throw elog(21, $c, 16710, 'RememberStatisticsForRebuilding')("cache lookup failed for statistics object %u", stxoid);
    }
    statext = FormData_pg_statistic_ext.of(GETSTRUCT(tup));
    tab.changedStatisticsOids = lappend_oid(tab.changedStatisticsOids, stxoid);
    tab.changedStatisticsDefs = lappend(tab.changedStatisticsDefs, defstring);
    tab.changedStatisticsOwners = lappend_oid(tab.changedStatisticsOwners, statext.stxowner);
    ReleaseSysCache(tup);
  }
}

/**
 * Cleanup after we've finished all the ALTER TYPE or SET EXPRESSION
 * operations for a particular relation.  We have to drop and recreate all the
 * indexes and constraints that depend on the altered columns.  We do the
 * actual dropping here, but re-creation is managed by adding work queue
 * entries to do those steps later.
 */
export function ATPostAlterTypeCleanup(wqueue: Arr<List>, tab: AlteredTableInfo, lockmode: LOCKMODE): void {
  let objects: ObjectAddresses = null;
  let def_item: ListCell = null;
  let oid_item: ListCell = null;
  let owner_item: ListCell = null;
  // Collect all the constraints and indexes to drop so we can process them
  // in a single call.  That way we don't have to worry about dependencies
  // among them.
  objects = new_object_addresses();
  const obj = new ObjectAddress();
  // Re-parse the index and constraint definitions, and attach them to the
  // appropriate work queue entries.  We do this before dropping because in
  // the case of a constraint on another table, we might not yet have
  // exclusive lock on the table the constraint is attached to, and we need
  // to get that before reparsing/dropping.  (That's possible at least for
  // FOREIGN KEY, CHECK, and EXCLUSION constraints; in non-FK cases it
  // requires a dependency on the target table's composite type in the other
  // table's constraint expressions.)
  //
  // We can't rely on the output of deparsing to tell us which relation to
  // operate on, because concurrent activity might have made the name
  // resolve differently.  Instead, we've got to use the OID of the
  // constraint or index we're processing to figure out which relation to
  // operate on.
  for (let oid_item__state = { l1: tab.changedConstraintOids, l2: tab.changedConstraintDefs, i: 0 } as ForBothState; (oid_item = oid_item__state.l1 !== null && oid_item__state.i < oid_item__state.l1.length ? ListCell.at(oid_item__state.l1.elements, oid_item__state.i) : null, def_item = oid_item__state.l2 !== null && oid_item__state.i < oid_item__state.l2.length ? ListCell.at(oid_item__state.l2.elements, oid_item__state.i) : null, oid_item !== null && def_item !== null); oid_item__state.i++) {
    const oldId: Oid = oid_item.oid_value;
    let tup: HeapTupleData = null;
    let con: FormData_pg_constraint = null;
    let relid: Oid = 0;
    let confrelid: Oid = 0;
    let conislocal: boolean = false;
    tup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(oldId));
    if (tup === null) { // should not happen
      throw elog(21, $c, 16777, 'ATPostAlterTypeCleanup')("cache lookup failed for constraint %u", oldId);
    }
    con = FormData_pg_constraint.of(GETSTRUCT(tup));
    if (con.conrelid !== 0) {
      relid = con.conrelid;
    } else {
      // must be a domain constraint
      relid = get_typ_typrelid(getBaseType(con.contypid));
      if (relid === 0) {
        throw elog(21, $c, 16786, 'ATPostAlterTypeCleanup')("could not identify relation associated with constraint %u", oldId);
      }
    }
    confrelid = con.confrelid;
    conislocal = con.conislocal;
    ReleaseSysCache(tup);
    obj.classId = 2606;
    obj.objectId = oldId;
    obj.objectSubId = 0;
    add_exact_object_address(obj, objects);
    // If the constraint is inherited (only), we don't want to inject a
    // new definition here; it'll get recreated when
    // ATAddCheckNNConstraint recurses from adding the parent table's
    // constraint.  But we had to carry the info this far so that we can
    // drop the constraint below.
    if (!conislocal) {
      continue;
    }
    // When rebuilding another table's constraint that references the
    // table we're modifying, we might not yet have any lock on the other
    // table, so get one now.  We'll need AccessExclusiveLock for the DROP
    // CONSTRAINT step, so there's no value in asking for anything weaker.
    if (relid !== tab.relid) {
      LockRelationOid(relid, AccessExclusiveLock);
    }
    ATPostAlterTypeParse(oldId, relid, confrelid, InvalidOid, def_item.ptr_value, wqueue, lockmode, tab.rewrite !== 0);
  }
  for (let oid_item__state = { l1: tab.changedIndexOids, l2: tab.changedIndexDefs, i: 0 } as ForBothState; (oid_item = oid_item__state.l1 !== null && oid_item__state.i < oid_item__state.l1.length ? ListCell.at(oid_item__state.l1.elements, oid_item__state.i) : null, def_item = oid_item__state.l2 !== null && oid_item__state.i < oid_item__state.l2.length ? ListCell.at(oid_item__state.l2.elements, oid_item__state.i) : null, oid_item !== null && def_item !== null); oid_item__state.i++) {
    const oldId: Oid = oid_item.oid_value;
    let relid: Oid = 0;
    relid = IndexGetRelation(oldId, false);
    // As above, make sure we have lock on the index's table if it's not
    // the same table.
    if (relid !== tab.relid) {
      LockRelationOid(relid, AccessExclusiveLock);
    }
    ATPostAlterTypeParse(oldId, relid, InvalidOid, InvalidOid, def_item.ptr_value, wqueue, lockmode, tab.rewrite !== 0);
    obj.classId = 1259;
    obj.objectId = oldId;
    obj.objectSubId = 0;
    add_exact_object_address(obj, objects);
  }
  // add dependencies for new statistics
  for (let oid_item__state = { l1: tab.changedStatisticsOids, l2: tab.changedStatisticsDefs, l3: tab.changedStatisticsOwners, i: 0 } as ForThreeState; (oid_item = oid_item__state.l1 !== null && oid_item__state.i < oid_item__state.l1.length ? ListCell.at(oid_item__state.l1.elements, oid_item__state.i) : null, def_item = oid_item__state.l2 !== null && oid_item__state.i < oid_item__state.l2.length ? ListCell.at(oid_item__state.l2.elements, oid_item__state.i) : null, owner_item = oid_item__state.l3 !== null && oid_item__state.i < oid_item__state.l3.length ? ListCell.at(oid_item__state.l3.elements, oid_item__state.i) : null, oid_item !== null && def_item !== null && owner_item !== null); oid_item__state.i++) {
    const oldId: Oid = oid_item.oid_value;
    let relid: Oid = 0;
    relid = StatisticsGetRelation(oldId, false);
    // As above, make sure we have lock on the statistics object's table
    // if it's not the same table.  However, we take
    // ShareUpdateExclusiveLock here, aligning with the lock level used in
    // CreateStatistics and RemoveStatisticsById.
    //
    // CAUTION: this should be done after all cases that grab
    // AccessExclusiveLock, else we risk causing deadlock due to needing
    // to promote our table lock.
    if (relid !== tab.relid) {
      LockRelationOid(relid, ShareUpdateExclusiveLock);
    }
    ATPostAlterTypeParse(oldId, relid, InvalidOid, owner_item.oid_value, def_item.ptr_value, wqueue, lockmode, tab.rewrite !== 0);
    obj.classId = 3381;
    obj.objectId = oldId;
    obj.objectSubId = 0;
    add_exact_object_address(obj, objects);
  }
  // Queue up command to restore replica identity index marking
  if (tab.replicaIdentityIndex) {
    const cmd: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
    const subcmd: ReplicaIdentityStmt = makeNode(ReplicaIdentityStmt, T_ReplicaIdentityStmt);
    subcmd.identity_type = REPLICA_IDENTITY_INDEX;
    subcmd.name = tab.replicaIdentityIndex;
    cmd.subtype = AT_ReplicaIdentity;
    cmd.def = subcmd as any as Node;
    // do it after indexes and constraints
    tab.subcmds[AT_PASS_OLD_CONSTR] = lappend(tab.subcmds[AT_PASS_OLD_CONSTR], cmd);
  }
  // Queue up command to restore marking of index used for cluster.
  if (tab.clusterOnIndex) {
    const cmd: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
    cmd.subtype = AT_ClusterOn;
    cmd.name = tab.clusterOnIndex;
    // do it after indexes and constraints
    tab.subcmds[AT_PASS_OLD_CONSTR] = lappend(tab.subcmds[AT_PASS_OLD_CONSTR], cmd);
  }
  // It should be okay to use DROP_RESTRICT here, since nothing else should
  // be depending on these objects.
  performMultipleDeletions(objects, DROP_RESTRICT, PERFORM_DELETION_INTERNAL);
  free_object_addresses(objects);
  // The objects will get recreated during subsequent passes over the work
  // queue.
}

/**
 * Parse the previously-saved definition string for a constraint, index or
 * statistics object against the newly-established column data type(s), and
 * queue up the resulting command parsetrees for execution.
 *
 * This might fail if, for example, you have a WHERE clause that uses an
 * operator that's not available for the new column type.
 */
export function ATPostAlterTypeParse(oldId: Oid, oldRelId: Oid, refRelId: Oid, ownerId: Oid, cmd: Ptr, wqueue: Arr<List>, lockmode: LOCKMODE, rewrite: boolean): void {
  let raw_parsetree_list: List = null;
  let querytree_list: List = null;
  let list_item: ListCell = null;
  let rel: RelationData = null;
  // We expect that we will get only ALTER TABLE and CREATE INDEX
  // statements. Hence, there is no need to pass them through
  // parse_analyze_*() or the rewriter, but instead we need to pass them
  // through parse_utilcmd.c to make them ready for execution.
  raw_parsetree_list = raw_parser(cmd, RAW_PARSE_DEFAULT);
  querytree_list = null;
  for (let list_item__state = { l: raw_parsetree_list, i: 0 } as ForEachState; list_item__state.l !== null && list_item__state.i < list_item__state.l.length ? (list_item = ListCell.at(list_item__state.l.elements, list_item__state.i), 1) : (list_item = null, 0); list_item__state.i++) {
    const rs: RawStmt = list_item.ptr_value;
    let stmt: Node = rs.stmt;
    if (stmt.type === T_IndexStmt) {
      querytree_list = lappend(querytree_list, transformIndexStmt(oldRelId, stmt as any as IndexStmt, cmd));
    } else if (stmt.type === T_AlterTableStmt) {
      const beforeStmts = [null] as Arr<List>;
      const afterStmts = [null] as Arr<List>;
      stmt = transformAlterTableStmt(oldRelId, stmt as any as AlterTableStmt, cmd, beforeStmts, afterStmts) as any as Node;
      querytree_list = list_concat(querytree_list, beforeStmts[0]);
      querytree_list = lappend(querytree_list, stmt);
      querytree_list = list_concat(querytree_list, afterStmts[0]);
    } else if (stmt.type === T_CreateStatsStmt) {
      let csstmt: CreateStatsStmt = null;
      csstmt = transformStatsStmt(oldRelId, stmt as any as CreateStatsStmt, cmd);
      csstmt.owner = ownerId;
      querytree_list = lappend(querytree_list, csstmt);
    } else {
      querytree_list = lappend(querytree_list, stmt);
    }
  }
  // Caller should already have acquired whatever lock we need.
  rel = relation_open(oldRelId, NoLock);
  // Attach each generated command to the proper place in the work queue.
  // Note this could result in creation of entirely new work-queue entries.
  //
  // Also note that we have to tweak the command subtypes, because it turns
  // out that re-creation of indexes and constraints has to act a bit
  // differently from initial creation.
  for (let list_item__state = { l: querytree_list, i: 0 } as ForEachState; list_item__state.l !== null && list_item__state.i < list_item__state.l.length ? (list_item = ListCell.at(list_item__state.l.elements, list_item__state.i), 1) : (list_item = null, 0); list_item__state.i++) {
    const stm: Node = list_item.ptr_value;
    let tab: AlteredTableInfo = null;
    tab = ATGetQueueEntry(wqueue, rel);
    if (stm.type === T_IndexStmt) {
      const stmt: IndexStmt = stm as any as IndexStmt;
      let newcmd: AlterTableCmd = null;
      if (!rewrite) {
        TryReuseIndex(oldId, stmt);
      }
      stmt.reset_default_tblspc = true;
      // keep the index's comment
      stmt.idxcomment = GetComment(oldId, RelationRelationId, 0);
      newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
      newcmd.subtype = AT_ReAddIndex;
      newcmd.def = stmt as any as Node;
      tab.subcmds[AT_PASS_OLD_INDEX] = lappend(tab.subcmds[AT_PASS_OLD_INDEX], newcmd);
    } else if (stm.type === T_AlterTableStmt) {
      const stmt: AlterTableStmt = stm as any as AlterTableStmt;
      let lcmd: ListCell = null;
      for (let lcmd__state = { l: stmt.cmds, i: 0 } as ForEachState; lcmd__state.l !== null && lcmd__state.i < lcmd__state.l.length ? (lcmd = ListCell.at(lcmd__state.l.elements, lcmd__state.i), 1) : (lcmd = null, 0); lcmd__state.i++) {
        const cmd: AlterTableCmd = lcmd.ptr_value;
        if (cmd.subtype === AT_AddIndex) {
          let indstmt: IndexStmt = null;
          let indoid: Oid = 0;
          indstmt = cmd.def as any as IndexStmt;
          indoid = get_constraint_index(oldId);
          if (!rewrite) {
            TryReuseIndex(indoid, indstmt);
          }
          // keep any comment on the index
          indstmt.idxcomment = GetComment(indoid, RelationRelationId, 0);
          indstmt.reset_default_tblspc = true;
          cmd.subtype = AT_ReAddIndex;
          tab.subcmds[AT_PASS_OLD_INDEX] = lappend(tab.subcmds[AT_PASS_OLD_INDEX], cmd);
          // recreate any comment on the constraint
          RebuildConstraintComment(tab, AT_PASS_OLD_INDEX, oldId, rel, null, indstmt.idxname);
        } else if (cmd.subtype === AT_AddConstraint) {
          const con: Constraint = cmd.def as any as Constraint;
          con.old_pktable_oid = refRelId;
          // rewriting neither side of a FK
          if (con.contype === CONSTR_FOREIGN && !rewrite && tab.rewrite === 0) {
            TryReuseForeignKey(oldId, con);
          }
          con.reset_default_tblspc = true;
          cmd.subtype = AT_ReAddConstraint;
          tab.subcmds[AT_PASS_OLD_CONSTR] = lappend(tab.subcmds[AT_PASS_OLD_CONSTR], cmd);
          // Recreate any comment on the constraint.  If we have
          // recreated a primary key, then transformTableConstraint
          // has added an unnamed not-null constraint here; skip
          // this in that case.
          if (con.conname) {
            RebuildConstraintComment(tab, AT_PASS_OLD_CONSTR, oldId, rel, null, con.conname);
          } else {
          }
        } else {
          throw elog(21, $c, 17084, 'ATPostAlterTypeParse')("unexpected statement subtype: %d", cmd.subtype | 0);
        }
      }
    } else if (stm.type === T_AlterDomainStmt) {
      const stmt: AlterDomainStmt = stm as any as AlterDomainStmt;
      if (stmt.subtype === AD_AddConstraint) {
        const con: Constraint = stmt.def as any as Constraint;
        const cmd: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
        cmd.subtype = AT_ReAddDomainConstraint;
        cmd.def = stmt as any as Node;
        tab.subcmds[AT_PASS_OLD_CONSTR] = lappend(tab.subcmds[AT_PASS_OLD_CONSTR], cmd);
        // recreate any comment on the constraint
        RebuildConstraintComment(tab, AT_PASS_OLD_CONSTR, oldId, null, stmt.typeName, con.conname);
      } else {
        throw elog(21, $c, 17111, 'ATPostAlterTypeParse')("unexpected statement subtype: %d", stmt.subtype | 0);
      }
    } else if (stm.type === T_CreateStatsStmt) {
      const stmt: CreateStatsStmt = stm as any as CreateStatsStmt;
      let newcmd: AlterTableCmd = null;
      // keep the statistics object's comment
      stmt.stxcomment = GetComment(oldId, StatisticExtRelationId, 0);
      newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
      newcmd.subtype = AT_ReAddStatistics;
      newcmd.def = stmt as any as Node;
      tab.subcmds[AT_PASS_MISC] = lappend(tab.subcmds[AT_PASS_MISC], newcmd);
    } else {
      throw elog(21, $c, 17129, 'ATPostAlterTypeParse')("unexpected statement type: %d", stm.type | 0);
    }
  }
  relation_close(rel, NoLock);
}

/**
 * Subroutine for ATPostAlterTypeParse() to recreate any existing comment
 * for a table or domain constraint that is being rebuilt.
 *
 * objid is the OID of the constraint.
 * Pass "rel" for a table constraint, or "domname" (domain's qualified name
 * as a string list) for a domain constraint.
 * (We could dig that info, as well as the conname, out of the pg_constraint
 * entry; but callers already have them so might as well pass them.)
 */
export function RebuildConstraintComment(tab: AlteredTableInfo, pass: number, objid: Oid, rel: RelationData, domname: List, conname: Ptr): void {
  let cmd: CommentStmt = null;
  let comment_str: Ptr = null;
  let newcmd: AlterTableCmd = null;
  // Look for comment for object wanted, and leave if none
  comment_str = GetComment(objid, ConstraintRelationId, 0);
  if (comment_str === null) {
    return;
  }
  // Build CommentStmt node, copying all input data for safety
  cmd = makeNode(CommentStmt, T_CommentStmt);
  if (rel) {
    cmd.objtype = OBJECT_TABCONSTRAINT;
    cmd.object = list_make3_impl(T_List, list_make_ptr_cell(makeString(get_namespace_name(rel.rd_rel.relnamespace))), list_make_ptr_cell(makeString(pstrdup(rel.rd_rel.relname.data))), list_make_ptr_cell(makeString(pstrdup(conname)))) as any as Node;
  } else {
    cmd.objtype = OBJECT_DOMCONSTRAINT;
    cmd.object = list_make2_impl(T_List, list_make_ptr_cell(makeTypeNameFromNameList(copyObjectImpl(domname))), list_make_ptr_cell(makeString(pstrdup(conname)))) as any as Node;
  }
  cmd.comment = comment_str;
  // Append it to list of commands
  newcmd = makeNode(AlterTableCmd, T_AlterTableCmd);
  newcmd.subtype = AT_ReAddComment;
  newcmd.def = cmd as any as Node;
  tab.subcmds[pass] = lappend(tab.subcmds[pass], newcmd);
}

/**
 * Subroutine for ATPostAlterTypeParse().  Calls out to CheckIndexCompatible()
 * for the real analysis, then mutates the IndexStmt based on that verdict.
 */
export function TryReuseIndex(oldId: Oid, stmt: IndexStmt): void {
  if (CheckIndexCompatible(oldId, stmt.accessMethod, stmt.indexParams, stmt.excludeOpNames, stmt.iswithoutoverlaps)) {
    const irel: RelationData = index_open(oldId, NoLock);
    // If it's a partitioned index, there is no storage to share.
    if (irel.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
      stmt.oldNumber = irel.rd_locator.relNumber;
      stmt.oldCreateSubid = irel.rd_createSubid;
      stmt.oldFirstRelfilelocatorSubid = irel.rd_firstRelfilelocatorSubid;
    }
    index_close(irel, NoLock);
  }
}

/**
 * Subroutine for ATPostAlterTypeParse().
 *
 * Stash the old P-F equality operator into the Constraint node, for possible
 * use by ATAddForeignKeyConstraint() in determining whether revalidation of
 * this constraint can be skipped.
 */
export function TryReuseForeignKey(oldId: Oid, con: Constraint): void {
  let tup: HeapTupleData = null;
  let adatum: Datum = 0;
  let arr: ArrayType = null;
  let rawarr: Arr<Oid> = null;
  let numkeys: number = 0;
  let i: number = 0; // already prepared this node
  tup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(oldId));
  if (tup === null) { // should not happen
    throw elog(21, $c, 17234, 'TryReuseForeignKey')("cache lookup failed for constraint %u", oldId);
  }
  adatum = SysCacheGetAttrNotNull(CONSTROID, tup, Anum_pg_constraint_conpfeqop);
  arr = ArrayType.of(pg_detoast_datum(DatumGetPointer(adatum))); // ensure not toasted
  numkeys = readI32(arr.$add(ArrayType.$size));
  // test follows the one in ri_FetchConstraintInfo()
  if (arr.ndim !== 1 || arr.dataoffset !== 0 || arr.elemtype !== OIDOID) {
    throw elog(21, $c, 17244, 'TryReuseForeignKey')("conpfeqop is not a 1-D Oid array");
  }
  rawarr = arrAt(arr.$add(arr.dataoffset !== 0 ? arr.dataoffset : alignDown(ArrayType.$size + 8 * arr.ndim + 7, 8)), "u32");
  // stash a List of the operator Oids in our Constraint node
  for (i = 0; i < numkeys; i++) {
    con.old_conpfeqop = lappend_oid(con.old_conpfeqop, rawarr[i]);
  }
  ReleaseSysCache(tup);
}

/**
 * ALTER COLUMN .. OPTIONS ( ... )
 *
 * Returns the address of the modified column
 */
export function ATExecAlterColumnGenericOptions(rel: RelationData, colName: Ptr, options: List, lockmode: LOCKMODE): ObjectAddress {
  let ftrel: RelationData = null;
  let attrel: RelationData = null;
  let server: ForeignServer = null;
  let fdw: ForeignDataWrapper = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  const isnull = [false];
  let datum: Datum = 0;
  let fttableform: FormData_pg_foreign_table = null;
  let atttableform: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  if (options === null) {
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  // First, determine FDW validator associated to the foreign table.
  ftrel = table_open(ForeignTableRelationId, AccessShareLock);
  tuple = SearchSysCache1(FOREIGNTABLEREL, ObjectIdGetDatum(rel.rd_id));
  if (tuple === null) {
    throw ereport(21, $c, 17288, 'ATExecAlterColumnGenericOptions')(errcode(67137668), errmsg("foreign table \"%s\" does not exist", rel.rd_rel.relname.data));
  }
  fttableform = FormData_pg_foreign_table.of(GETSTRUCT(tuple));
  server = GetForeignServer(fttableform.ftserver);
  fdw = GetForeignDataWrapper(server.fdwid);
  table_close(ftrel, AccessShareLock);
  ReleaseSysCache(tuple);
  attrel = table_open(AttributeRelationId, RowExclusiveLock);
  tuple = SearchSysCacheAttName(rel.rd_id, colName);
  if (tuple === null) {
    throw ereport(21, $c, 17302, 'ATExecAlterColumnGenericOptions')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", colName, rel.rd_rel.relname.data));
  }
  // Prevent them from altering a system attribute
  atttableform = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = atttableform.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 17311, 'ATExecAlterColumnGenericOptions')(errcode(1088), errmsg("cannot alter system column \"%s\"", colName));
  }
  const repl_val = newArray<Datum>(25, 0);
  // Initialize buffers for new tuple values
  fillAs(repl_val, "datum", 0, 200);
  const repl_null = newArray(25, false);
  fillAs(repl_null, "bool", 0, 25);
  const repl_repl = newArray(25, false);
  fillAs(repl_repl, "bool", 0, 25);
  // Extract the current options
  datum = SysCacheGetAttr(ATTNAME, tuple, Anum_pg_attribute_attfdwoptions, isnull);
  if (isnull[0]) {
    datum = 0;
  }
  // Transform the options
  datum = transformGenericOptions(AttributeRelationId, datum, options, fdw.fdwvalidator);
  if (DatumGetPointer(datum) !== null) {
    repl_val[Anum_pg_attribute_attfdwoptions - 1] = datum;
  } else {
    repl_null[Anum_pg_attribute_attfdwoptions - 1] = true;
  }
  repl_repl[Anum_pg_attribute_attfdwoptions - 1] = true;
  // Everything looks good - update the tuple
  newtuple = heap_modify_tuple(tuple, attrel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(attrel, newtuple.t_self, newtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, atttableform.attnum, 0, false);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  ReleaseSysCache(tuple);
  table_close(attrel, RowExclusiveLock);
  heap_freetuple(newtuple);
  return address;
}

/**
 * ALTER TABLE OWNER
 *
 * recursing is true if we are recursing from a table to its indexes,
 * sequences, or toast table.  We don't allow the ownership of those things to
 * be changed separately from the parent table.  Also, we can skip permission
 * checks (this is necessary not just an optimization, else we'd fail to
 * handle toast tables properly).
 *
 * recursing is also true if ALTER TYPE OWNER is calling us to fix up a
 * free-standing composite type.
 */
export function ATExecChangeOwner(relationOid: Oid, newOwnerId: Oid, recursing: boolean, lockmode: LOCKMODE): void {
  let target_rel: RelationData = null;
  let class_rel: RelationData = null;
  let tuple: HeapTupleData = null;
  let tuple_class: FormData_pg_class = null;
  // Get exclusive lock till end of transaction on the target table. Use
  // relation_open so that we can work on indexes and sequences.
  target_rel = relation_open(relationOid, lockmode);
  // Get its pg_class tuple, too
  class_rel = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relationOid));
  if (tuple === null) {
    throw elog(21, $c, 17395, 'ATExecChangeOwner')("cache lookup failed for relation %u", relationOid);
  }
  tuple_class = FormData_pg_class.of(GETSTRUCT(tuple));
  // Can we change the ownership of this tuple?
  switch (tuple_class.relkind) {
    case RELKIND_RELATION:
    case RELKIND_VIEW:
    case RELKIND_MATVIEW:
    case RELKIND_FOREIGN_TABLE:
    case RELKIND_PARTITIONED_TABLE:
      // ok to change owner
      break;
    case RELKIND_INDEX:
      if (!recursing) {
        // Because ALTER INDEX OWNER used to be allowed, and in fact
        // is generated by old versions of pg_dump, we give a warning
        // and do nothing rather than erroring out.  Also, to avoid
        // unnecessary chatter while restoring those old dumps, say
        // nothing at all if the command would be a no-op anyway.
        if (tuple_class.relowner !== newOwnerId) {
          ereport(19, $c, 17419, 'ATExecChangeOwner')?.(errcode(151027844), errmsg("cannot change owner of index \"%s\"", tuple_class.relname.data), errhint("Change the ownership of the index's table instead."));
        }
        // quick hack to exit via the no-op path
        newOwnerId = tuple_class.relowner;
      }
      break;
    case RELKIND_PARTITIONED_INDEX:
      if (recursing) {
        break;
      }
      throw ereport(21, $c, 17431, 'ATExecChangeOwner')(errcode(151027844), errmsg("cannot change owner of index \"%s\"", tuple_class.relname.data), errhint("Change the ownership of the index's table instead."));
      break;
    case RELKIND_SEQUENCE:
      if (!recursing && tuple_class.relowner !== newOwnerId) {
        // if it's an owned sequence, disallow changing it by itself
        const tableId = [0];
        const colId = [0];
        if (sequenceIsOwned(relationOid, DEPENDENCY_AUTO, tableId, colId) || sequenceIsOwned(relationOid, DEPENDENCY_INTERNAL, tableId, colId)) {
          throw ereport(21, $c, 17447, 'ATExecChangeOwner')(errcode(1088), errmsg("cannot change owner of sequence \"%s\"", tuple_class.relname.data), errdetail("Sequence \"%s\" is linked to table \"%s\".", tuple_class.relname.data, get_rel_name(tableId[0])));
        }
      }
      break;
    case RELKIND_COMPOSITE_TYPE:
      if (recursing) {
        break;
      }
      throw ereport(21, $c, 17459, 'ATExecChangeOwner')(errcode(151027844), errmsg("\"%s\" is a composite type", tuple_class.relname.data), errhint("Use %s instead.", "ALTER TYPE"));
      // translator: %s is an SQL ALTER command
      break;
    case RELKIND_TOASTVALUE:
      if (recursing) {
        break;
      }
    default:
      throw ereport(21, $c, 17472, 'ATExecChangeOwner')(errcode(151027844), errmsg("cannot change owner of relation \"%s\"", tuple_class.relname.data), errdetail_relkind_not_supported(tuple_class.relkind));
  }
  // If the new owner is the same as the existing owner, consider the
  // command to have succeeded.  This is for dump restoration purposes.
  if (tuple_class.relowner !== newOwnerId) {
    let newAcl: ArrayType = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let newtuple: HeapTupleData = null;
    // skip permission checks when recursing to index or toast table
    if (!recursing) {
      // Superusers can always do it
      if (!superuser()) {
        const namespaceOid: Oid = tuple_class.relnamespace;
        let aclresult: AclResult = 0;
        // Otherwise, must be owner of the existing object
        if (!object_ownercheck(RelationRelationId, relationOid, GetUserId())) {
          aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relationOid)), target_rel.rd_rel.relname.data);
        }
        // Must be able to become new owner
        check_can_set_role(GetUserId(), newOwnerId);
        // New owner must have CREATE privilege on namespace
        aclresult = object_aclcheck(NamespaceRelationId, namespaceOid, newOwnerId, 512n);
        if (aclresult !== ACLCHECK_OK) {
          aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(namespaceOid));
        }
      }
    }
    const repl_null = newArray(34, false);
    fillAs(repl_null, "bool", 0, 34);
    const repl_repl = newArray(34, false);
    fillAs(repl_repl, "bool", 0, 34);
    repl_repl[Anum_pg_class_relowner - 1] = true;
    const repl_val = newArray<Datum>(34, 0);
    repl_val[Anum_pg_class_relowner - 1] = ObjectIdGetDatum(newOwnerId);
    // Determine the modified ACL for the new owner.  This is only
    // necessary when the ACL is non-null.
    aclDatum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_relacl, isNull);
    if (!isNull[0]) {
      newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), tuple_class.relowner, newOwnerId);
      repl_repl[Anum_pg_class_relacl - 1] = true;
      repl_val[Anum_pg_class_relacl - 1] = newAcl ?? 0;
    }
    newtuple = heap_modify_tuple(tuple, class_rel.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(class_rel, newtuple.t_self, newtuple);
    heap_freetuple(newtuple);
    // We must similarly update any per-column ACLs to reflect the new
    // owner; for neatness reasons that's split out as a subroutine.
    change_owner_fix_column_acls(relationOid, tuple_class.relowner, newOwnerId);
    // Update owner dependency reference, if any.  A composite type has
    // none, because it's tracked for the pg_type entry instead of here;
    // indexes and TOAST tables don't have their own entries either.
    if (tuple_class.relkind !== RELKIND_COMPOSITE_TYPE && tuple_class.relkind !== RELKIND_INDEX && tuple_class.relkind !== RELKIND_PARTITIONED_INDEX && tuple_class.relkind !== RELKIND_TOASTVALUE) {
      changeDependencyOnOwner(RelationRelationId, relationOid, newOwnerId);
    }
    // Also change the ownership of the table's row type, if it has one
    if (tuple_class.reltype !== 0) {
      AlterTypeOwnerInternal(tuple_class.reltype, newOwnerId);
    }
    // If we are operating on a table or materialized view, also change
    // the ownership of any indexes and sequences that belong to the
    // relation, as well as its toast table (if it has one).
    if (tuple_class.relkind === RELKIND_RELATION || tuple_class.relkind === RELKIND_PARTITIONED_TABLE || tuple_class.relkind === RELKIND_MATVIEW || tuple_class.relkind === RELKIND_TOASTVALUE) {
      let index_oid_list: List = null;
      let i: ListCell = null;
      // Find all the indexes belonging to this relation
      index_oid_list = RelationGetIndexList(target_rel);
      // For each index, recursively change its ownership
      for (let i__state = { l: index_oid_list, i: 0 } as ForEachState; i__state.l !== null && i__state.i < i__state.l.length ? (i = ListCell.at(i__state.l.elements, i__state.i), 1) : (i = null, 0); i__state.i++) {
        ATExecChangeOwner(i.oid_value, newOwnerId, true, lockmode);
      }
      list_free(index_oid_list);
    }
    // If it has a toast table, recurse to change its ownership
    if (tuple_class.reltoastrelid !== InvalidOid) {
      ATExecChangeOwner(tuple_class.reltoastrelid, newOwnerId, true, lockmode);
    }
    // If it has dependent sequences, recurse to change them too
    change_owner_recurse_to_sequences(relationOid, newOwnerId, lockmode);
  }
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, relationOid, 0, 0, false);
  }
  ReleaseSysCache(tuple);
  table_close(class_rel, RowExclusiveLock);
  relation_close(target_rel, NoLock);
}

/**
 * change_owner_fix_column_acls
 *
 * Helper function for ATExecChangeOwner.  Scan the columns of the table
 * and fix any non-null column ACLs to reflect the new owner.
 */
export function change_owner_fix_column_acls(relationOid: Oid, oldOwnerId: Oid, newOwnerId: Oid): void {
  let attRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let attributeTuple: HeapTupleData = null;
  attRelation = table_open(AttributeRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 1);
  ScanKeyInit(key[0], Anum_pg_attribute_attrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relationOid));
  scan = systable_beginscan(attRelation, AttributeRelidNumIndexId, true, null, 1, firstOf(key));
  while ((attributeTuple = systable_getnext(scan)) !== null) {
    const att: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(attributeTuple));
    let newAcl: ArrayType = null;
    let aclDatum: Datum = 0;
    const isNull = [false];
    let newtuple: HeapTupleData = null;
    // Ignore dropped columns
    if (att.attisdropped) {
      continue;
    }
    aclDatum = heap_getattr(attributeTuple, Anum_pg_attribute_attacl, attRelation.rd_att, isNull);
    // Null ACLs do not require changes
    if (isNull[0]) {
      continue;
    }
    const repl_null = newArray(25, false);
    fillAs(repl_null, "bool", 0, 25);
    const repl_repl = newArray(25, false);
    fillAs(repl_repl, "bool", 0, 25);
    newAcl = aclnewowner(ArrayType.of(pg_detoast_datum(DatumGetPointer(aclDatum))), oldOwnerId, newOwnerId);
    repl_repl[Anum_pg_attribute_attacl - 1] = true;
    const repl_val = newArray<Datum>(25, 0);
    repl_val[Anum_pg_attribute_attacl - 1] = newAcl ?? 0;
    newtuple = heap_modify_tuple(attributeTuple, attRelation.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(attRelation, newtuple.t_self, newtuple);
    heap_freetuple(newtuple);
  }
  systable_endscan(scan);
  table_close(attRelation, RowExclusiveLock);
}

/**
 * change_owner_recurse_to_sequences
 *
 * Helper function for ATExecChangeOwner.  Examines pg_depend searching
 * for sequences that are dependent on serial columns, and changes their
 * ownership.
 */
export function change_owner_recurse_to_sequences(relationOid: Oid, newOwnerId: Oid, lockmode: LOCKMODE): void {
  let depRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // SERIAL sequences are those having an auto dependency on one of the
  // table's columns (we don't care *which* column, exactly).
  depRel = table_open(DependRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relationOid));
  // we leave refobjsubid unspecified
  scan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 2, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    const depForm: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(tup));
    let seqRel: RelationData = null;
    // skip dependencies other than auto dependencies on columns
    if (depForm.refobjsubid === 0 || depForm.classid !== RelationRelationId || depForm.objsubid !== 0 || !(depForm.deptype === DEPENDENCY_AUTO || depForm.deptype === DEPENDENCY_INTERNAL)) {
      continue;
    }
    // Use relation_open just in case it's an index
    seqRel = relation_open(depForm.objid, lockmode);
    // skip non-sequence relations
    if (seqRel.rd_rel.relkind !== RELKIND_SEQUENCE) {
      // No need to keep the lock
      relation_close(seqRel, lockmode);
      continue;
    }
    // We don't need to close the sequence while we alter it.
    ATExecChangeOwner(depForm.objid, newOwnerId, true, lockmode);
    // Now we can close it.  Keep the lock till end of transaction.
    relation_close(seqRel, NoLock);
  }
  systable_endscan(scan);
  relation_close(depRel, AccessShareLock);
}

/**
 * ALTER TABLE CLUSTER ON
 *
 * The only thing we have to do is to change the indisclustered bits.
 *
 * Return the address of the new clustering index.
 */
export function ATExecClusterOn(rel: RelationData, indexName: Ptr, lockmode: LOCKMODE): ObjectAddress {
  let indexOid: Oid = 0;
  indexOid = get_relname_relid(indexName, rel.rd_rel.relnamespace);
  if (indexOid === 0) {
    throw ereport(21, $c, 17760, 'ATExecClusterOn')(errcode(67137668), errmsg("index \"%s\" for table \"%s\" does not exist", indexName, rel.rd_rel.relname.data));
  }
  // Check index is valid to cluster on
  check_index_is_clusterable(rel, indexOid, lockmode);
  // And do the work
  mark_index_clustered(rel, indexOid, false);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = indexOid;
  address.objectSubId = 0;
  return address;
}

/**
 * ALTER TABLE SET WITHOUT CLUSTER
 *
 * We have to find any indexes on the table that have indisclustered bit
 * set and turn it off.
 */
export function ATExecDropCluster(rel: RelationData, lockmode: LOCKMODE): void {
  mark_index_clustered(rel, InvalidOid, false);
}

/**
 * Preparation phase for SET ACCESS METHOD
 *
 * Check that the access method exists and determine whether a change is
 * actually needed.
 */
export function ATPrepSetAccessMethod(tab: AlteredTableInfo, rel: RelationData, amname: Ptr): void {
  let amoid: Oid = 0;
  // Look up the access method name and check that it differs from the
  // table's current AM.  If DEFAULT was specified for a partitioned table
  // (amname is NULL), set it to InvalidOid to reset the catalogued AM.
  if (amname !== null) {
    amoid = get_table_am_oid(amname, false);
  } else if (rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    amoid = InvalidOid;
  } else {
    amoid = get_table_am_oid(default_table_access_method, false);
  }
  // if it's a match, phase 3 doesn't need to do anything
  if (rel.rd_rel.relam === amoid) {
    return;
  }
  // Save info for Phase 3 to do the real work
  tab.rewrite |= AT_REWRITE_ACCESS_METHOD;
  tab.newAccessMethod = amoid;
  tab.chgAccessMethod = true;
}

/**
 * Special handling of ALTER TABLE SET ACCESS METHOD for relations with no
 * storage that have an interest in preserving AM.
 *
 * Since these have no storage, setting the access method is a catalog only
 * operation.
 */
export function ATExecSetAccessMethodNoStorage(rel: RelationData, newAccessMethodId: Oid): void {
  let pg_class: RelationData = null;
  let oldAccessMethodId: Oid = 0;
  let tuple: HeapTupleData = null;
  let rd_rel: FormData_pg_class = null;
  const reloid: Oid = rel.rd_id;
  // Shouldn't be called on relations having storage; these are processed in
  // phase 3.
  // Get a modifiable copy of the relation's pg_class row.
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(reloid), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 17849, 'ATExecSetAccessMethodNoStorage')("cache lookup failed for relation %u", reloid);
  }
  rd_rel = FormData_pg_class.of(GETSTRUCT(tuple));
  // Update the pg_class row.
  oldAccessMethodId = rd_rel.relam;
  rd_rel.relam = newAccessMethodId;
  // Leave if no update required
  if (rd_rel.relam === oldAccessMethodId) {
    heap_freetuple(tuple);
    table_close(pg_class, RowExclusiveLock);
    return;
  }
  CatalogTupleUpdate(pg_class, tuple.t_self, tuple);
  // Update the dependency on the new access method.  No dependency is added
  // if the new access method is InvalidOid (default case).  Be very careful
  // that this has to compare the previous value stored in pg_class with the
  // new one.
  if (oldAccessMethodId === 0 && rd_rel.relam !== 0) {
    const relobj = new ObjectAddress();
    // New access method is defined and there was no dependency
    // previously, so record a new one.
    relobj.classId = 1259;
    relobj.objectId = reloid;
    relobj.objectSubId = 0;
    const referenced = new ObjectAddress();
    referenced.classId = 2601;
    referenced.objectId = rd_rel.relam;
    referenced.objectSubId = 0;
    recordDependencyOn(relobj, referenced, DEPENDENCY_NORMAL);
  } else if (oldAccessMethodId !== 0 && rd_rel.relam === 0) {
    // There was an access method defined, and no new one, so just remove
    // the existing dependency.
    deleteDependencyRecordsForClass(RelationRelationId, reloid, AccessMethodRelationId, DEPENDENCY_NORMAL);
  } else {
    // Both are valid, so update the dependency
    changeDependencyFor(RelationRelationId, reloid, AccessMethodRelationId, oldAccessMethodId, rd_rel.relam);
  }
  // make the relam and dependency changes visible
  CommandCounterIncrement();
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
  heap_freetuple(tuple);
  table_close(pg_class, RowExclusiveLock);
}

/** ALTER TABLE SET TABLESPACE */
export function ATPrepSetTableSpace(tab: AlteredTableInfo, rel: RelationData, tablespacename: Ptr, lockmode: LOCKMODE): void {
  let tablespaceId: Oid = 0;
  // Check that the tablespace exists
  tablespaceId = get_tablespace_oid(tablespacename, false);
  // Check permissions except when moving to database's default
  if (tablespaceId !== 0 && tablespaceId !== MyDatabaseTableSpace) {
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(TableSpaceRelationId, tablespaceId, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_TABLESPACE, tablespacename);
    }
  }
  // Save info for Phase 3 to do the real work
  if (tab.newTableSpace !== 0) {
    throw ereport(21, $c, 17939, 'ATPrepSetTableSpace')(errcode(16801924), errmsg("cannot have multiple SET TABLESPACE subcommands"));
  }
  tab.newTableSpace = tablespaceId;
}

/** Set, reset, or replace reloptions. */
export function ATExecSetRelOptions(rel: RelationData, defList: List, operation: AlterTableType, lockmode: LOCKMODE): void {
  let relid: Oid = 0;
  let pgclass: RelationData = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let datum: Datum = 0;
  let newOptions: Datum = 0;
  if (defList === null && operation !== AT_ReplaceRelOptions) {
    return; // nothing to do
  }
  pgclass = table_open(RelationRelationId, RowExclusiveLock);
  // Fetch heap tuple
  relid = rel.rd_id;
  tuple = SearchSysCacheLocked1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    throw elog(21, $c, 17973, 'ATExecSetRelOptions')("cache lookup failed for relation %u", relid);
  }
  if (operation === AT_ReplaceRelOptions) {
    // If we're supposed to replace the reloptions list, we just pretend
    // there were none before.
    datum = 0;
  } else {
    const isnull = [false];
    // Get the old reloptions
    datum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_reloptions, isnull);
    if (isnull[0]) {
      datum = 0;
    }
  }
  const validnsps: Arr<Ptr> = [$("toast"), null];
  // Generate new proposed reloptions (text array)
  newOptions = transformRelOptions(datum, defList, null, validnsps, false, operation === AT_ResetRelOptions);
  // Validate
  switch (rel.rd_rel.relkind) {
    case RELKIND_RELATION:
    case RELKIND_MATVIEW:
      heap_reloptions(rel.rd_rel.relkind, newOptions, true);
      break;
    case RELKIND_PARTITIONED_TABLE:
      partitioned_table_reloptions(newOptions, true);
      break;
    case RELKIND_VIEW:
      view_reloptions(newOptions, true);
      break;
    case RELKIND_INDEX:
    case RELKIND_PARTITIONED_INDEX:
      index_reloptions(rel.rd_indam.amoptions, newOptions, true);
      break;
    case RELKIND_TOASTVALUE:
    // fall through to error -- shouldn't ever get here
    default:
      throw ereport(21, $c, 18018, 'ATExecSetRelOptions')(errcode(151027844), errmsg("cannot set options for relation \"%s\"", rel.rd_rel.relname.data), errdetail_relkind_not_supported(rel.rd_rel.relkind));
      break;
  }
  // Special-case validation of view options
  if (rel.rd_rel.relkind === RELKIND_VIEW) {
    const view_query: Query = get_view_query(rel);
    const view_options: List = untransformRelOptions(newOptions);
    let cell: ListCell = null;
    let check_option: boolean = false;
    for (let cell__state = { l: view_options, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const defel: DefElem = cell.ptr_value;
      if (strcmp(defel.defname, $("check_option")) === 0) {
        check_option = true;
      }
    }
    // If the check option is specified, look to see if the view is
    // actually auto-updatable or not.
    if (check_option) {
      const view_updatable_error: Ptr = view_query_is_auto_updatable(view_query, true);
      if (view_updatable_error) {
        throw ereport(21, $c, 18052, 'ATExecSetRelOptions')(errcode(1088), errmsg("WITH CHECK OPTION is supported only on automatically updatable views"), errhint("%s", view_updatable_error));
      }
    }
  }
  const repl_val = newArray<Datum>(34, 0);
  // All we need do here is update the pg_class row; the new options will be
  // propagated into relcaches during post-commit cache inval.
  fillAs(repl_val, "datum", 0, 272);
  const repl_null = newArray(34, false);
  fillAs(repl_null, "bool", 0, 34);
  const repl_repl = newArray(34, false);
  fillAs(repl_repl, "bool", 0, 34);
  if (newOptions !== 0) {
    repl_val[Anum_pg_class_reloptions - 1] = newOptions;
  } else {
    repl_null[Anum_pg_class_reloptions - 1] = true;
  }
  repl_repl[Anum_pg_class_reloptions - 1] = true;
  newtuple = heap_modify_tuple(tuple, pgclass.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(pgclass, newtuple.t_self, newtuple);
  UnlockTuple(pgclass, tuple.t_self, InplaceUpdateTupleLock);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
  heap_freetuple(newtuple);
  ReleaseSysCache(tuple);
  // repeat the whole exercise for the toast table, if there's one
  if (rel.rd_rel.reltoastrelid !== 0) {
    let toastrel: RelationData = null;
    const toastid: Oid = rel.rd_rel.reltoastrelid;
    toastrel = table_open(toastid, lockmode);
    // Fetch heap tuple
    tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(toastid));
    if (tuple === null) {
      throw elog(21, $c, 18097, 'ATExecSetRelOptions')("cache lookup failed for relation %u", toastid);
    }
    if (operation === AT_ReplaceRelOptions) {
      // If we're supposed to replace the reloptions list, we just
      // pretend there were none before.
      datum = 0;
    } else {
      const isnull = [false];
      // Get the old reloptions
      datum = SysCacheGetAttr(RELOID, tuple, Anum_pg_class_reloptions, isnull);
      if (isnull[0]) {
        datum = 0;
      }
    }
    newOptions = transformRelOptions(datum, defList, $("toast"), validnsps, false, operation === AT_ResetRelOptions);
    heap_reloptions(RELKIND_TOASTVALUE, newOptions, true);
    fillAs(repl_val, "datum", 0, 272);
    fillAs(repl_null, "bool", 0, 34);
    fillAs(repl_repl, "bool", 0, 34);
    if (newOptions !== 0) {
      repl_val[Anum_pg_class_reloptions - 1] = newOptions;
    } else {
      repl_null[Anum_pg_class_reloptions - 1] = true;
    }
    repl_repl[Anum_pg_class_reloptions - 1] = true;
    newtuple = heap_modify_tuple(tuple, pgclass.rd_att, repl_val, repl_null, repl_repl);
    CatalogTupleUpdate(pgclass, newtuple.t_self, newtuple);
    if (object_access_hook) {
      RunObjectPostAlterHook(1259, toastrel.rd_id, 0, 0, true);
    }
    heap_freetuple(newtuple);
    ReleaseSysCache(tuple);
    table_close(toastrel, NoLock);
  }
  table_close(pgclass, RowExclusiveLock);
}

/**
 * Execute ALTER TABLE SET TABLESPACE for cases where there is no tuple
 * rewriting to be done, so we just want to copy the data as fast as possible.
 */
export function ATExecSetTableSpace(tableOid: Oid, newTableSpace: Oid, lockmode: LOCKMODE): void {
  let rel: RelationData = null;
  let reltoastrelid: Oid = 0;
  let newrelfilenumber: RelFileNumber = 0;
  let reltoastidxids: List = null;
  let lc: ListCell = null;
  // Need lock here in case we are recursing to toast table or index
  rel = relation_open(tableOid, lockmode);
  // Check first if relation can be moved to new tablespace
  if (!CheckRelationTableSpaceMove(rel, newTableSpace)) {
    if (object_access_hook) {
      RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
    }
    relation_close(rel, NoLock);
    return;
  }
  reltoastrelid = rel.rd_rel.reltoastrelid;
  // Fetch the list of indexes on toast relation if necessary
  if (reltoastrelid !== 0) {
    const toastRel: RelationData = relation_open(reltoastrelid, lockmode);
    reltoastidxids = RelationGetIndexList(toastRel);
    relation_close(toastRel, lockmode);
  }
  // Relfilenumbers are not unique in databases across tablespaces, so we
  // need to allocate a new one in the new tablespace.
  newrelfilenumber = GetNewRelFileNumber(newTableSpace, null, rel.rd_rel.relpersistence);
  let newrlocator = RelFileLocator.alloc();
  // Open old and new relation
  setPlain(newrlocator, rel.rd_locator, 12);
  newrlocator.relNumber = newrelfilenumber;
  newrlocator.spcOid = newTableSpace;
  // hand off to AM to actually create new rel storage and copy the data
  if (rel.rd_rel.relkind === RELKIND_INDEX) {
    index_copy_data(rel, setPlain(RelFileLocator.alloc(), newrlocator, 12));
  } else {
    table_relation_copy_data(rel, newrlocator);
  }
  // Update the pg_class row.
  //
  // NB: This wouldn't work if ATExecSetTableSpace() were allowed to be
  // executed on pg_class or its indexes (the above copy wouldn't contain
  // the updated pg_class entry), but that's forbidden with
  // CheckRelationTableSpaceMove().
  SetRelationTableSpace(rel, newTableSpace, newrelfilenumber);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
  RelationAssumeNewRelfilelocator(rel);
  relation_close(rel, NoLock);
  // Make sure the reltablespace change is visible
  CommandCounterIncrement();
  // Move associated toast relation and/or indexes, too
  if (reltoastrelid !== 0) {
    ATExecSetTableSpace(reltoastrelid, newTableSpace, lockmode);
  }
  for (let lc__state = { l: reltoastidxids, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    ATExecSetTableSpace(lc.oid_value, newTableSpace, lockmode);
  }
  // Clean up
  list_free(reltoastidxids);
}

/**
 * Special handling of ALTER TABLE SET TABLESPACE for relations with no
 * storage that have an interest in preserving tablespace.
 *
 * Since these have no storage the tablespace can be updated with a simple
 * metadata only operation to update the tablespace.
 */
export function ATExecSetTableSpaceNoStorage(rel: RelationData, newTableSpace: Oid): void {
  // Shouldn't be called on relations having storage; these are processed in
  // phase 3.
  // check if relation can be moved to its new tablespace
  if (!CheckRelationTableSpaceMove(rel, newTableSpace)) {
    if (object_access_hook) {
      RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
    }
    return;
  }
  // Update can be done, so change reltablespace
  SetRelationTableSpace(rel, newTableSpace, InvalidOid);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
  // Make sure the reltablespace change is visible
  CommandCounterIncrement();
}

/**
 * Alter Table ALL ... SET TABLESPACE
 *
 * Allows a user to move all objects of some type in a given tablespace in the
 * current database to another tablespace.  Objects can be chosen based on the
 * owner of the object also, to allow users to move only their objects.
 * The user must have CREATE rights on the new tablespace, as usual.   The main
 * permissions handling is done by the lower-level table move function.
 *
 * All to-be-moved objects are locked first. If NOWAIT is specified and the
 * lock can't be acquired then we ereport(ERROR).
 */
export function AlterTableMoveAll(stmt: AlterTableMoveAllStmt): Oid {
  let relations: List = null;
  let l: ListCell = null;
  let rel: RelationData = null;
  let scan: TableScanDescData = null;
  let tuple: HeapTupleData = null;
  let orig_tablespaceoid: Oid = 0;
  let new_tablespaceoid: Oid = 0;
  const role_oids: List = roleSpecsToIds(stmt.roles);
  // Ensure we were not asked to move something we can't
  if (stmt.objtype !== OBJECT_TABLE && stmt.objtype !== OBJECT_INDEX && stmt.objtype !== OBJECT_MATVIEW) {
    throw ereport(21, $c, 18305, 'AlterTableMoveAll')(errcode(50856066), errmsg("only tables, indexes, and materialized views exist in tablespaces"));
  }
  // Get the orig and new tablespace OIDs
  orig_tablespaceoid = get_tablespace_oid(stmt.orig_tablespacename, false);
  new_tablespaceoid = get_tablespace_oid(stmt.new_tablespacename, false);
  // Can't move shared relations in to or out of pg_global
  // This is also checked by ATExecSetTableSpace, but nice to stop earlier
  if (orig_tablespaceoid === GLOBALTABLESPACE_OID || new_tablespaceoid === GLOBALTABLESPACE_OID) {
    throw ereport(21, $c, 18317, 'AlterTableMoveAll')(errcode(50856066), errmsg("cannot move relations in to or out of pg_global tablespace"));
  }
  // Must have CREATE rights on the new tablespace, unless it is the
  // database default tablespace (which all users implicitly have CREATE
  // rights on).
  if (new_tablespaceoid !== 0 && new_tablespaceoid !== MyDatabaseTableSpace) {
    let aclresult: AclResult = 0;
    aclresult = object_aclcheck(TableSpaceRelationId, new_tablespaceoid, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_TABLESPACE, get_tablespace_name(new_tablespaceoid));
    }
  }
  // Now that the checks are done, check if we should set either to
  // InvalidOid because it is our database's default tablespace.
  if (orig_tablespaceoid === MyDatabaseTableSpace) {
    orig_tablespaceoid = InvalidOid;
  }
  if (new_tablespaceoid === MyDatabaseTableSpace) {
    new_tablespaceoid = InvalidOid;
  }
  // no-op
  if (orig_tablespaceoid === new_tablespaceoid) {
    return new_tablespaceoid;
  }
  const key = allocArray(ScanKeyData, 1);
  // Walk the list of objects in the tablespace and move them. This will
  // only find objects in our database, of course.
  ScanKeyInit(key[0], Anum_pg_class_reltablespace, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(orig_tablespaceoid));
  rel = table_open(RelationRelationId, AccessShareLock);
  scan = table_beginscan_catalog(rel, 1, firstOf(key));
  while ((tuple = heap_getnext(scan, ForwardScanDirection)) !== null) {
    const relForm: FormData_pg_class = FormData_pg_class.of(GETSTRUCT(tuple));
    const relOid: Oid = relForm.oid;
    // Do not move objects in pg_catalog as part of this, if an admin
    // really wishes to do so, they can issue the individual ALTER
    // commands directly.
    //
    // Also, explicitly avoid any shared tables, temp tables, or TOAST
    // (TOAST will be moved with the main table).
    if (IsCatalogNamespace(relForm.relnamespace) || relForm.relisshared || isAnyTempNamespace(relForm.relnamespace) || IsToastNamespace(relForm.relnamespace)) {
      continue;
    }
    // Only move the object type requested
    if (stmt.objtype === OBJECT_TABLE && relForm.relkind !== RELKIND_RELATION && relForm.relkind !== RELKIND_PARTITIONED_TABLE || stmt.objtype === OBJECT_INDEX && relForm.relkind !== RELKIND_INDEX && relForm.relkind !== RELKIND_PARTITIONED_INDEX || stmt.objtype === OBJECT_MATVIEW && relForm.relkind !== RELKIND_MATVIEW) {
      continue;
    }
    // Check if we are only moving objects owned by certain roles
    if (role_oids !== null && !list_member_oid(role_oids, relForm.relowner)) {
      continue;
    }
    // Handle permissions-checking here since we are locking the tables
    // and also to avoid doing a bunch of work only to fail part-way. Note
    // that permissions will also be checked by AlterTableInternal().
    //
    // Caller must be considered an owner on the table to move it.
    if (!object_ownercheck(RelationRelationId, relOid, GetUserId())) {
      aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relOid)), relForm.relname.data);
    }
    if (stmt.nowait && !ConditionalLockRelationOid(relOid, AccessExclusiveLock)) {
      throw ereport(21, $c, 18409, 'AlterTableMoveAll')(errcode(100663621), errmsg("aborting because lock on relation \"%s.%s\" is not available", get_namespace_name(relForm.relnamespace), relForm.relname.data));
    } else {
      LockRelationOid(relOid, AccessExclusiveLock);
    }
    // Add to our list of objects to move
    relations = lappend_oid(relations, relOid);
  }
  table_endscan(scan);
  table_close(rel, AccessShareLock);
  if (relations === null) {
    ereport(18, $c, 18425, 'AlterTableMoveAll')?.(errcode(33554464), errmsg("no matching relations in tablespace \"%s\" found", orig_tablespaceoid === 0 ? $("(database default)") : get_tablespace_name(orig_tablespaceoid)));
  }
  // Everything is locked, loop through and move all of the relations.
  for (let l__state = { l: relations, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let cmds: List = null;
    const cmd: AlterTableCmd = makeNode(AlterTableCmd, T_AlterTableCmd);
    cmd.subtype = AT_SetTableSpace;
    cmd.name = stmt.new_tablespacename;
    cmds = lappend(cmds, cmd);
    EventTriggerAlterTableStart(stmt as any as Node);
    // OID is set by AlterTableInternal
    AlterTableInternal(l.oid_value, cmds, false);
    EventTriggerAlterTableEnd();
  }
  return new_tablespaceoid;
}

export function index_copy_data(rel: RelationData, newrlocator: RelFileLocator): void {
  let dstrel: SMgrRelationData = null;
  // Since we copy the file directly without looking at the shared buffers,
  // we'd better first flush out any pages of the source relation that are
  // in shared buffers.  We assume no new changes will be made while we are
  // holding exclusive lock on the rel.
  FlushRelationBuffers(rel);
  // Create and copy all forks of the relation, and schedule unlinking of
  // old physical files.
  //
  // NOTE: any conflict in relfilenumber value will be caught in
  // RelationCreateStorage().
  dstrel = RelationCreateStorage(setPlain(RelFileLocator.alloc(), newrlocator, 12), rel.rd_rel.relpersistence, true);
  // copy main fork
  RelationCopyStorage(RelationGetSmgr(rel), dstrel, MAIN_FORKNUM, rel.rd_rel.relpersistence);
  // copy those extra forks that exist
  for (let forkNum: ForkNumber = MAIN_FORKNUM + 1; (forkNum | 0) <= MAX_FORKNUM; forkNum++) {
    if (smgrexists(RelationGetSmgr(rel), forkNum)) {
      smgrcreate(dstrel, forkNum, false);
      // WAL log creation if the relation is persistent, or this is the
      // init fork of an unlogged relation.
      if (rel.rd_rel.relpersistence === 112 /* 'p' */ || rel.rd_rel.relpersistence === RELPERSISTENCE_UNLOGGED && (forkNum | 0) === INIT_FORKNUM) {
        log_smgrcreate(newrlocator, forkNum);
      }
      RelationCopyStorage(RelationGetSmgr(rel), dstrel, forkNum, rel.rd_rel.relpersistence);
    }
  }
  // drop old relation, and close new one
  RelationDropStorage(rel);
  smgrclose(dstrel);
}

/**
 * ALTER TABLE ENABLE/DISABLE TRIGGER
 *
 * We just pass this off to trigger.c.
 */
export function ATExecEnableDisableTrigger(rel: RelationData, trigname: Ptr, fires_when: number, skip_system: boolean, recurse: boolean, lockmode: LOCKMODE): void {
  EnableDisableTrigger(rel, trigname, InvalidOid, fires_when, skip_system, recurse, lockmode);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
}

/**
 * ALTER TABLE ENABLE/DISABLE RULE
 *
 * We just pass this off to rewriteDefine.c.
 */
export function ATExecEnableDisableRule(rel: RelationData, rulename: Ptr, fires_when: number, lockmode: LOCKMODE): void {
  EnableDisableRule(rel, rulename, fires_when);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
}

/**
 * Preparation phase of [NO] INHERIT
 *
 * Check the relation defined as a child.
 */
export function ATPrepChangeInherit(child_rel: RelationData): void {
  if (child_rel.rd_rel.reloftype) {
    throw ereport(21, $c, 18545, 'ATPrepChangeInherit')(errcode(151027844), errmsg("cannot change inheritance of typed table"));
  }
  if (child_rel.rd_rel.relispartition) {
    throw ereport(21, $c, 18550, 'ATPrepChangeInherit')(errcode(151027844), errmsg("cannot change inheritance of a partition"));
  }
}

/**
 * ALTER TABLE INHERIT
 *
 * Return the address of the new parent relation.
 */
export function ATExecAddInherit(child_rel: RelationData, parent: RangeVar, lockmode: LOCKMODE): ObjectAddress {
  let parent_rel: RelationData = null;
  let children: List = null;
  let trigger_name: Ptr = null;
  // A self-exclusive lock is needed here.  See the similar case in
  // MergeAttributes() for a full explanation.
  parent_rel = table_openrv(parent, ShareUpdateExclusiveLock);
  // Must be owner of both parent and child -- child was checked by
  // ATSimplePermissions call in ATPrepCmd
  ATSimplePermissions(AT_AddInherit, parent_rel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
  // Permanent rels cannot inherit from temporary ones
  if (parent_rel.rd_rel.relpersistence === RELPERSISTENCE_TEMP && child_rel.rd_rel.relpersistence !== RELPERSISTENCE_TEMP) {
    throw ereport(21, $c, 18584, 'ATExecAddInherit')(errcode(151027844), errmsg("cannot inherit from temporary relation \"%s\"", parent_rel.rd_rel.relname.data));
  }
  // If parent rel is temp, it must belong to this session
  if (parent_rel.rd_rel.relpersistence === 116 /* 't' */ && !parent_rel.rd_islocaltemp) {
    throw ereport(21, $c, 18591, 'ATExecAddInherit')(errcode(151027844), errmsg("cannot inherit from temporary relation of another session"));
  }
  // Ditto for the child
  if (child_rel.rd_rel.relpersistence === 116 /* 't' */ && !child_rel.rd_islocaltemp) {
    throw ereport(21, $c, 18597, 'ATExecAddInherit')(errcode(151027844), errmsg("cannot inherit to temporary relation of another session"));
  }
  // Prevent partitioned tables from becoming inheritance parents
  if (parent_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 18603, 'ATExecAddInherit')(errcode(151027844), errmsg("cannot inherit from partitioned table \"%s\"", parent.relname));
  }
  // Likewise for partitions
  if (parent_rel.rd_rel.relispartition) {
    throw ereport(21, $c, 18610, 'ATExecAddInherit')(errcode(151027844), errmsg("cannot inherit from a partition"));
  }
  // Prevent circularity by seeing if proposed parent inherits from child.
  // (In particular, this disallows making a rel inherit from itself.)
  //
  // This is not completely bulletproof because of race conditions: in
  // multi-level inheritance trees, someone else could concurrently be
  // making another inheritance link that closes the loop but does not join
  // either of the rels we have locked.  Preventing that seems to require
  // exclusive locks on the entire inheritance tree, which is a cure worse
  // than the disease.  find_all_inheritors() will cope with circularity
  // anyway, so don't sweat it too much.
  //
  // We use weakest lock we can on child's children, namely AccessShareLock.
  children = find_all_inheritors(child_rel.rd_id, AccessShareLock, null);
  if (list_member_oid(children, parent_rel.rd_id)) {
    throw ereport(21, $c, 18632, 'ATExecAddInherit')(errcode(117571716), errmsg("circular inheritance not allowed"), errdetail("\"%s\" is already a child of \"%s\".", parent.relname, child_rel.rd_rel.relname.data));
  }
  // If child_rel has row-level triggers with transition tables, we
  // currently don't allow it to become an inheritance child.  See also
  // prohibitions in ATExecAttachPartition() and CreateTrigger().
  trigger_name = FindTriggerIncompatibleWithInheritance(child_rel.trigdesc);
  if (trigger_name !== null) {
    throw ereport(21, $c, 18646, 'ATExecAddInherit')(errcode(1088), errmsg("trigger \"%s\" prevents table \"%s\" from becoming an inheritance child", trigger_name, child_rel.rd_rel.relname.data), errdetail("ROW triggers with transition tables are not supported in inheritance hierarchies."));
  }
  // OK to create inheritance
  CreateInheritance(child_rel, parent_rel, false);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = parent_rel.rd_id;
  address.objectSubId = 0;
  // keep our lock on the parent relation until commit
  table_close(parent_rel, NoLock);
  return address;
}

/**
 * CreateInheritance
 *   Catalog manipulation portion of creating inheritance between a child
 *   table and a parent table.
 *
 * This verifies that all the columns and check constraints of the parent
 * appear in the child and that they have the same data types and expressions.
 *
 * Common to ATExecAddInherit() and ATExecAttachPartition().
 */
export function CreateInheritance(child_rel: RelationData, parent_rel: RelationData, ispartition: boolean): void {
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let inheritsTuple: HeapTupleData = null;
  let inhseqno: number = 0;
  // Note: get RowExclusiveLock because we will write pg_inherits below.
  catalogRelation = table_open(InheritsRelationId, RowExclusiveLock);
  const key = new ScanKeyData();
  // Check for duplicates in the list of parents, and determine the highest
  // inhseqno already present; we'll use the next one for the new parent.
  // Also, if proposed child is a partition, it cannot already be
  // inheriting.
  //
  // Note: we do not reject the case where the child already inherits from
  // the parent indirectly; CREATE TABLE doesn't reject comparable cases.
  ScanKeyInit(key, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(child_rel.rd_id));
  scan = systable_beginscan(catalogRelation, InheritsRelidSeqnoIndexId, true, null, 1, key);
  // inhseqno sequences start at 1
  inhseqno = 0;
  while ((inheritsTuple = systable_getnext(scan)) !== null) {
    const inh: FormData_pg_inherits = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple));
    if (inh.inhparent === parent_rel.rd_id) {
      throw ereport(21, $c, 18709, 'CreateInheritance')(errcode(117571716), errmsg("relation \"%s\" would be inherited from more than once", parent_rel.rd_rel.relname.data));
    }
    if (inh.inhseqno > inhseqno) {
      inhseqno = inh.inhseqno;
    }
  }
  systable_endscan(scan);
  // Match up the columns and bump attinhcount as needed
  MergeAttributesIntoExisting(child_rel, parent_rel, ispartition);
  // Match up the constraints and bump coninhcount as needed
  MergeConstraintsIntoExisting(child_rel, parent_rel);
  // OK, it looks valid.  Make the catalog entries that show inheritance.
  StoreCatalogInheritance1(child_rel.rd_id, parent_rel.rd_id, inhseqno + 1, catalogRelation, parent_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE);
  // Now we're done with pg_inherits
  table_close(catalogRelation, RowExclusiveLock);
}

/**
 * Obtain the source-text form of the constraint expression for a check
 * constraint, given its pg_constraint tuple
 */
export function decompile_conbin(contup: HeapTupleData, tupdesc: TupleDescData): Ptr {
  let con: FormData_pg_constraint = null;
  const isnull = [false];
  let attr: Datum = 0;
  let expr: Datum = 0;
  con = FormData_pg_constraint.of(GETSTRUCT(contup));
  attr = heap_getattr(contup, Anum_pg_constraint_conbin, tupdesc, isnull);
  if (isnull[0]) {
    throw elog(21, $c, 18754, 'decompile_conbin')("null conbin for constraint %u", con.oid);
  }
  expr = DirectFunctionCall2Coll(pg_get_expr, 0, attr, ObjectIdGetDatum(con.conrelid));
  return text_to_cstring(DatumGetPointer(expr));
}

/**
 * Determine whether two check constraints are functionally equivalent
 *
 * The test we apply is to see whether they reverse-compile to the same
 * source string.  This insulates us from issues like whether attributes
 * have the same physical column numbers in parent and child relations.
 *
 * Note that we ignore enforceability as there are cases where constraints
 * with differing enforceability are allowed.
 */
export function constraints_equivalent(a: HeapTupleData, b: HeapTupleData, tupleDesc: TupleDescData): boolean {
  const acon: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(a));
  const bcon: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(b));
  if (acon.condeferrable !== bcon.condeferrable || acon.condeferred !== bcon.condeferred || strcmp(decompile_conbin(a, tupleDesc), decompile_conbin(b, tupleDesc)) !== 0) {
    return false;
  } else {
    return true;
  }
}

/**
 * Check columns in child table match up with columns in parent, and increment
 * their attinhcount.
 *
 * Called by CreateInheritance
 *
 * Currently all parent columns must be found in child. Missing columns are an
 * error.  One day we might consider creating new columns like CREATE TABLE
 * does.  However, that is widely unpopular --- in the common use case of
 * partitioned tables it's a foot-gun.
 *
 * The data type must match exactly. If the parent column is NOT NULL then
 * the child must be as well. Defaults are not compared, however.
 */
export function MergeAttributesIntoExisting(child_rel: RelationData, parent_rel: RelationData, ispartition: boolean): void {
  let $n: number;
  let attrrel: RelationData = null;
  let parent_desc: TupleDescData = null;
  attrrel = table_open(AttributeRelationId, RowExclusiveLock);
  parent_desc = parent_rel.rd_att;
  for (let parent_attno: AttrNumber = 1; parent_attno <= parent_desc.natts; parent_attno++) {
    const parent_att: FormData_pg_attribute = TupleDescAttr(parent_desc, parent_attno - 1);
    const parent_attname: Ptr = parent_att.attname.data;
    let tuple: HeapTupleData = null;
    // Ignore dropped columns in the parent.
    if (parent_att.attisdropped) {
      continue;
    }
    // Find same column in child (matching on column name).
    tuple = SearchSysCacheCopyAttName(child_rel.rd_id, parent_attname);
    if (tuple !== null) {
      const child_att: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(tuple));
      if (parent_att.atttypid !== child_att.atttypid || parent_att.atttypmod !== child_att.atttypmod) {
        throw ereport(21, $c, 18827, 'MergeAttributesIntoExisting')(errcode(67141764), errmsg("child table \"%s\" has different type for column \"%s\"", child_rel.rd_rel.relname.data, parent_attname));
      }
      if (parent_att.attcollation !== child_att.attcollation) {
        throw ereport(21, $c, 18833, 'MergeAttributesIntoExisting')(errcode(17432708), errmsg("child table \"%s\" has different collation for column \"%s\"", child_rel.rd_rel.relname.data, parent_attname));
      }
      // If the parent has a not-null constraint that's not NO INHERIT,
      // make sure the child has one too.
      //
      // Other constraints are checked elsewhere.
      if (parent_att.attnotnull && !child_att.attnotnull) {
        let contup: HeapTupleData = null;
        contup = findNotNullConstraintAttnum(parent_rel.rd_id, parent_att.attnum);
        if (contup !== null && !FormData_pg_constraint.of(GETSTRUCT(contup)).connoinherit) {
          throw ereport(21, $c, 18852, 'MergeAttributesIntoExisting')(errcode(67141764), errmsg("column \"%s\" in child table \"%s\" must be marked NOT NULL", parent_attname, child_rel.rd_rel.relname.data));
        }
      }
      // Child column must be generated if and only if parent column is.
      if (parent_att.attgenerated !== 0 && child_att.attgenerated === 0) {
        throw ereport(21, $c, 18862, 'MergeAttributesIntoExisting')(errcode(67141764), errmsg("column \"%s\" in child table must be a generated column", parent_attname));
      }
      if (child_att.attgenerated !== 0 && parent_att.attgenerated === 0) {
        throw ereport(21, $c, 18866, 'MergeAttributesIntoExisting')(errcode(67141764), errmsg("column \"%s\" in child table must not be a generated column", parent_attname));
      }
      if (parent_att.attgenerated !== 0 && child_att.attgenerated !== 0 && child_att.attgenerated !== parent_att.attgenerated) {
        throw ereport(21, $c, 18871, 'MergeAttributesIntoExisting')(errcode(67141764), errmsg("column \"%s\" inherits from generated column of different kind", parent_attname), errdetail("Parent column is %s, child column is %s.", parent_att.attgenerated === 115 /* 's' */ ? $("STORED") : $("VIRTUAL"), child_att.attgenerated === 115 /* 's' */ ? $("STORED") : $("VIRTUAL")));
      }
      // Regular inheritance children are independent enough not to
      // inherit identity columns.  But partitions are integral part of
      // a partitioned table and inherit identity column.
      if (ispartition) {
        child_att.attidentity = parent_att.attidentity;
      }
      // OK, bump the child column's inheritance count.  (If we fail
      // later on, this change will just roll back.)
      if (($n = child_att.attinhcount + 1) !== (child_att.attinhcount = toInt16($n))) {
        throw ereport(21, $c, 18892, 'MergeAttributesIntoExisting')(errcode(261), errmsg("too many inheritance parents"));
      }
      // In case of partitions, we must enforce that value of attislocal
      // is same in all partitions. (Note: there are only inherited
      // attributes in partitions)
      if (parent_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
        child_att.attislocal = false;
      }
      CatalogTupleUpdate(attrrel, tuple.t_self, tuple);
      heap_freetuple(tuple);
    } else {
      throw ereport(21, $c, 18912, 'MergeAttributesIntoExisting')(errcode(67141764), errmsg("child table is missing column \"%s\"", parent_attname));
    }
  }
  table_close(attrrel, RowExclusiveLock);
}

/**
 * Check constraints in child table match up with constraints in parent,
 * and increment their coninhcount.
 *
 * Constraints that are marked ONLY in the parent are ignored.
 *
 * Called by CreateInheritance
 *
 * Currently all constraints in parent must be present in the child. One day we
 * may consider adding new constraints like CREATE TABLE does.
 *
 * XXX This is O(N^2) which may be an issue with tables with hundreds of
 * constraints. As long as tables have more like 10 constraints it shouldn't be
 * a problem though. Even 100 constraints ought not be the end of the world.
 *
 * XXX See MergeWithExistingConstraint too if you change this code.
 */
export function MergeConstraintsIntoExisting(child_rel: RelationData, parent_rel: RelationData): void {
  let $n: number;
  let constraintrel: RelationData = null;
  let parent_scan: SysScanDescData = null;
  let parent_tuple: HeapTupleData = null;
  const parent_relid: Oid = parent_rel.rd_id;
  let attmap: AttrMap = null;
  constraintrel = table_open(ConstraintRelationId, RowExclusiveLock);
  const parent_key = new ScanKeyData();
  // Outer loop scans through the parent's constraint definitions
  ScanKeyInit(parent_key, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parent_relid));
  parent_scan = systable_beginscan(constraintrel, ConstraintRelidTypidNameIndexId, true, null, 1, parent_key);
  attmap = build_attrmap_by_name(parent_rel.rd_att, child_rel.rd_att, true);
  while ((parent_tuple = systable_getnext(parent_scan)) !== null) {
    const parent_con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(parent_tuple));
    let child_scan: SysScanDescData = null;
    let child_tuple: HeapTupleData = null;
    let parent_attno: AttrNumber = 0;
    let found: boolean = false;
    if (parent_con.contype !== CONSTRAINT_CHECK && parent_con.contype !== CONSTRAINT_NOTNULL) {
      continue;
    }
    // if the parent's constraint is marked NO INHERIT, it's not inherited
    if (parent_con.connoinherit) {
      continue;
    }
    if (parent_con.contype === CONSTRAINT_NOTNULL) {
      parent_attno = extractNotNullColumn(parent_tuple);
    } else {
      parent_attno = InvalidAttrNumber;
    }
    const child_key = new ScanKeyData();
    // Search for a child constraint matching this one
    ScanKeyInit(child_key, Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(child_rel.rd_id));
    child_scan = systable_beginscan(constraintrel, ConstraintRelidTypidNameIndexId, true, null, 1, child_key);
    while ((child_tuple = systable_getnext(child_scan)) !== null) {
      let child_con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(child_tuple));
      let child_copy: HeapTupleData = null;
      if (child_con.contype !== parent_con.contype) {
        continue;
      }
      // CHECK constraint are matched by constraint name, NOT NULL ones
      // by attribute number.
      if (child_con.contype === CONSTRAINT_CHECK) {
        if (strcmp(parent_con.conname.data, child_con.conname.data) !== 0) {
          continue;
        }
      } else if (child_con.contype === CONSTRAINT_NOTNULL) {
        let parent_attr: FormData_pg_attribute = null;
        let child_attr: FormData_pg_attribute = null;
        let child_attno: AttrNumber = 0;
        parent_attr = TupleDescAttr(parent_rel.rd_att, parent_attno - 1);
        child_attno = extractNotNullColumn(child_tuple);
        if (parent_attno !== attmap.attnums[child_attno - 1]) {
          continue;
        }
        child_attr = TupleDescAttr(child_rel.rd_att, child_attno - 1);
        // there shouldn't be constraints on dropped columns
        if (parent_attr.attisdropped || child_attr.attisdropped) {
          throw elog(21, $c, 19024, 'MergeConstraintsIntoExisting')("found not-null constraint on dropped columns");
        }
      }
      if (child_con.contype === CONSTRAINT_CHECK && !constraints_equivalent(parent_tuple, child_tuple, constraintrel.rd_att)) {
        throw ereport(21, $c, 19029, 'MergeConstraintsIntoExisting')(errcode(67141764), errmsg("child table \"%s\" has different definition for check constraint \"%s\"", child_rel.rd_rel.relname.data, parent_con.conname.data));
      }
      // If the child constraint is "no inherit" then cannot merge
      if (child_con.connoinherit) {
        throw ereport(21, $c, 19038, 'MergeConstraintsIntoExisting')(errcode(117833860), errmsg("constraint \"%s\" conflicts with non-inherited constraint on child table \"%s\"", child_con.conname.data, child_rel.rd_rel.relname.data));
      }
      // If the child constraint is "not valid" then cannot merge with a
      // valid parent constraint
      if (parent_con.convalidated && child_con.conenforced && !child_con.convalidated) {
        throw ereport(21, $c, 19049, 'MergeConstraintsIntoExisting')(errcode(117833860), errmsg("constraint \"%s\" conflicts with NOT VALID constraint on child table \"%s\"", child_con.conname.data, child_rel.rd_rel.relname.data));
      }
      // A NOT ENFORCED child constraint cannot be merged with an
      // ENFORCED parent constraint. However, the reverse is allowed,
      // where the child constraint is ENFORCED.
      if (parent_con.conenforced && !child_con.conenforced) {
        throw ereport(21, $c, 19060, 'MergeConstraintsIntoExisting')(errcode(117833860), errmsg("constraint \"%s\" conflicts with NOT ENFORCED constraint on child table \"%s\"", child_con.conname.data, child_rel.rd_rel.relname.data));
      }
      // OK, bump the child constraint's inheritance count.  (If we fail
      // later on, this change will just roll back.)
      child_copy = heap_copytuple(child_tuple);
      child_con = FormData_pg_constraint.of(GETSTRUCT(child_copy));
      if (($n = child_con.coninhcount + 1) !== (child_con.coninhcount = toInt16($n))) {
        throw ereport(21, $c, 19074, 'MergeConstraintsIntoExisting')(errcode(261), errmsg("too many inheritance parents"));
      }
      // In case of partitions, an inherited constraint must be
      // inherited only once since it cannot have multiple parents and
      // it is never considered local.
      if (parent_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
        child_con.conislocal = false;
      }
      CatalogTupleUpdate(constraintrel, child_copy.t_self, child_copy);
      heap_freetuple(child_copy);
      found = true;
      break;
    }
    systable_endscan(child_scan);
    if (!found) {
      if (parent_con.contype === CONSTRAINT_NOTNULL) {
        throw ereport(21, $c, 19101, 'MergeConstraintsIntoExisting')(errcode(67141764), errmsg("column \"%s\" in child table \"%s\" must be marked NOT NULL", get_attname(parent_relid, extractNotNullColumn(parent_tuple), false), child_rel.rd_rel.relname.data));
      }
      throw ereport(21, $c, 19109, 'MergeConstraintsIntoExisting')(errcode(67141764), errmsg("child table is missing constraint \"%s\"", parent_con.conname.data));
    }
  }
  systable_endscan(parent_scan);
  table_close(constraintrel, RowExclusiveLock);
}

/**
 * ALTER TABLE NO INHERIT
 *
 * Return value is the address of the relation that is no longer parent.
 */
export function ATExecDropInherit(rel: RelationData, parent: RangeVar, lockmode: LOCKMODE): ObjectAddress {
  let parent_rel: RelationData = null;
  // AccessShareLock on the parent is probably enough, seeing that DROP
  // TABLE doesn't lock parent tables at all.  We need some lock since we'll
  // be inspecting the parent's schema.
  parent_rel = table_openrv(parent, AccessShareLock);
  // We don't bother to check ownership of the parent table --- ownership of
  // the child is presumed enough rights.
  // Off to RemoveInheritance() where most of the work happens
  RemoveInheritance(rel, parent_rel, false);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = parent_rel.rd_id;
  address.objectSubId = 0;
  // keep our lock on the parent relation until commit
  table_close(parent_rel, NoLock);
  return address;
}

/**
 * MarkInheritDetached
 *
 * Set inhdetachpending for a partition, for ATExecDetachPartition
 * in concurrent mode.  While at it, verify that no other partition is
 * already pending detach.
 */
export function MarkInheritDetached(child_rel: RelationData, parent_rel: RelationData): void {
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let inheritsTuple: HeapTupleData = null;
  let found: boolean = false;
  // Find pg_inherits entries by inhparent.  (We need to scan them all in
  // order to verify that no other partition is pending detach.)
  catalogRelation = table_open(InheritsRelationId, RowExclusiveLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_inherits_inhparent, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parent_rel.rd_id));
  scan = systable_beginscan(catalogRelation, InheritsParentIndexId, true, null, 1, key);
  while ((inheritsTuple = systable_getnext(scan)) !== null) {
    let inhForm: FormData_pg_inherits = null;
    inhForm = FormData_pg_inherits.of(GETSTRUCT(inheritsTuple));
    if (inhForm.inhdetachpending) {
      throw ereport(21, $c, 19191, 'MarkInheritDetached')(errcode(325), errmsg("partition \"%s\" already pending detach in partitioned table \"%s.%s\"", get_rel_name(inhForm.inhrelid), get_namespace_name(parent_rel.rd_rel.relnamespace), parent_rel.rd_rel.relname.data), errhint("Use ALTER TABLE ... DETACH PARTITION ... FINALIZE to complete the pending detach operation."));
    }
    if (inhForm.inhrelid === child_rel.rd_id) {
      let newtup: HeapTupleData = null;
      newtup = heap_copytuple(inheritsTuple);
      FormData_pg_inherits.of(GETSTRUCT(newtup)).inhdetachpending = true;
      CatalogTupleUpdate(catalogRelation, inheritsTuple.t_self, newtup);
      found = true;
      heap_freetuple(newtup);
      // keep looking, to ensure we catch others pending detach
    }
  }
  // Done
  systable_endscan(scan);
  table_close(catalogRelation, RowExclusiveLock);
  if (!found) {
    throw ereport(21, $c, 19220, 'MarkInheritDetached')(errcode(16908420), errmsg("relation \"%s\" is not a partition of relation \"%s\"", child_rel.rd_rel.relname.data, parent_rel.rd_rel.relname.data));
  }
}

/**
 * RemoveInheritance
 *
 * Drop a parent from the child's parents. This just adjusts the attinhcount
 * and attislocal of the columns and removes the pg_inherit and pg_depend
 * entries.  expect_detached is passed down to DeleteInheritsTuple, q.v..
 *
 * If attinhcount goes to 0 then attislocal gets set to true. If it goes back
 * up attislocal stays true, which means if a child is ever removed from a
 * parent then its columns will never be automatically dropped which may
 * surprise. But at least we'll never surprise by dropping columns someone
 * isn't expecting to be dropped which would actually mean data loss.
 *
 * coninhcount and conislocal for inherited constraints are adjusted in
 * exactly the same way.
 *
 * Common to ATExecDropInherit() and ATExecDetachPartition().
 */
export function RemoveInheritance(child_rel: RelationData, parent_rel: RelationData, expect_detached: boolean): void {
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let attributeTuple: HeapTupleData = null;
  let constraintTuple: HeapTupleData = null;
  let attmap: AttrMap = null;
  let connames: List = null;
  let nncolumns: List = null;
  let found: boolean = false;
  let is_partitioning: boolean = false;
  is_partitioning = parent_rel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE;
  found = DeleteInheritsTuple(child_rel.rd_id, parent_rel.rd_id, expect_detached, child_rel.rd_rel.relname.data);
  if (!found) {
    if (is_partitioning) {
      throw ereport(21, $c, 19268, 'RemoveInheritance')(errcode(16908420), errmsg("relation \"%s\" is not a partition of relation \"%s\"", child_rel.rd_rel.relname.data, parent_rel.rd_rel.relname.data));
    } else {
      throw ereport(21, $c, 19274, 'RemoveInheritance')(errcode(16908420), errmsg("relation \"%s\" is not a parent of relation \"%s\"", parent_rel.rd_rel.relname.data, child_rel.rd_rel.relname.data));
    }
  }
  // Search through child columns looking for ones matching parent rel
  catalogRelation = table_open(AttributeRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_attribute_attrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(child_rel.rd_id));
  scan = systable_beginscan(catalogRelation, AttributeRelidNumIndexId, true, null, 1, firstOf(key));
  while ((attributeTuple = systable_getnext(scan)) !== null) {
    const att: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(attributeTuple));
    // Ignore if dropped or not inherited
    if (att.attisdropped) {
      continue;
    }
    if (att.attinhcount <= 0) {
      continue;
    }
    if (SearchSysCacheExistsAttName(parent_rel.rd_id, att.attname.data)) {
      // Decrement inhcount and possibly set islocal to true
      const copyTuple: HeapTupleData = heap_copytuple(attributeTuple);
      const copy_att: FormData_pg_attribute = FormData_pg_attribute.of(GETSTRUCT(copyTuple));
      copy_att.attinhcount--;
      if (copy_att.attinhcount === 0) {
        copy_att.attislocal = true;
      }
      CatalogTupleUpdate(catalogRelation, copyTuple.t_self, copyTuple);
      heap_freetuple(copyTuple);
    }
  }
  systable_endscan(scan);
  table_close(catalogRelation, RowExclusiveLock);
  // Likewise, find inherited check and not-null constraints and disinherit
  // them. To do this, we first need a list of the names of the parent's
  // check constraints.  (We cheat a bit by only checking for name matches,
  // assuming that the expressions will match.)
  //
  // For NOT NULL columns, we store column numbers to match, mapping them in
  // to the child rel's attribute numbers.
  attmap = build_attrmap_by_name(child_rel.rd_att, parent_rel.rd_att, false);
  catalogRelation = table_open(ConstraintRelationId, RowExclusiveLock);
  ScanKeyInit(key[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parent_rel.rd_id));
  scan = systable_beginscan(catalogRelation, ConstraintRelidTypidNameIndexId, true, null, 1, firstOf(key));
  connames = null;
  nncolumns = null;
  while ((constraintTuple = systable_getnext(scan)) !== null) {
    const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(constraintTuple));
    if (con.connoinherit) {
      continue;
    }
    if (con.contype === CONSTRAINT_CHECK) {
      connames = lappend(connames, pstrdup(con.conname.data));
    }
    if (con.contype === CONSTRAINT_NOTNULL) {
      const parent_attno: AttrNumber = extractNotNullColumn(constraintTuple);
      nncolumns = lappend_int(nncolumns, attmap.attnums[parent_attno - 1]);
    }
  }
  systable_endscan(scan);
  // Now scan the child's constraints to find matches
  ScanKeyInit(key[0], Anum_pg_constraint_conrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(child_rel.rd_id));
  scan = systable_beginscan(catalogRelation, ConstraintRelidTypidNameIndexId, true, null, 1, firstOf(key));
  while ((constraintTuple = systable_getnext(scan)) !== null) {
    const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(constraintTuple));
    let match: boolean = false;
    // Match CHECK constraints by name, not-null constraints by column
    // number, and ignore all others.
    if (con.contype === CONSTRAINT_CHECK) {
      {
        let chkname: Ptr = null;
        let chkname__outerloop: Ptr = intPtr(1);
        for (; chkname__outerloop; chkname__outerloop = null) {
          for (let chkname__state = { l: connames, i: 0 } as ForEachState; chkname__state.l !== null && chkname__state.i < chkname__state.l.length && (chkname = ListCell.at(chkname__state.l.elements, chkname__state.i).ptr_value, true); chkname__state.i++) {
            if (con.contype === CONSTRAINT_CHECK && strcmp(con.conname.data, chkname) === 0) {
              match = true;
              connames = chkname__state.l = list_delete_nth_cell(connames, chkname__state.i--);
              break;
            }
          }
        }
      }
    } else if (con.contype === CONSTRAINT_NOTNULL) {
      const child_attno: AttrNumber = extractNotNullColumn(constraintTuple);
      {
        let prevattno: number = 0;
        let prevattno__outerloop: number = 1;
        for (; prevattno__outerloop; prevattno__outerloop = 0) {
          for (let prevattno__state = { l: nncolumns, i: 0 } as ForEachState; prevattno__state.l !== null && prevattno__state.i < prevattno__state.l.length && (prevattno = ListCell.at(prevattno__state.l.elements, prevattno__state.i).int_value, true); prevattno__state.i++) {
            if (prevattno === child_attno) {
              match = true;
              nncolumns = prevattno__state.l = list_delete_nth_cell(nncolumns, prevattno__state.i--);
              break;
            }
          }
        }
      }
    } else {
      continue;
    }
    if (match) {
      // Decrement inhcount and possibly set islocal to true
      const copyTuple: HeapTupleData = heap_copytuple(constraintTuple);
      const copy_con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(copyTuple));
      if (copy_con.coninhcount <= 0) {
        // shouldn't happen
        throw elog(21, $c, 19416, 'RemoveInheritance')("relation %u has non-inherited constraint \"%s\"", child_rel.rd_id, copy_con.conname.data);
      }
      copy_con.coninhcount--;
      if (copy_con.coninhcount === 0) {
        copy_con.conislocal = true;
      }
      CatalogTupleUpdate(catalogRelation, copyTuple.t_self, copyTuple);
      heap_freetuple(copyTuple);
    }
  }
  // We should have matched all constraints
  if (connames !== null || nncolumns !== null) {
    throw elog(21, $c, 19430, 'RemoveInheritance')("%d unmatched constraints while removing inheritance from \"%s\" to \"%s\"", list_length(connames) + list_length(nncolumns), child_rel.rd_rel.relname.data, parent_rel.rd_rel.relname.data);
  }
  systable_endscan(scan);
  table_close(catalogRelation, RowExclusiveLock);
  drop_parent_dependency(child_rel.rd_id, RelationRelationId, parent_rel.rd_id, (is_partitioning ? DEPENDENCY_AUTO : DEPENDENCY_NORMAL) >>> 0);
  // Post alter hook of this inherits. Since object_access_hook doesn't take
  // multiple object identifiers, we relay oid of parent relation using
  // auxiliary_id argument.
  if (object_access_hook) {
    RunObjectPostAlterHook(2611, child_rel.rd_id, 0, parent_rel.rd_id, false);
  }
}

/**
 * Drop the dependency created by StoreCatalogInheritance1 (CREATE TABLE
 * INHERITS/ALTER TABLE INHERIT -- refclassid will be RelationRelationId) or
 * heap_create_with_catalog (CREATE TABLE OF/ALTER TABLE OF -- refclassid will
 * be TypeRelationId).  There's no convenient way to do this, so go trawling
 * through pg_depend.
 */
export function drop_parent_dependency(relid: Oid, refclassid: Oid, refobjid: Oid, deptype: DependencyType): void {
  let catalogRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let depTuple: HeapTupleData = null;
  catalogRelation = table_open(DependRelationId, RowExclusiveLock);
  const key = allocArray(ScanKeyData, 3);
  ScanKeyInit(key[0], Anum_pg_depend_classid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_objid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  ScanKeyInit(key[2], Anum_pg_depend_objsubid, BTEqualStrategyNumber, F_INT4EQ, Int32GetDatum(0));
  scan = systable_beginscan(catalogRelation, DependDependerIndexId, true, null, 3, firstOf(key));
  while ((depTuple = systable_getnext(scan)) !== null) {
    const dep: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(depTuple));
    if (dep.refclassid === refclassid && dep.refobjid === refobjid && dep.refobjsubid === 0 && dep.deptype >>> 0 === deptype) {
      CatalogTupleDelete(catalogRelation, depTuple.t_self);
    }
  }
  systable_endscan(scan);
  table_close(catalogRelation, RowExclusiveLock);
}

/**
 * ALTER TABLE OF
 *
 * Attach a table to a composite type, as though it had been created with CREATE
 * TABLE OF.  All attname, atttypid, atttypmod and attcollation must match.  The
 * subject table must not have inheritance parents.  These restrictions ensure
 * that you cannot create a configuration impossible with CREATE TABLE OF alone.
 *
 * The address of the type is returned.
 */
export function ATExecAddOf(rel: RelationData, ofTypename: TypeName, lockmode: LOCKMODE): ObjectAddress {
  const relid: Oid = rel.rd_id;
  let typetuple: HeapTupleData = null;
  let typeform: FormData_pg_type = null;
  let typeid: Oid = 0;
  let inheritsRelation: RelationData = null;
  let relationRelation: RelationData = null;
  let scan: SysScanDescData = null;
  let table_attno: AttrNumber = 0;
  let type_attno: AttrNumber = 0;
  let typeTupleDesc: TupleDescData = null;
  let tableTupleDesc: TupleDescData = null;
  let classtuple: HeapTupleData = null;
  let aclresult: AclResult = 0;
  // Validate the type.
  typetuple = typenameType(null, ofTypename, null);
  check_of_type(typetuple);
  typeform = FormData_pg_type.of(GETSTRUCT(typetuple));
  typeid = typeform.oid;
  aclresult = object_aclcheck(TypeRelationId, typeid, GetUserId(), 256n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error_type(aclresult, typeid);
  }
  // Fail if the table has any inheritance parents.
  inheritsRelation = table_open(InheritsRelationId, AccessShareLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(relid));
  scan = systable_beginscan(inheritsRelation, InheritsRelidSeqnoIndexId, true, null, 1, key);
  if (systable_getnext(scan) !== null) {
    throw ereport(21, $c, 19550, 'ATExecAddOf')(errcode(151027844), errmsg("typed tables cannot inherit"));
  }
  systable_endscan(scan);
  table_close(inheritsRelation, AccessShareLock);
  // Check the tuple descriptors for compatibility.  Unlike inheritance, we
  // require that the order also match.  However, attnotnull need not match.
  typeTupleDesc = lookup_rowtype_tupdesc(typeid, -1);
  tableTupleDesc = rel.rd_att;
  table_attno = 1;
  for (type_attno = 1; type_attno <= typeTupleDesc.natts; type_attno++) {
    let type_attr: FormData_pg_attribute = null;
    let table_attr: FormData_pg_attribute = null;
    let type_attname: Ptr = null;
    let table_attname: Ptr = null;
    // Get the next non-dropped type attribute.
    type_attr = TupleDescAttr(typeTupleDesc, type_attno - 1);
    if (type_attr.attisdropped) {
      continue;
    }
    type_attname = type_attr.attname.data;
    // Get the next non-dropped table attribute.
    do {
      if (table_attno > tableTupleDesc.natts) {
        throw ereport(21, $c, 19580, 'ATExecAddOf')(errcode(67141764), errmsg("table is missing column \"%s\"", type_attname));
      }
      table_attr = TupleDescAttr(tableTupleDesc, table_attno - 1);
      table_attno++;
    } while (table_attr.attisdropped);
    table_attname = table_attr.attname.data;
    // Compare name.
    if (strncmp(table_attname, type_attname, NAMEDATALEN) !== 0) {
      throw ereport(21, $c, 19591, 'ATExecAddOf')(errcode(67141764), errmsg("table has column \"%s\" where type requires \"%s\"", table_attname, type_attname));
    }
    // Compare type.
    if (table_attr.atttypid !== type_attr.atttypid || table_attr.atttypmod !== type_attr.atttypmod || table_attr.attcollation !== type_attr.attcollation) {
      throw ereport(21, $c, 19600, 'ATExecAddOf')(errcode(67141764), errmsg("table \"%s\" has different type for column \"%s\"", rel.rd_rel.relname.data, type_attname));
    }
  }
  if (typeTupleDesc.tdrefcount >= 0) {
    DecrTupleDescRefCount(typeTupleDesc);
  }
  // Any remaining columns at the end of the table had better be dropped.
  for (; table_attno <= tableTupleDesc.natts; table_attno++) {
    const table_attr: FormData_pg_attribute = TupleDescAttr(tableTupleDesc, table_attno - 1);
    if (!table_attr.attisdropped) {
      throw ereport(21, $c, 19614, 'ATExecAddOf')(errcode(67141764), errmsg("table has extra column \"%s\"", table_attr.attname.data));
    }
  }
  // If the table was already typed, drop the existing dependency.
  if (rel.rd_rel.reloftype) {
    drop_parent_dependency(relid, TypeRelationId, rel.rd_rel.reloftype, DEPENDENCY_NORMAL);
  }
  const tableobj = new ObjectAddress();
  // Record a dependency on the new type.
  tableobj.classId = RelationRelationId;
  tableobj.objectId = relid;
  tableobj.objectSubId = 0;
  const typeobj = new ObjectAddress();
  typeobj.classId = TypeRelationId;
  typeobj.objectId = typeid;
  typeobj.objectSubId = 0;
  recordDependencyOn(tableobj, typeobj, DEPENDENCY_NORMAL);
  // Update pg_class.reloftype
  relationRelation = table_open(RelationRelationId, RowExclusiveLock);
  classtuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relid), 0, 0, 0);
  if (classtuple === null) {
    throw elog(21, $c, 19638, 'ATExecAddOf')("cache lookup failed for relation %u", relid);
  }
  FormData_pg_class.of(GETSTRUCT(classtuple)).reloftype = typeid;
  CatalogTupleUpdate(relationRelation, classtuple.t_self, classtuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, relid, 0, 0, false);
  }
  heap_freetuple(classtuple);
  table_close(relationRelation, RowExclusiveLock);
  ReleaseSysCache(typetuple);
  return typeobj;
}

/**
 * ALTER TABLE NOT OF
 *
 * Detach a typed table from its originating type.  Just clear reloftype and
 * remove the dependency.
 */
export function ATExecDropOf(rel: RelationData, lockmode: LOCKMODE): void {
  const relid: Oid = rel.rd_id;
  let relationRelation: RelationData = null;
  let tuple: HeapTupleData = null;
  if (rel.rd_rel.reloftype === 0) {
    throw ereport(21, $c, 19666, 'ATExecDropOf')(errcode(151027844), errmsg("\"%s\" is not a typed table", rel.rd_rel.relname.data));
  }
  // We don't bother to check ownership of the type --- ownership of the
  // table is presumed enough rights.  No lock required on the type, either.
  drop_parent_dependency(relid, TypeRelationId, rel.rd_rel.reloftype, DEPENDENCY_NORMAL);
  // Clear pg_class.reloftype
  relationRelation = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relid), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 19683, 'ATExecDropOf')("cache lookup failed for relation %u", relid);
  }
  FormData_pg_class.of(GETSTRUCT(tuple)).reloftype = InvalidOid;
  CatalogTupleUpdate(relationRelation, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, relid, 0, 0, false);
  }
  heap_freetuple(tuple);
  table_close(relationRelation, RowExclusiveLock);
}

/**
 * relation_mark_replica_identity: Update a table's replica identity
 *
 * Iff ri_type = REPLICA_IDENTITY_INDEX, indexOid must be the Oid of a suitable
 * index. Otherwise, it must be InvalidOid.
 *
 * Caller had better hold an exclusive lock on the relation, as the results
 * of running two of these concurrently wouldn't be pretty.
 */
export function relation_mark_replica_identity(rel: RelationData, ri_type: number, indexOid: Oid, is_internal: boolean): void {
  let pg_index: RelationData = null;
  let pg_class: RelationData = null;
  let pg_class_tuple: HeapTupleData = null;
  let pg_index_tuple: HeapTupleData = null;
  let pg_class_form: FormData_pg_class = null;
  let pg_index_form: FormData_pg_index = null;
  let index: ListCell = null;
  // Check whether relreplident has changed, and update it if so.
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  pg_class_tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(rel.rd_id), 0, 0, 0);
  if (pg_class_tuple === null) {
    throw elog(21, $c, 19721, 'relation_mark_replica_identity')("cache lookup failed for relation \"%s\"", rel.rd_rel.relname.data);
  }
  pg_class_form = FormData_pg_class.of(GETSTRUCT(pg_class_tuple));
  if (pg_class_form.relreplident !== ri_type) {
    pg_class_form.relreplident = ri_type;
    CatalogTupleUpdate(pg_class, pg_class_tuple.t_self, pg_class_tuple);
  }
  table_close(pg_class, RowExclusiveLock);
  heap_freetuple(pg_class_tuple);
  // Update the per-index indisreplident flags correctly.
  pg_index = table_open(IndexRelationId, RowExclusiveLock);
  for (let index__state = { l: RelationGetIndexList(rel), i: 0 } as ForEachState; index__state.l !== null && index__state.i < index__state.l.length ? (index = ListCell.at(index__state.l.elements, index__state.i), 1) : (index = null, 0); index__state.i++) {
    const thisIndexOid: Oid = index.oid_value;
    let dirty: boolean = false;
    pg_index_tuple = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(thisIndexOid), 0, 0, 0);
    if (pg_index_tuple === null) {
      throw elog(21, $c, 19744, 'relation_mark_replica_identity')("cache lookup failed for index %u", thisIndexOid);
    }
    pg_index_form = FormData_pg_index.of(GETSTRUCT(pg_index_tuple));
    if (thisIndexOid === indexOid) {
      // Set the bit if not already set.
      if (!pg_index_form.indisreplident) {
        dirty = true;
        pg_index_form.indisreplident = true;
      }
    } else {
      // Unset the bit if set.
      if (pg_index_form.indisreplident) {
        dirty = true;
        pg_index_form.indisreplident = false;
      }
    }
    if (dirty) {
      CatalogTupleUpdate(pg_index, pg_index_tuple.t_self, pg_index_tuple);
      if (object_access_hook) {
        RunObjectPostAlterHook(2610, thisIndexOid, 0, 0, is_internal);
      }
      // Invalidate the relcache for the table, so that after we commit
      // all sessions will refresh the table's replica identity index
      // before attempting any UPDATE or DELETE on the table.  (If we
      // changed the table's pg_class row above, then a relcache inval
      // is already queued due to that; but we might not have.)
      CacheInvalidateRelcache(rel);
    }
    heap_freetuple(pg_index_tuple);
  }
  table_close(pg_index, RowExclusiveLock);
}

/** ALTER TABLE <name> REPLICA IDENTITY ... */
export function ATExecReplicaIdentity(rel: RelationData, stmt: ReplicaIdentityStmt, lockmode: LOCKMODE): void {
  let indexOid: Oid = 0;
  let indexRel: RelationData = null;
  let key: number = 0;
  if (stmt.identity_type === REPLICA_IDENTITY_DEFAULT) {
    relation_mark_replica_identity(rel, stmt.identity_type, InvalidOid, true);
    return;
  } else if (stmt.identity_type === REPLICA_IDENTITY_FULL) {
    relation_mark_replica_identity(rel, stmt.identity_type, InvalidOid, true);
    return;
  } else if (stmt.identity_type === REPLICA_IDENTITY_NOTHING) {
    relation_mark_replica_identity(rel, stmt.identity_type, InvalidOid, true);
    return;
  } else if (stmt.identity_type === REPLICA_IDENTITY_INDEX) {
    // fallthrough
  } else {
    throw elog(21, $c, 19817, 'ATExecReplicaIdentity')("unexpected identity type %u", stmt.identity_type);
  }
  // Check that the index exists
  indexOid = get_relname_relid(stmt.name, rel.rd_rel.relnamespace);
  if (indexOid === 0) {
    throw ereport(21, $c, 19822, 'ATExecReplicaIdentity')(errcode(67137668), errmsg("index \"%s\" for table \"%s\" does not exist", stmt.name, rel.rd_rel.relname.data));
  }
  indexRel = index_open(indexOid, ShareLock);
  // Check that the index is on the relation we're altering.
  if (indexRel.rd_index === null || indexRel.rd_index.indrelid !== rel.rd_id) {
    throw ereport(21, $c, 19832, 'ATExecReplicaIdentity')(errcode(151027844), errmsg("\"%s\" is not an index for table \"%s\"", indexRel.rd_rel.relname.data, rel.rd_rel.relname.data));
  }
  // The AM must support uniqueness, and the index must in fact be unique.
  // If we have a WITHOUT OVERLAPS constraint (identified by uniqueness +
  // exclusion), we can use that too.
  if ((!indexRel.rd_indam.amcanunique || !indexRel.rd_index.indisunique) && !(indexRel.rd_index.indisunique && indexRel.rd_index.indisexclusion)) {
    throw ereport(21, $c, 19846, 'ATExecReplicaIdentity')(errcode(151027844), errmsg("cannot use non-unique index \"%s\" as replica identity", indexRel.rd_rel.relname.data));
  }
  // Deferred indexes are not guaranteed to be always unique.
  if (!indexRel.rd_index.indimmediate) {
    throw ereport(21, $c, 19852, 'ATExecReplicaIdentity')(errcode(1088), errmsg("cannot use non-immediate index \"%s\" as replica identity", indexRel.rd_rel.relname.data));
  }
  // Expression indexes aren't supported.
  if (RelationGetIndexExpressions(indexRel) !== null) {
    throw ereport(21, $c, 19858, 'ATExecReplicaIdentity')(errcode(1088), errmsg("cannot use expression index \"%s\" as replica identity", indexRel.rd_rel.relname.data));
  }
  // Predicate indexes aren't supported.
  if (RelationGetIndexPredicate(indexRel) !== null) {
    throw ereport(21, $c, 19864, 'ATExecReplicaIdentity')(errcode(1088), errmsg("cannot use partial index \"%s\" as replica identity", indexRel.rd_rel.relname.data));
  }
  // Check index for nullable columns.
  for (key = 0; key < indexRel.rd_index.indnkeyatts; key++) {
    const attno: number = indexRel.rd_index.indkey.values$at(key);
    let attr: FormData_pg_attribute = null;
    let contup: HeapTupleData = null;
    let conForm: FormData_pg_constraint = null;
    // Reject any other system columns.  (Going forward, we'll disallow
    // indexes containing such columns in the first place, but they might
    // exist in older branches.)
    if (attno <= 0) {
      throw ereport(21, $c, 19883, 'ATExecReplicaIdentity')(errcode(393348), errmsg("index \"%s\" cannot be used as replica identity because column %d is a system column", indexRel.rd_rel.relname.data, attno));
    }
    attr = TupleDescAttr(rel.rd_att, attno - 1);
    if (!attr.attnotnull) {
      throw ereport(21, $c, 19890, 'ATExecReplicaIdentity')(errcode(151027844), errmsg("index \"%s\" cannot be used as replica identity because column \"%s\" is nullable", indexRel.rd_rel.relname.data, attr.attname.data));
    }
    // Verify that the not-null constraint for the column is valid.
    contup = findNotNullConstraintAttnum(rel.rd_id, attno);
    if (contup === null) {
      throw elog(21, $c, 19901, 'ATExecReplicaIdentity')("cache lookup failed for not-null constraint on column \"%s\" of relation \"%s\"", attr.attname.data, rel.rd_rel.relname.data);
    }
    conForm = FormData_pg_constraint.of(GETSTRUCT(contup));
    if (!conForm.convalidated) {
      throw ereport(21, $c, 19905, 'ATExecReplicaIdentity')(errcode(325), errmsg("cannot use index \"%s\" as replica identity", indexRel.rd_rel.relname.data), errdetail("The constraint \"%s\" on column \"%s\" is marked %s.", conForm.conname.data, attr.attname.data, "NOT VALID"), errhint("You might need to validate it using %s.", "ALTER TABLE ... VALIDATE CONSTRAINT"));
    }
    // - translator: third %s is a constraint characteristic such as NOT VALID
    heap_freetuple(contup);
  }
  // This index is suitable for use as a replica identity. Mark it.
  relation_mark_replica_identity(rel, stmt.identity_type, indexOid, true);
  index_close(indexRel, NoLock);
}

/** ALTER TABLE ENABLE/DISABLE ROW LEVEL SECURITY */
export function ATExecSetRowSecurity(rel: RelationData, rls: boolean): void {
  let pg_class: RelationData = null;
  let relid: Oid = 0;
  let tuple: HeapTupleData = null;
  relid = rel.rd_id;
  // Pull the record for this relation and update it
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relid), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 19941, 'ATExecSetRowSecurity')("cache lookup failed for relation %u", relid);
  }
  FormData_pg_class.of(GETSTRUCT(tuple)).relrowsecurity = rls;
  CatalogTupleUpdate(pg_class, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
  table_close(pg_class, RowExclusiveLock);
  heap_freetuple(tuple);
}

/** ALTER TABLE FORCE/NO FORCE ROW LEVEL SECURITY */
export function ATExecForceNoForceRowSecurity(rel: RelationData, force_rls: boolean): void {
  let pg_class: RelationData = null;
  let relid: Oid = 0;
  let tuple: HeapTupleData = null;
  relid = rel.rd_id;
  pg_class = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(relid), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 19970, 'ATExecForceNoForceRowSecurity')("cache lookup failed for relation %u", relid);
  }
  FormData_pg_class.of(GETSTRUCT(tuple)).relforcerowsecurity = force_rls;
  CatalogTupleUpdate(pg_class, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, 0, 0, false);
  }
  table_close(pg_class, RowExclusiveLock);
  heap_freetuple(tuple);
}

/** ALTER FOREIGN TABLE <name> OPTIONS (...) */
export function ATExecGenericOptions(rel: RelationData, options: List): void {
  let ftrel: RelationData = null;
  let server: ForeignServer = null;
  let fdw: ForeignDataWrapper = null;
  let tuple: HeapTupleData = null;
  const isnull = [false];
  let datum: Datum = 0;
  let tableform: FormData_pg_foreign_table = null;
  if (options === null) {
    return;
  }
  ftrel = table_open(ForeignTableRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(FOREIGNTABLEREL, ObjectIdGetDatum(rel.rd_id), 0, 0, 0);
  if (tuple === null) {
    throw ereport(21, $c, 20007, 'ATExecGenericOptions')(errcode(67137668), errmsg("foreign table \"%s\" does not exist", rel.rd_rel.relname.data));
  }
  tableform = FormData_pg_foreign_table.of(GETSTRUCT(tuple));
  server = GetForeignServer(tableform.ftserver);
  fdw = GetForeignDataWrapper(server.fdwid);
  const repl_val = newArray<Datum>(3, 0);
  fillAs(repl_val, "datum", 0, 24);
  const repl_null = newArray(3, false);
  fillAs(repl_null, "bool", 0, 3);
  const repl_repl = newArray(3, false);
  fillAs(repl_repl, "bool", 0, 3);
  // Extract the current options
  datum = SysCacheGetAttr(FOREIGNTABLEREL, tuple, Anum_pg_foreign_table_ftoptions, isnull);
  if (isnull[0]) {
    datum = 0;
  }
  // Transform the options
  datum = transformGenericOptions(ForeignTableRelationId, datum, options, fdw.fdwvalidator);
  if (DatumGetPointer(datum) !== null) {
    repl_val[Anum_pg_foreign_table_ftoptions - 1] = datum;
  } else {
    repl_null[Anum_pg_foreign_table_ftoptions - 1] = true;
  }
  repl_repl[Anum_pg_foreign_table_ftoptions - 1] = true;
  // Everything looks good - update the tuple
  tuple = heap_modify_tuple(tuple, ftrel.rd_att, repl_val, repl_null, repl_repl);
  CatalogTupleUpdate(ftrel, tuple.t_self, tuple);
  // Invalidate relcache so that all sessions will refresh any cached plans
  // that might depend on the old options.
  CacheInvalidateRelcache(rel);
  if (object_access_hook) {
    RunObjectPostAlterHook(3118, rel.rd_id, 0, 0, false);
  }
  table_close(ftrel, RowExclusiveLock);
  heap_freetuple(tuple);
}

/**
 * ALTER TABLE ALTER COLUMN SET COMPRESSION
 *
 * Return value is the address of the modified column
 */
export function ATExecSetCompression(rel: RelationData, column: Ptr, newValue: Node, lockmode: LOCKMODE): ObjectAddress {
  let attrel: RelationData = null;
  let tuple: HeapTupleData = null;
  let atttableform: FormData_pg_attribute = null;
  let attnum: AttrNumber = 0;
  let compression: Ptr = null;
  let cmethod: number = 0;
  compression = (newValue as any as String).sval;
  attrel = table_open(AttributeRelationId, RowExclusiveLock);
  // copy the cache entry so we can scribble on it below
  tuple = SearchSysCacheCopyAttName(rel.rd_id, column);
  if (tuple === null) {
    throw ereport(21, $c, 20087, 'ATExecSetCompression')(errcode(50360452), errmsg("column \"%s\" of relation \"%s\" does not exist", column, rel.rd_rel.relname.data));
  }
  // prevent them from altering a system attribute
  atttableform = FormData_pg_attribute.of(GETSTRUCT(tuple));
  attnum = atttableform.attnum;
  if (attnum <= 0) {
    throw ereport(21, $c, 20096, 'ATExecSetCompression')(errcode(1088), errmsg("cannot alter system column \"%s\"", column));
  }
  // Check that column type is compressible, then get the attribute
  // compression method code
  cmethod = GetAttributeCompression(atttableform.atttypid, compression);
  // update pg_attribute entry
  atttableform.attcompression = cmethod;
  CatalogTupleUpdate(attrel, tuple.t_self, tuple);
  if (object_access_hook) {
    RunObjectPostAlterHook(1259, rel.rd_id, attnum, 0, false);
  }
  // Apply the change to indexes as well (only for simple index columns,
  // matching behavior of index.c ConstructTupleDescriptor()).
  SetIndexStorageProperties(rel, attrel, attnum, false, 0, true, cmethod, lockmode);
  heap_freetuple(tuple);
  table_close(attrel, RowExclusiveLock);
  // make changes visible
  CommandCounterIncrement();
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = rel.rd_id;
  address.objectSubId = attnum;
  return address;
}

/**
 * Preparation phase for SET LOGGED/UNLOGGED
 *
 * This verifies that we're not trying to change a temp table.  Also,
 * existing foreign key constraints are checked to avoid ending up with
 * permanent tables referencing unlogged tables.
 */
export function ATPrepChangePersistence(tab: AlteredTableInfo, rel: RelationData, toLogged: boolean): void {
  let pg_constraint: RelationData = null;
  let tuple: HeapTupleData = null;
  let scan: SysScanDescData = null;
  // Disallow changing status for a temp table.  Also verify whether we can
  // get away with doing nothing; in such cases we don't need to run the
  // checks below, either.
  switch (rel.rd_rel.relpersistence) {
    case RELPERSISTENCE_TEMP:
      throw ereport(21, $c, 20159, 'ATPrepChangePersistence')(errcode(101056644), errmsg("cannot change logged status of table \"%s\" because it is temporary", rel.rd_rel.relname.data), errtable(rel));
      break;
    case RELPERSISTENCE_PERMANENT:
      if (toLogged) {
        // nothing to do
        return;
      }
      break;
    case RELPERSISTENCE_UNLOGGED:
      if (!toLogged) {
        // nothing to do
        return;
      }
      break;
  }
  // UNLOGGED tables can neither be published nor be named in a
  // publication's EXCEPT clause, so reject the change if the table is
  // referenced by any publication.
  if (!toLogged && RelationHasPublication(rel.rd_id)) {
    throw ereport(21, $c, 20183, 'ATPrepChangePersistence')(errcode(325), errmsg("cannot change table \"%s\" to unlogged because it is referenced by a publication", rel.rd_rel.relname.data), errdetail("Unlogged relations cannot be published or excluded via an EXCEPT clause."), errhint("Drop the table from the publication, or remove it from the publication's EXCEPT clause, first."));
  }
  // Check existing foreign key constraints to preserve the invariant that
  // permanent tables cannot reference unlogged ones.  Self-referencing
  // foreign keys can safely be ignored.
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const skey = allocArray(ScanKeyData, 1);
  // Scan conrelid if changing to permanent, else confrelid.  This also
  // determines whether a useful index exists.
  ScanKeyInit(skey[0], toInt16(toLogged ? Anum_pg_constraint_conrelid : Anum_pg_constraint_confrelid), BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  scan = systable_beginscan(pg_constraint, toLogged ? ConstraintRelidTypidNameIndexId : InvalidOid, true, null, 1, firstOf(skey));
  while ((tuple = systable_getnext(scan)) !== null) {
    const con: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
    if (con.contype === CONSTRAINT_FOREIGN) {
      let foreignrelid: Oid = 0;
      let foreignrel: RelationData = null;
      // the opposite end of what we used as scankey
      foreignrelid = toLogged ? con.confrelid : con.conrelid;
      // ignore if self-referencing
      if (rel.rd_id === foreignrelid) {
        continue;
      }
      foreignrel = relation_open(foreignrelid, AccessShareLock);
      if (toLogged) {
        if (foreignrel.rd_rel.relpersistence !== 112 /* 'p' */) {
          throw ereport(21, $c, 20231, 'ATPrepChangePersistence')(errcode(101056644), errmsg("could not change table \"%s\" to logged because it references unlogged table \"%s\"", rel.rd_rel.relname.data, foreignrel.rd_rel.relname.data), errtableconstraint(rel, con.conname.data));
        }
      } else {
        if (foreignrel.rd_rel.relpersistence === 112 /* 'p' */) {
          throw ereport(21, $c, 20241, 'ATPrepChangePersistence')(errcode(101056644), errmsg("could not change table \"%s\" to unlogged because it references logged table \"%s\"", rel.rd_rel.relname.data, foreignrel.rd_rel.relname.data), errtableconstraint(rel, con.conname.data));
        }
      }
      relation_close(foreignrel, AccessShareLock);
    }
  }
  systable_endscan(scan);
  table_close(pg_constraint, AccessShareLock);
  // force rewrite if necessary; see comment in ATRewriteTables
  tab.rewrite |= AT_REWRITE_ALTER_PERSISTENCE;
  if (toLogged) {
    tab.newrelpersistence = RELPERSISTENCE_PERMANENT;
  } else {
    tab.newrelpersistence = RELPERSISTENCE_UNLOGGED;
  }
  tab.chgPersistence = true;
}

/** Execute ALTER TABLE SET SCHEMA */
export function AlterTableNamespace(stmt: AlterObjectSchemaStmt, oldschema: Arr<Oid>): ObjectAddress {
  let rel: RelationData = null;
  let relid: Oid = 0;
  let oldNspOid: Oid = 0;
  let nspOid: Oid = 0;
  let newrv: RangeVar = null;
  let objsMoved: ObjectAddresses = null;
  relid = RangeVarGetRelidExtended(stmt.relation, AccessExclusiveLock, (stmt.missing_ok ? RVR_MISSING_OK : 0) >>> 0, RangeVarCallbackForAlterRelation, stmt);
  if (relid === 0) {
    ereport(18, $c, 20287, 'AlterTableNamespace')?.(errmsg("relation \"%s\" does not exist, skipping", stmt.relation.relname));
    return cloneAs(ObjectAddress, InvalidObjectAddress);
  }
  rel = relation_open(relid, NoLock);
  oldNspOid = rel.rd_rel.relnamespace;
  // If it's an owned sequence, disallow moving it by itself.
  if (rel.rd_rel.relkind === RELKIND_SEQUENCE) {
    const tableId = [0];
    const colId = [0];
    if (sequenceIsOwned(relid, DEPENDENCY_AUTO, tableId, colId) || sequenceIsOwned(relid, DEPENDENCY_INTERNAL, tableId, colId)) {
      throw ereport(21, $c, 20305, 'AlterTableNamespace')(errcode(1088), errmsg("cannot move an owned sequence into another schema"), errdetail("Sequence \"%s\" is linked to table \"%s\".", rel.rd_rel.relname.data, get_rel_name(tableId[0])));
    }
  }
  // Get and lock schema OID and check its permissions.
  newrv = makeRangeVar(stmt.newschema, rel.rd_rel.relname.data, -1);
  nspOid = RangeVarGetAndCheckCreationNamespace(newrv, NoLock, null);
  // common checks on switching namespaces
  CheckSetNamespace(oldNspOid, nspOid);
  objsMoved = new_object_addresses();
  AlterTableNamespaceInternal(rel, oldNspOid, nspOid, objsMoved);
  free_object_addresses(objsMoved);
  const myself = new ObjectAddress();
  myself.classId = 1259;
  myself.objectId = relid;
  myself.objectSubId = 0;
  if (oldschema) {
    oldschema[0] = oldNspOid;
  }
  // close rel, but keep lock until commit
  relation_close(rel, NoLock);
  return myself;
}

/**
 * The guts of relocating a table or materialized view to another namespace:
 * besides moving the relation itself, its dependent objects are relocated to
 * the new schema.
 */
export function AlterTableNamespaceInternal(rel: RelationData, oldNspOid: Oid, nspOid: Oid, objsMoved: ObjectAddresses): void {
  let classRel: RelationData = null;
  // OK, modify the pg_class row and pg_depend entry
  classRel = table_open(RelationRelationId, RowExclusiveLock);
  AlterRelationNamespaceInternal(classRel, rel.rd_id, oldNspOid, nspOid, true, objsMoved);
  // Fix the table's row type too, if it has one
  if (rel.rd_rel.reltype !== 0) {
    AlterTypeNamespaceInternal(rel.rd_rel.reltype, nspOid, false, false, false, objsMoved);
  }
  // isImplicitArray
  // ignoreDependent
  // errorOnTableType
  // Fix other dependent stuff
  AlterIndexNamespaces(classRel, rel, oldNspOid, nspOid, objsMoved);
  AlterSeqNamespaces(classRel, rel, oldNspOid, nspOid, objsMoved, AccessExclusiveLock);
  AlterConstraintNamespaces(rel.rd_id, oldNspOid, nspOid, false, objsMoved);
  table_close(classRel, RowExclusiveLock);
}

/**
 * The guts of relocating a relation to another namespace: fix the pg_class
 * entry, and the pg_depend entry if any.  Caller must already have
 * opened and write-locked pg_class.
 */
export function AlterRelationNamespaceInternal(classRel: RelationData, relOid: Oid, oldNspOid: Oid, newNspOid: Oid, hasDependEntry: boolean, objsMoved: ObjectAddresses): void {
  let classTup: HeapTupleData = null;
  let classForm: FormData_pg_class = null;
  let already_done: boolean = false;
  // no rel lock for relkind=c so use LOCKTAG_TUPLE
  classTup = SearchSysCacheLockedCopy1(RELOID, ObjectIdGetDatum(relOid));
  if (classTup === null) {
    throw elog(21, $c, 20391, 'AlterRelationNamespaceInternal')("cache lookup failed for relation %u", relOid);
  }
  classForm = FormData_pg_class.of(GETSTRUCT(classTup));
  const thisobj = new ObjectAddress();
  thisobj.classId = RelationRelationId;
  thisobj.objectId = relOid;
  thisobj.objectSubId = 0;
  // If the object has already been moved, don't move it again.  If it's
  // already in the right place, don't move it, but still fire the object
  // access hook.
  already_done = object_address_present(thisobj, objsMoved);
  if (!already_done && oldNspOid !== newNspOid) {
    const otid = setPlain(ItemPointerData.alloc(), classTup.t_self, 6);
    // check for duplicate name (more friendly than unique-index failure)
    if (get_relname_relid(classForm.relname.data, newNspOid) !== InvalidOid) {
      throw ereport(21, $c, 20413, 'AlterRelationNamespaceInternal')(errcode(117571716), errmsg("relation \"%s\" already exists in schema \"%s\"", classForm.relname.data, get_namespace_name(newNspOid)));
    }
    // classTup is a copy, so OK to scribble on
    classForm.relnamespace = newNspOid;
    CatalogTupleUpdate(classRel, otid, classTup);
    UnlockTuple(classRel, otid, InplaceUpdateTupleLock);
    // Update dependency on schema if caller said so
    if (hasDependEntry && changeDependencyFor(RelationRelationId, relOid, NamespaceRelationId, oldNspOid, newNspOid) !== 1) {
      throw elog(21, $c, 20433, 'AlterRelationNamespaceInternal')("could not change schema dependency for relation \"%s\"", classForm.relname.data);
    }
  } else {
    UnlockTuple(classRel, classTup.t_self, InplaceUpdateTupleLock);
  }
  if (!already_done) {
    add_exact_object_address(thisobj, objsMoved);
    if (object_access_hook) {
      RunObjectPostAlterHook(1259, relOid, 0, 0, false);
    }
  }
  heap_freetuple(classTup);
}

/**
 * Move all indexes for the specified relation to another namespace.
 *
 * Note: we assume adequate permission checking was done by the caller,
 * and that the caller has a suitable lock on the owning relation.
 */
export function AlterIndexNamespaces(classRel: RelationData, rel: RelationData, oldNspOid: Oid, newNspOid: Oid, objsMoved: ObjectAddresses): void {
  let indexList: List = null;
  let l: ListCell = null;
  indexList = RelationGetIndexList(rel);
  for (let l__state = { l: indexList, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const indexOid: Oid = l.oid_value;
    const thisobj = new ObjectAddress();
    thisobj.classId = RelationRelationId;
    thisobj.objectId = indexOid;
    thisobj.objectSubId = 0;
    // Note: currently, the index will not have its own dependency on the
    // namespace, so we don't need to do changeDependencyFor(). There's no
    // row type in pg_type, either.
    //
    // XXX this objsMoved test may be pointless -- surely we have a single
    // dependency link from a relation to each index?
    if (!object_address_present(thisobj, objsMoved)) {
      AlterRelationNamespaceInternal(classRel, indexOid, oldNspOid, newNspOid, false, objsMoved);
      add_exact_object_address(thisobj, objsMoved);
    }
  }
  list_free(indexList);
}

/**
 * Move all identity and SERIAL-column sequences of the specified relation to another
 * namespace.
 *
 * Note: we assume adequate permission checking was done by the caller,
 * and that the caller has a suitable lock on the owning relation.
 */
export function AlterSeqNamespaces(classRel: RelationData, rel: RelationData, oldNspOid: Oid, newNspOid: Oid, objsMoved: ObjectAddresses, lockmode: LOCKMODE): void {
  let depRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tup: HeapTupleData = null;
  // SERIAL sequences are those having an auto dependency on one of the
  // table's columns (we don't care *which* column, exactly).
  depRel = table_open(DependRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_depend_refclassid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(RelationRelationId));
  ScanKeyInit(key[1], Anum_pg_depend_refobjid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(rel.rd_id));
  // we leave refobjsubid unspecified
  scan = systable_beginscan(depRel, DependReferenceIndexId, true, null, 2, firstOf(key));
  while ((tup = systable_getnext(scan)) !== null) {
    const depForm: FormData_pg_depend = FormData_pg_depend.of(GETSTRUCT(tup));
    let seqRel: RelationData = null;
    // skip dependencies other than auto dependencies on columns
    if (depForm.refobjsubid === 0 || depForm.classid !== RelationRelationId || depForm.objsubid !== 0 || !(depForm.deptype === DEPENDENCY_AUTO || depForm.deptype === DEPENDENCY_INTERNAL)) {
      continue;
    }
    // Use relation_open just in case it's an index
    seqRel = relation_open(depForm.objid, lockmode);
    // skip non-sequence relations
    if (seqRel.rd_rel.relkind !== RELKIND_SEQUENCE) {
      // No need to keep the lock
      relation_close(seqRel, lockmode);
      continue;
    }
    // Fix the pg_class and pg_depend entries
    AlterRelationNamespaceInternal(classRel, depForm.objid, oldNspOid, newNspOid, true, objsMoved);
    // Sequences used to have entries in pg_type, but no longer do.  If we
    // ever re-instate that, we'll need to move the pg_type entry to the
    // new namespace, too (using AlterTypeNamespaceInternal).
    // Now we can close it.  Keep the lock till end of transaction.
    relation_close(seqRel, NoLock);
  }
  systable_endscan(scan);
  relation_close(depRel, AccessShareLock);
}

// This code supports
// CREATE TEMP TABLE ... ON COMMIT { DROP | PRESERVE ROWS | DELETE ROWS }
//
// Because we only support this for TEMP tables, it's sufficient to remember
// the state in a backend-local data structure.

/** Register a newly-created relation's ON COMMIT action. */
export function register_on_commit_action(relid: Oid, action: OnCommitAction): void {
  let oc: OnCommitItem = null;
  let oldcxt: MemoryContextData = null;
  // We needn't bother registering the relation unless there is an ON COMMIT
  // action we need to take.
  if (action === ONCOMMIT_NOOP || action === ONCOMMIT_PRESERVE_ROWS) {
    return;
  }
  oldcxt = MemoryContextSwitchTo(CacheMemoryContext);
  oc = new OnCommitItem();
  oc.relid = relid;
  oc.oncommit = action;
  oc.creating_subid = GetCurrentSubTransactionId();
  oc.deleting_subid = InvalidSubTransactionId;
  // We use lcons() here so that ON COMMIT actions are processed in reverse
  // order of registration.  That might not be essential but it seems
  // reasonable.
  on_commits = lcons(oc, on_commits);
  MemoryContextSwitchTo(oldcxt);
}

/**
 * Unregister any ON COMMIT action when a relation is deleted.
 *
 * Actually, we only mark the OnCommitItem entry as to be deleted after commit.
 */
export function remove_on_commit_action(relid: Oid): void {
  let l: ListCell = null;
  for (let l__state = { l: on_commits, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const oc: OnCommitItem = l.ptr_value;
    if (oc.relid === relid) {
      oc.deleting_subid = GetCurrentSubTransactionId();
      break;
    }
  }
}

/**
 * Perform ON COMMIT actions.
 *
 * This is invoked just before actually committing, since it's possible
 * to encounter errors.
 */
export function PreCommit_on_commit_actions(): void {
  let l: ListCell = null;
  let oids_to_truncate: List = null;
  let oids_to_drop: List = null;
  for (let l__state = { l: on_commits, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    const oc: OnCommitItem = l.ptr_value;
    // Ignore entry if already dropped in this xact
    if (oc.deleting_subid !== InvalidSubTransactionId) {
      continue;
    }
    switch (oc.oncommit) {
      case ONCOMMIT_NOOP:
      case ONCOMMIT_PRESERVE_ROWS:
        // Do nothing (there shouldn't be such entries, actually)
        break;
      case ONCOMMIT_DELETE_ROWS:
        // If this transaction hasn't accessed any temporary
        // relations, we can skip truncating ON COMMIT DELETE ROWS
        // tables, as they must still be empty.
        if (MyXactFlags >>> 0 & XACT_FLAGS_ACCESSEDTEMPNAMESPACE) {
          oids_to_truncate = lappend_oid(oids_to_truncate, oc.relid);
        }
        break;
      case ONCOMMIT_DROP:
        oids_to_drop = lappend_oid(oids_to_drop, oc.relid);
        break;
    }
  }
  // Truncate relations before dropping so that all dependencies between
  // relations are removed after they are worked on.  Doing it like this
  // might be a waste as it is possible that a relation being truncated will
  // be dropped anyway due to its parent being dropped, but this makes the
  // code more robust because of not having to re-check that the relation
  // exists at truncation time.
  if (oids_to_truncate !== null) {
    heap_truncate(oids_to_truncate);
  }
  if (oids_to_drop !== null) {
    const targetObjects: ObjectAddresses = new_object_addresses();
    for (let l__state = { l: oids_to_drop, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      const object = new ObjectAddress();
      object.classId = RelationRelationId;
      object.objectId = l.oid_value;
      object.objectSubId = 0;
      add_exact_object_address(object, targetObjects);
    }
    // Object deletion might involve toast table access (to clean up
    // toasted catalog entries), so ensure we have a valid snapshot.
    PushActiveSnapshot(GetTransactionSnapshot());
    // Since this is an automatic drop, rather than one directly initiated
    // by the user, we pass the PERFORM_DELETION_INTERNAL flag.
    performMultipleDeletions(targetObjects, DROP_CASCADE, PERFORM_DELETION_INTERNAL | PERFORM_DELETION_QUIETLY);
    PopActiveSnapshot();
  }
}

/**
 * Post-commit or post-abort cleanup for ON COMMIT management.
 *
 * All we do here is remove no-longer-needed OnCommitItem entries.
 *
 * During commit, remove entries that were deleted during this transaction;
 * during abort, remove those created during this transaction.
 */
export function AtEOXact_on_commit_actions(isCommit: boolean): void {
  let cur_item: ListCell = null;
  for (let cur_item__state = { l: on_commits, i: 0 } as ForEachState; cur_item__state.l !== null && cur_item__state.i < cur_item__state.l.length ? (cur_item = ListCell.at(cur_item__state.l.elements, cur_item__state.i), 1) : (cur_item = null, 0); cur_item__state.i++) {
    const oc: OnCommitItem = cur_item.ptr_value;
    if (isCommit ? oc.deleting_subid !== InvalidSubTransactionId : oc.creating_subid !== InvalidSubTransactionId) {
      // cur_item must be removed
      on_commits = cur_item__state.l = list_delete_nth_cell(on_commits, cur_item__state.i--);
      pfree(oc);
    } else {
      // cur_item must be preserved
      oc.creating_subid = InvalidSubTransactionId;
      oc.deleting_subid = InvalidSubTransactionId;
    }
  }
}

/**
 * Post-subcommit or post-subabort cleanup for ON COMMIT management.
 *
 * During subabort, we can immediately remove entries created during this
 * subtransaction.  During subcommit, just relabel entries marked during
 * this subtransaction as being the parent's responsibility.
 */
export function AtEOSubXact_on_commit_actions(isCommit: boolean, mySubid: SubTransactionId, parentSubid: SubTransactionId): void {
  let cur_item: ListCell = null;
  for (let cur_item__state = { l: on_commits, i: 0 } as ForEachState; cur_item__state.l !== null && cur_item__state.i < cur_item__state.l.length ? (cur_item = ListCell.at(cur_item__state.l.elements, cur_item__state.i), 1) : (cur_item = null, 0); cur_item__state.i++) {
    const oc: OnCommitItem = cur_item.ptr_value;
    if (!isCommit && oc.creating_subid === mySubid) {
      // cur_item must be removed
      on_commits = cur_item__state.l = list_delete_nth_cell(on_commits, cur_item__state.i--);
      pfree(oc);
    } else {
      // cur_item must be preserved
      if (oc.creating_subid === mySubid) {
        oc.creating_subid = parentSubid;
      }
      if (oc.deleting_subid === mySubid) {
        oc.deleting_subid = isCommit ? parentSubid : InvalidSubTransactionId;
      }
    }
  }
}

/**
 * This is intended as a callback for RangeVarGetRelidExtended().  It allows
 * the relation to be locked only if (1) it's a plain or partitioned table,
 * materialized view, or TOAST table and (2) the current user is the owner (or
 * the superuser) or has been granted MAINTAIN.  This meets the
 * permission-checking needs of CLUSTER, REPACK, REINDEX TABLE, and REFRESH
 * MATERIALIZED VIEW; we expose it here so that it can be used by all.
 */
export function RangeVarCallbackMaintainsTable(relation: RangeVar, relId: Oid, oldRelId: Oid, arg: any): void {
  let relkind: number = 0;
  let aclresult: AclResult = 0;
  // Nothing to do if the relation was not found.
  if (relId === 0) {
    return;
  }
  // If the relation does exist, check whether it's an index.  But note that
  // the relation might have been dropped between the time we did the name
  // lookup and now.  In that case, there's nothing to do.
  relkind = get_rel_relkind(relId);
  if (relkind === 0) {
    return;
  }
  if (relkind !== RELKIND_RELATION && relkind !== RELKIND_TOASTVALUE && relkind !== RELKIND_MATVIEW && relkind !== RELKIND_PARTITIONED_TABLE) {
    throw ereport(21, $c, 20838, 'RangeVarCallbackMaintainsTable')(errcode(151027844), errmsg("\"%s\" is not a table or materialized view", relation.relname));
  }
  // Check permissions
  aclresult = pg_class_aclcheck(relId, GetUserId(), 16384n);
  if (aclresult !== ACLCHECK_OK) {
    aclcheck_error(aclresult, get_relkind_objtype(get_rel_relkind(relId)), relation.relname);
  }
}

/** Callback to RangeVarGetRelidExtended() for TRUNCATE processing. */
export function RangeVarCallbackForTruncate(relation: RangeVar, relId: Oid, oldRelId: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  // Nothing to do if the relation was not found.
  if (relId === 0) {
    return;
  }
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relId));
  if (tuple === null) { // should not happen
    throw elog(21, $c, 20865, 'RangeVarCallbackForTruncate')("cache lookup failed for relation %u", relId);
  }
  truncate_check_rel(relId, FormData_pg_class.of(GETSTRUCT(tuple)));
  truncate_check_perms(relId, FormData_pg_class.of(GETSTRUCT(tuple)));
  ReleaseSysCache(tuple);
}

/**
 * Callback for RangeVarGetRelidExtended().  Checks that the current user is
 * the owner of the relation, or superuser.
 */
export function RangeVarCallbackOwnsRelation(relation: RangeVar, relId: Oid, oldRelId: Oid, arg: any): void {
  let tuple: HeapTupleData = null;
  // Nothing to do if the relation was not found.
  if (relId === 0) {
    return;
  }
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relId));
  if (tuple === null) { // should not happen
    throw elog(21, $c, 20889, 'RangeVarCallbackOwnsRelation')("cache lookup failed for relation %u", relId);
  }
  if (!object_ownercheck(RelationRelationId, relId, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relId)), relation.relname);
  }
  if (!allowSystemTableMods && IsSystemClass(relId, FormData_pg_class.of(GETSTRUCT(tuple)))) {
    throw ereport(21, $c, 20897, 'RangeVarCallbackOwnsRelation')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", relation.relname));
  }
  ReleaseSysCache(tuple);
}

/**
 * Common RangeVarGetRelid callback for rename, set schema, and alter table
 * processing.
 */
export function RangeVarCallbackForAlterRelation(rv: RangeVar, relid: Oid, oldrelid: Oid, arg: any): void {
  const stmt: Node = arg;
  let reltype: ObjectType = 0;
  let tuple: HeapTupleData = null;
  let classform: FormData_pg_class = null;
  let aclresult: AclResult = 0;
  let relkind: number = 0;
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relid));
  if (tuple === null) {
    return; // concurrently dropped
  }
  classform = FormData_pg_class.of(GETSTRUCT(tuple));
  relkind = classform.relkind;
  // Must own relation.
  if (!object_ownercheck(RelationRelationId, relid, GetUserId())) {
    aclcheck_error(ACLCHECK_NOT_OWNER, get_relkind_objtype(get_rel_relkind(relid)), rv.relname);
  }
  // No system table modifications unless explicitly allowed.
  if (!allowSystemTableMods && IsSystemClass(relid, classform)) {
    throw ereport(21, $c, 20932, 'RangeVarCallbackForAlterRelation')(errcode(16797828), errmsg("permission denied: \"%s\" is a system catalog", rv.relname));
  }
  // Extract the specified relation type from the statement parse tree.
  //
  // Also, for ALTER .. RENAME, check permissions: the user must (still)
  // have CREATE rights on the containing namespace.
  if (stmt.type === T_RenameStmt) {
    aclresult = object_aclcheck(NamespaceRelationId, classform.relnamespace, GetUserId(), 512n);
    if (aclresult !== ACLCHECK_OK) {
      aclcheck_error(aclresult, OBJECT_SCHEMA, get_namespace_name(classform.relnamespace));
    }
    reltype = (stmt as any as RenameStmt).renameType;
  } else if (stmt.type === T_AlterObjectSchemaStmt) {
    reltype = (stmt as any as AlterObjectSchemaStmt).objectType;
  } else if (stmt.type === T_AlterTableStmt) {
    reltype = (stmt as any as AlterTableStmt).objtype;
  } else {
    throw elog(21, $c, 20959, 'RangeVarCallbackForAlterRelation')("unrecognized node type: %d", stmt.type | 0);
    reltype = OBJECT_TABLE; // placate compiler
  }
  // For compatibility with prior releases, we allow ALTER TABLE to be used
  // with most other types of relations (but not composite types). We allow
  // similar flexibility for ALTER INDEX in the case of RENAME, but not
  // otherwise.  Otherwise, the user must select the correct form of the
  // command for the relation at issue.
  if (reltype === OBJECT_SEQUENCE && relkind !== RELKIND_SEQUENCE) {
    throw ereport(21, $c, 20971, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is not a sequence", rv.relname));
  }
  if (reltype === OBJECT_VIEW && relkind !== RELKIND_VIEW) {
    throw ereport(21, $c, 20976, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is not a view", rv.relname));
  }
  if (reltype === OBJECT_MATVIEW && relkind !== RELKIND_MATVIEW) {
    throw ereport(21, $c, 20981, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is not a materialized view", rv.relname));
  }
  if (reltype === OBJECT_FOREIGN_TABLE && relkind !== RELKIND_FOREIGN_TABLE) {
    throw ereport(21, $c, 20986, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is not a foreign table", rv.relname));
  }
  if (reltype === OBJECT_TYPE && relkind !== RELKIND_COMPOSITE_TYPE) {
    throw ereport(21, $c, 20991, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is not a composite type", rv.relname));
  }
  if (reltype === OBJECT_INDEX && relkind !== RELKIND_INDEX && relkind !== RELKIND_PARTITIONED_INDEX && stmt.type !== T_RenameStmt) {
    throw ereport(21, $c, 20998, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is not an index", rv.relname));
  }
  // Don't allow ALTER TABLE on composite types. We want people to use ALTER
  // TYPE for that.
  if (reltype !== OBJECT_TYPE && relkind === RELKIND_COMPOSITE_TYPE) {
    throw ereport(21, $c, 21007, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("\"%s\" is a composite type", rv.relname), errhint("Use %s instead.", "ALTER TYPE"));
  }
  // translator: %s is an SQL ALTER command
  // Don't allow ALTER TABLE .. SET SCHEMA on relations that can't be moved
  // to a different schema, such as indexes and TOAST tables.
  if (stmt.type === T_AlterObjectSchemaStmt) {
    if (relkind === RELKIND_INDEX || relkind === RELKIND_PARTITIONED_INDEX) {
      throw ereport(21, $c, 21021, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("cannot change schema of index \"%s\"", rv.relname), errhint("Change the schema of the table instead."));
    } else if (relkind === RELKIND_COMPOSITE_TYPE) {
      throw ereport(21, $c, 21027, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("cannot change schema of composite type \"%s\"", rv.relname), errhint("Use %s instead.", "ALTER TYPE"));
    // translator: %s is an SQL ALTER command
    } else if (relkind === RELKIND_TOASTVALUE) {
      throw ereport(21, $c, 21035, 'RangeVarCallbackForAlterRelation')(errcode(151027844), errmsg("cannot change schema of TOAST table \"%s\"", rv.relname), errhint("Change the schema of the table instead."));
    }
  }
  ReleaseSysCache(tuple);
}

/**
 * Transform any expressions present in the partition key
 *
 * Returns a transformed PartitionSpec.
 */
export function transformPartitionSpec(rel: RelationData, partspec: PartitionSpec): PartitionSpec {
  let newspec: PartitionSpec = null;
  let pstate: ParseState = null;
  let nsitem: ParseNamespaceItem = null;
  let l: ListCell = null;
  newspec = makeNode(PartitionSpec, T_PartitionSpec);
  newspec.strategy = partspec.strategy;
  newspec.partParams = null;
  newspec.location = partspec.location;
  // Check valid number of columns for strategy
  if (partspec.strategy === PARTITION_STRATEGY_LIST && list_length(partspec.partParams) !== 1) {
    throw ereport(21, $c, 21067, 'transformPartitionSpec')(errcode(117833860), errmsg("cannot use \"list\" partition strategy with more than one column"));
  }
  // Create a dummy ParseState and insert the target relation as its sole
  // rangetable entry.  We need a ParseState for transformExpr.
  pstate = make_parsestate(null);
  nsitem = addRangeTableEntryForRelation(pstate, rel, AccessShareLock, null, false, true);
  addNSItemToQuery(pstate, nsitem, true, true, true);
  // take care of any partition expressions
  for (let l__state = { l: partspec.partParams, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
    let pelem: PartitionElem = l.ptr_value;
    if (pelem.expr) {
      // Copy, to avoid scribbling on the input
      pelem = copyObjectImpl(pelem);
      // Now do parse transformation of the expression
      pelem.expr = transformExpr(pstate, pelem.expr, EXPR_KIND_PARTITION_EXPRESSION);
      // we have to fix its collations too
      assign_expr_collations(pstate, pelem.expr);
    }
    newspec.partParams = lappend(newspec.partParams, pelem);
  }
  return newspec;
}

/**
 * Compute per-partition-column information from a list of PartitionElems.
 * Expressions in the PartitionElems must be parse-analyzed already.
 */
export function ComputePartitionAttrs(pstate: ParseState, rel: RelationData, partParams: List, partattrs: Arr<AttrNumber>, partexprs: Arr<List>, partopclass: Arr<Oid>, partcollation: Arr<Oid>, strategy: PartitionStrategy): void {
  let attn: number = 0;
  let lc: ListCell = null;
  let am_oid: Oid = 0;
  attn = 0;
  for (let lc__state = { l: partParams, i: 0 } as ForEachState; lc__state.l !== null && lc__state.i < lc__state.l.length ? (lc = ListCell.at(lc__state.l.elements, lc__state.i), 1) : (lc = null, 0); lc__state.i++) {
    const pelem: PartitionElem = lc.ptr_value;
    let atttype: Oid = 0;
    let attcollation: Oid = 0;
    if (pelem.name !== null) {
      // Simple attribute reference
      let atttuple: HeapTupleData = null;
      let attform: FormData_pg_attribute = null;
      atttuple = SearchSysCacheAttName(rel.rd_id, pelem.name);
      if (atttuple === null) {
        throw ereport(21, $c, 21133, 'ComputePartitionAttrs')(errcode(50360452), errmsg("column \"%s\" named in partition key does not exist", pelem.name), parser_errposition(pstate, pelem.location));
      }
      attform = FormData_pg_attribute.of(GETSTRUCT(atttuple));
      if (attform.attnum <= 0) {
        throw ereport(21, $c, 21141, 'ComputePartitionAttrs')(errcode(117833860), errmsg("cannot use system column \"%s\" in partition key", pelem.name), parser_errposition(pstate, pelem.location));
      }
      // Stored generated columns cannot work: They are computed after
      // BEFORE triggers, but partition routing is done before all
      // triggers.  Maybe virtual generated columns could be made to
      // work, but then they would need to be handled as an expression
      // below.
      if (attform.attgenerated) {
        throw ereport(21, $c, 21155, 'ComputePartitionAttrs')(errcode(117833860), errmsg("cannot use generated column in partition key"), errdetail("Column \"%s\" is a generated column.", pelem.name), parser_errposition(pstate, pelem.location));
      }
      partattrs[attn] = attform.attnum;
      atttype = attform.atttypid;
      attcollation = attform.attcollation;
      ReleaseSysCache(atttuple);
    } else {
      // Expression
      let expr: Node = pelem.expr;
      const expr_attrs = [null] as Arr<Bitmapset>;
      let i: number = 0;
      atttype = exprType(expr);
      attcollation = exprCollation(expr);
      const partattname = newBytes(16);
      // The expression must be of a storable type (e.g., not RECORD).
      // The test is the same as for whether a table column is of a safe
      // type (which is why we needn't check for the non-expression
      // case).
      pg_snprintf(partattname, 16, "%d", attn + 1);
      CheckAttributeType(partattname, atttype, attcollation, null, CHKATYPE_IS_PARTKEY);
      // Strip any top-level COLLATE clause.  This ensures that we treat
      // "x COLLATE y" and "(x COLLATE y)" alike.
      while (expr.type === T_CollateExpr) {
        expr = (expr as any as CollateExpr).arg as any as Node;
      }
      // Examine all the columns in the partition key expression. When
      // the whole-row reference is present, examine all the columns of
      // the partitioned table.
      pull_varattnos(expr, 1, expr_attrs);
      if (bms_is_member(0 - FirstLowInvalidHeapAttributeNumber, expr_attrs[0])) {
        expr_attrs[0] = bms_add_range(expr_attrs[0], 1 - FirstLowInvalidHeapAttributeNumber, rel.rd_rel.relnatts - FirstLowInvalidHeapAttributeNumber);
        expr_attrs[0] = bms_del_member(expr_attrs[0], 0 - FirstLowInvalidHeapAttributeNumber);
      }
      i = -1;
      while ((i = bms_next_member(expr_attrs[0], i)) >= 0) {
        const attno: AttrNumber = toInt16(i + FirstLowInvalidHeapAttributeNumber);
        // Cannot allow system column references, since that would
        // make partition routing impossible: their values won't be
        // known yet when we need to do that.
        if (attno < 0) {
          throw ereport(21, $c, 21224, 'ComputePartitionAttrs')(errcode(117833860), errmsg("partition key expressions cannot contain system column references"));
        }
        // Stored generated columns cannot work: They are computed
        // after BEFORE triggers, but partition routing is done before
        // all triggers.  Virtual generated columns could probably
        // work, but it would require more work elsewhere (for example
        // SET EXPRESSION would need to check whether the column is
        // used in partition keys).  Seems safer to prohibit for now.
        if (TupleDescAttr(rel.rd_att, attno - 1).attgenerated) {
          throw ereport(21, $c, 21237, 'ComputePartitionAttrs')(errcode(117833860), errmsg("cannot use generated column in partition key"), errdetail("Column \"%s\" is a generated column.", get_attname(rel.rd_id, attno, false)), parser_errposition(pstate, pelem.location));
        }
      }
      if (expr.type === T_Var && (expr as any as Var).varattno > 0) {
        // User wrote "(column)" or "(column COLLATE something)".
        // Treat it like simple attribute anyway.
        partattrs[attn] = (expr as any as Var).varattno;
      } else {
        partattrs[attn] = 0; // marks the column as expression
        partexprs[0] = lappend(partexprs[0], expr);
        // transformPartitionSpec() should have already rejected
        // subqueries, aggregates, window functions, and SRFs, based
        // on the EXPR_KIND_ for partition expressions.
        // Preprocess the expression before checking for mutability.
        // This is essential for the reasons described in
        // contain_mutable_functions_after_planning.  However, we call
        // expression_planner for ourselves rather than using that
        // function, because if constant-folding reduces the
        // expression to a constant, we'd like to know that so we can
        // complain below.
        //
        // Like contain_mutable_functions_after_planning, assume that
        // expression_planner won't scribble on its input, so this
        // won't affect the partexprs entry we saved above.
        expr = expression_planner(expr as any as Expr) as any as Node;
        // Partition expressions cannot contain mutable functions,
        // because a given row must always map to the same partition
        // as long as there is no change in the partition boundary
        // structure.
        if (contain_mutable_functions(expr)) {
          throw ereport(21, $c, 21288, 'ComputePartitionAttrs')(errcode(117833860), errmsg("functions in partition key expression must be marked IMMUTABLE"));
        }
        // While it is not exactly *wrong* for a partition expression
        // to be a constant, it seems better to reject such keys.
        if (expr.type === T_Const) {
          throw ereport(21, $c, 21297, 'ComputePartitionAttrs')(errcode(117833860), errmsg("cannot use constant expression as partition key"));
        }
      }
    }
    // Apply collation override if any
    if (pelem.collation) {
      attcollation = get_collation_oid(pelem.collation, false);
    }
    // Check we have a collation iff it's a collatable type.  The only
    // expected failures here are (1) COLLATE applied to a noncollatable
    // type, or (2) partition expression had an unresolved collation. But
    // we might as well code this to be a complete consistency check.
    if (type_is_collatable(atttype)) {
      if (attcollation === 0) {
        throw ereport(21, $c, 21318, 'ComputePartitionAttrs')(errcode(34209924), errmsg("could not determine which collation to use for partition expression"), errhint("Use the COLLATE clause to set the collation explicitly."));
      }
    } else {
      if (attcollation !== 0) {
        throw ereport(21, $c, 21326, 'ComputePartitionAttrs')(errcode(67141764), errmsg("collations are not supported by type %s", format_type_be(atttype)));
      }
    }
    partcollation[attn] = attcollation;
    // Identify the appropriate operator class.  For list and range
    // partitioning, we use a btree operator class; hash partitioning uses
    // a hash operator class.
    if (strategy === PARTITION_STRATEGY_HASH) {
      am_oid = HASH_AM_OID;
    } else {
      am_oid = BTREE_AM_OID;
    }
    if (pelem.opclass === null) {
      partopclass[attn] = GetDefaultOpClass(atttype, am_oid);
      if (partopclass[attn] === 0) {
        if (strategy === PARTITION_STRATEGY_HASH) {
          throw ereport(21, $c, 21351, 'ComputePartitionAttrs')(errcode(67137668), errmsg("data type %s has no default operator class for access method \"%s\"", format_type_be(atttype), "hash"), errhint("You must specify a hash operator class or define a default hash operator class for the data type."));
        } else {
          throw ereport(21, $c, 21357, 'ComputePartitionAttrs')(errcode(67137668), errmsg("data type %s has no default operator class for access method \"%s\"", format_type_be(atttype), "btree"), errhint("You must specify a btree operator class or define a default btree operator class for the data type."));
        }
      }
    } else {
      partopclass[attn] = ResolveOpClass(pelem.opclass, atttype, am_oid === HASH_AM_OID ? $("hash") : $("btree"), am_oid);
    }
    attn++;
  }
}

/**
 * PartConstraintImpliedByRelConstraint
 *   Do scanrel's existing constraints imply the partition constraint?
 *
 * "Existing constraints" include its check constraints and column-level
 * not-null constraints.  partConstraint describes the partition constraint,
 * in implicit-AND form.
 */
export function PartConstraintImpliedByRelConstraint(scanrel: RelationData, partConstraint: List): boolean {
  let existConstraint: List = null;
  const constr: TupleConstr = scanrel.rd_att.constr;
  let i: number = 0;
  if (constr !== null && constr.has_not_null) {
    const natts: number = scanrel.rd_att.natts;
    for (i = 1; i <= natts; i++) {
      const att: CompactAttribute = TupleDescCompactAttr(scanrel.rd_att, i - 1);
      // invalid not-null constraint must be ignored here
      if (att.attnullability === ATTNULLABLE_VALID && !att.attisdropped) {
        const wholeatt: FormData_pg_attribute = TupleDescAttr(scanrel.rd_att, i - 1);
        const ntest: NullTest = makeNode(NullTest, T_NullTest);
        ntest.arg = makeVar(1, toInt16(i), wholeatt.atttypid, wholeatt.atttypmod, wholeatt.attcollation, 0);
        ntest.nulltesttype = IS_NOT_NULL;
        // argisrow=false is correct even for a composite column,
        // because attnotnull does not represent a SQL-spec IS NOT
        // NULL test in such a case, just IS DISTINCT FROM NULL.
        ntest.argisrow = false;
        ntest.location = -1;
        existConstraint = lappend(existConstraint, ntest);
      }
    }
  }
  return ConstraintImpliedByRelConstraint(scanrel, partConstraint, existConstraint);
}

/**
 * ConstraintImpliedByRelConstraint
 *   Do scanrel's existing constraints imply the given constraint?
 *
 * testConstraint is the constraint to validate. provenConstraint is a
 * caller-provided list of conditions which this function may assume
 * to be true. Both provenConstraint and testConstraint must be in
 * implicit-AND form, must only contain immutable clauses, and must
 * contain only Vars with varno = 1.
 */
export function ConstraintImpliedByRelConstraint(scanrel: RelationData, testConstraint: List, provenConstraint: List): boolean {
  let existConstraint: List = list_copy(provenConstraint);
  const constr: TupleConstr = scanrel.rd_att.constr;
  let num_check: number = 0;
  let i: number = 0;
  num_check = constr !== null ? constr.num_check : 0;
  for (i = 0; i < num_check; i++) {
    let cexpr: Node = null;
    // If this constraint hasn't been fully validated yet, we must ignore
    // it here.
    if (!ConstrCheck.at(constr.check, i).ccvalid) {
      continue;
    }
    // NOT ENFORCED constraints are always marked as invalid, which should
    // have been ignored.
    cexpr = stringToNode(ConstrCheck.at(constr.check, i).ccbin);
    // Run each expression through const-simplification and
    // canonicalization.  It is necessary, because we will be comparing it
    // to similarly-processed partition constraint expressions, and may
    // fail to detect valid matches without this.
    cexpr = eval_const_expressions(null, cexpr);
    cexpr = canonicalize_qual(cexpr as any as Expr, true) as any as Node;
    existConstraint = list_concat(existConstraint, make_ands_implicit(cexpr as any as Expr));
  }
  // Try to make the proof.  Since we are comparing CHECK constraints, we
  // need to use weak implication, i.e., we assume existConstraint is
  // not-false and try to prove the same for testConstraint.
  //
  // Note that predicate_implied_by assumes its first argument is known
  // immutable.  That should always be true for both NOT NULL and partition
  // constraints, so we don't test it here.
  return predicate_implied_by(testConstraint, existConstraint, true);
}

/**
 * QueuePartitionConstraintValidation
 *
 * Add an entry to wqueue to have the given partition constraint validated by
 * Phase 3, for the given relation, and all its children.
 *
 * We first verify whether the given constraint is implied by pre-existing
 * relation constraints; if it is, there's no need to scan the table to
 * validate, so don't queue in that case.
 */
export function QueuePartitionConstraintValidation(wqueue: Arr<List>, scanrel: RelationData, partConstraint: List, validate_default: boolean): void {
  // Based on the table's existing constraints, determine whether or not we
  // may skip scanning the table.
  if (PartConstraintImpliedByRelConstraint(scanrel, partConstraint)) {
    if (!validate_default) {
      ereport(14, $c, 21512, 'QueuePartitionConstraintValidation')?.(errmsg_internal("partition constraint for table \"%s\" is implied by existing constraints", scanrel.rd_rel.relname.data));
    } else {
      ereport(14, $c, 21516, 'QueuePartitionConstraintValidation')?.(errmsg_internal("updated partition constraint for default partition \"%s\" is implied by existing constraints", scanrel.rd_rel.relname.data));
    }
    return;
  }
  // Constraints proved insufficient. For plain relations, queue a
  // validation item now; for partitioned tables, recurse to process each
  // partition.
  if (scanrel.rd_rel.relkind === RELKIND_RELATION) {
    let tab: AlteredTableInfo = null;
    // Grab a work queue entry.
    tab = ATGetQueueEntry(wqueue, scanrel);
    tab.partition_constraint = list_nth_cell(partConstraint, 0).ptr_value;
    tab.validate_default = validate_default;
  } else if (scanrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    const partdesc: PartitionDescData = RelationGetPartitionDesc(scanrel, true);
    let i: number = 0;
    for (i = 0; i < partdesc.nparts; i++) {
      let part_rel: RelationData = null;
      let thisPartConstraint: List = null;
      // This is the minimum lock we need to prevent deadlocks.
      part_rel = table_open(partdesc.oids[i], AccessExclusiveLock);
      // Adjust the constraint for scanrel so that it matches this
      // partition's attribute numbers.
      thisPartConstraint = map_partition_varattnos(partConstraint, 1, part_rel, scanrel);
      QueuePartitionConstraintValidation(wqueue, part_rel, thisPartConstraint, validate_default);
      table_close(part_rel, NoLock); // keep lock till commit
    }
  }
}

/**
 * ALTER TABLE <name> ATTACH PARTITION <partition-name> FOR VALUES
 *
 * Return the address of the newly attached partition.
 */
export function ATExecAttachPartition(wqueue: Arr<List>, rel: RelationData, cmd: PartitionCmd, context: AlterTableUtilityContext): ObjectAddress {
  let attachrel: RelationData = null;
  let catalog: RelationData = null;
  let attachrel_children: List = null;
  let partConstraint: List = null;
  let scan: SysScanDescData = null;
  let attno: AttrNumber = 0;
  let natts: number = 0;
  let tupleDesc: TupleDescData = null;
  let trigger_name: Ptr = null;
  let defaultPartOid: Oid = 0;
  let partBoundConstraint: List = null;
  let exceptpuboids: List = null;
  const pstate: ParseState = make_parsestate(null);
  pstate.p_sourcetext = context.queryString;
  // We must lock the default partition if one exists, because attaching a
  // new partition will change its partition constraint.
  defaultPartOid = get_default_oid_from_partdesc(RelationGetPartitionDesc(rel, true));
  if (defaultPartOid !== 0) {
    LockRelationOid(defaultPartOid, AccessExclusiveLock);
  }
  attachrel = table_openrv(cmd.name, AccessExclusiveLock);
  // XXX I think it'd be a good idea to grab locks on all tables referenced
  // by FKs at this point also.
  // Must be owner of both parent and source table -- parent was checked by
  // ATSimplePermissions call in ATPrepCmd
  ATSimplePermissions(AT_AttachPartition, attachrel, ATT_TABLE | ATT_PARTITIONED_TABLE | ATT_FOREIGN_TABLE);
  // A partition can only have one parent
  if (attachrel.rd_rel.relispartition) {
    throw ereport(21, $c, 21620, 'ATExecAttachPartition')(errcode(151027844), errmsg("\"%s\" is already a partition", attachrel.rd_rel.relname.data));
  }
  if (attachrel.rd_rel.reloftype !== 0) {
    throw ereport(21, $c, 21626, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach a typed table as partition"));
  }
  // Disallow attaching a partition if the table is referenced in a
  // publication EXCEPT clause. Changing the partition hierarchy could alter
  // the effective publication membership.
  exceptpuboids = GetRelationExcludedPublications(attachrel.rd_id);
  if (exceptpuboids !== null) {
    let first: boolean = true;
    const pubnames = new StringInfoData();
    initStringInfo(pubnames);
    {
      let pubid: Oid = 0;
      let pubid__outerloop: Oid = 1;
      for (; pubid__outerloop; pubid__outerloop = 0) {
        for (let pubid__state = { l: exceptpuboids, i: 0 } as ForEachState; pubid__state.l !== null && pubid__state.i < pubid__state.l.length && (pubid = ListCell.at(pubid__state.l.elements, pubid__state.i).oid_value, true); pubid__state.i++) {
          const pubname: Ptr = get_publication_name(pubid, false);
          if (first) {
            appendStringInfo(pubnames, "\"%s\"", pubname);
          } else {
            appendStringInfo(pubnames, ", \"%s\"", pubname);
          }
          first = false;
        }
      }
    }
    throw ereport(21, $c, 21654, 'ATExecAttachPartition')(errcode(325), errmsg_plural($("cannot attach table \"%s\" as partition because it is referenced in publication %s EXCEPT clause"), $("cannot attach table \"%s\" as partition because it is referenced in publications %s EXCEPT clause"), list_length(exceptpuboids), attachrel.rd_rel.relname.data, pubnames.data), errdetail("The publication EXCEPT clause cannot contain tables that are partitions."), errhint("Change the publication's EXCEPT clause using ALTER PUBLICATION ... SET ALL TABLES."));
  }
  list_free(exceptpuboids);
  // Table being attached should not already be part of inheritance; either
  // as a child table...
  catalog = table_open(InheritsRelationId, AccessShareLock);
  const skey = new ScanKeyData();
  ScanKeyInit(skey, Anum_pg_inherits_inhrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(attachrel.rd_id));
  scan = systable_beginscan(catalog, InheritsRelidSeqnoIndexId, true, null, 1, skey);
  if (systable_getnext(scan) !== null) {
    throw ereport(21, $c, 21679, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach inheritance child as partition"));
  }
  systable_endscan(scan);
  // ...or as a parent table (except the case when it is partitioned)
  ScanKeyInit(skey, Anum_pg_inherits_inhparent, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(attachrel.rd_id));
  scan = systable_beginscan(catalog, InheritsParentIndexId, true, null, 1, skey);
  if (systable_getnext(scan) !== null && attachrel.rd_rel.relkind === RELKIND_RELATION) {
    throw ereport(21, $c, 21693, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach inheritance parent as partition"));
  }
  systable_endscan(scan);
  table_close(catalog, AccessShareLock);
  // Prevent circularity by seeing if rel is a partition of attachrel. (In
  // particular, this disallows making a rel a partition of itself.)
  //
  // We do that by checking if rel is a member of the list of attachrel's
  // partitions provided the latter is partitioned at all.  We want to avoid
  // having to construct this list again, so we request the strongest lock
  // on all partitions.  We need the strongest lock, because we may decide
  // to scan them if we find out that the table being attached (or its leaf
  // partitions) may contain rows that violate the partition constraint. If
  // the table has a constraint that would prevent such rows, which by
  // definition is present in all the partitions, we need not scan the
  // table, nor its partitions.  But we cannot risk a deadlock by taking a
  // weaker lock now and the stronger one only when needed.
  attachrel_children = find_all_inheritors(attachrel.rd_id, AccessExclusiveLock, null);
  if (list_member_oid(attachrel_children, rel.rd_id)) {
    throw ereport(21, $c, 21717, 'ATExecAttachPartition')(errcode(117571716), errmsg("circular inheritance not allowed"), errdetail("\"%s\" is already a child of \"%s\".", rel.rd_rel.relname.data, attachrel.rd_rel.relname.data));
  }
  // If the parent is permanent, so must be all of its partitions.
  if (rel.rd_rel.relpersistence !== RELPERSISTENCE_TEMP && attachrel.rd_rel.relpersistence === RELPERSISTENCE_TEMP) {
    throw ereport(21, $c, 21727, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach a temporary relation as partition of permanent relation \"%s\"", rel.rd_rel.relname.data));
  }
  // Temp parent cannot have a partition that is itself not a temp
  if (rel.rd_rel.relpersistence === RELPERSISTENCE_TEMP && attachrel.rd_rel.relpersistence !== RELPERSISTENCE_TEMP) {
    throw ereport(21, $c, 21735, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach a permanent relation as partition of temporary relation \"%s\"", rel.rd_rel.relname.data));
  }
  // If the parent is temp, it must belong to this session
  if (rel.rd_rel.relpersistence === 116 /* 't' */ && !rel.rd_islocaltemp) {
    throw ereport(21, $c, 21742, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach as partition of temporary relation of another session"));
  }
  // Ditto for the partition
  if (attachrel.rd_rel.relpersistence === 116 /* 't' */ && !attachrel.rd_islocaltemp) {
    throw ereport(21, $c, 21748, 'ATExecAttachPartition')(errcode(151027844), errmsg("cannot attach temporary relation of another session as partition"));
  }
  // Check if attachrel has any identity columns or any columns that aren't
  // in the parent.
  tupleDesc = attachrel.rd_att;
  natts = tupleDesc.natts;
  for (attno = 1; attno <= natts; attno++) {
    const attribute: FormData_pg_attribute = TupleDescAttr(tupleDesc, attno - 1);
    const attributeName: Ptr = attribute.attname.data;
    // Ignore dropped
    if (attribute.attisdropped) {
      continue;
    }
    if (attribute.attidentity) {
      throw ereport(21, $c, 21768, 'ATExecAttachPartition')(errcode(325), errmsg("table \"%s\" being attached contains an identity column \"%s\"", attachrel.rd_rel.relname.data, attributeName), errdetail("The new partition may not contain an identity column."));
    }
    // Try to find the column in parent (matching on column name)
    if (!SearchSysCacheExists(ATTNAME, ObjectIdGetDatum(rel.rd_id), CStringGetDatum(attributeName), 0, 0)) {
      throw ereport(21, $c, 21778, 'ATExecAttachPartition')(errcode(67141764), errmsg("table \"%s\" contains column \"%s\" not found in parent \"%s\"", attachrel.rd_rel.relname.data, attributeName, rel.rd_rel.relname.data), errdetail("The new partition may contain only the columns present in parent."));
    }
  }
  // If child_rel has row-level triggers with transition tables, we
  // currently don't allow it to become a partition.  See also prohibitions
  // in ATExecAddInherit() and CreateTrigger().
  trigger_name = FindTriggerIncompatibleWithInheritance(attachrel.trigdesc);
  if (trigger_name !== null) {
    throw ereport(21, $c, 21793, 'ATExecAttachPartition')(errcode(1088), errmsg("trigger \"%s\" prevents table \"%s\" from becoming a partition", trigger_name, attachrel.rd_rel.relname.data), errdetail("ROW triggers with transition tables are not supported on partitions."));
  }
  // Check that the new partition's bound is valid and does not overlap any
  // of existing partitions of the parent - note that it does not return on
  // error.
  check_new_partition_bound(attachrel.rd_rel.relname.data, rel, cmd.bound, pstate);
  // OK to create inheritance.  Rest of the checks performed there
  CreateInheritance(attachrel, rel, true);
  // Update the pg_class entry.
  StorePartitionBound(attachrel, rel, cmd.bound);
  // Ensure there exists a correct set of indexes in the partition.
  AttachPartitionEnsureIndexes(wqueue, rel, attachrel);
  // and triggers
  CloneRowTriggersToPartition(rel, attachrel);
  // Clone foreign key constraints.  Callee is responsible for setting up
  // for phase 3 constraint verification.
  CloneForeignKeyConstraints(wqueue, rel, attachrel);
  // Generate partition constraint from the partition bound specification.
  // If the parent itself is a partition, make sure to include its
  // constraint as well.
  partBoundConstraint = get_qual_from_partbound(rel, cmd.bound);
  // Use list_concat_copy() to avoid modifying partBoundConstraint in place,
  // since it's needed later to construct the constraint expression for
  // validating against the default partition, if any.
  partConstraint = list_concat_copy(partBoundConstraint, RelationGetPartitionQual(rel));
  // Skip validation if there are no constraints to validate.
  if (partConstraint) {
    // Run the partition quals through const-simplification similar to
    // check constraints.  We skip canonicalize_qual, though, because
    // partition quals should be in canonical form already.
    partConstraint = eval_const_expressions(null, partConstraint as any as Node) as any as List;
    // XXX this sure looks wrong
    partConstraint = list_make1_impl(T_List, list_make_ptr_cell(make_ands_explicit(partConstraint)));
    // Adjust the generated constraint to match this partition's attribute
    // numbers.
    partConstraint = map_partition_varattnos(partConstraint, 1, attachrel, rel);
    // Validate partition constraints against the table being attached.
    QueuePartitionConstraintValidation(wqueue, attachrel, partConstraint, false);
  }
  // If we're attaching a partition other than the default partition and a
  // default one exists, then that partition's partition constraint changes,
  // so add an entry to the work queue to validate it, too.  (We must not do
  // this when the partition being attached is the default one; we already
  // did it above!)
  if (defaultPartOid !== 0) {
    let defaultrel: RelationData = null;
    let defPartConstraint: List = null;
    // we already hold a lock on the default partition
    defaultrel = table_open(defaultPartOid, NoLock);
    defPartConstraint = get_proposed_default_constraint(partBoundConstraint);
    // Map the Vars in the constraint expression from rel's attnos to
    // defaultrel's.
    defPartConstraint = map_partition_varattnos(defPartConstraint, 1, defaultrel, rel);
    QueuePartitionConstraintValidation(wqueue, defaultrel, defPartConstraint, true);
    // keep our lock until commit.
    table_close(defaultrel, NoLock);
  }
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = attachrel.rd_id;
  address.objectSubId = 0;
  // If the partition we just attached is partitioned itself, invalidate
  // relcache for all descendent partitions too to ensure that their
  // rd_partcheck expression trees are rebuilt; partitions already locked at
  // the beginning of this function.
  if (attachrel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    let l: ListCell = null;
    for (let l__state = { l: attachrel_children, i: 0 } as ForEachState; l__state.l !== null && l__state.i < l__state.l.length ? (l = ListCell.at(l__state.l.elements, l__state.i), 1) : (l = null, 0); l__state.i++) {
      CacheInvalidateRelcacheByRelid(l.oid_value);
    }
  }
  // keep our lock until commit
  table_close(attachrel, NoLock);
  return address;
}

/**
 * AttachPartitionEnsureIndexes
 *   subroutine for ATExecAttachPartition to create/match indexes
 *
 * Enforce the indexing rule for partitioned tables during ALTER TABLE / ATTACH
 * PARTITION: every partition must have an index attached to each index on the
 * partitioned table.
 */
export function AttachPartitionEnsureIndexes(wqueue: Arr<List>, rel: RelationData, attachrel: RelationData): void {
  let idxes: List = null;
  let attachRelIdxs: List = null;
  let attachrelIdxRels: Arr<RelationData> = null;
  let attachInfos: Arr<IndexInfo> = null;
  let cell: ListCell = null;
  let cxt: MemoryContextData = null;
  let oldcxt: MemoryContextData = null;
  out: {
    cxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("AttachPartitionEnsureIndexes"), 0, 8192, 8388608);
    oldcxt = MemoryContextSwitchTo(cxt);
    idxes = RelationGetIndexList(rel);
    attachRelIdxs = RelationGetIndexList(attachrel);
    attachrelIdxRels = newArray(list_length(attachRelIdxs), null);
    attachInfos = newArray(list_length(attachRelIdxs), null);
    // Build arrays of all existing indexes and their IndexInfos
    {
      let cldIdxId: Oid = 0;
      let cldIdxId__outerloop: Oid = 1;
      for (; cldIdxId__outerloop; cldIdxId__outerloop = 0) {
        for (let cldIdxId__state = { l: attachRelIdxs, i: 0 } as ForEachState; cldIdxId__state.l !== null && cldIdxId__state.i < cldIdxId__state.l.length && (cldIdxId = ListCell.at(cldIdxId__state.l.elements, cldIdxId__state.i).oid_value, true); cldIdxId__state.i++) {
          const i: number = cldIdxId__state.i;
          attachrelIdxRels[i] = index_open(cldIdxId, AccessShareLock);
          attachInfos[i] = BuildIndexInfo(attachrelIdxRels[i]);
        }
      }
    }
    // If we're attaching a foreign table, we must fail if any of the indexes
    // is a constraint index; otherwise, there's nothing to do here.  Do this
    // before starting work, to avoid wasting the effort of building a few
    // non-unique indexes before coming across a unique one.
    if (attachrel.rd_rel.relkind === RELKIND_FOREIGN_TABLE) {
      for (let cell__state = { l: idxes, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
        const idx: Oid = cell.oid_value;
        const idxRel: RelationData = index_open(idx, AccessShareLock);
        if (idxRel.rd_index.indisunique || idxRel.rd_index.indisprimary) {
          throw ereport(21, $c, 21977, 'AttachPartitionEnsureIndexes')(errcode(151027844), errmsg("cannot attach foreign table \"%s\" as partition of partitioned table \"%s\"", attachrel.rd_rel.relname.data, rel.rd_rel.relname.data), errdetail("Partitioned table \"%s\" contains unique indexes.", rel.rd_rel.relname.data));
        }
        index_close(idxRel, AccessShareLock);
      }
      break out;
    }
    // For each index on the partitioned table, find a matching one in the
    // partition-to-be; if one is not found, create one.
    for (let cell__state = { l: idxes, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      const idx: Oid = cell.oid_value;
      const idxRel: RelationData = index_open(idx, AccessShareLock);
      let info: IndexInfo = null;
      let attmap: AttrMap = null;
      let found: boolean = false;
      let constraintOid: Oid = 0;
      // Ignore indexes in the partitioned table other than partitioned
      // indexes.
      if (idxRel.rd_rel.relkind !== RELKIND_PARTITIONED_INDEX) {
        index_close(idxRel, AccessShareLock);
        continue;
      }
      // construct an indexinfo to compare existing indexes against
      info = BuildIndexInfo(idxRel);
      attmap = build_attrmap_by_name(attachrel.rd_att, rel.rd_att, false);
      constraintOid = get_relation_idx_constraint_oid(rel.rd_id, idx);
      // Scan the list of existing indexes in the partition-to-be, and mark
      // the first matching, valid, unattached one we find, if any, as
      // partition of the parent index.  If we find one, we're done.
      for (let i: number = 0; i < list_length(attachRelIdxs); i++) {
        const cldIdxId: Oid = attachrelIdxRels[i].rd_id;
        let cldConstrOid: Oid = InvalidOid;
        // does this index have a parent?  if so, can't use it
        if (attachrelIdxRels[i].rd_rel.relispartition) {
          continue;
        }
        // If this index is invalid, can't use it
        if (!attachrelIdxRels[i].rd_index.indisvalid) {
          continue;
        }
        if (CompareIndexInfo(attachInfos[i], info, attachrelIdxRels[i].rd_indcollation, idxRel.rd_indcollation, attachrelIdxRels[i].rd_opfamily, idxRel.rd_opfamily, attmap)) {
          // If this index is being created in the parent because of a
          // constraint, then the child needs to have a constraint also,
          // so look for one.  If there is no such constraint, this
          // index is no good, so keep looking.
          if (constraintOid !== 0) {
            cldConstrOid = get_relation_idx_constraint_oid(attachrel.rd_id, cldIdxId);
            // no dice
            if (cldConstrOid === 0) {
              continue;
            }
            // Ensure they're both the same type of constraint
            if (get_constraint_type(constraintOid) !== get_constraint_type(cldConstrOid)) {
              continue;
            }
          }
          // bingo.
          IndexSetParentIndex(attachrelIdxRels[i], idx);
          if (constraintOid !== 0) {
            ConstraintSetParentConstraint(cldConstrOid, constraintOid, attachrel.rd_id);
          }
          found = true;
          CommandCounterIncrement();
          break;
        }
      }
      // If no suitable index was found in the partition-to-be, create one
      // now.  Note that if this is a PK, not-null constraints must already
      // exist.
      if (!found) {
        let stmt: IndexStmt = null;
        const conOid = [0];
        stmt = generateClonedIndexStmt(null, idxRel, attmap, conOid);
        DefineIndex(null, attachrel.rd_id, stmt, InvalidOid, idxRel.rd_id, conOid[0], -1, true, false, false, false, false);
      }
      index_close(idxRel, AccessShareLock);
    }
  }
  // Clean up.
  for (let i: number = 0; i < list_length(attachRelIdxs); i++) {
    index_close(attachrelIdxRels[i], AccessShareLock);
  }
  MemoryContextSwitchTo(oldcxt);
  MemoryContextDelete(cxt);
}

/**
 * CloneRowTriggersToPartition
 *   subroutine for ATExecAttachPartition/DefineRelation to create row
 *   triggers on partitions
 */
export function CloneRowTriggersToPartition(parent: RelationData, partition: RelationData): void {
  let $tmp: Ptr;
  let pg_trigger: RelationData = null;
  let scan: SysScanDescData = null;
  let tuple: HeapTupleData = null;
  let perTupCxt: MemoryContextData = null;
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(parent.rd_id));
  pg_trigger = table_open(TriggerRelationId, RowExclusiveLock);
  scan = systable_beginscan(pg_trigger, TriggerRelidNameIndexId, true, null, 1, key);
  perTupCxt = AllocSetContextCreateInternal(CurrentMemoryContext, $("clone trig"), 0, 1024, 8192);
  while ((tuple = systable_getnext(scan)) !== null) {
    const trigForm: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(tuple));
    let trigStmt: CreateTrigStmt = null;
    let qual: Node = null;
    let value: Datum = 0;
    const isnull = [false];
    let cols: List = null;
    let trigargs: List = null;
    let oldcxt: MemoryContextData = null;
    // Ignore statement-level triggers; those are not cloned.
    if ((trigForm.tgtype & 1) === 0) {
      continue;
    }
    // Don't clone internal triggers, because the constraint cloning code
    // will.
    if (trigForm.tgisinternal) {
      continue;
    }
    // Complain if we find an unexpected trigger type.
    if (!((trigForm.tgtype & 66) === 2) && !((trigForm.tgtype & 66) === 0)) {
      throw elog(21, $c, 22162, 'CloneRowTriggersToPartition')("unexpected trigger \"%s\" found", trigForm.tgname.data);
    }
    // Use short-lived context for CREATE TRIGGER
    oldcxt = MemoryContextSwitchTo(perTupCxt);
    // If there is a WHEN clause, generate a 'cooked' version of it that's
    // appropriate for the partition.
    value = heap_getattr(tuple, Anum_pg_trigger_tgqual, pg_trigger.rd_att, isnull);
    if (!isnull[0]) {
      qual = stringToNode(text_to_cstring(DatumGetPointer(value)));
      qual = map_partition_varattnos(qual as any as List, PRS2_OLD_VARNO, partition, parent) as any as Node;
      qual = map_partition_varattnos(qual as any as List, PRS2_NEW_VARNO, partition, parent) as any as Node;
    }
    // If there is a column list, transform it to a list of column names.
    // Note we don't need to map this list in any way ...
    if (trigForm.$m.getI32(trigForm.$o + 116 /* tgattr.dim1 */) > 0) {
      let i: number = 0;
      for (i = 0; i < trigForm.$m.getI32(trigForm.$o + 116 /* tgattr.dim1 */); i++) {
        let col: FormData_pg_attribute = null;
        col = TupleDescAttr(parent.rd_att, trigForm.tgattr.values$at(i) - 1);
        cols = lappend(cols, makeString(pstrdup(col.attname.data)));
      }
    }
    // Reconstruct trigger arguments list.
    if (trigForm.tgnargs > 0) {
      let p$: Mem = null, p = 0;
      value = heap_getattr(tuple, Anum_pg_trigger_tgargs, pg_trigger.rd_att, isnull);
      if (isnull[0]) {
        throw elog(21, $c, 22210, 'CloneRowTriggersToPartition')("tgargs is null for trigger \"%s\" in partition \"%s\"", trigForm.tgname.data, partition.rd_rel.relname.data);
      }
      p$ = memOf($tmp = VARDATA_ANY(pg_detoast_datum_packed(DatumGetPointer(value)))), p = offOf($tmp);
      for (let i: number = 0; i < trigForm.tgnargs; i++) {
        trigargs = lappend(trigargs, makeString(pstrdup(ptrTo(p$, p))));
        p += strlen(ptrTo(p$, p)) + 1;
      }
    }
    trigStmt = makeNode(CreateTrigStmt, T_CreateTrigStmt);
    trigStmt.replace = false;
    trigStmt.isconstraint = trigForm.tgconstraint !== 0;
    trigStmt.trigname = trigForm.tgname.data;
    trigStmt.relation = null;
    trigStmt.funcname = null; // passed separately
    trigStmt.args = trigargs;
    trigStmt.row = true;
    trigStmt.timing = toInt16(trigForm.tgtype & TRIGGER_TYPE_TIMING_MASK);
    trigStmt.events = toInt16(trigForm.tgtype & TRIGGER_TYPE_EVENT_MASK);
    trigStmt.columns = cols;
    trigStmt.whenClause = null; // passed separately
    trigStmt.transitionRels = null; // not supported at present
    trigStmt.deferrable = trigForm.tgdeferrable;
    trigStmt.initdeferred = trigForm.tginitdeferred;
    trigStmt.constrrel = null; // passed separately
    CreateTriggerFiringOn(trigStmt, null, partition.rd_id, trigForm.tgconstrrelid, InvalidOid, InvalidOid, trigForm.tgfoid, trigForm.oid, qual, false, true, trigForm.tgenabled);
    MemoryContextSwitchTo(oldcxt);
    MemoryContextReset(perTupCxt);
  }
  MemoryContextDelete(perTupCxt);
  systable_endscan(scan);
  table_close(pg_trigger, RowExclusiveLock);
}

/**
 * ALTER TABLE DETACH PARTITION
 *
 * Return the address of the relation that is no longer a partition of rel.
 *
 * If concurrent mode is requested, we run in two transactions.  A side-
 * effect is that this command cannot run in a multi-part ALTER TABLE.
 * Currently, that's enforced by the grammar.
 *
 * The strategy for concurrency is to first modify the partition's
 * pg_inherit catalog row to make it visible to everyone that the
 * partition is detached, lock the partition against writes, and commit
 * the transaction; anyone who requests the partition descriptor from
 * that point onwards has to ignore such a partition.  In a second
 * transaction, we wait until all transactions that could have seen the
 * partition as attached are gone, then we remove the rest of partition
 * metadata (pg_inherits and pg_class.relpartbounds).
 */
export function ATExecDetachPartition(wqueue: Arr<List>, tab: AlteredTableInfo, rel: RelationData, name: RangeVar, concurrent: boolean): ObjectAddress {
  let partRel: RelationData = null;
  let defaultPartOid: Oid = 0;
  // We must lock the default partition, because detaching this partition
  // will change its partition constraint.
  defaultPartOid = get_default_oid_from_partdesc(RelationGetPartitionDesc(rel, true));
  if (defaultPartOid !== 0) {
    // Concurrent detaching when a default partition exists is not
    // supported. The main problem is that the default partition
    // constraint would change.  And there's a definitional problem: what
    // should happen to the tuples that are being inserted that belong to
    // the partition being detached?  Putting them on the partition being
    // detached would be wrong, since they'd become "lost" after the
    // detaching completes but we cannot put them in the default partition
    // either until we alter its partition constraint.
    //
    // I think we could solve this problem if we effected the constraint
    // change before committing the first transaction.  But the lock would
    // have to remain AEL and it would cause concurrent query planning to
    // be blocked, so changing it that way would be even worse.
    if (concurrent) {
      throw ereport(21, $c, 22304, 'ATExecDetachPartition')(errcode(325), errmsg("cannot detach partitions concurrently when a default partition exists"));
    }
    LockRelationOid(defaultPartOid, AccessExclusiveLock);
  }
  // In concurrent mode, the partition is locked with share-update-exclusive
  // in the first transaction.  This allows concurrent transactions to be
  // doing DML to the partition.
  partRel = table_openrv(name, concurrent ? ShareUpdateExclusiveLock : AccessExclusiveLock);
  // Check inheritance conditions and either delete the pg_inherits row (in
  // non-concurrent mode) or just set the inhdetachpending flag.
  if (!concurrent) {
    RemoveInheritance(partRel, rel, false);
  } else {
    MarkInheritDetached(partRel, rel);
  }
  // Ensure that foreign keys still hold after this detach.  This keeps
  // locks on the referencing tables, which prevents concurrent transactions
  // from adding rows that we wouldn't see.  For this to work in concurrent
  // mode, it is critical that the partition appears as no longer attached
  // for the RI queries as soon as the first transaction commits.
  ATDetachCheckNoForeignKeyRefs(partRel);
  // Concurrent mode has to work harder; first we add a new constraint to
  // the partition that matches the partition constraint.  Then we close our
  // existing transaction, and in a new one wait for all processes to catch
  // up on the catalog updates we've done so far; at that point we can
  // complete the operation.
  if (concurrent) {
    let partrelid: Oid = 0;
    let parentrelid: Oid = 0;
    let parentrelname: Ptr = null;
    let partrelname: Ptr = null;
    // We're almost done now; the only traces that remain are the
    // pg_inherits tuple and the partition's relpartbounds.  Before we can
    // remove those, we need to wait until all transactions that know that
    // this is a partition are gone.
    // Remember relation OIDs to re-acquire them later; and relation names
    // too, for error messages if something is dropped in between.
    partrelid = partRel.rd_id;
    parentrelid = rel.rd_id;
    parentrelname = MemoryContextStrdup(PortalContext, rel.rd_rel.relname.data);
    partrelname = MemoryContextStrdup(PortalContext, partRel.rd_rel.relname.data);
    // Invalidate relcache entries for the parent -- must be before close
    CacheInvalidateRelcache(rel);
    table_close(partRel, NoLock);
    table_close(rel, NoLock);
    tab.rel = null;
    // Make updated catalog entry visible
    PopActiveSnapshot();
    CommitTransactionCommand();
    StartTransactionCommand();
    const tag = LOCKTAG.alloc();
    // Now wait.  This ensures that all queries that were planned
    // including the partition are finished before we remove the rest of
    // catalog entries.  We don't need or indeed want to acquire this
    // lock, though -- that would block later queries.
    //
    // We don't need to concern ourselves with waiting for a lock on the
    // partition itself, since we will acquire AccessExclusiveLock below.
    tag.locktag_field1 = MyDatabaseId, tag.locktag_field2 = parentrelid, tag.locktag_field3 = 0, tag.locktag_field4 = 0, tag.locktag_type = LOCKTAG_RELATION, tag.locktag_lockmethodid = 1;
    WaitForLockersMultiple(list_make1_impl(T_List, list_make_ptr_cell(tag)), AccessExclusiveLock, false);
    // Now acquire locks in both relations again.  Note they may have been
    // removed in the meantime, so care is required.
    rel = try_relation_open(parentrelid, ShareUpdateExclusiveLock);
    partRel = try_relation_open(partrelid, AccessExclusiveLock);
    // If the relations aren't there, something bad happened; bail out
    if (rel === null) {
      if (partRel !== null) {
        // shouldn't happen
        elog(19, $c, 22405, 'ATExecDetachPartition')?.("dangling partition \"%s\" remains, can't fix", partrelname);
      }
      throw ereport(21, $c, 22407, 'ATExecDetachPartition')(errcode(325), errmsg("partitioned table \"%s\" was removed concurrently", parentrelname));
    }
    if (partRel === null) {
      throw ereport(21, $c, 22413, 'ATExecDetachPartition')(errcode(325), errmsg("partition \"%s\" was removed concurrently", partrelname));
    }
    tab.rel = rel;
  }
  // Detaching the partition might involve TOAST table access, so ensure we
  // have a valid snapshot.
  PushActiveSnapshot(GetTransactionSnapshot());
  // Do the final part of detaching
  DetachPartitionFinalize(rel, partRel, concurrent, defaultPartOid);
  PopActiveSnapshot();
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = partRel.rd_id;
  address.objectSubId = 0;
  // keep our lock until commit
  table_close(partRel, NoLock);
  return address;
}

/**
 * Second part of ALTER TABLE .. DETACH.
 *
 * This is separate so that it can be run independently when the second
 * transaction of the concurrent algorithm fails (crash or abort).
 */
export function DetachPartitionFinalize(rel: RelationData, partRel: RelationData, concurrent: boolean, defaultPartOid: Oid): void {
  let classRel: RelationData = null;
  let fks: List = null;
  let cell: ListCell = null;
  let indexes: List = null;
  let tuple: HeapTupleData = null;
  let newtuple: HeapTupleData = null;
  let trigrel: RelationData = null;
  let fkoids: List = null;
  if (concurrent) {
    // We can remove the pg_inherits row now. (In the non-concurrent case,
    // this was already done).
    RemoveInheritance(partRel, rel, true);
  }
  // Drop any triggers that were cloned on creation/attach.
  DropClonedTriggersFromPartition(partRel.rd_id);
  // Detach any foreign keys that are inherited.  This includes creating
  // additional action triggers.
  fks = copyObjectImpl(RelationGetFKeyList(partRel));
  if (fks !== null) {
    trigrel = table_open(TriggerRelationId, RowExclusiveLock);
  }
  // It's possible that the partition being detached has a foreign key that
  // references a partitioned table.  When that happens, there are multiple
  // pg_constraint rows for the partition: one points to the partitioned
  // table itself, while the others point to each of its partitions.  Only
  // the topmost one is to be considered here; the child constraints must be
  // left alone, because conceptually those aren't coming from our parent
  // partitioned table, but from this partition itself.
  //
  // We implement this by collecting all the constraint OIDs in a first scan
  // of the FK array, and skipping in the loop below those constraints whose
  // parents are listed here.
  {
    let fk: ForeignKeyCacheInfo = null;
    let fk__outerloop: ForeignKeyCacheInfo = intPtr(1);
    for (; fk__outerloop; fk__outerloop = null) {
      for (let fk__state = { l: fks, i: 0 } as ForEachState; fk__state.l !== null && fk__state.i < fk__state.l.length && (fk = ListCell.at(fk__state.l.elements, fk__state.i).ptr_value, true); fk__state.i++) {
        fkoids = lappend_oid(fkoids, fk.conoid);
      }
    }
  }
  for (let cell__state = { l: fks, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const fk: ForeignKeyCacheInfo = cell.ptr_value;
    let contup: HeapTupleData = null;
    let conform: FormData_pg_constraint = null;
    contup = SearchSysCache1(CONSTROID, ObjectIdGetDatum(fk.conoid));
    if (contup === null) {
      throw elog(21, $c, 22505, 'DetachPartitionFinalize')("cache lookup failed for constraint %u", fk.conoid);
    }
    conform = FormData_pg_constraint.of(GETSTRUCT(contup));
    // Consider only inherited foreign keys, and only if their parents
    // aren't in the list.
    if (conform.contype !== CONSTRAINT_FOREIGN || conform.conparentid === 0 || list_member_oid(fkoids, conform.conparentid)) {
      ReleaseSysCache(contup);
      continue;
    }
    // The constraint on this table must be marked no longer a child of
    // the parent's constraint, as do its check triggers.
    ConstraintSetParentConstraint(fk.conoid, InvalidOid, InvalidOid);
    // Also, look up the partition's "check" triggers corresponding to the
    // ENFORCED constraint being detached and detach them from the parent
    // triggers. NOT ENFORCED constraints do not have these triggers;
    // therefore, this step is not needed.
    if (fk.conenforced) {
      const insertTriggerOid = [0];
      const updateTriggerOid = [0];
      GetForeignKeyCheckTriggers(trigrel, fk.conoid, fk.confrelid, fk.conrelid, insertTriggerOid, updateTriggerOid);
      TriggerSetParentTrigger(trigrel, insertTriggerOid[0], InvalidOid, partRel.rd_id);
      TriggerSetParentTrigger(trigrel, updateTriggerOid[0], InvalidOid, partRel.rd_id);
    }
    {
      // Lastly, create the action triggers on the referenced table, using
      // addFkRecurseReferenced, which requires some elaborate setup (so put
      // it in a separate block).  While at it, if the table is partitioned,
      // that function will recurse to create the pg_constraint rows and
      // action triggers for each partition.
      //
      // Note there's no need to do addFkConstraint() here, because the
      // pg_constraint row already exists.
      let fkconstraint: Constraint = null;
      const numfks = [0];
      const numfkdelsetcols = [0];
      let refdRel: RelationData = null;
      const confdelsetcols = new Int16Array(32);
      const conffeqop = numbers(Uint32Array, 32);
      const conppeqop = numbers(Uint32Array, 32);
      const conpfeqop = numbers(Uint32Array, 32);
      const confkey = new Int16Array(32);
      const conkey = new Int16Array(32);
      DeconstructFkConstraintRow(contup, numfks, conkey, confkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols, confdelsetcols);
      // Create a synthetic node we'll use throughout
      fkconstraint = makeNode(Constraint, T_Constraint);
      fkconstraint.contype = CONSTRAINT_FOREIGN;
      fkconstraint.conname = pstrdup(conform.conname.data);
      fkconstraint.deferrable = conform.condeferrable;
      fkconstraint.initdeferred = conform.condeferred;
      fkconstraint.is_enforced = conform.conenforced;
      fkconstraint.skip_validation = true;
      fkconstraint.initially_valid = conform.convalidated;
      // a few irrelevant fields omitted here
      fkconstraint.pktable = null;
      fkconstraint.fk_attrs = null;
      fkconstraint.pk_attrs = null;
      fkconstraint.fk_matchtype = conform.confmatchtype;
      fkconstraint.fk_upd_action = conform.confupdtype;
      fkconstraint.fk_del_action = conform.confdeltype;
      fkconstraint.fk_del_set_cols = null;
      fkconstraint.old_conpfeqop = null;
      fkconstraint.old_pktable_oid = InvalidOid;
      fkconstraint.location = -1;
      // set up colnames, used to generate the constraint name
      for (let i: number = 0; i < numfks[0]; i++) {
        let att: FormData_pg_attribute = null;
        att = TupleDescAttr(partRel.rd_att, conkey[i] - 1);
        fkconstraint.fk_attrs = lappend(fkconstraint.fk_attrs, makeString(att.attname.data));
      }
      refdRel = table_open(fk.confrelid, ShareRowExclusiveLock);
      addFkRecurseReferenced(fkconstraint, partRel, refdRel, conform.conindid, fk.conoid, numfks[0], confkey, conkey, conpfeqop, conppeqop, conffeqop, numfkdelsetcols[0], confdelsetcols, true, InvalidOid, InvalidOid, conform.conperiod);
      table_close(refdRel, NoLock); // keep lock till end of xact
    }
    ReleaseSysCache(contup);
  }
  list_free_deep(fks);
  if (trigrel) {
    table_close(trigrel, RowExclusiveLock);
  }
  // Any sub-constraints that are in the referenced-side of a larger
  // constraint have to be removed.  This partition is no longer part of the
  // key space of the constraint.
  for (let cell__state = { l: GetParentedForeignKeyRefs(partRel), i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const constrOid: Oid = cell.oid_value;
    ConstraintSetParentConstraint(constrOid, InvalidOid, InvalidOid);
    deleteDependencyRecordsForClass(ConstraintRelationId, constrOid, ConstraintRelationId, DEPENDENCY_INTERNAL);
    CommandCounterIncrement();
    const constraint = new ObjectAddress();
    constraint.classId = 2606;
    constraint.objectId = constrOid;
    constraint.objectSubId = 0;
    performDeletion(constraint, DROP_RESTRICT, 0);
  }
  // Now we can detach indexes
  indexes = RelationGetIndexList(partRel);
  for (let cell__state = { l: indexes, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const idxid: Oid = cell.oid_value;
    let parentidx: Oid = 0;
    let idx: RelationData = null;
    let constrOid: Oid = 0;
    let parentConstrOid: Oid = 0;
    if (!has_superclass(idxid)) {
      continue;
    }
    parentidx = get_partition_parent(idxid, false);
    idx = index_open(idxid, AccessExclusiveLock);
    IndexSetParentIndex(idx, InvalidOid);
    // If there's a constraint associated with the index, detach it too.
    // Careful: it is possible for a constraint index in a partition to be
    // the child of a non-constraint index, so verify whether the parent
    // index does actually have a constraint.
    constrOid = get_relation_idx_constraint_oid(partRel.rd_id, idxid);
    parentConstrOid = get_relation_idx_constraint_oid(rel.rd_id, parentidx);
    if (parentConstrOid !== 0 && constrOid !== 0) {
      ConstraintSetParentConstraint(constrOid, InvalidOid, InvalidOid);
    }
    index_close(idx, NoLock);
  }
  // Update pg_class tuple
  classRel = table_open(RelationRelationId, RowExclusiveLock);
  tuple = SearchSysCacheCopy(RELOID, ObjectIdGetDatum(partRel.rd_id), 0, 0, 0);
  if (tuple === null) {
    throw elog(21, $c, 22700, 'DetachPartitionFinalize')("cache lookup failed for relation %u", partRel.rd_id);
  }
  const new_val = newArray<Datum>(34, 0);
  // Clear relpartbound and reset relispartition
  fillAs(new_val, "datum", 0, 272);
  const new_null = newArray(34, false);
  fillAs(new_null, "bool", 0, 34);
  const new_repl = newArray(34, false);
  fillAs(new_repl, "bool", 0, 34);
  new_val[Anum_pg_class_relpartbound - 1] = 0;
  new_null[Anum_pg_class_relpartbound - 1] = true;
  new_repl[Anum_pg_class_relpartbound - 1] = true;
  newtuple = heap_modify_tuple(tuple, classRel.rd_att, new_val, new_null, new_repl);
  FormData_pg_class.of(GETSTRUCT(newtuple)).relispartition = false;
  CatalogTupleUpdate(classRel, newtuple.t_self, newtuple);
  heap_freetuple(newtuple);
  table_close(classRel, RowExclusiveLock);
  // Drop identity property from all identity columns of partition.
  for (let attno: number = 0; attno < partRel.rd_rel.relnatts; attno++) {
    const attr: FormData_pg_attribute = TupleDescAttr(partRel.rd_att, attno);
    if (!attr.attisdropped && attr.attidentity !== 0) {
      ATExecDropIdentity(partRel, attr.attname.data, false, AccessExclusiveLock, true, true);
    }
  }
  if (defaultPartOid !== 0) {
    // If the relation being detached is the default partition itself,
    // remove it from the parent's pg_partitioned_table entry.
    //
    // If not, we must invalidate default partition's relcache entry, as
    // in StorePartitionBound: its partition constraint depends on every
    // other partition's partition constraint.
    if (partRel.rd_id === defaultPartOid) {
      update_default_partition_oid(rel.rd_id, InvalidOid);
    } else {
      CacheInvalidateRelcacheByRelid(defaultPartOid);
    }
  }
  // Invalidate the parent's relcache so that the partition is no longer
  // included in its partition descriptor.
  CacheInvalidateRelcache(rel);
  // If the partition we just detached is partitioned itself, invalidate
  // relcache for all descendent partitions too to ensure that their
  // rd_partcheck expression trees are rebuilt; must lock partitions before
  // doing so, using the same lockmode as what partRel has been locked with
  // by the caller.
  if (partRel.rd_rel.relkind === RELKIND_PARTITIONED_TABLE) {
    let children: List = null;
    children = find_all_inheritors(partRel.rd_id, AccessExclusiveLock, null);
    for (let cell__state = { l: children, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
      CacheInvalidateRelcacheByRelid(cell.oid_value);
    }
  }
}

/**
 * ALTER TABLE ... DETACH PARTITION ... FINALIZE
 *
 * To use when a DETACH PARTITION command previously did not run to
 * completion; this completes the detaching process.
 */
export function ATExecDetachPartitionFinalize(rel: RelationData, name: RangeVar): ObjectAddress {
  let partRel: RelationData = null;
  const snap: SnapshotData = GetActiveSnapshot();
  partRel = table_openrv(name, AccessExclusiveLock);
  // Wait until existing snapshots are gone.  This is important if the
  // second transaction of DETACH PARTITION CONCURRENTLY is canceled: the
  // user could immediately run DETACH FINALIZE without actually waiting for
  // existing transactions.  We must not complete the detach action until
  // all such queries are complete (otherwise we would present them with an
  // inconsistent view of catalogs).
  WaitForOlderSnapshots(snap.xmin, false);
  DetachPartitionFinalize(rel, partRel, true, InvalidOid);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = partRel.rd_id;
  address.objectSubId = 0;
  table_close(partRel, NoLock);
  return address;
}

/**
 * DropClonedTriggersFromPartition
 *   subroutine for ATExecDetachPartition to remove any triggers that were
 *   cloned to the partition when it was created-as-partition or attached.
 *   This undoes what CloneRowTriggersToPartition did.
 */
export function DropClonedTriggersFromPartition(partitionId: Oid): void {
  let scan: SysScanDescData = null;
  let trigtup: HeapTupleData = null;
  let tgrel: RelationData = null;
  let objects: ObjectAddresses = null;
  objects = new_object_addresses();
  const skey = new ScanKeyData();
  // Scan pg_trigger to search for all triggers on this rel.
  ScanKeyInit(skey, Anum_pg_trigger_tgrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(partitionId));
  tgrel = table_open(TriggerRelationId, RowExclusiveLock);
  scan = systable_beginscan(tgrel, TriggerRelidNameIndexId, true, null, 1, skey);
  while ((trigtup = systable_getnext(scan)) !== null) {
    const pg_trigger: FormData_pg_trigger = FormData_pg_trigger.of(GETSTRUCT(trigtup));
    // Ignore triggers that weren't cloned
    if (pg_trigger.tgparentid === 0) {
      continue;
    }
    // Ignore internal triggers that are implementation objects of foreign
    // keys, because these will be detached when the foreign keys
    // themselves are.
    if (pg_trigger.tgconstrrelid !== 0) {
      continue;
    }
    // This is ugly, but necessary: remove the dependency markings on the
    // trigger so that it can be removed.
    deleteDependencyRecordsForClass(TriggerRelationId, pg_trigger.oid, TriggerRelationId, DEPENDENCY_PARTITION_PRI);
    deleteDependencyRecordsForClass(TriggerRelationId, pg_trigger.oid, RelationRelationId, DEPENDENCY_PARTITION_SEC);
    const trig = new ObjectAddress();
    // remember this trigger to remove it below
    trig.classId = 2620;
    trig.objectId = pg_trigger.oid;
    trig.objectSubId = 0;
    add_exact_object_address(trig, objects);
  }
  // make the dependency removal visible to the deletion below
  CommandCounterIncrement();
  performMultipleDeletions(objects, DROP_RESTRICT, PERFORM_DELETION_INTERNAL);
  // done
  free_object_addresses(objects);
  systable_endscan(scan);
  table_close(tgrel, RowExclusiveLock);
}

/**
 * Before acquiring lock on an index, acquire the same lock on the owning
 * table.
 */
export function RangeVarCallbackForAttachIndex(rv: RangeVar, relOid: Oid, oldRelOid: Oid, arg: any): void {
  let state_: AttachIndexCallbackState = null;
  let classform: FormData_pg_class = null;
  let tuple: HeapTupleData = null;
  state_ = arg;
  if (!state_.lockedParentTbl) {
    LockRelationOid(state_.parentTblOid, AccessShareLock);
    state_.lockedParentTbl = true;
  }
  // If we previously locked some other heap, and the name we're looking up
  // no longer refers to an index on that relation, release the now-useless
  // lock.  XXX maybe we should do *after* we verify whether the index does
  // not actually belong to the same relation ...
  if (relOid !== oldRelOid && state_.partitionOid !== 0) {
    UnlockRelationOid(state_.partitionOid, AccessShareLock);
    state_.partitionOid = InvalidOid;
  }
  // Didn't find a relation, so no need for locking or permission checks.
  if (relOid === 0) {
    return;
  }
  tuple = SearchSysCache1(RELOID, ObjectIdGetDatum(relOid));
  if (tuple === null) {
    return; // concurrently dropped, so nothing to do
  }
  classform = FormData_pg_class.of(GETSTRUCT(tuple));
  if (classform.relkind !== RELKIND_PARTITIONED_INDEX && classform.relkind !== RELKIND_INDEX) {
    throw ereport(21, $c, 22924, 'RangeVarCallbackForAttachIndex')(errcode(117833860), errmsg("\"%s\" is not an index", rv.relname));
  }
  ReleaseSysCache(tuple);
  // Since we need only examine the heap's tupledesc, an access share lock
  // on it (preventing any DDL) is sufficient.
  state_.partitionOid = IndexGetRelation(relOid, false);
  LockRelationOid(state_.partitionOid, AccessShareLock);
}

/** ALTER INDEX i1 ATTACH PARTITION i2 */
export function ATExecAttachPartitionIdx(wqueue: Arr<List>, parentIdx: RelationData, name: RangeVar): ObjectAddress {
  let partIdx: RelationData = null;
  let partTbl: RelationData = null;
  let parentTbl: RelationData = null;
  let partIdxId: Oid = 0;
  let currParent: Oid = 0;
  const state_ = new AttachIndexCallbackState();
  // We need to obtain lock on the index 'name' to modify it, but we also
  // need to read its owning table's tuple descriptor -- so we need to lock
  // both.  To avoid deadlocks, obtain lock on the table before doing so on
  // the index.  Furthermore, we need to examine the parent table of the
  // partition, so lock that one too.
  state_.partitionOid = InvalidOid;
  state_.parentTblOid = parentIdx.rd_index.indrelid;
  state_.lockedParentTbl = false;
  partIdxId = RangeVarGetRelidExtended(name, AccessExclusiveLock, 0, RangeVarCallbackForAttachIndex, state_);
  // Not there?
  if (partIdxId === 0) {
    throw ereport(21, $c, 22967, 'ATExecAttachPartitionIdx')(errcode(67137668), errmsg("index \"%s\" does not exist", name.relname));
  }
  // no deadlock risk: RangeVarGetRelidExtended already acquired the lock
  partIdx = relation_open(partIdxId, AccessExclusiveLock);
  // we already hold locks on both tables, so this is safe:
  parentTbl = relation_open(parentIdx.rd_index.indrelid, AccessShareLock);
  partTbl = relation_open(partIdx.rd_index.indrelid, NoLock);
  const address = new ObjectAddress();
  address.classId = 1259;
  address.objectId = partIdx.rd_id;
  address.objectSubId = 0;
  // Check if the index is already attached to the correct parent,
  // ultimately attempting one round of validation if already the case.
  currParent = partIdx.rd_rel.relispartition ? get_partition_parent(partIdxId, false) : InvalidOid;
  if (currParent !== parentIdx.rd_id) {
    let childInfo: IndexInfo = null;
    let parentInfo: IndexInfo = null;
    let attmap: AttrMap = null;
    let found: boolean = false;
    let i: number = 0;
    let partDesc: PartitionDescData = null;
    let constraintOid: Oid = 0;
    let cldConstrId: Oid = InvalidOid;
    // If this partition already has an index attached, refuse the
    // operation.
    refuseDupeIndexAttach(parentIdx, partIdx, partTbl);
    if (currParent !== 0) {
      throw ereport(21, $c, 23004, 'ATExecAttachPartitionIdx')(errcode(325), errmsg("cannot attach index \"%s\" as a partition of index \"%s\"", partIdx.rd_rel.relname.data, parentIdx.rd_rel.relname.data), errdetail("Index \"%s\" is already attached to another index.", partIdx.rd_rel.relname.data));
    }
    // Make sure it indexes a partition of the other index's table
    partDesc = RelationGetPartitionDesc(parentTbl, true);
    found = false;
    for (i = 0; i < partDesc.nparts; i++) {
      if (partDesc.oids[i] === state_.partitionOid) {
        found = true;
        break;
      }
    }
    if (!found) {
      throw ereport(21, $c, 23024, 'ATExecAttachPartitionIdx')(errcode(325), errmsg("cannot attach index \"%s\" as a partition of index \"%s\"", partIdx.rd_rel.relname.data, parentIdx.rd_rel.relname.data), errdetail("Index \"%s\" is not an index on any partition of table \"%s\".", partIdx.rd_rel.relname.data, parentTbl.rd_rel.relname.data));
    }
    // Ensure the indexes are compatible
    childInfo = BuildIndexInfo(partIdx);
    parentInfo = BuildIndexInfo(parentIdx);
    attmap = build_attrmap_by_name(partTbl.rd_att, parentTbl.rd_att, false);
    if (!CompareIndexInfo(childInfo, parentInfo, partIdx.rd_indcollation, parentIdx.rd_indcollation, partIdx.rd_opfamily, parentIdx.rd_opfamily, attmap)) {
      throw ereport(21, $c, 23045, 'ATExecAttachPartitionIdx')(errcode(117833860), errmsg("cannot attach index \"%s\" as a partition of index \"%s\"", partIdx.rd_rel.relname.data, parentIdx.rd_rel.relname.data), errdetail("The index definitions do not match."));
    }
    // If there is a constraint in the parent, make sure there is one in
    // the child too.
    constraintOid = get_relation_idx_constraint_oid(parentTbl.rd_id, parentIdx.rd_id);
    if (constraintOid !== 0) {
      cldConstrId = get_relation_idx_constraint_oid(partTbl.rd_id, partIdxId);
      if (cldConstrId === 0) {
        throw ereport(21, $c, 23064, 'ATExecAttachPartitionIdx')(errcode(117833860), errmsg("cannot attach index \"%s\" as a partition of index \"%s\"", partIdx.rd_rel.relname.data, parentIdx.rd_rel.relname.data), errdetail("The index \"%s\" belongs to a constraint in table \"%s\" but no constraint exists for index \"%s\".", parentIdx.rd_rel.relname.data, parentTbl.rd_rel.relname.data, partIdx.rd_rel.relname.data));
      }
    }
    // If it's a primary key, make sure the columns in the partition are
    // NOT NULL.
    if (parentIdx.rd_index.indisprimary) {
      verifyPartitionIndexNotNull(childInfo, partTbl);
    }
    // All good -- do it
    IndexSetParentIndex(partIdx, parentIdx.rd_id);
    if (constraintOid !== 0) {
      ConstraintSetParentConstraint(cldConstrId, constraintOid, partTbl.rd_id);
    }
    free_attrmap(attmap);
    validatePartitionedIndex(parentIdx, parentTbl);
  } else if (!parentIdx.rd_index.indisvalid) {
    // The index is attached, but the parent is still invalid; see if it
    // can be validated now.
    validatePartitionedIndex(parentIdx, parentTbl);
  }
  relation_close(parentTbl, AccessShareLock);
  // keep these locks till commit
  relation_close(partTbl, NoLock);
  relation_close(partIdx, NoLock);
  return address;
}

/**
 * Verify whether the given partition already contains an index attached
 * to the given partitioned index.  If so, raise an error.
 */
export function refuseDupeIndexAttach(parentIdx: RelationData, partIdx: RelationData, partitionTbl: RelationData): void {
  let existingIdx: Oid = 0;
  existingIdx = index_get_partition(partitionTbl, parentIdx.rd_id);
  if (existingIdx !== 0) {
    throw ereport(21, $c, 23121, 'refuseDupeIndexAttach')(errcode(325), errmsg("cannot attach index \"%s\" as a partition of index \"%s\"", partIdx.rd_rel.relname.data, parentIdx.rd_rel.relname.data), errdetail("Another index \"%s\" is already attached for partition \"%s\".", get_rel_name(existingIdx), partitionTbl.rd_rel.relname.data));
  }
}

/**
 * Verify whether the set of attached partition indexes to a parent index on
 * a partitioned table is complete.  If it is, mark the parent index valid.
 *
 * This should be called each time a partition index is attached.
 */
export function validatePartitionedIndex(partedIdx: RelationData, partedTbl: RelationData): void {
  let inheritsRel: RelationData = null;
  let scan: SysScanDescData = null;
  let tuples: number = 0;
  let inhTup: HeapTupleData = null;
  let updated: boolean = false;
  // Scan pg_inherits for this parent index.  Count each valid index we find
  // (verifying the pg_index entry for each), and if we reach the total
  // amount we expect, we can mark this parent index as valid.
  inheritsRel = table_open(InheritsRelationId, AccessShareLock);
  const key = new ScanKeyData();
  ScanKeyInit(key, Anum_pg_inherits_inhparent, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(partedIdx.rd_id));
  scan = systable_beginscan(inheritsRel, InheritsParentIndexId, true, null, 1, key);
  while ((inhTup = systable_getnext(scan)) !== null) {
    const inhForm: FormData_pg_inherits = FormData_pg_inherits.of(GETSTRUCT(inhTup));
    let indTup: HeapTupleData = null;
    let indexForm: FormData_pg_index = null;
    indTup = SearchSysCache1(INDEXRELID, ObjectIdGetDatum(inhForm.inhrelid));
    if (indTup === null) {
      throw elog(21, $c, 23169, 'validatePartitionedIndex')("cache lookup failed for index %u", inhForm.inhrelid);
    }
    indexForm = FormData_pg_index.of(GETSTRUCT(indTup));
    if (indexForm.indisvalid) {
      tuples += 1;
    }
    ReleaseSysCache(indTup);
  }
  // Done with pg_inherits
  systable_endscan(scan);
  table_close(inheritsRel, AccessShareLock);
  // If we found as many inherited indexes as the partitioned table has
  // partitions, we're good; update pg_index to set indisvalid.
  if (tuples === RelationGetPartitionDesc(partedTbl, true).nparts) {
    let idxRel: RelationData = null;
    let indTup: HeapTupleData = null;
    let indexForm: FormData_pg_index = null;
    idxRel = table_open(IndexRelationId, RowExclusiveLock);
    indTup = SearchSysCacheCopy(INDEXRELID, ObjectIdGetDatum(partedIdx.rd_id), 0, 0, 0);
    if (indTup === null) {
      throw elog(21, $c, 23194, 'validatePartitionedIndex')("cache lookup failed for index %u", partedIdx.rd_id);
    }
    indexForm = FormData_pg_index.of(GETSTRUCT(indTup));
    indexForm.indisvalid = true;
    updated = true;
    CatalogTupleUpdate(idxRel, indTup.t_self, indTup);
    table_close(idxRel, RowExclusiveLock);
    heap_freetuple(indTup);
  }
  // If this index is in turn a partition of a larger index, validating it
  // might cause the parent to become valid also.  Try that.
  if (updated && partedIdx.rd_rel.relispartition) {
    let parentIdxId: Oid = 0;
    let parentTblId: Oid = 0;
    let parentIdx: RelationData = null;
    let parentTbl: RelationData = null;
    // make sure we see the validation we just did
    CommandCounterIncrement();
    parentIdxId = get_partition_parent(partedIdx.rd_id, false);
    parentTblId = get_partition_parent(partedTbl.rd_id, false);
    parentIdx = relation_open(parentIdxId, AccessExclusiveLock);
    parentTbl = relation_open(parentTblId, AccessExclusiveLock);
    validatePartitionedIndex(parentIdx, parentTbl);
    // Keep these locks until commit so that the concurrent validator of
    // another index partition cannot miss our uncommitted changes, which
    // would leave the parent index invalid.
    relation_close(parentIdx, NoLock);
    relation_close(parentTbl, NoLock);
  }
}

/**
 * When attaching an index as a partition of a partitioned index which is a
 * primary key, verify that all the columns in the partition are marked NOT
 * NULL.
 */
export function verifyPartitionIndexNotNull(iinfo: IndexInfo, partition: RelationData): void {
  for (let i: number = 0; i < iinfo.ii_NumIndexKeyAttrs; i++) {
    const att: FormData_pg_attribute = TupleDescAttr(partition.rd_att, iinfo.ii_IndexAttrNumbers[i] - 1);
    if (!att.attnotnull) {
      throw ereport(21, $c, 23253, 'verifyPartitionIndexNotNull')(errcode(101056644), errmsg("invalid primary key definition"), errdetail("Column \"%s\" of relation \"%s\" is not marked NOT NULL.", att.attname.data, partition.rd_rel.relname.data));
    }
  }
}

/**
 * Return an OID list of constraints that reference the given relation
 * that are marked as having a parent constraints.
 */
export function GetParentedForeignKeyRefs(partition: RelationData): List {
  let pg_constraint: RelationData = null;
  let tuple: HeapTupleData = null;
  let scan: SysScanDescData = null;
  let constraints: List = null;
  // If no indexes, or no columns are referenceable by FKs, we can avoid the
  // scan.
  if (RelationGetIndexList(partition) === null || RelationGetIndexAttrBitmap(partition, INDEX_ATTR_BITMAP_KEY) === null) {
    return null;
  }
  // Search for constraints referencing this table
  pg_constraint = table_open(ConstraintRelationId, AccessShareLock);
  const key = allocArray(ScanKeyData, 2);
  ScanKeyInit(key[0], Anum_pg_constraint_confrelid, BTEqualStrategyNumber, F_OIDEQ, ObjectIdGetDatum(partition.rd_id));
  ScanKeyInit(key[1], Anum_pg_constraint_contype, BTEqualStrategyNumber, F_CHAREQ, CharGetDatum(CONSTRAINT_FOREIGN));
  // XXX This is a seqscan, as we don't have a usable index
  scan = systable_beginscan(pg_constraint, InvalidOid, true, null, 2, firstOf(key));
  while ((tuple = systable_getnext(scan)) !== null) {
    const constrForm: FormData_pg_constraint = FormData_pg_constraint.of(GETSTRUCT(tuple));
    // We only need to process constraints that are part of larger ones.
    if (constrForm.conparentid === 0) {
      continue;
    }
    constraints = lappend_oid(constraints, constrForm.oid);
  }
  systable_endscan(scan);
  table_close(pg_constraint, AccessShareLock);
  return constraints;
}

/**
 * During DETACH PARTITION, verify that any foreign keys pointing to the
 * partitioned table would not become invalid.  An error is raised if any
 * referenced values exist.
 */
export function ATDetachCheckNoForeignKeyRefs(partition: RelationData): void {
  let constraints: List = null;
  let cell: ListCell = null;
  constraints = GetParentedForeignKeyRefs(partition);
  for (let cell__state = { l: constraints, i: 0 } as ForEachState; cell__state.l !== null && cell__state.i < cell__state.l.length ? (cell = ListCell.at(cell__state.l.elements, cell__state.i), 1) : (cell = null, 0); cell__state.i++) {
    const constrOid: Oid = cell.oid_value;
    let tuple: HeapTupleData = null;
    let constrForm: FormData_pg_constraint = null;
    let rel: RelationData = null;
    tuple = SearchSysCache1(CONSTROID, ObjectIdGetDatum(constrOid));
    if (tuple === null) {
      throw elog(21, $c, 23337, 'ATDetachCheckNoForeignKeyRefs')("cache lookup failed for constraint %u", constrOid);
    }
    constrForm = FormData_pg_constraint.of(GETSTRUCT(tuple));
    // prevent data changes into the referencing table until commit
    rel = table_open(constrForm.conrelid, ShareLock);
    const trig = new Trigger();
    trig.tgoid = InvalidOid;
    trig.tgname = constrForm.conname.data;
    trig.tgenabled = TRIGGER_FIRES_ON_ORIGIN;
    trig.tgisinternal = true;
    trig.tgconstrrelid = partition.rd_id;
    trig.tgconstrindid = constrForm.conindid;
    trig.tgconstraint = constrForm.oid;
    trig.tgdeferrable = false;
    trig.tginitdeferred = false;
    // we needn't fill in remaining fields
    RI_PartitionRemove_Check(trig, rel, partition);
    ReleaseSysCache(tuple);
    table_close(rel, NoLock);
  }
}

/** resolve column compression specification to compression method. */
export function GetAttributeCompression(atttypid: Oid, compression: Ptr): number {
  let cmethod: number = 0;
  if (compression === null || strcmp(compression, $("default")) === 0) {
    return InvalidCompressionMethod;
  }
  // To specify a nondefault method, the column data type must be toastable.
  // Note this says nothing about whether the column's attstorage setting
  // permits compression; we intentionally allow attstorage and
  // attcompression to be independent.  But with a non-toastable type,
  // attstorage could not be set to a value that would permit compression.
  //
  // We don't actually need to enforce this, since nothing bad would happen
  // if attcompression were non-default; it would never be consulted.  But
  // it seems more user-friendly to complain about a certainly-useless
  // attempt to set the property.
  if (get_typstorage(atttypid) === 112 /* 'p' */) {
    throw ereport(21, $c, 23389, 'GetAttributeCompression')(errcode(1088), errmsg("column data type %s does not support compression", format_type_be(atttypid)));
  }
  cmethod = CompressionNameToMethod(compression);
  if (cmethod === 0 /* \x0 */) {
    throw ereport(21, $c, 23396, 'GetAttributeCompression')(errcode(50856066), errmsg("invalid compression method \"%s\"", compression));
  }
  return cmethod;
}

/** resolve column storage specification */
export function GetAttributeStorage(atttypid: Oid, storagemode: Ptr): number {
  let cstorage: number = 0;
  if (pg_strcasecmp(storagemode, $("plain")) === 0) {
    cstorage = TYPSTORAGE_PLAIN;
  } else if (pg_strcasecmp(storagemode, $("external")) === 0) {
    cstorage = TYPSTORAGE_EXTERNAL;
  } else if (pg_strcasecmp(storagemode, $("extended")) === 0) {
    cstorage = TYPSTORAGE_EXTENDED;
  } else if (pg_strcasecmp(storagemode, $("main")) === 0) {
    cstorage = TYPSTORAGE_MAIN;
  } else if (pg_strcasecmp(storagemode, $("default")) === 0) {
    cstorage = get_typstorage(atttypid);
  } else {
    throw ereport(21, $c, 23422, 'GetAttributeStorage')(errcode(50856066), errmsg("invalid storage type \"%s\"", storagemode));
  }
  // safety check: do not allow toasted storage modes unless column datatype
  // is TOAST-aware.
  if (!(cstorage === TYPSTORAGE_PLAIN || get_typstorage(atttypid) !== 112 /* 'p' */)) {
    throw ereport(21, $c, 23432, 'GetAttributeStorage')(errcode(1088), errmsg("column data type %s can only have storage PLAIN", format_type_be(atttypid)));
  }
  return cstorage;
}
